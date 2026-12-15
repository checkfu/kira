import { readdirSync, readFileSync } from "node:fs"
import { assert, describe, it } from "vitest"

// SEEN in a browser: a table's Add a field form opened holding what was typed the last time,
// so the next field's name was glued onto the old one. The page's state was empty; the field
// was not. Its value was given as the `value` attribute, and a browser stops reading that
// attribute once a field has been typed in. A scene reads the attribute, so no scene saw it.
//
// So a text field of ours that shows a value from the page's state is given it with `.value(…)`,
// the field's own value, never as a `value:` among its attributes.

const ROOT = new URL("../src/", import.meta.url)

/** Every TypeScript file under src that is ours (the vendored kit binds its own), as a path from it. */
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

/** The attribute lists handed straight to a text field: `Input(h).attrs({…})`, `Textarea(h).attrs({…})`, `h.input.attrs({…})`, `h.textarea.attrs({…})`. */
const fieldAttrs = (source: string): ReadonlyArray<string> =>
	[
		...source.matchAll(
			/(?:\b(?:Input|Textarea)\(h[^)]*\)|\bh\.input|\bh\.textarea)\s*\.attrs\(\{([\s\S]*?)\}\)/gu,
		),
	].map((match) => match[1]!)

/** Whether an attribute list sets `value` (a checkbox or a radio names its choice that way: not a typed value). */
// what a field of a form only begins with, named `starts`, is the attribute's to say: the form holds
// what is typed over it
const setsTypedValue = (attrs: string) =>
	/(?:^|[\s,{])value:(?!\s*(?:\w+\.)?starts\b)/u.test(attrs) &&
	!/type:\s*"(?:checkbox|radio|hidden)"/u.test(attrs)

describe("a text field that shows a value from the page's state", () => {
	it("is given it as the field's own value, not as an attribute", () => {
		const wrong = files().flatMap((path) =>
			fieldAttrs(readFileSync(new URL(path, ROOT), "utf8")).some(setsTypedValue) ? [path] : [],
		)
		assert.deepStrictEqual(
			wrong,
			[],
			"A browser stops reading a field's value attribute once the field has been typed in, so the field keeps old words the page has let go. Give it with .value(…) after .attrs({…}).",
		)
	})

	it("finds the fields it is meant to read", () => {
		// a guard that reads nothing passes: the matcher is proven on the fault's own shape
		const fault = 'Input(h)\n\t.attrs({\n\t\tname: "field-name",\n\t\tvalue: form.name,\n\t})'
		assert.isTrue(fieldAttrs(fault).some(setsTypedValue))
		assert.isTrue(fieldAttrs(fault.replace("Input", "Textarea")).some(setsTypedValue))
		const right = 'Input(h)\n\t.attrs({ name: "field-name" })\n\t.value(form.name)'
		assert.lengthOf(fieldAttrs(right), 1)
		assert.isFalse(fieldAttrs(right).some(setsTypedValue))
		assert.isFalse(setsTypedValue('type: "checkbox", value: "on"'))
		assert.isFalse(setsTypedValue("name: id, value: more.starts"))
		assert.isTrue(setsTypedValue("name: id, value: form.startsAt"))
		// and it reads the real form: a column's name and its choices
		const column = readFileSync(new URL("table/ColumnForm.ts", ROOT), "utf8")
		assert.isAtLeast(fieldAttrs(column).length, 2)
	})
})
