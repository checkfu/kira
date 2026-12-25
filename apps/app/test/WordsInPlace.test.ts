import { readFileSync, readdirSync } from "node:fs"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { Labels } from "../src/settings/Labels.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { StageMessage, world } from "./world.ts"

// The screens whose words are all in a table (settings/locale/en), so a translation reaches every one.
// A file here may write no words in place; one is added as its words move, and none is taken off.
const MOVED = [
	"settings/Backup.ts",
	"settings/DesignSkill.ts",
	"settings/Import.ts",
	"settings/Labels.ts",
	"settings/Mcp.ts",
	"settings/Profile.ts",
	"settings/PublicLinks.ts",
]

const SRC = new URL("../src/", import.meta.url)

/** Names of products, which are the same in every language. */
const NAMES = new Set(["Claude Code", "Codex", "VS Code", "Gemini CLI"])

/** Text a person would read: a capital and a small letter, then more words or a one-word label. */
const TEXT = /(["`])([A-Z][a-z]+(?:[^"`\n]*[ .…][^"`\n]*)?)\1/gu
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
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("knows words written in place from names in the code", () => {
		assert.deepStrictEqual(
			wordsInPlace(`
				// "Said in a comment"
				h.p.children("No labels yet."), h.button.children(on ? "Archive" : "Restore")
				h.p.children(\`Rename \${name}\`), { _tag: "Typing" }, x._tag === "Sending", "settings.copy"
			`),
			["No labels yet.", "Archive", "Restore", "Rename ${name}"],
		)
	})

	it.each(MOVED)("%s writes none in place", (file) => {
		assert.deepStrictEqual(wordsInPlace(readFileSync(new URL(file, SRC), "utf8")), [])
	})

	it("gives each key once, and every key a use", () => {
		const tables = new URL("settings/locale/en/", SRC)
		const keys = readdirSync(tables).flatMap((file) =>
			Array.from(
				readFileSync(new URL(file, tables), "utf8").matchAll(/"(settings\.[\w.]+)":/gu),
				([, key]) => key ?? "",
			),
		)
		assert.deepStrictEqual(
			keys.filter((key, at) => keys.indexOf(key) !== at),
			[],
		)
		const screens = MOVED.map((file) => readFileSync(new URL(file, SRC), "utf8")).join("\n")
		assert.deepStrictEqual(
			keys.filter((key) => !screens.includes(`"${key}"`)),
			[],
		)
	})
})
