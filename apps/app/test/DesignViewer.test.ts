import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { DesignPage } from "../src/design/DesignPage.ts"
import { LookingProvider } from "../src/Looking.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { item, layerRow, region, seeded } from "./designFile.ts"
import { BEA, StageMessage } from "./world.ts"

const ADA = "ada@example.com"

/** The design's page as the shell draws it, inside what says whether its reader may only look. */
const Shell = Html.component({
	name: "DesignShell",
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
						Toaster(h, {
							children: [
								LookingProvider(h, {
									key: "looking",
									view: () => DesignPage(h, { key: "page", props: { id: "f" } }),
								}),
							],
						}),
				}),
		}),
})

describe("a design's page, by who reads it", () => {
	// SEEN: a viewer had every tool, and was refused only once they had drawn with one
	for (const role of ["member", "viewer"] as const) {
		it(`${role}: ${role === "member" ? "has the tools" : "reads a layer and takes it out, and is offered no change"}`, async () => {
			const { board, layer } = seeded()
			board.people.invite(ADA, person(BEA, 10))
			board.people.join(ADA, "Ada", person(ADA, 10))
			board.people.setRole(ADA, "owner", person(BEA, 11))
			board.people.setRole(BEA, role, person(ADA, 12))
			const drawn = () => board.designs.edit("f", 0, [], person(ADA, 13)).layers
			const before = drawn()
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Shell, {})
				yield* TestHost.settle
				const changes = [
					HtmlLocator.role("toolbar", { name: "Tools" }),
					HtmlLocator.role("button", { name: "Add a page" }),
				]
				for (const change of changes) {
					const there = page.expect(change)
					yield* role === "member" ? there.toExist() : there.toBeAbsent()
				}
				yield* page.expect(Locator.text("This design is archived.", { exact: false })).toBeAbsent()
				yield* page.click(layerRow("Card"))
				yield* page.expect(region("Export")).toExist()
				yield* page.click(HtmlLocator.role("button", { name: "File" }))
				const brings = page.expect(item(/^Import HTML/u))
				yield* role === "member" ? brings.toExist() : brings.toBeAbsent()
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
			assert.deepStrictEqual(drawn(), before)
		})
	}
})
