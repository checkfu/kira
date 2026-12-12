import { person } from "@kira/board/Values"
import { Effect } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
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
			const page = yield* HtmlPlay.make(ChatSidebar, { current: null })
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
			const page = yield* HtmlPlay.make(ChatSidebar, { current: null })
			yield* page.expect(HtmlLocator.role("button", { name: "New channel" })).toExist()
			yield* page.expect(threads).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
