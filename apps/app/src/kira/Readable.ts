import type { Api } from "@kira/board/Api"
import { Refused } from "@kira/board/Refused"
import { Effect, Stream } from "effect"
import type { RpcClient, RpcClientError } from "effect/rpc"

/** What a page is told when a call broke on its own side: whether it was saved is not known. */
export const BROKEN =
	"Something went wrong in this page, and this may not have been saved. Reload the page to check."

type Client = RpcClient.FromGroup<typeof Api, RpcClientError.RpcClientError>

/** The fault in the log, and the refusal the screen gets for it. */
const broken = (name: string | symbol, fault: unknown) =>
	Effect.logError(`The call ${String(name)} broke in the page`, fault).pipe(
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
		get: (target, name, self) => {
			const call: unknown = Reflect.get(target, name, self)
			if (typeof call !== "function") {
				return call
			}
			return (...args: ReadonlyArray<unknown>) => {
				try {
					const answer: unknown = Reflect.apply(call, target, args)
					if (Stream.isStream(answer)) {
						return answer.pipe(
							Stream.catchDefect((fault) => Stream.fromEffect(broken(name, fault))),
						)
					}
					return Effect.isEffect(answer)
						? answer.pipe(Effect.catchDefect((fault) => broken(name, fault)))
						: answer
				} catch (fault) {
					return broken(name, fault)
				}
			}
		},
	})
