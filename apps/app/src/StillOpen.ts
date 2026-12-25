import { Refused } from "@kira/board/Refused"
import { Cause, Option, Predicate, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"

// What a screen may show of a read. A read that fails keeps what it gave before, and a page goes on
// showing that while kira can't be reached. But a page open on something its reader may not have any
// more shows what one opened now would: so a screen takes a read's answer from here, and the lint
// refuses `AsyncResult.value` anywhere else in the app.

const errorOf = <E>(result: AsyncResult.AsyncResult<unknown, E>): E | undefined =>
	AsyncResult.isFailure(result)
		? Option.getOrUndefined(Cause.findErrorOption(result.cause))
		: undefined

/** Whether a read failed because the board refused it with this tag: NotFound, NotYours. */
export const refusedAs = (result: AsyncResult.AsyncResult<unknown, unknown>, tag: string) => {
	const error = errorOf(result)
	return Schema.is(Refused)(error) && error.tag === tag
}

/** The refusals that say it is not there for this reader. Signed out is not one: they sign in, and go on. */
const SHUT: ReadonlySet<string> = new Set(["NotFound", "NotYours", "NotAMember"])
/** The same, as the calls about sessions and chats say it (CodeApi.ts): by name, to load none of them here. */
const isShut = (error: unknown): boolean =>
	Predicate.isTagged(error, "CodeNotFound") || Predicate.isTagged(error, "CodeNotAllowed")

/** What a read last gave, unless the server has said since that it is not there for this reader. */
export const stillOpen = <A>(result: AsyncResult.AsyncResult<A, unknown>): Option.Option<A> => {
	const error = errorOf(result)
	return isShut(error) || (Schema.is(Refused)(error) && SHUT.has(error.tag))
		? Option.none()
		: AsyncResult.value(result)
}
