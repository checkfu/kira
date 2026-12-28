import { codeRuns, ticksAt } from "./CodeRuns.ts"

/** Keep literal words in Markdown, including inside a link label. */
export const escapeMarkdown = (text: string) =>
	text.replaceAll(/([\\`*_[\]~<>#|])/gu, String.raw`\$1`)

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

/** A link's address, from the "]" that ends its words. */
const LINK_TARGET = new RegExp(String.raw`\]\((${ADDRESS})\)`, "uy")

/** Pair brackets once, skipping code and escapes. A link cannot contain another link. */
export const linksIn = (source: string, codeEnd: ReturnType<typeof codeRuns>) => {
	const links = new Map<number, { at: number; address: string }>()
	if (!source.includes("](")) {
		return links
	}
	const open: Array<number> = []
	for (let i = 0; i < source.length; i += 1) {
		const ch = source[i]
		if (ch === "\\") {
			i += 1
		} else if (ch === "`") {
			const length = ticksAt(source, i)
			i = (codeEnd(length, i + length) ?? i) + length - 1
		} else if (ch === "[") {
			open.push(i)
		} else if (ch === "]") {
			const start = open.pop()
			if (start === undefined || source[i + 1] !== "(") {
				continue
			}
			LINK_TARGET.lastIndex = i
			const address = LINK_TARGET.exec(source)?.[1]
			if (address !== undefined) {
				links.set(start, { at: i, address })
				open.length = 0
				i = LINK_TARGET.lastIndex - 1
			}
		}
	}
	return links
}

/** A picture alone on a line, using the same bracket pairs as an inline link. */
export const pictureOf = (line: string) => {
	if (!line.startsWith("![") || !line.endsWith(")") || /[\r\n]/u.test(line)) {
		return undefined
	}
	const link = linksIn(line, codeRuns(line)).get(1)
	return link !== undefined && link.at + link.address.length + 3 === line.length
		? { caption: line.slice(2, link.at), address: link.address }
		: undefined
}
