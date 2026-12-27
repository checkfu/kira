// What the files of an export of ours are called: the same names when one is written and read back.

// Leave room in a 255-byte component for a numbered suffix and the extension.
const encoder = new TextEncoder()
const fileName = (title: string, limit: Uint8Array) => {
	const clean = Array.from(title.replaceAll(/[\p{Cc}/\\:*?"<>|]+/gu, "-"))
		.slice(0, 80)
		.join("")
	const { read } = encoder.encodeInto(clean, limit)
	return clean.slice(0, read).replaceAll(/^[\s.]+|[\s.]+$/gu, "") || "Untitled"
}

const keyOf = (path: string) => path.toLowerCase().normalize()

/** Docs and tables own both a file and the folder for their children. */
export const namer = () => {
	const limit = new Uint8Array(220)
	const taken = new Set<string>()
	const last = new Map<string, number>()
	return (folder: string, title: string, ending: string, nested = false) => {
		const name = `${folder}${fileName(title, limit)}`
		const same = keyOf(name + ending)
		let path = name
		let again = last.get(same) ?? 1
		while (taken.has(keyOf(path + ending)) || (nested && taken.has(keyOf(path)))) {
			again += 1
			path = `${name} ${again}`
		}
		last.set(same, again)
		taken.add(keyOf(path + ending))
		if (nested) {
			taken.add(keyOf(path))
		}
		return path
	}
}

/**
 * The folder each row's docs are in, from the rows' names in the order the table's sheet has them. A
 * name is taken as the sheet says it, where one a spreadsheet would run has an apostrophe before it.
 */
export const rowFolders = () => {
	const folderFor = namer()
	return (name: string) =>
		folderFor(
			"",
			name
				.replaceAll(/\s+/gu, " ")
				.trim()
				.replace(/^'(?:\s+|(?=[=+\-@]))/u, ""),
			"",
		)
}

/** ZIP entry comment distinguishing attached Markdown and CSV files from pages and tables. */
export const ATTACHMENT = "Kira attachment"
