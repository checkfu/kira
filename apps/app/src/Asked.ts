import { Schema } from "effect"

// What a screen last asked of the board, one state at a time. A screen that sends one thing
// and waits (make a channel, join, connect a tool) holds this in place of a `busy` flag beside
// an `error`: an ask on its way has no failure, and a failure is of an ask that is over.

/**
 * - Idle: nothing asked, or the last ask happened and had nothing to say.
 * - Busy: an ask is on its way; the screen holds what would send another.
 * - Failed: the last ask did not happen, with why.
 */
export const Asked = Schema.Union([
	Schema.TaggedStruct("Idle", {}),
	Schema.TaggedStruct("Busy", {}),
	Schema.TaggedStruct("Failed", { text: Schema.String }),
])
export type Asked = typeof Asked.Type

/** The same, for a screen whose asks can come back with something to say ("Queued run 4."). */
export const AskedSaid = Schema.Union([
	...Asked.members,
	Schema.TaggedStruct("Said", { text: Schema.String }),
])
export type AskedSaid = typeof AskedSaid.Type

export const IDLE: Asked = { _tag: "Idle" }
export const BUSY: Asked = { _tag: "Busy" }

/** How an ask that says nothing when it works ended: done, or not, with why. */
export const ended = (error: string | null): Asked =>
	error === null ? IDLE : { _tag: "Failed", text: error }

/** An ask is on its way. */
export const isBusy = (asked: AskedSaid): boolean => asked._tag === "Busy"

/** Why the last ask did not happen; null when it did, or none was made, or one is on its way. */
export const failureOf = (asked: AskedSaid): string | null =>
	asked._tag === "Failed" ? asked.text : null

/**
 * Takes down a failure, and nothing else: what a screen does when its person turns to something
 * else (types again, opens or shuts a form). An ask on its way stays on its way.
 */
export const withoutFailure = <A extends AskedSaid>(asked: A): A | Asked =>
	asked._tag === "Failed" ? IDLE : asked

/**
 * What history keeps of an ask (a component's `restore`): Back and a reload bring the screen back
 * but not the request that was out, so one on its way comes back as nothing asked.
 */
export const askedAtRest = <A extends AskedSaid>(asked: A): A | Asked =>
	asked._tag === "Busy" ? IDLE : asked
