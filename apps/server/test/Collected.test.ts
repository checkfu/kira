import { SEEN_AT_ONCE } from "@kira/board/Errors"
import { assert, describe, it } from "vitest"
import { makeVersionSieve, seenOf, versionsOf } from "../src/Collected.ts"

// What the collector keeps of a Worker's traces: the calls that threw or ended badly, each as an
// error for the board to group.

const NOW = 1_800_000_000_000

/** What a test changes of a trace. */
interface TraceChange {
	readonly outcome?: string
	readonly exceptions?: ReadonlyArray<{
		readonly name: string
		readonly message: string
		readonly stack: string
		readonly timestamp: number
	}>
	readonly logs?: ReadonlyArray<{
		readonly level: string
		readonly message: ReadonlyArray<unknown>
	}>
	readonly scriptVersion?: { readonly id: string; readonly tag: string; readonly message: string }
	readonly event?:
		| { readonly request: { readonly method: string; readonly url: string } }
		| { readonly rpcMethod: string }
}

const trace = (more: TraceChange = {}) => ({
	scriptName: "api",
	scriptVersion: { id: "ver-1", tag: "", message: "" },
	outcome: "ok",
	eventTimestamp: NOW - 5,
	exceptions: [],
	logs: [],
	event: { request: { method: "GET", url: "https://api.test/users?id=4" } },
	...more,
})

describe("the collector", () => {
	it("never hands over that a hand-over failed, which would go round for ever", () => {
		const failed = { outcome: "exception", exceptions: [] }
		const seen = seenOf(
			[
				trace({ ...failed, event: { rpcMethod: "errorsSeen" } }),
				trace({ ...failed, event: { rpcMethod: "deploysSeen" } }),
				trace({
					...failed,
					event: { request: { method: "POST", url: "https://kira/rpc/errorsSeen?x=1" } },
				}),
				// any other call to the server that failed is an error as ever
				trace({ ...failed, event: { rpcMethod: "mailed" } }),
			],
			NOW,
		)
		assert.strictEqual(seen.length, 1)
	})

	it("keeps only calls that threw or ended badly", () => {
		const seen = seenOf(
			[
				trace(),
				trace({ outcome: "canceled" }),
				trace({
					outcome: "exception",
					exceptions: [
						{ name: "TypeError", message: "bad", stack: "at a (x.ts:1:1)", timestamp: NOW - 4 },
					],
					logs: [
						{ level: "log", message: ["fine"] },
						{ level: "error", message: ["it broke", { code: 7 }] },
					],
				}),
				trace({ outcome: "exceededCpu" }),
			],
			NOW,
		)
		assert.deepStrictEqual(
			seen.map((each) => [each.source, each.release, each.name, each.message, each.at]),
			[
				["api", "ver-1", "TypeError", "bad", NOW - 4],
				["api", "ver-1", "exceededCpu", "exceededCpu", NOW - 5],
			],
		)
		// its request line and its error logs go with it, to be scrubbed by the board
		assert.include(seen[0]?.text, "GET https://api.test/users?id=4")
		assert.include(seen[0]?.text, "it broke")
		assert.notInclude(seen[0]?.text, "fine")
	})

	it("reads a trace of another shape as far as it goes, and anything else as nothing", () => {
		assert.deepStrictEqual(seenOf("not traces", NOW), [])
		assert.deepStrictEqual(seenOf([42, null, { outcome: 5 }], NOW), [])
		const [bare] = seenOf([{ outcome: "exception", exceptions: [{}] }], NOW)
		assert.deepStrictEqual(
			[bare?.source, bare?.release, bare?.name, bare?.stack, bare?.at],
			["unknown", "", "Error", "", NOW],
		)
	})

	it("hands over no more than the board takes at once", () => {
		const many = Array.from({ length: SEEN_AT_ONCE + 10 }, () =>
			trace({ outcome: "exceededMemory" }),
		)
		assert.strictEqual(seenOf(many, NOW).length, SEEN_AT_ONCE)
	})

	it("reads each Worker's version once from a batch, with what its deploy said kept short", () => {
		const versions = versionsOf(
			[
				trace(),
				trace(),
				trace({ scriptVersion: { id: "ver-2", tag: "t".repeat(400), message: "deploy 3f9a2c1d" } }),
				{ outcome: "ok" },
			],
			NOW,
		)
		assert.deepStrictEqual(
			versions.map((each) => [each.worker, each.version, each.tag.length, each.message]),
			[
				["api", "ver-1", 0, ""],
				["api", "ver-2", 300, "deploy 3f9a2c1d"],
			],
		)
	})

	it("hands a version over once in ten minutes per isolate, so a call is not a write", () => {
		const sieve = makeVersionSieve()
		const versions = versionsOf([trace()], NOW)
		assert.strictEqual(sieve(versions, NOW).length, 1)
		assert.strictEqual(sieve(versions, NOW + 60_000).length, 0)
		assert.strictEqual(sieve(versions, NOW + 10 * 60_000).length, 1)
	})
})

// SEEN on a fresh workspace: Errors already held "responseStreamDisconnected", samples
// "GET …/api/live". That is a tab closed or reloaded while its live stream was open: the client
// left, nothing failed, and nobody caused an error.
describe("a client that leaves a streamed response", () => {
	const live = { request: { method: "GET", url: "https://kira.test/api/live?since=4" } }
	const thrown = {
		name: "Error",
		message: "the stream broke",
		stack: "at live (live.ts:1:1)",
		timestamp: NOW - 4,
	}

	it("is no error: a live stream its tab closed records nothing", () => {
		assert.deepStrictEqual(
			seenOf([trace({ outcome: "responseStreamDisconnected", event: live })], NOW),
			[],
		)
	})

	it("still records a real failure on the same path, and a leaving that also threw", () => {
		const seen = seenOf(
			[
				trace({ outcome: "exception", exceptions: [thrown], event: live }),
				trace({ outcome: "exceededWallTime", event: live }),
				trace({ outcome: "responseStreamDisconnected", exceptions: [thrown], event: live }),
			],
			NOW,
		)
		assert.deepStrictEqual(
			seen.map((each) => [each.name, each.message, each.text]),
			[
				["Error", "the stream broke", "GET https://kira.test/api/live?since=4"],
				["exceededWallTime", "exceededWallTime", "GET https://kira.test/api/live?since=4"],
				["Error", "the stream broke", "GET https://kira.test/api/live?since=4"],
			],
		)
	})
})
