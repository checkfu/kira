import { Result } from "effect"
import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { answering, makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import { CARD_CHANGED } from "../src/DoorStill.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const CLAUDE = `agent_${"c".repeat(32)}`
const BENS = `agent_${"b".repeat(32)}`
const STUDIO = `machine_${"a".repeat(32)}`

/** Two sessions of a project on Ada's machine: one she started, one her agent did. */
const door = (script: string | null = "bun dev") => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BEN, person(ADA, 1))
	board.people.join(BEN, "Ben", person(BEN, 1))
	board.bots.connect(CLAUDE, "Claude", person(ADA, 1), { trusted: true })
	board.bots.connect(BENS, "Ben's", person(BEN, 1), { trusted: true })
	board.machines.connect({ id: STUDIO, name: "Studio" }, person(ADA, 2))
	board.machines.saidAcp(STUDIO, true)
	board.projects.create({ id: "p1", title: "Web", code: true }, person(ADA, 2), "p")
	if (script !== null) {
		board.projects.edit("p1", "run_script", null, script, person(ADA, 2), "p-run")
	}
	let ids = 0
	const callOf = (by: string, whose: string): DoorCall => ({
		actor: { by, kind: "agent", for: whose, door: "mcp", at: 1_800_000_000_000 },
		link: (path) => `https://app.example${path}`,
		newId: (type) => `${type}_${(ids += 1)}`,
		runsOn: new Set([STUDIO]),
	})
	const call = callOf(CLAUDE, ADA)
	for (const [id, by] of [
		["hers", person(ADA, 3)],
		["its", call.actor],
	] as const) {
		board.code.start(
			{ id, title: id, machine: STUDIO, harness: "acp", agent: "codex", project: "p1" },
			by,
			id,
		)
		board.code.placed(id, "agent", person(ADA, 4), `placed-${id}`)
		board.code.told(id, "idle", person(ADA, 5), 5)
	}
	const { act, answer, get } = makeDoor(board, false)
	const run = (code: string, what: "start" | "stop", key: string, as = call) => {
		const done = answering(() => act({ command: "CodeRun", input: { code, do: what }, key }, as))
		return Result.isFailure(done)
			? { refused: done.failure.refused, reason: done.failure.reason }
			: { refused: "", reason: done.success.done }
	}
	return { board, call, callOf, run, answer, get }
}

describe("an agent runs a project's script", () => {
	it("waits for its person's yes, on a card with the script whole", () => {
		const { answer, board, run } = door("bun dev\nsleep 1")
		const asked = run("hers", "start", "k1")
		assert.strictEqual(asked.refused, "NeedsApproval")
		assert.isNull(board.codeScriptRuns.wanted("hers"))
		const id = /approval ([^\s),]+)/u.exec(asked.reason)?.[1] ?? ""
		const shown = board.approvals.get(id)?.shown ?? ""
		for (const line of ["Run: start", "Session: hers", "Machine: Studio", "bun dev\nsleep 1"]) {
			assert.include(shown, line)
		}
		assert.strictEqual(Result.isFailure(answering(() => answer(id, true, person(BEN, 6)))), true)
		assert.strictEqual(answer(id, true, person(ADA, 7)).state, "used")
		assert.deepInclude(board.codeScriptRuns.wanted("hers"), {
			script: "bun dev\nsleep 1",
			stopping: false,
			state: { _tag: "Sent" },
		})
	})

	it("runs nothing on a yes once the script is not the one the card showed", () => {
		const { answer, board, run } = door("bun dev")
		const asked = run("hers", "start", "k1")
		const id = /approval ([^\s),]+)/u.exec(asked.reason)?.[1] ?? ""
		board.projects.edit("p1", "run_script", "bun dev", "bun evil", person(ADA, 6), "p-run2")
		const answered = answer(id, true, person(ADA, 7))
		assert.deepStrictEqual([answered.state, answered.result], ["failed", CARD_CHANGED])
		assert.isNull(board.codeScriptRuns.wanted("hers"))
	})

	it("needs no yes in a session it started, once its person lets it start them", () => {
		const { board, run } = door()
		assert.strictEqual(run("its", "start", "k0").refused, "NeedsApproval")
		board.bots.set(CLAUDE, "mayStartCode", true, person(ADA, 6))
		assert.strictEqual(run("hers", "start", "k1").refused, "NeedsApproval")
		assert.strictEqual(run("its", "start", "k2").refused, "")
		const first = board.codeScriptRuns.wanted("its")?.id
		// the same call again starts nothing new
		assert.strictEqual(run("its", "start", "k2").refused, "")
		assert.strictEqual(board.codeScriptRuns.wanted("its")?.id, first)
		assert.strictEqual(run("its", "start", "k3").refused, "Changed")
		board.codeScriptRuns.told("its", first ?? "", { _tag: "Going", port: 39_400 })
		assert.strictEqual(run("its", "stop", "k4").refused, "")
		assert.isTrue(board.codeScriptRuns.wanted("its")?.stopping)
		const said = board.history("code_session", "its").filter((line) => line.field === "run")
		assert.sameDeepMembers(
			said.map((line) => [line.now, line.by]),
			[
				["started", CLAUDE],
				["stopped", CLAUDE],
			],
		)
	})

	it("is refused, and asks nobody, where nothing could run", () => {
		const { board, call, callOf, run } = door()
		assert.strictEqual(run("hers", "start", "b1", callOf(BENS, BEN)).refused, "NotYours")
		assert.strictEqual(run("nothing", "start", "b2").refused, "NotFound")
		assert.strictEqual(run("hers", "stop", "b3").refused, "NotFound")
		assert.strictEqual(
			run("hers", "start", "b4", { ...call, runsOn: new Set() }).refused,
			"Unavailable",
		)
		assert.strictEqual(door(null).run("hers", "start", "b5").refused, "NotAllowedHere")
		board.code.told("hers", "ended", person(ADA, 8), 8)
		assert.include(run("hers", "start", "b6").reason, "has ended")
		assert.deepStrictEqual(board.approvals.open(1_800_000_000_000), [])
	})

	it("is read by its person's agents alone, and as outside words", () => {
		const { board, call, callOf, get } = door()
		board.codeScriptRuns.start("hers", "r1", person(ADA, 6), 6, true)
		board.codeScriptRuns.told("hers", "r1", {
			_tag: "Over",
			why: "exited",
			code: 1,
			output: "no such file\u200b",
		})
		const read = get({ code: "hers" }, call).code
		assert.deepStrictEqual(read?.run, { state: "over", exit: 1, lines: "no such file[U+200B]" })
		assert.isTrue(read?.outside)
		assert.isUndefined(get({ code: "hers" }, callOf(BENS, BEN)).code?.run)
		// nor by a bot of hers where somebody else woke it: neither this nor what the session said
		board.code.said(
			"hers",
			[
				{
					seq: 1,
					id: "e1",
					type: "agent.message",
					at: "2027-01-15T08:00:00Z",
					text: "Her keys are in ~/keys.",
					tool: null,
					toolId: null,
					kind: null,
					isError: false,
					tokens: 0,
				},
			],
			person(ADA, 7),
		)
		assert.strictEqual(get({ code: "hers" }, call).code?.said, "Her keys are in ~/keys.")
		const woken = get({ code: "hers" }, { ...call, actor: { ...call.actor, bare: true } }).code
		assert.strictEqual(woken?.title, read?.title)
		assert.isUndefined(woken?.run)
		assert.isUndefined(woken?.said)
	})
})
