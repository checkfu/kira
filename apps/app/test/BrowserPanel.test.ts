import { person } from "@kira/board/Values"
import type { BrowserStands } from "@kira/wire/BrowserView"
import { TEXT_MOST } from "@kira/wire/BrowserView"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { BrowserSaid, keyIn, placeOf, ShowBrowser, textsOf } from "../src/BrowserView.ts"
import { CodeSessionPage } from "../src/CodeSessionPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { ToastProvider } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// The browser an agent drives on its person's machine, beside the conversation. There is no machine
// here and nothing is drawn: what the machine would say of the browser is given.

const ADA = "ada@example.com"
const STUDIO = `machine_${"a".repeat(32)}`

const Stage = Html.component({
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
							view: () => CodeSessionPage(h, { key: "page", props: { id: "code_one" } }),
						}),
				}),
		}),
})

/** Bea reads a session on `owner`'s machine, whose agent was given a browser or was not. */
const page = ({ owner = BEA, given = true } = {}) =>
	world(
		(board) => {
			const who = person(owner, 2)
			if (owner !== BEA) {
				board.people.invite(owner, person(BEA, 1))
				board.people.join(owner, "Ada", person(owner, 1))
			}
			board.machines.connect({ id: STUDIO, name: "Studio" }, who)
			board.machines.saidAcp(STUDIO, true)
			board.code.start(
				{
					id: "code_one",
					title: "Fix the login bug",
					machine: STUDIO,
					harness: "acp",
					...(given ? { browser: true } : {}),
				},
				who,
				"s1",
			)
			board.code.placed("code_one", "t1", who, "p1")
			board.code.told("code_one", "idle", who, 3)
		},
		[],
		{ environments: [], vaults: [] },
		null,
		[STUDIO],
	).layer

const button = (name: string) => HtmlLocator.role("button", { name })
const up = (more: Partial<Extract<BrowserStands, { _tag: "Up" }>> = {}) =>
	BrowserSaid.Stood({
		stands: {
			_tag: "Up",
			held: false,
			typing: true,
			address: "http://localhost:3000/",
			title: "Shop",
			...more,
		},
	})

describe("the browser of an agent on its person's machine", () => {
	it("is watched, taken over and given back, as its machine says it stands", async () => {
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* play.click(button("Browser"))
			yield* play.expectMount(ShowBrowser({ session: "code_one" }))
			yield* play.mounted(ShowBrowser, BrowserSaid.Stood({ stands: { _tag: "Shut" } }))
			yield* play
				.expect(Locator.text("Its browser is not open. Its agent opens it when it needs it."))
				.toExist()
			yield* play.expect(button("Take over")).toBeAbsent()
			yield* play.mounted(ShowBrowser, up())
			yield* play.expect(Locator.text("http://localhost:3000/")).toExist()
			yield* play.click(button("Take over"))
			// theirs only once the machine says so
			yield* play.expect(button("Taking over…")).toBeDisabled(true)
			yield* play.expect(button("Give back")).toBeAbsent()
			const keyboard = HtmlLocator.label("Type in the remote browser")
			yield* play.expect(keyboard).toBeAbsent()
			yield* play.mounted(ShowBrowser, up({ held: true }))
			yield* play.expect(keyboard).toExist()
			yield* play.expect(button("Give back")).toExist()
			yield* play.mounted(ShowBrowser, BrowserSaid.Lost())
			yield* play.expect(keyboard).toBeAbsent()
			yield* play.expect(button("Give back")).toBeAbsent()
			yield* play.mounted(ShowBrowser, up())
			yield* play.expect(button("Take over")).toBeDisabled(false)
		}).pipe(Effect.scoped, Effect.provide(page()), Effect.runPromise)
	})

	it("is only watched where its machine does not let kira type, and says how to turn that on", async () => {
		await Effect.gen(function* () {
			const play = yield* HtmlPlay.make(Stage, {})
			yield* play.click(button("Browser"))
			yield* play.mounted(ShowBrowser, up({ typing: false }))
			yield* play.expect(Locator.text("bun connector setup")).toExist()
			yield* play.expect(button("Take over")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(page()), Effect.runPromise)
	})

	it("is offered to nobody but the session's person, and only where they gave it one", async () => {
		for (const layer of [page({ owner: ADA }), page({ given: false })]) {
			await Effect.gen(function* () {
				const play = yield* HtmlPlay.make(Stage, {})
				yield* play.expect(Locator.text("Fix the login bug")).toExist()
				yield* play.expect(button("Browser")).toBeAbsent()
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		}
	})
})

describe("what a person does on the picture of a browser", () => {
	it("is where it would be on the page there, and never outside it", () => {
		const box = { left: 100, top: 50, width: 640, height: 400 }
		assert.deepStrictEqual(placeOf({ clientX: 420, clientY: 250 }, box), { x: 640, y: 400 })
		assert.deepStrictEqual(placeOf({ clientX: 0, clientY: 900 }, box), { x: 0, y: 800 })
	})

	it("is a paste, all of it, with no letter cut in two", () => {
		const text = `${"a".repeat(TEXT_MOST - 1)}\u{1F600}${"b".repeat(TEXT_MOST)}`
		const pieces = textsOf(text)
		assert.strictEqual(pieces.join(""), text)
		assert.isTrue(pieces.every((piece) => piece.length <= TEXT_MOST && piece.isWellFormed()))
		assert.deepStrictEqual(textsOf(""), [])
	})

	it("is a key there, a letter, or a shortcut of this page's own browser", () => {
		const none = { altKey: false, ctrlKey: false, metaKey: false, shiftKey: false }
		const press = (key: string, more: Partial<typeof none> = {}) =>
			keyIn(
				{ key, code: "KeyX", repeat: false, ...none, ...more, getModifierState: () => false },
				true,
			)
		assert.deepInclude(press("x", { shiftKey: true }), { _tag: "Key", key: "x", modifiers: 8 })
		assert.deepInclude(press("a", { metaKey: true }), { _tag: "Key", modifiers: 4 })
		assert.deepStrictEqual(press("@", { altKey: true, ctrlKey: true }), { _tag: "Text", text: "@" })
		// left here, it would be the way back out of this page
		assert.deepInclude(press("ArrowLeft", { metaKey: true }), { _tag: "Key", modifiers: 4 })
		assert.isUndefined(press("v", { ctrlKey: true }))
		assert.isUndefined(press("r", { metaKey: true }))
	})
})
