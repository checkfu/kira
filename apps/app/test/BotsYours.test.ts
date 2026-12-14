import { NO_HOST } from "@kira/board/CodeSessions"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { HOST_UNREACHABLE_BOTS } from "../src/bots/parts.ts"
import { Yours } from "../src/bots/Yours.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, UNREACHED, world } from "./world.ts"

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
							props: {}, // (in a main of the stage's own, so a test can read the page top to bottom)
							view: () => h.main.children(Yours(h, { key: "page" })),
						}),
				}),
		}),
})

const MAX = `agent_${"d".repeat(32)}`

/** What the agents' host can run, where the workspace has one. */
const MODELS = ["anthropic/model-1"]
/** A workspace with a host: the form that makes a bot is there. */
const hosted = () => world(undefined, MODELS)

describe("your bots on a workspace with no agents' host", () => {
	it("says what is missing and what to set, in place of a form that could only be refused", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheYours, {})
			yield* page.expect(HtmlLocator.role("status")).toHaveText(NO_HOST)
			yield* page.expect(HtmlLocator.role("form", { name: "Make a bot" })).toBeAbsent()
			// nothing to make a bot on: the header offers no New bot either
			yield* page.expect(HtmlLocator.role("button", { name: "New bot" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(world().layer), Effect.runPromise)
	})
})

describe("your bots when the agents' host does not answer", () => {
	it("says the host could not be reached and nothing starts until it can, and keeps your bots listed", async () => {
		const down = world((made) => {
			made.hosted.make(
				{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
				person(BEA, 3),
				null,
			)
		}, UNREACHED)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheYours, {})
			yield* page.expect(HtmlLocator.role("status")).toHaveText(HOST_UNREACHABLE_BOTS)
			yield* page.expect(HtmlLocator.role("form", { name: "Make a bot" })).toBeAbsent()
			yield* page.expect(HtmlLocator.role("link", { name: /Max/u })).toExist()
		}).pipe(Effect.scoped, Effect.provide(down.layer), Effect.runPromise)
	})
})

describe("making a bot of your own", () => {
	// SEEN: the choice listed the host's ids, and one model twice: once plain, once by a route
	it("offers each model once, by a name a person knows, the usual one first", async () => {
		const { layer } = world(undefined, [
			"claude-sonnet-5-5",
			"cloudflare-ai-gateway/claude-sonnet-5-5",
			"claude-haiku-5-5",
		])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheYours, {})
			const model = HtmlLocator.label("Model")
			yield* page.expect(Locator.inside(model, HtmlLocator.role("option"))).toHaveCount(2)
			yield* page
				.expect(HtmlLocator.role("option", { name: "Claude Sonnet 5.5 (the usual)" }))
				.toExist()
			yield* page.expect(HtmlLocator.role("option", { name: "Claude Haiku 5.5" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("offers no model to pick while the host lists one only", async () => {
		const { layer } = world(undefined, [
			"claude-sonnet-5-5",
			"cloudflare-ai-gateway/claude-sonnet-5-5",
		])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheYours, {})
			yield* page.expect(HtmlLocator.role("textbox", { name: /Name/u })).toExist()
			yield* page.expect(HtmlLocator.label("Model")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("puts the caret in the form's name from the header's New bot", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheYours, {})
			yield* page.click(HtmlLocator.role("button", { name: "New bot" }))
			yield* page.expect(HtmlLocator.role("textbox", { name: /Name/u })).toBeFocused()
		}).pipe(Effect.scoped, Effect.provide(hosted().layer), Effect.runPromise)
	})

	it("names what it looks like as a group, one mark picked at a time", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheYours, {})
			const marks = HtmlLocator.role("radiogroup", { name: "Looks like" })
			yield* page.expect(Locator.inside(marks, HtmlLocator.role("radio"))).toHaveCount(8)
			yield* page
				.expect(HtmlLocator.role("radio", { name: "🦊" }))
				.toHaveAttribute("aria-checked", "true")
			yield* page.click(HtmlLocator.role("radio", { name: "🦉" }))
			yield* page
				.expect(HtmlLocator.role("radio", { name: "🦉" }))
				.toHaveAttribute("aria-checked", "true")
			yield* page
				.expect(HtmlLocator.role("radio", { name: "🦊" }))
				.toHaveAttribute("aria-checked", "false")
		}).pipe(Effect.scoped, Effect.provide(hosted().layer), Effect.runPromise)
	})

	it("lists the bots you have before the form that makes another, and leads with the form when there are none", async () => {
		const all = Locator.tag("main")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheYours, {})
			yield* page.expect(all).toHaveText(/Make a bot.*You haven't made a bot yet\./u)
		}).pipe(Effect.scoped, Effect.provide(hosted().layer), Effect.runPromise)
		const withOne = world((made) => {
			made.hosted.make(
				{
					id: `agent_${"d".repeat(32)}`,
					name: "Max",
					emoji: "🦊",
					instructions: "Keep my issues tidy",
				},
				person(BEA, 3),
				null,
			)
		}, MODELS)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheYours, {})
			yield* page.expect(all).toHaveText(/Max.*Keep my issues tidy.*Make a bot/u)
		}).pipe(Effect.scoped, Effect.provide(withOne.layer), Effect.runPromise)
	})

	it("says under the instructions what they are for, read out with the field", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheYours, {})
			const field = HtmlLocator.role("textbox", { name: "What it should do" })
			// a sentence goes under the field, not squeezed onto the label's line as a hint
			yield* page.expect(field).toHaveAttribute("aria-describedby", "bot-instructions-description")
			yield* page
				.expect(Locator.attr("id", "bot-instructions-description"))
				.toHaveText(/It acts in Kira as you/u)
		}).pipe(Effect.scoped, Effect.provide(hosted().layer), Effect.runPromise)
	})
})
