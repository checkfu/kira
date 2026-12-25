import { keepWith, noteOf } from "./SentWith.ts"
import { shortModel } from "./CarryOn.ts"
import { SEND_GIVE_UP, runIdOf, runMessage } from "./ConversationRuns.ts"
import { shortOf, timeOf } from "./BotTasks.ts"
import { any, rows } from "./Sql.ts"
import { Schema } from "effect"
import { Definition } from "./AutomationDefinition.ts"
import { MACHINE_AWAY_MOST } from "./BotMachines.ts"
import type { BotMachines } from "./BotMachines.ts"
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
	/** Which bots run on their person's machine (BotMachines.ts). */
	machines: Pick<BotMachines, "engine" | "cannot" | "begin">,
) => {
	/**
	 * Whether a chat step may run on its person's machine: the clock itself started the run, and its
	 * words are their own, whole: the first step, with nothing filled in, of a version they or that bot
	 * of theirs wrote with nothing from outside. Any member may press Run now, Run again and Retry,
	 * change what a run is given and start one from an automation of their own, so none of those
	 * reaches the machine, whoever pressed.
	 */
	const ownWords = (
		run: { readonly id: string; readonly forPerson: string; readonly outside: boolean },
		step: { readonly name: string; readonly bot: string },
	): boolean =>
		!run.outside &&
		rows(
			sql,
			Schema.Struct({ definition: Schema.fromJsonString(Definition) }),
			`SELECT v.definition FROM automation_runs r
			JOIN automation_versions v ON v.automation = r.automation AND v.number = r.version
			WHERE r.id = ? AND v.outside = 0 AND v.by IN (?, ?)
				AND json_extract(r.cause, '$.kind') = 'schedule' AND r.had_from IS NULL
				AND r.input IS NULL AND r.dry = 0 AND r.only_step IS NULL`,
			run.id,
			run.forPerson,
			step.bot,
		).some(({ definition: { start, steps } }) => {
			const asked = steps[step.name]
			return start === step.name && asked?.kind === "chat" && !asked.prompt.includes("{{")
		})
	/**
	 * Where a bot's one conversation with a person is; none while they have none, and over where its
	 * agent on their machine ended: that one takes nothing more, until its person resets it.
	 */
	const mainOf = (bot: string, person: string): "machine" | "over" | "service" | "none" => {
		const [main] = rows(
			sql,
			Schema.Struct({ main: Schema.Literals(["machine", "over", "service"]) }),
			`SELECT CASE WHEN machine IS NULL THEN 'service' WHEN state IS 'ended' THEN 'over' ELSE 'machine' END AS main
			FROM code_sessions WHERE bot = ? AND owner = ? AND main = 1`,
			bot,
			person,
		)
		return main?.main ?? "none"
	}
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
			// one that names a model names one of the agent service's: it runs there, on that
			const own = step.model === null && ownWords(run, step)
			const main = mainOf(step.bot, run.forPerson)
			// words that are not their own never go into a conversation on their machine; nor is there one
			// to go to before they began it: each has a chat of its own then
			const alone =
				step.runsIn === "local" ||
				main === "over" ||
				(main === "machine" && !own) ||
				(main === "none" && own && machines.engine(step.bot) !== null)
			const there = own && (alone ? machines.engine(step.bot) !== null : main === "machine")
			const cannot = there ? machines.cannot(step.bot, run.forPerson) : null
			if (cannot !== null) {
				conversations.skipped(
					{
						id,
						source: "automation",
						sourceId: run.automation,
						bot: step.bot,
						person: run.forPerson,
						slot: at,
						title,
					},
					cannot,
					at,
				)
				return id
			}
			if (alone) {
				// a chat of its own for this visit of the step: one, made once, that the tending starts
				// (a second visit is another chat, not the first one again, whose run is over)
				const chat = `chat_${shortOf(`kira-chat-${run.id}-${step.name}-${step.visit}`)}a`
				if (!any(sql, "SELECT 1 FROM code_sessions WHERE id = ?", chat)) {
					sql.run(
						`INSERT INTO code_sessions (id, bot, owner, title, prompt, harness, model, woken_at, created_at, updated_at, personal)
						VALUES (?1, ?2, ?3, ?4, ?5, 'pi', ?6, ?7, ?8, ?9, ?3 = (SELECT b.owner FROM bots b WHERE b.id = ?2))`,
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
					if (there) {
						machines.begin(chat, step.bot, run.forPerson)
					}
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
					origin: there ? { ...origin, own: true } : origin,
					bot: step.bot,
					person: run.forPerson,
					slot: at,
					// a machine is waited for longer: it may be asleep
					patience: there ? MACHINE_AWAY_MOST : SEND_GIVE_UP,
					title,
					text: runMessage(
						"automation",
						// any member may rename it, and their words don't go to the machine
						there ? "On its schedule" : title,
						timeOf(at, zone),
						step.prompt,
					),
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
