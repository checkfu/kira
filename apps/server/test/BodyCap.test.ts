import * as Effect from "effect/Effect"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import { assert, describe, it } from "vitest"
import { limitCall, MOST_CALL_BYTES, saysTooMuch } from "../src/BodyCap.ts"
import { FILE_BYTES_MOST, FILE_NAME_HEADER, givenFile } from "../src/UploadedFiles.ts"

const call = (length?: string) =>
	HttpServerRequest.fromWeb(
		new Request("https://kira.test/api/rpc", {
			method: "POST",
			headers: length === undefined ? {} : { "content-length": length },
		}),
	)

// KIR-232: a call that says it is larger than a call may be is refused before it is read
describe("a call's size", () => {
	it("is refused only when it says more than a call may carry", () => {
		assert.isFalse(saysTooMuch(call()))
		assert.isFalse(saysTooMuch(call("120")))
		assert.isFalse(saysTooMuch(call(String(MOST_CALL_BYTES))))
		assert.isTrue(saysTooMuch(call(String(MOST_CALL_BYTES + 1))))
		assert.isFalse(saysTooMuch(call("not a number")))
	})
})

it("caps a body without a declared length before parsing", async () => {
	for (const length of [32, MOST_CALL_BYTES + 1]) {
		const request = HttpServerRequest.fromWeb(
			new Request("https://kira.test/mcp", {
				method: "POST",
				body: new Blob([new Uint8Array(length)]),
			}),
		)
		assert.isUndefined(request.headers["content-length"])
		const result = await Effect.runPromise(Effect.result(limitCall(request.text)))
		assert.strictEqual(result._tag, length === 32 ? "Success" : "Failure")
	}
})

const MB = 1024 * 1024
/** A body sent a megabyte at a time, with nothing said of its length, and how much of it was taken. */
const streamed = (length: number) => {
	const taken = { bytes: 0 }
	const body = new ReadableStream<Uint8Array>({
		pull: (sink) => {
			if (taken.bytes >= length) {
				sink.close()
				return
			}
			taken.bytes += MB
			sink.enqueue(new Uint8Array(MB))
		},
	})
	const sent = {
		method: "POST",
		body,
		headers: { [FILE_NAME_HEADER]: "log.txt" },
		// Node asks for this of a body that streams, and the types don't know it
		duplex: "half",
	}
	return {
		request: HttpServerRequest.fromWeb(new Request("https://kira.test/api/code/files", sent)),
		taken,
	}
}

describe("a body that says nothing of its length", () => {
	it("is no longer read once it is past what any call may carry", async () => {
		const { request, taken } = streamed(200 * MB)
		const result = await Effect.runPromise(Effect.result(limitCall(request.json)))
		assert.strictEqual(result._tag, "Failure")
		assert.isBelow(taken.bytes, MOST_CALL_BYTES + 4 * MB)
	})

	it("may be a file larger than a call, and is refused with 413 past what a file may be", async () => {
		const file = await Effect.runPromise(limitCall(givenFile(streamed(18 * MB).request)))
		assert.strictEqual(file.bytes.length, 18 * MB)
		const { request, taken } = streamed(200 * MB)
		const refused = await Effect.runPromise(Effect.flip(limitCall(givenFile(request))))
		assert.strictEqual(refused.status, 413)
		assert.include(refused.message, "up to 20 MB")
		assert.isBelow(taken.bytes, FILE_BYTES_MOST + 4 * MB)
	})
})
