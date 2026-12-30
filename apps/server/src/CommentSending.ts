import type { Board } from "@kira/board/Board"
import { COMMENTS_A_SESSION } from "@kira/board/CodeComments"
import { PULL_COMMENTS_SHOWN } from "@kira/board/PullComments"
import type { SentWith } from "@kira/board/SentWith"
import type { Actor } from "@kira/board/Values"
import { Clock, Effect, Schema } from "effect"
import { SecureRandom } from "effect/crypto"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import { Answered, askBoard } from "./Answered.ts"
import { personsPress } from "./PullMerging.ts"
import { hostSaid } from "./Checkfu.ts"
import type { CheckfuError } from "./Checkfu.ts"

// Comments on a session's changes, sent to its agent as a message: the same for a session on the
// agents' host and one on a person's machine, which differ only in how something is said to them.

/**
 * What pressing Send sends: the comments its page shows. Or, with `settle`, its owner's own word on
 * the ones sent without word that they arrived: they looked, and they did or did not.
 */
const CommentsRequest = Schema.Struct({
	reviewed: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
	ids: Schema.Array(Schema.String).check(Schema.isMaxLength(COMMENTS_A_SESSION)),
	settle: Schema.optional(Schema.Literals(["arrived", "not_arrived"])),
})

/**
 * What became of saying a batch: the agent has it; it was turned away, so nothing of it arrived; or
 * nobody knows. The last two with why.
 */
type BatchSaid<E> =
	| { readonly _tag: "Taken" }
	| { readonly _tag: "TurnedAway"; readonly failed: E }
	| { readonly _tag: "NotKnown"; readonly failed: E }

/**
 * The host answered that it did not take a message: nothing of it arrived. Any other failure (it did
 * not answer in time, it fell over, it was already taking the same one) leaves that unknown.
 */
export const turnedAway = (failed: CheckfuError): boolean =>
	hostSaid(failed)._tag === "AwaitsAction" ||
	(failed.status >= 400 && failed.status < 500 && ![408, 409].includes(failed.status))

/**
 * Sends comments as one message (as several, where they are longer than one may be). They are marked
 * sent only once the agent has them. A message whose end is not known keeps its name, and is sent
 * again under it first: whoever takes it takes one name once.
 */
export const sendComments = <E, R>(
	board: Board,
	session: string,
	say: (text: string, name: string, sent: SentWith) => Effect.Effect<BatchSaid<E>, never, R>,
) =>
	Effect.gen(function* () {
		const request = yield* HttpServerRequest
		const { ids, settle, reviewed } = yield* Effect.mapError(
			Effect.flatMap(request.json, Schema.decodeUnknownEffect(CommentsRequest)),
			() => new Answered({ status: 400, message: "Say which comments to send" }),
		)
		if (settle !== undefined) {
			const at = yield* Clock.currentTimeMillis
			yield* askBoard(() => board.codeComments.settle(session, settle === "arrived", at))
			return HttpServerResponse.empty({ status: 204 })
		}
		const random = yield* SecureRandom.SecureRandom
		const claim = Effect.flatMap(random.ulid, (ulid) =>
			askBoard(() =>
				board.codeComments.claim(session, ids, `kira-comments-${ulid.toLowerCase()}`, reviewed),
			),
		)
		let next = yield* claim
		while (next !== undefined) {
			const { batch, text, note } = next
			const said = yield* say(text, batch, { kira: note })
			switch (said._tag) {
				case "Taken": {
					const at = yield* Clock.currentTimeMillis
					yield* askBoard(() => board.codeComments.sent(batch, at))
					break
				}
				case "TurnedAway": {
					yield* askBoard(() => board.codeComments.refused(batch))
					return yield* Effect.fail(said.failed)
				}
				case "NotKnown": {
					return yield* Effect.fail(said.failed)
				}
			}
			next = yield* claim
		}
		return HttpServerResponse.empty({ status: 204 })
	}).pipe(Effect.provide(SecureRandom.layerWebCrypto))

const PullCommentsRequest = Schema.Struct({
	reviewed: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
	ids: Schema.Array(Schema.String.check(Schema.isMaxLength(400))).check(
		Schema.isMinLength(1),
		Schema.isMaxLength(PULL_COMMENTS_SHOWN),
	),
})

/**
 * Sends what was written on a session's pull request to its agent at its owner's press, as one
 * message (as several, where it is longer than one may be), each under a name made from its first
 * comment's: pressed again, the host takes one name once.
 */
export const sendPullComments = <E, R>(
	board: Board,
	session: string,
	actor: Actor,
	say: (text: string, name: string, sent: SentWith) => Effect.Effect<BatchSaid<E>, never, R>,
) =>
	Effect.gen(function* () {
		yield* personsPress("Only a person sends what was written on a pull request.")
		const request = yield* HttpServerRequest
		const { ids, reviewed } = yield* Effect.mapError(
			Effect.flatMap(request.json, Schema.decodeUnknownEffect(PullCommentsRequest)),
			() => new Answered({ status: 400, message: "Say which comments to send" }),
		)
		const claim = askBoard(() => board.pullComments.claim(session, ids, actor, reviewed))
		let next = yield* claim
		while (next !== undefined) {
			const { batch, text, note } = next
			const said = yield* say(text, batch, { kira: note })
			if (said._tag !== "Taken") {
				if (said._tag === "TurnedAway") {
					yield* askBoard(() => board.pullComments.refused(batch))
				}
				return yield* Effect.fail(said.failed)
			}
			const at = yield* Clock.currentTimeMillis
			yield* askBoard(() => board.pullComments.sent(batch, at))
			next = yield* claim
		}
		return HttpServerResponse.empty({ status: 204 })
	})
