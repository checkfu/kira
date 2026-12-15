import { Effect, Fiber } from "effect"
import { afterEach, assert, describe, it } from "vitest"
import { sendBytes } from "../src/kira/SendBytes.ts"

// What a browser tells of a body on its way up, through the one request of its that says so.

class FakeRequest extends EventTarget {
	static last: FakeRequest
	readonly upload = new EventTarget()
	asked: ReadonlyArray<string> = []
	sent: unknown
	aborted = false
	status = 0
	responseText = ""
	constructor() {
		super()
		FakeRequest.last = this
	}
	open(...asked: ReadonlyArray<string>) {
		this.asked = asked
	}
	send(body: unknown) {
		this.sent = body
	}
	abort() {
		this.aborted = true
	}
}
const real = globalThis.XMLHttpRequest
afterEach(() => {
	globalThis.XMLHttpRequest = real
})

const started = () => {
	globalThis.XMLHttpRequest = FakeRequest as unknown as typeof XMLHttpRequest
	const heard: Array<number> = []
	const bytes = new ArrayBuffer(8)
	const fiber = Effect.runFork(sendBytes("/api/files/a", bytes, (loaded) => heard.push(loaded)))
	return { bytes, fiber, heard, request: FakeRequest.last }
}

describe("bytes on their way up", () => {
	it("say how far they have got, and end in the server's answer", async () => {
		const { bytes, fiber, heard, request } = started()
		assert.deepStrictEqual(request.asked, ["PUT", "/api/files/a"])
		assert.strictEqual(request.sent, bytes)
		for (const loaded of [3, 8]) {
			request.upload.dispatchEvent(Object.assign(new Event("progress"), { loaded }))
		}
		request.status = 413
		request.responseText = '{"error":"Too big"}'
		request.dispatchEvent(new Event("load"))
		const answer = await Effect.runPromise(Fiber.join(fiber))
		assert.deepStrictEqual(heard, [3, 8])
		assert.strictEqual(answer.status, 413)
		assert.deepStrictEqual(await Effect.runPromise(answer.json), { error: "Too big" })
	})

	it("fail when there was no answer", async () => {
		const { fiber, request } = started()
		request.dispatchEvent(new Event("error"))
		assert.strictEqual(await Effect.runPromise(Effect.flip(Fiber.join(fiber))), "unanswered")
	})

	it("stop when they are no longer wanted", async () => {
		const { fiber, request } = started()
		await Effect.runPromise(Fiber.interrupt(fiber))
		assert.isTrue(request.aborted)
	})
})
