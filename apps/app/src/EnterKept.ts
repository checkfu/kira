import { Effect, Schema } from "effect"
import { AppCommand } from "./AppCommand.ts"
import { Kept } from "./Kept.ts"
import type { KeptValue } from "./Kept.ts"

// What Enter does with a message written while an agent works, kept by this browser: steer the
// turn it is in (the default), or wait for it to end. The other is Cmd/Ctrl+Enter, and a button.

/** What a message written while an agent works does: it steers the turn, or waits for it. */
export const WhileRunning = Schema.Literals(["steer", "queue"])
export type WhileRunning = typeof WhileRunning.Type

/** What the other key does, and the press that swaps the two: said under the box while an agent works. */
export const enterWords = (
	enter: WhileRunning,
): { readonly other: string; readonly swap: string } =>
	enter === "steer"
		? { other: "Cmd or Ctrl+Enter queues it", swap: "Enter queues instead" }
		: { other: "Cmd or Ctrl+Enter steers it", swap: "Enter steers instead" }

const ENTER: KeptValue<WhileRunning, WhileRunning> = {
	key: "code-enter",
	where: "browser",
	as: WhileRunning,
	otherwise: "steer",
}

/** Reads what Enter does: what this person chose, or steering when they never did. */
export class ReadEnter extends AppCommand.Service<ReadEnter>()("code/ReadEnter", {
	args: {},
	success: WhileRunning,
}) {
	static readonly layer = this.toLayer(
		Effect.map(Effect.service(Kept), (kept) => () => kept.read(ENTER)),
	)
}

/** Keeps what Enter does for this person's next sessions. */
export class KeepEnter extends AppCommand.Service<KeepEnter>()("code/KeepEnter", {
	args: { enter: WhileRunning },
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(Kept),
			(kept) =>
				({ enter }) =>
					kept.keep(ENTER, enter),
		),
	)
}
