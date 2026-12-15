import type { Delivery } from "@kira/board/Automations"
import type { Board } from "@kira/board/Board"
import { AUTOMATION_HOOK_MOST, digestOf, mailSecretIn } from "@kira/board/HookSecret"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"

/**
 * An email to an automation: the workspace's mail address with `+<secret>` before its @. The mail worker (KiraMail.ts)
 * reads the message (MailRead.ts) into the few words a run is given, and the workspace admits it: only an address
 * that is an automation's own starts a run, marked outside, and the same message sent again starts
 * none. A sender is who the message says it is from, which anyone can write: steps that act on it
 * ask for a person's yes as they do for anything from outside.
 */

/** What a run started by an email is given: `{{trigger.body.subject}}` and the rest, by these names. */
export const MailWords = Schema.Struct({
	from: Schema.String,
	name: Schema.String,
	subject: Schema.String,
	text: Schema.String,
	/** the names of what was attached; the files themselves are not kept */
	attachments: Schema.Array(Schema.String),
})
export type MailWords = typeof MailWords.Type

/** One email, as the mail worker hands it over. */
export interface Mail {
	/** the address it was delivered to */
	readonly to: string
	/** its Message-ID, when it has one */
	readonly id: string | null
	readonly words: MailWords
}

/** What became of one: taken, or why it is sent back, in words for its sender's mail program. */
export type MailAnswer =
	| { readonly _tag: "Taken" }
	| { readonly _tag: "Returned"; readonly why: string }

/** The one answer for an address that is wrong, retired, off, or not there: none says which. */
export const NO_SUCH_ADDRESS: MailAnswer = { _tag: "Returned", why: "There is no such address." }
export const TOO_LONG: MailAnswer = { _tag: "Returned", why: "That email is too long." }

/**
 * Whether an address is an automation's, asked before a message is read: the address's secret is
 * its own, on, and its automation started by email. Records nothing.
 */
export const makeAutomationKnows =
	(board: Board) =>
	(to: string): Effect.Effect<boolean> =>
		Effect.gen(function* () {
			const secret = mailSecretIn(to)
			if (secret === undefined) {
				return false
			}
			const at = yield* Clock.currentTimeMillis
			return board.automations.mailedTo(yield* digestOf(secret), at) !== undefined
		})

/** Starts the run an email is for, once, or says why it is sent back. */
export const makeAutomationMail =
	(board: Board) =>
	(mail: Mail): Effect.Effect<MailAnswer> =>
		Effect.gen(function* () {
			const secret = mailSecretIn(mail.to)
			if (secret === undefined) {
				return NO_SUCH_ADDRESS
			}
			const at = yield* Clock.currentTimeMillis
			const id = board.automations.mailedTo(yield* digestOf(secret), at)
			if (id === undefined) {
				return NO_SUCH_ADDRESS
			}
			const input = JSON.stringify(mail.words)
			if (new TextEncoder().encode(input).byteLength > AUTOMATION_HOOK_MOST) {
				return TOO_LONG
			}
			// a sender's id may be any length: its digest is kept, as a body's is
			const delivery: Delivery =
				mail.id === null
					? { _tag: "Carried", digest: yield* digestOf(input) }
					: { _tag: "Named", key: yield* digestOf(mail.id) }
			const admitted = board.automations.mailed(id, delivery, input, at)
			return admitted.outcome === "off" ? NO_SUCH_ADDRESS : { _tag: "Taken" }
		})
