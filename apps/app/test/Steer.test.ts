import type { CodeSessionListed } from "@kira/board/CodeSessions"
import { assert, describe, it } from "vitest"
import { steerableOf } from "../src/thread/Steer.ts"

// Which session a reply may also tell: the reader's own, started from the message, still running
// on Kira's host; the newest when there are several.

const BEA = "bea@example.com"
const session = (id: string, over: Partial<CodeSessionListed> = {}): CodeSessionListed => ({
	id,
	owner: BEA,
	title: id,
	project: null,
	harness: "pi",
	machine: null,
	model: null,
	life: { _tag: "Hosted", run: "run", ended: false, standing: "working" },
	askedIn: "m1",
	issue: null,
	endedWhy: null,
	reviewed: false,
	waitsForSlot: false,
	archived: false,
	createdAt: 1,
	updatedAt: 1,
	...over,
})

describe("a reply that can steer", () => {
	it("tells the newest of the reader's own sessions started there that still runs on the host", () => {
		const sessions = [
			session("code_old"),
			session("code_new", { createdAt: 5 }),
			session("code_elsewhere", { createdAt: 9 }),
		]
		assert.strictEqual(steerableOf(["code_old", "code_new"], sessions, BEA)?.id, "code_new")
	})

	it("tells none that ended, was archived, runs on a machine, or is someone else's", () => {
		const ended = session("code_a", {
			life: { _tag: "Hosted", run: "run", ended: true, standing: null },
		})
		const archived = session("code_b", { archived: true })
		const theirs = session("code_c", { owner: "ada@example.com" })
		const starting = session("code_d", { life: { _tag: "Starting" } })
		const ids = ["code_a", "code_b", "code_c", "code_d"]
		assert.isUndefined(steerableOf(ids, [ended, archived, theirs, starting], BEA))
		assert.isUndefined(steerableOf(["code_x"], [session("code_x")], undefined))
	})
})
