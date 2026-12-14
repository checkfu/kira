import * as stylex from "@stylexjs/stylex"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { IssuePage } from "../src/IssuePage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { color, font } from "../src/ui/uicontext/components/tokens.stylex.ts"
import { sx } from "../src/ui/uicontext/components/Sx.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN: "Bea changed the status from Todo to Done · 5h ago" read as bright and as tall as what
// people wrote. A line of activity is one size down in the dim color; who did it and the values
// it names (a status, a person, a label) stay in the text's own color, so the facts stand out.

const expected = stylex.create({
	quiet: { color: color.muted, fontSize: font.meta },
	fact: { color: color.fg },
})

const TheIssue = Html.component({
	name: "TheIssue",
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
						Toaster(h, { children: [IssuePage(h, { key: "page", props: { number: 1 } })] }),
				}),
		}),
})

const classesOf = (style: (typeof expected)[keyof typeof expected]) =>
	String(sx(style).class ?? "")
		.split(/\s+/u)
		.filter((one) => one !== "")

/** The elements that read `text`, the innermost, drawn in `style`. */
const styled = (
	text: string,
	style: (typeof expected)[keyof typeof expected],
	exact: boolean,
): Locator.Locator =>
	Locator.make(`${JSON.stringify(text)} drawn as asked`, (root) =>
		Locator.all(root, Locator.text(text, { exact })).filter((node) => {
			const has = new Set(String(node.attrs?.["class"] ?? "").split(/\s+/u))
			return classesOf(style).every((one) => has.has(one))
		}),
	)

// with its time after it: the line as the stream shows it, not as its actions sheet repeats it
const LINE = "changed the status from Todo to Done ·"

describe("a line of an issue's activity", () => {
	it("is quiet, one size down, and its name and values are in the text's own color", async () => {
		const { layer } = world((board) => {
			board.issues.file({ id: "issue_a", title: "Ship it", status: "todo" }, person(BEA, 2), "k1")
			board.issues.edit("issue_a", "status", "todo", "done", person(BEA, 3), "k2")
			board.labels.create({ id: "l_bug", name: "Bug", color: "red" }, person(BEA, 1), "l1")
			board.labels.create({ id: "l_old", name: "Old", color: "red" }, person(BEA, 1), "l2")
			board.issues.edit("issue_a", "labels", "[]", '["l_bug","l_old"]', person(BEA, 4), "k3")
		})
		assert.isAbove(classesOf(expected.quiet).length, 1)
		assert.isAbove(classesOf(expected.fact).length, 0)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* page.expect(Locator.text(LINE)).toHaveCount(1)
			const words = styled(LINE, expected.quiet, false)
			yield* page.expect(words).toHaveCount(1)
			for (const fact of ["Bea", "Todo", "Done"]) {
				yield* page.expect(Locator.inside(words, styled(fact, expected.fact, true))).toHaveCount(1)
			}
			// the words between them stay dim: none of them is drawn as a fact
			yield* page
				.expect(Locator.inside(words, styled("changed", expected.fact, false)))
				.toHaveCount(0)
			// labels too, each by name
			const labelled = styled("added the labels Bug and Old ·", expected.quiet, false)
			yield* page.expect(labelled).toHaveCount(1)
			for (const fact of ["Bug", "Old"]) {
				yield* page
					.expect(Locator.inside(labelled, styled(fact, expected.fact, true)))
					.toHaveCount(1)
			}
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})
