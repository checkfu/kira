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
export const crc32 = (bytes: Uint8Array, from = 0) => {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
	let value = ~from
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
	return ~value >>> 0
}
