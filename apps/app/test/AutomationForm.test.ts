import type { Definition, EventCondition } from "@kira/board/Automations"
import { assert, describe, it } from "vitest"
import type { Form, FormEdit } from "../src/AutomationForm.ts"
import {
	cronAt,
	cronPicked,
	definitionOf,
	edited,
	formOf,
	nameWords,
	oftenOf,
	savedOf,
	stepFieldsBefore,
	startedFields,
	stepAfter,
	unnamed,
	usersOf,
} from "../src/AutomationForm.ts"

const BOT = "bot_1"

/** Every definition the form holds comes back from it as it was. */
const HELD: ReadonlyArray<readonly [string, Definition]> = [
	[
		"by hand, one agent step",
		{
			trigger: { kind: "manual" },
			start: "work",
			steps: { work: { kind: "agent", prompt: "Tidy the board.", next: null } },
			bot: BOT,
			budget: 100,
		},
	],
	[
		"on a schedule, its error limit, three steps to an end",
		{
			trigger: { kind: "schedule", cron: "0 9 * * 1-5", timezone: "Europe/Paris" },
			start: "read",
			steps: {
				read: { kind: "agent", prompt: "Read what's new.", next: "post" },
				post: {
					kind: "web",
					method: "POST",
					url: "https://hooks.example.com/x",
					body: "{{nodes.read.output.text}}",
					next: "done",
				},
				done: { kind: "end", result: "Posted." },
			},
			bot: BOT,
			budget: 25,
			errorLimit: 5,
		},
	],
	[
		"an issue filed with a label, in a project, waiting, then code",
		{
			trigger: {
				kind: "event",
				on: "issue",
				project: "prj_1",
				when: { kind: "created" },
				conditions: [
					{ field: "labels", has: "lbl_1" },
					{ field: "labels", hasNot: "lbl_2" },
					{ field: "priority", is: "urgent" },
					{ field: "number", is: 7 },
					{ field: "archived", is: false },
					{ field: "assignee", is: null },
				],
			},
			start: "pause",
			steps: {
				pause: { kind: "wait", seconds: 120, next: "count" },
				count: {
					kind: "code",
					script: "return 1",
					tools: [{ connection: "c1", tool: "t1" }],
					next: null,
				},
			},
			bot: BOT,
			budget: 0,
		},
	],
	[
		"a message's one field changing, a tool step filled in at run time",
		{
			trigger: { kind: "event", on: "message", when: { kind: "changed", field: "body" } },
			start: "send",
			steps: {
				send: {
					kind: "tool",
					connection: null,
					tool: "send",
					input: { to: "{{trigger.body.author}}", n: 2 },
					next: null,
				},
			},
			bot: BOT,
			budget: 50,
		},
	],
	[
		"any change, a webhook and an email",
		{
			trigger: { kind: "event", on: "row", when: { kind: "changed" } },
			start: "a",
			steps: { a: { kind: "agent", prompt: "x", next: null } },
			bot: BOT,
			budget: 1,
		},
	],
	[
		"by a day, so long before it, in a zone",
		{
			trigger: {
				kind: "date",
				on: "issue",
				field: "due",
				offset: -3 * 24 * 60 + 9 * 60 + 30,
				timezone: "Europe/Paris",
				conditions: [{ field: "labels", has: "l_bug" }],
			},
			start: "a",
			steps: { a: { kind: "agent", prompt: "x", next: null } },
			bot: BOT,
			budget: 1,
		},
	],
	[
		"so long after it last changed",
		{
			trigger: { kind: "date", on: "doc", field: "updated_at", offset: 36 * 60 },
			start: "a",
			steps: { a: { kind: "agent", prompt: "x", next: null } },
			bot: BOT,
			budget: 1,
		},
	],
	[
		"a webhook",
		{
			trigger: { kind: "webhook" },
			start: "a",
			steps: { a: { kind: "end" } },
			bot: BOT,
			budget: 1999,
		},
	],
	[
		"an email",
		{
			trigger: { kind: "email" },
			start: "a",
			steps: { a: { kind: "agent", prompt: "Answer it.", next: null } },
			bot: BOT,
			budget: 10,
		},
	],
	[
		"a step done by another bot, and requests tried again",
		{
			trigger: { kind: "manual" },
			start: "triage",
			steps: {
				triage: { kind: "agent", prompt: "Triage.", bot: "bot_2", next: "get" },
				get: {
					kind: "web",
					method: "GET",
					url: "https://example.com/x",
					retries: { times: 2, backoffSeconds: 5 },
					next: "file",
				},
				file: {
					kind: "act",
					command: "IssueFile",
					input: { title: "Hi" },
					retries: { times: 1, backoffSeconds: 3 },
					next: null,
				},
			},
			bot: BOT,
			budget: 100,
		},
	],
	[
		"a bot's once, catching up: it chats in its person's conversation and runs as nobody",
		{
			trigger: {
				kind: "schedule",
				cron: "30 15 20 12 *",
				timezone: "America/New_York",
				once: 1_766_255_400_000,
				catchUp: true,
			},
			start: "say",
			steps: {
				say: {
					kind: "chat",
					prompt: "It's 3:30 — head out.",
					bot: BOT,
					runsIn: "chat",
					next: null,
				},
			},
			bot: "",
			budget: 0,
		},
	],
	[
		"a word to a bot on a model of its own",
		{
			trigger: { kind: "manual" },
			start: "say",
			steps: {
				say: {
					kind: "chat",
					prompt: "Is the site up?",
					bot: BOT,
					runsIn: "chat",
					model: "house/fast",
					next: null,
				},
			},
			bot: "",
			budget: 0,
		},
	],
]

/** One of HELD's definitions. */
const held = (at: number): Definition => {
	const definition = HELD[at]?.[1]
	if (definition === undefined) {
		throw new Error(`HELD has no ${at}`)
	}
	return definition
}

const formFrom = (definition: Definition): Form => {
	const read = formOf(definition)
	if (!("form" in read)) {
		throw new Error(read.why)
	}
	return read.form
}

const definitionFrom = (form: Form): Definition => {
	const written = definitionOf(form)
	if (!("definition" in written)) {
		throw new Error(written.why)
	}
	return written.definition
}

const after = (form: Form, ...edits: ReadonlyArray<FormEdit>) => edits.reduce(edited, form)

/** A cron line read back as the builder shows it: its schedule's id and time, or "written". */
const readOften = (cron: string) => {
	const often = oftenOf(cron)
	return often._tag === "Picked" ? [often.choice.id, often.at] : "written"
}

describe("an automation as a form", () => {
	for (const [name, definition] of HELD) {
		it(`holds, and gives back as it was: ${name}`, () => {
			assert.deepStrictEqual(definitionFrom(formFrom(definition)), definition)
		})
	}

	it("writes a trigger's fields, as saved before conditions, as conditions; any change says so", () => {
		const definition: Definition = {
			trigger: { kind: "event", on: "issue", fields: { status: "done" } },
			start: "a",
			steps: { a: { kind: "agent", prompt: "x", next: null } },
			bot: BOT,
			budget: 1,
		}
		assert.deepStrictEqual(definitionFrom(formFrom(definition)).trigger, {
			kind: "event",
			on: "issue",
			when: { kind: "any" },
			conditions: [{ field: "status", is: "done" }],
		})
	})

	it("doesn't hold, and says why, what loops back, isn't reached or starts from a queue it has no field for", () => {
		const one = { kind: "agent", prompt: "x", next: null } as const
		const base = { trigger: { kind: "manual" }, start: "a", bot: BOT, budget: 1 } as const
		const unheld: ReadonlyArray<Definition> = [
			{ ...base, steps: { a: { kind: "agent", prompt: "x", next: "a" } } },
			{ ...base, steps: { a: one, b: one } },
			{
				...base,
				trigger: {
					kind: "queue",
					view: "lake_issues",
					filters: [{ column: "status", op: "lt", value: "todo" }],
					on: ["issue"],
				},
				steps: { a: one },
			},
		]
		for (const definition of unheld) {
			const read = formOf(definition)
			assert.isTrue("why" in read && read.why !== "", JSON.stringify(read))
		}
	})
})

/** A turn to a schedule, by a person whose clock is in this zone. */
const turn = (zone: string): FormEdit => ({
	_tag: "SetTrigger",
	field: "kind",
	value: "schedule",
	zone,
})

const ids = (each: Form) => each.steps.map((step) => step.id)

describe("filling in the form", () => {
	it("puts a schedule first picked on its person's clock, and leaves one they set", () => {
		const byHand = formFrom(held(0))
		const picked = edited(
			{ ...byHand, trigger: { ...byHand.trigger, kind: "manual" } },
			turn("Asia/Tokyo"),
		)
		assert.deepStrictEqual(
			[picked.trigger.kind, picked.trigger.timezone],
			["schedule", "Asia/Tokyo"],
		)
		// already a schedule, or on a zone they wrote: left as it is
		assert.strictEqual(edited(picked, turn("Europe/Paris")).trigger.timezone, "Asia/Tokyo")
		const wrote = edited(
			{ ...byHand, trigger: { ...byHand.trigger, kind: "manual", timezone: "Europe/Oslo" } },
			turn("Asia/Tokyo"),
		)
		assert.strictEqual(wrote.trigger.timezone, "Europe/Oslo")
	})

	// KIR-339: with no bot in a new workspace, Save draft refused. A draft is written without
	// one; what it saves as says "Pick who it runs as", and cannot be turned on
	it("writes a draft that names no bot", () => {
		const form = { ...formFrom(held(0)), bot: "" }
		const written = definitionOf(form)
		assert.isTrue("definition" in written)
		assert.strictEqual("definition" in written ? written.definition.bot : null, "")
	})

	const start = formFrom(held(0))

	it("adds steps one after the other, each going on to the next, under names of their own", () => {
		const definition = definitionFrom(
			after(
				start,
				{ _tag: "AddStep", kind: "web" },
				{ _tag: "SetStep", index: 1, field: "url", value: "https://hooks.example.com/x" },
				{ _tag: "SetStep", index: 1, field: "method", value: "POST" },
				{ _tag: "AppendToStep", index: 1, field: "body", text: "{{nodes.work.output}}" },
				{ _tag: "AddStep", kind: "agent" },
				{ _tag: "SetStep", index: 2, field: "prompt", value: "Say it went." },
			),
		)
		assert.strictEqual(definition.start, "work")
		assert.deepStrictEqual(definition.steps, {
			work: { kind: "agent", prompt: "Tidy the board.", next: "web" },
			web: {
				kind: "web",
				method: "POST",
				url: "https://hooks.example.com/x",
				body: "{{nodes.work.output}}",
				next: "ask_a_bot",
			},
			// a new bot step is named for what it does: Ask a bot
			ask_a_bot: { kind: "agent", prompt: "Say it went.", next: null },
		})
	})

	it("keeps an end last, moves a step, and runs from whichever comes first", () => {
		const form = after(
			start,
			{ _tag: "AddStep", kind: "end" },
			{ _tag: "AddStep", kind: "wait" },
			{ _tag: "MoveStep", index: 1, by: -1 },
		)
		assert.deepStrictEqual(
			form.steps.map((step) => step.id),
			["wait", "work", "end"],
		)
		const definition = definitionFrom(form)
		assert.strictEqual(definition.start, "wait")
		assert.deepStrictEqual(definition.steps["wait"], { kind: "wait", seconds: 60, next: "work" })
		assert.deepStrictEqual(definition.steps["end"], { kind: "end" })
	})

	it("moves a step before another of its list, keeps an end last, and puts it back", () => {
		const form = after(start, { _tag: "AddStep", kind: "wait" }, { _tag: "AddStep", kind: "end" })
		assert.deepStrictEqual(ids(form), ["work", "wait", "end"])
		const first = edited(form, {
			_tag: "MoveStepBefore",
			step: "wait",
			before: "work",
			zone: "path",
		})
		assert.deepStrictEqual(ids(first), ["wait", "work", "end"])
		assert.deepStrictEqual(first.moved, { step: "wait", before: "end" })
		// dropped last, an end still closes the path
		const last = edited(first, { _tag: "MoveStepBefore", step: "wait", before: null, zone: "path" })
		assert.deepStrictEqual(ids(last), ["work", "wait", "end"])
		// an end is not moved, and a step dropped on another list stays where it was
		assert.deepStrictEqual(
			ids(edited(form, { _tag: "MoveStepBefore", step: "end", before: "work", zone: "path" })),
			["work", "wait", "end"],
		)
		assert.deepStrictEqual(
			ids(edited(form, { _tag: "MoveStepBefore", step: "wait", before: "work", zone: "x:0" })),
			["work", "wait", "end"],
		)
		// one Undo puts it back, and any other edit lets the move go
		const undone = edited(first, { _tag: "UndoMove" })
		assert.deepStrictEqual(ids(undone), ["work", "wait", "end"])
		assert.isUndefined(undone.moved)
		assert.isUndefined(edited(first, { _tag: "Set", field: "budget", value: "5" }).moved)
		assert.deepStrictEqual(edited(first, { _tag: "MovedCaret", field: "a:b", at: 1 }).moved, {
			step: "wait",
			before: "end",
		})
	})

	it("says a label condition by id, and a condition's value keeps its type", () => {
		const form = after(
			start,
			{ _tag: "SetTrigger", field: "kind", value: "event" },
			{ _tag: "SetTrigger", field: "event", value: "issue.created" },
			{ _tag: "AddCondition" },
			{ _tag: "SetCondition", index: 0, field: "value", value: "lbl_bug" },
		)
		const numbered = after(
			formFrom(held(2)),
			{ _tag: "SetCondition", index: 3, field: "value", value: "9" },
			{ _tag: "SetCondition", index: 4, field: "value", value: "yes" },
		)
		assert.deepStrictEqual(definitionFrom(form).trigger, {
			kind: "event",
			on: "issue",
			when: { kind: "created" },
			conditions: [{ field: "labels", has: "lbl_bug" }],
		})
		const trigger = definitionFrom(numbered).trigger
		assert.deepStrictEqual(trigger.kind === "event" ? trigger.conditions?.slice(3, 5) : [], [
			{ field: "number", is: 9 },
			{ field: "archived", is: true },
		])
	})

	it("says what it can't write, and where", () => {
		const cases: ReadonlyArray<readonly [ReadonlyArray<FormEdit>, string | null, string]> = [
			[[{ _tag: "RemoveStep", index: 0 }], null, "Add a step"],
			[[{ _tag: "Set", field: "budget", value: "a lot" }], null, "most a run may spend"],
			[[{ _tag: "Set", field: "errorLimit", value: "0" }], null, "1 to 20"],
			[
				[
					{ _tag: "AddStep", kind: "wait" },
					{ _tag: "SetStep", index: 1, field: "seconds", value: "1.5" },
				],
				"wait",
				"seconds",
			],
			[
				[
					{ _tag: "SetStep", index: 0, field: "kind", value: "tool" },
					{ _tag: "SetStep", index: 0, field: "input", value: "{nope" },
				],
				"work",
				"JSON",
			],
		]
		for (const [edits, step, why] of cases) {
			const written = definitionOf(after(start, ...edits))
			assert.isTrue("why" in written, why)
			if ("why" in written) {
				assert.strictEqual(written.step, step)
				assert.include(written.why, why)
			}
		}
	})

	it("adds a step at a place on the path, before the step there", () => {
		const form = after(
			start,
			{ _tag: "AddStep", kind: "wait", at: 0 },
			{ _tag: "AddStep", kind: "web", at: 1 },
		)
		assert.deepStrictEqual(
			form.steps.map((step) => step.id),
			["wait", "web", "work"],
		)
		assert.strictEqual(definitionFrom(form).start, "wait")
	})

	it("renames a step by its name, and what later steps take from it follows", () => {
		const form = after(
			start,
			{ _tag: "AddStep", kind: "agent" },
			{ _tag: "AppendToStep", index: 1, field: "prompt", text: "{{nodes.work.output}}" },
			{ _tag: "AddStep", kind: "web" },
			{
				_tag: "SetStep",
				index: 2,
				field: "url",
				value: "https://x.test/{{ nodes.work.output.text }}",
			},
		)
		assert.deepStrictEqual(
			usersOf(form, "work").map((step) => step.id),
			["ask_a_bot", "web"],
		)
		// made another kind, a step never named takes that kind's name, and its settings stay open
		const kind: FormEdit = { _tag: "SetStep", index: 1, field: "kind", value: "wait" }
		const waits = after(form, kind)
		assert.strictEqual(waits.steps[1]?.id, "wait")
		assert.strictEqual(stepAfter(kind, form, waits, "ask_a_bot"), "wait")
		assert.strictEqual(stepAfter(kind, form, waits, "web"), "web")
		const renamed = after(form, { _tag: "RenameStep", index: 0, name: "Draft reply" })
		assert.strictEqual(renamed.steps[0]?.id, "draft_reply")
		assert.strictEqual(nameWords("draft_reply"), "Draft reply")
		assert.strictEqual(renamed.steps[1]?.prompt, "{{nodes.draft_reply.output}}")
		assert.strictEqual(renamed.steps[2]?.url, "https://x.test/{{ nodes.draft_reply.output.text }}")
		// not another step's name, and never one a definition can't take: an empty name is its kind's
		assert.strictEqual(
			after(renamed, { _tag: "RenameStep", index: 1, name: "Draft reply" }).steps[1]?.id,
			"draft_reply_2",
		)
		assert.strictEqual(
			after(renamed, { _tag: "RenameStep", index: 0, name: "  9!" }).steps[0]?.id,
			"ask_a_bot_2",
		)
		assert.deepStrictEqual(Object.keys(definitionFrom(renamed).steps), [
			"draft_reply",
			"ask_a_bot",
			"web",
		])
	})

	// SEEN: a bot step never named ("Ask a bot") turned into a web request kept the bot's name:
	// "Step 1 · Web request · Ask a bot", and a failed run said "Failed at Ask a bot."
	it("names a step by its new kind when its kind changes, unless it was named; what took from it follows", () => {
		const form = after(
			start,
			{ _tag: "AddStep", kind: "agent" },
			{ _tag: "AddStep", kind: "code" },
			{ _tag: "SetStep", index: 2, field: "script", value: "return {{nodes.ask_a_bot.output}}" },
		)
		const web = after(form, { _tag: "SetStep", index: 1, field: "kind", value: "web" })
		assert.deepStrictEqual(
			web.steps.map((step) => [step.id, step.kind]),
			[
				["work", "agent"],
				["web", "web"],
				["code", "code"],
			],
		)
		// the step after it still takes from it, under its new name
		assert.strictEqual(web.steps[2]?.script, "return {{nodes.web.output}}")
		assert.deepStrictEqual(
			usersOf(web, "web").map((step) => step.id),
			["code"],
		)
		// another of that kind already has its name: the next one, as a new step would have it
		assert.strictEqual(
			after(web, { _tag: "SetStep", index: 2, field: "kind", value: "web" }).steps[2]?.id,
			"web_2",
		)
		// a step its person named keeps its name
		const named = after(form, { _tag: "SetStep", index: 0, field: "kind", value: "web" })
		assert.deepStrictEqual(
			named.steps.map((step) => [step.id, step.kind]),
			[
				["work", "web"],
				["ask_a_bot", "agent"],
				["code", "code"],
			],
		)
		// the same kind again changes nothing
		assert.deepStrictEqual(
			after(form, { _tag: "SetStep", index: 1, field: "kind", value: "agent" }),
			form,
		)
	})

	it("offers what started it field by field: an issue's key and labels, a webhook's delivery whole", () => {
		const event = formFrom(held(2)).trigger
		const words = startedFields(event).map((each) => each.words)
		assert.includeMembers(words, ["Its key", "Its labels", "Its title", "Its description"])
		assert.notInclude(words, "Its id")
		assert.strictEqual(startedFields(event)[0]?.text, "{{trigger.body.key}}")
		// one that is late says which SLA it is held to
		assert.deepStrictEqual(
			startedFields({ ...event, when: "happens", whenField: "sla_breached" })[0],
			{ text: "{{trigger.body.sla}}", words: "Its SLA" },
		)
		assert.deepStrictEqual(startedFields({ ...event, kind: "webhook" }), [
			{ text: "{{trigger.body}}", words: "What the webhook was sent" },
		])
		assert.deepStrictEqual(startedFields({ ...event, kind: "manual" }), [])
		// SEEN: a row's "Its table" twice, its name and its id
		const ofRow = startedFields({ ...event, on: "row" }).map((each) => each.words)
		assert.deepStrictEqual(ofRow, [...new Set(ofRow)])
	})

	it("saves a draft, and refuses one that can't be a definition yet", () => {
		assert.deepStrictEqual(savedOf(start), { definition: definitionFrom(start) })
		const empty = { ...start, steps: [] }
		assert.deepStrictEqual(savedOf(empty), {
			refused: "Add a step: an automation does at least one thing.",
		})
	})

	it("takes a budget in dollars, with or without its sign, as cents", () => {
		assert.strictEqual(
			definitionFrom(after(start, { _tag: "Set", field: "budget", value: "$0.35" })).budget,
			35,
		)
	})

	it("drops a trigger's conditions when it is put on another type of record", () => {
		const form = after(formFrom(held(2)), {
			_tag: "SetTrigger",
			field: "app",
			value: "projects",
		})
		assert.deepStrictEqual(form.trigger.conditions, [])
	})
})

describe("a step with no name of its own", () => {
	it("is one whose id is only what its kind names a new step", () => {
		assert.isTrue(unnamed("ask_a_bot", "agent"))
		assert.isTrue(unnamed("ask_a_bot_2", "agent"))
		// what a new bot step was named before, in drafts saved then
		assert.isTrue(unnamed("bot", "agent"))
		assert.isTrue(unnamed("bot_2", "agent"))
		assert.isTrue(unnamed("web_12", "web"))
		assert.isFalse(unnamed("summarize", "agent"))
		assert.isFalse(unnamed("bot", "web"))
		assert.isFalse(unnamed("bot_two", "agent"))
		assert.isFalse(unnamed("branch", "branch"))
	})
})

describe("a schedule picked by name", () => {
	it("writes the cron line for its days at the time picked", () => {
		assert.strictEqual(cronAt("*", "16:52"), "52 16 * * *")
		assert.strictEqual(cronAt("1-5", "07:05"), "5 7 * * 1-5")
		assert.strictEqual(cronAt("1", "00:00"), "0 0 * * 1")
		assert.isUndefined(cronAt("*", ""))
		assert.isUndefined(cronAt("*", "24:00"))
	})

	it("reads a cron line that matches back as its schedule and time", () => {
		assert.deepStrictEqual(readOften("52 16 * * *"), ["day", "16:52"])
		assert.deepStrictEqual(readOften(" 0 9 * * 1-5 "), ["weekday", "09:00"])
		assert.deepStrictEqual(readOften("30 7 * * 1"), ["monday", "07:30"])
		assert.deepStrictEqual(readOften("0 * * * *"), ["hour", null])
		assert.deepStrictEqual(readOften("*/15 * * * *"), ["quarter", null])
		assert.strictEqual(readOften("30 7 * * 2"), "written")
		// the first of the month is named now; another day of the month is still written
		assert.strictEqual(readOften("0 9 15 * *"), "written")
		assert.strictEqual(readOften("0 25 * * *"), "written")
	})

	it("keeps its time when its days change, and starts at 9:00 from one without a time", () => {
		assert.strictEqual(cronPicked("weekday", "52 16 * * *"), "52 16 * * 1-5")
		assert.strictEqual(cronPicked("monday", "0 * * * *"), "0 9 * * 1")
		assert.strictEqual(cronPicked("quarter", "52 16 * * *"), "*/15 * * * *")
		assert.strictEqual(cronPicked("", "30 7 * * 2"), "30 7 * * 2")
	})

	it("reads the first of the month and every few hours by name, and writes them back", () => {
		const month = oftenOf("30 8 1 * *")
		assert.strictEqual(month._tag === "Picked" ? month.choice.id : "", "month")
		assert.strictEqual(month._tag === "Picked" ? month.at : "", "08:30")
		assert.strictEqual(cronAt("*", "08:30", "1"), "30 8 1 * *")
		assert.strictEqual(cronPicked("month", "0 9 * * 1-5"), "0 9 1 * *")
		assert.strictEqual(cronPicked("two-hours", "0 9 * * 1-5"), "0 */2 * * *")
		const hours = oftenOf("0 */6 * * *")
		assert.strictEqual(hours._tag === "Picked" ? hours.choice.id : "", "six-hours")
		// every day still reads as every day, not as the first of a month
		const day = oftenOf("0 9 * * *")
		assert.strictEqual(day._tag === "Picked" ? day.choice.id : "", "day")
	})
})

const eventOn = (conditions: ReadonlyArray<EventCondition>): Definition => ({
	...held(0),
	trigger: { kind: "event", on: "issue", conditions },
})

// KIR-325: the builder holds every operator of a condition, as the engine does: what is read from a
// saved trigger is written back as it was, and one the builder did not offer before is not turned to text.
describe("the builder's conditions, every operator", () => {
	const every: ReadonlyArray<EventCondition> = [
		{ field: "status", is: "done" },
		{ field: "status", isNot: "done" },
		{ field: "labels", has: "l_bug" },
		{ field: "labels", hasNot: "l_bug" },
		{ field: "title", contains: "login" },
		{ field: "title", notContains: "login" },
		{ field: "title", startsWith: "Fix" },
		{ field: "priority", gt: 2 },
		{ field: "priority", gte: 2 },
		{ field: "priority", lt: 2 },
		{ field: "priority", lte: 2 },
		{ field: "assignee", isEmpty: true },
		{ field: "assignee", isNotEmpty: true },
		{ field: "status", in: ["todo", "done"] },
		{ field: "was.status", is: "todo" },
		{ field: "by_kind", is: "person" },
	]

	it("shows each in the builder and writes it back as it was", () => {
		const shown = formOf(eventOn(every))
		assert.isTrue("form" in shown)
		if ("form" in shown) {
			const written = definitionOf(shown.form)
			assert.isTrue("definition" in written)
			if ("definition" in written && written.definition.trigger.kind === "event") {
				assert.deepStrictEqual(written.definition.trigger.conditions, every)
			}
		}
	})
})

// KIR-325: the issue's own example, "status changed from In progress to Done, by a person, and
// priority at least High", is held by the builder and written back unchanged. Priority is words, so
// "at least High" is "one of urgent, high": the operator list for words offers it, not "at least".
describe("the issue's example condition", () => {
	const example: Definition = {
		trigger: {
			kind: "event",
			on: "issue",
			when: { kind: "changed", field: "status" },
			conditions: [
				{ field: "was.status", is: "in_progress" },
				{ field: "status", is: "done" },
				{ field: "by_kind", is: "person" },
				{ field: "priority", in: ["urgent", "high"] },
			],
		},
		start: "say",
		steps: { say: { kind: "agent", prompt: "Say it shipped.", next: null } },
		bot: "bot_1",
		budget: 100,
	}

	it("is held by the builder and written back as it was", () => {
		const form = formFrom(example)
		assert.deepStrictEqual(
			form.trigger.conditions.map((condition) => [condition.field, condition.op, condition.value]),
			[
				["was.status", "is", "in_progress"],
				["status", "is", "done"],
				["by_kind", "is", "person"],
				["priority", "in", "urgent, high"],
			],
		)
		assert.deepStrictEqual(definitionFrom(form), example)
	})
})

/** The snapshot of one operation, as the target's takes it: what an API action keeps. */
const OPERATION = {
	name: "search_messages",
	description: "Search messages.",
	method: "get",
	path: "/messages",
	parameters: [{ name: "query", in: "query", required: true, style: "form", explode: true }],
	input_schema: {
		type: "object",
		properties: { query: { type: "string" }, limit: { type: "integer" } },
		required: ["query"],
	},
	effect: "read",
} as const

describe("an app action step, from the picker to a saved draft and back", () => {
	it("adds the step, picks the action, types a field, saves, and reads the saved draft back", () => {
		// from the "+" picker, an app action joins as a step of its own
		const picked = edited(formFrom(held(0)), { _tag: "AddStep", kind: "tool" })
		const step = picked.steps.at(-1)
		assert.isDefined(step)
		// its action is picked from its app's list, and its fields are drawn from the snapshot
		const withAction = edited(picked, {
			_tag: "PickToolAction",
			index: (picked.steps.length ?? 1) - 1,
			connection: "c1",
			action: { _tag: "Api", operation: OPERATION },
		})
		const at = withAction.steps.length - 1
		const typed = edited(withAction, {
			_tag: "SetToolField",
			index: at,
			path: "query",
			value: "invoice",
		})
		assert.deepStrictEqual(JSON.parse(typed.steps[at]?.input ?? "{}"), { query: "invoice" })
		// a second field of the same action, typed after the first, stays beside it
		const both = edited(typed, {
			_tag: "SetToolField",
			index: at,
			path: "limit",
			value: "25",
		})
		assert.deepStrictEqual(JSON.parse(both.steps[at]?.input ?? "{}"), {
			query: "invoice",
			limit: 25,
		})
		// what is saved keeps the action and the input, and reads back as it was
		const saved = savedOf(both)
		assert.isTrue("definition" in saved, JSON.stringify(saved))
		if (!("definition" in saved)) {
			return
		}
		const stepSaved = Object.values(saved.definition.steps).find((each) => each.kind === "tool")
		assert.deepStrictEqual(stepSaved?.kind === "tool" ? stepSaved.action : undefined, {
			_tag: "Api",
			operation: OPERATION,
		})
		const reopened = formOf(saved.definition)
		assert.isTrue("form" in reopened, JSON.stringify(reopened))
		if (!("form" in reopened)) {
			return
		}
		const again = reopened.form.steps.find((each) => each.kind === "tool")
		assert.strictEqual(again?.kind === "tool" ? again.tool : undefined, "search_messages")
		assert.deepStrictEqual(JSON.parse(again?.kind === "tool" ? (again.input ?? "{}") : "{}"), {
			query: "invoice",
			limit: 25,
		})
	})
})

it("offers the child End result before testing and keeps legacy calls unchanged", () => {
	for (const required of [true, false]) {
		const definition: Definition = {
			trigger: { kind: "manual" },
			start: "classify",
			steps: {
				classify: {
					kind: "sub",
					automation: "child",
					...(required ? { requireResult: true as const } : {}),
					next: "end",
				},
				end: { kind: "end", result: "done" },
			},
			bot: BOT,
			budget: 100,
		}
		const form = formFrom(definition)
		assert.deepStrictEqual(definitionFrom(form), definition)
		assert.equal(
			stepFieldsBefore(form, 1).some((field) => field.text === "{{nodes.classify.output.result}}"),
			required,
		)
	}
})

it("round trips required inputs, mapped paths, and literal text", () => {
	const definition: Definition = {
		trigger: { kind: "manual", inputs: ["subject"] },
		start: "call",
		steps: {
			call: {
				kind: "sub",
				automation: "classifier",
				mapping: [
					{ name: "text", kind: "path", value: "trigger.body.subject" },
					{ name: "label", kind: "literal", value: '{{verbatim}}\n"queue"' },
				],
				next: null,
			},
		},
		bot: BOT,
		budget: 0,
	}
	const form = formFrom(definition)
	assert.deepStrictEqual(definitionFrom(form), definition)
	assert.deepStrictEqual(
		startedFields(form.trigger).map((field) => field.text),
		["{{trigger.body.subject}}"],
	)
	for (const inputs of ["run", "subject,subject", "constructor", "bad name"]) {
		assert.isTrue("why" in definitionOf({ ...form, trigger: { ...form.trigger, inputs } }))
	}
})
