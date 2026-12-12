import { Schema } from "effect"
import { digestOf } from "./Docs.ts"
import { personOnly } from "./People.ts"
import type { Records, RecordType } from "./Records.ts"
import { refusal } from "./Refused.ts"
import { any, Flag, rows } from "./Sql.ts"
import type { Sql, Value } from "./Sql.ts"
import { Description, Id, Title } from "./Values.ts"
import type { Actor } from "./Values.ts"

// Automations: a trigger and steps that Checkfu runs, while Kira keeps the record and decides.
// An automation is a record at the top of the workspace (it may name a project). What it does
// is a version: one value kept by its digest. Every save makes a new draft, and nothing live
// changes until a person turns the version they were shown on. Runs, triggers and Checkfu's copy
// come in their own parts; here are the record, its versions, and on and off.

/** The most steps one automation holds. */
export const STEPS_MOST = 100
/** The most items a loop goes through. */
export const LOOP_MOST = 50
/** The longest a wait step waits, in seconds: a week. */
export const WAIT_MOST = 7 * 24 * 60 * 60
/** How many failed runs in a row turn an automation off, unless its version says. */
export const ERROR_LIMIT = 3
/** The longest text a step holds: a prompt, a script, a template. */
const STEP_TEXT = 20_000

const Text = Schema.String.check(Schema.isMaxLength(STEP_TEXT))

/** A step's name in its automation: what other steps go to. */
export const StepId = Schema.String.check(Schema.isPattern(/^[a-z][a-z0-9_]{0,39}$/u))
/** Where a step goes next; null ends that branch. */
const Next = Schema.NullOr(StepId)

/** A tool in a connected app: both named outright, so the yes is for something known. */
const ToolRef = Schema.Struct({ connection: Schema.String, tool: Schema.String })

export const Step = Schema.Union([
	/** A session of the automation's bot: it works, then the run goes on with its summary. */
	Schema.Struct({ kind: Schema.Literal("agent"), prompt: Text, next: Next }),
	/**
	 * An action in a connected app. Its connection and tool are named outright; null is one left
	 * to be filled in at run time, which is a problem. Only its input may be filled in then.
	 */
	Schema.Struct({
		kind: Schema.Literal("tool"),
		connection: Schema.NullOr(Schema.String),
		tool: Schema.NullOr(Schema.String),
		input: Schema.Json,
		next: Next,
		failed: Schema.optional(Next),
	}),
	/** A web request. Its host is named outright; only the path and body may be filled in. */
	Schema.Struct({
		kind: Schema.Literal("web"),
		method: Schema.Literals(["GET", "POST", "PUT", "PATCH", "DELETE"]),
		url: Text,
		body: Schema.optional(Text),
		next: Next,
		failed: Schema.optional(Next),
	}),
	/** Code with no network: it reaches out only through the tools it names. */
	Schema.Struct({
		kind: Schema.Literal("code"),
		script: Text,
		tools: Schema.Array(ToolRef),
		next: Next,
		failed: Schema.optional(Next),
	}),
	/** Paths by rule: the first whose rule holds, else `otherwise`. */
	Schema.Struct({
		kind: Schema.Literal("if"),
		rules: Schema.Array(Schema.Struct({ when: Text, next: Next })),
		otherwise: Next,
	}),
	/** Paths by a model's judgment: a question and a step for each answer. */
	Schema.Struct({
		kind: Schema.Literal("decide"),
		question: Text,
		paths: Schema.Record(Schema.String, Next),
	}),
	/** Reshapes what came before. */
	Schema.Struct({ kind: Schema.Literal("transform"), template: Text, next: Next }),
	/** One step for each item of a list, at most fifty. */
	Schema.Struct({
		kind: Schema.Literal("loop"),
		items: Text,
		max: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: LOOP_MOST })),
		each: StepId,
		next: Next,
	}),
	/** A delay. */
	Schema.Struct({
		kind: Schema.Literal("wait"),
		seconds: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: WAIT_MOST })),
		next: Next,
	}),
	/** A person's yes or no, asked of every member. */
	Schema.Struct({ kind: Schema.Literal("approve"), message: Text, yes: Next, no: Next }),
	/** Another automation, run as a step. */
	Schema.Struct({ kind: Schema.Literal("sub"), automation: Id, next: Next }),
	/** Branches at once, then on together. */
	Schema.Struct({ kind: Schema.Literal("parallel"), branches: Schema.Array(StepId), next: Next }),
	/** The end, with what the run answers. */
	Schema.Struct({ kind: Schema.Literal("end"), result: Schema.optional(Text) }),
])
export type Step = typeof Step.Type
export type StepKind = Step["kind"]

/** The steps Checkfu runs today: a draft with any other cannot be turned on. */
export const STEPS_RUN: ReadonlySet<StepKind> = new Set<StepKind>([
	"agent",
	"tool",
	"web",
	"code",
	"if",
	"decide",
	"loop",
	"wait",
	"approve",
	"sub",
	"end",
])

/** What starts a run. */
export const Trigger = Schema.Union([
	/** By hand: the caller picks the key. */
	Schema.Struct({ kind: Schema.Literal("manual") }),
	/** On a schedule: a cron line in a time zone. Missed slots are never caught up. */
	Schema.Struct({
		kind: Schema.Literal("schedule"),
		cron: Schema.String.check(Schema.isMaxLength(100)),
		timezone: Schema.String.check(Schema.isMaxLength(64)),
	}),
	/** Something happening in Kira: on a type of record, maybe in a project, maybe with field values. */
	Schema.Struct({
		kind: Schema.Literal("event"),
		on: Schema.Literals(["issue", "project", "doc", "row", "message"]),
		project: Schema.optional(Id),
		fields: Schema.optional(
			Schema.Record(
				Schema.String,
				Schema.Union([Schema.String, Schema.Finite, Schema.Boolean, Schema.Null]),
			),
		),
	}),
	/** A webhook: an address holding a long random secret. */
	Schema.Struct({ kind: Schema.Literal("webhook") }),
	/** An email to an address made for it. */
	Schema.Struct({ kind: Schema.Literal("email") }),
])
export type Trigger = typeof Trigger.Type

/** What an automation does: one version of it. */
export const Definition = Schema.Struct({
	trigger: Trigger,
	start: StepId,
	steps: Schema.Record(StepId, Step),
	/** The bot whose connections its steps use, and whose sessions its agent steps are. */
	bot: Id,
	/** The most one run may spend, in cents. */
	budget: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
	/** How many failed runs in a row turn it off. */
	errorLimit: Schema.optional(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 20 }))),
})
export type Definition = typeof Definition.Type

/** Why a draft cannot be turned on, at a step or on the whole. */
export const Problem = Schema.Struct({ step: Schema.NullOr(Schema.String), why: Schema.String })
export type Problem = typeof Problem.Type

/** A step that reaches outside: what its yes is for. */
const OUTWARD: ReadonlySet<StepKind> = new Set<StepKind>(["tool", "web", "code"])

/** The policy a person picked for each outward step when they turned a version on. */
export const Policy = Schema.Literals(["always", "ask"])
export const Policies = Schema.Record(StepId, Policy)
export type Policies = typeof Policies.Type

/** A step's places to go next. */
const exitsOf = (step: Step): ReadonlyArray<string | null> => {
	switch (step.kind) {
		case "if":
			return [...step.rules.map((rule) => rule.next), step.otherwise]
		case "decide":
			return Object.values(step.paths)
		case "approve":
			return [step.yes, step.no]
		case "loop":
			return [step.each, step.next]
		case "parallel":
			return [...step.branches, step.next]
		case "end":
			return []
		case "tool":
		case "web":
		case "code":
			return [step.next, step.failed ?? null]
		default:
			return [step.next]
	}
}

/** A URL's host, when it is named outright: https, and nothing filled in before the path. */
const hostOf = (url: string): string | null => {
	const found = /^https:\/\/([^/{}\s]+)(?:\/|$)/u.exec(url)
	return found?.[1] ?? null
}

/** What the board knows that a definition is checked against. */
export interface Checking {
	/** Whether this bot is connected and may act. */
	readonly botReady: (bot: string) => boolean
	/** Whether this automation stands, for a sub step. */
	readonly automationStands: (id: string) => boolean
	/** The automation being checked: a sub step may not run itself. */
	readonly self: string
}

/**
 * Why a draft cannot be turned on: a step of a kind that doesn't run, a tool or host left to be
 * filled in at run time, a step that goes nowhere that is one, a sub step of itself, a bot that
 * cannot act. None is a draft that can. Connections and the tools each allows are checked here
 * once the board holds them.
 */
export const problemsOf = (definition: Definition, checking: Checking): ReadonlyArray<Problem> => {
	const problems: Array<Problem> = []
	const names = Object.keys(definition.steps)
	if (names.length === 0) {
		problems.push({ step: null, why: "It has no steps." })
	}
	if (names.length > STEPS_MOST) {
		problems.push({ step: null, why: `It has more than ${STEPS_MOST} steps.` })
	}
	if (definition.steps[definition.start] === undefined) {
		problems.push({ step: null, why: `It starts at ${definition.start}, which isn't a step.` })
	}
	if (!checking.botReady(definition.bot)) {
		problems.push({ step: null, why: "Its bot isn't connected, or is paused or reads only." })
	}
	for (const [name, step] of Object.entries(definition.steps)) {
		if (!STEPS_RUN.has(step.kind)) {
			problems.push({ step: name, why: `A ${step.kind} step can't run yet.` })
		}
		for (const exit of exitsOf(step)) {
			if (exit !== null && definition.steps[exit] === undefined) {
				problems.push({ step: name, why: `It goes to ${exit}, which isn't a step.` })
			}
		}
		if (step.kind === "tool" && (step.connection === null || step.tool === null)) {
			problems.push({
				step: name,
				why: "Its connection and tool are left to be filled in at run time: name them.",
			})
		}
		if (step.kind === "web" && hostOf(step.url) === null) {
			problems.push({
				step: name,
				why: "Its host is left to be filled in at run time, or isn't https: name it.",
			})
		}
		if (step.kind === "sub") {
			if (step.automation === checking.self) {
				problems.push({ step: name, why: "It runs itself." })
			} else if (!checking.automationStands(step.automation)) {
				problems.push({ step: name, why: "It runs an automation that isn't here." })
			}
		}
	}
	return problems
}

/**
 * Each outward step of a definition, with which of its inputs are fixed and which are filled in
 * at run time: what the turn-on screen shows, and what its policy starts as.
 */
export const outwardOf = (
	definition: Definition,
): ReadonlyArray<{ readonly step: string; readonly kind: StepKind; readonly fixed: boolean }> =>
	Object.entries(definition.steps).flatMap(([step, value]) => {
		if (!OUTWARD.has(value.kind)) {
			return []
		}
		const text = JSON.stringify(value)
		return [{ step, kind: value.kind, fixed: !text.includes("{{") }]
	})

/** The policies a version starts with: always for a step with fixed inputs, ask for the rest. */
export const startingPolicies = (definition: Definition): Policies =>
	Object.fromEntries(
		outwardOf(definition).map((each) => [each.step, each.fixed ? "always" : "ask"] as const),
	)

/** A definition as stored and digested: its fields in the schema's order. */
const canonicalText = (definition: Definition): string =>
	JSON.stringify(Schema.encodeSync(Definition)(definition))

export const Automation = Schema.Struct({
	id: Id,
	title: Title,
	description: Description,
	project: Schema.NullOr(Id),
	/** The newest version's number: 0 before the first draft. */
	latest: Schema.Int,
	latestDigest: Schema.NullOr(Schema.String),
	/** How many problems the newest version has: it can be turned on only with none. */
	latestProblems: Schema.Int,
	/** The version that is on, or was last on; null before any was. */
	live: Schema.NullOr(Schema.Int),
	liveDigest: Schema.NullOr(Schema.String),
	on: Schema.Boolean,
	/** The person who turned the live version on: its runs are for them. */
	turnedOnBy: Schema.NullOr(Schema.String),
	errorLimit: Schema.Int,
	errorsInRow: Schema.Int,
	runs: Schema.Int,
	archived: Schema.Boolean,
	createdBy: Schema.String,
	createdAt: Schema.Int,
	updatedAt: Schema.Int,
})
export type Automation = typeof Automation.Type

export const AutomationVersion = Schema.Struct({
	automation: Id,
	number: Schema.Int,
	digest: Schema.String,
	definition: Definition,
	problems: Schema.Array(Problem),
	/** Who saved it: a person, or a bot for its person. */
	by: Schema.String,
	/** Saved by a bot its person doesn't trust: the turn-on screen says so plainly. */
	outside: Schema.Boolean,
	at: Schema.Int,
})
export type AutomationVersion = typeof AutomationVersion.Type

export const NewAutomation = Schema.Struct({
	id: Id,
	title: Title,
	description: Schema.optional(Description),
	project: Schema.optional(Schema.NullOr(Id)),
})
export type NewAutomation = typeof NewAutomation.Type

export const AutomationField = Schema.Literals(["title", "description", "project", "archived"])
export type AutomationField = typeof AutomationField.Type

/** What a save answers: the version it made, from which, and what stands in its way. */
export const DraftSaved = Schema.Struct({
	from: Schema.Int,
	to: Schema.Int,
	digest: Schema.String,
	problems: Schema.Array(Problem),
})
export type DraftSaved = typeof DraftSaved.Type

const FIELDS = {
	title: Title,
	description: Description,
	project: Schema.NullOr(Id),
	archived: Schema.Boolean,
} satisfies Record<AutomationField, Schema.Codec<Value>>

export const automationType = (sql: Sql): RecordType => ({
	name: "automation",
	table: "automations",
	fields: FIELDS,
	// what only the server writes: a new draft, and turning a version on or off
	facts: ["latest", "live", "turned_on"],
	check: (field, value) => {
		if (
			field === "project" &&
			typeof value === "string" &&
			!any(sql, "SELECT 1 FROM projects WHERE id = ? AND archived = 0", value)
		) {
			throw refusal("NotFound")
		}
	},
	// archived, it is off: an archive turns it off in the same step
	follow: (record, field, to) => {
		if (field === "archived" && to === true) {
			sql.run("UPDATE automations SET turned_on = 0 WHERE id = ?", record["id"] ?? null)
		}
	},
})

const Row = Schema.Struct({
	...Automation.fields,
	on: Flag,
	archived: Flag,
})
const automationOf = (row: typeof Row.Type): Automation => ({
	...row,
	on: row.on === 1,
	archived: row.archived === 1,
})
const SELECT = `SELECT id, title, description, project, latest, latest_digest AS latestDigest,
	latest_problems AS latestProblems, live, live_digest AS liveDigest, turned_on AS "on",
	turned_on_by AS turnedOnBy, error_limit AS errorLimit, errors_in_row AS errorsInRow, runs,
	archived, created_by AS createdBy, created_at AS createdAt, updated_at AS updatedAt
	FROM automations`

const VersionRow = Schema.Struct({
	...AutomationVersion.fields,
	definition: Schema.fromJsonString(Definition),
	problems: Schema.fromJsonString(Schema.Array(Problem)),
	outside: Flag,
})
const VERSION = `SELECT automation, number, digest, definition, problems, by, outside, at FROM automation_versions`

export const makeAutomations = (sql: Sql, records: Records, botReady: (bot: string) => boolean) => {
	const read = (id: string): Automation | undefined =>
		rows(sql, Row, `${SELECT} WHERE id = ?`, id).map(automationOf)[0]
	const existing = (id: string): Automation => {
		const found = read(id)
		if (found === undefined) {
			throw refusal("NotFound")
		}
		return found
	}
	const version = (id: string, number: number): AutomationVersion | undefined =>
		rows(sql, VersionRow, `${VERSION} WHERE automation = ? AND number = ?`, id, number).map(
			(row) => ({ ...row, outside: row.outside === 1 }),
		)[0]
	return {
		get: read,
		version,

		/** Automations, the newest first; archived ones only when asked for. */
		list: (archived = false): ReadonlyArray<Automation> =>
			rows(
				sql,
				Row,
				`${SELECT} WHERE archived = ? ORDER BY created_at DESC, id LIMIT 500`,
				archived ? 1 : 0,
			).map(automationOf),

		/** Its versions, the newest first. */
		versions: (id: string): ReadonlyArray<AutomationVersion> =>
			rows(
				sql,
				VersionRow,
				`${VERSION} WHERE automation = ? ORDER BY number DESC LIMIT 100`,
				id,
			).map((row) => ({ ...row, outside: row.outside === 1 })),

		/** Makes an automation with no draft yet, off. Sent again with the same key, it answers the one made. */
		create: (given: NewAutomation, actor: Actor, key: string): Automation =>
			existing(
				records.once(key, () => {
					if (!Schema.is(NewAutomation)(given)) {
						throw refusal("BadInput")
					}
					if (any(sql, "SELECT 1 FROM automations WHERE id = ?", given.id)) {
						throw refusal("IdTaken")
					}
					const project = given.project ?? null
					if (
						project !== null &&
						!any(sql, "SELECT 1 FROM projects WHERE id = ? AND archived = 0", project)
					) {
						throw refusal("NotFound")
					}
					const description = given.description ?? ""
					sql.run(
						`INSERT INTO automations (id, title, description, project, created_by, created_at, updated_at)
						VALUES (?, ?, ?, ?, ?, ?, ?)`,
						given.id,
						given.title,
						description,
						project,
						actor.by,
						actor.at,
						actor.at,
					)
					records.created(
						"automation",
						given.id,
						{ title: given.title, description, project },
						actor,
						key,
					)
					return given.id
				}),
			),

		/** Renames, describes, names a project, or puts it away or back; see `Records.edit`. */
		edit: (
			id: string,
			field: AutomationField,
			was: Value,
			to: Value,
			actor: Actor,
			key: string,
		): Automation =>
			existing(
				records.once(key, () => {
					records.edit("automation", id, field, was, to, actor, key)
					return id
				}),
			),

		/**
		 * Saves a new draft: the next version, from the one the writer read (`was`). A bot may save
		 * one; what an untrusted bot saves is marked outside. The live version is left as it is.
		 */
		saveDraft: (
			id: string,
			was: number,
			definition: Definition,
			actor: Actor,
			key: string,
		): DraftSaved => {
			const run = (): DraftSaved => {
				const automation = existing(id)
				if (automation.archived) {
					throw refusal("Archived")
				}
				if (!Schema.is(Definition)(definition)) {
					throw refusal("BadInput")
				}
				if (was !== automation.latest) {
					throw refusal("Changed")
				}
				const text = canonicalText(definition)
				const digest = digestOf(text)
				const problems = problemsOf(definition, {
					botReady,
					automationStands: (other) =>
						any(sql, "SELECT 1 FROM automations WHERE id = ? AND archived = 0", other),
					self: id,
				})
				const number = automation.latest + 1
				sql.run(
					`INSERT INTO automation_versions (automation, number, digest, definition, problems, by, outside, at)
					VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
					id,
					number,
					digest,
					text,
					JSON.stringify(problems),
					actor.by,
					actor.untrusted === true ? 1 : 0,
					actor.at,
				)
				sql.run(
					"UPDATE automations SET latest_digest = ?, latest_problems = ? WHERE id = ?",
					digest,
					problems.length,
					id,
				)
				records.set("automation", id, "latest", number, actor, key)
				return { from: automation.latest, to: number, digest, problems }
			}
			let saved: DraftSaved | undefined
			records.once(key, () => {
				saved = run()
				return id
			})
			if (saved !== undefined) {
				return saved
			}
			// sent again with the same key: the version that key saved
			const automation = existing(id)
			const kept = version(id, automation.latest)
			return {
				from: Math.max(0, automation.latest - 1),
				to: automation.latest,
				digest: kept?.digest ?? "",
				problems: kept?.problems ?? [],
			}
		},

		/**
		 * Turns the newest version on, as the person saw it: refused as Changed if a newer one was
		 * saved since (`was` and `digest` are what they were shown), and while it has problems. A
		 * person alone. Its runs are for them, and each outward step follows the policy they picked.
		 */
		turnOn: (
			id: string,
			was: number,
			digest: string,
			policies: Policies,
			actor: Actor,
			key: string,
		): Automation =>
			existing(
				records.once(key, () => {
					personOnly("TurnOnAutomation", actor)
					const automation = existing(id)
					if (automation.archived) {
						throw refusal("Archived")
					}
					if (was !== automation.latest || digest !== automation.latestDigest) {
						throw refusal("Changed")
					}
					const shown = version(id, was)
					if (shown === undefined) {
						throw refusal("NotFound")
					}
					if (shown.problems.length > 0) {
						throw refusal("NotAllowedHere", "Fix its problems before turning it on.")
					}
					if (!Schema.is(Policies)(policies)) {
						throw refusal("BadInput")
					}
					// a policy for each outward step, and none for anything else
					const outward = new Set(outwardOf(shown.definition).map((each) => each.step))
					const picked = { ...startingPolicies(shown.definition), ...policies }
					if (Object.keys(picked).some((step) => !outward.has(step))) {
						throw refusal("BadInput", "A policy names a step that doesn't reach outside.")
					}
					sql.run(
						`UPDATE automations SET live_digest = ?, turned_on_by = ?, policies = ?, error_limit = ?,
							errors_in_row = 0 WHERE id = ?`,
						shown.digest,
						actor.by,
						JSON.stringify(picked),
						shown.definition.errorLimit ?? ERROR_LIMIT,
						id,
					)
					records.set("automation", id, "live", shown.number, actor, key)
					if (!automation.on) {
						records.set("automation", id, "turned_on", true, actor, `${key}:on`)
					}
					return id
				}),
			),

		/** The policies the live version was turned on with. */
		policies: (id: string): Policies =>
			rows(
				sql,
				Schema.Struct({ policies: Schema.fromJsonString(Policies) }),
				"SELECT policies FROM automations WHERE id = ?",
				id,
			)[0]?.policies ?? {},

		/** Turns it off: nothing new runs. Anyone who may write, or the board itself. */
		turnOff: (id: string, actor: Actor, key: string): Automation =>
			existing(
				records.once(key, () => {
					const automation = existing(id)
					if (automation.on) {
						records.set("automation", id, "turned_on", false, actor, key)
					}
					return id
				}),
			),
	}
}
export type Automations = ReturnType<typeof makeAutomations>
