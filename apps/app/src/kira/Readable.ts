import type { Api } from "@kira/board/Api"
import { Refused } from "@kira/board/Refused"
import { Effect, Stream } from "effect"
import type { Scope } from "effect"
import type { RpcClient, RpcClientError } from "effect/rpc"

/** What a page is told when a call broke on its own side: whether it was saved is not known. */
export const BROKEN =
	"Something went wrong in this page, and this may not have been saved. Reload the page to check."

type Client = RpcClient.FromGroup<typeof Api, RpcClientError.RpcClientError>

/** What any call of it answers: once, or a stream of answers. */
type Answer =
	| Effect.Effect<unknown, Refused | RpcClientError.RpcClientError, Scope.Scope>
	| Stream.Stream<unknown, Refused | RpcClientError.RpcClientError>

/** Any one of its calls, whatever it is sent. */
type Call = (...sent: ReadonlyArray<never>) => Answer

/** The fault in the log, and the refusal the screen gets for it. */
const broken = (name: string, fault: unknown) =>
	Effect.logError(`The call ${name} broke in the page`, fault).pipe(
		Effect.andThen(Effect.fail(new Refused({ tag: "Unavailable", message: BROKEN }))),
	)

/**
 * The board's client, whose every call fails only as its screen is ready for. A call made with
 * something the contract does not allow, and an answer that does not read as the contract says,
 * are faults of the code and would take the whole page down: each is logged, and given to the
 * screen as a refusal instead.
 */
export const readable = (client: Client): Client =>
	new Proxy(client, {
		get: (target, name: keyof Client) =>
			new Proxy<Call>(target[name], {
				apply: (call, _self, sent: ReadonlyArray<never>) => {
					try {
						const answer = call(...sent)
						return Stream.isStream(answer)
							? answer.pipe(Stream.catchDefect((fault) => Stream.fromEffect(broken(name, fault))))
							: answer.pipe(Effect.catchDefect((fault) => broken(name, fault)))
					} catch (error) {
						return broken(name, error)
					}
				},
			}),
	})
