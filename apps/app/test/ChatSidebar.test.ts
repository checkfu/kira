import { person } from "@kira/board/Values"
import { Effect, Layer } from "effect"
import { TestClock } from "effect/testing"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { describe, it } from "vitest"
import { ChatSidebar } from "../src/ChatSidebar.ts"
import { BEA, world } from "./world.ts"

// Chat's sidebar on a real board in memory: it lists what has talk in it, and stays quiet otherwise.

const threads = HtmlLocator.role("navigation", { name: "Project threads" })

describe("Chat's sidebar", () => {
	it("lists a project with a message in its thread, and not one without", async () => {
		const { layer } = world((board) => {
			board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 2), "k1")
			board.projects.create({ id: "p2", title: "Quiet" }, person(BEA, 2), "k2")
			board.messages.post(
				{ id: "m1", homeType: "project", home: "p1", body: "Shall we?" },
				person(BEA, 3),
				"k3",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ChatSidebar, { current: null, onThreads: false })
			yield* page.expect(HtmlLocator.role("link", { name: "Launch" })).toExist()
			yield* page.expect(HtmlLocator.role("link", { name: "Quiet" })).toBeAbsent()
			// the rest are a click away
			yield* page.expect(HtmlLocator.role("link", { name: "More projects" })).toExist()
			// the page says there are no channels; the sidebar only offers to make one
			yield* page.expect(HtmlLocator.role("button", { name: "New channel" })).toExist()
			yield* page.expect(Locator.text("No channels yet.")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says nothing of projects when none has talk in it", async () => {
		const { layer } = world((board) => {
			board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 2), "k1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ChatSidebar, { current: null, onThreads: false })
			yield* page.expect(HtmlLocator.role("button", { name: "New channel" })).toExist()
			yield* page.expect(threads).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("finds a message by its words, in a channel or a project's thread, and goes where it was said", async () => {
		const { layer } = world((board) => {
			const bea = person(BEA, 2)
			board.channels.create({ id: "c1", title: "general" }, bea, "c1")
			board.projects.create({ id: "p1", title: "Launch" }, bea, "p1")
			board.issues.file({ id: "i1", title: "Login" }, bea, "i1")
			board.messages.post(
				{ id: "m1", homeType: "channel", home: "c1", body: "The deploy key rotates on Friday" },
				bea,
				"m1",
			)
			board.messages.post(
				{ id: "m2", homeType: "project", home: "p1", body: "Rotates weekly from now" },
				bea,
				"m2",
			)
			// an issue's comment is not chat: the search over everything finds that one
			board.messages.post(
				{ id: "m3", homeType: "issue", home: "i1", body: "It rotates too often" },
				bea,
				"m3",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ChatSidebar, { current: null, onThreads: false })
			const field = HtmlLocator.role("searchbox", { name: "Search messages" })
			yield* page.type(field, "rotates")
			// one read once the typing pauses
			yield* TestClock.adjust("200 millis")
			yield* TestHost.settle
			const found = HtmlLocator.role("navigation", { name: "Messages found" })
			yield* page.expect(found).toExist()
			yield* page
				.expect(HtmlLocator.role("link", { name: /deploy key rotates.*# general/u }))
				.toHaveAttribute("href", "/chat/c1?thread=m1#message-m1")
			yield* page
				.expect(HtmlLocator.role("link", { name: /Rotates weekly.*Launch/u }))
				.toHaveAttribute("href", "/project/p1#message-m2")
			yield* page.expect(Locator.inside(found, HtmlLocator.role("link"))).toHaveCount(2)
			// the channels give way while there are words, and come back without them
			yield* page.expect(HtmlLocator.role("navigation", { name: "Channels" })).toBeAbsent()
			yield* page.keydown(field, "Escape")
			yield* page.expect(HtmlLocator.role("navigation", { name: "Channels" })).toExist()
			yield* page.type(field, "nothing like it")
			yield* TestClock.adjust("200 millis")
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.role("status")).toHaveText("No messages with those words")
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})
})
