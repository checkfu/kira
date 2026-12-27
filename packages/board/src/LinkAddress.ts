/** Keep literal words in Markdown, including inside a link label. */
export const escapeMarkdown = (text: string) =>
	text.replaceAll(/([\\`*_[\]~<>#|])/gu, String.raw`\$1`)

/** A picture caption ends at the first unescaped closing bracket. */
export const CAPTION = String.raw`(?:[^\]\\\r\n]|\\.)*`

// An address in markdown keeps a ")" that closes a "(" inside it ("…/Venus_(planet)"), as markdown
// reads it: the first ")" with none open ends it. One reading for docs, descriptions and messages.

/** An address's characters, each "(…)" in it kept whole: for a pattern, inside a link's "(" and ")". */
export const ADDRESS = String.raw`(?:[^()\s]|\([^()\s]*\))+`

/** What a sentence puts after an address on its own, which is not part of it. */
const TRAILING = /[.,;:!?'"\])]$/u

const count = (text: string, char: string) => text.split(char).length - 1

/** An address written on its own, without what the sentence put after it; a ")" that closes a "(" in it stays. */
export const bareAddress = (address: string): string => {
	const opened = count(address, "(")
	let closed = count(address, ")")
	let end = address.length
	while (end > 0 && TRAILING.test(address.charAt(end - 1))) {
		if (address.charAt(end - 1) === ")") {
			if (closed <= opened) {
				break
			}
			closed -= 1
		}
		end -= 1
	}
	return address.slice(0, end)
}
