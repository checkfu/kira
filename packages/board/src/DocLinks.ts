// A doc keeps a link to this app's own pages as a path ("[KIR-2](/issue/KIR-2)"), so it means the
// same under any address. The door answers a doc whole: each such path as the address a reader of
// markdown can follow. What comes back through the door is kept as paths again, so a doc read and
// written back unchanged is unchanged. Code reads as typed: a link shown in it is an example.

/** A markdown link's target that is a path in this app: "/…", never "//…". */
const PATH_TARGET = /\]\((\/(?!\/)[^)\s]*)\)/gu

/** A line that opens or closes a fenced code block, by its run of ``` or ~~~. */
const FENCE = /^ {0,3}(`{3,}|~{3,})/u

/** An inline code span: a run of backticks, and the same run again. */
const INLINE_CODE = /(`+)[\s\S]*?(?<!`)\1(?!`)/gu

/** Words outside code changed by `change`; fenced blocks and inline code as they are. */
const outsideCode = (markdown: string, change: (words: string) => string): string => {
	const out: Array<string> = []
	let prose: Array<string> = []
	let fence: string | null = null
	const flush = () => {
		if (prose.length > 0) {
			const words = prose.join("\n")
			let at = 0
			let changed = ""
			for (const code of words.matchAll(INLINE_CODE)) {
				changed += change(words.slice(at, code.index)) + code[0]
				at = code.index + code[0].length
			}
			out.push(changed + change(words.slice(at)))
			prose = []
		}
	}
	for (const line of markdown.split("\n")) {
		const marker = FENCE.exec(line)?.[1]
		if (fence === null && marker !== undefined) {
			flush()
			fence = marker
			out.push(line)
		} else if (fence !== null) {
			// the block ends at a run of the same character, at least as long
			if (marker !== undefined && marker[0] === fence[0] && marker.length >= fence.length) {
				fence = null
			}
			out.push(line)
		} else {
			prose.push(line)
		}
	}
	flush()
	return out.join("\n")
}

/** The markdown with each link to a page of this app as a whole address. */
export const linksWhole = (markdown: string, link: (path: string) => string): string =>
	outsideCode(markdown, (words) =>
		words.replaceAll(PATH_TARGET, (_, path: string) => `](${link(path)})`),
	)

/**
 * The markdown with each link to a table of this app named as the table is called now: its words
 * are written when the table is made, and a rename changes the table, not the docs that link it.
 */
export const tablesNamed = (
	markdown: string,
	titleOf: (id: string) => string | undefined,
): string =>
	outsideCode(markdown, (words) =>
		words.replaceAll(
			/\[[^\]\n]*\]\(\/table\/([^)\s?#/]+)([^)\s]*)\)/gu,
			(whole, id: string, rest: string) => {
				const title = titleOf(id)
				return title === undefined
					? whole
					: `[${title.replaceAll(/[[\]\\]/gu, String.raw`\$&`)}](/table/${id}${rest})`
			},
		),
	)

/** The markdown with each whole address of this app as its path again. */
export const linksOwn = (markdown: string, link: (path: string) => string): string => {
	const origin = link("/").slice(0, -1)
	if (origin === "") {
		return markdown
	}
	const escaped = origin.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`)
	const whole = new RegExp(String.raw`\]\(${escaped}(/(?!/)[^)\s]*)\)`, "gu")
	return outsideCode(markdown, (words) =>
		words.replaceAll(whole, (_, path: string) => `](${path})`),
	)
}

/** Where a doc opens in this app: the path a link to it keeps. */
export const docPath = (id: string) => `/doc/${id}`

/**
 * Whether words name this app's page at `path` ("/doc/doc_a") whole: as a path, or at the end of a
 * whole address; never the start of a longer path, nor the end of another one.
 */
export const namesPath = (words: string, path: string): boolean => {
	for (let at = words.indexOf(path); at !== -1; at = words.indexOf(path, at + 1)) {
		const before = words.slice(0, at)
		const after = words.charAt(at + path.length)
		if (
			!/[\w-]/u.test(after) &&
			(/(?:^|[^\w/#-])$/u.test(before) || /https?:\/\/[\w.:-]+$/u.test(before))
		) {
			return true
		}
	}
	return false
}

/** A block's text as it was read, when one is given, with this app's addresses as paths again. */
export const wasOwn = (
	was: string | undefined,
	link: (path: string) => string,
): string | undefined => (was === undefined ? undefined : linksOwn(was, link))
