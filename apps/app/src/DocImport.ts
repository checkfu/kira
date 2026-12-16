const TITLE_MOST = 256
const UNTITLED = "Untitled"

/** A file's name without its extension: "Weekly notes.md" is "Weekly notes". */
const nameOf = (file: string): string => {
	const stem = file.replace(/\.(?:md|markdown|mdown|txt)$/iu, "").trim()
	return stem === "" ? UNTITLED : stem
}

/**
 * A markdown file as a doc: the title is the text's first heading (a `# ` line before anything else,
 * its closing marks left off), which the text then leaves out; without one it is the file's name.
 */
export const markdownDoc = (file: string, markdown: string): { title: string; text: string } => {
	const text = markdown.replaceAll(/\r\n?/gu, "\n")
	const lines = text.split("\n")
	const first = lines.findIndex((line) => line.trim() !== "")
	const heading = first < 0 ? null : /^#[ \t]+(.+?)[ \t]*#*[ \t]*$/u.exec(lines[first] ?? "")
	const title = heading?.[1]?.replaceAll(/\s+/gu, " ").trim().slice(0, TITLE_MOST).trim()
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
