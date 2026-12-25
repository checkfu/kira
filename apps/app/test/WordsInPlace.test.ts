import { readFileSync, readdirSync } from "node:fs"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { Labels } from "../src/settings/Labels.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { withOutside } from "./outside.ts"
import { StageMessage, world } from "./world.ts"

// Every file of Settings has its words in a table (settings/locale/en), so a translation reaches
// each one. These have not moved yet: a file leaves this list as its words do, and none joins it.
const NOT_YET = [
	"Appearance.ts",
	"Door.ts",
	"GitHub.ts",
	"HostHook.ts",
	"McpClients.ts",
	"Members.ts",
	"Models.ts",
	"Notifications.ts",
	"OwnColors.ts",
	"Workspace.ts",
]

const SETTINGS = new URL("../src/settings/", import.meta.url)
const TABLES = new URL("locale/en/", SETTINGS)
const read = (file: string, from = SETTINGS) => readFileSync(new URL(file, from), "utf8")
const MOVED = readdirSync(SETTINGS).filter(
	(file) => file.endsWith(".ts") && !NOT_YET.includes(file),
)

/** Names of products, which are the same in every language. */
const NAMES = new Set(["Claude Code", "Codex", "VS Code", "Gemini CLI"])

/** Text a person would read: one capitalised word, or a sentence, which may start with kira's name. */
const TEXT = /(["'`])([A-Z][a-z]+[.…]?|(?:[A-Z]|kira )(?:(?!\1).)*[ …](?:(?!\1).)*)\1/gu
/** Where a capitalised word is a name in the code: a message's or a state's tag. */
const CODE = /(?:_tag(?::| ===| !==) |TaggedStruct\()$/u

const wordsInPlace = (source: string): ReadonlyArray<string> => {
	const code = source.replaceAll(/\/\*[\s\S]*?\*\//gu, "").replaceAll(/^\s*\/\/.*$/gmu, "")
	return Array.from(code.matchAll(TEXT))
		.filter((found) => !CODE.test(code.slice(Math.max(0, found.index - 20), found.index)))
		.map((found) => found[2] ?? "")
		.filter((text) => !NAMES.has(text))
}

/** Labels under a few made-up words, as a translation would give them. */
const Translated = Html.component({
	name: "Translated",
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: {
				locale: "de",
				labels: { "settings.labels.lede": "Wozu Etiketten da sind.", "settings.create": "Anlegen" },
			},
			view: () => Toaster(h, { children: [Labels(h, { key: "labels" })] }),
		}),
})

describe("words on a screen", () => {
	it("shows a translation's words, and English where it has none", async () => {
		const { layer } = world(() => undefined)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Translated, {})
			yield* page.expect(Locator.text("Wozu Etiketten da sind.")).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Anlegen" })).toExist()
			yield* page.expect(HtmlLocator.label("New label's name")).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("knows words written in place from names in the code", () => {
		assert.deepStrictEqual(
			wordsInPlace(`
				// "Said in a comment"
				h.p.children("No labels yet."), h.button.children(on ? "Archive" : "Restore")
				h.p.children("A label's name."), h.p.children('kira says "yes"'), h.span.children("SKILL.md")
				h.p.children(\`Rename \${name}\`), { _tag: "Typing" }, x._tag === "Sending", "settings.copy"
			`),
			[
				"No labels yet.",
				"Archive",
				"Restore",
				"A label's name.",
				'kira says "yes"',
				"Rename ${name}",
			],
		)
	})

	it.each(MOVED)("settings/%s writes none in place", (file) => {
		assert.deepStrictEqual(wordsInPlace(read(file)), [])
	})

	it.each(NOT_YET)("settings/%s still does, or leaves the list", (file) => {
		assert.isNotEmpty(wordsInPlace(read(file)))
	})

	// without it a component's words stay English whatever the reader's language
	it("reads the locale in every component that has words in a table", () => {
		const deaf = MOVED.filter((file) => {
			const source = read(file)
			return (
				source.includes("wordsOf(") &&
				source.split("Html.component({").length !== source.split("locale: localeSource").length
			)
		})
		assert.deepStrictEqual(deaf, [])
	})

	it("gives each key once, and every key a use", () => {
		const keys = readdirSync(TABLES).flatMap((file) =>
			Array.from(read(file, TABLES).matchAll(/"(settings\.[\w.]+)":/gu), ([, key]) => key ?? ""),
		)
		assert.strictEqual(new Set(keys).size, keys.length)
		const screens = MOVED.map((file) => read(file)).join("\n")
		assert.deepStrictEqual(
			keys.filter((key) => !screens.includes(`"${key}"`)),
			[],
		)
	})
})
