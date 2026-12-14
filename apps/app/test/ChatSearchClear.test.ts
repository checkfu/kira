import { person } from "@kira/board/Values"
import { Effect, Layer } from "effect"
import { TestClock } from "effect/testing"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { describe, it } from "vitest"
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
})
