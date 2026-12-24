import { hasRole, LOOKS_ONLY, Role } from "@kira/board/People"
import { person as by } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { describe, it } from "vitest"
import { LookingLine, LookingProvider } from "../src/Looking.ts"
import { ProjectsPage } from "../src/ProjectsPage.ts"
import { ToastProvider } from "../src/ui/uicontext/components/Toast.ts"
import { BEA, world } from "./world.ts"

// What a viewer is shown: the line above every page, and no way to start what the board would refuse.

const CY = "cy@example.com"

const Shell = Html.component({
	name: "LookingShell",
	model: Schema.Struct({}),
	message: UiSchema.TaggedEnum({ None: {} }),
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		ToastProvider(h, {
			props: {},
			view: () =>
				LookingProvider(h, {
					key: "looking",
					view: () =>
						h.div.children(
							LookingLine(h, { key: "line" }),
							ProjectsPage(h, { key: "projects", props: { layout: "list", zoom: "month" } }),
						),
				}),
		}),
})

describe("what someone who may only look is shown", () => {
	for (const role of Role.literals) {
		it(`${role}: ${hasRole(role, "member") ? "makes a project" : "is told why, and offered none"}`, async () => {
			const { board, layer } = world((made) => made.people.join(CY, "Cy", by(CY, 2), true))
			board.people.setRole(CY, "owner", by(BEA, 3))
			board.people.setRole(BEA, role, by(CY, 4))
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Shell, {})
				yield* TestHost.settle
				const line = page.expect(Locator.text(LOOKS_ONLY))
				const make = page.expect(HtmlLocator.role("button", { name: "New project" }))
				if (hasRole(role, "member")) {
					yield* line.toBeAbsent()
					yield* make.toExist()
				} else {
					yield* line.toExist()
					yield* make.toBeAbsent()
				}
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		})
	}
})
