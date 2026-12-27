import { escapeMarkdown } from "./LinkAddress.ts"
import { codeRuns } from "./CodeRuns.ts"
import { nextAt } from "./NextAt.ts"

// A doc keeps a link to this app's own pages as a path ("[KIR-2](/issue/KIR-2)"), so it means the
// same under any address. The door answers a doc whole: each such path as the address a reader of
// markdown can follow. What comes back through the door is kept as paths again, so a doc read and
// written back unchanged is unchanged. Code reads as typed: a link shown in it is an example.

// a link's target that no ")" ends is matched too, and left as it is: what follows is read once, not
// from every target in it

/** A markdown link's target that is a path in this app: "/…", never "//…". */
const PATH_TARGET = /\]\((\/(?!\/)[^)\s]*)(\))?/gu

/** Where a link's target begins that is a table of this app: its id is what comes next. */
const TABLE_TARGET = /\]\(\/table\/(?=[^)\s?#/])/gu

/** A line that opens or closes a fenced code block, by its run of ``` or ~~~. */
const FENCE = /^ {0,3}(`{3,}|~{3,})/u

/**
 * The inline code spans of words, as where each begins and ends: a run of backticks, and the same run
 * again. One with no run as long after it opens with as many of its backticks as have one.
 */
const inlineCode = (words: string): ReadonlyArray<readonly [from: number, to: number]> => {
	const spans: Array<readonly [number, number]> = []
	const runAt = codeRuns(words)
	let at = 0
	for (const { 0: run, index } of words.matchAll(/`+/gu)) {
		for (let length = run.length; index >= at && length > 0; length -= 1) {
			const end = runAt(length, index + run.length)
			if (end !== undefined) {
				at = end + length
				spans.push([index, at])
			}
		}
	}
	return spans
}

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
			for (const [from, to] of inlineCode(words)) {
				changed += change(words.slice(at, from)) + words.slice(from, to)
				at = to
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
		words.replaceAll(PATH_TARGET, (found, path: string, closed?: string) =>
			closed === undefined ? found : `](${link(path)})`,
		),
	)

/** The opening bracket paired with the target's closing bracket on the same line. */
const labelStart = (words: string, from: number, close: number): number | undefined => {
	const openings: Array<number> = []
	for (let at = from; at <= close; at += 1) {
		const mark = words[at]
		if (mark === "\\" && words[at + 1] !== "\n") {
			at += 1
		} else if (mark === "\n") {
			openings.length = 0
		} else if (mark === "[") {
			openings.push(at)
		} else if (mark === "]") {
			const open = openings.pop()
			if (at === close) {
				return open
			}
		}
	}
	return undefined
}

/**
 * The markdown with each link to a table of this app named as the table is called now: its words
 * are written when the table is made, and a rename changes the table, not the docs that link it.
 */
export const tablesNamed = (
	markdown: string,
	titleOf: (id: string) => string | undefined,
): string =>
	outsideCode(markdown, (words) => {
		const stopAt = nextAt(words, /[)\s]/gu)
		let changed = ""
		let at = 0
		let passed = 0
		for (const { 0: target, index } of words.matchAll(TABLE_TARGET)) {
			const named = index + target.length
			const stop = stopAt(named)
			if (index < passed || words[stop] !== ")") {
				continue
			}
			const open = labelStart(words, passed, index)
			passed = stop + 1
			if (open === undefined) {
				continue
			}
			const address = words.slice(named, stop)
			const title = titleOf(/^[^?#/]+/u.exec(address)?.[0] ?? address)
			if (title !== undefined) {
				const shown = escapeMarkdown(title)
				changed += `${words.slice(at, open)}[${shown}](/table/${address})`
				at = passed
			}
		}
		return changed + words.slice(at)
	})

/** Words as a pattern that finds them. */
const escaped = (words: string) => words.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`)

/** The markdown with each whole address of this app as its path again. */
export const linksOwn = (markdown: string, link: (path: string) => string): string => {
	const origin = link("/").slice(0, -1)
	if (origin === "") {
		return markdown
	}
	const whole = new RegExp(String.raw`\]\(${escaped(origin)}(/(?!/)[^)\s]*)(\))?`, "gu")
	return outsideCode(markdown, (words) =>
		words.replaceAll(whole, (found, path: string, closed?: string) =>
			closed === undefined ? found : `](${path})`,
		),
	)
}

/** Where a doc opens in this app: the path a link to it keeps. */
export const docPath = (id: string) => `/doc/${id}`

/**
 * Whether words name this app's page at `path` ("/doc/doc_a") whole: as a path, or at the end of a
 * whole address; never the start of a longer path, nor the end of another one.
 */
export const namesPath = (words: string, path: string): boolean =>
	new RegExp(
		String.raw`(?:(?<![\w/#-])|(?<=https?:\/\/[\w.:-]+))${escaped(path)}(?![\w-])`,
		"u",
	).test(words)

/** A block's text as it was read, when one is given, with this app's addresses as paths again. */
export const wasOwn = (
	was: string | undefined,
	link: (path: string) => string,
): string | undefined => (was === undefined ? undefined : linksOwn(was, link))
