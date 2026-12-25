/**
 * A text with `change` made to it up to the last `end`, for a change that takes nothing past one:
 * `<[^>]*>` in a text of many "<" and no ">" would look through all that is left from each of them.
 * What comes after the last end is as it was, as it would be without this.
 */
export const upToLast = (text: string, end: string, change: (head: string) => string): string => {
	const at = text.lastIndexOf(end)
	return at === -1
		? text
		: `${change(text.slice(0, at + end.length))}${text.slice(at + end.length)}`
}
