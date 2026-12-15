import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { AutomationPage } from "../src/AutomationPage.ts"
import { BotHome } from "../src/bots/Bot.ts"
import { Yours } from "../src/bots/Yours.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { DISCARDED, NOT_SAVED_YET } from "../src/UnsavedText.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN: once words were typed, Discard came in exactly where the form's submit had been and the
// submit moved along; a pointer resting on the submit then pressed Discard, which wiped the words
// with nothing to bring them back. Every form whose words wait for its own submit stands it in one
// row (`submitRow`): the submit first, what the words bring after it. Discard says "Discarded."
// where it was, and Undo brings the words back.

const MAX = `agent_${"d".repeat(32)}`
const CLAUDE = `agent_${"c".repeat(32)}`

const TheAutomation = Html.component({
	name: "TheAutomation",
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
					view: () => AutomationPage(h, { key: "page", props: { id: "a1" } }),
				}),
		}),
})

const TheBot = Html.component({
	name: "TheBot",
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
							view: () => BotHome(h, { key: "page", props: { id: MAX } }),
						}),
				}),
		}),
})

const TheYours = Html.component({
	name: "TheYours",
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
							view: () => h.main.children(Yours(h, { key: "page" })),
						}),
				}),
		}),
})

const withMax = () =>
	world((made) => {
		made.hosted.make(
			{ id: MAX, name: "Max", emoji: "🦊", instructions: "Be brief." },
			person(BEA, 3),
			null,
		)
		made.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
	})

const button = (name: string) => HtmlLocator.role("button", { name })

/** The submit row a button whose words begin so stands in. */
const rowOf = (submit: string) =>
	Locator.make(`the row ${submit} stands in`, (root) =>
		Locator.all(root, Locator.tag("div")).filter(
			(div) =>
				div.attrs?.["data-submit-row"] !== undefined &&
				(div.children ?? []).some(
					(child) => child.tag === "button" && Locator.textOf(child).startsWith(submit),
				),
		),
	)

/** Where a submit stands in its row: how many of the row's parts come before it. */
const placeOf = (row: Locator.Node, submit: string) =>
	(row.children ?? [])
		.filter((child) => child.tag !== undefined)
		.findIndex((child) => child.tag === "button" && Locator.textOf(child).startsWith(submit))

describe("a form's submit, as its words are typed, discarded and brought back", () => {
	it("stays where it was on a bot's instructions, task and watch forms", async () => {
		const { layer } = withMax()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheBot, {})
			yield* page.click(button("Change"))
			yield* page.click(HtmlLocator.role("button", { name: /^More about/u }))
			yield* page.click(button("Add a task"))
			yield* page.click(button("Add a watch"))
			const forms = [
				{ field: HtmlLocator.role("textbox", { name: "Instructions" }), submit: "Save" },
				{
					field: Locator.inside(
						HtmlLocator.role("form", { name: "Set a task" }),
						HtmlLocator.role("textbox", { name: "What to do" }),
					),
					submit: "Set task",
				},
				{
					field: Locator.inside(
						HtmlLocator.role("form", { name: "Set a watch" }),
						HtmlLocator.role("textbox", { name: "What to do" }),
					),
					submit: "Set watch",
				},
			]
			for (const { field, submit } of forms) {
				const place = () => placeOf(page.root.get(rowOf(submit)), submit)
				const was = place()
				yield* page.type(field, "Tell me what changed.")
				assert.strictEqual(place(), was, `${submit}, words typed`)
			}
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	it("stays where it was in the plain-words box, and Undo brings discarded words back", async () => {
		const { layer } = world((made) => {
			made.bots.connect(CLAUDE, "Claude", person(BEA, 2))
			made.hosted.make(
				{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
				person(BEA, 3),
				null,
			)
			made.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 5), "a1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			const box = HtmlLocator.label("Write it in plain words")
			const submit = "Draft it with Max"
			yield* page.expect(button(submit)).toExist()
			const place = () => placeOf(page.root.get(rowOf(submit)), submit)
			const was = place()
			yield* page.type(box, "post yesterday's new issues at 9.")
			yield* page.expect(Locator.text(NOT_SAVED_YET)).toExist()
			assert.strictEqual(place(), was)
			yield* page.click(button("Discard"))
			yield* page.expect(box).toHaveValue("")
			yield* page.expect(Locator.text(DISCARDED)).toExist()
			assert.strictEqual(place(), was)
			yield* page.click(button("Undo"))
			yield* page.expect(box).toHaveValue("post yesterday's new issues at 9.")
			yield* page.expect(Locator.text(DISCARDED)).toBeAbsent()
			assert.strictEqual(place(), was)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("Discard, on a form whose words wait for its Save", () => {
	it("says Discarded. where it was, and Undo brings a bot's instructions back", async () => {
		const { layer } = withMax()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheBot, {})
			const instructions = HtmlLocator.role("region", { name: "Instructions" })
			const field = HtmlLocator.role("textbox", { name: "Instructions" })
			yield* page.click(button("Change"))
			yield* page.type(field, "Answer in lists.")
			yield* page.click(Locator.inside(instructions, button("Discard")))
			yield* page.expect(field).toBeAbsent()
			yield* page.expect(Locator.inside(instructions, Locator.text(DISCARDED))).toExist()
			yield* page.click(Locator.inside(instructions, button("Undo")))
			yield* page.expect(field).toHaveValue("Answer in lists.")
			yield* page.expect(Locator.text(DISCARDED)).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	it("brings back what a new task and a new watch were to do", async () => {
		const { layer } = withMax()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheBot, {})
			yield* page.click(HtmlLocator.role("button", { name: /^More about/u }))
			for (const form of ["Set a task", "Set a watch"]) {
				yield* page.click(button(form === "Set a task" ? "Add a task" : "Add a watch"))
				const shown = HtmlLocator.role("form", { name: form })
				const field = Locator.inside(shown, HtmlLocator.role("textbox", { name: "What to do" }))
				yield* page.type(field, "Tell me what changed.")
				yield* page.click(Locator.inside(shown, button("Discard")))
				yield* page.expect(field).toHaveValue("")
				yield* page.expect(Locator.inside(shown, Locator.text(DISCARDED))).toExist()
				yield* page.click(Locator.inside(shown, button("Undo")))
				yield* page.expect(field).toHaveValue("Tell me what changed.")
				// typed again, it is the form's words: nothing waits to be brought back
				yield* page.type(field, "Tell me what changed today.")
				yield* page.expect(Locator.inside(shown, Locator.text(DISCARDED))).toBeAbsent()
			}
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	it("closes a new bot's dialog, and Undo opens it again as it was", async () => {
		const { layer } = world(undefined, ["anthropic/model-1"])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheYours, {})
			const header = Locator.tag("header")
			const dialog = HtmlLocator.role("dialog", { name: "Make a bot" })
			const todo = HtmlLocator.role("textbox", { name: "What it should do" })
			yield* page.click(Locator.inside(header, button("New bot")))
			yield* page.type(HtmlLocator.role("textbox", { name: /Name/u }), "Max")
			yield* page.click(Locator.inside(dialog, button("Say what it should do")))
			yield* page.type(todo, "Keep the board tidy.")
			yield* page.click(Locator.inside(dialog, button("Discard")))
			yield* page.expect(dialog).toBeAbsent()
			yield* page.expect(Locator.text(DISCARDED)).toExist()
			yield* page.click(button("Undo"))
			yield* page.expect(todo).toHaveValue("Keep the board tidy.")
			yield* page.expect(HtmlLocator.role("textbox", { name: /Name/u })).toHaveValue("Max")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
