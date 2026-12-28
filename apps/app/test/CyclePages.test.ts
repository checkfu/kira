import { daysText } from "@kira/board/Cycles"
import { person } from "@kira/board/Values"
import { Deferred, Effect, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it, vi } from "vitest"
import { CyclePage } from "../src/CyclePage.ts"
import { CyclesLink } from "../src/CyclesLink.ts"
import { CyclesPage } from "../src/CyclesPage.ts"
import { daysWith, nextCycle } from "../src/CycleWords.ts"
import { today } from "../src/fields.ts"
import { IssuesPage } from "../src/IssuesPage.ts"
import type { CycleListed } from "../src/Kira.ts"
import { EditCycle } from "../src/Kira.ts"
import { chosenOf } from "../src/ListAddress.ts"
import { LiveIssues } from "../src/LiveIssues.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { UndoSchedule } from "../src/UndoSchedule.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// The cycles as the board keeps them: planned from their list, followed on their page, and closed
// where the person says the unfinished issues go. A workspace with none sees no link to them.

const bea = (at: number) => person(BEA, at)
/** Noon in UTC on a day of January 2026, so the cycle is long over by any clock that runs this. */
const at = (day: number) => Date.UTC(2026, 0, day, 12)

/** The part named, under the words, the clock and the notices the shell gives it. */
const TheCycles = Html.component({
	name: "TheCycles",
	props: Schema.Struct({
		shows: Schema.Literals(["list", "one", "link", "issues"]),
		live: Schema.optional(Schema.Boolean),
	}),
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
								UndoSchedule(h, { key: "undo-schedule" }),
								h.props.live && LiveIssues(h, { key: "live" }),
								h.props.shows === "list"
									? CyclesPage(h, { key: "cycles" })
									: h.props.shows === "one"
										? CyclePage(h, { key: "cycle", props: { id: "c1" } })
										: h.props.shows === "link"
											? CyclesLink(h, { key: "link", props: { current: false } })
											: IssuesPage(h, {
													key: "issues",
													props: {
														project: null,
														list: "all",
														layout: "list",
														chosen: chosenOf({}),
													},
												}),
							],
						}),
				}),
		}),
})

/** A cycle that ended in January 2026: one issue done, two not, one of those put in late. */
const over = () =>
	world((board) => {
		board.cycles.create(
			{ id: "c1", name: "Cycle 1", start: 20_260_105, end: 20_260_118 },
			bea(at(1)),
			"c1",
		)
		for (const [id, title, estimate] of [
			["a", "Mix the dough", 3],
			["b", "Bake the bread", 5],
			["c", "Buy the flour", 2],
		] as const) {
			board.issues.file({ id, title, estimate, status: "todo" }, bea(at(1)), `k-${id}`)
		}
		board.issues.edit("a", "cycle", null, "c1", bea(at(2)), "in-a")
		board.issues.edit("b", "cycle", null, "c1", bea(at(2)), "in-b")
		board.issues.edit("c", "cycle", null, "c1", bea(at(9)), "in-c")
		board.issues.edit("a", "status", "todo", "done", bea(at(10)), "done-a")
	})

const first = Locator.inside(
	HtmlLocator.role("group", { name: "First day" }),
	HtmlLocator.role("spinbutton", { name: "Day" }),
)
const last = Locator.inside(
	HtmlLocator.role("group", { name: "Last day" }),
	HtmlLocator.role("spinbutton", { name: "Day" }),
)
const saveDays = HtmlLocator.role("button", { name: "Save days" })

describe("a cycle's page", () => {
	it("shows the incomplete date before leaving the field to press Cancel", async () => {
		const { layer } = over()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheCycles, { shows: "one" })
			yield* page.focus(last)
			yield* page.keydown(last, "Delete")
			yield* page.expect(Locator.text("Enter a full date", { exact: false })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Cancel" }))
			yield* page.expect(last).toHaveValue("18")
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("lets Cancel restore a date after an impossible day", async () => {
		const { board, layer } = over()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheCycles, { shows: "one" })
			const month = Locator.inside(
				HtmlLocator.role("group", { name: "Last day" }),
				HtmlLocator.role("spinbutton", { name: "Month" }),
			)
			yield* page.type(month, "2")
			yield* page.type(last, "3")
			yield* page.type(last, "0")
			yield* page.expect(Locator.text("February 2026 has 28 days.")).toExist()
			yield* page.expect(saveDays).toBeDisabled()
			yield* page.click(HtmlLocator.role("button", { name: "Cancel" }))
			yield* page.expect(last).toHaveValue("18")
			yield* page.expect(saveDays).toBeAbsent()
			assert.strictEqual(board.cycles.get("c1")?.end, 20_260_118)
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("waits for both days to be complete before saving a move", async () => {
		const { board, layer } = over()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheCycles, { shows: "one" })
			yield* page.type(first, "7")
			yield* page.focus(last)
			yield* page.keydown(last, "Delete")
			yield* page.blur(last)
			yield* page.expect(Locator.text("Enter a full date", { exact: false })).toExist()
			yield* page.expect(saveDays).toBeDisabled()
			yield* page.focus(first)
			yield* page.keydown(first, "Delete")
			yield* page.focus(last)
			yield* page.keydown(last, "2")
			yield* page.keydown(last, "1")
			yield* page.expect(saveDays).toBeDisabled()
			assert.strictEqual(board.cycles.get("c1")?.end, 20_260_118)
			yield* page.focus(first)
			yield* page.keydown(first, "7")
			yield* page.click(saveDays)
			assert.strictEqual(board.cycles.get("c1")?.start, 20_260_107)
			assert.strictEqual(board.cycles.get("c1")?.end, 20_260_121)
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("keeps another member's name and dates when the page refreshes during editing", async () => {
		const { board, layer, pulse } = over()
		const ada = "ada@example.com"
		board.people.invite(ada, bea(at(11)))
		board.people.join(ada, "Ada", person(ada, at(12)))
		const name = HtmlLocator.label("Cycle name")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheCycles, { shows: "one", live: true })
			yield* page.type(first, "7")
			yield* page.focus(name)
			yield* page.type(name, "Local")
			board.cycles.edit("c1", "name", "Cycle 1", "Remote", person(ada, at(13)), "rename")
			board.cycles.edit(
				"c1",
				"days",
				daysText(20_260_105, 20_260_118),
				daysText(20_260_105, 20_260_127),
				person(ada, at(14)),
				"extend",
			)
			yield* pulse
			yield* TestHost.settle
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.role("button", { name: "Delete Remote" })).toExist()
			yield* page.type(name, "Local plan")
			yield* page.blur(name)
			yield* page.click(saveDays)
			assert.deepStrictEqual(
				[board.cycles.get("c1")?.name, board.cycles.get("c1")?.start, board.cycles.get("c1")?.end],
				["Remote", 20_260_105, 20_260_127],
			)
			yield* page.expect(Locator.text("You wrote: “Local plan”")).toExist()
			yield* page.expect(name).toHaveValue("Remote")
			yield* page
				.expect(Locator.text("Choose Cancel to see the saved dates", { exact: false }))
				.toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Cancel" }))
			yield* page.type(first, "8")
			yield* page.click(saveDays)
			assert.strictEqual(board.cycles.get("c1")?.end, 20_260_130)
		}).pipe(
			Effect.scoped,
			Effect.provide([withOutside(layer), TestClock.layer()]),
			Effect.runPromise,
		)
	})

	it("keeps the next dates picked while Save days is on its way", async () => {
		const { board, layer } = over()
		const pending = Deferred.makeUnsafe<void>()
		const delayed = EditCycle.toLayer(
			Effect.succeed(({ id, field, was, to }) =>
				Effect.gen(function* () {
					yield* Deferred.await(pending)
					return board.cycles.edit(id, field, was, to, bea(at(15)), `move-${to}`)
				}),
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheCycles, { shows: "one" })
			yield* page.type(first, "7")
			yield* page.click(saveDays)
			yield* page.type(first, "9")
			yield* page.expect(saveDays).toBeDisabled()
			yield* Deferred.succeed(pending, undefined)
			yield* TestHost.settle
			assert.strictEqual(board.cycles.get("c1")?.start, 20_260_107)
			yield* page.click(saveDays)
			assert.strictEqual(board.cycles.get("c1")?.start, 20_260_109)
		}).pipe(Effect.scoped, Effect.provide([withOutside(layer), delayed]), Effect.runPromise)
	})

	it.each([
		{ start: 20_260_308, month: 2, day: 8, viewed: new Date(2026, 11, 18, 12) },
		{ start: 20_261_101, month: 10, day: 1, viewed: new Date(2027, 6, 1, 12) },
	])(
		"counts changes from midnight after $start even when viewed in another season",
		async ({ start, month, day, viewed }) => {
			vi.useFakeTimers({ toFake: ["Date"], now: viewed })
			try {
				const { layer } = world((board) => {
					board.cycles.create({ id: "c1", name: "Launch", start, end: start + 7 }, bea(1), "cycle")
					for (const [estimate, when] of [
						[2, new Date(2026, month, day, 23, 30)],
						[5, new Date(2026, month, day + 1, 0, 30)],
					] as const) {
						const id = `i${estimate}`
						board.issues.file({ id, title: id, estimate, status: "todo" }, bea(2), `create-${id}`)
						board.issues.edit(id, "cycle", null, "c1", bea(when.getTime()), `add-${id}`)
					}
				})
				await Effect.gen(function* () {
					const page = yield* HtmlPlay.make(TheCycles, { shows: "one" })
					yield* page.expect(Locator.text("Added after the first day: 1 issue, 5 points")).toExist()
				}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
			} finally {
				vi.useRealTimers()
			}
		},
	)

	it("says what is finished of what was planned, and what was added after the first day", async () => {
		const { layer } = over()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheCycles, { shows: "one" })
			yield* page.expect(Locator.text("Ended, not closed")).toExist()
			yield* page.expect(Locator.text("1 of 3 issues done")).toExist()
			yield* page.expect(Locator.text("3 of 10 points finished")).toExist()
			yield* page.expect(Locator.text("Added after the first day: 1 issue, 2 points")).toExist()
			yield* page.expect(Locator.text("Bake the bread")).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("asks where the unfinished issues go, and moves none before it is told", async () => {
		const { board, layer } = over()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheCycles, { shows: "one" })
			const close = HtmlLocator.role("button", { name: "Close the cycle" })
			yield* page.expect(close).toBeDisabled()
			assert.strictEqual(board.issues.get("b")?.cycle, "c1")
			yield* page.change(HtmlLocator.label("Where the unfinished issues go"), ":out")
			yield* page.click(close)
			yield* page.expect(HtmlLocator.role("button", { name: "Open it again" })).toExist()
			assert.isTrue(board.cycles.get("c1")?.closed)
			assert.deepStrictEqual(
				["a", "b", "c"].map((id) => board.issues.get(id)?.cycle),
				["c1", null, null],
			)
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("moves to days picked for it once they are saved, both in one change", async () => {
		const { board, layer } = over()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheCycles, { shows: "one" })
			yield* page.type(first, "7")
			assert.strictEqual(board.cycles.get("c1")?.start, 20_260_105)
			yield* page.click(saveDays)
			assert.strictEqual(board.cycles.get("c1")?.start, 20_260_107)
			assert.strictEqual(board.cycles.get("c1")?.end, 20_260_120)
			yield* page.expect(saveDays).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("can be renamed, deleted and restored after leaving its page", async () => {
		const { board, layer } = over()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheCycles, { shows: "one" })
			const name = HtmlLocator.label("Cycle name")
			yield* page.focus(name)
			yield* page.type(name, "January")
			yield* page.blur(name)
			assert.strictEqual(board.cycles.get("c1")?.name, "January")
			yield* page.click(HtmlLocator.role("button", { name: "Delete January" }))
			assert.isTrue(board.cycles.get("c1")?.archived)
			yield* page.expect(HtmlLocator.role("link", { name: "Go to Cycles" })).toExist()
			page.root.setProps({ shows: "list" })
			yield* TestHost.settle
			yield* page.click(HtmlLocator.role("button", { name: "Undo" }))
			yield* TestHost.settle
			assert.isFalse(board.cycles.get("c1")?.archived)
			yield* page.expect(Locator.text("January")).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})

describe("issues picked in a list", () => {
	it("are put in a cycle from Actions, where there is one", async () => {
		const { board, layer } = world((made) => {
			made.issues.file({ id: "a", title: "Mix the dough" }, bea(at(1)), "a")
			made.cycles.create(
				{ id: "c1", name: "Cycle 1", start: 20_270_104, end: 20_270_117 },
				bea(at(1)),
				"c",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheCycles, { shows: "issues" })
			yield* page.expect(Locator.text("Mix the dough")).toExist()
			yield* page.click(HtmlLocator.role("checkbox", { name: /Mix the dough/u }))
			yield* page.click(HtmlLocator.role("button", { name: "Actions" }))
			yield* page.type(HtmlLocator.role("combobox", { name: /Type a command/u }), "cycle")
			yield* page.press("Enter", { code: "Enter" })
			const field = HtmlLocator.role("combobox", { name: "Put in cycle…" })
			yield* page.type(field, "Cycle 1")
			yield* page.press("Enter", { code: "Enter" })
			assert.strictEqual(board.issues.get("a")?.cycle, "c1")
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})

describe("the cycles", () => {
	it.each(["start", "end"] as const)(
		"rejects form submission with an incomplete %s until it is corrected",
		async (which) => {
			const { board, layer } = world(() => {})
			const field = which === "start" ? first : last
			const expected = nextCycle([], today())[which]
			const make = HtmlLocator.role("button", { name: "Make cycle" })
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheCycles, { shows: "list" })
				yield* page.click(HtmlLocator.role("button", { name: "New cycle" }))
				yield* page.focus(field)
				yield* page.keydown(field, "Delete")
				yield* page.submit(field)
				assert.deepStrictEqual(board.cycles.list(), [])
				yield* page.expect(make).toBeDisabled()
				for (const digit of String(expected).slice(-2)) {
					yield* page.keydown(field, digit)
				}
				yield* page.click(make)
				assert.strictEqual(board.cycles.list()[0]?.[which], expected)
			}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
		},
	)

	it("are planned from their list, two weeks from today to begin with", async () => {
		const { board, layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheCycles, { shows: "list" })
			yield* page.expect(Locator.text("No cycles yet")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "New cycle" }))
			yield* page.click(HtmlLocator.role("button", { name: "Make cycle" }))
			const [made] = board.cycles.list()
			assert.strictEqual(made?.name, "Cycle 1")
			assert.strictEqual(made?.start, today())
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("have a link in the sidebar only where there are some, which says when one has ended", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheCycles, { shows: "link" })
			yield* page.expect(HtmlLocator.role("link", { name: /Cycles/u })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(world(() => {}).layer)), Effect.runPromise)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheCycles, { shows: "link" })
			yield* page.expect(HtmlLocator.role("link", { name: /Cycles/u })).toExist()
			yield* page.expect(Locator.text("Ended")).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(over().layer)), Effect.runPromise)
	})
})

describe("a cycle's days", () => {
	it("stay as many when the first is moved; the last alone is set as it is picked", () => {
		const days = { start: 20_261_224, end: 20_270_106 }
		assert.deepStrictEqual(daysWith(days, "start", 20_270_104), {
			start: 20_270_104,
			end: 20_270_117,
		})
		assert.deepStrictEqual(daysWith(days, "end", 20_270_110), {
			start: 20_261_224,
			end: 20_270_110,
		})
	})
})

describe("a new cycle", () => {
	const cycle = (name: string, start: number, end: number): CycleListed => ({
		id: name,
		name,
		start,
		end,
		closed: false,
		archived: false,
		createdAt: 1,
		issues: 0,
		done: 0,
		unfinished: 0,
		points: 0,
		pointsDone: 0,
	})

	it("starts the day after the last one ends, or today, under the next free number", () => {
		assert.deepStrictEqual(nextCycle([], 20_270_104), {
			name: "Cycle 1",
			start: 20_270_104,
			end: 20_270_117,
		})
		assert.deepStrictEqual(nextCycle([cycle("Cycle 2", 20_270_118, 20_270_131)], 20_270_120), {
			name: "Cycle 3",
			start: 20_270_201,
			end: 20_270_214,
		})
		assert.strictEqual(
			nextCycle([cycle("Old", 20_260_104, 20_260_117)], 20_270_120).start,
			20_270_120,
		)
	})
})
