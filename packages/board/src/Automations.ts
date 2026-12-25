import { keepWith, noteOf } from "./SentWith.ts"
import { shortModel } from "./CarryOn.ts"
import { SEND_GIVE_UP, runIdOf, runMessage } from "./ConversationRuns.ts"
import { shortOf, timeOf } from "./BotTasks.ts"
import { any } from "./Sql.ts"
import type { ConversationRuns } from "./ConversationRuns.ts"
export {
	CONDITIONS_MOST,
	Definition,
	ERROR_LIMIT,
	EVENT_TEXT_MOST,
	EventCondition,
	EventValue,
	EventWhen,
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
	PauseShown,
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
	WorkLife,
	automationRunType,
	RunFrom,
	isGoing,
	retryOf,
	runLifeOf,
	stoppedFor,
	upTo,
	workLifeOf,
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
	/** The runs of tasks, watches and automation chat steps in people's conversations. */
	conversations: ConversationRuns,
) => {
	const core = makeAutomationsCore(sql, records, approvals, notices, botCannot, whose, messages)
	const { existing } = core
	return {
		...automationsDefinitions(core),
		...automationsAdmitting(core),
		...automationsRuns(core),
		...automationsHosting(core),

		/**
		 * A chat step's word goes to its bot: queued into the bot's conversation with the person the
		 * run is for, or, for a chat of its own, a chat made for this run that the tending starts as
		 * it starts any chat. Answers the conversation run's id, which the run holds and waits on.
		 */
		chatOfStep: (
			run: {
				readonly id: string
				readonly automation: string
				readonly number: number
				readonly forPerson: string
				/** whether the run was started by words from outside the team: they stay marked so */
				readonly outside: boolean
			},
			/** the chat step as the run holds it: where it is in the flow, and what it asks */
			step: {
				readonly name: string
				readonly visit: number
				readonly prompt: string
				readonly bot: string
				readonly runsIn: "chat" | "local"
				/** what a chat of its own runs on; null for its bot's model */
				readonly model: string | null
			},
			/** the time zone the message's moment is named in */
			zone: string,
			at: number,
		): string => {
			const origin = {
				run: run.id,
				automation: run.automation,
				number: run.number,
				step: step.name,
				visit: step.visit,
			}
			const title = existing(run.automation).title
			const id = runIdOf("automation", `${run.id}:${step.name}:${step.visit}`, at)
			if (step.runsIn === "local") {
				// a chat of its own for this visit of the step: one, made once, that the tending starts
				// (a second visit is another chat, not the first one again, whose run is over)
				const chat = `chat_${shortOf(`kira-chat-${run.id}-${step.name}-${step.visit}`)}a`
				if (!any(sql, "SELECT 1 FROM code_sessions WHERE id = ?", chat)) {
					sql.run(
						`INSERT INTO code_sessions (id, bot, owner, title, prompt, harness, model, woken_at, created_at, updated_at)
						VALUES (?, ?, ?, ?, ?, 'pi', ?, ?, ?, ?)`,
						chat,
						step.bot,
						run.forPerson,
						title,
						step.prompt,
						step.model,
						at,
						at,
						at,
					)
					keepWith(sql, chat, {
						kira: noteOf(
							"automation",
							`Automation: ${title}${step.model === null ? "" : `, on ${shortModel(step.model)}`}`,
						),
					})
					conversations.tried(
						{
							id,
							source: "automation",
							sourceId: run.automation,
							origin,
							bot: step.bot,
							person: run.forPerson,
							title,
							chat,
							outside: run.outside,
						},
						at,
					)
				}
				return id
			}
			conversations.queue(
				{
					id,
					source: "automation",
					sourceId: run.automation,
					origin,
					bot: step.bot,
					person: run.forPerson,
					slot: at,
					patience: SEND_GIVE_UP,
					title,
					text: runMessage("automation", title, timeOf(at, zone), step.prompt),
					// the automation's words are its person's own only while the run is: a webhook or
					// an email that started it holds words from outside, and stays marked so
					outside: run.outside,
				},
				at,
			)
			return id
		},
	}
}
export type Automations = ReturnType<typeof makeAutomations>
