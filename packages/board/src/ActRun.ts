import { Result } from "effect"
import type { Schema } from "effect"
import { actOf } from "./AutomationActs.ts"
import type { Automations } from "./Automations.ts"
import type { Board } from "./Board.ts"
import { answering } from "./Door.ts"
import type { Door } from "./Door.ts"
import { rowInputRead } from "./RowSteps.ts"

// One act step done, whoever drives the run: the agent service reaching the door by a request
// (apps/server's route), or kira running the run itself. The one place a step's command is run, so
// the door's gate and holds, the outside mark, the chain and the change key are the same for both.

type Acting = NonNullable<ReturnType<Automations["actingFor"]>>

/** What came of a step's command: its answer, a wait for a person's yes, or a refusal in words. */
export type Acted =
	| { readonly _tag: "Done"; readonly answer: unknown }
	| { readonly _tag: "Held"; readonly words: string }
	| { readonly _tag: "Refused"; readonly refused: string; readonly reason: string }

/**
 * Runs an act step's command for a run that is going: the version's bot acting for the run's person,
 * marked outside when the run came from outside (only a mark: nothing is refused for it), a run it
 * starts chained to this one, and `key` as the change key so a retry does it once. `input` is the
 * step's own input with what it fills in put in. A command held for a person's yes is `Held`: it
 * runs when they answer, so the step goes on and says why the change is not there yet.
 */
export const acted = (
	board: Board,
	door: Door,
	run: string,
	acting: Acting,
	input: Schema.Json,
	key: string,
	at: number,
	/** makes the ids of what the command creates: new for each call */
	seed: string,
): Acted => {
	const command = actOf(acting.command)
	if (command === undefined) {
		return {
			_tag: "Refused",
			refused: "BadInput",
			reason: `${acting.command} is not something an automation can do.`,
		}
	}
	const made = answering(() => {
		const admitted = board.bots.admit(
			acting.person,
			acting.bot === "" ? null : acting.bot,
			"mcp",
			at,
		)
		return {
			// a run started from outside (a webhook, a form, a stranger's words) marks what it writes as
			// from outside, as a bot that has read outside words does; what it changes is said to be this
			// run's either way
			actor: { ...admitted, run, ...(acting.outside ? { outside: true } : {}) },
			inRun: run,
			link: (where: string) => where,
			newId: (type: string) => `${type}_${seed}`,
		}
	})
	if (Result.isFailure(made)) {
		return { _tag: "Refused", refused: made.failure.refused, reason: made.failure.reason }
	}
	// what a run fills in is text: a row's cells are read as their columns take them
	const read = rowInputRead(board.tables, command, input)
	const done = answering(() => door.act({ command, input: read, key }, made.success))
	if (Result.isFailure(done)) {
		return done.failure.refused === "NeedsApproval"
			? {
					_tag: "Held",
					words: `Waiting for a person's yes in their inbox, then it runs. ${done.failure.reason}`,
				}
			: { _tag: "Refused", refused: done.failure.refused, reason: done.failure.reason }
	}
	return { _tag: "Done", answer: done.success }
}
