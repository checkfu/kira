import { person } from "@kira/board/Values"
import { Effect } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { StarredLinks } from "../src/Stars.ts"
import { withOutside } from "./outside.ts"
import { BEA, world } from "./world.ts"

// The reader's stars in the Home sidebar: projects under Projects, everything else under Favorites.

describe("the starred links in the sidebar", () => {
	it("list a starred doc under Favorites, linked to its page, and leave out one put away", async () => {
		const { layer } = world((board) => {
			board.issues.file({ id: "i", title: "Fix login" }, person(BEA, 1), "k0")
			board.projects.create({ id: "p", title: "Launch" }, person(BEA, 1), "k1")
			board.docs.create({ id: "doc_a", title: "Plan", text: "" }, person(BEA, 2), "k2")
			board.docs.create({ id: "doc_b", title: "Old notes", text: "" }, person(BEA, 2), "k3")
			for (const [type, id] of [
				["issue", "i"],
				["project", "p"],
				["doc", "doc_a"],
				["doc", "doc_b"],
			] as const) {
				board.stars.star(type, id, person(BEA, 3))
			}
			board.docs.edit("doc_b", "archived", false, true, person(BEA, 4), "k4")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(StarredLinks, { current: null })
			const favorites = HtmlLocator.role("region", { name: "Favorites" })
			yield* page
				.expect(Locator.inside(favorites, HtmlLocator.role("link", { name: "Plan" })))
				.toHaveAttribute("href", "/doc/doc_a")
			yield* page
				.expect(Locator.inside(favorites, HtmlLocator.role("link", { name: /Fix login/u })))
				.toExist()
			yield* page.expect(Locator.text("Old notes")).toBeAbsent()
			yield* page
				.expect(
					Locator.inside(
						HtmlLocator.role("region", { name: "Projects" }),
						HtmlLocator.role("link", { name: /Launch/u }),
					),
				)
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})
