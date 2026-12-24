import type { Board } from "@kira/board/Board"
import { runIn } from "@kira/board/CodeSessions"
import type { LeewayWhileGoing } from "@kira/board/CodeSessions"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import type { Checkfu } from "./Checkfu.ts"
import { AFTER_A_YES } from "./CheckfuTools.ts"
import { faultOf } from "./HostWhy.ts"

// How much a session may do by itself, changed while it goes. The host takes a new list of tools only
// between turns, so a change made in one is kept (`nextLeeway`) and made as it ends, before anything
// that waits is sent: no turn begins with more than its person said.

/** What the agent is told of it, as context for its next turn. */
const TOLD: Readonly<Record<LeewayWhileGoing, string>> = {
	works:
		"Your person changed how you work: you may now run commands and change files without asking first.",
	asks_first:
		"Your person changed how you work: each command and file change now waits for their yes before it runs.",
	plans_first: `Your person changed how you work: plan first. You can now only read and search. Explore what you need, then call propose_plan with your plan and wait for the answer. ${AFTER_A_YES}`,
}

/** Whether a session stands as its person last said: true also where there was nothing to change. */
export const settleLeeway = (
	board: Board,
	checkfu: Pick<Checkfu, "allow" | "tellContext">,
	id: string,
): Effect.Effect<boolean> =>
	Effect.gen(function* () {
		const session = board.code.get(id)
		const next = session?.nextLeeway ?? null
		const run = session === undefined ? null : runIn(session.life)
		if (next === null || run === null) {
			return true
		}
		yield* checkfu.allow(run, {
			mode: next === "plans_first" ? "plans_first" : "works",
			asks: next === "asks_first" ? "commands_and_files" : "never",
		})
		const at = yield* Clock.currentTimeMillis
		board.code.moved(id, next, at)
		// the tools hold whether or not the agent was told of them
		yield* Effect.ignore(checkfu.tellContext(run, TOLD[next], `kira-leeway-${id}-${at}`))
		return true
	}).pipe(
		Effect.catch((error) =>
			Effect.as(
				Effect.logWarning("Code: how much a session may do was not changed yet", {
					session: id,
					...faultOf(error),
				}),
				false,
			),
		),
	)
