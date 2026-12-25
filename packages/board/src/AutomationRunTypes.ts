import type { ActionExamples } from "./AutomationOutputs.ts"
import { STEP_HELD } from "./Approvals.ts"
import { Effect, Schema, SchemaTransformation } from "effect"
import type { EventOn, Happening } from "./AutomationEvents.ts"
import { NEW_EVENT_FIELDS } from "./AutomationEvents.ts"
import { ROOM } from "./AutomationPace.ts"
import type { Translated } from "./AutomationGraph.ts"
import type { RecordType } from "./Records.ts"
import { Flag } from "./Sql.ts"
import { Id } from "./Values.ts"
import type { Actor } from "./Values.ts"
import { exitsOf } from "./AutomationDefinition.ts"
import type { Step, Definition, EventRow } from "./AutomationDefinition.ts"

/** How deep a chain goes: a run started by a run started by a run, and no further. */
export const CHAIN_MOST = 3
/** How long a trigger's key is kept, so a repeat delivery is dropped: thirty days. */
export const TRIGGER_KEPT = 30 * 24 * 60 * 60 * 1000
/** How long the same body again is the same delivery, a sender's retry. After it, the same body is news. */
export const BODY_SAME_WITHIN = 10 * 60 * 1000

/** A webhook delivery or an email as it is known: by the sender's own key (an email's Message-ID), or by the digest of what it carried. */
export const Delivery = Schema.Union([
	Schema.TaggedStruct("Named", { key: Schema.String }),
	Schema.TaggedStruct("Carried", { digest: Schema.String }),
])
export type Delivery = typeof Delivery.Type

/** What started a run. */
export const Cause = Schema.Union([
	/** Run by hand by a person, or by a bot for its person. */
	Schema.Struct({ kind: Schema.Literal("manual") }),
	/** A schedule's slot, as a moment. */
	Schema.Struct({ kind: Schema.Literal("schedule"), slot: Schema.Int }),
	/** A change in kira: which record, and which of its fields. */
	Schema.Struct({
		kind: Schema.Literal("event"),
		type: Schema.String,
		record: Schema.String,
		field: Schema.String,
	}),
	/** A date a record holds that came, or the moment so long from it: which record and date. */
	Schema.Struct({
		kind: Schema.Literal("date"),
		type: Schema.String,
		record: Schema.String,
		field: Schema.String,
	}),
	/** A webhook delivery. */
	Schema.Struct({ kind: Schema.Literal("webhook") }),
	/** An email to its address. */
	Schema.Struct({ kind: Schema.Literal("email") }),
	/** Something an earlier run did. */
	Schema.Struct({ kind: Schema.Literal("run"), run: Schema.String }),
])
export type Cause = typeof Cause.Type

/** What became of a trigger: a run, dropped and why, skipped, a repeat, or nothing while off. */
export const Admitted = Schema.Union([
	Schema.Struct({ outcome: Schema.Literal("admitted"), run: Schema.String }),
	Schema.Struct({ outcome: Schema.Literal("dropped"), why: Schema.String }),
	Schema.Struct({ outcome: Schema.Literal("skipped") }),
	Schema.Struct({ outcome: Schema.Literal("repeat") }),
	Schema.Struct({ outcome: Schema.Literal("off") }),
])
export type Admitted = typeof Admitted.Type

/** What became of a trigger that was kept: one that repeats, or meets an automation that is off, is not. */
export const KeptOutcome = Schema.Literals(["admitted", "dropped", "skipped"])

/** How a run ended. Over its budget counts as failed. */
export const EndedHow = Schema.Literals(["done", "failed", "stopped", "over_budget"])
export type EndedHow = typeof EndedHow.Type

/** A trigger as kept: its key and what became of it. */
export const TriggerKept = Schema.Struct({
	key: Schema.String,
	outcome: KeptOutcome,
	why: Schema.NullOr(Schema.String),
	run: Schema.NullOr(Schema.String),
	at: Schema.Int,
})
export type TriggerKept = typeof TriggerKept.Type

/** Something that happened, as whoever saw it tells automations (see `happened`). */
export interface Happened {
	readonly on: EventOn
	readonly record: string
	readonly event: Happening
	/** What tells this time from another of the same: said twice with one key, it is one. */
	readonly key: string
	/** What it says beside the record. */
	readonly about?: EventRow
	/** Where it happened, when that is not the record: its project and its link are that one's. */
	readonly within?: { readonly type: "message"; readonly record: string }
	readonly actor: Actor
}

/** A trigger to admit: its key, its cause, and what came before it. */
export interface Trigger_ {
	readonly key: string
	readonly cause: Cause
	/** Its cause came from outside: a webhook, an email, an outside record, a marked run. */
	readonly outside: boolean
	/** For a run started by a run: the automations before it, nearest last. */
	readonly before?: ReadonlyArray<string>
	/** A try of a version that is not live: whom that one runs as. Otherwise, whom the live one does. */
	readonly forPerson?: string
	/** A smaller budget for this run; never more than the version's. A retry keeps the one it had. */
	readonly budget?: number
	/** What was delivered with it, as JSON: a webhook's body. */
	readonly input?: string
	/** A dry run: every outward step says what it would have sent instead of sending it. */
	readonly dry?: boolean
	/** The version it runs, when not the live one: a draft, run dry. */
	readonly version?: number
	/** A test: the step it stops after. */
	readonly only?: string
	readonly examples?: string
	/** A person's command that made it, as a retry is: its first line is theirs, under their key. */
	readonly by?: { readonly actor: Actor; readonly key: string }
	/** A delivery run again, by a person: its schedule slot was taken by the run before it. */
	readonly again?: boolean
	/** The run a person had it from, by a retry or by running that one again. */
	readonly from?: RunFrom
	/**
	 * A key that is the same delivery only this long: an older trigger under it keeps its row,
	 * under a key of its own.
	 */
	readonly sameWithin?: number
}

/**
 * The kinds of step a test may stop after: those with one way on. A step that chooses a way (if,
 * decide, approve), holds others (loop, at once), runs another automation, or ends the run is
 * tested by trying the whole draft.
 */
export const STOPS_AFTER: ReadonlySet<Step["kind"]> = new Set([
	"agent",
	"act",
	"tool",
	"web",
	"code",
	"transform",
	"wait",
])

/**
 * A definition that stops after one step: that step's ways on are closed, and everything before
 * it is as it was, so the step is given what the steps before it really gave. What no step leads
 * to any more is left out: SEEN, the host refuses a workflow with a step nothing leads to.
 */
export const upTo = (definition: Definition, step: string): Definition => {
	const at = definition.steps[step]
	if (at === undefined || !STOPS_AFTER.has(at.kind) || !("next" in at)) {
		return definition
	}
	const cut: Definition["steps"] = {
		...definition.steps,
		[step]: { ...at, next: null, ...("failed" in at ? { failed: null } : {}) },
	}
	const reached = new Set<string>()
	const walk = [definition.start]
	for (let name = walk.pop(); name !== undefined; name = walk.pop()) {
		const here = cut[name]
		if (here !== undefined && !reached.has(name)) {
			reached.add(name)
			walk.push(...exitsOf(here).filter((next) => next !== null))
		}
	}
	return {
		...definition,
		steps: Object.fromEntries(Object.entries(cut).filter(([name]) => reached.has(name))),
	}
}

/**
 * Whether a version reaches outside content on its own: a web request does, and so does a tool of a
 * connection that may bring words from outside (a person says it does not, or it does: the default).
 */
export const readsOutside = (
	definition: Definition,
	bringsOutside: (connection: string) => boolean,
): boolean =>
	Object.values(definition.steps).some(
		(step) =>
			step.kind === "web" ||
			(step.kind === "tool" && (step.connection === null || bringsOutside(step.connection))),
	)

/**
 * One step of a run as a person reads it: what went wrong there and what it gave back, as Checkfu
 * ran it, and what the step is, as its version wrote it. Checkfu keeps no step's filled-in input:
 * `written` is the step before anything was filled in, `filled` the same filled in by kira, and
 * the page says which it shows.
 */
export const TraceStep = Schema.Struct({
	step: Schema.String,
	failed: Schema.NullOr(Schema.String),
	output: Schema.NullOr(Schema.Json),
	/** which kind of step it is; null for one kira put in (a yes before an outward step) */
	kind: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** the step as its version wrote it, as text: its `{{…}}` are not filled in */
	written: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** the same with what kira holds filled in, credentials hidden; null when nothing was */
	filled: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** false for a step of the version this run never came to */
	reached: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(true))),
	/** how long it took, where Checkfu timed it */
	tookMs: Schema.NullOr(Schema.Int).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** the tokens its model read and wrote, where it used one */
	tokens: Schema.NullOr(Schema.Int).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** what that cost, in millionths of a dollar */
	micros: Schema.NullOr(Schema.Int).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** the way out it took, as Checkfu names it */
	went: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** what kind of failure it was, in Checkfu's word, where it says */
	failedAs: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** the loop or at-once step it stands inside; null on the run's own path */
	within: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** which of its loop's items this time was for, from 1, of how many; null outside a loop */
	item: Schema.NullOr(Schema.Struct({ at: Schema.Int, of: Schema.Int })).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(null)),
	),
})
export type TraceStep = typeof TraceStep.Type

/** A run to read the steps of: its run on Checkfu, the version it ran, and what started it. */
export interface Traced {
	/** its run on Checkfu; none for a run kira ran itself, whose steps are in `ran` */
	readonly checkfuRun: string | null
	/** the steps of a run kira ran itself, from its own table; null for one on Checkfu */
	readonly ran: ReadonlyArray<TraceStep> | null
	readonly definition: Definition | null
	readonly run: AutomationRun
	/** the body it started with, as kept: a webhook's, an event's, a person's; null with none */
	readonly input: string | null
}

/** What one outward step of a dry run would have done. */
export const DryStep = Schema.Struct({ step: Schema.String, would: Schema.Json })
export type DryStep = typeof DryStep.Type

/**
 * Where a run is, each state its own variant, read off its columns here and nowhere else.
 *
 * - Queued: admitted, not yet taken by Checkfu.
 * - Running, or Waiting at a step (`on`) for a person or a time.
 * - Stopping: a person stopped it while it was going; Checkfu is being told, and it ends stopped.
 * - Ended, and how: as `EndedHow` says, or `filtered`, done at the filter `step` that let it go
 *   no further. A run that ended keeps who stopped it, but it is over: it reads Ended.
 */
export const RunLife = Schema.Union([
	Schema.TaggedStruct("Queued", {}),
	Schema.TaggedStruct("Running", {}),
	Schema.TaggedStruct("Waiting", { on: Schema.NullOr(Schema.String) }),
	Schema.TaggedStruct("Stopping", { by: Schema.String }),
	Schema.TaggedStruct("Ended", { how: EndedHow }),
	Schema.TaggedStruct("Ended", { how: Schema.Literal("filtered"), step: Schema.String }),
])
export type RunLife = typeof RunLife.Type

/**
 * The yes a run waits for at a step, apart from an at-once branch's, which its question alone
 * keeps: Asked, with the approval and the digest of the input it is for, or Sent, its answer gone
 * to Checkfu, so that step and visit are never asked or sent again.
 */
export const RunYes = Schema.Union([
	Schema.TaggedStruct("Asked", {
		approval: Schema.String,
		step: Schema.String,
		visit: Schema.Int,
		input: Schema.String,
	}),
	Schema.TaggedStruct("Sent", { step: Schema.String, visit: Schema.Int }),
])
export type RunYes = typeof RunYes.Type

/** The run a person had this one from: a retry of it, or it run again; null for a run of its own. */
export const RunFrom = Schema.Union([
	Schema.TaggedStruct("Retry", { of: Schema.String }),
	Schema.TaggedStruct("Again", { of: Schema.String }),
])
export type RunFrom = typeof RunFrom.Type

export const AutomationRun = Schema.Struct({
	id: Schema.String,
	automation: Id,
	number: Schema.Int,
	version: Schema.Int,
	cause: Cause,
	triggerKey: Schema.String,
	forPerson: Schema.String,
	outside: Schema.Boolean,
	/** A dry run: its outward steps said what they would have sent; it counts toward no errors. */
	dry: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
	/** A dry run's answer: what each outward step would have sent, as Checkfu gave it back. */
	result: Schema.NullOr(Schema.Array(DryStep)).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(null)),
	),
	/** The step a test of a draft stops after; null for a run of the whole of it. */
	only: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	budget: Schema.Int,
	spent: Schema.Int,
	depth: Schema.Int,
	state: Schema.Literals(["queued", "running", "waiting", "ended"]),
	endedHow: Schema.NullOr(EndedHow),
	/** Why it failed, in words, when it did and kira could tell. */
	why: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	createdAt: Schema.Int,
	startedAt: Schema.NullOr(Schema.Int),
	endedAt: Schema.NullOr(Schema.Int),
	/** kira ran its steps itself, without the agent service: `why` is in kira's own plain words. */
	inKira: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
	/**
	 * Where it is. Null only in an answer from a board before this was sent: its reader works it
	 * out from `state` and `endedHow` with `runLifeOf`.
	 */
	life: Schema.NullOr(RunLife).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	from: Schema.NullOr(RunFrom).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
})
export type AutomationRun = typeof AutomationRun.Type

/** A run as a record: nothing about it is edited, only facts the server learns. */
export const automationRunType = (): RecordType => ({
	name: "automation_run",
	table: "automation_runs",
	fields: {},
	facts: ["state", "ended_how", "spent", "checkfu_run", "waiting_on", "stop_by"],
	neverPutAway: true,
})

/** What a run started with, as its page shows it; `theirs`, from a server before every member read it. */
export const StartedWith = Schema.Union([
	Schema.Struct({ kind: Schema.Literal("input"), words: Schema.String }),
	Schema.Struct({ kind: Schema.Literal("nothing") }),
	Schema.Struct({ kind: Schema.Literal("theirs") }),
])
export type StartedWith = typeof StartedWith.Type

/** One run with what it started with. */
export const RunRead = Schema.Struct({
	run: AutomationRun,
	started: StartedWith,
	/** It was stopped here, and the agent service has not stopped it yet: it may still be spending. */
	stillOnHost: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
	/** What its steps gave back is still kept; not for an old run of a busy automation. */
	stepsKept: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(true))),
})
export type RunRead = typeof RunRead.Type

/** A run as the workspace's runs list it: with its automation's title, and what it waits on. */
export const RunListed = Schema.Struct({
	...AutomationRun.fields,
	title: Schema.String,
	/** the step it waits at, while it waits */
	waitingOn: Schema.NullOr(Schema.String),
})
export type RunListed = typeof RunListed.Type

/** A column a run's life is read from, where a query asks for it. */
const LifeColumn = Schema.NullOr(Schema.String).pipe(
	Schema.withDecodingDefaultKey(Effect.succeed(null)),
)

export const RunRow = Schema.Struct({
	...AutomationRun.fields,
	cause: Schema.fromJsonString(Cause),
	outside: Flag,
	dry: Flag,
	inKira: Flag,
	result: Schema.NullOr(Schema.fromJsonString(Schema.Array(DryStep))),
	waitingOn: LifeColumn,
	stopBy: LifeColumn,
	filteredAt: LifeColumn,
	from: Schema.NullOr(Schema.fromJsonString(RunFrom)),
})
/** A run as the list reads it, with the keys it is ordered by: the next page starts after them. */
export const RunFound = Schema.Struct({
	...RunRow.fields,
	title: Schema.String,
	waitingOn: Schema.NullOr(Schema.String),
	endedRank: Schema.Int,
	whenRank: Schema.Int,
})
/** A run as its row holds it, its flags as yes or no, and where it is. */
export const runFrom = ({
	waitingOn,
	stopBy,
	filteredAt,
	...row
}: typeof RunRow.Type): AutomationRun => ({
	...row,
	outside: row.outside === 1,
	dry: row.dry === 1,
	inKira: row.inKira === 1,
	life: runLifeOf({ state: row.state, endedHow: row.endedHow, waitingOn, stopBy, filteredAt }),
})
/** Whether kira ran a run's steps itself: it started, and has no run on the host. */
const IN_KIRA = "(started_at IS NOT NULL AND checkfu_run IS NULL) AS inKira"
export const RUN = `SELECT id, automation, number, version, cause, trigger_key AS triggerKey, for_person AS forPerson,
	outside, dry, result, only_step AS only, budget, spent, depth, state, ended_how AS endedHow, why,
	created_at AS createdAt, started_at AS startedAt, ended_at AS endedAt, ${IN_KIRA},
	waiting_on AS waitingOn, stop_by AS stopBy, filtered_at AS filteredAt,
	had_from AS "from" FROM automation_runs`

/**
 * What Checkfu holds of an automation, as one value: the live version's digest and the policies it
 * was turned on with, since a yes asked for is part of the workflow.
 */
/**
 * The agent on Checkfu a version's agent steps run as, as part of what was sent: "|" and its bot's
 * own agent once a bot that lives in kira has one there; nothing for a bot that connects from
 * outside, whose steps run as kira's own agent. A twin sent before its bot had one is sent again.
 */
export const runsAs = (definition: string) =>
	`COALESCE('|' || (SELECT agent FROM hosted_bots WHERE bot = json_extract(${definition}, '$.bot')
		AND agent IS NOT NULL AND vault IS NOT NULL), '')
		|| COALESCE((SELECT group_concat(hosted_bots.agent || '@' || hosted_bots.updated_at, ',') FROM json_each(${definition}, '$.steps') AS step
			JOIN hosted_bots ON hosted_bots.bot = json_extract(step.value, '$.bot')
				AND hosted_bots.agent IS NOT NULL AND hosted_bots.vault IS NOT NULL
			WHERE json_extract(step.value, '$.kind') = 'agent'
				AND json_extract(step.value, '$.bot') IS NOT json_extract(${definition}, '$.bot')), '')
		|| COALESCE((SELECT group_concat(link.id || ':' || link.state || ':' || link.owner || ':'
				|| COALESCE(tool.policy, '-') || ':' || COALESCE(tool.archived, '-'), ',')
			FROM json_each(${definition}, '$.steps') AS call
			JOIN connections AS link ON link.id = json_extract(call.value, '$.connection')
			LEFT JOIN connection_tools AS tool ON tool.connection = link.id
				AND tool.name = json_extract(call.value, '$.tool')
			WHERE json_extract(call.value, '$.kind') = 'tool'), '')`
/**
 * Where the agent service keeps each secret a version names: part of what was sent, so one added
 * again or taken away sends the version again. Nothing for a version that names none.
 */
const secretsOf = (definition: string) =>
	`COALESCE((SELECT '|secrets:' || group_concat(kept.pair, ',') FROM (
		SELECT secret.name || '=' || secret.credential AS pair FROM automation_secrets AS secret
		WHERE secret.owner = lower(COALESCE(automations.turned_on_by, automations.created_by))
			AND instr(${definition}, 'secrets.' || secret.name) > 0
		ORDER BY secret.name) AS kept), '')`
const LIVE =
	"(SELECT live.definition FROM automation_versions AS live WHERE live.automation = automations.id AND live.number = automations.live)"
/**
 * How kira writes what it sends. Raise it when the same version would be written another way, and
 * every automation that is on is sent again. 2: an act step's headers got through the door.
 * 3: an automation's secrets are its owner's, not its bot's owner's.
 */
const WRITTEN = "|written:3"
export const SENT = `(automations.live_digest || '|' || automations.policies || ${runsAs(LIVE)} || ${secretsOf(LIVE)} || '${WRITTEN}')`

/**
 * The pause as Workspace settings shows it: Running, or Paused by a person (null only for a pause
 * kept before who paused was), since when, and how many runs going it stopped for them since.
 */
export const Pause = Schema.Union([
	Schema.TaggedStruct("Running", {}),
	Schema.TaggedStruct("Paused", {
		by: Schema.NullOr(Schema.String),
		at: Schema.NullOr(Schema.Int),
		stopped: Schema.Int,
	}),
])
export type Pause = typeof Pause.Type

/** The pause as the answer carries it, as it always has: the switch, with who, when and how many. */
const PauseWire = Schema.Struct({
	paused: Schema.Boolean,
	by: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	at: Schema.NullOr(Schema.Int).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	stopped: Schema.Int.pipe(Schema.withDecodingDefaultKey(Effect.succeed(0))),
})

/** The pause in an answer: the shape every release has sent, read as a `Pause`. */
export const PauseShown = PauseWire.pipe(
	Schema.decodeTo(
		Pause,
		SchemaTransformation.transform({
			decode: (wire): Pause =>
				wire.paused
					? { _tag: "Paused", by: wire.by, at: wire.at, stopped: wire.stopped }
					: { _tag: "Running" },
			encode: (pause): typeof PauseWire.Type => {
				switch (pause._tag) {
					case "Running":
						return { paused: false, by: null, at: null, stopped: 0 }
					case "Paused":
						return { paused: true, by: pause.by, at: pause.at, stopped: pause.stopped }
				}
			},
		}),
	),
)

/**
 * What the runner does with a run it has, apart from one it starts on the host:
 * - Fresh: kira runs it, queued, to be started now.
 * - Going: carry it on.
 * - StoppedBy: a person asked it to stop; it ends stopped for them.
 * - TurnedOff: its automation was turned off; it ends stopped.
 * - Paused: automations are paused; it ends stopped for the person who paused (`by`).
 */
export const WorkLife = Schema.Union([
	Schema.TaggedStruct("Fresh", {}),
	Schema.TaggedStruct("Going", {}),
	Schema.TaggedStruct("StoppedBy", { by: Schema.String }),
	Schema.TaggedStruct("TurnedOff", {}),
	Schema.TaggedStruct("Paused", { by: Schema.NullOr(Schema.String) }),
])
export type WorkLife = typeof WorkLife.Type

/** A run's life in the runner's hands, one taken already (`pause` null while not paused): a stop asked outranks the rest. */
export const workLifeOf = (
	run: { readonly on: boolean; readonly stopBy: string | null },
	pause: { readonly by: string | null } | null,
): Exclude<WorkLife, { readonly _tag: "Fresh" }> =>
	run.stopBy !== null
		? { _tag: "StoppedBy", by: run.stopBy }
		: !run.on
			? { _tag: "TurnedOff" }
			: pause !== null
				? { _tag: "Paused", by: pause.by }
				: { _tag: "Going" }

/** Whom a run the runner stops is stopped for; undefined for none (turned off), as `ended` takes it. */
export const stoppedFor = (
	life: Exclude<WorkLife, { readonly _tag: "Fresh" | "Going" }>,
): string | undefined => {
	switch (life._tag) {
		case "StoppedBy":
			return life.by
		case "TurnedOff":
			return undefined
		case "Paused":
			return life.by ?? undefined
	}
}

/** Where the pause switch is kept, and what a run by hand is told while it is on. */
export const PAUSED_SETTING = "automations_paused"
/** Who last paused or let them go again, and when. */
export const PAUSED_BY = "automations_paused_by"
export const PAUSED_AT = "automations_paused_at"
export const PAUSED = "Automations are paused in Workspace settings."
/** After a version's digest: what the dry twin holds is that version's dry graph. */
export const DRY = "|dry"
/** What a test adds to what its dry twin holds: the step the run stops after. `run` is the run. */
export const ONLY = `COALESCE('|only:' || run.only_step, '')`
/** Turning on a queue: work what matches already too, or only what matches from now. */
export const Backlog = Schema.Literals(["work", "only_new"])
export type Backlog = typeof Backlog.Type

/** A queue's trigger key, before the record it matched. */
export const QUEUE = "queue:"
/** How often a queue may be asked: once a minute. */
export const QUEUE_EVERY = 60_000
/** A child run's trigger key, before its parent run, step and visit. */
export const CHILD = "run:"
/** How long the dry copy of a try that failed is kept on the agent service, for its retry. */
export const TRY_KEPT = 24 * 60 * 60_000
/** A run an act step started: its key is the change key the request carried. */
export const ACTED = "act:"
/** A retry's trigger key, before the run it retries, so it is admitted once. */
export const RETRY = "retry:"
/** The run a run retries, in SQL: null for one that is no retry. `run` is the run. */
export const RETRIES = `CASE WHEN json_extract(run.had_from, '$._tag') = 'Retry' THEN json_extract(run.had_from, '$.of') END`
/**
 * What a retry adds to what its automation's copy holds: a retry is sent the workflow with what the
 * run it retries had done kept (AutomationResume.ts), for that one run. `run` is the run.
 */
export const RESUMES = `COALESCE('|${RETRY}' || ${RETRIES}, '')`
/**
 * Something of the run an automation starts next on its live copy; null when none waits to. Its runs
 * are found by their state, not walked in order: asked after every write, of all it ever ran (the "+").
 */
export const ofNext = (what: string) =>
	`(SELECT ${what} FROM automation_runs AS run
		LEFT JOIN automation_runs AS was ON was.id = ${RETRIES}
		WHERE run.automation = automations.id AND run.state = 'queued' AND run.dry = 0
			AND run.version = automations.live AND ${ROOM}
		ORDER BY +run.created_at, run.id LIMIT 1)`
export const SENT_NEXT = `(${SENT} || COALESCE(${ofNext(RESUMES)}, ''))`
/** How the key of a run again begins: the run it was, then the caller's key, so it can be done twice. */
export const AGAIN = "again:"

/** The run a person had this one from, by a retry or by running it again; undefined for one of its own. */
export const hadFrom = (run: AutomationRun): string | undefined => run.from?.of

/** The run a retry retries; undefined for a run that is no retry. */
export const retryOf = (run: AutomationRun): string | undefined =>
	run.from?._tag === "Retry" ? run.from.of : undefined

/** The UTC day a moment falls on. */

/** What an approval holds when a run's step waits for it: the yes or no goes to the run. */
export { STEP_HELD }

/** How long an address just replaced still works, so a sender being changed drops nothing. */
export const HOOK_OVERLAP = 10 * 60 * 1000

/** A run's life, from its columns: see `RunLife`. An ended row that says no how was stopped. */
export const runLifeOf = (row: {
	readonly state: AutomationRun["state"]
	readonly endedHow: EndedHow | null
	readonly waitingOn: string | null
	readonly stopBy: string | null
	readonly filteredAt: string | null
}): RunLife => {
	if (row.state === "ended") {
		return row.endedHow === "done" && row.filteredAt !== null
			? { _tag: "Ended", how: "filtered", step: row.filteredAt }
			: { _tag: "Ended", how: row.endedHow ?? "stopped" }
	}
	if (row.state === "queued") {
		return { _tag: "Queued" }
	}
	if (row.stopBy !== null) {
		return { _tag: "Stopping", by: row.stopBy }
	}
	return row.state === "waiting" ? { _tag: "Waiting", on: row.waitingOn } : { _tag: "Running" }
}

/** Whether a run is with Checkfu: taken, and not over. */
export const isGoing = (life: RunLife): boolean =>
	life._tag === "Running" || life._tag === "Waiting" || life._tag === "Stopping"

export const LifeRow = Schema.Struct({
	state: AutomationRun.fields.state,
	endedHow: Schema.NullOr(EndedHow),
	waitingOn: Schema.NullOr(Schema.String),
	stopBy: Schema.NullOr(Schema.String),
	filteredAt: Schema.NullOr(Schema.String),
})

/** A retry about to start, and the run it goes on from, as Checkfu knows it. */
export interface Resumes {
	readonly run: string
	readonly from: string
	/**
	 * The run whose change keys it asks under, so that nothing done is done again: the first of the
	 * runs it retries, back to where the version changed. In another version a step of the same name
	 * may be another action, which must not be taken as done.
	 */
	readonly keyedAs: string
}

/** What the runner has to do: see `work`. */
export interface Work {
	readonly send: ReadonlyArray<{
		readonly id: string
		/** the bot its agent steps are sessions of */
		readonly bot: string
		/** whom it runs as: a connection on somebody's own account serves them alone */
		readonly person: string
		readonly title: string
		readonly digest: string
		readonly checkfuId: string | null
		/** how many copies of it were let go before: the next one's key says so */
		readonly copiesGone: number
		readonly translated: Translated
		/** the run it starts next, when that is a retry: what it goes on from is put in what is sent */
		readonly resumes: Resumes | null
	}>
	/**
	 * Dry twins to send: the dry graph of the version an automation's next run tries. A graph Checkfu
	 * cannot run ends that run as failed, counted toward nothing.
	 */
	readonly drySend: ReadonlyArray<{
		readonly id: string
		readonly bot: string
		readonly run: string
		readonly title: string
		readonly digest: string
		readonly checkfuId: string | null
		/** how many copies of it were let go before: the next one's key says so */
		readonly copiesGone: number
		readonly translated: Translated
		readonly resumes: Resumes | null
	}>
	readonly start: ReadonlyArray<{
		readonly run: AutomationRun
		readonly checkfuId: string
		/** what a webhook delivered, as JSON */
		readonly input: string | null
	}>
	/**
	 * Runs of automations whose steps all need no agent service, which kira runs itself: queued
	 * ones to start (`fresh`), and the ones going or waiting. Never in `start` or `follow`.
	 */
	readonly local: ReadonlyArray<{
		readonly run: AutomationRun
		readonly examples: ActionExamples | null
		readonly definition: Definition
		/** what a webhook delivered, as JSON */
		readonly input: string | null
		readonly life: WorkLife
	}>
	/** Automations are paused: runs going are stopped, and none starts. */
	readonly paused: boolean
	readonly follow: ReadonlyArray<{
		readonly run: string
		readonly checkfuRun: string
		readonly budget: number
		/** never Fresh: a run on the host was started there */
		readonly life: Exclude<WorkLife, { readonly _tag: "Fresh" }>
	}>
	/** Runs that are over here and still going on the host, which failed to stop them: asked again. */
	readonly unstopped: ReadonlyArray<{
		readonly run: string
		readonly checkfuRun: string
		/** when the host first would not stop it */
		readonly since: number
	}>
}

/**
 * The fields of each record an event run is given: what a person would name, as its page and the
 * door show it. Listed, not left out, so a column added later stays kira's own until it is named
 * here. SEEN: an issue's whole row led with original, status_before, archived_with, old_key,
 * counter and two ranks.
 */
export const EVENT_FIELDS: ReadonlyMap<string, ReadonlySet<string>> = new Map<
	string,
	ReadonlySet<string>
>([
	...NEW_EVENT_FIELDS,
	[
		"issue",
		new Set([
			"id",
			"number",
			"title",
			"description",
			"status",
			"priority",
			"assignee",
			"project",
			"parent",
			"delegate",
			"due",
			"estimate",
			"cycle",
			"archived",
			"created_at",
			"updated_at",
		]),
	],
	[
		"project",
		new Set([
			"id",
			"title",
			"description",
			"status",
			"priority",
			"lead",
			"start",
			"target",
			"repo",
			"archived",
			"created_at",
			"updated_at",
		]),
	],
	[
		"doc",
		new Set([
			"id",
			"title",
			"text",
			"kind",
			"home",
			"project",
			"created_by",
			"archived",
			"created_at",
			"updated_at",
		]),
	],
	[
		"row",
		new Set([
			"id",
			"table_id",
			"cells",
			"assignee",
			"created_by",
			"archived",
			"created_at",
			"updated_at",
		]),
	],
	[
		"message",
		new Set([
			"id",
			"home_type",
			"home",
			"parent",
			"author",
			"by",
			"body",
			"resolved",
			"archived",
			"created_at",
			"updated_at",
		]),
	],
])

/** How far back the latest missed slot is looked for first: two days, then from the last one taken. */
export const LATEST_FROM = 2 * 24 * 60 * 60 * 1000
