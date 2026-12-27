import { ActionExamples } from "./AutomationOutputs.ts"
import { AutomationsOnRecord, RunOn } from "./AutomationHere.ts"
import {
	Admitted,
	Automation,
	AutomationField,
	AutomationGlance,
	AutomationRun,
	AutomationVersion,
	Backlog,
	Definition,
	DraftSaved,
	NewAutomation,
	PauseShown,
	Policies,
	RunListed,
	RunRead,
	TraceStep,
	TriggerKept,
} from "./Automations.ts"
import { BotId } from "./Bots.ts"
import { BuiltInRule, RuleDoes, RulesShown } from "./BuiltInRules.ts"
import { AUTOMATION_HOOK_MOST } from "./HookSecret.ts"
import { NoticeState } from "./Notices.ts"
import { Answer, Question } from "./Questions.ts"
import { Refused } from "./Refused.ts"
import { Repeat } from "./Repeats.ts"
import { UsageBy, UsagePeriod, UsageRead } from "./Usage.ts"
import { RunFilter, RunsWaiting } from "./RunList.ts"
import { AskId, SecretAskShown } from "./SecretAsks.ts"
import { AutomationSecret, SecretName } from "./SecretRefs.ts"
import { NewSla, Sla } from "./Slas.ts"
import { Value } from "./Sql.ts"
import { StaleAfter, StaleDoes, StaleRule, StaleSet } from "./StaleRules.ts"
import { RulePlace } from "./TriageOrder.ts"
import { NewTriageRule, TriageRulesShown } from "./TriageRules.ts"
import { Change, Email, Id } from "./Values.ts"
import { WebhookSample } from "./WebhookSamples.ts"
import { Effect, Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { Gated, Key, Take, page } from "./ApiShared.ts"

/** Each automation not archived at a glance: its bot, last run, next run and what it spent today. */
export class AutomationGlances extends Rpc.make("AutomationGlances", {
	/** the archived ones' glances, in place of the others' */
	payload: { archived: Schema.optional(Schema.Boolean) },
	success: Schema.Array(AutomationGlance),
	error: Refused,
}) {}

/** The workspace's automations, newest first; archived ones when asked for. */
export class AutomationList extends Rpc.make("AutomationList", {
	payload: { archived: Schema.optional(Schema.Boolean) },
	success: Schema.Array(Automation),
	error: Refused,
}) {}

/** One outward step of a version: what the turn-on screen shows, and its policy now. */
const OutwardStep = Schema.Struct({
	step: Schema.String,
	kind: Schema.String,
	/** every input fixed: turning it on is the yes for every run */
	fixed: Schema.Boolean,
})

/** One automation: its newest versions, the newest's outward steps, its policies, its history. */
export class AutomationGet extends Rpc.make("AutomationGet", {
	payload: { id: Id },
	success: Schema.Struct({
		automation: Automation,
		callers: Schema.optional(
			Schema.Struct({
				count: Schema.Int,
				parents: Schema.Array(
					Schema.Struct({
						id: Schema.String,
						title: Schema.String,
						version: Schema.Int,
						steps: Schema.Array(Schema.String),
					}),
				),
			}),
		),
		versions: Schema.Array(AutomationVersion),
		outward: Schema.Array(OutwardStep),
		policies: Policies,
		history: Schema.Array(Change),
		/** its newest runs */
		runs: Schema.Array(AutomationRun).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
		/** what became of its newest triggers, kept thirty days */
		triggers: Schema.Array(TriggerKept).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
		/** the newest version's queue: how many records it matches now that it never matched; null with no queue */
		queueMatching: Schema.NullOr(Schema.Int).pipe(
			Schema.withDecodingDefaultKey(Effect.succeed(null)),
		),
		/** why it is off, when it turned itself off: what it told its person; null otherwise */
		offWhy: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
		/** when its host was found not to know it, and kira made it there again; null if never */
		remadeAt: Schema.NullOr(Schema.Int).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
		/**
		 * the person it acts and spends as, by email, whoever runs it; null in an answer from
		 * before this was sent
		 */
		runsAs: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
		/** cents its runs made since the first of this month, UTC, have spent */
		spentMonth: Schema.Int.pipe(Schema.withDecodingDefaultKey(Effect.succeed(0))),
		/** the issues its versions' conditions name, for a page to say them by key and title */
		issues: Schema.Array(
			Schema.Struct({
				id: Schema.String,
				number: Schema.Int,
				title: Schema.String,
				archived: Schema.Boolean,
			}),
		).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
	}),
	error: Refused,
}) {}

/** The automations that are on and are for a record: run by hand on it, or watching it. */
export class AutomationsHere extends Rpc.make("AutomationsHere", {
	payload: { on: RunOn, record: Id },
	success: AutomationsOnRecord,
	error: Refused,
}) {}

/**
 * Makes an issue repeat: an automation that files it again, made and turned on by the person who
 * asks. The ids are the caller's, so sending it again makes nothing twice.
 */
export class IssueRepeat extends Rpc.make("IssueRepeat", {
	payload: { issue: Id, automation: Id, bot: BotId, repeat: Repeat, key: Key },
	success: Automation,
	error: Refused,
}) {}

/** Runs an automation that is on, now, by hand; the run is for the caller. The key makes a retry one run. */
export class AutomationRunNow extends Rpc.make("AutomationRunNow", {
	payload: {
		examples: Schema.optional(ActionExamples),
		id: Id,
		key: Key,
		/** A dry run, by a person: outward steps say what they would have sent. */
		dry: Schema.optional(Schema.Boolean),
		/** A version that is not live, run dry, by a person: a draft tried before it is turned on. */
		version: Schema.optional(Schema.Int),
		/**
		 * A test of that version, by a person: a dry run from its start that stops after this step.
		 * One at a time for an automation.
		 */
		step: Schema.optional(Schema.String),
		/** The record it is run on, for one whose trigger takes one: its run is given it. */
		record: Schema.optional(Id),
	},
	success: Admitted,
	error: Refused,
}) {}

/**
 * Runs a failed run again from the step that failed, by a person: the new run's id. Refused while the
 * automation is off, has a run going, or automations are paused.
 */
export class AutomationRunRetry extends Rpc.make("AutomationRunRetry", {
	payload: { was: Schema.String, key: Key },
	success: Schema.Struct({ run: Schema.String }),
	error: Refused,
}) {}

/** One run, whatever its age, with what it started with. */
export class AutomationRunGet extends Rpc.make("AutomationRunGet", {
	payload: { run: Schema.String },
	success: RunRead,
	error: Refused,
}) {}

/**
 * Runs an ended run's delivery again from the start, by a person: a new run of the live version, with
 * what the old one was given or with `input` in its place. Refused while the automation is off, or
 * automations are paused.
 */
export class AutomationRunAgain extends Rpc.make("AutomationRunAgain", {
	payload: {
		was: Schema.String,
		/**
		 * JSON, in place of what it was given; a ‹secret› left where one was hidden is put back.
		 * Twice what a delivery may weigh: laid out to be read, it is longer than it came.
		 */
		input: Schema.optional(Schema.String.check(Schema.isMaxLength(AUTOMATION_HOOK_MOST * 2))),
		key: Key,
	},
	success: Admitted,
	error: Refused,
}) {}

/** Every automation's runs going, then the newest ended: the workspace's runs list. */
/** Runs a filter keeps, a page at a time: those going first, then the ended ones, the newest first. */
export class AutomationRunList extends Rpc.make("AutomationRunList", {
	payload: { filter: RunFilter, take: Take, after: Schema.optional(Schema.String) },
	success: page(RunListed),
	error: Refused,
}) {}

/** How many runs wait at a step for the reader's own yes. */
export class AutomationRunsWaiting extends Rpc.make("AutomationRunsWaiting", {
	payload: {},
	success: RunsWaiting,
	error: Refused,
}) {}

/** The start of that list in one answer: what a page from before it had pages still asks for. */
export class AutomationRunsListed extends Rpc.make("AutomationRunsListed", {
	payload: {},
	success: Schema.Array(RunListed),
	error: Refused,
}) {}

/** A run's steps as Checkfu ran them, read through kira: a person's read alone. */
export class AutomationRunTrace extends Rpc.make("AutomationRunTrace", {
	payload: { run: Schema.String },
	success: Schema.Struct({
		steps: Schema.Array(TraceStep),
		/** what the run started with, shown as an output is; null with none, or from before this was sent */
		started: Schema.NullOr(Schema.Json).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	}),
	error: Refused,
}) {}

/** One step of a draft, tried without a run: what the host resolved of it, or why not. */
export const StepTested = Schema.Union([
	Schema.TaggedStruct("NoHost", {}),
	Schema.TaggedStruct("Refused", { why: Schema.String }),
	Schema.TaggedStruct("Tested", {
		verdict: Schema.String,
		/** the arguments the step's action would be called with; null when the host gave none */
		arguments: Schema.NullOr(Schema.Json),
		/** the action it would call, as the host names it; null when the host named none */
		actionName: Schema.NullOr(Schema.String),
	}),
])
export type StepTested = typeof StepTested.Type

/**
 * A draft step tried without a run, by a person: the draft is compiled as it stands and the host
 * fills the step's texts from the samples, saying what the step would call. Nothing is sent, and
 * nothing is kept.
 */
export class AutomationStepTest extends Rpc.make("AutomationStepTest", {
	payload: {
		/** the draft as the writer sees it, saved or not */
		definition: Definition,
		step: Schema.String,
		/** what to fill the step's texts from, by the field path each names */
		samples: Schema.Record(Schema.String, Schema.Json),
	},
	success: StepTested,
	error: Refused,
}) {}

/** One operation of an API app: what a step names, and what its fields and policy start from. */
import { ApiOperation } from "./AutomationTools.ts"
export { ApiOperation } from "./AutomationTools.ts"

/** What one connection's app holds to call: none found, why not, or the operations it names. */
export const ActionsOf = Schema.Union([
	Schema.TaggedStruct("NotFound", {}),
	Schema.TaggedStruct("Refused", { why: Schema.String }),
	Schema.TaggedStruct("Actions", {
		/** the catalogue entry the connection's app was made from */
		entry: Schema.String,
		actions: Schema.Array(ApiOperation),
	}),
])
export type ActionsOf = typeof ActionsOf.Type

/**
 * What one connection's app holds to call, read through kira: an API app's operations, each with
 * the input schema a step's fields are drawn from. A member's read alone.
 */
export class AutomationActionsOf extends Rpc.make("AutomationActionsOf", {
	payload: { connection: Id },
	success: ActionsOf,
	error: Refused,
}) {}

/** A person stops a run: queued, it ends now; going, it is cancelled and ends stopped. */
export class AutomationRunStop extends Rpc.make("AutomationRunStop", {
	payload: { run: Schema.String, key: Key },
	success: Schema.Struct({}),
	error: Refused,
}) {}

/** Makes an automation, off and with no draft. A person or a bot. */
export class AutomationCreate extends Rpc.make("AutomationCreate", {
	payload: { automation: NewAutomation, key: Key },
	success: Automation,
	error: Refused,
}) {}

/** Renames an automation, describes it, names its project, or archives it (which turns it off). */
export class AutomationEdit extends Rpc.make("AutomationEdit", {
	payload: { id: Id, field: AutomationField, was: Value, to: Value, key: Key },
	success: Automation,
	error: Refused,
}) {}

/** Saves a new draft from the version the writer read. A bot may; nothing live changes. */
export class AutomationSaveDraft extends Rpc.make("AutomationSaveDraft", {
	payload: { id: Id, was: Schema.Int, definition: Definition, key: Key },
	success: DraftSaved,
	error: Refused,
}) {}

/** Turns on the newest version as the person was shown it, with a policy per outward step. People only. */
export class AutomationTurnOn extends Rpc.make("AutomationTurnOn", {
	payload: {
		id: Id,
		was: Schema.Int,
		digest: Schema.String,
		policies: Policies,
		key: Key,
		/** A queue: work what it matches already too, or only new matches. Unsaid, it works them up to the waiting cap's worth. */
		backlog: Schema.optional(Backlog),
	},
	success: Automation,
	error: Refused,
}) {}

/**
 * A new webhook or email address for an automation, by a person. The address holds its secret and is
 * answered only this once; the one before keeps working ten minutes. Sent again with the same key,
 * nothing new is made and no address is answered.
 */
export class AutomationHookMake extends Rpc.make("AutomationHookMake", {
	payload: {
		id: Id,
		key: Key,
		/** what sends to it; absent, a webhook */
		by: Schema.optionalKey(Schema.Literals(["webhook", "email"])),
	},
	success: Schema.Struct({
		/** a webhook's address, after the door's */
		path: Schema.NullOr(Schema.String),
		/** an email address's secret, for after the "+" of the workspace's */
		secret: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	}),
	error: Refused,
}) {}

/**
 * What its webhook has delivered, newest first: the last few, headers without their secrets, so a
 * draft can take its fields from one, and a delivery its signature check turned away is read with
 * why. A person's read; a run it would have started starts nothing.
 */
export class AutomationSamples extends Rpc.make("AutomationSamples", {
	payload: { id: Id },
	success: Schema.Struct({ samples: Schema.Array(WebhookSample) }),
	error: Refused,
}) {}

/**
 * The caller's own automation secrets, by name: where each may be sent and what uses it, never a
 * value. One is added, and its value replaced, over POST /api/automations/secrets, so no value is
 * ever in a message of this contract.
 */
export class AutomationSecretList extends Rpc.make("AutomationSecretList", {
	success: Schema.Array(AutomationSecret),
	error: Refused,
}) {}

/** Takes a secret away, and its value with it on the agent service. An automation that is on and names it turns off. */
/** What a bot of the caller's has asked them for and they have not answered: the words, never a value. */
export class SecretAsks extends Rpc.make("SecretAsks", {
	payload: { bot: BotId },
	success: Schema.Array(SecretAskShown),
	error: Refused,
}) {}

/** The caller says no to a bot's ask for a secret. People only. */
export class SecretAskDecline extends Rpc.make("SecretAskDecline", {
	payload: { id: AskId },
	success: SecretAskShown,
	error: Refused,
}) {}

export class AutomationSecretRemove extends Rpc.make("AutomationSecretRemove", {
	payload: { name: SecretName },
	success: Schema.Struct({ name: SecretName }),
	error: Refused,
}) {}

export { PauseShown }

/**
 * Whether automations are paused in Workspace settings: who paused them and when, and how many runs
 * going it stopped.
 */
export class AutomationsPaused extends Rpc.make("AutomationsPaused", {
	success: PauseShown,
	error: Refused,
}) {}

/**
 * Pauses every automation, or lets them go again, by a person. While paused nothing is admitted,
 * runs going are stopped, and queued ones wait; no automation is turned on or off.
 */
export class AutomationsPause extends Rpc.make("AutomationsPause", {
	payload: { paused: Schema.Boolean, key: Key },
	success: Schema.Struct({ paused: Schema.Boolean }),
	error: Refused,
}) {}

/** The rules kira comes with: each one a person set, for everywhere or one project. */
export class BuiltInRules extends Rpc.make("BuiltInRules", {
	success: RulesShown,
	error: Refused,
}) {}

/** Sets what a built-in rule does, everywhere or in one project; null takes back what was set there. */
export class BuiltInRuleSet extends Rpc.make("BuiltInRuleSet", {
	payload: {
		rule: BuiltInRule,
		project: Schema.NullOr(Id),
		does: Schema.NullOr(RuleDoes),
		key: Key,
	},
	success: RulesShown,
	error: Refused,
}) {}

/** Triage's rules, in the order a new issue is tried against them, and who is on triage. */
export class TriageRules extends Rpc.make("TriageRules", {
	success: TriageRulesShown,
	error: Refused,
}) {}

/** Adds a rule after the others: an automation made and turned on by the person who asks. */
export class TriageRuleAdd extends Rpc.make("TriageRuleAdd", {
	payload: { rule: NewTriageRule, key: Key },
	success: TriageRulesShown,
	error: Refused,
}) {}

/** Puts Triage's rules in this order, each with whether the ones after it are tried too. */
export class TriageRulesArrange extends Rpc.make("TriageRulesArrange", {
	payload: { rules: Schema.Array(RulePlace), key: Key },
	success: TriageRulesShown,
	error: Refused,
}) {}

/** Takes a rule away: its automation is turned off and archived. */
export class TriageRuleRemove extends Rpc.make("TriageRuleRemove", {
	payload: { automation: Id, key: Key },
	success: TriageRulesShown,
	error: Refused,
}) {}

/** Says who takes turns at Triage, a week each, from this week on. */
export class TriageTurns extends Rpc.make("TriageTurns", {
	payload: { people: Schema.Array(Email), key: Key },
	success: TriageRulesShown,
	error: Refused,
}) {}

/** The built-in rules for issues nobody touches: each one a person set, for everywhere or one project. */
export class StaleRules extends Rpc.make("StaleRules", {
	success: Schema.Array(StaleSet),
	error: Refused,
}) {}

/** How many issues one of those rules would change now, were it to do this there. */
export class StaleRuleCount extends Rpc.make("StaleRuleCount", {
	payload: { rule: StaleRule, project: Schema.NullOr(Id), does: StaleAfter },
	success: Schema.Int,
	error: Refused,
}) {}

/** Sets what one of those rules does, everywhere or in one project; null takes back what was set there. */
export class StaleRuleSet extends Rpc.make("StaleRuleSet", {
	payload: {
		rule: StaleRule,
		project: Schema.NullOr(Id),
		does: Schema.NullOr(StaleDoes),
		key: Key,
	},
	success: Schema.Array(StaleSet),
	error: Refused,
}) {}

/** How long an issue may take to reach a status: the workspace's rules, oldest first. */
export class Slas extends Rpc.make("Slas", {
	success: Schema.Array(Sla),
	error: Refused,
}) {}

/** Makes one of those rules, or writes one over by its id. */
export class SlaKeep extends Rpc.make("SlaKeep", {
	payload: { sla: NewSla, key: Key },
	success: Schema.Array(Sla),
	error: Refused,
}) {}

/** Takes one of those rules away. */
export class SlaDrop extends Rpc.make("SlaDrop", {
	payload: { id: Id, key: Key },
	success: Schema.Array(Sla),
	error: Refused,
}) {}

/** Asks a member to take an automation over: they are told, and it is theirs once they turn it on. */
export class AutomationHandOver extends Rpc.make("AutomationHandOver", {
	payload: { id: Id, to: Schema.String, key: Key },
	success: Schema.Struct({}),
	error: Refused,
}) {}

/** Turns an automation off: nothing new runs. */
export class AutomationTurnOff extends Rpc.make("AutomationTurnOff", {
	payload: { id: Id, key: Key },
	success: Automation,
	error: Refused,
}) {}

/** What a question answers of the lake now: a chart's rows, before it is saved. */
export class QuestionAsk extends Rpc.make("QuestionAsk", {
	/** offset: the page's minutes from UTC, so its days and weeks are the asker's own */
	payload: {
		question: Question,
		offset: Schema.optional(Schema.Int),
		zone: Schema.optional(Schema.String),
	},
	success: Schema.Array(Answer),
	error: Refused,
}) {}

/** What the workspace used of its models over a period, in all and split one way. */
export class Usage extends Rpc.make("Usage", {
	/** offset: the page's minutes from UTC, so its days are the reader's own */
	payload: {
		period: UsagePeriod,
		by: UsageBy,
		offset: Schema.optional(Schema.Int),
		zone: Schema.optional(Schema.String),
	},
	success: UsageRead,
	error: Refused,
}) {}

/** Marks what an automation told the caller read, unread or done. */
export class AutomationNoticeMark extends Rpc.make("AutomationNoticeMark", {
	payload: { id: Schema.Int, state: NoticeState },
	success: Schema.Void,
	error: Refused,
}) {}

/** Automations, their runs and secrets, and the rules that run by themselves. */
export const AutomationCalls = RpcGroup.make(
	AutomationList,
	AutomationGlances,
	AutomationGet,
	AutomationCreate,
	AutomationEdit,
	AutomationSaveDraft,
	AutomationTurnOn,
	AutomationTurnOff,
	AutomationHandOver,
	AutomationRunNow,
	AutomationsHere,
	IssueRepeat,
	AutomationHookMake,
	AutomationSamples,
	AutomationSecretList,
	SecretAsks,
	SecretAskDecline,
	AutomationSecretRemove,
	AutomationsPaused,
	AutomationsPause,
	BuiltInRules,
	BuiltInRuleSet,
	TriageRules,
	TriageRuleAdd,
	TriageRulesArrange,
	TriageRuleRemove,
	TriageTurns,
	StaleRules,
	StaleRuleCount,
	StaleRuleSet,
	Slas,
	SlaKeep,
	SlaDrop,
	AutomationRunRetry,
	AutomationRunGet,
	AutomationRunAgain,
	AutomationRunStop,
	AutomationRunTrace,
	AutomationStepTest,
	AutomationActionsOf,
	AutomationRunList,
	AutomationRunsWaiting,
	AutomationRunsListed,
	QuestionAsk,
	Usage,
	AutomationNoticeMark,
).middleware(Gated)
