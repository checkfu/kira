import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { ToastProvider } from "effect/ui/kit"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { ChatPage } from "../src/ChatPage.ts"
import { NowProvider } from "../src/Now.ts"
import { PressedListSpace } from "../src/ThreadPanel.ts"
import { pressGivesField } from "../src/ui/uicontext/components/Composer.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN in Chat: with a picture attached the message box grew, a click where it had been landed on
// the list of messages, and the next keys ran the page's shortcuts ("C" opened New issue). The box
// keeps the caret when a file is attached, and a press in the list that is not on a control gives
// the caret back to the box (which presses those are: ListPressCaret.test.ts).

const General = Html.component({
	name: "General",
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
							view: () => ChatPage(h, { key: "page", props: { id: "c1" } }),
						}),
				}),
		}),
})

const seeded = () =>
	world((board) => {
		board.channels.create({ id: "c1", title: "general" }, person(BEA, 2), "c1")
		board.messages.post(
			{ id: "m1", homeType: "channel", home: "c1", body: "Hello" },
			person(BEA, 3),
			"m1",
		)
	})

/** The part of the box's focus mount these tests read: what it asks its field to reveal. */
const RevealArgs = Schema.Struct({ reveal: Schema.optional(Schema.String) })

/** What the channel's box asks its field to reveal: the caret, in view, each time this changes. */
const reveals = Effect.gen(function* () {
	const { host } = yield* TestHost.TestHost
	return host
		.mounts()
		.filter((m) => m.mount.name === "Composer.FocusDraft")
		.map((m) => Schema.decodeUnknownSync(RevealArgs)(m.mount.args).reveal)
})

const box = HtmlLocator.role("combobox", { name: "Message the channel" })

describe("the channel's message box", () => {
	it("keeps the caret when a file is attached", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(General, {})
			yield* page.expect(Locator.text("Hello")).toExist()
			yield* page.expect(box).toBeFocused(false)
			yield* page.change(HtmlLocator.label("Attach files"), {
				files: [new File(["notes"], "notes.txt", { type: "text/plain" })],
			})
			yield* TestHost.settle
			yield* page.expect(Locator.text("notes.txt")).toExist()
			yield* page.expect(box).toBeFocused()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("takes the caret back on a press in the list", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(General, {})
			yield* page.expect(Locator.text("Hello")).toExist()
			yield* page.expect(box).toBeFocused(false)
			const before = yield* reveals
			// what the list's own listener sends for a press that is not on a control
			yield* page.mounted(PressedListSpace, undefined)
			// the box is asked to take the caret, in view, anew: once per press
			const once = yield* reveals
			assert.notDeepEqual(once, before)
			yield* page.mounted(PressedListSpace, undefined)
			assert.notDeepEqual(yield* reveals, once)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

// SEEN in a coding session: a press on the card's edge, or in the blank beside its buttons, left the
// caret nowhere, and what was typed next ran the page's keys. The test host runs no listeners, so
// the rule is pinned here as the listener reads it off the press (what is a control, and that the
// list reads it the same: ListPressCaret.test.ts).
describe("a press on the message box's card", () => {
	const plain = { button: 0, onControl: false, disabled: false } as const
	it.each([
		["on its padding, or the blank beside its buttons", true, plain],
		["on a control", false, { ...plain, onControl: true }],
		["with another button of the mouse", false, { ...plain, button: 2 }],
		["while the box takes no words", false, { ...plain, disabled: true }],
	] as const)("%s: the field takes the caret: %s", (_, gives, press) => {
		assert.equal(pressGivesField(press), gives)
	})
})
