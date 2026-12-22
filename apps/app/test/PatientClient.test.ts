import { Api } from "@kira/board/Api"
import { Cause, Effect, Exit, Fiber, Layer } from "effect"
import { HttpClientRequest, HttpClientResponse } from "effect/http"
import { RpcClient, RpcClientError, RpcSerialization } from "effect/rpc"
import type { RpcMessage } from "effect/rpc"
import { TestClock } from "effect/testing"
import { assert, describe, it } from "vitest"
import { isRefused } from "@kira/board/Refused"
import {
	MAYBE_UPDATING,
	patient,
	problemOf,
	SERVER_FAILED,
	unknownCall,
} from "../src/kira/Client.ts"
import { BROKEN, readable } from "../src/kira/Readable.ts"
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
		const api = readable(yield* RpcClient.make(Api))
		return yield* api.People()
	}).pipe(Effect.scoped, Effect.provide(patient(transport)))
	const unsendable = Effect.gen(function* () {
		const api = readable(yield* RpcClient.make(Api))
		// a name longer than the contract takes
		return yield* api.Join({ name: "n".repeat(100_000) })
	}).pipe(Effect.scoped, Effect.provide(patient(transport)))
	return { asked, call, unsendable }
}

/** An answer that died saying `defect`. */
const died = (defect: unknown): RpcMessage.ExitEncoded<unknown, unknown> => ({
	_tag: "Failure",
	cause: [{ _tag: "Die", defect }],
})

const NONE: RpcMessage.ExitEncoded<unknown, unknown> = { _tag: "Success", value: [] }

/** What a call was refused with, when it failed in a way a screen is ready for; a defect is not one. */
const refusalIn = (exit: Exit.Exit<unknown, unknown>) => {
	const error =
		Exit.isFailure(exit) && !Cause.hasDies(exit.cause)
			? Cause.findErrorOption(exit.cause)
			: undefined
	return error?._tag === "Some" && isRefused(error.value) ? error.value.message : undefined
}

describe("pending retries", () => {
	const failed = new RpcClientError.RpcClientError({
		reason: new RpcClientError.RpcClientDefect({ message: "offline", cause: "offline" }),
	})
	const transport = () => {
		const sent: Array<[number, string | number]> = []
		const replies: Array<RpcMessage.FromServerEncoded> = []
		const listeners = new Map<
			number,
			(message: RpcMessage.FromServerEncoded) => Effect.Effect<void>
		>()
		const layer = patient(
			Layer.succeed(
				RpcClient.Protocol,
				RpcClient.Protocol.of({
					supportsAck: false,
					supportsTransferables: false,
					codecFor: RpcSerialization.json.codecFor,
					run: (client, take) =>
						Effect.andThen(
							Effect.sync(() => listeners.set(client, take)),
							Effect.never,
						),
					send: (client, message) => {
						if (message._tag !== "Request") {
							return Effect.void
						}
						sent.push([client, message.id])
						return message.id === "fails" && sent.length > 1 ? Effect.fail(failed) : Effect.void
					},
				}),
			),
		)
		const listen = (client: number) =>
			Effect.gen(function* () {
				const protocol = yield* Effect.service(RpcClient.Protocol)
				return yield* Effect.forkChild(
					protocol.run(client, (message) =>
						Effect.sync(() => {
							replies.push(message)
						}),
					),
					{ startImmediately: true },
				)
			})
		const answer = (client: number, message: RpcMessage.FromServerEncoded) =>
			Effect.suspend(() => listeners.get(client)?.(message) ?? Effect.die("not listening"))
		const ask = (client: number, id: string) =>
			Effect.gen(function* () {
				const protocol = yield* Effect.service(RpcClient.Protocol)
				yield* protocol.send(client, {
					_tag: "Request",
					id,
					tag: "People",
					payload: {},
					headers: [],
				})
				yield* answer(client, {
					_tag: "Exit",
					requestId: id,
					exit: died("Unknown request tag: People"),
				})
			})
		return { sent, replies, layer, listen, ask, answer }
	}
	it("does not construct or send a retry after interruption", async () => {
		const { sent, layer, listen, ask } = transport()
		await Effect.gen(function* () {
			const protocol = yield* Effect.service(RpcClient.Protocol)
			yield* listen(1)
			yield* ask(1, "one")
			yield* protocol.send(1, { _tag: "Interrupt", requestId: "one" })
			yield* TestClock.adjust("1 second")
			assert.strictEqual((yield* Effect.service(Waiting)).count(), 0)
			assert.deepStrictEqual(sent, [[1, "one"]])
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})
	it("balances waiting and reports one protocol error when retrying fails", async () => {
		const { sent, layer, listen, ask, replies } = transport()
		await Effect.gen(function* () {
			yield* listen(1)
			yield* ask(1, "fails")
			yield* TestClock.adjust("2 seconds")
			assert.strictEqual((yield* Effect.service(Waiting)).count(), 0)
			assert.deepStrictEqual(sent, [
				[1, "fails"],
				[1, "fails"],
			])
			assert.deepStrictEqual(replies, [
				{ _tag: "ClientProtocolError", requestIds: ["fails"], error: failed },
			])
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})
	it("keeps other clients and their remaining calls alive", async () => {
		const { sent, layer, listen, ask, answer } = transport()
		await Effect.gen(function* () {
			const waiting = yield* Effect.service(Waiting)
			yield* listen(1)
			const second = yield* listen(2)
			yield* ask(1, "same")
			yield* ask(2, "same")
			yield* ask(1, "other")
			yield* ask(1, "answered")
			yield* answer(1, {
				_tag: "ClientProtocolError",
				requestIds: ["unknown", "same"],
				error: failed,
			})
			yield* answer(1, { _tag: "Exit", requestId: "answered", exit: NONE })
			assert.strictEqual(waiting.count(), 2)
			yield* answer(1, { _tag: "Defect", defect: "closed" })
			assert.strictEqual(waiting.count(), 1)
			yield* TestClock.adjust("1 second")
			assert.deepStrictEqual(sent, [
				[1, "same"],
				[2, "same"],
				[1, "other"],
				[1, "answered"],
				[2, "same"],
			])
			yield* Fiber.interrupt(second)
			assert.strictEqual(waiting.count(), 0)
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})
})

describe("a call the server on the version before does not have", () => {
	it("is told apart from any other death", () => {
		assert.isTrue(unknownCall(died("Unknown request tag: People")))
		// as a defect may cross the wire
		assert.isTrue(unknownCall(died({ name: "Error", message: "Unknown request tag: People" })))
		assert.isFalse(unknownCall(died("Something broke")))
		assert.isFalse(unknownCall(NONE))
	})

	it("is asked again until the new server answers", async () => {
		const { asked, call } = server(2, NONE)
		assert.deepStrictEqual(await Effect.runPromise(call), [])
		assert.strictEqual(asked.count, 3)
	})

	// SEEN: an object kept its old code for minutes, and after half a minute the page gave up on it
	it("is still asked for after four minutes, and answered then", async () => {
		const { asked, call } = server(60, NONE)
		const waited = Effect.gen(function* () {
			const asking = yield* Effect.forkChild(call)
			yield* TestClock.adjust("4 minutes")
			return yield* Fiber.join(asking)
		}).pipe(Effect.provide(TestClock.layer()))
		assert.deepStrictEqual(await Effect.runPromise(waited), [])
		assert.strictEqual(asked.count, 61)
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
		assert.strictEqual(refusalIn(exit), SERVER_FAILED)
	})

	it("is a refusal when its answer does not read as the contract says", async () => {
		const { call } = server(0, { _tag: "Success", value: "not a list" })
		assert.strictEqual(refusalIn(await Effect.runPromiseExit(call)), BROKEN)
	})

	it("is a refusal, and is not sent, when the contract does not take what it was given", async () => {
		const { asked, unsendable } = server(0, NONE)
		assert.strictEqual(refusalIn(await Effect.runPromiseExit(unsendable)), BROKEN)
		assert.strictEqual(asked.count, 0)
	})

	// a deploy may take longer to reach a workspace than a call is asked again for
	it("says the server may still be updating when it still doesn't know the call, not that it broke", async () => {
		const { asked, call } = server(Number.POSITIVE_INFINITY, NONE)
		const exit = await Effect.gen(function* () {
			const asking = yield* Effect.forkChild(Effect.exit(call))
			for (let second = 0; second < 360; second += 1) {
				yield* TestClock.adjust("1 second")
			}
			return yield* Fiber.join(asking)
		}).pipe(Effect.scoped, Effect.provide(TestClock.layer()), Effect.runPromise)
		assert.strictEqual(refusalIn(exit), MAYBE_UPDATING)
		assert.strictEqual(asked.count, 81)
	})
})

describe("an address the server on the version before does not have", () => {
	const said = (status: number, body: string) =>
		Effect.runPromise(
			problemOf(
				HttpClientResponse.fromWeb(
					HttpClientRequest.post("/api/connections/c1/sign-in"),
					new Response(body, { status }),
				),
			),
		)

	it("says the server may still be updating, and leaves every other answer as it is", async () => {
		// what the workspace object answers for an address it does not have
		assert.strictEqual(await said(404, "Not Found"), MAYBE_UPDATING)
		// one it has, refusing in its own words
		assert.strictEqual(
			await said(404, JSON.stringify({ error: "No such session." })),
			"No such session.",
		)
		assert.isNull(await said(502, "Bad gateway"))
	})
})
