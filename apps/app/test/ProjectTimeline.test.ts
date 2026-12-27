import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Router } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { dayFromIso, todayIso } from "../src/Dates.ts"
import { LookingProvider } from "../src/Looking.ts"
import { today } from "../src/fields.ts"
import { NowProvider } from "../src/Now.ts"
import { ProjectsPage } from "../src/ProjectsPage.ts"
import { PULLS } from "../src/ProjectTimeline.ts"
import { AppRoute } from "../src/routes.ts"
import { moved, spanOf } from "../src/Timeline.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// The projects over time, on a real board in memory: dragging an end, moving it by keyboard, giving
// a project its first dates, and what the board says of each.

const Stage = Html.component({
	name: "Stage",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en-US", labels: KIRA_WORDS },
			view: () =>
				NowProvider(h, {
					key: "now",
					view: () =>
						Toaster(h, {
							children: [
								LookingProvider(h, {
									key: "looking",
									view: () =>
										ProjectsPage(h, { key: "page", props: { layout: "timeline", zoom: "month" } }),
								}),
							],
						}),
				}),
		}),
})

/** So many days from today, as the board keeps a day. */
const inDays = (days: number) => moved({ start: today(), target: null }, "start", days).start ?? 0

const slider = (name: string) => HtmlLocator.role("slider", { name })
const START = inDays(3)
const TARGET = inDays(30)

const seeded = () => {
	const made = world((board) => {
		board.projects.create(
			{ id: "p1", title: "Launch", start: START, target: TARGET },
			person(BEA, 2),
			"k1",
		)
		board.projects.create({ id: "p2", title: "Someday" }, person(BEA, 2), "k2")
		board.milestones.create(
			{ id: "m1", project: "p1", name: "Beta", target: inDays(10) },
			person(BEA, 3),
			"k3",
		)
	})
	const dates = (id: string) => {
		const project = made.board.projects.get(id)
		return [project?.start, project?.target]
	}
	return { ...made, dates }
}

const drag = (phase: "start" | "move" | "end", dx: number) =>
	({ _tag: "Dragged", end: "target", phase, dx }) as const

describe("the projects' timeline", () => {
	it("draws a bar with its milestones, and lists what has no dates below", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(slider("Start of Launch")).toExist()
			yield* page.expect(slider("Target of Launch")).toExist()
			yield* page.expect(HtmlLocator.role("link", { name: /^Milestone Beta/ })).toExist()
			yield* page.expect(slider("Start of Someday")).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "Add dates: Someday" })).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: /Launch/ })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("lets a viewer follow the project and its milestones without offering date edits", async () => {
		const { board, layer } = seeded()
		const cy = "cy@example.com"
		board.people.join(cy, "Cy", person(cy, 5), true)
		board.people.setRole(cy, "owner", person(BEA, 6))
		board.people.setRole(BEA, "viewer", person(cy, 7))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(HtmlLocator.role("link", { name: "Launch" })).toExist()
			yield* page.expect(HtmlLocator.role("link", { name: /^Milestone Beta/ })).toExist()
			yield* page.expect(HtmlLocator.role("slider")).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "Add dates: Someday" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("keeps the handle at the visible edge and moves back on the first reverse arrow", async () => {
		const start = dayFromIso(spanOf("month", todayIso()).from)
		const { board, layer } = world((made) => {
			made.projects.create(
				{ id: "p1", title: "Launch", start, target: TARGET },
				person(BEA, 2),
				"k1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			const handle = slider("Start of Launch")
			yield* page.keydown(handle, "ArrowLeft", { shift: true })
			yield* page.expect(handle).toExist()
			yield* page.keydown(handle, "ArrowRight")
			yield* page.keydown(handle, "Enter")
			yield* TestHost.settle
			assert.strictEqual(
				board.projects.get("p1")?.start,
				moved({ start, target: TARGET }, "start", 1).start,
			)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("changes the target once, when a drag is let go, and one Undo puts it back", async () => {
		const { board, layer, dates } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			const target = slider("Target of Launch")
			yield* page.mounted(target, PULLS.target, drag("start", 0))
			// five pixels a day
			yield* page.mounted(target, PULLS.target, drag("move", 21))
			assert.deepStrictEqual(dates("p1"), [START, TARGET])
			yield* page.mounted(target, PULLS.target, drag("end", 35))
			yield* TestHost.settle
			assert.deepStrictEqual(dates("p1"), [START, inDays(37)])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		board.undoLast(person(BEA, Date.now()), 0, "undo")
		assert.deepStrictEqual(dates("p1"), [START, TARGET])
	})

	it("keeps nothing of a drag given up, and never takes an end past the other", async () => {
		const { layer, dates } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			const target = slider("Target of Launch")
			yield* page.mounted(target, PULLS.target, drag("move", 50))
			yield* page.mounted(target, PULLS.target, { _tag: "GaveUp" })
			yield* TestHost.settle
			assert.deepStrictEqual(dates("p1"), [START, TARGET])
			yield* page.mounted(target, PULLS.target, drag("end", -5000))
			yield* TestHost.settle
			assert.deepStrictEqual(dates("p1"), [START, START])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("moves an end with the arrow keys, kept as one change by Enter and dropped by Escape", async () => {
		const { board, layer, dates } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			const start = slider("Start of Launch")
			yield* page.keydown(start, "ArrowRight")
			yield* page.keydown(start, "Escape")
			yield* page.keydown(start, "Enter")
			yield* page.expectIgnored()
			yield* page.keydown(start, "ArrowRight", { shift: true })
			yield* page.keydown(start, "ArrowLeft")
			assert.deepStrictEqual(dates("p1"), [START, TARGET])
			yield* page.keydown(start, "Enter")
			yield* TestHost.settle
			assert.deepStrictEqual(dates("p1"), [inDays(9), TARGET])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		board.undoLast(person(BEA, Date.now()), 0, "undo")
		assert.deepStrictEqual(dates("p1"), [START, TARGET])
	})

	for (const end of ["start", "target"] as const) {
		it(`protects a teammate's other date when confirming the ${end} by keyboard`, async () => {
			const { board, layer, dates } = seeded()
			const ada = "ada@example.com"
			board.people.invite(ada, person(BEA, 4))
			board.people.join(ada, "Ada", person(ada, 5))
			const start = end === "start"
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Stage, {})
				const handle = slider(start ? "Start of Launch" : "Target of Launch")
				yield* page.keydown(handle, start ? "ArrowRight" : "ArrowLeft", { shift: true })
				if (start) {
					board.projects.edit("p1", "target", TARGET, inDays(6), person(ada, 6), "shorter")
				} else {
					board.projects.edit("p1", "start", START, inDays(25), person(ada, 6), "shorter")
				}
				yield* page.keydown(handle, "Enter")
				yield* TestHost.settle
				assert.deepStrictEqual(dates("p1"), start ? [START, inDays(6)] : [inDays(25), TARGET])
				yield* page.expect(Locator.text(`Couldn't change the ${end} date of Launch`)).toExist()
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		})
	}

	it("keeps independent start and target changes when neither crosses the other", async () => {
		const { board, layer, dates } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			const start = slider("Start of Launch")
			yield* page.keydown(start, "ArrowRight", { shift: true })
			board.projects.edit("p1", "target", TARGET, inDays(16), person(BEA, 4), "shorter")
			yield* page.keydown(start, "Enter")
			yield* TestHost.settle
			assert.deepStrictEqual(dates("p1"), [inDays(10), inDays(16)])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says why when the board refuses a date", async () => {
		const { board, layer, dates } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			const target = slider("Target of Launch")
			yield* page.expect(target).toExist()
			// someone archives it while this page still shows it
			board.projects.edit("p1", "archived", false, true, person(BEA, 4), "k4")
			yield* page.mounted(target, PULLS.target, drag("end", 35))
			yield* TestHost.settle
			assert.deepStrictEqual(dates("p1"), [START, TARGET])
			yield* page.expect(Locator.text("Couldn't change the target date of Launch")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("keeps the zoom in the address, months being the one with none", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.click(HtmlLocator.role("radio", { name: "Quarters" }))
			yield* TestHost.settle
			const at = yield* Router.currentRoute(AppRoute)
			assert.deepStrictEqual(
				[at._tag, at.search],
				["Projects", { view: "timeline", zoom: "quarter" }],
			)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("shows 200 projects, a bar for each", async () => {
		const { layer } = world((board) => {
			for (let n = 0; n < 200; n += 1) {
				board.projects.create(
					{ id: `p${n}`, title: `Project ${n}`, start: START, target: TARGET },
					person(BEA, 2),
					`k${n}`,
				)
			}
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			assert.lengthOf(page.root.all(Locator.attr("data-bar", "")), 200)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
