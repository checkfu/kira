export {
	CONDITIONS_MOST,
	Definition,
	ERROR_LIMIT,
	EVENT_TEXT_MOST,
	EventCondition,
	EventValue,
	EventWhen,
	FILTERED,
	LOOP_MOST,
	NO_APPS,
	NO_BOT,
	Policies,
	Policy,
	Problem,
	Retries,
	STEPS_MOST,
	STEPS_RUN,
	Step,
	StepId,
	Trigger,
	TriggerKind,
	WAIT_MOST,
	allConditionsOf,
	an,
	conditionsOf,
	filteredAt,
	holds,
	holdsAll,
	outwardOf,
	problemsOf,
	startingPolicies,
	startsNothing,
	startsOn,
} from "./AutomationDefinition.ts"
export type { Checking, EventRow, StepKind } from "./AutomationDefinition.ts"
export { NODES_MOST } from "./AutomationGraphRules.ts"
export { automationNodeCountOf } from "./AutomationGraph.ts"
export const NODES_MOST_NEAR = 24
export {
	AGAIN,
	Admitted,
	AutomationRun,
	BODY_SAME_WITHIN,
	Backlog,
	CHAIN_MOST,
	Cause,
	Delivery,
	DryStep,
	EVENT_FIELDS,
	EndedHow,
	HOOK_OVERLAP,
	QUEUE_EVERY,
	RETRY,
	RunListed,
	RunRead,
	STEP_HELD,
	STOPS_AFTER,
	StartedWith,
	TRIGGER_KEPT,
	TRY_KEPT,
	TraceStep,
	TriggerKept,
	automationRunType,
	isGoing,
	runLifeOf,
	upTo,
} from "./AutomationRunTypes.ts"
export type {
	Happened,
	Pause,
	Resumes,
	RunLife,
	Traced,
	Trigger_,
	Work,
} from "./AutomationRunTypes.ts"

export * from "./AutomationRecord.ts"
import { makeAutomationsCore } from "./AutomationsCore.ts"
import { automationsDefinitions } from "./AutomationsDefinitions.ts"
import { automationsAdmitting } from "./AutomationsAdmitting.ts"
import { automationsRuns } from "./AutomationsRuns.ts"
import { automationsHosting } from "./AutomationsHosting.ts"
import type { Approvals } from "./Approvals.ts"
import type { CannotRun } from "./Bots.ts"
import type { NewMessage } from "./Messages.ts"
import type { Notices } from "./Notices.ts"
import type { Records } from "./Records.ts"
import type { Sql } from "./Sql.ts"
import type { Actor } from "./Values.ts"
import type { Whose } from "./AutomationRecord.ts"

export const makeAutomations = (
	sql: Sql,
	records: Records,
	approvals: Approvals,
	notices: Pick<Notices, "fromAutomation" | "automationPast" | "waitingPast">,
	botCannot: (bot: string) => { readonly why: CannotRun; readonly name: string } | null,
	whose: Whose,
	messages: {
		readonly post: (message: NewMessage, actor: Actor, key: string) => void
	},
) => {
	const core = makeAutomationsCore(sql, records, approvals, notices, botCannot, whose, messages)
	return {
		...automationsDefinitions(core),
		...automationsAdmitting(core),
		...automationsRuns(core),
		...automationsHosting(core),
	}
}
export type Automations = ReturnType<typeof makeAutomations>
