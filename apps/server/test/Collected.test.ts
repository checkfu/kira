import { SEEN_AT_ONCE } from "@kira/board/Errors"
import { assert, describe, it } from "vitest"
import { seenOf } from "../src/Collected.ts"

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
})
