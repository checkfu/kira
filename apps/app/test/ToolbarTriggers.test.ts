import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { IssuesPage } from "../src/IssuesPage.ts"
import { roundButton } from "../src/ListToolbar.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { sx } from "../src/ui/uicontext/components/Sx.ts"
import { touch } from "../src/ui/uicontext/components/Touch.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { StageMessage, world } from "./world.ts"

// SEEN: in the list's toolbar Views and Display were bright 14px buttons and Filter a dim 13px
// one of its own, so one strip spoke in several voices. Filter and Display are now the same round
// button; Views left the plain list for the sidebar.

/** The issue list as the shell draws it, at a wide window. */
const AllIssues = Html.component({
	name: "AllIssues",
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
							view: () =>
								IssuesPage(h, {
									key: "page",
									props: { project: null, list: "all", layout: "list" },
								}),
						}),
				}),
		}),
})

const classesOf = (node: Locator.Node) => new Set(String(node.attrs?.["class"] ?? "").split(/\s+/u))

/** The toolbar's button named `name`: by its words, or by its name where it is a mark alone. */
const buttonOf = (name: string) =>
	Locator.make(`the ${name} button`, (root) =>
		Locator.elements(root).filter(
			(node) =>
				node.tag === "button" &&
				(Locator.textOf(node).trim() === name || node.attrs?.["aria-label"] === name),
		),
	)

/** The classes a round toolbar button carries at rest. */
const round = String(sx(roundButton.base).class ?? "")
	.split(/\s+/u)
	.filter((one) => one !== "")

describe("the issue list's toolbar", () => {
	it("draws Filter and Display as the same round button, and no Views trigger of its own", async () => {
		assert.isAbove(round.length, 0)
		const found = new Map<string, Locator.Node>()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllIssues, {})
			// Views are opened from the sidebar: a plain list has no menu of them
			yield* page.expect(buttonOf("Views")).toHaveCount(0)
			for (const name of ["Filter", "Display"]) {
				yield* page
					.expect(
						Locator.make(`the ${name} trigger`, (root) => {
							const all = Locator.all(root, buttonOf(name))
							all.forEach((node) => found.set(name, node))
							return all
						}),
					)
					.toHaveCount(1)
			}
		}).pipe(Effect.scoped, Effect.provide(world(() => {}).layer), Effect.runPromise)
		const named = ["Filter", "Display"].map((name) => {
			const node = found.get(name)
			return {
				name,
				missing: node === undefined ? round : round.filter((one) => !classesOf(node).has(one)),
			}
		})
		assert.deepEqual(named, [
			{ name: "Filter", missing: [] },
			{ name: "Display", missing: [] },
		])
	})

	// SEEN at 390 wide: Filter and Display took a finger only on their 36px, every control beside them on 44
	it("gives a finger the kit's 44px reach around a round button", () => {
		// one class for each style, the same class wherever the style is the same: all of the kit's
		// but how it is placed, which this button sets for itself
		const reach = String(sx(touch.target).class ?? "")
			.split(/\s+/u)
			.filter((one) => /^x[a-z0-9]+$/u.test(one))
		assert.isAtLeast(reach.length, 4)
		assert.lengthOf(
			reach.filter((one) => !round.includes(one)),
			1,
		)
	})
})
