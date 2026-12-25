import { waitingName } from "@kira/board/CodeWaiting"
import { digestOf } from "@kira/board/HookSecret"
import { SecureRandom } from "effect/crypto"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"

// A person's message, sent again by its page after no answer came, is the message it was: the page
// gives it a name, the same each time, and it is taken once under that name, by the host and in the
// list of what waits alike.

/** The page's own name for a message. A page from before it gives none, and is taken at its word each time. */
export const SaidName = Schema.optional(
	Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100)),
)

/** The id a message waits under here: the same for the same message. */
export const waitsAs = (to: string, said: string | undefined): Effect.Effect<string> =>
	said === undefined
		? Effect.map(
				Effect.provide(
					Effect.flatMap(SecureRandom.SecureRandom, (random) => random.ulid),
					SecureRandom.layerWebCrypto,
				),
				(ulid) => `wait_${ulid.toLowerCase()}`,
			)
		: Effect.map(digestOf(`${to} ${said}`), (digest) => `wait_${digest.slice(0, 32)}`)

/**
 * The name the host takes a message of a conversation once under. The one it would wait under goes
 * to the host by too: sent at once, and again to wait its turn as its agent works on it already, it
 * is still one message.
 */
export const saidOnce = (to: string, said: string | undefined): Effect.Effect<string | undefined> =>
	said === undefined ? Effect.succeed(undefined) : Effect.map(waitsAs(to, said), waitingName)
