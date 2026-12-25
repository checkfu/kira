import type { Refused } from "@kira/board/Refused"
import { Effect, Layer } from "effect"
import { SecureRandom } from "effect/crypto"
import { HttpClientError } from "effect/http"
import { RpcClientError } from "effect/rpc"
import { KiraClient } from "../src/kira/Client.ts"

/** The line to the board, as a test sets it; "losing answers" lets a call land and drops its reply. */
export interface Line {
	is: "up" | "cut" | "losing answers"
}

const lost = new RpcClientError.RpcClientError({
	reason: new HttpClientError.HttpClientErrorSchema({ kind: "TransportError" }),
})

/** What a command is made from, with one of the board's calls going over a line the test cuts. */
export const overLine = <
	Tag extends
		| "DesignEdit"
		| "DesignGet"
		| "DesignPaste"
		| "RowAdd"
		| "RowCells"
		| "RowsPaste"
		| "IssueEdit"
		| "IssueFile"
		| "DocEdit"
		| "DocBodyEdit"
		| "DocBodyGet",
>(
	line: Line,
	tag: Tag,
) =>
	Layer.merge(
		Layer.effect(
			KiraClient,
			Effect.map(KiraClient, (client) => {
				const call = client[tag] as (
					asked: never,
				) => Effect.Effect<unknown, Refused | RpcClientError.RpcClientError>
				return KiraClient.of({
					...client,
					[tag]: (asked: never) =>
						Effect.suspend(() =>
							line.is === "up"
								? call(asked)
								: line.is === "cut"
									? Effect.fail(lost)
									: Effect.andThen(call(asked), Effect.fail(lost)),
						),
				})
			}),
		),
		SecureRandom.layerWebCrypto,
	)
