/**
 * Where `pattern` (one with the "g" flag) is found next, at or after a place; Infinity where it is
 * not. For places asked in rising order: each stretch of the text is looked through once, however
 * many places are asked, where a pattern that looks ahead from each would look through it each time.
 */
export const nextAt = (text: string, pattern: RegExp): ((from: number) => number) => {
	let at = -1
	return (from) => {
		if (at < from) {
			pattern.lastIndex = from
			at = pattern.exec(text)?.index ?? Number.POSITIVE_INFINITY
		}
		return at
	}
}
