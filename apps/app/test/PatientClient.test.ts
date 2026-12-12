import { Api } from "@kira/board/Api"
import { Effect, Exit, Layer } from "effect"
import { RpcClient, RpcSerialization } from "effect/rpc"
import type { RpcMessage } from "effect/rpc"
import { assert, describe, it } from "vitest"
import { patient, unknownCall } from "../src/kira/Client.ts"

// For a while after a deploy, a page meets a Durable Object still on the version before: a call
// that object does not have is asked again until the new one answers, and nothing else is.

/** A transport whose server does not know the call `times` times, then answers it as `then`. */
const server = (times: number, then: RpcMessage.ExitEncoded<unknown, unknown>) => {
	const asked = { count: 0 }
	const transport = Layer.effect(
		RpcClient.Protocol,
		Effect.sync(() => {
			const takers = new Map<number, (data: RpcMessage.FromServerEncoded) => Effect.Effect<void>>()
			return RpcClient.Protocol.of({
				supportsAck: false,
				supportsTransferables: false,
				codecFor: RpcSerialization.json.codecFor,
				run: (client, take) =>
					Effect.andThen(
						Effect.sync(() => takers.set(client, take)),
						Effect.never,
					),
				send: (client, request) => {
					if (request._tag !== "Request") {
						return Effect.void
					}
					asked.count += 1
					const exit: RpcMessage.ExitEncoded<unknown, unknown> =
						asked.count <= times
							? {
									_tag: "Failure",
									cause: [{ _tag: "Die", defect: `Unknown request tag: ${request.tag}` }],
								}
							: then
					// answered once the client is listening, as a real transport would
					return Effect.sleep("5 millis").pipe(
						Effect.andThen(
							Effect.suspend(
								() =>
									takers.get(client)?.({ _tag: "Exit", requestId: request.id, exit }) ??
									Effect.void,
							),
						),
						Effect.forkDetach,
						Effect.asVoid,
					)
				},
			})
		}),
	)
	const call = Effect.gen(function* () {
		const api = yield* RpcClient.make(Api)
		return yield* api.DeployList({})
	}).pipe(Effect.scoped, Effect.provide(patient(transport)))
	return { asked, call }
}

/** An answer that died saying `defect`. */
const died = (defect: unknown): RpcMessage.ExitEncoded<unknown, unknown> => ({
	_tag: "Failure",
	cause: [{ _tag: "Die", defect }],
})

const NONE: RpcMessage.ExitEncoded<unknown, unknown> = { _tag: "Success", value: [] }

describe("a call the server on the version before does not have", () => {
	it("is told apart from any other death", () => {
		assert.isTrue(unknownCall(died("Unknown request tag: DeployList")))
		// as a defect may cross the wire
		assert.isTrue(unknownCall(died({ name: "Error", message: "Unknown request tag: DeployList" })))
		assert.isFalse(unknownCall(died("Something broke")))
		assert.isFalse(unknownCall(NONE))
	})

	it("is asked again until the new server answers", async () => {
		const { asked, call } = server(2, NONE)
		assert.deepStrictEqual(await Effect.runPromise(call), [])
		assert.strictEqual(asked.count, 3)
	})

	it("is answered at once when it fails some other way", async () => {
		const { asked, call } = server(0, died("Something broke"))
		assert.isTrue(Exit.isFailure(await Effect.runPromiseExit(call)))
		assert.strictEqual(asked.count, 1)
	})
})
