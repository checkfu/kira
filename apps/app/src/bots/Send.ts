import { NOT_WHILE_ASKING, NOT_WHILE_WORKING } from "@kira/board/MachineWords"
import { Schema } from "effect"
import { accepted, pending, refused } from "../ui/uicontext/components/domain/Outcome.ts"
import type { Outcome } from "../ui/uicontext/components/domain/Outcome.ts"

// What a person sent to a bot from a composer, one state at a time. The composer keeps what was
// written, and its files, until the send is answered: taken, or not, with why. A send that failed
// leaves the words in the box to send again.

/**
 * - Idle: nothing sent from here yet.
 * - Pending: one is on its way, named by the composer's request.
 * - Refused: it did not go, with why; the composer still holds it.
 * - Accepted: it went; the composer empties.
 */
export const Send = Schema.Union([
	Schema.TaggedStruct("Idle", {}),
	Schema.TaggedStruct("Pending", { request: Schema.String }),
	Schema.TaggedStruct("Refused", { request: Schema.String, reason: Schema.String }),
	Schema.TaggedStruct("Accepted", { request: Schema.String }),
])
export type Send = typeof Send.Type

export const NOT_SENT: Send = { _tag: "Idle" }

/** A message that did not reach kira: said of the message, not of "a change". */
export const MESSAGE_NOT_SENT = "Your message wasn't sent. Check your connection and try again."

/** Why a message did not go: the board's own words when it refused, else that it was not sent. */
export const notSentWords = (failure: { readonly _tag: string; readonly message?: unknown }) =>
	failure._tag === "Refused" && typeof failure.message === "string"
		? failure.message
		: MESSAGE_NOT_SENT

/** How a send ended: it went, or it did not, with why. */
export const sendEnded = (request: string, error: string | null): Send =>
	error === null ? { _tag: "Accepted", request } : { _tag: "Refused", request, reason: error }

/** Whether a send was refused for how its bot stood, and the bot stands so no more. */
export const refusalIsOver = (
	send: Send,
	bot: { readonly waiting: boolean; readonly working: boolean },
): boolean =>
	send._tag === "Refused" &&
	((send.reason === NOT_WHILE_ASKING && !bot.waiting) ||
		(send.reason === NOT_WHILE_WORKING && !bot.working))

/** What the composer is shown of its request: nothing asked, on its way, refused with why, or done. */
export const sendOutcome = (send: Send): Outcome | null => {
	switch (send._tag) {
		case "Idle": {
			return null
		}
		case "Pending": {
			return pending(send.request)
		}
		case "Refused": {
			return refused(send.request, send.reason)
		}
		case "Accepted": {
			return accepted(send.request)
		}
	}
}
