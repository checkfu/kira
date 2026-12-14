import { readFileSync } from "node:fs"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { ToastProvider } from "effect/ui/kit"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { DocsSidebar } from "../src/DocsSidebar.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { StageMessage, world } from "./world.ts"

// SEEN in a look across the apps: sidebars held sentences ("No docs yet.") where every other
// part of a sidebar is a row, and Chat's search field was an outlined box among quiet rows. A
// sidebar with nothing in a section has its New row and nothing more; Chat's search is a row,
// with no ring at rest and the focus ring when it has the caret.

const source = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8")
/** The style `name` in a file's `stylex.create`, as written over lines of its own. */
const style = (file: string, name: string) =>
	new RegExp(`^\\t${name}: \\{\\n([\\s\\S]*?)^\\t\\},?$`, "mu").exec(file)?.[1] ?? ""

const kindOf = (kind: "doc" | "design" | "whiteboard") =>
	Html.component({
		name: "Sidebar",
		model: Schema.Struct({}),
		message: StageMessage,
	}).make({
		init: () => ({}),
		update: ($) => $.model,
		view: (h) =>
			LocaleProvider(h, {
				props: { locale: "en", labels: KIRA_WORDS },
				view: () =>
					NowProvider(h, {
						key: "now",
						view: () =>
							ToastProvider(h, {
								props: {},
								view: () => DocsSidebar(h, { key: "sidebar", props: { kind, current: null } }),
							}),
					}),
			}),
	})

describe("a sidebar with nothing in it yet", () => {
	for (const [kind, words, create] of [
		["doc", "No docs yet.", "New doc"],
		["design", "No designs yet.", "New design"],
		["whiteboard", "No whiteboards yet.", "New whiteboard"],
	] as const) {
		it(`has its ${create} row and no sentence (${kind})`, async () => {
			const { layer } = world(() => {})
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(kindOf(kind), {})
				yield* TestHost.settle
				yield* page.expect(HtmlLocator.role("button", { name: create })).toExist()
				yield* page.expect(Locator.text(words)).toBeAbsent()
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		})
	}
})

describe("Chat's search field in its sidebar", () => {
	const chat = source("ChatSidebar.ts")

	it("is a quiet row: no ring at rest, the focus ring with the caret", () => {
		const field = style(chat, "searchField")
		assert.notEqual(field, "")
		assert.match(field, /borderColor: \{\n\t\t\tdefault: "transparent",/u)
		assert.match(field, /":focus-visible": color\.focusRing,/u)
		assert.match(field, /blockSize: density\.navRow,/u)
	})

	it("is the kit's field with that style, keeping its name and its one-press clear", () => {
		assert.match(chat, /Input\(h, \{ style: styles\.searchField \}\)\n\t+\.ref\(SearchField\)/u)
		assert.include(chat, '"aria-label": "Search messages",')
		assert.include(
			chat,
			'.on("change", ({ value }) => ChatSidebarMessage.ChangedQuery({ query: value }))',
		)
	})
})
