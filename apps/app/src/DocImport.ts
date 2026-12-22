const TITLE_MOST = 256
const UNTITLED = "Untitled"

/** A file's name without its extension: "Weekly notes.md" is "Weekly notes". */
const nameOf = (file: string): string => {
	const stem = file.replace(/\.(?:md|markdown|mdown|txt)$/iu, "").trim()
	return stem === "" ? UNTITLED : stem
}

/** One line of a title: its spaces run together, within the most a title holds. */
const titleLine = (words: string): string =>
	words.replaceAll(/\s+/gu, " ").trim().slice(0, TITLE_MOST).trim()

/**
 * The front matter a notes app writes at a file's top (`---`, `key: value` lines, `---`), taken off
 * the text: what is left, and its `title`, if it gives one.
 */
interface FrontMatter {
	readonly title: string | undefined
	readonly rest: string
}

const frontMatter = (text: string): FrontMatter => {
	const block = /^\uFEFF?---\n([\s\S]*?)\n(?:---|\.\.\.)[ \t]*(?:\n|$)/u.exec(text)
	// only lines of keys, their indented values, list items and comments: a rule that opens the text
	// and another below it are words of the doc
	const keyed = (block?.[1] ?? "")
		.split("\n")
		.every((line) => /^(?:[\w-]+:.*|[ \t].*|- .*|#.*|)$/u.test(line))
	if (block === null || !keyed) {
		return { title: undefined, rest: text }
	}
	const named = /^title:[ \t]*(.*)$/mu.exec(block[1] ?? "")?.[1]?.trim() ?? ""
	const title = titleLine(named.replace(/^(["'])(.*)\1$/u, "$2"))
	return {
		title: title === "" ? undefined : title,
		rest: text.slice(block[0].length).replace(/^\n+/u, ""),
	}
}

/** A doc made from a markdown file: its title and its text. */
interface MarkdownDoc {
	readonly title: string
	readonly text: string
}

/**
 * A markdown file as a doc. Front matter is taken off, and its title names the doc. Else the title
 * is the text's first heading (a `# ` line before anything else, its closing marks left off), which
 * the text then leaves out; without one it is the file's name.
 */
export const markdownDoc = (file: string, markdown: string): MarkdownDoc => {
	const front = frontMatter(markdown.replaceAll(/\r\n?/gu, "\n"))
	const text = front.rest
	if (front.title !== undefined) {
		return { title: front.title, text }
	}
	const lines = text.split("\n")
	const first = lines.findIndex((line) => line.trim() !== "")
	const heading = first < 0 ? null : /^#[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/u.exec(lines[first] ?? "")
	const title = heading?.[1] === undefined ? undefined : titleLine(heading[1])
	return title === undefined || title === ""
		? { title: nameOf(file), text }
		: {
				title,
				text: lines
					.slice(first + 1)
					.join("\n")
					.replace(/^\n+/u, ""),
			}
}
