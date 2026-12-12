import * as Data from "effect/Data"
import * as Effect from "effect/Effect"

// Reading a zip file with what the platform gives: its central directory read by hand, each
// entry inflated by DecompressionStream("deflate-raw"). Enough for an export a person
// downloaded: stored and deflated entries, UTF-8 names, no encryption, no ZIP64, and a zip
// inside it read as part of it. Every entry and the whole are bounded, so a small file that
// inflates to a huge one stops early.

/** A zip that could not be read, said in fixed words. */
export class ZipError extends Data.TaggedError("ZipError")<{ readonly why: string }> {}

/** One file in a zip: its path inside, and its bytes. */
export interface ZipEntry {
	readonly path: string
	readonly bytes: Uint8Array
}

/** The most one entry may inflate to. */
export const MOST_ENTRY = 8 * 1024 * 1024
/** The most every entry together may inflate to. */
export const MOST_TOTAL = 100 * 1024 * 1024
/** The most entries a zip may hold, counting those of a zip inside. */
export const MOST_ENTRIES = 5000

const END = 0x06_05_4b_50
const CENTRAL = 0x02_01_4b_50
const LOCAL = 0x04_03_4b_50

/** Where the end record starts: searched back from the end, past a comment of up to 64 KiB. */
const endOf = (view: DataView) => {
	const last = Math.max(0, view.byteLength - 22 - 0xff_ff)
	for (let at = view.byteLength - 22; at >= last; at -= 1) {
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
export const safePath = (path: string) => {
	const slashed = path.replaceAll("\\", "/")
	return (
		slashed !== "" &&
		!slashed.startsWith("/") &&
		!/^[A-Za-z]:/u.test(slashed) &&
		!slashed.split("/").some((part) => part === ".." || part === ".") &&
		!slashed.includes("\0")
	)
}

/** The files in a zip, in the order its directory lists them; folders are left out. */
export const readZip = (
	bytes: Uint8Array,
	budget: { total: number; entries: number } = { total: MOST_TOTAL, entries: MOST_ENTRIES },
): Effect.Effect<ReadonlyArray<ZipEntry>, ZipError> =>
	Effect.gen(function* () {
		const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
		const end = bytes.byteLength >= 22 ? endOf(view) : -1
		if (end < 0) {
			return yield* new ZipError({ why: "That file isn't a zip." })
		}
		const count = view.getUint16(end + 10, true)
		const start = view.getUint32(end + 16, true)
		if (count === 0xff_ff || start === 0xff_ff_ff_ff) {
			return yield* new ZipError({ why: "That zip is too large to read here." })
		}
		const found: Array<ZipEntry> = []
		let at = start
		for (let index = 0; index < count; index += 1) {
			if (at + 46 > bytes.byteLength || view.getUint32(at, true) !== CENTRAL) {
				return yield* new ZipError({ why: "That zip is damaged." })
			}
			const madeOn = view.getUint8(at + 5)
			const flags = view.getUint16(at + 8, true)
			const method = view.getUint16(at + 10, true)
			const compressed = view.getUint32(at + 20, true)
			const size = view.getUint32(at + 24, true)
			const nameLength = view.getUint16(at + 28, true)
			const extra = view.getUint16(at + 30, true)
			const comment = view.getUint16(at + 32, true)
			const mode = view.getUint32(at + 38, true) >>> 16
			const local = view.getUint32(at + 42, true)
			const path = names.decode(bytes.subarray(at + 46, at + 46 + nameLength))
			at += 46 + nameLength + extra + comment
			// folders, links and anything else that isn't a plain file stay behind, and so does a
			// name that could reach outside the export: up a level, from the root, or on a drive
			const plain = madeOn !== 3 || mode === 0 || (mode & 0o17_0000) === 0o10_0000
			if (path.endsWith("/") || !plain || !safePath(path)) {
				continue
			}
			budget.entries -= 1
			if (budget.entries < 0) {
				return yield* new ZipError({ why: "That zip holds too many files." })
			}
			if ((flags & 1) === 1) {
				return yield* new ZipError({ why: "That zip is locked with a password." })
			}
			if (size > MOST_ENTRY || size > budget.total) {
				return yield* new ZipError({ why: "A file in the zip is too big." })
			}
			if (local + 30 > bytes.byteLength || view.getUint32(local, true) !== LOCAL) {
				return yield* new ZipError({ why: "That zip is damaged." })
			}
			const data = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true)
			const raw = bytes.subarray(data, data + compressed)
			if (raw.byteLength !== compressed) {
				return yield* new ZipError({ why: "That zip is damaged." })
			}
			const inflated =
				method === 0
					? raw
					: method === 8
						? yield* inflate(raw, Math.min(MOST_ENTRY, budget.total))
						: yield* new ZipError({ why: "That zip is packed in a way this can't read." })
			budget.total -= inflated.byteLength
			if (budget.total < 0) {
				return yield* new ZipError({ why: "That zip unpacks to too much." })
			}
			// an export split in parts comes as zips inside the zip: their files are its files
			if (path.toLowerCase().endsWith(".zip")) {
				found.push(...(yield* readZip(inflated, budget)))
			} else {
				found.push({ path, bytes: inflated })
			}
		}
		return found
	})
