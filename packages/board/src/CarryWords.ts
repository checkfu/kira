import * as Schema from "effect/Schema"
import { TerminalAddress } from "./MachineWords.ts"

/**
 * Carrying on a session on a machine where its agent left it: in the words kira and the machine share.
 * A session's terminal ends with its agent, and after a restart of the computer a bare shell may stand
 * in its place; its worktree stays. Its owner may have its tool started there again, in the same session.
 *
 * Schemas only, like MachineWords.ts.
 */

/** The most its owner writes to an agent that starts fresh, in characters. */
export const FRESH_MOST = 20_000

/** Which way: the tool takes up its last conversation there, or begins a new one, told this or nothing. */
export const CarryHow = Schema.Union([
	Schema.TaggedStruct("Continue", {}),
	Schema.TaggedStruct("Fresh", {
		prompt: Schema.NullOr(
			Schema.String.check(
				Schema.isMaxLength(FRESH_MOST),
				Schema.makeFilter((text: string) => text.trim() !== "" && !text.includes("\0")),
			),
		),
	}),
])
export type CarryHow = typeof CarryHow.Type

/** What its owner asks for, under an id of its own, so a press sent twice is one. */
export const CarryWanted = Schema.Struct({ id: Schema.String, how: CarryHow })
export type CarryWanted = typeof CarryWanted.Type

/**
 * Why it was not carried on: its worktree is not there any more, and none is made in its place; its
 * agent is running there after all; its coding tool is not on the machine; or something else.
 */
export const CarryFailed = Schema.Literals([
	"worktree_missing",
	"agent_there",
	"tool_missing",
	"other",
])
export type CarryFailed = typeof CarryFailed.Type

/** What its machine says came of it: the terminal the session is in now, or why it is as it was. */
export const CarryOutcome = Schema.Union([
	Schema.TaggedStruct("Started", { terminal: TerminalAddress }),
	Schema.TaggedStruct("Failed", { why: CarryFailed }),
])
export type CarryOutcome = typeof CarryOutcome.Type

/** How an ask stands, as it is kept. */
export const CarryState = Schema.Union([
	Schema.TaggedStruct("Asked", { ...CarryWanted.fields }),
	Schema.TaggedStruct("Failed", { why: CarryFailed }),
])
export type CarryState = typeof CarryState.Type

/** How it stands, as a page is answered. */
export const CarryShown = Schema.Struct({
	/** why it may be carried on now: its terminal is over, or its agent is gone from it; null when not */
	offered: Schema.NullOr(Schema.Literals(["ended", "agent_lost"])),
	/** its owner asked, and its machine has not said what came of it */
	asked: Schema.Boolean,
	failed: Schema.NullOr(CarryFailed),
	/** whether the reader is who may ask: the owner of the machine */
	yours: Schema.Boolean,
})
export type CarryShown = typeof CarryShown.Type
