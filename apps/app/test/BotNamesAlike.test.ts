import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Router } from "effect/ui"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { describe, it } from "vitest"
import { IssuePage } from "../src/IssuePage.ts"
import { IssuesPage } from "../src/IssuesPage.ts"
import { NowProvider } from "../src/Now.ts"
import { AppRoute } from "../src/routes.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// Two of a person's bots can share an app's name: an app connected again after it was
// disconnected, or connected twice. Each has one name, the door's too (KIR-1209): the first
// connection the app's name, each later one numbered in the order they were made ("Rex 2"); one
// no longer connected says so.

const OLD_REX = `agent_${"a".repeat(32)}`
const REX = `agent_${"b".repeat(32)}`
const SECOND_REX = `agent_${"c".repeat(32)}`
const CLAUDE = `agent_${"d".repeat(32)}`

/** Noon on a day of December 2026: one day in any time zone. */
const on = (day: number) => Date.UTC(2026, 11, day, 12)

/** The issue list as the shell draws it: under the words, the clock and the toasts. */
const TheList = Html.component({
	name: "TheList",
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
									props: { project: null, list: "all", layout: "list" },
								}),
						}),
				}),
		}),
})

/** An issue's page as the shell draws it. */
const TheIssue = Html.component({
	name: "TheIssue",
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
							view: () => IssuePage(h, { key: "page", props: { number: 1 } }),
						}),
				}),
		}),
})

/** A bot offered in an open picker: one is picked at a time */
const choice = (name: string) => HtmlLocator.role("menuitem", { name })

describe("bots that share a name", () => {
	it("are numbered in the filter, a disconnected one says so, a unique name stays bare", async () => {
		const { layer } = world((board) => {
			board.issues.file({ id: "issue_a", title: "Login breaks" }, person(BEA, 2), "k1")
			board.bots.connect(OLD_REX, "Rex", person(BEA, 3))
			board.bots.disconnect(OLD_REX, person(BEA, 4))
			board.bots.connect(REX, "Rex", person(BEA, 5))
			board.bots.connect(CLAUDE, "Claude", person(BEA, 6))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheList, {})
			yield* page.click(HtmlLocator.role("button", { name: "Filter" }))
			yield* page.click(HtmlLocator.role("menuitemcheckbox", { name: "Handed to a bot" }))
			// the one disconnected says so; the one connected now is the second Rex
			yield* page.expect(choice("Rex · disconnected")).toExist()
			yield* page.expect(choice("Rex 2")).toHaveCount(1)
			yield* page.expect(choice("Claude")).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("are numbered in the issue's picker, which offers no disconnected one", async () => {
		const { layer } = world((board) => {
			board.issues.file({ id: "issue_a", title: "Login breaks" }, person(BEA, 2), "k1")
			board.bots.connect(OLD_REX, "Rex", person(BEA, on(1)))
			board.bots.disconnect(OLD_REX, person(BEA, on(2)))
			board.bots.connect(REX, "Rex", person(BEA, on(3)))
			board.bots.connect(SECOND_REX, "Rex", person(BEA, on(4)))
			board.bots.connect(CLAUDE, "Claude", person(BEA, on(5)))
		})
		await Effect.gen(function* () {
			const router = yield* Router.Router
			yield* router.push(AppRoute.Issue({ params: { key: "KIR-1", slug: "login-breaks" } }))
			const page = yield* HtmlPlay.make(TheIssue, {})
			const assign = HtmlLocator.role("button", { name: "Assign" })
			yield* page.expect(assign).toExist()
			yield* page.click(assign)
			yield* page.expect(choice("Rex 2")).toExist()
			yield* page.expect(choice("Rex 3")).toExist()
			yield* page.expect(choice("Claude")).toExist()
			// work goes to a bot connected now: the disconnected one is not offered
			yield* page.expect(choice("Rex · disconnected")).toBeAbsent()
			yield* page.expect(choice("Rex")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})
