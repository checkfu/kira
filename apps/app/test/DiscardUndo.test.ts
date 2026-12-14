import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { describe, it } from "vitest"
import { BotHome } from "../src/bots/Bot.ts"
import { Yours } from "../src/bots/Yours.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { DISCARDED } from "../src/UnsavedText.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN: Discard wiped typed words with one press, and nothing brought them back. Each form that
// keeps its words until its own Save says "Discarded." where Discard was, and Undo brings them back.

const MAX = `agent_${"d".repeat(32)}`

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

describe("Discard, on a form whose words wait for its Save", () => {
	it("says Discarded. where it was, and Undo brings a bot's instructions back", async () => {
		const { layer } = withMax()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheBot, {})
			yield* TestHost.settle
			const instructions = HtmlLocator.role("region", { name: "Instructions" })
			const field = HtmlLocator.role("textbox", { name: "Instructions" })
			yield* page.click(button("Change"))
			yield* page.type(field, "Answer in lists.")
			yield* page.click(Locator.inside(instructions, button("Discard")))
			yield* TestHost.settle
			yield* page.expect(field).toBeAbsent()
			yield* page.expect(Locator.inside(instructions, Locator.text(DISCARDED))).toExist()
			yield* page.click(Locator.inside(instructions, button("Undo")))
			yield* TestHost.settle
			yield* page.expect(field).toHaveValue("Answer in lists.")
			yield* page.expect(Locator.text(DISCARDED)).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	it("brings back what a new task and a new watch were to do", async () => {
		const { layer } = withMax()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheBot, {})
			yield* TestHost.settle
			for (const form of ["Set a task", "Set a watch"]) {
				const shown = HtmlLocator.role("form", { name: form })
				const field = Locator.inside(shown, HtmlLocator.role("textbox", { name: "What to do" }))
				yield* page.type(field, "Tell me what changed.")
				yield* page.click(Locator.inside(shown, button("Discard")))
				yield* TestHost.settle
				yield* page.expect(field).toHaveValue("")
				yield* page.expect(Locator.inside(shown, Locator.text(DISCARDED))).toExist()
				yield* page.click(Locator.inside(shown, button("Undo")))
				yield* TestHost.settle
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
			yield* page.type(todo, "Keep the board tidy.")
			yield* page.click(Locator.inside(dialog, button("Discard")))
			yield* TestHost.settle
			yield* page.expect(dialog).toBeAbsent()
			yield* page.expect(Locator.text(DISCARDED)).toExist()
			yield* page.click(button("Undo"))
			yield* TestHost.settle
			yield* page.expect(todo).toHaveValue("Keep the board tidy.")
			yield* page.expect(HtmlLocator.role("textbox", { name: /Name/u })).toHaveValue("Max")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
