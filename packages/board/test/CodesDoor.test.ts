import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { UNSURE_AFTER } from "../src/CodeWaiting.ts"
import { makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const CLAUDE = `agent_${"c".repeat(32)}`
const BENS = `agent_${"b".repeat(32)}`
const STUDIO = `machine_${"a".repeat(32)}`

/** A session of Ada's at rest on her machine, and an agent of hers that may start and speak to its own. */
const door = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BEN, person(ADA, 1))
	board.people.join(BEN, "Ben", person(BEN, 1))
	board.bots.connect(CLAUDE, "Claude", person(ADA, 1), { trusted: true })
	board.bots.connect(BENS, "Ben's", person(BEN, 1), { trusted: true })
	board.bots.set(CLAUDE, "mayStartCode", true, person(ADA, 1))
	board.machines.connect({ id: STUDIO, name: "Studio" }, person(ADA, 2))
	board.machines.saidAcp(STUDIO, true)
	board.projects.create({ id: "p1", title: "Web", code: true }, person(ADA, 2), "p")
	let ids = 0
	const callOf = (by: string, whose: string, at = 100): DoorCall => ({
		actor: { by, kind: "agent", for: whose, door: "mcp", at },
		link: (path) => `https://app.example${path}`,
		newId: (type) => `${type}_${(ids += 1)}`,
	})
	return { board, callOf, call: callOf(CLAUDE, ADA), ...makeDoor(board, false) }
}

const START = {
	command: "CodeStart",
	input: { harness: "acp", agent: "codex", prompt: "Tidy up", project: "Web" },
	key: "start",
} as const

describe("an agent reads the coding sessions of its person", () => {
	it("lists them as they stand, and none to another person's agent", () => {
		const { act, board, call, callOf, get } = door()
		const { code } = act(START, call)
		assert.isString(code)
		assert.strictEqual(act(START, call).code, code)
		assert.deepInclude(get({ codes: true }, call).codes, {
			sessions: [
				{
					id: code ?? "",
					title: "Tidy up",
					state: null,
					machine: "Studio",
					tool: "codex",
					project: "Web",
					startedAt: new Date(100).toISOString(),
					url: `https://app.example/code/${code}`,
				},
			],
			more: false,
		})
		assert.strictEqual(get({ code }, call).code?.tool, "codex")
		assert.deepStrictEqual(get({ codes: true }, callOf(BENS, BEN)).codes?.sessions, [])
		board.code.edit(code ?? "", "archived", false, true, person(ADA, 101), "away")
		assert.deepStrictEqual(get({ codes: true }, call).codes?.sessions, [])
		assert.strictEqual(get({ code }, call).code?.tool, "codex")
	})

	it("uses the saved tool name or the harness in both the list and the session", () => {
		const { board, call, get } = door()
		const local = { machine: STUDIO, harness: "acp", project: "p1" } as const
		board.code.start(
			{ ...local, id: "named", title: "Review", agent: "gemini", agentName: "Gemini CLI" },
			person(ADA, 3),
			"named",
		)
		board.code.start({ ...local, id: "older", title: "Earlier" }, person(ADA, 4), "older")
		board.code.host({ id: "cloud", title: "Test", prompt: "Run tests" }, person(ADA, 5), "cloud")
		const listed = get({ codes: true }, call).codes?.sessions
		for (const [code, tool] of [
			["named", "Gemini CLI"],
			["older", "acp"],
			["cloud", "pi"],
		] as const) {
			assert.strictEqual(listed?.find((session) => session.id === code)?.tool, tool)
			assert.strictEqual(get({ code }, call).code?.tool, tool)
		}
	})

	it("distinguishes a failed hosted start from a finished run whose reply could not be read", () => {
		const { board, call, get } = door()
		const code = "cloud"
		const read = () => get({ code }, call).code
		board.code.host({ id: code, title: "Test", prompt: "Run tests" }, person(ADA, 3), "cloud")
		board.code.fail(code, "refused", person(ADA, 4), "failed")
		assert.deepInclude(read(), { state: "ended", said: null })
		board.code.retry(code, person(ADA, 5), "retry")
		assert.isUndefined(read()?.said)
		board.code.attach(code, "run", person(ADA, 6), "attach")
		board.code.finished(code, 7, "finished")
		assert.strictEqual(read()?.state, "ended")
		assert.isUndefined(read()?.said)
	})

	it("says when something said to one is not with its agent yet", () => {
		const { act, board, call, callOf, get } = door()
		const id = act(START, call).code ?? ""
		board.code.placed(id, "agent", person(ADA, 101), "placed")
		board.code.told(id, "idle", person(ADA, 102), 102)
		const unread = (as = call) => get({ code: id }, as).code?.unread
		assert.isUndefined(unread())
		assert.strictEqual(
			act({ command: "CodeSay", input: { code: id, text: "Now the docs" }, key: "say" }, call).code,
			id,
		)
		assert.strictEqual(unread(), "waits")
		assert.strictEqual(get({ codes: true }, call).codes?.sessions[0]?.unread, "waits")
		// another person's agent may read the session, and is not told what waits in it
		assert.isUndefined(unread(callOf(BENS, BEN)))
		const [waiting] = board.codeWaiting.list(id, person(ADA, 103))
		board.codeWaiting.claim(waiting?.id ?? "", 103, "byItself")
		assert.strictEqual(unread(), "waits")
		// never heard of again: its person sends it, and nobody waits for it for ever
		assert.strictEqual(unread(callOf(CLAUDE, ADA, 103 + UNSURE_AFTER)), "held")
	})

	it("says when the first message holds up the ones behind it", () => {
		const { act, board, call, callOf, get } = door()
		const id = act(START, call).code ?? ""
		board.code.placed(id, "agent", person(ADA, 101), "placed")
		board.code.told(id, "idle", person(ADA, 102), 102)
		board.codeWaiting.add(
			{ id: "first", session: id, text: "While away", held: "offline" },
			person(ADA, 103),
		)
		act(
			{ command: "CodeSay", input: { code: id, text: "Behind it" }, key: "say" },
			callOf(CLAUDE, ADA, 104),
		)
		const check = (at: number, expected: "held" | "waits") => {
			const as = callOf(CLAUDE, ADA, at)
			assert.strictEqual(get({ code: id }, as).code?.unread, expected)
			assert.strictEqual(get({ codes: true }, as).codes?.sessions[0]?.unread, expected)
		}
		assert.isUndefined(board.codeWaiting.next(id))
		check(104, "held")
		board.codeWaiting.claim("first", 105, "pressed")
		check(105 + UNSURE_AFTER - 1, "waits")
		check(105 + UNSURE_AFTER, "held")
		board.codeWaiting.delivered("first")
		assert.strictEqual(board.codeWaiting.next(id)?.text, "Behind it")
		check(106 + UNSURE_AFTER, "waits")
	})

	it("stops only one it started itself, once whoever holds the board has stopped it", () => {
		const { act, board, call, callOf, stops } = door()
		const id = act(START, call).code ?? ""
		const stop = (code: string, key = "stop") => ({
			command: "CodeStop" as const,
			input: { code },
			key,
		})
		// not begun, so there is nothing to stop yet
		assert.isUndefined(stops(stop(id), call))
		board.code.placed(id, "agent", person(ADA, 101), "placed")
		assert.strictEqual(stops(stop(id), call)?.id, id)
		// its person's own session, and one of another person's, are not its to stop
		board.code.start(
			{ id: "code_own", title: "Mine", machine: STUDIO, harness: "acp", project: "p1" },
			person(ADA, 102),
			"own",
		)
		board.code.placed("code_own", "agent", person(ADA, 103), "own-placed")
		assert.isUndefined(stops(stop("code_own"), call))
		assert.throws(() => act(stop("code_own"), call), /started yourself/u)
		assert.isUndefined(stops(stop(id), callOf(BENS, BEN)))
		assert.throws(() => act(stop(id), callOf(BENS, BEN)), /started yourself/u)
		// nobody asked its machine, or its machine could not: nothing is said to have stopped
		assert.throws(() => act(stop(id), call), /can't be stopped from here/u)
		assert.throws(
			() => act(stop(id), { ...call, stopped: new Map([[id, "Its machine is off."]]) }),
			/machine is off/u,
		)
		assert.strictEqual(act(stop(id), { ...call, stopped: new Map([[id, null]]) }).code, id)
		// sent again with the same key, it is not stopped a second time
		assert.isUndefined(stops(stop(id), call))
		assert.strictEqual(act(stop(id), call).code, id)
	})
})
