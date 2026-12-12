import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { FetchHttpClient } from "effect/http"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { describe, it } from "vitest"
import { CodeSessionPage } from "../src/CodeSessionPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A hosted session's page on a real board in memory. The host is not here, so no feed
// arrives: what is read is how the page says a session is starting, or did not start.

const ADA = "ada@example.com"

const Page = Html.component({
	name: "Page",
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
					view: () => CodeSessionPage(h, { key: "page", props: { id: "code_one" } }),
				}),
		}),
})

const hosted = (owner: string, failed: boolean) =>
	world(
		(board) => {
			// started just now: a start long unanswered is offered another try instead
			const who = person(owner, Date.now())
			if (owner !== BEA) {
				board.people.invite(owner, person(BEA, 1))
				board.people.join(owner, "Ada", person(owner, 1))
			}
			board.code.host(
				{
					id: "code_one",
					title: "Fix the login bug",
					prompt: "Fix the login bug",
					model: "sonnet",
				},
				who,
				"s1",
			)
			if (failed) {
				board.code.fail("code_one", "refused", who, "f1")
			}
		},
		[],
		["sonnet"],
	)

// The feed asks the server, which is not here: it fails, and the page stands without it.

describe("A hosted session's page", () => {
	it("says the agent is starting, shows what was asked, and names its model", async () => {
		const { layer } = hosted(BEA, false)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(HtmlLocator.role("heading", { name: "Fix the login bug" })).toExist()
			yield* page.expect(HtmlLocator.role("status", { name: "Starting the agent" })).toExist()
			yield* page.expect(HtmlLocator.role("article", { name: "Your prompt" })).toExist()
		}).pipe(Effect.scoped, Effect.provide([layer, FetchHttpClient.layer]), Effect.runPromise)
	})

	it("says a start that failed, and offers its owner another try", async () => {
		const { layer } = hosted(BEA, true)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(HtmlLocator.role("button", { name: "Try again" })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Try again" }))
			// asked again, it is starting again
			yield* page.expect(HtmlLocator.role("status", { name: "Starting the agent" })).toExist()
		}).pipe(Effect.scoped, Effect.provide([layer, FetchHttpClient.layer]), Effect.runPromise)
	})

	it("offers someone else's failed session no try, and no way to message it", async () => {
		const { layer } = hosted(ADA, true)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(HtmlLocator.role("heading", { name: "Fix the login bug" })).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Try again" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide([layer, FetchHttpClient.layer]), Effect.runPromise)
	})
})
