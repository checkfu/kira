import { readdirSync, readFileSync } from "node:fs"
import { assert, describe, it } from "vitest"

// SEEN in a browser: in the new issue form, Cmd+Enter pressed in the title did nothing. The title
// had been given its own keydown handler (plain Enter goes on to the description), and a key is
// given to the nearest handler: the form's own Cmd/Ctrl+Enter, further out, never heard it.
//
// So a file that has both a form that submits (`onSubmit`) and a keydown handler of its own is
// listed here with why the form's shortcut is still heard from every field. A field inside the
// form that takes its own keydown must answer the form's keys itself.

/** The files with a submitting form and a keydown handler, each with why the form's keys still work. */
const ANSWERED = new Map<string, string>([
	[
		"NewIssue.ts",
		"the title's handler answers Cmd/Ctrl+Enter with the form's submit (a scene holds it)",
	],
	[
		"NewProject.ts",
		"the name's handler answers Cmd/Ctrl+Enter with the form's submit (a scene holds it)",
	],
	[
		"Search.ts",
		"the handler around the field answers Cmd/Ctrl+Enter with the form's submit (a scene holds it)",
	],
	[
		"table/ColumnForm.ts",
		"the type's handler answers Cmd/Ctrl+Enter with the form's submit (a scene holds it)",
	],
	["TablePage.ts", "the keydown is on the table's name, on the page: outside both dialogs"],
])

const ROOT = new URL("../src/", import.meta.url)

/** Every TypeScript file under src that is ours (the vendored kit has its own forms), as a path from it. */
const files = (dir = ""): ReadonlyArray<string> =>
	readdirSync(new URL(dir, ROOT), { withFileTypes: true }).flatMap((entry) =>
		entry.isDirectory()
			? entry.name === "uicontext"
				? []
				: files(`${dir}${entry.name}/`)
			: entry.name.endsWith(".ts")
				? [`${dir}${entry.name}`]
				: [],
	)

/** The lines of a file that are code, not comment. */
const code = (path: string) =>
	readFileSync(new URL(path, ROOT), "utf8")
		.split("\n")
		.filter((line) => !/^\s*(?:\/\/|\*|\/\*)/u.test(line))

const both = (path: string) => {
	const lines = code(path)
	return (
		lines.some((line) => /\bonSubmit\s*:/u.test(line)) &&
		lines.some((line) => line.includes('"keydown"'))
	)
}

describe("a form's own keys", () => {
	const having = files().filter(both)

	it("are answered by any field in it that takes its own keydown", () => {
		const unlisted = having.filter((path) => !ANSWERED.has(path))
		assert.deepStrictEqual(
			unlisted,
			[],
			`A keydown handler on a field hides the form's Cmd/Ctrl+Enter from that field. In ${unlisted.join(", ")}: answer the form's keys in the field's handler (see NewIssue.ts), or list the file here with why the handler is outside the form.`,
		)
	})

	it("lists no file that no longer has both", () => {
		assert.deepStrictEqual(
			[...ANSWERED.keys()].filter((path) => !having.includes(path)),
			[],
		)
	})
})
