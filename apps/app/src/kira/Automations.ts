import { ActionExamples } from "@kira/board/AutomationOutputs"
import { mailAddressWith } from "@kira/board/HookSecret"
import { Api } from "@kira/board/Api"
import {
	Admitted,
	Automation,
	AutomationField,
	Backlog,
	Definition,
	DraftSaved,
	NewAutomation,
	Policies,
	RunListed,
} from "@kira/board/Automations"
import { StepTested } from "@kira/board/ApiAutomation"
import { BuiltInRule, RuleDoes, RulesShown } from "@kira/board/BuiltInRules"
import { Refused } from "@kira/board/Refused"
import { RunFilter } from "@kira/board/RunList"
import { NewSla, Sla } from "@kira/board/Slas"
import { StaleDoes, StaleRule, StaleSet } from "@kira/board/StaleRules"
import { Value } from "@kira/board/Sql"
import { Id } from "@kira/board/Values"
import { Effect, Option, Schema } from "effect"
import { Query, UiRpc } from "effect/ui"
import { AppCommand } from "../AppCommand.ts"
import {
	KiraClient,
	withClient,
	Failure,
	together,
	held,
	refreshed,
	untilAnswered,
} from "./Client.ts"

// Automations as the screens read and change them: the list, one with its versions, a new one,
// a change to one, a new draft, and turning a version on or off.

/** The workspace's automations, newest first. */
export class AutomationsOf extends UiRpc.QueryService<AutomationsOf>()("kira/Automations", {
	group: Api,
	client: KiraClient,
	tag: "AutomationList",
	staleTime: "1 minute",
}) {}

/** Each automation at a glance: its bot, last run, next run and what it spent today. */
export class AutomationGlancesOf extends UiRpc.QueryService<AutomationGlancesOf>()(
	"kira/AutomationGlances",
	{ group: Api, client: KiraClient, tag: "AutomationGlances", staleTime: "30 seconds" },
) {}

/** The automations that are on and are for a record: run by hand on it, or watching it. */
export class AutomationsHereOf extends UiRpc.QueryService<AutomationsHereOf>()(
	"kira/AutomationsHere",
	{ group: Api, client: KiraClient, tag: "AutomationsHere", staleTime: "10 seconds" },
) {}

/** Whether automations are paused in Workspace settings. */
export class AutomationsPausedOf extends UiRpc.QueryService<AutomationsPausedOf>()(
	"kira/AutomationsPaused",
	{ group: Api, client: KiraClient, tag: "AutomationsPaused", staleTime: "1 minute" },
) {}

/** Pauses every automation, or lets them go again. */
export class PauseAutomations extends AppCommand.Service<PauseAutomations>()(
	"kira/PauseAutomations",
	{
		args: { paused: Schema.Boolean },
		success: Schema.Struct({ paused: Schema.Boolean }),
		error: Failure,
		invalidates: () => [AutomationsPausedOf, AutomationsOf, AutomationGlancesOf],
	},
) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ paused }) =>
					UiRpc.wrap(keyed((key) => client.AutomationsPause({ paused, key }))),
		),
	)
}

/** The rules kira comes with, as each is set. */
export class BuiltInRulesOf extends UiRpc.QueryService<BuiltInRulesOf>()("kira/BuiltInRules", {
	group: Api,
	client: KiraClient,
	tag: "BuiltInRules",
	staleTime: "1 minute",
}) {}

/** Sets what a built-in rule does, everywhere or in one project; null takes back what was set there. */
export class SetBuiltInRule extends AppCommand.Service<SetBuiltInRule>()("kira/SetBuiltInRule", {
	args: {
		rule: BuiltInRule,
		project: Schema.NullOr(Schema.String),
		does: Schema.NullOr(RuleDoes),
	},
	success: RulesShown,
	error: Failure,
	invalidates: () => [BuiltInRulesOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ rule, project, does }) =>
					UiRpc.wrap(keyed((key) => client.BuiltInRuleSet({ rule, project, does, key }))),
		),
	)
}

/** The built-in rules for issues nobody touches, as each is set. */
export class StaleRulesOf extends UiRpc.QueryService<StaleRulesOf>()("kira/StaleRules", {
	group: Api,
	client: KiraClient,
	tag: "StaleRules",
	staleTime: "1 minute",
}) {}

/** How many issues one of those rules would change now, were it to do this there. */
export class StaleRuleCountOf extends UiRpc.QueryService<StaleRuleCountOf>()(
	"kira/StaleRuleCount",
	{ group: Api, client: KiraClient, tag: "StaleRuleCount", staleTime: "30 seconds" },
) {}

/** Sets what one of those rules does, everywhere or in one project; null takes back what was set there. */
export class SetStaleRule extends AppCommand.Service<SetStaleRule>()("kira/SetStaleRule", {
	args: {
		rule: StaleRule,
		project: Schema.NullOr(Schema.String),
		does: Schema.NullOr(StaleDoes),
	},
	success: Schema.Array(StaleSet),
	error: Failure,
	invalidates: () => [StaleRulesOf, StaleRuleCountOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ rule, project, does }) =>
					UiRpc.wrap(keyed((key) => client.StaleRuleSet({ rule, project, does, key }))),
		),
	)
}

/** How long an issue may take to reach a status: the workspace's rules, oldest first. */
export class SlasOf extends UiRpc.QueryService<SlasOf>()("kira/Slas", {
	group: Api,
	client: KiraClient,
	tag: "Slas",
	staleTime: "1 minute",
}) {}

/** Makes one of those rules, or writes one over by its id. */
export class KeepSla extends AppCommand.Service<KeepSla>()("kira/KeepSla", {
	args: {
		id: Schema.NullOr(Schema.String),
		sla: NewSla.mapFields(({ id: _, ...fields }) => fields),
	},
	success: Schema.Array(Sla),
	error: Failure,
	invalidates: () => [SlasOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed, newId) =>
				({ id, sla }) =>
					Effect.flatMap(id === null ? newId("sla") : Effect.succeed(id), (kept) =>
						UiRpc.wrap(keyed((key) => client.SlaKeep({ sla: { ...sla, id: kept }, key }))),
					),
		),
	)
}

/** Takes one of those rules away. */
export class DropSla extends AppCommand.Service<DropSla>()("kira/DropSla", {
	args: { id: Schema.String },
	success: Schema.Array(Sla),
	error: Failure,
	invalidates: () => [SlasOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id }) =>
					UiRpc.wrap(keyed((key) => client.SlaDrop({ id, key }))),
		),
	)
}

/** One automation: its newest versions, the newest's outward steps, its policies, its history. */
export class AutomationOf extends UiRpc.QueryService<AutomationOf>()("kira/Automation", {
	group: Api,
	client: KiraClient,
	tag: "AutomationGet",
	staleTime: "30 seconds",
}) {}
/** What one automation's webhook has delivered, newest first, at most five: a read again and again while a draft listens for a test request. */
export class AutomationSamplesOf extends UiRpc.QueryService<AutomationSamplesOf>()(
	"kira/AutomationSamples",
	{
		group: Api,
		client: KiraClient,
		tag: "AutomationSamples",
		staleTime: 0,
		refetchInterval: "2 seconds",
	},
) {}

/** Makes an automation under a new id, off and with no draft. */
export class CreateAutomation extends AppCommand.Service<CreateAutomation>()(
	"kira/CreateAutomation",
	{
		args: { automation: NewAutomation.mapFields(({ id: _, ...fields }) => fields) },
		success: Automation,
		error: Failure,
		invalidates: () => [AutomationsOf],
	},
) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed, newId) =>
				({ automation }) =>
					Effect.flatMap(newId("auto"), (id) =>
						UiRpc.wrap(
							keyed((key) => client.AutomationCreate({ automation: { ...automation, id }, key })),
						),
					),
		),
	)
}

/** Renames an automation, describes it, names its project, or archives it. */
export class EditAutomation extends AppCommand.Service<EditAutomation>()("kira/EditAutomation", {
	args: { id: Id, field: AutomationField, was: Value, to: Value },
	success: Automation,
	error: Failure,
	invalidates: () => [AutomationsOf, AutomationGlancesOf, AutomationRunsOf, AutomationOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, field, was, to }) =>
					UiRpc.wrap(keyed((key) => client.AutomationEdit({ id, field, was, to, key }))),
		),
	)
}

/** Saves a new draft from the version the writer read. */
export class SaveAutomationDraft extends AppCommand.Service<SaveAutomationDraft>()(
	"kira/SaveAutomationDraft",
	{
		args: { id: Id, was: Schema.Int, definition: Definition },
		success: DraftSaved,
		error: Failure,
		invalidates: ({ id }) => [
			AutomationsOf,
			AutomationGlancesOf,
			AutomationRunsOf,
			AutomationOf.entry({ id }),
		],
	},
) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, was, definition }) =>
					// with its answer lost, saved again it would be over a version this page made itself
					keyed((key) =>
						untilAnswered(UiRpc.wrap(client.AutomationSaveDraft({ id, was, definition, key }))),
					),
		),
	)
}

/** Turns on the newest version, as the person was shown it, with a policy per outward step. */
export class TurnOnAutomation extends AppCommand.Service<TurnOnAutomation>()(
	"kira/TurnOnAutomation",
	{
		args: {
			id: Id,
			was: Schema.Int,
			digest: Schema.String,
			policies: Policies,
			/** a queue: work what it matches already too, or only new matches */
			backlog: Schema.optional(Backlog),
			/** a bot of the reader's, for a version that runs as someone else */
			as: Schema.optional(Schema.String),
		},
		success: Automation,
		error: Failure,
		invalidates: () => [AutomationsOf, AutomationGlancesOf, AutomationRunsOf, AutomationOf],
	},
) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, was, digest, policies, backlog, as }) =>
					UiRpc.wrap(
						keyed((key) =>
							client.AutomationTurnOn({
								id,
								was,
								digest,
								policies,
								key,
								...(backlog === undefined ? {} : { backlog }),
								...(as === undefined ? {} : { as }),
							}),
						),
					),
		),
	)
}

/** Asks a member to take an automation over; it is theirs once they turn it on. */
export class HandOverAutomation extends AppCommand.Service<HandOverAutomation>()(
	"kira/HandOverAutomation",
	{ args: { id: Id, to: Schema.String }, success: Schema.Struct({}), error: Failure },
) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, to }) =>
					UiRpc.wrap(keyed((key) => client.AutomationHandOver({ id, to, key }))),
		),
	)
}

/** Turns an automation off. */
export class TurnOffAutomation extends AppCommand.Service<TurnOffAutomation>()(
	"kira/TurnOffAutomation",
	{
		args: { id: Id },
		success: Automation,
		error: Failure,
		invalidates: () => [AutomationsOf, AutomationGlancesOf, AutomationRunsOf, AutomationOf],
	},
) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id }) =>
					UiRpc.wrap(keyed((key) => client.AutomationTurnOff({ id, key }))),
		),
	)
}

/** Runs an automation now, by hand: what became of it, a run or why none. */
export class RunAutomationNow extends AppCommand.Service<RunAutomationNow>()(
	"kira/RunAutomationNow",
	{
		/**
		 * dry: a try, sending nothing outside; version: a draft to try, when not the live one; step: a
		 * test of that version that stops after this step; record: the one it is run on
		 */
		args: {
			id: Id,
			dry: Schema.optional(Schema.Boolean),
			version: Schema.optional(Schema.Int),
			examples: Schema.optional(ActionExamples),
			step: Schema.optional(Schema.String),
			record: Schema.optional(Id),
		},
		success: Admitted,
		error: Failure,
		invalidates: ({ id }) => [
			AutomationsOf,
			AutomationGlancesOf,
			AutomationRunsOf,
			AutomationOf.entry({ id }),
		],
	},
) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, dry, version, step, record, examples }) =>
					UiRpc.wrap(
						keyed((key) =>
							client.AutomationRunNow({
								...(examples === undefined ? {} : { examples }),
								id,
								key,
								...(dry === undefined ? {} : { dry }),
								...(version === undefined ? {} : { version }),
								...(step === undefined ? {} : { step }),
								...(record === undefined ? {} : { record }),
							}),
						),
					),
		),
	)
}

/** Runs a failed run again from the step that failed. */
export class RetryAutomationRun extends AppCommand.Service<RetryAutomationRun>()(
	"kira/RetryAutomationRun",
	{
		args: { id: Id, was: Schema.String },
		success: Schema.Struct({ run: Schema.String }),
		error: Failure,
		invalidates: ({ id }) => [
			AutomationsOf,
			AutomationGlancesOf,
			AutomationRunsOf,
			AutomationOf.entry({ id }),
		],
	},
) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ was }) =>
					UiRpc.wrap(keyed((key) => client.AutomationRunRetry({ was, key }))),
		),
	)
}

/** Runs an ended run's delivery again from the start, as it was or with `input` in its place. */
export class RunAutomationAgain extends AppCommand.Service<RunAutomationAgain>()(
	"kira/RunAutomationAgain",
	{
		args: { id: Id, was: Schema.String, input: Schema.optional(Schema.String) },
		success: Admitted,
		error: Failure,
		invalidates: ({ id }) => [
			AutomationsOf,
			AutomationGlancesOf,
			AutomationRunsOf,
			AutomationOf.entry({ id }),
		],
	},
) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ was, input }) =>
					UiRpc.wrap(
						keyed((key) =>
							client.AutomationRunAgain({ was, key, ...(input === undefined ? {} : { input }) }),
						),
					),
		),
	)
}

/**
 * What a run was started with, as the person it runs as reads it: the words, empty when it kept none
 * or they are not hers to read. Read for a sample of what a webhook delivers.
 */
export class ReadRunInput extends AppCommand.Service<ReadRunInput>()("kira/ReadRunInput", {
	args: { run: Schema.String },
	success: Schema.String,
	error: Failure,
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) =>
				({ run }) =>
					UiRpc.wrap(
						Effect.map(client.AutomationRunGet({ run }), ({ started }) =>
							started.kind === "input" ? started.words : "",
						),
					),
		),
	)
}

/**
 * What each step of a run gave back, as JSON text by the step's id: only steps that gave an object
 * or a list, which is what a later step can take a field of. Read for a test's fields to pick from.
 */
export class ReadRunOutputs extends AppCommand.Service<ReadRunOutputs>()("kira/ReadRunOutputs", {
	args: { run: Schema.String },
	success: Schema.Record(Schema.String, Schema.String),
	error: Failure,
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) =>
				({ run }) =>
					UiRpc.wrap(
						Effect.map(client.AutomationRunTrace({ run }), ({ steps }) =>
							Object.fromEntries(
								steps.flatMap(({ step, output }) =>
									typeof output === "object" && output !== null
										? [[step, JSON.stringify(output)] as const]
										: [],
								),
							),
						),
					),
		),
	)
}

/** A person stops a run: queued, it ends now; going, it is cancelled and ends stopped. */
export class StopAutomationRun extends AppCommand.Service<StopAutomationRun>()(
	"kira/StopAutomationRun",
	{
		args: { id: Id, run: Schema.String },
		success: Schema.Struct({}),
		error: Failure,
		invalidates: ({ id, run }) => [
			AutomationRunOf.entry({ run }),
			AutomationsOf,
			AutomationGlancesOf,
			AutomationRunsOf,
			RunsWaitingOnMe,
			AutomationOf.entry({ id }),
		],
	},
) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ run }) =>
					UiRpc.wrap(keyed((key) => client.AutomationRunStop({ run, key }))),
		),
	)
}

const RUNS_A_PAGE = 50

/** Every automation's runs that a filter keeps, a page at a time: more as the reader scrolls. */
export class AutomationRunsOf extends Query.InfiniteService<AutomationRunsOf>()(
	"kira/AutomationRuns",
	{
		args: { filter: RunFilter },
		page: Schema.Struct({
			entries: Schema.Array(RunListed),
			cursor: Schema.NullOr(Schema.String),
		}),
		items: (page) => page.entries,
		key: (run) => run.id,
		error: Schema.Union([Refused, UiRpc.UiRpcError]),
		cursor: Schema.String,
		next: (page) => Option.fromNullishOr(page.cursor),
		staleTime: "15 seconds",
	},
) {
	static readonly layer = this.toLayer(
		withClient(
			(client) =>
				({ filter }, cursor) =>
					UiRpc.wrap(
						client.AutomationRunList({
							filter,
							take: RUNS_A_PAGE,
							...Option.match(cursor, { onNone: () => ({}), onSome: (after) => ({ after }) }),
						}),
					),
		),
	)
}

/** How many runs wait at a step for the reader's own yes: the sidebar's count. */
export class RunsWaitingOnMe extends UiRpc.QueryService<RunsWaitingOnMe>()("kira/RunsWaiting", {
	group: Api,
	client: KiraClient,
	tag: "AutomationRunsWaiting",
	staleTime: "15 seconds",
}) {}

/** One run, whatever its age, with what it started with for the person it runs as. */
export class AutomationRunOf extends UiRpc.QueryService<AutomationRunOf>()("kira/AutomationRun", {
	group: Api,
	client: KiraClient,
	tag: "AutomationRunGet",
	staleTime: "15 seconds",
}) {}

/** A run's steps as Checkfu ran them, read through kira: a person's read alone. */
export class AutomationRunStepsOf extends UiRpc.QueryService<AutomationRunStepsOf>()(
	"kira/AutomationRunSteps",
	{
		group: Api,
		client: KiraClient,
		tag: "AutomationRunTrace",
		staleTime: "10 seconds",
		// A separate key for the final trace reads it even if the last poll is fresh.
		args: { run: Schema.String, going: Schema.Boolean },
		request: ({ run }) => ({ payload: { run } }),
		refetchInterval: (_, { going }) => (going ? "4 seconds" : undefined),
	},
) {}

/**
 * A webhook's whole address: on the public door where the app knows where that is, since an
 * outside service cannot pass the sign-in in front of the app; on the app's own address where
 * it does not.
 */
export const hookAddress = (door: string | null, app: string, path: string): string =>
	`${(door ?? app).replace(/\/+$/u, "")}${path}`

/**
 * What a new address takes. A webhook's is on the public door (`door`), where the app knows it, since
 * sign-in stands in front of the app; null, the app's own address is given: it takes the same path,
 * for whoever has opened a way past sign-in themselves. An email's is the workspace's own with a secret in it.
 */
const AddressFor = Schema.Union([
	Schema.TaggedStruct("Webhook", { door: Schema.NullOr(Schema.String) }),
	Schema.TaggedStruct("Email", { address: Schema.String }),
])
type AddressFor = typeof AddressFor.Type

/**
 * A new webhook or email address for an automation: the whole address, answered only this once; null when
 * the same try was sent before and nothing new was made.
 */
export class MakeAutomationHook extends AppCommand.Service<MakeAutomationHook>()(
	"kira/MakeAutomationHook",
	{
		args: { id: Id, takes: AddressFor },
		success: Schema.NullOr(Schema.String),
		error: Failure,
		invalidates: ({ id }) => [AutomationOf.entry({ id })],
	},
) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, takes }) =>
					UiRpc.wrap(
						keyed((key) =>
							takes._tag === "Email"
								? Effect.map(client.AutomationHookMake({ id, key, by: "email" }), ({ secret }) =>
										secret === null ? null : mailAddressWith(takes.address, secret),
									)
								: Effect.map(client.AutomationHookMake({ id, key, by: "webhook" }), ({ path }) =>
										path === null
											? null
											: hookAddress(takes.door, globalThis.location?.origin ?? "", path),
									),
						),
					),
		),
	)
}

/** Tries one step of a draft without a run: what the host resolved, or why not. */
export class TryAutomationStep extends AppCommand.Service<TryAutomationStep>()(
	"kira/TryAutomationStep",
	{
		args: {
			definition: Definition,
			step: Schema.String,
			samples: Schema.Record(Schema.String, Schema.Json),
		},
		success: StepTested,
		error: Failure,
	},
) {
	static readonly layer = this.toLayer(
		withClient(
			(client) =>
				({ definition, step, samples }) =>
					UiRpc.wrap(client.AutomationStepTest({ definition, step, samples })),
		),
	)
}

/** What one connection's app holds to call, as kira read it: its operations, or why not. */
export class AutomationActionsOf extends UiRpc.QueryService<AutomationActionsOf>()(
	"kira/AutomationActions",
	{ group: Api, client: KiraClient, tag: "AutomationActionsOf", staleTime: "1 minute" },
) {}

/** An automation's runs, read and changed: apart, since one pipe is typed for twenty steps at most. */
const RunsData = together(
	refreshed(AutomationRunsOf, "AutomationRunList"),
	refreshed(RunsWaitingOnMe, "AutomationRunsWaiting"),
	held(RunAutomationNow),
	held(RetryAutomationRun),
	held(StopAutomationRun),
	held(RunAutomationAgain),
	held(ReadRunInput),
	held(ReadRunOutputs),
	refreshed(AutomationRunOf, "AutomationRunGet"),
	refreshed(AutomationRunStepsOf, "AutomationRunTrace"),
)

/** Everything automations need, read and changed. */
export const AutomationsData = together(
	refreshed(AutomationsOf, "AutomationList"),
	refreshed(AutomationGlancesOf, "AutomationGlances"),
	refreshed(AutomationOf, "AutomationGet"),
	refreshed(AutomationSamplesOf, "AutomationSamples"),
	refreshed(AutomationsHereOf, "AutomationsHere"),
	refreshed(AutomationsPausedOf, "AutomationsPaused"),
	held(CreateAutomation),
	held(EditAutomation),
	held(SaveAutomationDraft),
	held(TurnOnAutomation),
	held(TurnOffAutomation),
	held(HandOverAutomation),
	held(MakeAutomationHook),
	held(PauseAutomations),
	held(TryAutomationStep),
	refreshed(AutomationActionsOf, "AutomationActionsOf"),
	refreshed(BuiltInRulesOf, "BuiltInRules"),
	held(SetBuiltInRule),
	refreshed(StaleRulesOf, "StaleRules"),
	refreshed(StaleRuleCountOf, "StaleRuleCount"),
	held(SetStaleRule),
	refreshed(SlasOf, "Slas"),
	held(KeepSla),
	held(DropSla),
	RunsData,
)
