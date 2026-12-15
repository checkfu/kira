import { Effect, Layer, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import {
	AnswerBotAsk,
	FRAME_SANDBOX,
	isFramable,
	BrowserLink,
	BROWSER_NOTE,
	HandoffCard,
	HOLDING_NOTE,
	handOf,
	LiveFrame,
} from "../src/BrowserPane.ts"
import type { Hand } from "../src/BrowserPane.ts"
import { AnswerCodeAsk } from "../src/CodeRun.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { StageMessage, world } from "./world.ts"

// The agent's browser, shared by a code session and a bot's chat: who has it is one state; its
// person takes it over, gives it back or says they can't; the live view's link is asked for each
// time the frame shows, and is the frame's alone.

const ASKED = { ask: "evt_1", instructions: "Sign in to the dashboard" }

describe("who has the browser", () => {
	it("is the agent's until it asks, then its person's to take, then theirs until they answer", () => {
		assert.deepStrictEqual(handOf(null, null), { _tag: "Agent" })
		// a take-over of a request nothing makes now is gone with it
		assert.deepStrictEqual(handOf(null, "evt_1"), { _tag: "Agent" })
		assert.deepStrictEqual(handOf(ASKED, null), { _tag: "Asked", ...ASKED })
		assert.deepStrictEqual(handOf(ASKED, "evt_1"), { _tag: "Mine", ...ASKED })
		// they took another request, an earlier one: this one is asked again
		assert.deepStrictEqual(handOf(ASKED, "evt_0"), { _tag: "Asked", ...ASKED })
	})
})

const Stage = (hand: Hand, kind: "code" | "bot", took: Array<string>, answered: Array<string>) =>
	Html.component({
		name: "BrowserStage",
		model: Schema.Struct({}),
		message: StageMessage,
	}).make({
		init: () => ({}),
		update: ($) => $.model,
		view: (h) =>
			LocaleProvider(h, {
				props: { locale: "en", labels: KIRA_WORDS },
				view: () =>
					HandoffCard(h, {
						key: "card",
						props: { kind, id: "code_one", who: "Max", hand },
						onEmit: (event) => {
							if (event._tag === "Took") {
								took.push(event.ask)
							} else {
								answered.push(event.ask)
							}
							return undefined
						},
					}),
			}),
	})

/** The answers the person's choices send, as each kind's service takes them. */
const answering = (sent: Array<string>, failWith: string | null = null) =>
	Layer.mergeAll(
		AnswerCodeAsk.toLayer(
			Effect.succeed(({ ask, allow, why }) =>
				failWith === null
					? Effect.sync(() => void sent.push(`code ${ask} ${allow} ${why ?? "-"}`))
					: Effect.fail(failWith),
			),
		),
		AnswerBotAsk.toLayer(
			Effect.succeed(({ ask, allow, why }) =>
				Effect.sync(() => void sent.push(`bot ${ask} ${allow} ${why ?? "-"}`)),
			),
		),
	)

describe("the card of the agent's request", () => {
	const layer = world().layer

	it("says what it asks, and Take control tells the page; nothing is answered by taking", async () => {
		const took: Array<string> = []
		const sent: Array<string> = []
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage({ _tag: "Asked", ...ASKED }, "code", took, []), {})
			yield* TestHost.settle
			yield* page
				.expect(Locator.text("Max needs you in its browser: Sign in to the dashboard"))
				.toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Take control" }))
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, answering(sent))), Effect.runPromise)
		assert.deepStrictEqual(took, ["evt_1"])
		assert.deepStrictEqual(sent, [])
	})

	it("says it waits while you have it and closing does not give it back; I'm done lets it go on", async () => {
		const answered: Array<string> = []
		const sent: Array<string> = []
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage({ _tag: "Mine", ...ASKED }, "code", [], answered), {})
			yield* TestHost.settle
			yield* page.expect(Locator.text(HOLDING_NOTE)).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "I'm done" }))
			yield* TestHost.settle
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, answering(sent))), Effect.runPromise)
		assert.deepStrictEqual(sent, ["code evt_1 true -"])
		assert.deepStrictEqual(answered, ["evt_1"])
	})

	it("sends a no with the reason in the person's words, to a bot's chat by its own route", async () => {
		const answered: Array<string> = []
		const sent: Array<string> = []
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage({ _tag: "Mine", ...ASKED }, "bot", [], answered), {})
			yield* TestHost.settle
			yield* page.click(HtmlLocator.role("button", { name: "I can't do this" }))
			yield* page.type(HtmlLocator.label("Why you can't"), "It wants a code sent to my phone")
			yield* page.click(HtmlLocator.role("button", { name: "Tell it you can't" }))
			yield* TestHost.settle
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, answering(sent))), Effect.runPromise)
		assert.deepStrictEqual(sent, ["bot evt_1 false It wants a code sent to my phone"])
		assert.deepStrictEqual(answered, ["evt_1"])
	})

	it("says so when the answer could not be taken, and stays to try again", async () => {
		const answered: Array<string> = []
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage({ _tag: "Mine", ...ASKED }, "code", [], answered), {})
			yield* TestHost.settle
			yield* page.click(HtmlLocator.role("button", { name: "I'm done" }))
			yield* TestHost.settle
			yield* page
				.expect(
					Locator.text("It is no longer waiting on this: it was answered, or its turn moved on."),
				)
				.toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide(
				Layer.merge(
					layer,
					answering([], "It is no longer waiting on this: it was answered, or its turn moved on."),
				),
			),
			Effect.runPromise,
		)
		assert.deepStrictEqual(answered, [])
	})
})

const FrameStage = () =>
	Html.component({
		name: "FrameStage",
		model: Schema.Struct({}),
		message: StageMessage,
	}).make({
		init: () => ({}),
		update: ($) => $.model,
		view: (h) =>
			LocaleProvider(h, {
				props: { locale: "en", labels: KIRA_WORDS },
				view: () =>
					LiveFrame(h, {
						key: "frame",
						props: { kind: "bot", id: "chat_x", title: "The browser Max drives" },
					}),
			}),
	})

describe("the live view's frame", () => {
	const layer = world().layer
	const stage = (answerWith: () => Effect.Effect<{ url: string; expiresAt: string }, string>) =>
		Layer.merge(layer, BrowserLink.toLayer(Effect.succeed(answerWith)))

	it("shows the link it is given in a frame that sends no referrer, with what a sign-in lasts", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(FrameStage(), {})
			yield* TestHost.settle
			const frame = Locator.attr("title", "The browser Max drives")
			yield* page.expect(frame).toHaveAttribute("src", "https://live.example/view")
			yield* page.expect(frame).toHaveAttribute("referrerpolicy", "no-referrer")
			yield* page.expect(frame).toHaveAttribute("sandbox", FRAME_SANDBOX)
			yield* page.expect(Locator.text(BROWSER_NOTE)).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide(
				stage(() => Effect.succeed({ url: "https://live.example/view", expiresAt: "x" })),
			),
			Effect.runPromise,
		)
	})

	it("says in words when no link can be had", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(FrameStage(), {})
			yield* TestHost.settle
			yield* page.expect(Locator.text("The browser can't be opened", { exact: false })).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide(stage(() => Effect.fail("It has none open."))),
			Effect.runPromise,
		)
	})
})

describe("the addresses the frame loads", () => {
	it("are on https with no name or password in them, and nothing else", () => {
		assert.isTrue(isFramable("https://live.example/view?t=abc"))
		assert.isFalse(isFramable("http://live.example/view"))
		assert.isFalse(isFramable("javascript:alert(1)"))
		assert.isFalse(isFramable("https://user:secret@live.example/"))
		assert.isFalse(isFramable("data:text/html,hi"))
		assert.isFalse(isFramable("not an address"))
		assert.isFalse(isFramable("//live.example/view"))
	})

	it("get a sandbox that lets the live view run and nothing that reaches out of it", () => {
		assert.deepStrictEqual(FRAME_SANDBOX.split(" "), [
			"allow-scripts",
			"allow-same-origin",
			"allow-forms",
		])
	})
})
