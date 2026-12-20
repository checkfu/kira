import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { IssuesPage } from "../src/IssuesPage.ts"
import { chosenOf } from "../src/ListAddress.ts"
import { NowProvider } from "../src/Now.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN 2026-12-19 (KIR-1407): Actions → Archive on 50 or more issues sent one edit for each, and
// every one read the projects and the counts again while the rest were on their way: the reads
// restarted without settling, ten times in a row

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
						Toaster(h, {
							children: [
								IssuesPage(h, {
									key: "page",
									props: { project: null, list: "all", layout: "list", chosen: chosenOf({}) },
								}),
							],
						}),
				}),
		}),
})

describe("archiving many issues from the actions", () => {
	it("is one ask: every issue is archived, and the reads settle", async () => {
		const { layer, board } = world((made) => {
			for (let n = 1; n <= MANY; n++) {
				made.issues.file({ id: `issue_${n}`, title: `Issue ${n}` }, person(BEA, n + 1), `k${n}`)
			}
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllIssues, {})
			yield* page.expect(Locator.text(`Issue ${MANY}`)).toExist()
			yield* page.press("j", { code: "KeyJ" })
			yield* page.press("a", { code: "KeyA", meta: true })
			yield* page.expect(Locator.text(`${MANY} selected`)).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Actions" }))
			yield* page.click(
				HtmlLocator.role("option", { name: new RegExp(`Archive ${MANY} issues`, "u") }),
			)
			yield* TestHost.settle
			yield* page.expect(Locator.text(`Archived ${MANY} issues`)).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
		const archived = Array.from({ length: MANY }, (_, at) => board.issues.get(`issue_${at + 1}`))
		assert.strictEqual(archived.filter((issue) => issue?.archived === true).length, MANY)
	})
})
