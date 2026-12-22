import { person } from "@kira/board/Values"
import { Deferred, Effect, Layer, Schema } from "effect"
import { Router } from "effect/ui"
import type { View } from "effect/ui"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { Channels } from "../src/Kira.ts"
import { ChatPage } from "../src/ChatPage.ts"
import { ChatSidebar } from "../src/ChatSidebar.ts"
import { NowProvider } from "../src/Now.ts"
import { AppRoute } from "../src/routes.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A small team's workspace: every channel is open. New channel asks only a name and makes one
// everyone reads; a channel made private before reads as any other: its "#", no people, no Leave.
// A direct conversation keeps its people (DirectScreens.test.ts).

const SAM = "sam@example.com"
const HIRING = `channel_${"a".repeat(32)}`

const seeded = () =>
	world((board) => {
		board.people.invite(SAM, person(BEA, 1))
		board.people.join(SAM, "Sam", person(SAM, 1))
		board.channels.create({ id: "c1", title: "general" }, person(BEA, 2), "c1")
		// asked for as private, as an older client may: the board makes it open
		board.channels.create({ id: HIRING, title: "hiring" }, person(BEA, 2), "p1", "private")
	})

/** A screen in the providers the shell gives it. */
const staged = <R>(
	name: string,
	screen: (h: Html.H<typeof StageMessage.Type>) => View.Content<typeof StageMessage.Type, R>,
) =>
	Html.component({
		name,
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
						view: () => ToastProvider(h, { props: {}, view: () => screen(h) }),
					}),
			}),
	})

describe("every channel is open", () => {
	it("New channel offers no access choice and makes an open channel", async () => {
		const { layer, board } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ChatSidebar, { current: null, onThreads: false })
			yield* page.click(HtmlLocator.role("button", { name: "New channel" }))
			const name = HtmlLocator.role("textbox", { name: "New channel's name" })
			yield* page.expect(name).toExist()
			yield* page.expect(HtmlLocator.role("switch")).toBeAbsent()
			yield* page.expect(HtmlLocator.role("checkbox")).toBeAbsent()
			yield* page.expect(Locator.text("Private: only people you add can see it")).toBeAbsent()
			yield* page.type(name, "plans")
			yield* page.submit(name)
			const made = board.channels.list(BEA).find((each) => each.title === "plans")
			assert.deepStrictEqual([made?.private, made?.members], [false, []])
			assert.isTrue(board.channels.mayRead(made?.id ?? "", SAM))
			const opened = yield* Router.currentRoute(AppRoute)
			assert.deepStrictEqual(opened._tag === "Channel" ? opened.params.id : null, made?.id)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("waits for the new channel while refreshing the previously loaded list", async () => {
		const { layer, board } = seeded()
		const ready = Deferred.makeUnsafe<void>()
		let reads = 0
		const delayed = Channels.toLayer(
			Effect.succeed(() =>
				Effect.gen(function* () {
					if (reads++ > 0) {
						yield* Deferred.await(ready)
					}
					return board.channels.list(BEA, true)
				}),
			),
		)
		await Effect.gen(function* () {
			const sidebar = yield* HtmlPlay.make(ChatSidebar, { current: null, onThreads: false })
			yield* sidebar.click(HtmlLocator.role("button", { name: "New channel" }))
			const name = HtmlLocator.role("textbox", { name: "New channel's name" })
			yield* sidebar.type(name, "plans")
			yield* sidebar.submit(name)
			const route = yield* Router.currentRoute(AppRoute)
			if (route._tag !== "Channel") {
				throw new Error("Channel did not open")
			}
			const page = yield* HtmlPlay.make(
				staged("NewChannelPage", (h) =>
					ChatPage(h, { key: "new", props: { id: route.params.id } }),
				),
				{},
			)
			yield* page.expect(Locator.text("No channel like that")).toBeAbsent()
			yield* page.expect(Locator.text("Loading channel…")).toExist()
			yield* Deferred.succeed(ready, undefined)
			yield* page.expect(HtmlLocator.role("combobox", { name: "Message the channel" })).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), delayed)),
			Effect.runPromise,
		)
	}, 30_000)
	it("draws a channel asked for as private like any other", async () => {
		const { layer } = seeded()
		const Hiring = staged("Hiring", (h) => ChatPage(h, { key: "page", props: { id: HIRING } }))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Hiring, {})
			// its "#", in its first line and its tab; no lock
			yield* page.expect(Locator.text("This is the start of # hiring")).toExist()
			assert.strictEqual(page.root.head().title, "# hiring")
			yield* page.expect(HtmlLocator.role("img", { name: "Private" })).toBeAbsent()
			yield* page.expect(Locator.text("Private: only the people in it can read it.")).toBeAbsent()
			// its Details are a channel's: name, topic, bot; no people, no Add a person, no Leave
			yield* page.click(HtmlLocator.role("button", { name: "Details" }))
			yield* page.expect(HtmlLocator.label("Name")).toExist()
			yield* page.expect(HtmlLocator.label("Bot that answers here")).toExist()
			yield* page.expect(HtmlLocator.role("list", { name: "People in it" })).toBeAbsent()
			yield* page.expect(HtmlLocator.label("Add a person")).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "Leave channel" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})
