import { EVENT_CATALOG, EVENT_RECORDS } from "@kira/board/AutomationEvents"
import type { Definition, Trigger } from "@kira/board/Automations"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import {
	eventPicked,
	fieldChoices,
	startsEntries,
	startsPicked,
} from "../src/AutomationEventPick.ts"
import type { Form, FormEdit } from "../src/AutomationForm.ts"
import { definitionOf, edited, formOf } from "../src/AutomationForm.ts"
import { AutomationPage } from "../src/AutomationPage.ts"
import { triggerWords } from "../src/AutomationPageWords.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { inStep } from "./stepPanel.ts"
import { BEA, StageMessage, world } from "./world.ts"

// What starts an automation, picked by name: an app, then one of its events, then a project.

const BOT = `agent_${"c".repeat(32)}`

const definition = (trigger: Trigger): Definition => ({
	trigger,
	start: "look",
	steps: { look: { kind: "agent", prompt: "Look at it.", next: null } },
	bot: BOT,
	budget: 25,
})

const formFrom = (trigger: Trigger): Form => {
	const read = formOf(definition(trigger))
	return "form" in read ? read.form : assert.fail(read.why)
}

const picked = (form: Form, ...edits: ReadonlyArray<readonly [string, string]>): Form =>
	edits.reduce((now, [field, value]) => {
		const edit: FormEdit = {
			_tag: "SetTrigger",
			field: field === "app" ? "app" : field === "event" ? "event" : "whenField",
			value,
		}
		return edited(now, edit)
	}, form)

const triggerOf = (form: Form) => {
	const written = definitionOf(form)
	return "definition" in written ? written.definition.trigger : assert.fail("not written")
}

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

const waiting = (after: number): Trigger => ({
	kind: "event",
	on: "bot",
	when: { kind: "happens", event: "approval_waiting", after },
})

describe("what starts an automation, picked by name", () => {
	it("keeps the trigger each event stands for, and reads it back as that event", () => {
		const start = formFrom({ kind: "event", on: "issue" })
		for (const event of EVENT_CATALOG.filter(({ on }) => EVENT_RECORDS[on].retired !== true)) {
			const form = picked(start, ["app", EVENT_RECORDS[event.on].app], ["event", event.id])
			assert.strictEqual(eventPicked(form.trigger)?.id, event.id)
			const again = formFrom(triggerOf(form))
			assert.deepStrictEqual(again.trigger, form.trigger, event.id)
			assert.strictEqual(eventPicked(again.trigger)?.id, event.id)
		}
	})

	it("keeps what else was asked when the event changes, and drops it with the thing", () => {
		const form = formFrom({
			kind: "event",
			on: "issue",
			when: { kind: "changed", field: "status" },
			conditions: [
				{ field: "status", is: "done" },
				{ field: "labels", has: "l_bug" },
			],
		})
		assert.strictEqual(eventPicked(form.trigger)?.id, "issue.done")
		assert.deepStrictEqual(triggerOf(picked(form, ["event", "issue.created"])), {
			kind: "event",
			on: "issue",
			when: { kind: "created" },
			conditions: [{ field: "labels", has: "l_bug" }],
		})
		assert.deepStrictEqual(triggerOf(picked(form, ["app", "designs"])), {
			kind: "event",
			on: "design",
			when: { kind: "created" },
		})
	})

	it("leaves an older trigger on docs of every kind as it was saved until another is picked", () => {
		const saved: Trigger = { kind: "event", on: "doc", when: { kind: "created" } }
		const form = formFrom(saved)
		assert.isUndefined(eventPicked(form.trigger))
		assert.deepStrictEqual(triggerOf(form), saved)
		assert.deepStrictEqual(triggerOf(picked(form, ["event", "doc.created"])), {
			...saved,
			conditions: [{ field: "kind", is: "doc" }],
		})
	})

	it("offers a field only for a change no event is named for", () => {
		const form = picked(formFrom({ kind: "event", on: "issue" }), ["event", "issue.field"])
		const fields = fieldChoices(form.trigger)?.map(([field]) => field) ?? []
		assert.include(fields, "description")
		assert.notInclude(fields, "status")
		assert.isNull(fieldChoices(picked(form, ["event", "issue.status"]).trigger))
	})

	it("is said by its name, with the project's", () => {
		assert.strictEqual(
			triggerWords(
				{ kind: "event", on: "whiteboard", when: { kind: "changed", field: "canvas" } },
				undefined,
			),
			"When a whiteboard is drawn on",
		)
		assert.strictEqual(
			triggerWords(
				{
					kind: "event",
					on: "doc",
					project: "p1",
					when: { kind: "changed", field: "archived" },
					conditions: [
						{ field: "archived", is: true },
						{ field: "kind", is: "doc" },
					],
				},
				() => "Billing",
			),
			"When a doc is archived in Billing",
		)
		assert.strictEqual(
			triggerWords({
				kind: "event",
				on: "issue",
				when: { kind: "changed", field: "description" },
			}),
			"When an issue's description changes",
		)
	})

	it("forgets the channel picked when the event is no longer in one", () => {
		const form = formFrom({
			kind: "event",
			on: "message",
			when: { kind: "created" },
			conditions: [
				{ field: "home_type", is: "channel" },
				{ field: "home", is: "c1" },
				{ field: "body", contains: "refund" },
			],
		})
		assert.strictEqual(eventPicked(form.trigger)?.id, "message.in_channel")
		assert.deepStrictEqual(triggerOf(picked(form, ["event", "message.on_issue"])), {
			kind: "event",
			on: "message",
			when: { kind: "created" },
			conditions: [
				{ field: "home_type", is: "issue" },
				{ field: "body", contains: "refund" },
			],
		})
	})

	it("says a message's channel and whom it mentions by name", () => {
		const names = new Map([
			["channel:c1", "support"],
			["actor:ada@example.com", "Ada"],
		])
		assert.strictEqual(
			triggerWords(
				{
					kind: "event",
					on: "message",
					when: { kind: "created" },
					conditions: [
						{ field: "home_type", is: "channel" },
						{ field: "home", is: "c1" },
						{ field: "mentions", has: "ada@example.com" },
					],
				},
				(of, id) => names.get(`${of}:${id}`),
			),
			"When a message is posted in a channel, if its channel is support and it mentions Ada",
		)
	})

	it("picks a message in a channel that says a word in the builder, saved as its trigger", async () => {
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.channels.create({ id: "c9", title: "support" }, person(BEA, 2), "c9")
			made.automations.create({ id: "a1", title: "Refunds" }, person(BEA, 3), "a1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page.click(HtmlLocator.role("button", { name: "Write a draft" }))
			yield* page.change(HtmlLocator.label("What starts it"), "event")
			yield* page.change(HtmlLocator.label("Which app"), "chat")
			yield* page.change(HtmlLocator.label("Which event"), "message.mentions")
			yield* page.change(HtmlLocator.label("Who is mentioned"), BEA)
			yield* page.change(HtmlLocator.label("Who is mentioned"), "")
			yield* page.change(HtmlLocator.label("Which event"), "message.in_channel")
			yield* page.change(HtmlLocator.label("Which channel"), "c9")
			yield* page.click(HtmlLocator.role("button", { name: "And only if…" }))
			yield* page.change(HtmlLocator.label("Field for condition 2"), "body")
			yield* page.change(HtmlLocator.label("How condition 2 compares"), "contains")
			yield* page.type(HtmlLocator.label("Value for condition 2"), "refund")
			yield* inStep(
				page,
				"Ask a bot",
				page.type(HtmlLocator.label("What its bot is asked"), "File an issue."),
			)
			yield* page.click(HtmlLocator.role("button", { name: "Save draft" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Save draft" })).toBeAbsent()
			const saved = board.automations.versions("a1")[0]
			assert.deepStrictEqual(saved?.problems, [])
			assert.deepStrictEqual(saved?.definition.trigger, {
				kind: "event",
				on: "message",
				when: { kind: "created" },
				conditions: [
					{ field: "home_type", is: "channel" },
					{ field: "home", is: "c9" },
					{ field: "body", contains: "refund" },
				],
			})
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("picks a design made in a project in the builder, saved as its trigger", async () => {
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.projects.create({ id: "p9", title: "Billing" }, person(BEA, 2), "p9")
			made.automations.create({ id: "a1", title: "Design check" }, person(BEA, 3), "a1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page.click(HtmlLocator.role("button", { name: "Write a draft" }))
			yield* page.change(HtmlLocator.label("What starts it"), "event")
			yield* page.change(HtmlLocator.label("Which app"), "designs")
			yield* page.change(HtmlLocator.label("Which event"), "design.created")
			yield* page.change(HtmlLocator.label("In which project"), "p9")
			yield* inStep(
				page,
				"Ask a bot",
				page.type(HtmlLocator.label("What its bot is asked"), "Look at it."),
			)
			yield* page.click(HtmlLocator.role("button", { name: "Save draft" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Save draft" })).toBeAbsent()
			assert.deepStrictEqual(board.automations.versions("a1")[0]?.definition.trigger, {
				kind: "event",
				on: "design",
				project: "p9",
				when: { kind: "created" },
			})
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says on its line that nobody is picked, and saves only once somebody is", async () => {
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Named" }, person(BEA, 3), "a1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			const save = HtmlLocator.role("button", { name: "Save draft" })
			const waits = Locator.text("Pick somebody, or it can't be turned on.")
			yield* page.click(HtmlLocator.role("button", { name: "Write a draft" }))
			yield* page.change(HtmlLocator.label("What starts it"), "event")
			yield* page.change(HtmlLocator.label("Which app"), "chat")
			yield* page.change(HtmlLocator.label("Which event"), "message.created")
			yield* page.click(HtmlLocator.role("button", { name: "Only if…" }))
			yield* page.change(HtmlLocator.label("Field for condition 1"), "mentions")
			yield* page.expect(waits).toExist()
			yield* inStep(
				page,
				"Ask a bot",
				page.type(HtmlLocator.label("What its bot is asked"), "Answer."),
			)
			yield* page.click(save)
			yield* page
				.expect(Locator.text("compares it with nothing: pick somebody", { exact: false }))
				.toExist()
			assert.lengthOf(board.automations.versions("a1"), 0)
			yield* page.change(HtmlLocator.label("Value for condition 1"), BEA)
			yield* page.expect(waits).toBeAbsent()
			yield* page.click(save)
			yield* page.expect(save).toBeAbsent()
			assert.deepStrictEqual(board.automations.versions("a1")[0]?.problems, [])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("picks how long a bot's ask goes unanswered, an hour until another is, and reads it back", async () => {
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Remind" }, person(BEA, 3), "a1")
		})
		assert.deepStrictEqual(
			triggerOf(
				picked(
					formFrom({ kind: "event", on: "issue" }),
					["app", "bots"],
					["event", "bot.approval_waiting"],
				),
			),
			waiting(60),
		)
		assert.deepStrictEqual(triggerOf(formFrom(waiting(150))), waiting(150))
		assert.strictEqual(
			triggerWords(waiting(60)),
			"When a bot's ask for approval goes unanswered for an hour",
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			const save = HtmlLocator.role("button", { name: "Save draft" })
			const long = HtmlLocator.label("Unanswered for how long")
			yield* page.click(HtmlLocator.role("button", { name: "Write a draft" }))
			yield* page.change(HtmlLocator.label("What starts it"), "event")
			yield* page.change(HtmlLocator.label("Which app"), "bots")
			yield* page.expect(long).toBeAbsent()
			yield* page.change(HtmlLocator.label("Which event"), "bot.approval_waiting")
			yield* page.type(long, "30")
			yield* inStep(
				page,
				"Ask a bot",
				page.type(HtmlLocator.label("What its bot is asked"), "Remind them."),
			)
			yield* page.click(save)
			yield* page.expect(Locator.text("An ask expires after a day.", { exact: false })).toExist()
			assert.lengthOf(board.automations.versions("a1"), 0)
			yield* page.change(HtmlLocator.label("Unanswered for, counted in"), "minutes")
			yield* page.click(save)
			yield* page.expect(save).toBeAbsent()
			const saved = board.automations.versions("a1")[0]
			assert.deepStrictEqual(saved?.problems, [])
			assert.deepStrictEqual(saved?.definition.trigger, waiting(30))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

// KIR-671: everything that can start an automation in one list to search, picked in one step.
describe("picking what starts an automation from one list", () => {
	const kinds = [
		["manual", "By hand"],
		["schedule", "On a schedule"],
		["webhook", "When its webhook is called"],
	] as const
	const valueOf = (label: string) => {
		const all = startsEntries(kinds).flatMap((entry) =>
			entry._tag === "Submenu" ? entry.entries : [entry],
		)
		const found = all.find((entry) => "label" in entry && entry.label === label)
		const value = found !== undefined && "value" in found ? found.value : null
		return value ?? assert.fail(`no ${label}`)
	}

	it("lists the kinds, then each app with its events", () => {
		const entries = startsEntries(kinds)
		assert.deepStrictEqual(
			entries.flatMap((entry) => (entry._tag === "Item" ? [entry.label] : [])),
			["By hand", "On a schedule", "When its webhook is called"],
		)
		const issues = entries.find((entry) => entry._tag === "Submenu" && entry.label === "Issues")
		assert.isTrue(
			issues?._tag === "Submenu" &&
				issues.entries.some((each) => "label" in each && each.label === "An issue is past its SLA"),
		)
	})

	it("an event is the kind, the app and the event set at once", () => {
		const form = formFrom({ kind: "manual" })
		const next = edited(form, { _tag: "PickStarts", value: valueOf("An issue is past its SLA") })
		assert.strictEqual(next.trigger.kind, "event")
		assert.strictEqual(eventPicked(next.trigger)?.words, "An issue is past its SLA")
	})

	it("a kind is that kind, and what no list names is nothing", () => {
		const form = formFrom({ kind: "manual" })
		assert.strictEqual(
			edited(form, { _tag: "PickStarts", value: valueOf("On a schedule") }).trigger.kind,
			"schedule",
		)
		assert.deepStrictEqual(edited(form, { _tag: "PickStarts", value: "event:issues:nope" }), form)
		assert.isUndefined(startsPicked("event:nope:nope"))
		assert.isUndefined(startsPicked(""))
	})
})
