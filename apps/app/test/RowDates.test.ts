import * as stylex from "@stylexjs/stylex"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { IssuesPage } from "../src/IssuesPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { sx } from "../src/ui/uicontext/components/Sx.ts"
import { color, status as statusColor } from "../src/ui/uicontext/components/tokens.stylex.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN: every cell after a row's title went dim, and an issue's two dates sat side by side with
// nothing to tell them apart. A date past and still owed stays in the danger colour, a status
// mark keeps its own, and each date says on hover which one it is.

/** The colours a cell's words can take, as the list's own styles write them. */
const tones = stylex.create({
	danger: { color: color.danger },
	muted: { color: color.muted },
})

const classesOf = (style: (typeof tones)[keyof typeof tones]) =>
	String(sx(style).class ?? "")
		.split(/\s+/u)
		.filter((one) => one !== "")

const carries = (node: Locator.Node, style: (typeof tones)[keyof typeof tones]) => {
	const has = new Set(String(node.attrs?.["class"] ?? "").split(/\s+/u))
	return classesOf(style).every((one) => has.has(one))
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

/** The row's cell that says it is `name`: "Due date: …", "Status: …". */
const cellOf = (name: string) =>
	Locator.make(`the ${name} cell`, (root) =>
		Locator.elements(root).filter(
			(node) => node.attrs?.["role"] === "gridcell" && Locator.textOf(node).startsWith(`${name}: `),
		),
	)

// filed and due on days long past, so it is overdue whenever the test runs; noon, so the day is
// the same in any time zone
const seed = () =>
	world((board) => {
		board.issues.file(
			{ id: "issue_a", title: "Ship it", status: "todo", due: 20_200_101 },
			person(BEA, Date.UTC(2020, 5, 15, 12)),
			"k1",
		)
	})

describe("an issue row's dates", () => {
	it("keeps an overdue day in the danger colour, and the status mark in its own", async () => {
		assert.isAbove(classesOf(tones.danger).length, 0)
		let due: ReadonlyArray<Locator.Node> = []
		let status: ReadonlyArray<Locator.Node> = []
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllIssues, {})
			yield* page.expect(Locator.text("Ship it")).toExist()
			yield* page
				.expect(
					Locator.make("the due cell", (root) => {
						const found = Locator.all(root, cellOf("Due date"))
						due = found
						status = Locator.all(root, cellOf("Status"))
						return found
					}),
				)
				.toHaveCount(1)
		}).pipe(Effect.scoped, Effect.provide(seed().layer), Effect.runPromise)
		const inside = due.flatMap((cell) => Locator.elements(cell))
		// the words sit in a danger-toned span, and nothing inside it dims them again
		const toned = inside.filter((node) => carries(node, tones.danger))
		assert.lengthOf(toned, 1)
		assert.include(toned.map(Locator.textOf).join(""), "Jan 1")
		const under = toned.flatMap((span) => Locator.elements(span).filter((node) => node !== span))
		assert.isEmpty(under.filter((node) => carries(node, tones.muted)))
		// the status mark draws in its status's own colour, not the cell's dim one
		const marks = status
			.flatMap((cell) => Locator.elements(cell))
			.filter((node) => String(node.attrs?.["style"] ?? "").includes(statusColor.todo))
		assert.isAbove(marks.length, 0)
	})

	it("says on hover which day is due and which the issue was filed", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllIssues, {})
			yield* page.expect(Locator.text("Ship it")).toExist()
			yield* page.expect(Locator.text("Due Jan 1, 2020 · Set on the issue's page")).toExist()
			yield* page
				.expect(Locator.text("Filed Jun 15, 2020 · Set when the issue was filed"))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(seed().layer), Effect.runPromise)
	})
})
