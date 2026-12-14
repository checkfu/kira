import * as stylex from "@stylexjs/stylex"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { IssuePage } from "../src/IssuePage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { sx } from "../src/ui/uicontext/components/Sx.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN: on a sub-issue's page the parent's long title wrapped onto two lines in the Properties
// column and crowded the rows under it. A property's words keep to one line and end in an
// ellipsis; the whole of them shows on hover.

const expected = stylex.create({
	oneLine: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
})

const LONG =
	"Move every stored attachment to the new bucket and keep the old links working for a month"

/** The second issue's page as the shell draws it. */
const TheSubIssue = Html.component({
	name: "TheSubIssue",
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
							view: () => IssuePage(h, { key: "page", props: { number: 2 } }),
						}),
				}),
		}),
})

describe("a sub-issue's parent in its properties", () => {
	it("keeps the parent's title to one line, whole on hover", async () => {
		const { layer } = world((board) => {
			board.issues.file({ id: "issue_a", title: LONG }, person(BEA, 2), "k1")
			board.issues.file(
				{ id: "issue_b", title: "Copy the files", parent: "issue_a" },
				person(BEA, 3),
				"k2",
			)
		})
		const oneLine = new Set(
			String(sx(expected.oneLine).class ?? "")
				.split(/\s+/u)
				.filter((one) => one !== ""),
		)
		assert.isAbove(oneLine.size, 1)
		// the words inside the Parent row's button: the span that says the parent's title
		const words = Locator.make("the parent's words", (root) =>
			Locator.all(root, HtmlLocator.role("button", { name: /^Parent: / })).flatMap((button) =>
				Locator.elements(button).filter(
					(node) =>
						node !== button &&
						node.attrs?.["title"] === Locator.textOf(node) &&
						Locator.textOf(node).endsWith(LONG) &&
						[...oneLine].every((one) =>
							String(node.attrs?.["class"] ?? "")
								.split(/\s+/u)
								.includes(one),
						),
				),
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheSubIssue, {})
			yield* page.expect(HtmlLocator.role("button", { name: /^Parent: / })).toExist()
			yield* page.expect(words).toHaveCount(1)
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})
