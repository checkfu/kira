// Tab-separated text as a spreadsheet writes it: cells split by tabs and rows by line breaks, and
// a cell in double quotes may hold tabs and line breaks, a doubled quote standing for one.

/** The rows of tab-separated text, each its cells; a last line break ends the last row. */
export const readTsv = (text: string): ReadonlyArray<ReadonlyArray<string>> => {
	const rows: Array<Array<string>> = []
	let row: Array<string> = []
	let cell = ""
	let quoted = false
	const source = text.replaceAll("\r\n", "\n").replace(/\n$/u, "")
	for (let i = 0; i < source.length; i += 1) {
		const c = source.charAt(i)
		if (quoted) {
			if (c === '"' && source[i + 1] === '"') {
				cell += '"'
				i += 1
			} else if (c === '"') {
				quoted = false
			} else {
				cell += c
			}
		} else if (c === '"' && cell === "") {
			quoted = true
		} else if (c === "\t") {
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
