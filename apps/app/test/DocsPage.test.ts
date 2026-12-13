import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { DocsPage } from "../src/DocsPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// The page with no file open, over a real board: it says where to start, and starts one.

const List = Html.component({
	name: "List",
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
							view: () => DocsPage(h, { key: "page", props: { kind: "whiteboard" } }),
						}),
				}),
		}),
})

const whiteboards = (board: ReturnType<typeof world>["board"]) =>
	board.docs.list({ kind: "whiteboard" }).length

describe("the page with no file open", () => {
	it("starts the first file when there is none", async () => {
		const { layer, board } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(List, {})
			yield* page.expect(Locator.text("No whiteboards yet")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "New whiteboard" }))
			yield* TestHost.settle
			assert.strictEqual(whiteboards(board), 1)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// on a phone the sidebar is put away, and with it the only other way to start one
	it("starts another when there are some already", async () => {
		const { layer, board } = world((made) => {
			made.docs.create(
				{ id: "w", kind: "whiteboard", title: "Launch sketch" },
				person(BEA, 2),
				"k1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(List, {})
			yield* page.expect(Locator.text("Pick a whiteboard")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "New whiteboard" }))
			yield* TestHost.settle
			assert.strictEqual(whiteboards(board), 2)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
