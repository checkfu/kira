import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { Router } from "effect/ui"
import { assert, describe, it } from "vitest"
import { CodeTerminalPage } from "../src/CodeTerminalPage.ts"
import { channelHref } from "../src/routes.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A session's page on a real board in memory. Its machine has no line here, so the
// session waits to start and no terminal is drawn: what is read is the page round it.

const STUDIO = `machine_${"a".repeat(32)}`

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
					view: () => CodeTerminalPage(h, { key: "page", props: { id: "code_one" } }),
				}),
		}),
})

const seeded = (says: ReadonlyArray<readonly [id: string, channel: string, body: string]>) =>
	world((board) => {
		const bea = person(BEA, 2)
		board.machines.connect({ id: STUDIO, name: "Studio" }, bea)
		board.code.start(
			{ id: "code_one", title: "Fix the login bug", machine: STUDIO, harness: "codex" },
			bea,
			"s1",
		)
		board.channels.create({ id: "c1", title: "general" }, bea, "c1")
		board.channels.create({ id: "c2", title: "launch" }, bea, "c2")
		for (const [id, channel, body] of says) {
			board.messages.post({ id, homeType: "channel", home: channel, body }, bea, id)
		}
	})

describe("A session's page", () => {
	it("links to where the session was talked about, each place once", async () => {
		const { layer } = seeded([
			["m1", "c1", "Look at /code/code_one"],
			["m2", "c1", "again: /code/code_one"],
			["m3", "c2", "for launch, /code/code_one"],
		])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			const discussed = HtmlLocator.role("navigation", { name: "Discussed in" })
			yield* page.expect(discussed).toExist()
			yield* page.expect(Locator.inside(discussed, HtmlLocator.role("link"))).toHaveCount(2)
			yield* page
				.expect(Locator.inside(discussed, HtmlLocator.role("link", { name: "# general" })))
				.toHaveAttribute("href", channelHref("c1"))
			yield* page
				.expect(Locator.inside(discussed, HtmlLocator.role("link", { name: "# launch" })))
				.toHaveAttribute("href", channelHref("c2"))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("shares the session in a channel: its address is said there, and the person is taken there", async () => {
		const { board, layer } = seeded([])
		const at = await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.click(HtmlLocator.role("button", { name: "Share in chat" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "# launch" }))
			const router = yield* Router.Router
			return router.location().url
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(
			board.messages.thread("channel", "c2").map((message) => [message.author, message.body]),
			[[BEA, "Fix the login bug /code/code_one"]],
		)
		assert.strictEqual(at, channelHref("c2"))
		// and so the session says it was talked about there
		assert.deepStrictEqual(
			board.messages.naming("code_one", 20).map((message) => message.home),
			["c2"],
		)
	})

	it("says nothing of it when no message names the session", async () => {
		const { layer } = seeded([["m1", "c1", "nothing about a session"]])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(HtmlLocator.role("heading", { name: "Fix the login bug" })).toExist()
			yield* page.expect(HtmlLocator.role("navigation", { name: "Discussed in" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
