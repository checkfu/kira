import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { MentionedIn } from "../src/MentionedIn.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN (KIR-1380): after the prefix was renamed, a doc that named an issue by its old key ("KIR-1")
// was in no "Mentioned in" on the issue's page

const Listed = Html.component({
	name: "Listed",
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
							view: () => MentionedIn(h, { key: "in", props: { id: "i1", number: 1 } }),
						}),
				}),
		}),
})

const renamed = () =>
	world((board) => {
		board.issues.file({ id: "i1", title: "Fix the login" }, person(BEA, 2), "i1")
		board.docs.create(
			{ id: "d", title: "Launch plan", text: "Read [KIR-1](/issue/KIR-1) first.\n" },
			person(BEA, 3),
			"d",
		)
		board.prefixes.set("KRA", "KIR", person(BEA, 4), "p1")
	})

describe("an issue named in a doc by a prefix the workspace had before", () => {
	it("lists the doc under the issue's Mentioned in", async () => {
		const { layer } = renamed()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Listed, {})
			const listed = HtmlLocator.role("region", { name: "Mentioned in" })
			yield* page.expect(Locator.inside(listed, Locator.text("Launch plan"))).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})
