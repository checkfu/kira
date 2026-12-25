// What the files of an export of ours are called: the same names when one is written and read back.

/** A title as a file's name on any computer: no separators or marks one refuses, not too long. */
const fileName = (title: string) =>
	Array.from(title.replaceAll(/[\p{Cc}/\\:*?"<>|]+/gu, "-"))
		.slice(0, 80)
		.join("")
		.replaceAll(/^[\s.]+|[\s.]+$/gu, "") || "Untitled"

/** Gives each file a path nobody else has, whatever the case: "Notes", then "Notes 2". */
export const namer = () => {
	const taken = new Set<string>()
	/** by a name, the last number given after it: those before it are taken, and not tried again */
	const last = new Map<string, number>()
	return (folder: string, title: string, ending: string) => {
		const name = `${folder}${fileName(title)}`
		const same = `${name}${ending}`.toLowerCase()
		let path = name
		let again = last.get(same) ?? 1
		while (taken.has(`${path}${ending}`.toLowerCase())) {
			again += 1
			path = `${name} ${again}`
		}
		last.set(same, again)
		taken.add(`${path}${ending}`.toLowerCase())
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
