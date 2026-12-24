import type { Actor } from "@kira/board/Values"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { ToastProvider } from "effect/ui/kit"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { DocPage } from "../src/DocPage.ts"
import { NowProvider } from "../src/Now.ts"
import { AttachEditor } from "../src/ui/uicontext/components/EditorMount.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A doc a bot keeps: its charts are counted when it is read, and it says who keeps them.

const WholeDoc = Html.component({
	name: "WholeDoc",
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
							view: () =>
								DocPage(h, { key: "page", props: { id: "doc_a", site: "https://kira.test" } }),
						}),
				}),
		}),
})

/** What a chart's block says. */
interface ChartAsk {
	readonly title: string
	readonly view: string
	readonly group: string
	readonly shape?: string
}
const chart = (asked: ChartAsk) => `\`\`\`kira-chart\n${JSON.stringify(asked)}\n\`\`\``
const TEXT = [
	"This week.",
	chart({ title: "By status", view: "lake_issues", group: "status", shape: "table" }),
	chart({ title: "By nothing", view: "lake_issues", group: "no_such_column" }),
].join("\n\n")

const bot = (outside: boolean): Actor => ({
	by: "agent_rex",
	kind: "agent",
	for: BEA,
	door: "mcp",
	at: 20,
	...(outside ? { outside: true } : {}),
})

/** The doc open, with its editor live. */
const opened = Effect.gen(function* () {
	const page = yield* HtmlPlay.make(WholeDoc, {})
	yield* page.mounted(AttachEditor, { _tag: "Live" })
	yield* TestHost.settle
	return page
})

const kept = (by: Actor) =>
	withOutside(
		world((board) => {
			board.issues.file({ id: "i1", title: "One" }, person(BEA, 2), "k-i1")
			board.docs.create({ id: "doc_a", title: "Status", text: TEXT }, by, "k-d1")
		}).layer,
	)
const table = HtmlLocator.role("table", { name: "By status" })

describe("a live chart in a doc", () => {
	it("is counted for its reader, says why one can't be, and names the bot that keeps it", () =>
		Effect.gen(function* () {
			const page = yield* opened
			const root = page.root.container
			assert.include(Locator.textOf(Locator.get(root, table)), "1")
			assert.include(
				Locator.textOf(Locator.get(root, HtmlLocator.role("region", { name: "By nothing" }))),
				"no_such_column",
			)
			assert.match(Locator.textOf(root), /Kept by .*, last changed/u)
			assert.notInclude(Locator.textOf(root), "unconfirmed")
		}).pipe(Effect.scoped, Effect.provide(kept(bot(false))), Effect.runPromise))

	it("is unconfirmed when its bot had read words from outside", () =>
		Effect.gen(function* () {
			const page = yield* opened
			assert.include(Locator.textOf(page.root.container), "unconfirmed")
		}).pipe(Effect.scoped, Effect.provide(kept(bot(true))), Effect.runPromise))

	it("is text once Edit as text is pressed", () =>
		Effect.gen(function* () {
			const page = yield* opened
			assert.notInclude(Locator.textOf(page.root.container), "Kept by")
			yield* page.click(HtmlLocator.role("button", { name: "Edit By status as text" }))
			yield* page.expect(HtmlLocator.role("region", { name: "By status" })).toBeAbsent()
			yield* page.expect(HtmlLocator.role("region", { name: "By nothing" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(kept(person(BEA, 20))), Effect.runPromise))
})
