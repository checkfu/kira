import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Router } from "effect/ui"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { ChatPage } from "../src/ChatPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// Escape leaves an open thread, as the pane's Close does, from its reply box too; but an Escape
// that something in the pane already answers (an edit given up, a list of names shut) stays there.

const ADA = "ada@example.com"

/** A channel's page at an address that may name a thread. */
const AtThread = Html.component({
	name: "AtThread",
	props: Schema.Struct({ thread: Schema.NullOr(Schema.String) }),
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
							view: () => ChatPage(h, { key: "page", props: { id: "c1", thread: h.props.thread } }),
						}),
				}),
		}),
})

/** A channel with one thread: Bea asks, and Bea answers herself. */
const threaded = () =>
	world((made) => {
		made.people.invite(ADA, person(BEA, 1))
		made.people.join(ADA, "Ada", person(ADA, 1))
		made.channels.create({ id: "c1", title: "general" }, person(BEA, 2), "c1")
		made.messages.post(
			{ id: "m1", homeType: "channel", home: "c1", body: "Ship it?" },
			person(BEA, 3),
			"m1",
		)
		made.messages.post(
			{ id: "r1", homeType: "channel", home: "c1", body: "Not yet", parent: "m1" },
			person(BEA, 4),
			"r1",
		)
	})

const pane = HtmlLocator.role("complementary", { name: "Thread" })
const replyBox = Locator.inside(HtmlLocator.label("Write a reply"), Locator.tag("textarea"))
const where = Effect.gen(function* () {
	const router = yield* Router.Router
	return router.location().url
})

describe("Escape in an open thread", () => {
	// SEEN in a browser: Escape in the reply box left the thread open; only Close shut it
	it("closes it from its reply box, as Close does", async () => {
		const url = await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AtThread, { thread: "m1" })
			yield* page.expect(pane).toHaveText(/Ship it\?.*Not yet/u)
			yield* page.focus(replyBox)
			yield* page.press("Escape")
			yield* TestHost.settle
			return yield* where
		}).pipe(Effect.scoped, Effect.provide(threaded().layer), Effect.runPromise)
		assert.strictEqual(url, "/chat/c1")
	})

	it("gives up an edit in the pane first, and leaves the thread open", async () => {
		const url = await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AtThread, { thread: "m1" })
			// the reply is drawn only in the pane
			const reply = Locator.attr("id", "message-r1")
			yield* page.expect(pane).toHaveText(/Not yet/u)
			yield* page.click(Locator.inside(reply, HtmlLocator.role("button", { name: "Edit" })))
			const field = Locator.inside(pane, HtmlLocator.label("Message"))
			yield* page.expect(field).toExist()
			yield* page.focus(field)
			yield* page.press("Escape")
			yield* TestHost.settle
			yield* page.expect(field).toBeAbsent()
			yield* page.expect(pane).toExist()
			return yield* where
		}).pipe(Effect.scoped, Effect.provide(threaded().layer), Effect.runPromise)
		assert.notStrictEqual(url, "/chat/c1")
	})

	it("shuts the emoji picker first, and leaves the thread open", async () => {
		const url = await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AtThread, { thread: "m1" })
			const reply = Locator.attr("id", "message-r1")
			yield* page.expect(pane).toHaveText(/Not yet/u)
			yield* page.click(
				Locator.inside(reply, HtmlLocator.role("button", { name: "Add a reaction" })),
			)
			yield* page.expect(HtmlLocator.role("button", { name: "React with 👍" })).toExist()
			yield* page.press("Escape")
			yield* TestHost.settle
			yield* page.expect(pane).toExist()
			return yield* where
		}).pipe(Effect.scoped, Effect.provide(threaded().layer), Effect.runPromise)
		assert.notStrictEqual(url, "/chat/c1")
	})
})
