import { readdirSync, readFileSync } from "node:fs"
import { assert, describe, it } from "vitest"

// SEEN in a browser: a field drawn into the page on a click, with `autofocus`, has the caret the
// first time and never again on that page: a browser honours the attribute once per document.
// The words typed after the second click went nowhere, and an Escape handled on the field could
// not close it (Chat's two starts, an issue's sub-issue field, a machine's Rename).
//
// The attribute does work every time inside something the browser itself opens (a dialog, a
// popover), and for the first field of a page that is loaded fresh. Each file below was opened
// twice in a browser and found to be one of those. Anywhere else, give the field a ref and focus
// it by a command as it opens: `.ref(Field)` and `HtmlCommand.focus(Field, ...)` in the update.

/** The files that may say `autofocus`, each with why the browser honours it there every time. */
const HONOURED = new Map<string, string>([
	["NewIssue.ts", "the new issue form is a dialog the browser opens"],
	["NewProject.ts", "the new project form is a popover the browser opens"],
	["SavedViews.ts", "naming a view is a dialog the browser opens"],
	["CyclesPage.ts", "making a cycle is the same dialog the browser opens"],
	[
		"Settings.ts",
		"the current section in the dialog's side list: the browser focuses it as the dialog opens",
	],
	["Search.ts", "the palette's own field, inside its popover"],
	["Welcome.ts", "the first field of a page loaded fresh"],
	["table/ViewTabs.ts", "naming a view is a dialog the browser opens"],
	["bots/Yours.ts", "the make-a-bot form is a dialog the browser opens"],
	[
		"bots/Sidebar.ts",
		"naming a new conversation of two or more is the same dialog: the caret was in its name three times running",
	],
	[
		"bots/SectionName.ts",
		"naming a section is a dialog the browser opens: the caret was in it three times running",
	],
	["bots/Look.ts", "a bot's name and face are changed in the same dialog as it is made in"],
	["doc/RowActions.ts", "renaming a doc from its row is a dialog the browser opens"],
	["ProjectSecrets.ts", "a project's secrets and its token are sheets the browser opens"],
	["settings/Models.ts", "a provider's key is written in a sheet the browser opens"],
	["RenameFile.ts", "renaming a file from its row is a dialog the browser opens"],
	["table/ViewTabs.ts", "naming a view is a dialog the browser opens"],
	[
		"design/LabelVersion.ts",
		"labelling a version is a dialog the browser opens: the caret was in it three times running",
	],
	["design/ImportWeb.ts", "a page's address is typed in a dialog the browser opens"],
	["ui/uicontext/components/DataGrid.ts", "a column's menu is a popover the browser opens"],
	["ui/uicontext/components/agent/AgentConfirm.ts", "a confirmation is a dialog the browser opens"],
])

const ROOT = new URL("../src/", import.meta.url)

/** Every TypeScript file under src, as a path from it. */
const files = (dir = ""): ReadonlyArray<string> =>
	readdirSync(new URL(dir, ROOT), { withFileTypes: true }).flatMap((entry) =>
		entry.isDirectory()
			? files(`${dir}${entry.name}/`)
			: entry.name.endsWith(".ts")
				? [`${dir}${entry.name}`]
				: [],
	)

/** The attribute set on an element (`autofocus: …` among its attrs), not the word in a comment. */
const sets = (path: string) =>
	readFileSync(new URL(path, ROOT), "utf8")
		.split("\n")
		.some((line) => !/^\s*(?:\/\/|\*|\/\*)/u.test(line) && /\bautofocus\s*:/u.test(line))

describe("autofocus", () => {
	const using = files().filter(sets)

	it("is set only where the browser honours it each time; anywhere else focus by a command", () => {
		const unlisted = using.filter((path) => !HONOURED.has(path))
		assert.deepStrictEqual(
			unlisted,
			[],
			`autofocus works once per page outside a dialog or popover. In ${unlisted.join(", ")}: give the field a ref and run HtmlCommand.focus as it opens; or, if it sits in a dialog or popover the browser opens and you saw it focused on a second opening, add the file here with why.`,
		)
	})

	it("lists no file that no longer sets it", () => {
		assert.deepStrictEqual(
			[...HONOURED.keys()].filter((path) => !using.includes(path)),
			[],
		)
	})
})
