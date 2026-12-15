import { person } from "@kira/board/Values"
import { Effect, Layer } from "effect"
import { TestClock } from "effect/testing"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { ChatSidebar } from "../src/ChatSidebar.ts"
import { BEA, world } from "./world.ts"

// SEEN on the live app: the X in Chat's "Search messages…" did not clear it on the first click; it
// took two. Pressed while the field has no focus, a browser's clear button empties the field and
// sends only `change`, no `input`: the sidebar heard only `input`, so its words were put back.
// It hears both: one press empties the search, the channels come back, and the caret is in the
// field for the next words.

describe("Chat's search box", () => {
	it("is emptied by its clear button at once, and keeps the caret", async () => {
		const { layer } = world((board) => {
			board.channels.create({ id: "c1", title: "general" }, person(BEA, 2), "c1")
			board.messages.post(
				{ id: "m1", homeType: "channel", home: "c1", body: "The deploy key rotates on Friday" },
				person(BEA, 3),
				"m1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ChatSidebar, { current: null, onThreads: false })
			const field = HtmlLocator.role("searchbox", { name: "Search messages" })
			const channels = HtmlLocator.role("navigation", { name: "Channels" })
			yield* page.type(field, "rotates")
			yield* TestClock.adjust("200 millis")
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.role("navigation", { name: "Messages found" })).toExist()
			yield* page.expect(channels).toBeAbsent()
			// the clear button pressed while the field has no focus
			yield* page.expect(field).toBeFocused(false)
			yield* page.change(field, "")
			yield* page.expect(field).toHaveValue("")
			yield* page.expect(channels).toExist()
			yield* page.expect(HtmlLocator.role("navigation", { name: "Messages found" })).toBeAbsent()
			yield* page.expect(field).toBeFocused()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	// SEEN on live: after a channel was archived, the sidebar's message search said "No messages with
	// those words" for what was said in it, while archived docs and issues stay in Search, marked.
	// One rule: archived things stay findable, and say they are archived.
	it("finds a message said in an archived channel, and says the channel is archived", async () => {
		const { layer } = world((board) => {
			board.channels.create({ id: "c1", title: "launch" }, person(BEA, 2), "c1")
			board.messages.post(
				{ id: "m1", homeType: "channel", home: "c1", body: "The deploy key rotates on Friday" },
				person(BEA, 3),
				"m1",
			)
			board.channels.edit("c1", "archived", false, true, person(BEA, 4), "a1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ChatSidebar, { current: null, onThreads: false })
			yield* page.type(HtmlLocator.role("searchbox", { name: "Search messages" }), "rotates")
			yield* TestClock.adjust("200 millis")
			yield* TestHost.settle
			const found = HtmlLocator.role("navigation", { name: "Messages found" })
			yield* page.expect(found).toExist()
			yield* page.expect(Locator.text("No messages with those words")).toBeAbsent()
			yield* page.expect(Locator.text("Archived").pipe(Locator.inside(found))).toExist()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	// SEEN in a browser: words typed and Enter pressed did nothing, nor did Down; only Tab reached
	// what was found. Enter or Down takes the caret to the first message found, where Enter opens it
	// at the message, as its link does.
	it("takes Enter or Down to the first message found", async () => {
		const { layer } = world((board) => {
			board.channels.create({ id: "c1", title: "general" }, person(BEA, 2), "c1")
			for (const [id, body, at] of [
				["m1", "The deploy key rotates on Friday", 3],
				["m2", "It rotates again in May", 4],
			] as const) {
				board.messages.post({ id, homeType: "channel", home: "c1", body }, person(BEA, at), id)
			}
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ChatSidebar, { current: null, onThreads: false })
			const field = HtmlLocator.role("searchbox", { name: "Search messages" })
			const found = HtmlLocator.role("navigation", { name: "Messages found" })
			yield* page.type(field, "rotates")
			yield* TestClock.adjust("200 millis")
			yield* TestHost.settle
			yield* page.expect(Locator.inside(found, HtmlLocator.role("link"))).toHaveCount(2)
			// newest first: the first found is May's
			const links = Locator.all(
				page.root.container,
				Locator.inside(found, HtmlLocator.role("link")),
			)
			assert.match(Locator.textOf(links[0]!), /May/u)
			const first = Locator.inside(found, HtmlLocator.role("link", { name: /May/u }))
			const second = Locator.inside(found, HtmlLocator.role("link", { name: /Friday/u }))
			yield* page.expect(first).toHaveAttribute("href", /#message-/u)
			for (const key of ["Enter", "ArrowDown"]) {
				yield* page.focus(field)
				yield* page.keydown(field, key)
				yield* TestHost.settle
				yield* page.expect(first).toBeFocused()
				yield* page.expect(second).toBeFocused(false)
			}
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})
})
