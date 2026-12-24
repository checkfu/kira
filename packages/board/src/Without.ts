/**
 * Text without each stretch from a mark to its end; one that never ends takes the rest with it, as a
 * browser reads it. Gone through once: whoever sends the text may choose what is slow to read.
 */
export const without = (text: string, marks: RegExp, endOf: (mark: string) => RegExp): string => {
	const kept: Array<string> = []
	let at = 0
	const start = new RegExp(marks.source, "giu")
	for (let found = start.exec(text); found !== null; found = start.exec(text)) {
		kept.push(text.slice(at, found.index))
		const end = new RegExp(endOf(found[0]).source, "giu")
		end.lastIndex = start.lastIndex
		const ended = end.exec(text)
		at = ended === null ? text.length : end.lastIndex
		start.lastIndex = at
		if (ended === null) {
			break
		}
	}
	return `${kept.join("")}${text.slice(at)}`
}
