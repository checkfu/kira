import { Api } from "@kira/board/Api"
import { Cause, Effect, Exit, Layer } from "effect"
import { RpcClient, RpcSerialization } from "effect/rpc"
import type { RpcMessage } from "effect/rpc"
import { assert, describe, it } from "vitest"
import { isRefused } from "@kira/board/Refused"
import { patient, SERVER_FAILED, unknownCall } from "../src/kira/Client.ts"
import { Waiting } from "../src/kira/Waiting.ts"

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

	// KIR: while a call is asked again the page said nothing for up to half a minute. The client
	// says how many calls it is waiting out, once for each, and nothing for a call answered the first time
	it("is counted while it is asked again, and not at all when answered the first time", async () => {
		const cell = Effect.runSync(Effect.service(Waiting))
		const counts: Array<number> = []
		const stop = cell.listen((count) => counts.push(count))
		try {
			await Effect.runPromise(server(0, NONE).call)
			assert.deepStrictEqual(counts, [], "answered the first time: never counted")
			await Effect.runPromise(server(2, NONE).call)
			// one call asked again twice is one wait: begun once, ended once
			assert.deepStrictEqual(counts, [1, 0])
			assert.strictEqual(cell.count(), 0)
			// a call that fails some other way after being asked again is let go too
			await Effect.runPromiseExit(server(1, died("Something broke")).call)
			assert.deepStrictEqual(counts, [1, 0, 1, 0])
		} finally {
			stop()
		}
	})

	it("is answered at once when it fails some other way, as a refusal and not a defect", async () => {
		const { asked, call } = server(0, died("Something broke"))
		const exit = await Effect.runPromiseExit(call)
		assert.strictEqual(asked.count, 1)
		// a screen is ready for a refusal; a defect would take the whole page down
		assert.isTrue(Exit.isFailure(exit) && !Cause.hasDies(exit.cause))
		const error = Exit.isFailure(exit) ? Cause.findErrorOption(exit.cause) : undefined
		const refused = error?._tag === "Some" && isRefused(error.value) ? error.value : undefined
		assert.strictEqual(refused?.message, SERVER_FAILED)
	})
})
