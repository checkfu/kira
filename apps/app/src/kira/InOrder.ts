import type { Refused } from "@kira/board/Refused"
import { Context, Effect, Layer, RcMap, Semaphore } from "effect"
import type { RpcClientError } from "effect/rpc"
import { UiRpc } from "effect/ui"
import { untilAnswered } from "./Client.ts"
import type { Failure } from "./Client.ts"
import { outliving } from "./Outliving.ts"

/**
 * Changes to a record on their way to the board, one call at a time for each record, in the order
 * they were made: sent side by side, one could reach it before the one it follows and be refused, or
 * an older value land last. A call is sent again until the board is reached, and goes on though its
 * page is left: what was changed is on this page alone until then.
 */
export class InOrder extends Context.Service<
	InOrder,
	{
		/** `ids`: every record the call changes. It waits for the changes to each of them before it. */
		readonly landing: <A>(
			ids: ReadonlyArray<string>,
			call: Effect.Effect<A, Refused | RpcClientError.RpcClientError>,
		) => Effect.Effect<A, typeof Failure.Type>
	}
>()("kira/InOrder") {
	static readonly layer = Layer.effect(
		InOrder,
		Effect.map(RcMap.make({ lookup: (_id: string) => Semaphore.make(1) }), (lines) =>
			InOrder.of({
				landing: (ids, call) =>
					outliving(
						// always taken in one order, so two calls never wait for each other
						[...new Set(ids)]
							.toSorted()
							.reduceRight(
								(rest, id) =>
									Effect.scoped(
										Effect.flatMap(RcMap.get(lines, id), (line) => line.withPermits(1)(rest)),
									),
								untilAnswered(UiRpc.wrap(call)),
							),
						Effect.void,
					),
			}),
		),
	)
}
