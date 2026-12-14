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
import { iconPaths } from "../src/ui/uicontext/components/icons/paths.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { sx } from "../src/ui/uicontext/components/Sx.ts"
import { color } from "../src/ui/uicontext/components/tokens.stylex.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN at a phone's width: an issue row had two right edges, the assignee alone at the end of the
// first line and the pills and the dates at the start of the second. Now the title has the first
// line to itself, after its marks; the second line ends in the dates, then the assignee. And a
// due day carries a calendar, so it is not read as the day the issue was filed.
//
// The host draws no layout: what is pinned here is that each part carries the place the list's
// own styles give it on a narrow screen. StyleX writes one class per declaration, so the same
// declaration written here is the same class there (as RowDates.test.ts reads a colour).

const NARROW = "@media (max-width: 639px)"
const places = stylex.create({
	// the dates, at the end of the second line
	dates: { order: { default: 0, [NARROW]: 3 } },
	// the people, after the dates: the row's one right edge
	people: { order: { default: 0, [NARROW]: 4 } },
	// what pushes them there
	spacer: { display: { default: "none", [NARROW]: "block" }, order: 2, flexGrow: 1, height: 0 },
	// the title's first line, less what is before it (the priority, the key, the status): nothing
	// after it. Before, the people's room came off it too (192px)
	titleAlone: { flexBasis: { default: 0, [NARROW]: "calc(100% - 128px)" } },
	danger: { color: color.danger },
})

type Place = (typeof places)[keyof typeof places]
const classesOf = (style: Place) =>
	String(sx(style).class ?? "")
		.split(/\s+/u)
		.filter((one) => one !== "")
const carries = (node: Locator.Node, style: Place) => {
	const has = new Set(String(node.attrs?.["class"] ?? "").split(/\s+/u))
	return classesOf(style).every((one) => has.has(one))
}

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

// assigned, and due on a day long past, so it is overdue whenever the test runs
const seed = () =>
	world((board) => {
		board.issues.file(
			{ id: "issue_a", title: "Ship it", status: "todo", due: 20_200_101, assignee: BEA },
			person(BEA, Date.UTC(2020, 5, 15, 12)),
			"k1",
		)
	})

/** The issue's row as drawn (not its group's header): every element in it. */
const drawn = async () => {
	let rows: ReadonlyArray<Locator.Node> = []
	await Effect.gen(function* () {
		const page = yield* HtmlPlay.make(AllIssues, {})
		yield* page.expect(Locator.text("Ship it")).toExist()
		rows = page.root.all(
			Locator.make("the rows", (root) =>
				Locator.elements(root).filter(
					(node) => node.attrs?.["role"] === "row" && Locator.textOf(node).includes("Ship it"),
				),
			),
		)
	}).pipe(Effect.scoped, Effect.provide(seed().layer), Effect.runPromise)
	assert.lengthOf(rows, 1)
	return Locator.elements(rows[0]!)
}

/** The slot around the cell that says it is `name`: "Due date: …", "Assignee: …". */
const slotOf = (inside: ReadonlyArray<Locator.Node>, name: string) => {
	const cell = inside.find(
		(node) => node.attrs?.["role"] === "gridcell" && Locator.textOf(node).startsWith(`${name}: `),
	)
	assert.isDefined(cell, `no ${name} cell`)
	const slot = inside.find((node) => (node.children ?? []).includes(cell))
	assert.isDefined(slot, `no slot around the ${name} cell`)
	return { cell, slot }
}

describe("an issue row at a phone's width", () => {
	it("ends its second line in the dates, then the assignee, and gives the title the first", async () => {
		assert.isAbove(classesOf(places.people).length, 0)
		const inside = await drawn()
		assert.isTrue(carries(slotOf(inside, "Assignee").slot, places.people), "assignee last")
		assert.isTrue(carries(slotOf(inside, "Due date").slot, places.dates), "due before it")
		assert.isTrue(carries(slotOf(inside, "Created").slot, places.dates), "filed before it")
		assert.lengthOf(
			inside.filter((node) => carries(node, places.spacer)),
			1,
		)
		const title = inside.find((node) => node.attrs?.["data-title-cell"] !== undefined)
		assert.isDefined(title)
		assert.isTrue(carries(title, places.titleAlone), "the title keeps the first line")
	})

	it("marks the due day with a calendar, in the danger colour with its words when overdue", async () => {
		const inside = await drawn()
		const { cell } = slotOf(inside, "Due date")
		const within = Locator.elements(cell)
		const calendar = within.find(
			(node) => node.tag === "path" && node.attrs?.["d"] === iconPaths.calendar,
		)
		assert.isDefined(calendar, "no calendar")
		const toned = within.filter((node) => carries(node, places.danger))
		assert.lengthOf(toned, 1)
		assert.include(Locator.elements(toned[0]!), calendar)
		// the filed day has none
		const filed = Locator.elements(slotOf(inside, "Created").cell)
		assert.isUndefined(filed.find((node) => node.tag === "path"))
	})
})
