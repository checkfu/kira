import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { describe, it } from "vitest"
import { DocPage } from "../src/DocPage.ts"
import { NowProvider } from "../src/Now.ts"
import { AttachEditor } from "../src/ui/uicontext/components/EditorMount.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN: blocks chosen with their handles and cut (or copied) while the clipboard refused them were
// kept, and nothing said why. The editor reports the refusal and the page says so in a toast.

const TheDoc = Html.component({
	name: "TheDoc",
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
						Toaster(h, {
							children: DocPage(h, { key: "page", props: { id: "d", site: "https://kira.test" } }),
						}),
				}),
		}),
})

const launch = () =>
	world((made) => {
		made.docs.create({ id: "d", title: "Plan", text: "Before.\n" }, person(BEA, 2), "k")
	})

describe("blocks the clipboard refused", () => {
	it("say why a cut took nothing out", async () => {
		const { layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.mounted(AttachEditor, { _tag: "Live" })
			yield* page.mounted(AttachEditor, { _tag: "RefusedCopy", cut: true })
			yield* TestHost.settle
			yield* page.expect(Locator.text("Couldn't copy to the clipboard. Nothing was cut.")).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("say why a copy did not go", async () => {
		const { layer } = launch()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.mounted(AttachEditor, { _tag: "Live" })
			yield* page.mounted(AttachEditor, { _tag: "RefusedCopy", cut: false })
			yield* TestHost.settle
			yield* page.expect(Locator.text("Couldn't copy to the clipboard.")).toExist()
			yield* page.expect(Locator.text("Nothing was cut.", { exact: false })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})
