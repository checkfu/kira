import * as DateTime from "effect/DateTime"
import * as Stream from "effect/Stream"

// Writing a zip as it is sent: nothing of it is kept but a line for each file, so it may be of any
// size. Entries are stored, not packed: a page of words is small, and a picture is packed already.
// Each file's size and sum follow its bytes, as they are not known before; past the old format's
// limits, four gigabytes or 65,535 files, the end says so in ZIP64's records.

export interface ZipEntry<E> {
	readonly path: string
	readonly comment?: string
	/** when it was last changed */
	readonly at: number
	readonly bytes: Stream.Stream<Uint8Array, E>
}

/** What each byte adds to a sum, for each of the eight places it may stand in: eight are summed at once. */
const CRC = new Uint32Array(8 * 256)
for (let at = 0; at < CRC.length; at += 1) {
	const before = CRC[at - 256]
	if (before === undefined) {
		let value = at
		for (let bit = 0; bit < 8; bit += 1) {
			value = value & 1 ? (value >>> 1) ^ 0xed_b8_83_20 : value >>> 1
		}
		CRC[at] = value
	} else {
		CRC[at] = (before >>> 8) ^ (CRC[before & 0xff] ?? 0)
	}
}
const added = (place: number, byte: number) => CRC[place * 256 + (byte & 0xff)] ?? 0
/** The zip's sum of these bytes, going on from that of those before them. A large file is all this work. */
const summed = (bytes: Uint8Array, from: number) => {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
	let value = from
	let at = 0
	for (; at + 8 <= bytes.length; at += 8) {
		const one = value ^ view.getUint32(at, true)
		const two = view.getUint32(at + 4, true)
		value =
			added(7, one) ^
			added(6, one >>> 8) ^
			added(5, one >>> 16) ^
			added(4, one >>> 24) ^
			added(3, two) ^
			added(2, two >>> 8) ^
			added(1, two >>> 16) ^
			added(0, two >>> 24)
	}
	for (; at < bytes.length; at += 1) {
		value = added(0, value ^ (bytes[at] ?? 0)) ^ (value >>> 8)
	}
	return value
}

const MOST_16 = 0xff_ff
const MOST_32 = 0xff_ff_ff_ff
/** Sizes after the bytes, and names in UTF-8. */
const FLAGS = 0x08_08

/** Whole numbers little end first, each with how many bytes it takes. */
const packed = (...fields: ReadonlyArray<readonly [value: number, bytes: 2 | 4 | 8]>) => {
	const out = new Uint8Array(fields.reduce((sum, [, bytes]) => sum + bytes, 0))
	const view = new DataView(out.buffer)
	let at = 0
	for (const [value, bytes] of fields) {
		if (bytes === 2) {
			view.setUint16(at, value, true)
		} else if (bytes === 4) {
			view.setUint32(at, value, true)
		} else {
			view.setBigUint64(at, BigInt(value), true)
		}
		at += bytes
	}
	return out
}

const joined = (...parts: ReadonlyArray<Uint8Array>) => {
	const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
	let at = 0
	for (const part of parts) {
		out.set(part, at)
		at += part.length
	}
	return out
}

const FIRST = DateTime.makeUnsafe("1980-01-01T00:00:00Z")
/** A moment as a zip keeps it: two seconds at a time, from 1980. */
const stampOf = (at: number) => {
	const { year, month, day, hour, minute, second } = DateTime.toPartsUtc(
		DateTime.makeUnsafe(Math.max(at, DateTime.toEpochMillis(FIRST))),
	)
	return {
		time: (hour << 11) | (minute << 5) | Math.floor(second / 2),
		day: ((year - 1980) << 9) | (month << 5) | day,
	}
}

export const zipped = <E, E2, R>(
	entries: Stream.Stream<ZipEntry<E>, E2, R>,
): Stream.Stream<Uint8Array, E | E2, R> =>
	Stream.suspend(() => {
		const encoder = new TextEncoder()
		const directory: Array<Uint8Array> = []
		let written = 0
		const send = (bytes: Uint8Array) => {
			written += bytes.length
			return bytes
		}
		const entryOf = ({ path, at, bytes, comment }: ZipEntry<E>) =>
			Stream.suspend(() => {
				const start = written
				const name = encoder.encode(path)
				const note = encoder.encode(comment)
				const { time, day } = stampOf(at)
				let sum = MOST_32
				let size = 0
				return Stream.succeed(
					send(
						joined(
							packed([0x04_03_4b_50, 4], [20, 2], [FLAGS, 2], [0, 2], [time, 2], [day, 2]),
							packed([0, 4], [0, 4], [0, 4], [name.length, 2], [0, 2]),
							name,
						),
					),
				).pipe(
					Stream.concat(
						Stream.map(bytes, (part) => {
							sum = summed(part, sum)
							size += part.length
							return send(part)
						}),
					),
					Stream.concat(
						Stream.sync(() => {
							const crc = (sum ^ MOST_32) >>> 0
							const far = start >= MOST_32
							directory.push(
								joined(
									packed([0x02_01_4b_50, 4], [far ? 45 : 20, 2], [far ? 45 : 20, 2], [FLAGS, 2]),
									packed([0, 2], [time, 2], [day, 2], [crc, 4], [size, 4], [size, 4]),
									packed(
										[name.length, 2],
										[far ? 12 : 0, 2],
										[note.length, 2],
										[0, 2],
										[0, 2],
										[0, 4],
									),
									packed([far ? MOST_32 : start, 4]),
									name,
									far ? packed([1, 2], [8, 2], [start, 8]) : new Uint8Array(),
									note,
								),
							)
							return send(packed([0x08_07_4b_50, 4], [crc, 4], [size, 4], [size, 4]))
						}),
					),
				)
			})
		const end = Stream.suspend(() => {
			const start = written
			const files = directory.length
			const size = directory.reduce((sum, line) => sum + line.length, 0)
			const large = files >= MOST_16 || start + size >= MOST_32
			const more = large
				? joined(
						packed([0x06_06_4b_50, 4], [44, 8], [45, 2], [45, 2], [0, 4], [0, 4]),
						packed([files, 8], [files, 8], [size, 8], [start, 8]),
						packed([0x07_06_4b_50, 4], [0, 4], [start + size, 8], [1, 4]),
					)
				: new Uint8Array()
			const count = Math.min(files, MOST_16)
			return Stream.fromIterable([
				...directory,
				more,
				joined(
					packed([0x06_05_4b_50, 4], [0, 2], [0, 2], [count, 2], [count, 2]),
					packed([Math.min(size, MOST_32), 4], [large ? MOST_32 : start, 4], [0, 2]),
				),
			])
		})
		return Stream.concat(Stream.flatMap(entries, entryOf), end)
	})
