import { cardOf } from "./Approvals.ts"
import { WHY_IT_ASKS } from "./ApprovalWords.ts"
import type { Board } from "./Board.ts"
import { nextOf, onceCronOf, ONCE_WITHIN, TASKS_MOST } from "./BotTasks.ts"
import { eventWords, filterLines } from "./BotWatches.ts"
import { isZone } from "./Cron.ts"
import { priceAsked } from "./DoorModels.ts"
import { onceAt } from "./DoorRunCore.ts"
import { Acts, decode } from "./DoorSchemas.ts"
import type { DoorCall } from "./DoorSchemas.ts"
import { titleOf } from "./HostedBotTypes.ts"
import { refusal } from "./Refused.ts"

// Words a bot leaves for itself: a schedule's, or a watch's. They come back to it on a later day as
// its person's own, when nothing says any more where they came from. So they are asked about where
// the bot may be writing down someone else's.

type AskedCall = Pick<DoorCall, "actor" | "askedAt" | "models">

/**
 * A model a bot names for an automation of its own: one that costs no more than its own. A dearer
 * one, or one with no known price, is its person's to pick, as nobody is asked about it here.
 */
export const taskModel = (
	board: Pick<Board, "hosted">,
	model: string,
	{ actor, askedAt, models }: AskedCall,
): string => {
	const own = board.hosted.get(actor.by)?.model ?? null
	if (askedAt === undefined && model !== own && priceAsked([model], own, models) !== null) {
		throw refusal(
			"NotAllowedHere",
			`${model} costs more than your own model, or its price isn't known: your person can pick it, on the automation's page.`,
		)
	}
	return model
}

/** An automation a bot asks for, read: refused where it could not be made. */
export const taskAsked = (
	board: Pick<Board, "automations" | "hosted">,
	given: typeof Acts.TaskAdd.input.Type,
	call: AskedCall,
) => {
	const { at, by } = call.actor
	const moment = given.once === undefined ? null : onceAt(given.once)
	if (moment !== null) {
		if (given.through !== undefined) {
			throw refusal("BadInput", "A one-time reminder cannot have a final day.")
		}
		if (moment <= at || moment > at + ONCE_WITHIN) {
			throw refusal("BadInput", "A task set for one time needs a time that is still to come.")
		}
		if (!isZone(given.timezone)) {
			throw refusal("BadInput", `"${given.timezone}" isn't a time zone.`)
		}
	}
	// For a reminder the cron line is only for display.
	const cron = moment === null ? given.cron.trim() : onceCronOf(moment, given.timezone)
	if (moment === null) {
		nextOf(cron, given.timezone, at)
	}
	if (board.automations.countOfBot(by) >= TASKS_MOST) {
		throw refusal("BadInput", `A bot keeps at most ${TASKS_MOST} automations.`)
	}
	const until = given.through === undefined ? "" : ` through ${given.through}`
	return {
		moment,
		cron,
		model: given.model === undefined ? undefined : taskModel(board, given.model, call),
		when: moment === null ? `on ${given.cron} in ${given.timezone}${until}` : `at ${given.once}`,
	}
}

type StandingCommand = "TaskAdd" | "TaskChange" | "WatchAdd"
export const isStandingCommand = (command: string): command is StandingCommand =>
	command === "TaskAdd" || command === "TaskChange" || command === "WatchAdd"

/** What a bot's person is asked before words it leaves itself are kept: what it asks to do, and the card's words. */
interface StandingAsked {
	readonly input: string
	readonly does: string
	readonly shown: string
}

const missed = (catchUp: boolean | undefined) =>
	catchUp === undefined ? null : catchUp ? "Runs once when kira is back" : "Skipped"

/**
 * What its person is asked before a bot keeps words for itself; undefined where there is nothing to
 * ask: no words are given, the board refuses the command, or what starts the bot marks its day as
 * outside each time (a message, a webhook and a page do; what happens in kira may not).
 */
export const standingAsked = (
	board: Pick<Board, "automations" | "hosted" | "watches">,
	command: StandingCommand,
	input: unknown,
	call: AskedCall,
	/** why it is asked, for the card */
	why: string | null,
): StandingAsked | undefined => {
	switch (command) {
		case "TaskAdd": {
			const given = decode(Acts.TaskAdd.input, input)
			const { model, when } = taskAsked(board, given, call)
			return {
				input: JSON.stringify(given),
				does: "do something on a schedule",
				shown: cardOf(
					[
						["Automation", titleOf(given.prompt)],
						["Runs", when],
						["If missed", missed(given.catchUp)],
						["Model", model],
						[WHY_IT_ASKS, why],
					],
					given.prompt,
				),
			}
		}
		case "TaskChange": {
			const given = decode(Acts.TaskChange.input, input)
			const made = board.automations.get(given.task)
			if (typeof given.model === "string") {
				taskModel(board, given.model, call)
			}
			return given.prompt === undefined || made?.madeByBot !== call.actor.by
				? undefined
				: {
						input: JSON.stringify(given),
						does: "change what it does on a schedule",
						shown: cardOf(
							[
								["Automation", made.title],
								["Runs", given.cron === undefined ? null : `on ${given.cron}`],
								["Time zone", given.timezone],
								["Last day", given.through === null ? "None" : given.through],
								["If missed", missed(given.catchUp)],
								["Model", given.model === null ? "The bot's own" : given.model],
								[
									"Paused",
									given.paused === undefined ? null : given.paused ? "Yes" : "No, it runs again",
								],
								[WHY_IT_ASKS, why],
							],
							given.prompt,
						),
					}
		}
		case "WatchAdd": {
			const given = decode(Acts.WatchAdd.input, input)
			const watch = {
				prompt: given.prompt,
				kind: "event" as const,
				...(given.event === undefined ? {} : { event: given.event }),
				...(given.filters === undefined ? {} : { filters: given.filters }),
			}
			// it starts only when all of them hold
			const only = filterLines(watch).join(", and ")
			return given.when !== "event" || board.watches.cannotWatch(watch) !== undefined
				? undefined
				: {
						input: JSON.stringify(given),
						does: "start by itself when something happens in kira",
						shown: cardOf(
							[
								["Starts when", eventWords(given.event ?? "")],
								["Only when", only === "" ? null : only],
								[WHY_IT_ASKS, why],
							],
							given.prompt,
						),
					}
		}
	}
}
