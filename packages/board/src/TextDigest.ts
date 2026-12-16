// A digest of a text, kept apart so the engine of a doc's body and the board's docs can both use it.

const hex = (part: number) => (part >>> 0).toString(16).padStart(8, "0")

/**
 * A digest of a text: 64 bits of it and its length. It names a version; it
 * is not a security boundary. The board compares a save's digest against the
 * one it stored itself, so a collision could only let one stale save through,
 * which is why it needn't be a cryptographic one and the board stays plain
 * synchronous code.
 */
export const digestOf = (text: string): string => {
	let high = 3_735_928_559 ^ text.length
	let low = 1_103_547_991 ^ text.length
	for (let index = 0; index < text.length; index += 1) {
		const code = text.charCodeAt(index)
		high = Math.imul(high ^ code, 2_654_435_761)
		low = Math.imul(low ^ code, 1_597_334_677)
	}
	high =
		Math.imul(high ^ (high >>> 16), 2_246_822_507) ^ Math.imul(low ^ (low >>> 13), 3_266_489_909)
	low =
		Math.imul(low ^ (low >>> 16), 2_246_822_507) ^ Math.imul(high ^ (high >>> 13), 3_266_489_909)
	return `${hex(high)}${hex(low)}-${text.length}`
}
