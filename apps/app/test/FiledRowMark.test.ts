import * as stylex from "@stylexjs/stylex"
import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { IssuesPage } from "../src/IssuesPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { sx } from "../src/ui/uicontext/components/Sx.ts"
import { tint } from "../src/ui/uicontext/components/tints.stylex.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN: the row of an issue just filed from New issue looked like every other. It is tinted for a
// few seconds, then fades back: the tint is let go, so it does not stay on for the page's life.

/** The tint a row just added takes, as the list's own styles write it. */
const tones = stylex.create({ fresh: { backgroundColor: tint.accentSoft } })

const classesOf = (style: typeof tones.fresh) =>
	String(sx(style).class ?? "")
		.split(/\s+/u)
		.filter((one) => one !== "")

const tinted = (node: Locator.Node) => {
	const has = new Set(String(node.attrs?.["class"] ?? "").split(/\s+/u))
	return classesOf(tones.fresh).every((one) => has.has(one))
}

/** The issue list as the shell draws it: under the words, the clock and the toasts. */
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

/** A list row by its title. */
const rowOf = (title: string) =>
	Locator.make(`the row of ${title}`, (root) =>
		Locator.elements(root).filter(
			(node) => node.attrs?.["role"] === "row" && Locator.textOf(node).includes(title),
		),
	)

describe("the row of an issue just filed", () => {
	it("is tinted for a few seconds, then fades back", async () => {
		assert.isAbove(classesOf(tones.fresh).length, 0)
		const { layer } = world((board) => {
			board.issues.file({ id: "issue_a", title: "Already here" }, person(BEA, 2), "k1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllIssues, {})
			yield* page.expect(Locator.text("Already here")).toExist()
			yield* page.press("c")
			yield* page.type(HtmlLocator.label("Issue title"), "Ship it")
			yield* page.click(HtmlLocator.role("button", { name: "Create issue" }))
			yield* page.expect(Locator.text("Ship it")).toExist()
			// a moment later it still stands out from the rows that were there
			yield* TestClock.adjust("3 seconds")
			yield* TestHost.settle
			assert.isTrue(tinted(page.root.get(rowOf("Ship it"))))
			assert.isFalse(tinted(page.root.get(rowOf("Already here"))))
			// then it is let go, and looks as the others do
			yield* TestClock.adjust("5 seconds")
			yield* TestHost.settle
			assert.isFalse(tinted(page.root.get(rowOf("Ship it"))))
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})
})
