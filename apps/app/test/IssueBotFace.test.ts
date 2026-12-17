import type { Board } from "@kira/board/Board"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Router } from "effect/ui"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { IssuePage } from "../src/IssuePage.ts"
import { NowProvider } from "../src/Now.ts"
import { AppRoute } from "../src/routes.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// The bot an issue is given to is drawn by its own face in the issue's properties and in the picker
// that gives it, as in the Bots list and a chat. An app someone connected has no face: the spark.

const MAX = `agent_${"d".repeat(32)}`
const CLAUDE = `agent_${"c".repeat(32)}`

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

/** A bot's face at rest, as the kit draws one. */
const face = Locator.attr("data-state", "idle")
const properties = HtmlLocator.role("button", { name: /Delegate/u })
const choice = (name: string) => HtmlLocator.role("menuitem", { name })

/** Max, a bot made in kira, and Claude, an app connected, with an issue given to one of them. */
const givenTo = (bot: string) => (board: Board) => {
	const bea = person(BEA, 2)
	board.hosted.make({ id: MAX, name: "Max", emoji: "drop-blue", instructions: "" }, bea, null)
	board.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 3)
	board.bots.connect(CLAUDE, "Claude", person(BEA, 4))
	board.issues.file({ id: "i1", title: "Login breaks", status: "todo" }, bea, "i1")
	board.issues.edit("i1", "delegate", null, bot, person(BEA, 10), "d1")
}

const opened = Effect.gen(function* () {
	const router = yield* Router.Router
	yield* router.push(AppRoute.Issue({ params: { key: "KIR-1", slug: "login-breaks" } }))
	return yield* HtmlPlay.make(TheIssue, {})
})

describe("the bot an issue is given to", () => {
	it("has its own face in the properties and the picker, where an app keeps the spark", () =>
		Effect.gen(function* () {
			const page = yield* opened
			yield* page.expect(Locator.inside(properties, face)).toExist()
			yield* page.click(properties)
			yield* page.expect(Locator.inside(choice("Max"), face)).toExist()
			yield* page.expect(choice("Claude")).toExist()
			yield* page.expect(Locator.inside(choice("Claude"), face)).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide(withOutside(world(givenTo(MAX)).layer)),
			Effect.runPromise,
		))

	it("is the spark for an app someone connected", () =>
		Effect.gen(function* () {
			const page = yield* opened
			yield* page.expect(Locator.inside(properties, Locator.text("Claude"))).toExist()
			yield* page.expect(Locator.inside(properties, face)).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide(withOutside(world(givenTo(CLAUDE)).layer)),
			Effect.runPromise,
		))
})
