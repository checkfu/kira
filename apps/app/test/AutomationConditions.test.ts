import type { Definition, EventCondition } from "@kira/board/Automations"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { conditionWith, newCondition } from "../src/AutomationConditionForm.ts"
import { AutomationPage } from "../src/AutomationPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// What a start asks of its record, picked and read by name: a person never types or reads an id.

const BOT = `agent_${"c".repeat(32)}`

const TheAutomation = Html.component({
	name: "TheAutomation",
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
					view: () => AutomationPage(h, { key: "page", props: { id: "a1" } }),
				}),
		}),
})

const asks = (
	on: "issue" | "message" | "row",
	conditions: ReadonlyArray<EventCondition>,
): Definition => ({
	trigger: { kind: "event", on, when: { kind: "created" }, conditions },
	start: "look",
	steps: { look: { kind: "agent", prompt: "Look at it.", next: null } },
	bot: BOT,
	budget: 25,
})

/** A workspace with one automation, its draft asking this. */
const asking = (definition: Definition) =>
	world((made) => {
		made.bots.connect(BOT, "Claude", person(BEA, 2))
		made.projects.create({ id: "p9", title: "Billing" }, person(BEA, 2), "p9")
		made.channels.create({ id: "chn_1", title: "launch" }, person(BEA, 2), "c1")
		made.automations.create({ id: "a1", title: "Watch" }, person(BEA, 3), "a1")
		made.automations.saveDraft("a1", 0, definition, person(BEA, 4), "d1")
	})

for (const kind of ["event", "queue"] as const) {
	const onDay = (day: number): Definition =>
		kind === "event"
			? asks("issue", [{ field: "due", is: 20_270_200 + day }])
			: {
					...asks("issue", []),
					trigger: {
						kind: "queue",
						view: "lake_issues",
						filters: [{ column: "due", op: "lt", value: Date.UTC(2027, 1, day) }],
						on: ["issue"],
					},
				}
	const label = kind === "event" ? "Value for condition 1" : "Value for filter 1"
	const day = Locator.inside(
		HtmlLocator.role("group", { name: label }),
		HtmlLocator.role("spinbutton", { name: "Day" }),
	)
	const save = HtmlLocator.role("button", { name: "Save draft" })
	const clear = HtmlLocator.role("button", { name: `Clear ${label.toLowerCase()}` })

	it(`keeps the ${kind} draft open until a due day is complete and valid`, async () => {
		const { board, layer } = asking(onDay(15))
		const saved = () => board.automations.versions("a1")[0]?.definition.trigger
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page.click(HtmlLocator.role("button", { name: "Edit" }))
			yield* page.type(day, "7")
			yield* page.focus(day)
			yield* page.keydown(day, "Delete")
			yield* page.click(save)
			assert.deepStrictEqual(saved(), onDay(15).trigger)
			yield* page.expect(save).toExist()
			yield* page.focus(day)
			yield* page.keydown(day, "2")
			yield* page.keydown(day, "9")
			yield* page.expect(Locator.text("February 2027 has 28 days.")).toExist()
			yield* page.click(save)
			assert.deepStrictEqual(saved(), onDay(15).trigger)
			yield* page.focus(day)
			yield* page.keydown(day, "2")
			yield* page.keydown(day, "Enter")
			yield* page.click(save)
			yield* page.expect(save).toBeAbsent()
			assert.deepStrictEqual(saved(), onDay(2).trigger)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it(`handles an explicit Clear of a ${kind} date after an incomplete edit`, async () => {
		const { board, layer } = asking(onDay(15))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page.click(HtmlLocator.role("button", { name: "Edit" }))
			yield* page.keydown(day, "Delete")
			yield* page.click(clear)
			yield* page.click(save)
			const saved = board.automations.versions("a1")[0]?.definition.trigger
			if (kind === "event") {
				yield* page.expect(save).toBeAbsent()
				assert.deepStrictEqual(saved, asks("issue", [{ field: "due", is: null }]).trigger)
			} else {
				yield* page.expect(save).toExist()
				assert.deepStrictEqual(saved, onDay(15).trigger)
			}
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
}

describe("a start's conditions, by name", () => {
	it("reads each on its page by what its fields and values are called", async () => {
		const { layer } = asking(
			asks("issue", [
				{ field: "priority", is: "urgent" },
				{ field: "assignee", is: BEA },
				{ field: "project", is: "p9" },
				{ field: "due", is: null },
			]),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page
				.expect(
					Locator.text(
						"When an issue is filed, if its priority is Urgent, its assignee is Bea, its project is Billing and its due date is empty",
					),
				)
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("opens a new draft from an Edit press on the version, not only from More", async () => {
		const { layer } = asking(asks("issue", [{ field: "title", contains: "bug" }]))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page.expect(HtmlLocator.role("button", { name: "Save draft" })).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Edit" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Save draft" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("picks a value the way its field is picked, and keeps its id", async () => {
		const { board, layer } = asking(asks("issue", [{ field: "title", contains: "bug" }]))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page.click(HtmlLocator.role("button", { name: "More" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Edit as a new draft" }))
			const field = HtmlLocator.label("Field for condition 1")
			// what only kira reads isn't offered, and no column is said as it is kept
			yield* page
				.expect(Locator.inside(field, HtmlLocator.role("option", { name: "its due date" })))
				.toHaveCount(1)
			yield* page.expect(Locator.inside(field, Locator.text("_", { exact: false }))).toBeAbsent()
			yield* page.change(field, "priority")
			yield* page.change(HtmlLocator.label("Value for condition 1"), "urgent")
			yield* page.click(HtmlLocator.role("button", { name: "And only if…" }))
			yield* page.change(HtmlLocator.label("Field for condition 2"), "project")
			yield* page.change(HtmlLocator.label("Value for condition 2"), "p9")
			yield* page.click(HtmlLocator.role("button", { name: "And only if…" }))
			// one of some: each is picked, with a place for another
			yield* page.change(HtmlLocator.label("Field for condition 3"), "status")
			yield* page.change(HtmlLocator.label("How condition 3 compares"), "in")
			yield* page.change(HtmlLocator.label("Value for condition 3"), "todo")
			yield* page.change(HtmlLocator.label("Value for condition 3, choice 2"), "in_review")
			yield* page.click(HtmlLocator.role("button", { name: "Save draft" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Save draft" })).toBeAbsent()
			const trigger = board.automations.versions("a1")[0]?.definition.trigger
			assert.deepStrictEqual(trigger?.kind === "event" ? trigger.conditions : null, [
				{ field: "priority", is: "urgent" },
				{ field: "project", is: "p9" },
				{ field: "status", in: ["todo", "in_review"] },
			])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN 2026-12-19 (KIR-1327): a date in a condition was the browser's own date input, not the
	// kit's date field the due date and milestones use
	it("picks a day with the kit's date field", async () => {
		const { board, layer } = asking(asks("issue", [{ field: "title", contains: "bug" }]))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page.click(HtmlLocator.role("button", { name: "Edit" }))
			yield* page.change(HtmlLocator.label("Field for condition 1"), "due")
			const field = HtmlLocator.role("group", { name: "Value for condition 1" })
			yield* page.expect(field).toExist()
			const month = Locator.inside(field, HtmlLocator.role("spinbutton", { name: "Month" }))
			yield* page.focus(month)
			for (const digit of "12312026") {
				yield* page.press(digit)
			}
			yield* page.click(HtmlLocator.role("button", { name: "Save draft" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Save draft" })).toBeAbsent()
			const trigger = board.automations.versions("a1")[0]?.definition.trigger
			assert.deepStrictEqual(trigger?.kind === "event" ? trigger.conditions : null, [
				{ field: "due", is: 20_261_231 },
			])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("picks a message's place", async () => {
		const { board, layer } = asking(asks("message", [{ field: "body", contains: "ship" }]))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page.click(HtmlLocator.role("button", { name: "More" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Edit as a new draft" }))
			yield* page.change(HtmlLocator.label("Field for condition 1"), "home")
			yield* page.change(HtmlLocator.label("Value for condition 1"), "chn_1")
			yield* page.click(HtmlLocator.role("button", { name: "Save draft" }))
			yield* page.expect(Locator.text("When a message is posted, if its place is launch")).toExist()
			const trigger = board.automations.versions("a1")[0]?.definition.trigger
			assert.deepStrictEqual(trigger?.kind === "event" ? trigger.conditions : null, [
				{ field: "home", is: "chn_1" },
			])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN 2026-12-20 (KIR-1472): a message trigger for one issue's thread read "if its channel is a
	// channel", never naming the issue
	it("names an issue's thread it watches by the issue's key and title", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.issues.file({ id: "t1", title: "Crash" }, person(BEA, 2), "t1")
			made.automations.create({ id: "a1", title: "Watch" }, person(BEA, 3), "a1")
			made.automations.saveDraft(
				"a1",
				0,
				asks("message", [{ field: "home", is: "t1" }]),
				person(BEA, 4),
				"d1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page
				.expect(Locator.text("When a message is posted, if its place is KIR-1 Crash"))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("a condition as its field has it", () => {
	it("starts again when its field changes, and keeps each value as the board does", () => {
		const start = newCondition("issue")
		assert.deepStrictEqual(start, { field: "labels", op: "has", value: "" })
		// SEEN: a rule on a title started as "is", so "urgent" missed every title that held more words
		assert.deepStrictEqual(conditionWith("issue", start, "field", "title"), {
			field: "title",
			op: "contains",
			value: "",
		})
		const assignee = conditionWith("issue", start, "field", "assignee")
		assert.deepStrictEqual(assignee, { field: "assignee", op: "is", value: null })
		const due = conditionWith("issue", assignee, "field", "due")
		assert.strictEqual(conditionWith("issue", due, "value", "2026-12-31").value, 20_261_231)
		const archived = conditionWith("issue", due, "field", "archived")
		assert.isTrue(archived.value)
		assert.isFalse(conditionWith("issue", archived, "value", "no").value)
	})

	it("goes from one of some to the first of them, and from empty to no one", () => {
		const some = { field: "status", op: "in", value: "todo, done" } as const
		assert.deepStrictEqual(conditionWith("issue", some, "op", "is"), {
			field: "status",
			op: "is",
			value: "todo",
		})
		const empty = { field: "assignee", op: "isEmpty", value: "" } as const
		assert.isNull(conditionWith("issue", empty, "op", "is").value)
	})
})
