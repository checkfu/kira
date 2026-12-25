import { readFileSync, readdirSync } from "node:fs"
import { assert, describe, it } from "vitest"
import { german } from "../src/settings/locale/german.ts"

// That every key has its German is the types' to say (locale/german.ts). A sentence that lost what
// goes in it, or names something it is not given, reads as fine to them.

const TABLES = new URL("../src/settings/locale/en/", import.meta.url)
const ENGLISH = readdirSync(TABLES).flatMap((file) =>
	Array.from(
		readFileSync(new URL(file, TABLES), "utf8").matchAll(
			/"(settings\.[\w.]+)":\s*(["'])((?:\\.|(?!\2).)*)\2/gu,
		),
		([, key, , text]) => ({ key: key ?? "", text: text ?? "" }),
	),
)
const given = (text: string) =>
	[...new Set(Array.from(text.matchAll(/\{(\w+)\}/gu), ([, name]) => name ?? ""))].toSorted()

describe("German", () => {
	it("puts in each sentence what the English does", () => {
		const words: Readonly<Record<string, string>> = german
		assert.isAbove(ENGLISH.length, 300)
		assert.deepStrictEqual(
			ENGLISH.flatMap(({ key, text }) =>
				given(words[key] ?? "").join() === given(text).join() ? [] : [key],
			),
			[],
		)
	})
})
