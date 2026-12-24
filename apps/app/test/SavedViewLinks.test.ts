import { person } from "@kira/board/Values"
import type { NewView } from "@kira/board/Views"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { SavedViewLinks } from "../src/SavedViews.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN (KIR-1385): the sidebar read "Views", the link, then a heading "Views" over the saved views,
// the one word for two things a line apart; the views menu calls them "Saved views"

const Links = Html.component({
	name: "Links",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => SavedViewLinks(h, { key: "links", props: { current: null } }),
})

const DONE: NewView = {
	id: "v1",
	name: "Done ones",
	home: "all",
	tab: "all",
	chosen: {
		status: ["done"],
		priority: [],
		assignee: [],
		delegate: [],
		project: [],
		archived: [],
		parent: [],
		outside: [],
		labels: [],
		creator: [],
		member: [],
		milestone: [],
		cycle: [],
		due: [],
		created: [],
		updated: [],
		title: [],
		not: [],
	},
	layout: "list",
}

describe("the sidebar's saved views", () => {
	it("are headed Saved views, not Views again under the Views link", async () => {
		const { layer } = world((board) => {
			board.views.save(DONE, person(BEA, 6))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Links, {})
			const section = HtmlLocator.role("region", { name: "Saved views" })
			yield* page
				.expect(Locator.inside(section, HtmlLocator.role("link", { name: "Done ones" })))
				.toExist()
			yield* page.expect(HtmlLocator.role("heading", { name: "Saved views" })).toExist()
			yield* page.expect(HtmlLocator.role("heading", { name: "Views" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
