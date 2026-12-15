import { Command } from "effect/ui"
import { Effect, Schema } from "effect"

// What Enter does with a message written while an agent works, kept by this browser: steer the
// turn it is in (the default), or wait for it to end. The other is Cmd/Ctrl+Enter, and a button.
// A browser that refuses storage just keeps the default, and the choice holds on its page.

const KEY = "code-enter"

/** What a message written while an agent works does: it steers the turn, or waits for it. */
export const WhileRunning = Schema.Literals(["steer", "queue"])
export type WhileRunning = typeof WhileRunning.Type

const decode = Schema.decodeUnknownOption(WhileRunning)

/** What Enter does: what this person chose, or steering when they never did. */
export const enterKept = (): WhileRunning => {
	try {
		const read = decode(localStorage.getItem(KEY))
		return read._tag === "Some" ? read.value : "steer"
	} catch {
		return "steer"
	}
}

/** Keeps what Enter does for this person's next sessions. */
export const KeepEnter = Command.make(
	"code/KeepEnter",
	{ args: { enter: WhileRunning } },
	({ enter }) =>
		Effect.sync(() => {
			try {
				localStorage.setItem(KEY, enter)
			} catch {
				// private browsing: the choice holds on this page
			}
		}),
)
