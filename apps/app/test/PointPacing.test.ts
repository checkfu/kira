import { POINT_GAP_MS, POINTS_A_SECOND } from "@kira/board/LiveLine"
import { afterEach, assert, beforeEach, describe, it, vi } from "vitest"
import { pointPaced } from "../src/PulseLine.ts"

// The room drops a socket's points past its limit a second. A page paces its own, and what it
// holds back is replaced by later points, so the last place a gesture reached always arrives.

const line = (readyState: number = WebSocket.OPEN) => {
	const sent: Array<string> = []
	return {
		sent,
		line: {
			socket: { readyState, send: (said: string) => sent.push(said) },
			here: "doc_1" as string | null,
			paced: { last: 0, held: null, timer: null },
		},
	}
}

describe("a page's points", () => {
	beforeEach(() => {
		vi.useFakeTimers({ now: 10_000 })
	})
	afterEach(() => {
		vi.useRealTimers()
	})

	it("go out under the room's limit, the last one always", () => {
		assert.isBelow(1000 / POINT_GAP_MS, POINTS_A_SECOND)
		const { sent, line: paced } = line()
		for (let i = 0; i <= 100; i++) {
			pointPaced(paced, "doc_1", `p${i}`, Date.now())
			vi.advanceTimersByTime(4)
		}
		vi.advanceTimersByTime(POINT_GAP_MS)
		assert.isAtMost(sent.length, Math.ceil(404 / POINT_GAP_MS) + 1)
		assert.strictEqual(sent[0], "p0")
		assert.strictEqual(sent.at(-1), "p100")
	})

	it("held back for a record the page has left are not sent", () => {
		const { sent, line: paced } = line()
		pointPaced(paced, "doc_1", "first", Date.now())
		pointPaced(paced, "doc_1", "held", Date.now())
		paced.here = "doc_2"
		vi.advanceTimersByTime(POINT_GAP_MS)
		assert.deepStrictEqual(sent, ["first"])
	})

	it("does not send a queued point after its socket starts closing", () => {
		const { sent, line: paced } = line()
		pointPaced(paced, "doc_1", "first", Date.now())
		pointPaced(paced, "doc_1", "held", Date.now())
		paced.socket.readyState = WebSocket.CLOSING
		vi.advanceTimersByTime(POINT_GAP_MS)
		assert.deepStrictEqual(sent, ["first"])
	})
})
