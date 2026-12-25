import * as Effect from "effect/Effect"

/** What the board says of someone who asks for something on a machine: which one, or why not. */
export type Leave =
	| { readonly ok: true; readonly machine: string }
	| { readonly ok: false; readonly status: number; readonly error: string }

/** Whether a machine's data line is up, came up as it was waited for, or can't: its connector may be too old for one. */
export type LineReached = "up" | "came" | "away" | "old"

/** Has a machine's data line up (Machine.ts). */
export type ReachLine = (machine: string) => Effect.Effect<LineReached>

/**
 * Whose leave opens something on a machine's data line, with the line up. The machine's object checks
 * nobody and waits for nothing, so both are seen to here, before it is asked to open anything.
 */
export const onItsLine = (may: Effect.Effect<Leave>, reach: ReachLine): Effect.Effect<Leave> =>
	Effect.gen(function* () {
		const first = yield* may
		if (!first.ok) {
			return first
		}
		const line = yield* reach(first.machine)
		if (line === "away") {
			return { ok: false, status: 503, error: "This machine can't be reached." } satisfies Leave
		}
		if (line === "old") {
			return {
				ok: false,
				status: 409,
				error: "The connector on this machine is too old for this. Update it there.",
			} satisfies Leave
		}
		// what gave them leave may have ended while the line was waited for
		return line === "came" ? yield* may : first
	})
