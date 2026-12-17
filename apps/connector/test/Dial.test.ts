import { assert, describe, it } from "@effect/vitest"
import { MACHINE_PING, MACHINE_PONG } from "@kira/wire/Machine"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Socket from "effect/socket/Socket"
import * as Stream from "effect/Stream"
import * as TestClock from "effect/testing/TestClock"
import { dial } from "../src/Line.ts"

// The machine's line over a socket that does what each test says.

const KEPT = { door: "https://door.test", client: "c", access: "t", refresh: null, expires: 0 }

/** A socket that opens, if it does, as soon as it is listened to, and answers pings while `answers`. */
class FakeSocket extends EventTarget {
	readyState = 0
	answers = true
	readonly sent: Array<unknown> = []
	constructor(opens: boolean) {
		super()
		if (opens) {
			queueMicrotask(() => {
				this.readyState = 1
				this.dispatchEvent(new Event("open"))
			})
		}
	}
	send(message: unknown) {
		this.sent.push(message)
		if (message === MACHINE_PING && this.answers) {
			queueMicrotask(() => this.says(MACHINE_PONG))
		}
	}
	says(data: string) {
		this.dispatchEvent(new MessageEvent("message", { data }))
	}
	close(code = 1005, reason = "") {
		if (this.readyState < 2) {
			this.readyState = 3
			this.dispatchEvent(Object.assign(new Event("close"), { code, reason }))
		}
	}
}

const over = (socket: FakeSocket) => Layer.succeed(Socket.WebSocketConstructor)(() => socket)

/** Whether the line has ended, and why. */
const standing = (ended: Fiber.Fiber<{ readonly code: number; readonly reason: string }>) =>
	Effect.sync(() => ended.pollUnsafe() !== undefined)

describe("the machine's line", () => {
	it.effect("gives up on a line that does not open in ten seconds", () =>
		Effect.gen(function* () {
			const dialing = yield* Effect.forkChild(
				dial(KEPT).pipe(Effect.scoped, Effect.flip, Effect.provide(over(new FakeSocket(false)))),
			)
			yield* TestClock.adjust("9 seconds")
			assert.isUndefined(dialing.pollUnsafe())
			yield* TestClock.adjust("1 second")
			assert.strictEqual((yield* Fiber.join(dialing)).message, "kira did not answer in time.")
		}),
	)

	it.effect(
		"says why kira closed it, and hands on all that was said but the answers to pings",
		() =>
			Effect.gen(function* () {
				const socket = new FakeSocket(true)
				const { line, ended } = yield* Effect.provide(dial(KEPT), over(socket))
				const heard = yield* Effect.forkChild(Stream.runCollect(line.incoming))
				yield* TestClock.adjust("1 second")
				socket.says('{"_tag":"poke"}')
				socket.close(4001, "Replaced by a newer line")
				assert.deepStrictEqual(yield* ended, { code: 4001, reason: "Replaced by a newer line" })
				assert.deepStrictEqual([...(yield* Fiber.join(heard))], ['{"_tag":"poke"}'])
				// nothing waits for a line that is gone
				yield* line.send("late")
				assert.notInclude(socket.sent, "late")
			}),
	)

	it.effect("ends a line on which kira stops answering, though nothing closed it", () =>
		Effect.gen(function* () {
			const socket = new FakeSocket(true)
			const { ended } = yield* Effect.provide(dial(KEPT), over(socket))
			const gone = yield* Effect.forkChild(ended)
			yield* TestClock.adjust("1 second")
			for (let passed = 0; passed < 60; passed += 1) {
				yield* TestClock.adjust("10 seconds")
			}
			assert.isFalse(yield* standing(gone))
			assert.isAbove(socket.sent.length, 15)
			socket.answers = false
			yield* TestClock.adjust("51 seconds")
			assert.deepStrictEqual(yield* Fiber.join(gone), {
				code: 1006,
				reason: "kira stopped answering",
			})
		}),
	)

	it.effect("keeps a line to a kira from before pings, and asks it once", () =>
		Effect.gen(function* () {
			const socket = new FakeSocket(true)
			socket.answers = false
			const { ended } = yield* Effect.provide(dial(KEPT), over(socket))
			yield* TestClock.adjust("1 hour")
			assert.isTrue(Option.isNone(yield* Effect.timeoutOption(ended, 0)))
			assert.deepStrictEqual(socket.sent, [MACHINE_PING])
		}),
	)
})
