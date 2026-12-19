import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { IssuesPage } from "../src/IssuesPage.ts"
import { chosenOf } from "../src/ListAddress.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN 2026-12-19 (KIR-1374): with more issues than one page, Cmd+A selected only the rows loaded so
// far ("100 selected" under "Backlog 200"), so a change meant for every issue reached half.

const MANY = 150

const AllIssues = Html.component({
	name: "AllIssues",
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
								IssuesPage(h, {
									key: "page",
									props: { project: null, list: "all", layout: "list", chosen: chosenOf({}) },
								}),
						}),
				}),
		}),
})

describe("Cmd+A in a list longer than one page", () => {
	it("selects every issue the list holds, so the actions offer a change to all of them", async () => {
		const { layer } = world((board) => {
			for (let n = 1; n <= MANY; n++) {
				board.issues.file({ id: `issue_${n}`, title: `Issue ${n}` }, person(BEA, n + 1), `k${n}`)
			}
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllIssues, {})
			yield* page.expect(Locator.text(`Issue ${MANY}`)).toExist()
			yield* page.press("j", { code: "KeyJ" })
			yield* page.press("a", { code: "KeyA", meta: true })
			yield* page.expect(Locator.text(`${MANY} selected`)).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Actions" }))
			yield* page
				.expect(HtmlLocator.role("option", { name: new RegExp(`Archive ${MANY} issues`, "u") }))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})
