import { asking, isRefused, REFUSAL_STATUS } from "@kira/board/Refused"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"

/**
 * Why a plain HTTP route did nothing: the status and the sentence it is
 * answered with. Every route outside the RPC contract fails with this, so
 * there is one way from a refusal to an answer.
 */
export class Answered extends Data.TaggedError("Answered")<{
	readonly status: number
	readonly message: string
	/** what the agent service answered, when it is why: for the log, never said to a person */
	readonly hostStatus?: number
}> {}

/** The status and sentence for something the board threw: its refusal, or a fault of ours. */
export const answerFor = (thrown: unknown): { readonly status: number; readonly message: string } =>
	isRefused(thrown)
		? { status: REFUSAL_STATUS[thrown.tag], message: thrown.message }
		: { status: 500, message: "kira couldn't do that." }

/** Asks the board; a refusal becomes the answer a route gives for it. */
export const askBoard = <A>(work: () => A): Effect.Effect<A, Answered> =>
	Effect.mapError(asking(work), (refused) => new Answered(answerFor(refused)))
