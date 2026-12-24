import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it, vi } from "vitest"
import { dayOf, dueSpan } from "@kira/board/ChosenFilter"
import { IssueCalendar, weeksOf } from "../src/IssueCalendar.ts"
import { IssuesPage } from "../src/IssuesPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// The issues as a month by due day: a cell for each day, the issues due that day in it, a month at
// a time, the weeks from Monday to Sunday.

const TheCalendar = Html.component({
	name: "TheCalendar",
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
									props: { project: null, list: "all", layout: "calendar" },
								}),
						}),
				}),
		}),
})

describe("the weeks of a month", () => {
	it("run Monday to Sunday and cover the month, a day of the next or the last beside it", () => {
		// December 2026 starts on a Tuesday and ends on a Thursday
		const weeks = weeksOf(202_612)
		assert.deepStrictEqual(
			weeks.map((week) => week.map((day) => dayOf(day))),
			[
				[20_261_130, 20_261_201, 20_261_202, 20_261_203, 20_261_204, 20_261_205, 20_261_206],
				[20_261_207, 20_261_208, 20_261_209, 20_261_210, 20_261_211, 20_261_212, 20_261_213],
				[20_261_214, 20_261_215, 20_261_216, 20_261_217, 20_261_218, 20_261_219, 20_261_220],
				[20_261_221, 20_261_222, 20_261_223, 20_261_224, 20_261_225, 20_261_226, 20_261_227],
				[20_261_228, 20_261_229, 20_261_230, 20_261_231, 20_270_101, 20_270_102, 20_270_103],
			],
		)
	})
})

describe("the calendar layout", () => {
	const thisMonth = new Date()
	const due = (day: number) => dayOf(new Date(thisMonth.getFullYear(), thisMonth.getMonth(), day))

	it("puts each issue in the cell of its due day, and none that has no due day", async () => {
		const { layer } = world((board) => {
			board.issues.file({ id: "a", title: "Ship the beta", due: due(10) }, person(BEA, 2), "k1")
			board.issues.file({ id: "b", title: "Write the notes", due: due(10) }, person(BEA, 3), "k2")
			board.issues.file({ id: "c", title: "Someday thing" }, person(BEA, 4), "k3")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheCalendar, {})
			yield* page.expect(Locator.text("Ship the beta")).toExist()
			yield* page.expect(Locator.text("Write the notes")).toExist()
			yield* page.expect(Locator.text("Someday thing")).toBeAbsent()
			const cell = HtmlLocator.role("gridcell", { name: /: 2 due$/u })
			yield* page.expect(cell).toHaveCount(1)
			yield* page
				.expect(Locator.inside(cell, Locator.text("Ship the beta", { exact: false })))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says on a phone that the week goes on sideways, in words: the grid is wider than the screen", async () => {
		const { layer } = world(() => undefined)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheCalendar, {})
			yield* page.expect(Locator.text("Swipe sideways for the rest of the week.")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("moves a month on and back, and Today comes home", async () => {
		const { layer } = world((board) => {
			board.issues.file({ id: "a", title: "This month's", due: due(10) }, person(BEA, 2), "k1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheCalendar, {})
			yield* page.expect(Locator.text("This month's", { exact: false })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Later month" }))
			yield* page.expect(Locator.text("This month's", { exact: false })).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Today" }))
			yield* page.expect(Locator.text("This month's", { exact: false })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

it.each(["overdue", "none", "week", "outside"])(
	"keeps the %s list due filter when the calendar changes month",
	async (preset) => {
		const now = new Date(2026, 11, 30)
		vi.useFakeTimers({ toFake: ["Date"], now })
		try {
			const { layer, board } = world((b) => {
				b.issues.file({ id: "a", title: "Still owed", due: 20_261_207 }, person(BEA, 2), "a")
				b.issues.file(
					{ id: "b", title: "Already done", due: 20_261_215, status: "done" },
					person(BEA, 3),
					"b",
				)
				b.issues.file({ id: "c", title: "Tomorrow", due: 20_261_231 }, person(BEA, 4), "c")
				b.issues.file({ id: "d", title: "Next month", due: 20_270_101 }, person(BEA, 5), "d")
				b.issues.file({ id: "e", title: "Someday" }, person(BEA, 6), "e")
			})
			await Effect.gen(function* () {
				const due =
					preset === "outside"
						? { from: 20_261_210, to: 20_261_220, not: true }
						: dueSpan(preset, now)
				const filter = { due }
				const page = yield* HtmlPlay.make(IssueCalendar, { filter })
				const matches = board.issues.list(filter, { take: 10 }).entries
				if (preset === "none") {
					yield* page.expect(Locator.text("Choose Display → List", { exact: false })).toExist()
				}
				for (const month of [202_612, 202_701]) {
					if (month === 202_701) {
						yield* page.click(HtmlLocator.role("button", { name: "Later month" }))
					}
					for (const issue of board.issues.list({}, { take: 10 }).entries) {
						const text = Locator.text(issue.title)
						if (
							issue.due !== null &&
							Math.floor(issue.due / 100) === month &&
							matches.some((row) => row.id === issue.id)
						) {
							yield* page.expect(text).toExist()
						} else {
							yield* page.expect(text).toBeAbsent()
						}
					}
				}
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		} finally {
			vi.useRealTimers()
		}
	},
)
