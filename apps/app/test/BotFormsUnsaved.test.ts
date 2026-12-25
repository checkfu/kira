import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { afterEach, assert, beforeEach, describe, it, vi } from "vitest"
import { BotHome } from "../src/bots/Bot.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { NOT_SAVED_YET } from "../src/UnsavedText.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { sceneIn } from "./scene.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN on live: words typed into a bot's instructions were gone after a reload, with no question
// asked. They are kept in the tab's session storage for the form and the person, come back marked
// as not saved, and go once saved or discarded.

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

/** This tab's session storage, as a browser keeps it: what a reload leaves in place. */
const kept = new Map<string, string>()
const sessionStorageHere = {
	getItem: (key: string) => kept.get(key) ?? null,
	setItem: (key: string, value: string) => {
		kept.set(key, value)
	},
	removeItem: (key: string) => {
		kept.delete(key)
	},
	clear: () => {
		kept.clear()
	},
	key: (index: number) => [...kept.keys()][index] ?? null,
	get length() {
		return kept.size
	},
}

beforeEach(() => {
	kept.clear()
	vi.stubGlobal("sessionStorage", sessionStorageHere)
})
afterEach(() => {
	vi.unstubAllGlobals()
})

const field = HtmlLocator.role("textbox", { name: "Instructions" })
const notSaved = Locator.text(NOT_SAVED_YET)

describe("a bot's instructions, typed and not saved", () => {
	it("come back after a reload, marked not saved; Save keeps them and lets the kept words go", async () => {
		const { layer, board } = world((made) => {
			made.hosted.make(
				{ id: MAX, name: "Max", emoji: "🦊", instructions: "Be brief." },
				person(BEA, 3),
				null,
			)
			made.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
		})
		const scene = sceneIn(layer)
		await scene(
			Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheBot, {})
				yield* page.click(HtmlLocator.role("button", { name: "Change" }))
				yield* page.type(field, "Be brief. Answer in lists.")
				yield* TestClock.adjust("1 second")
				yield* TestHost.settle
				yield* page.expect(notSaved).toExist()
			}),
		)
		// kept for the person who typed it
		assert.isTrue(kept.size === 1 && [...kept.keys()].every((key) => key.includes(BEA)))
		// the page again, as a reload draws it: the words are back, said to be not saved
		await scene(
			Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheBot, {})
				yield* page.expect(field).toHaveValue("Be brief. Answer in lists.")
				yield* page.expect(notSaved).toExist()
				yield* page.click(HtmlLocator.role("button", { name: "Save" }))
				yield* TestHost.settle
				yield* TestClock.adjust("1 second")
				yield* TestHost.settle
			}),
		)
		assert.strictEqual(
			board.hosted.of(BEA).find((bot) => bot.id === MAX)?.instructions,
			"Be brief. Answer in lists.",
		)
		assert.strictEqual(kept.size, 0)
		// and nothing comes back once saved
		await scene(
			Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheBot, {})
				yield* page.expect(field).toBeAbsent()
				yield* page.expect(notSaved).toBeAbsent()
			}),
		)
	})

	it("go on from a shared bot's draft, so a teammate's is not written over unseen", async () => {
		const { layer } = world((made) => {
			made.hosted.make(
				{ id: MAX, name: "Max", emoji: "🦊", instructions: "Be brief." },
				person(BEA, 3),
				null,
			)
			made.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
			made.hosted.edit(MAX, { shared: true }, person(BEA, 5))
			made.hosted.edit(MAX, { instructions: "Be brief, and kind." }, person(BEA, 6))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheBot, {})
			yield* page.click(HtmlLocator.role("button", { name: "Change" }))
			yield* page.expect(field).toHaveValue("Be brief, and kind.")
			yield* page.expect(notSaved).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	it("go when discarded", async () => {
		const { layer } = world((made) => {
			made.hosted.make(
				{ id: MAX, name: "Max", emoji: "🦊", instructions: "Be brief." },
				person(BEA, 3),
				null,
			)
			made.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheBot, {})
			yield* page.click(HtmlLocator.role("button", { name: "Change" }))
			yield* page.type(field, "Something else")
			yield* TestClock.adjust("1 second")
			yield* TestHost.settle
			assert.strictEqual(kept.size, 1)
			yield* page.click(HtmlLocator.role("button", { name: "Discard" }))
			yield* page.expect(field).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
		assert.strictEqual(kept.size, 0)
	})
})
