import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { Locator, TestHost } from "effect/ui/testing"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { assert, describe, it } from "vitest"
import type { HomeType } from "@kira/board/Messages"
import { LiveIssues } from "../src/LiveIssues.ts"
import { NowProvider } from "../src/Now.ts"
import { ThreadPanel } from "../src/ThreadPanel.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// ↑ in an empty message box opens the last thing I said there for editing, as the Edit button
// does; someone else's messages are passed over.

/** A thread as the shell draws it, beside what listens for the pulse. */
const stage = (homeType: HomeType, home: string) =>
	Html.component({
		name: "Stage",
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
									h.div.children(
										LiveIssues(h, { key: "live" }),
										ThreadPanel(h, { key: "thread", props: { homeType, home, archived: false } }),
									),
							}),
					}),
			}),
	})

const ADA = "ada@example.com"

describe("↑ in an empty message box", () => {
	it("edits the last message I said in the channel", async () => {
		const { layer } = world((board) => {
			board.people.invite(ADA, person(BEA, 1))
			board.people.join(ADA, "Ada", person(ADA, 2))
			board.channels.create({ id: "c1", title: "general" }, person(BEA, 3), "c1")
			const say = (id: string, by: string, at: number, body: string) =>
				board.messages.post({ id, homeType: "channel", home: "c1", body }, person(by, at), id)
			say("m1", BEA, 10, "First of mine")
			say("m2", BEA, 11, "Last of mine")
			say("m3", ADA, 12, "Ada after")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage("channel", "c1"), {})
			const box = HtmlLocator.role("combobox", { name: "Message the channel" })
			yield* page.expect(Locator.text("Ada after")).toExist()
			yield* page.keydown(box, "ArrowUp")
			yield* page.expect(HtmlLocator.label("Message")).toHaveValue("Last of mine")
			// Enter saves what was typed; the box closes on the new words
			yield* page.type(HtmlLocator.label("Message"), "Last of mine, fixed")
			yield* page.keydown(HtmlLocator.label("Message"), "Enter")
			yield* page.expect(Locator.text("Last of mine, fixed")).toExist()
			yield* page.expect(HtmlLocator.label("Message")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("does nothing while the box has words in it", async () => {
		const { layer } = world((board) => {
			board.channels.create({ id: "c1", title: "general" }, person(BEA, 3), "c1")
			board.messages.post(
				{ id: "m1", homeType: "channel", home: "c1", body: "Mine" },
				person(BEA, 10),
				"m1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage("channel", "c1"), {})
			const box = HtmlLocator.role("combobox", { name: "Message the channel" })
			yield* page.expect(Locator.text("Mine")).toExist()
			yield* page.type(box, "half a thought")
			yield* page.keydown(box, "ArrowUp")
			yield* page.expectIgnored()
			yield* page.expect(HtmlLocator.label("Message")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("the box a posted message is rewritten in", () => {
	const edit = HtmlLocator.label("Message")
	const box = HtmlLocator.role("combobox", { name: "Message the channel" })
	/** What is offered is asked for a moment after the typing stops. */
	const asked = Effect.gen(function* () {
		yield* TestHost.settle
		yield* TestClock.adjust("1 second")
		yield* TestHost.settle
	})

	it.each(["Edit", "ArrowUp"])(
		"keeps my draft and the other device's change after opening with %s",
		async (how) => {
			const original = `Thanks @${ADA}`
			const { board, layer, nudge } = world((made) => {
				made.people.invite(ADA, person(BEA, 1))
				made.people.join(ADA, "Ada", person(ADA, 2))
				made.channels.create({ id: "c1", title: "general" }, person(BEA, 3), "c1")
				made.messages.post(
					{ id: "m1", homeType: "channel", home: "c1", body: original },
					person(BEA, 10),
					"m1",
				)
			})
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(stage("channel", "c1"), {})
				yield* page.expect(Locator.text("@Ada")).toExist()
				if (how === "Edit") {
					yield* page.click(HtmlLocator.role("button", { name: "Edit" }))
				} else {
					yield* page.keydown(box, "ArrowUp")
				}
				yield* page.expect(edit).toHaveValue("Thanks @Ada")
				yield* page.type(edit, "Thanks @Ada for reviewing")
				board.messages.edit(
					"m1",
					"body",
					original,
					`Phone edit for @${ADA}`,
					person(BEA, 11),
					"phone",
				)
				yield* nudge("c1")
				yield* TestHost.settle
				if (how === "Edit") {
					yield* page.submit(edit)
				} else {
					yield* page.keydown(edit, "Enter")
				}
				assert.strictEqual(board.messages.get("m1")?.body, `Phone edit for @${ADA}`)
				yield* page.expect(edit).toHaveValue("Thanks @Ada for reviewing")
				yield* page.click(HtmlLocator.role("button", { name: "Cancel" }))
				yield* page.click(HtmlLocator.role("button", { name: "Edit" }))
				yield* page.expect(edit).toHaveValue("Phone edit for @Ada")
				yield* page.type(edit, "Reviewed by @Ada today")
				yield* page.submit(edit)
				assert.strictEqual(board.messages.get("m1")?.body, `Reviewed by @${ADA} today`)
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		},
	)

	it("offers people and things at an @ or #, and Enter takes one before it saves", async () => {
		const { board, layer } = world((made) => {
			made.people.invite(ADA, person(BEA, 1))
			made.people.join(ADA, "Ada", person(ADA, 2))
			made.channels.create({ id: "c1", title: "general" }, person(BEA, 3), "c1")
			made.issues.file({ id: "i1", title: "Launch checklist" }, person(BEA, 4), "i1")
			made.messages.post(
				{ id: "m1", homeType: "channel", home: "c1", body: "Mine" },
				person(BEA, 10),
				"m1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage("channel", "c1"), {})
			yield* page.expect(Locator.text("Mine")).toExist()
			yield* page.keydown(box, "ArrowUp")
			yield* page.type(edit, "Ask @ad")
			yield* asked
			yield* page.expect(HtmlLocator.role("option")).toHaveCount(1)
			yield* page.keydown(edit, "Enter")
			yield* page.expect(edit).toHaveValue("Ask @Ada ")
			yield* page.type(edit, "Ask @Ada about #laun")
			yield* asked
			yield* page.click(HtmlLocator.role("option", { name: "KIR-1 Launch checklist" }))
			yield* page.expect(edit).toHaveValue("Ask @Ada about KIR-1 ")
			yield* page.keydown(edit, "Enter")
			yield* page.expect(edit).toBeAbsent()
			assert.strictEqual(board.messages.get("m1")?.body, `Ask @${ADA} about KIR-1`)
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	it("opens on words that end in a name with nothing offered, and Escape puts the names away first", async () => {
		const { layer } = world((made) => {
			made.people.invite(ADA, person(BEA, 1))
			made.people.join(ADA, "Ada", person(ADA, 2))
			made.channels.create({ id: "c1", title: "general" }, person(BEA, 3), "c1")
			made.messages.post(
				{ id: "m1", homeType: "channel", home: "c1", body: `Ask @${ADA}` },
				person(BEA, 10),
				"m1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage("channel", "c1"), {})
			yield* page.expect(Locator.text("@Ada")).toExist()
			yield* page.keydown(box, "ArrowUp")
			yield* asked
			yield* page.expect(edit).toHaveValue("Ask @Ada")
			yield* page.expect(HtmlLocator.role("option")).toBeAbsent()
			yield* page.type(edit, "Ask @Ad")
			yield* asked
			yield* page.expect(HtmlLocator.role("option")).toHaveCount(1)
			yield* page.keydown(edit, "Escape")
			yield* page.expect(HtmlLocator.role("option")).toBeAbsent()
			yield* page.expect(edit).toHaveValue("Ask @Ad")
			yield* page.keydown(edit, "Escape")
			yield* page.expect(edit).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})
})
