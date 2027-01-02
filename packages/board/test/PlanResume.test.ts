import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { PLAN_IS_BACK } from "../src/CarryOn.ts"
import type { CodeEvent } from "../src/CodeFeed.ts"
import { UNSURE_AFTER } from "../src/CodeWaiting.ts"
import { person } from "../src/Values.ts"
import { refusedAs } from "./refused.ts"
import { memory } from "./sqlite.ts"

// A session on a person's machine that stopped at their plan's limit goes on by itself once the plan
// can be used again: only where they asked for it, once, and not when anything else came first.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const MINI = `machine_${"a".repeat(32)}`
const ID = "code_1"
const RESETS = 1_800_000_000_000
const ada = (at: number) => person(ADA, at)

const event = (seq: number, type: string, more: Partial<CodeEvent> = {}): CodeEvent => ({
	seq,
	id: `${ID}-${seq}`,
	type,
	at: "2027-01-01T00:00:00Z",
	text: "",
	tool: null,
	toolId: null,
	kind: null,
	isError: false,
	tokens: 0,
	...more,
})

const STOPPED = [
	event(1, "user.message", { text: "Build it" }),
	event(2, "session.status_running"),
	event(3, "session.error", { kind: "plan_limit", isError: true, resets: RESETS }),
	event(4, "session.status_idle", { text: "end_turn" }),
]

const stopped = (events: ReadonlyArray<CodeEvent> = STOPPED) => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", ada(1))
	board.people.invite(BEN, ada(1))
	board.people.join(BEN, "Ben", person(BEN, 1))
	board.machines.connect({ id: MINI, name: "Studio" }, ada(2))
	board.machines.saidAcp(MINI, true)
	board.code.start({ id: ID, title: "Go", machine: MINI, harness: "acp" }, ada(3), "s")
	board.code.placed(ID, "agent", ada(4), "p")
	board.code.told(ID, "working", ada(5), 5)
	board.code.said(ID, events, ada(6))
	board.code.told(ID, "idle", ada(7), 7)
	const resumesAt = () => board.code.get(ID)?.resumesAt
	return { board, resumesAt }
}
const waiting = () => {
	const made = stopped()
	made.board.codeWaiting.resume(ID, RESETS, ada(10))
	return made
}

describe("a session that goes on after its plan's limit", () => {
	it("does nothing by itself until its person asks, and asked twice it is one message", () => {
		const { board, resumesAt } = stopped()
		assert.isNull(resumesAt())
		assert.deepStrictEqual(board.codeWaiting.resumes(), [])
		assert.strictEqual(board.codeWaiting.resume(ID, RESETS, ada(10)).resumesAt, RESETS)
		board.codeWaiting.resume(ID, RESETS, ada(11))
		const [one, ...more] = board.codeWaiting.resumes()
		assert.deepStrictEqual([one?.text, one?.notBefore, more.length], [PLAN_IS_BACK, RESETS, 0])
		// it is kira's word, never shown as one its person wrote
		assert.deepStrictEqual(board.codeWaiting.list(ID, ada(12)), [])
	})

	it("is taken only once its time has come, and by one of two that ask", () => {
		const { board } = waiting()
		const id = board.codeWaiting.resumes()[0]?.id ?? ""
		assert.isUndefined(board.codeWaiting.claim(id, RESETS - 1, "byItself"))
		assert.isDefined(board.codeWaiting.claim(id, RESETS, "byItself"))
		assert.isUndefined(board.codeWaiting.claim(id, RESETS + 1, "byItself"))
		// on its way now, it can't be called off; its end never heard, it may be sent again under its name
		assert.strictEqual(
			refusedAs(() => board.codeWaiting.resume(ID, null, ada(RESETS + 1))),
			"Changed",
		)
		assert.isDefined(board.codeWaiting.claim(id, RESETS + UNSURE_AFTER, "byItself"))
		// the turn it began says it arrived
		board.code.said(ID, [event(5, "user.message")], ada(RESETS + 2))
		assert.deepStrictEqual(board.codeWaiting.resumes(), [])
	})

	it("is called off by its person", () => {
		const { board, resumesAt } = waiting()
		assert.isNull(board.codeWaiting.resume(ID, null, ada(11)).resumesAt)
		assert.isNull(resumesAt())
		assert.deepStrictEqual(board.codeWaiting.resumes(), [])
	})

	it("is dropped when its person writes first, or the session is put away or ended", () => {
		const ways = {
			"written, to wait": (board) =>
				void board.codeWaiting.add({ id: "w", session: ID, text: "Stop there" }, ada(11)),
			"written, and read": (board) => board.code.said(ID, [event(5, "user.message")], ada(11)),
			"started over": (board) => board.code.said(ID, [event(5, "session.started_over")], ada(11)),
			archived: (board) => void board.code.edit(ID, "archived", false, true, ada(11), "a"),
			"asked to end": (board) => void board.code.askEnd(ID, 11),
			ended: (board) => void board.code.told(ID, "ended", ada(11), 11),
		} satisfies Readonly<Record<string, (board: ReturnType<typeof makeBoard>) => void>>

		for (const [way, happens] of Object.entries(ways)) {
			const { board, resumesAt } = waiting()
			happens(board)
			assert.isNull(resumesAt(), way)
			assert.deepStrictEqual(board.codeWaiting.resumes(), [], way)
		}
	})

	it("stays when its machine says the same turn again, or its connector was started again", () => {
		const { board, resumesAt } = waiting()
		board.code.said(ID, STOPPED, ada(11))
		board.codeWaiting.holdAll(ID, "offline")
		assert.strictEqual(resumesAt(), RESETS)
		assert.isDefined(
			board.codeWaiting.claim(board.codeWaiting.resumes()[0]?.id ?? "", RESETS, "byItself"),
		)
	})

	it("holds back what another session says meanwhile, and not what its person writes", () => {
		const { board } = waiting()
		board.codeWaiting.fromHelper(ID, "h", { text: "done", by: ADA, at: 11 })
		assert.isUndefined(board.codeWaiting.next(ID))
		board.codeWaiting.add({ id: "w", session: ID, text: "Stop there" }, ada(12))
		assert.isDefined(board.codeWaiting.next(ID))
	})

	it("is refused where no such stop stands, and to anyone else", () => {
		const { board } = stopped()
		assert.strictEqual(
			refusedAs(() => board.codeWaiting.resume(ID, RESETS, person(BEN, 10))),
			"NotFound",
		)
		assert.strictEqual(
			refusedAs(() => board.codeWaiting.resume(ID, RESETS + 1, ada(10))),
			"Changed",
		)
		// its agent did not say when: no time is made up
		const silent = stopped(STOPPED.map(({ resets: _, ...each }) => each))
		assert.strictEqual(
			refusedAs(() => silent.board.codeWaiting.resume(ID, RESETS, ada(10))),
			"Changed",
		)
		// it went on since
		board.code.said(ID, [event(5, "user.message")], ada(11))
		assert.strictEqual(
			refusedAs(() => board.codeWaiting.resume(ID, RESETS, ada(12))),
			"Changed",
		)
	})
})
