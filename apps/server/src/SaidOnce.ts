import type { AttachedItems } from "@kira/board/Attached"
import type { Board } from "@kira/board/Board"
import { waitingName } from "@kira/board/CodeWaiting"
import type { WaitingHeld } from "@kira/board/CodeWaiting"
import type { SentFiles } from "@kira/board/SentWith"
import { digestOf } from "@kira/board/HookSecret"
import type { Actor } from "@kira/board/Values"
import * as Clock from "effect/Clock"
import { SecureRandom } from "effect/crypto"
import * as Effect from "effect/Effect"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Schema from "effect/Schema"
import { Answered, askBoard } from "./Answered.ts"

// A person's message, sent again by its page after no answer came, is the message it was: the page
// gives it a name, the same each time, and it is taken once under that name, by the host and in the
// list of what waits alike.

/** The page's own name for a message. A page from before it gives none, and is taken at its word each time. */
export const SaidName = Schema.optional(
	Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100)),
)

/** The id a message waits under here: the same for the same message. */
const waitsAs = (to: string, said: string | undefined): Effect.Effect<string> =>
	said === undefined
		? Effect.map(
				Effect.provide(
					Effect.flatMap(SecureRandom.SecureRandom, (random) => random.ulid),
					SecureRandom.layerWebCrypto,
				),
				(ulid) => `wait_${ulid.toLowerCase()}`,
			)
		: Effect.map(digestOf(`${to} ${said}`), (digest) => `wait_${digest.slice(0, 32)}`)

interface ToQueue {
	readonly text: string
	readonly held?: WaitingHeld | undefined
	readonly attached?: typeof SentFiles.Type | undefined
	readonly read?: typeof AttachedItems.Type | undefined
}

/** Remember the queue's acceptance even after the owner edits or withdraws the message. */
export const saidOnce = (board: Board, session: string, said: string | undefined) =>
	Effect.gen(function* () {
		const id = yield* waitsAs(session, said)
		const queued = () => HttpServerResponse.jsonUnsafe({ queued: id }, { status: 202 })
		const wasQueued = () => said !== undefined && board.deliveries.taken("message-queued", id)
		const name = said === undefined ? undefined : waitingName(id)
		const begin = (awaitingAnswer: boolean) =>
			Effect.gen(function* () {
				// A lost reply can mean the agent has already asked another question. Record the first
				// attempt before contacting the host, including when there was no question yet.
				if (name !== undefined) {
					const at = yield* Clock.currentTimeMillis
					if (!board.deliveries.taken("message-attempt", name)) {
						board.deliveries.keep("message-attempt", name, at)
					} else if (awaitingAnswer) {
						return yield* new Answered({
							status: 409,
							message:
								"This may already have been sent. Check the conversation and answer what the agent asks.",
						})
					}
				}
			})
		return {
			name,
			begin,
			queued: wasQueued() ? queued() : undefined,
			queue: (actor: Actor, message: ToQueue) =>
				askBoard(() =>
					board.atomically(() => {
						if (wasQueued()) {
							return queued()
						}
						if (!board.codeWaiting.list(session, actor).some((each) => each.id === id)) {
							board.codeWaiting.add({ ...message, session, id }, actor)
						}
						if (said !== undefined) {
							board.deliveries.keep("message-queued", id, actor.at)
						}
						return queued()
					}),
				),
		}
	})
