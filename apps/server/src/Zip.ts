import * as Schema from "effect/Schema"
import * as Effect from "effect/Effect"
import { crc32 } from "./ZipCrc.ts"

// Reading a zip file with what the platform gives: its central directory read by hand, each
// entry inflated by DecompressionStream("deflate-raw"). Enough for an export a person
// downloaded: stored and deflated entries, UTF-8 names, no encryption, no ZIP64, and a zip
// inside it read as part of it. It is never held whole: listing it reads its directory alone,
// and a file's bytes are read when they are asked for. Every file is bounded, so a small one
// that inflates to a huge one stops early.

/** A zip that could not be read, said in fixed words. */
export class ZipError extends Schema.TaggedError<ZipError, { readonly brand: unique symbol }>()(
	"ZipError",
	{ why: Schema.String },
) {}

/** Bytes kept somewhere, read a stretch at a time. */
export interface KeptBytes<E> {
	readonly size: number
	/** The bytes from `at` on, `length` of them; both within `size`. */
	readonly read: (at: number, length: number) => Effect.Effect<Uint8Array, E>
}

/** One file in a zip: its path inside, how large it says it is, and its bytes, read when asked for. */
export interface ZipFile<E> {
	readonly comment?: string
	readonly path: string
	readonly size: number
	readonly bytes: Effect.Effect<Uint8Array, E | ZipError>
}

const MB = 1024 * 1024
/** The most one file that is read may inflate to. */
export const MOST_ENTRY = 8 * MB
/** The most a picture or another file that is only passed on may be: held once, as it goes by. */
export const MOST_CARRIED = 20 * MB
/** The most a zip inside the zip may inflate to; one kept as it is, as most are, is read in place. */
const MOST_INSIDE = 32 * MB
/** The most a zip's directory may weigh: it is held while the zip is listed. */
const MOST_DIRECTORY = 8 * MB
/** The most the files to be read may inflate to together; those only passed on are not counted. */
const MOST_TOTAL = 100 * MB
/** The most files that may be asked for, counting those of a zip inside. */
const MOST_ENTRIES = 20_000

const END = 0x06_05_4b_50
const CENTRAL = 0x02_01_4b_50
const LOCAL = 0x04_03_4b_50

/** The end record's own size, and the longest comment that may follow it. */
const END_SIZE = 22
const MOST_COMMENT = 0xff_ff
/** A file's own header, before its name. */
const LOCAL_SIZE = 30
/** Read past where a file should end: its own header may say more than the directory's does. */
const SLACK = 1024

const viewOf = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

/** Where the end record starts in a zip's last bytes: searched back from the end, past a comment. */
const endOf = (view: DataView) => {
	for (let at = view.byteLength - END_SIZE; at >= 0; at -= 1) {
		if (view.getUint32(at, true) === END) {
			return at
		}
	}
	return -1
}

/** An entry's bytes inflated, refused past `most`. */
const inflate = (compressed: Uint8Array, most: number) =>
	Effect.tryPromise({
		try: async () => {
			// a copy of its own: the stream takes bytes over a buffer nothing else shares
			const own = new Uint8Array(compressed.byteLength)
			own.set(compressed)
			const input = new ReadableStream<Uint8Array<ArrayBuffer>>({
				start: (controller) => {
					controller.enqueue(own)
					controller.close()
				},
			})
			const stream = input.pipeThrough(new DecompressionStream("deflate-raw"))
			const reader = stream.getReader()
			const parts: Array<Uint8Array> = []
			let size = 0
			for (;;) {
				const { done, value } = await reader.read()
				if (done) {
					break
				}
				size += value.byteLength
				if (size > most) {
					await reader.cancel()
					throw new Error("too big")
				}
				parts.push(value)
			}
			const out = new Uint8Array(size)
			let at = 0
			for (const part of parts) {
				out.set(part, at)
				at += part.byteLength
			}
			return out
		},
		catch: () => new ZipError({ why: "A file in the zip is too big, or damaged." }),
	})

const names = new TextDecoder("utf-8")

/** Whether a name stays inside the export: no part going up, not from the root, not on a drive. */
const safePath = (path: string) => {
	const slashed = path.replaceAll("\\", "/")
	return (
		slashed !== "" &&
		!slashed.startsWith("/") &&
		!/^[A-Za-z]:/u.test(slashed) &&
		!slashed.split("/").some((part) => part === ".." || part === ".") &&
		!slashed.includes("\0")
	)
}

const damaged = () => new ZipError({ why: "That zip is damaged." })

/** Bytes already in hand, read as kept ones are. */
export const inHand = (bytes: Uint8Array): KeptBytes<never> => ({
	size: bytes.byteLength,
	read: (at, length) => Effect.sync(() => bytes.subarray(at, at + length)),
})

/** A file as the directory lists it. */
interface Listed {
	readonly comment: string
	readonly path: string
	readonly local: number
	/** its name and extra field, as long as the directory says */
	readonly named: number
	readonly crc: number
	readonly compressed: number
	readonly size: number
	readonly method: number
	readonly locked: boolean
}

/** The plain files a zip's directory lists, in its order. */
const directoryOf = <E>(from: KeptBytes<E>) =>
	Effect.gen(function* () {
		const last = Math.min(from.size, END_SIZE + MOST_COMMENT)
		const tail = viewOf(yield* from.read(from.size - last, last))
		const end = endOf(tail)
		if (end < 0) {
			return yield* new ZipError({ why: "That file isn't a zip." })
		}
		const count = tail.getUint16(end + 10, true)
		const start = tail.getUint32(end + 16, true)
		if (count === 0xff_ff || start === 0xff_ff_ff_ff) {
			return yield* new ZipError({ why: "That zip is too large to read here." })
		}
		const length = from.size - last + end - start
		if (length < 0) {
			return yield* damaged()
		}
		if (length > MOST_DIRECTORY) {
			return yield* new ZipError({ why: "That zip holds too many files." })
		}
		const bytes = yield* from.read(start, length)
		const view = viewOf(bytes)
		const listed: Array<Listed> = []
		let at = 0
		for (let index = 0; index < count; index += 1) {
			if (at + 46 > bytes.byteLength || view.getUint32(at, true) !== CENTRAL) {
				return yield* damaged()
			}
			const madeOn = view.getUint8(at + 5)
			const nameLength = view.getUint16(at + 28, true)
			const extra = view.getUint16(at + 30, true)
			const start = at + 46 + nameLength + extra
			const end = start + view.getUint16(at + 32, true)
			const mode = view.getUint32(at + 38, true) >>> 16
			const path = names.decode(bytes.subarray(at + 46, at + 46 + nameLength))
			// folders, links and anything else that isn't a plain file stay behind, and so does a
			// name that could reach outside the export: up a level, from the root, or on a drive
			// (some tools write a file's permissions and leave out its kind: that is a plain file)
			const type = mode & 0o17_0000
			const plain = madeOn !== 3 || type === 0 || type === 0o10_0000
			// what one system keeps beside each file, under the same name, is no file of the export
			const beside = path.split(/[\\/]/u).some((part) => part.startsWith("__MACOSX"))
			if (!path.endsWith("/") && plain && safePath(path) && !beside) {
				listed.push({
					comment: names.decode(bytes.subarray(start, end)),
					path,
					local: view.getUint32(at + 42, true),
					named: nameLength + extra,
					crc: view.getUint32(at + 16, true),
					compressed: view.getUint32(at + 20, true),
					size: view.getUint32(at + 24, true),
					method: view.getUint16(at + 10, true),
					locked: (view.getUint16(at + 8, true) & 1) === 1,
				})
			}
			at = end
		}
		return listed
	})

/** One file's bytes, inflated to no more than it said it holds, and that no more than `most`. */
const bytesOf = <E>(from: KeptBytes<E>, file: Listed, most: number) =>
	Effect.gen(function* () {
		if (file.locked) {
			return yield* new ZipError({ why: "That zip is locked with a password." })
		}
		if (file.size > most || file.compressed > most + SLACK) {
			return yield* new ZipError({ why: "A file in the zip is too big." })
		}
		const { local, compressed } = file
		if (local + LOCAL_SIZE > from.size) {
			return yield* damaged()
		}
		const near = yield* from.read(
			local,
			Math.min(LOCAL_SIZE + file.named + compressed + SLACK, from.size - local),
		)
		const view = viewOf(near)
		if (view.getUint32(0, true) !== LOCAL) {
			return yield* damaged()
		}
		const data = LOCAL_SIZE + view.getUint16(26, true) + view.getUint16(28, true)
		if (local + data + compressed > from.size) {
			return yield* damaged()
		}
		const raw =
			data + compressed <= near.byteLength
				? near.subarray(data, data + compressed)
				: yield* from.read(local + data, compressed)
		if (file.method !== 0 && file.method !== 8) {
			return yield* new ZipError({ why: "That zip is packed in a way this can't read." })
		}
		const bytes = file.method === 0 ? raw : yield* inflate(raw, file.size)
		return bytes.byteLength === file.size && crc32(bytes) === file.crc ? bytes : yield* damaged()
	})

/** A zip inside the zip that is kept as it is, read in place: none of it is held. */
const inPlace = <E>(from: KeptBytes<E>, file: Listed) =>
	Effect.gen(function* () {
		if (file.local + LOCAL_SIZE > from.size) {
			return yield* damaged()
		}
		const view = viewOf(yield* from.read(file.local, LOCAL_SIZE))
		if (view.getUint32(0, true) !== LOCAL) {
			return yield* damaged()
		}
		const start = file.local + LOCAL_SIZE + view.getUint16(26, true) + view.getUint16(28, true)
		if (start + file.compressed > from.size) {
			return yield* damaged()
		}
		const part: KeptBytes<E> = {
			size: file.compressed,
			read: (at, length) => from.read(start + at, length),
		}
		return part
	})

/**
 * Whether a file of a zip is asked for: to be read, or only to be passed on as it is ("carried"),
 * which may weigh more and is not counted against what may be read.
 */
export type Wanted = (path: string, comment?: string) => boolean | "carried"

/**
 * The files in a zip that are `wanted`, in the order its directory lists them, those of a zip
 * at its root among them. A split export puts its parts at the root. A zip in a folder is an
 * attachment. Of the parts, the one last read from is all that is held.
 */
export const listZip = <E>(
	from: KeptBytes<E>,
	wanted: Wanted,
	budget: { total: number; entries: number } = { total: MOST_TOTAL, entries: MOST_ENTRIES },
	/** whether a zip inside is read as part of it, or is a file like any other */
	parts = true,
): Effect.Effect<ReadonlyArray<ZipFile<E | ZipError>>, E | ZipError> =>
	Effect.gen(function* () {
		const found: Array<ZipFile<E | ZipError>> = []
		let opened: { readonly part: Listed; readonly bytes: Uint8Array } | undefined
		for (const file of yield* directoryOf(from)) {
			const inside = parts && /^[^\\/]+\.zip$/iu.test(file.path)
			const asked = inside || wanted(file.path, file.comment)
			if (asked === false) {
				continue
			}
			budget.entries -= 1
			if (budget.entries < 0) {
				return yield* new ZipError({ why: "That zip holds too many files." })
			}
			if (asked === "carried") {
				found.push({
					path: file.path,
					size: file.size,
					bytes: bytesOf(from, file, MOST_CARRIED),
					comment: file.comment,
				})
				continue
			}
			if (inside && file.method === 0 && !file.locked) {
				found.push(...(yield* listZip(yield* inPlace(from, file), wanted, budget)))
				continue
			}
			budget.total -= file.size
			if (budget.total < 0) {
				return yield* new ZipError({ why: "That zip unpacks to too much." })
			}
			if (!inside) {
				found.push({
					path: file.path,
					size: file.size,
					bytes: bytesOf(from, file, MOST_ENTRY),
				})
				continue
			}
			const open = Effect.gen(function* () {
				if (opened?.part !== file) {
					// the one before is let go first
					opened = undefined
					opened = { part: file, bytes: yield* bytesOf(from, file, MOST_INSIDE) }
				}
				return opened.bytes
			})
			const part: KeptBytes<E | ZipError> = {
				size: (yield* open).byteLength,
				read: (at, length) => Effect.map(open, (bytes) => bytes.subarray(at, at + length)),
			}
			found.push(...(yield* listZip(part, wanted, budget)))
		}
		return found
	})
