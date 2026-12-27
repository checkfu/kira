// Tab-separated text as a spreadsheet writes it: cells split by tabs and rows by line breaks, and
// a cell in double quotes may hold tabs and line breaks, a doubled quote standing for one.

const tsvCell = (text: string): string =>
	/["\t\r\n]/u.test(text) ? `"${text.replaceAll('"', '""')}"` : text

export const writeTsv = (rows: ReadonlyArray<ReadonlyArray<string>>): string => {
	const text = rows.map((row) => row.map(tsvCell).join("\t")).join("\n")
	// A reader treats the last line break as a terminator. Keep a blank last row.
	return text.endsWith("\n") ? `${text}\n` : text
}

/** The rows of tab-separated text, each its cells; a last line break ends the last row. */
export const readTsv = (text: string): ReadonlyArray<ReadonlyArray<string>> => {
	const rows: Array<Array<string>> = []
	let row: Array<string> = []
	let cell = ""
	// A leading quote is literal unless the whole field is quoted.
	const quoted = /"((?:[^"]|"")*)"(?=\t|\n|$)/uy
	const source = text.replaceAll("\r\n", "\n").replace(/\n$/u, "")
	for (let i = 0; i < source.length; i += 1) {
		const c = source.charAt(i)
		if (c === '"' && cell === "") {
			quoted.lastIndex = i
			const words = quoted.exec(source)?.[1]
			if (words !== undefined) {
				cell = words.replaceAll('""', '"')
				i = quoted.lastIndex - 1
				continue
			}
		}
		if (c === "\t") {
			row.push(cell)
			cell = ""
		} else if (c === "\n") {
			row.push(cell)
			rows.push(row)
			row = []
			cell = ""
		} else {
			cell += c
		}
	}
	row.push(cell)
	rows.push(row)
	return rows
}
