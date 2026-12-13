import { assert, describe, it } from "vitest"
import { actorOf } from "../src/Bots.ts"
import { makeBoard } from "../src/Board.ts"
import { migrate } from "../src/Sql.ts"
import { MIGRATIONS } from "../src/Tables.ts"
import { isRefused } from "../src/Refused.ts"
import type { RefusalTag } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const ada = (at = 10) => person(ADA, at)
const claude = actorOf(ADA, `agent_${"c".repeat(32)}`, "mcp", 20)
const bob = person(BOB, 30)
const MINI = { id: `machine_${"a".repeat(32)}`, name: "Studio Mac mini" } as const
const NEW = { id: "s1", title: "Fix login", prompt: "Fix the login page" } as const

const refused = (tag: RefusalTag, work: () => void) => {
	try {
		work()
	} catch (error) {
		assert.strictEqual(isRefused(error) ? error.tag : String(error), tag)
		return
	}
	assert.fail(`expected ${tag}`)
}
/** A row as a machine's session was kept: nothing writes one now, and each still reads. */
const old = (
	sql: ReturnType<typeof memory>,
	id: string,
	columns: {
		readonly terminal?: string
		readonly state?: string
		readonly startFailed?: string
	} = {},
) => {
	sql.run(
		"INSERT OR IGNORE INTO machines (id, owner, name, connected_at) VALUES (?, ?, 'Studio', 1)",
		MINI.id,
		ADA,
	)
	sql.run(
		`INSERT INTO code_sessions (id, owner, title, harness, machine, terminal, state, start_failed, created_at, updated_at)
		VALUES (?, ?, ?, 'claude-code', ?, ?, ?, ?, 5, 6)`,
		id,
		ADA,
		id,
		MINI.id,
		columns.terminal ?? null,
		columns.state ?? null,
		columns.startFailed ?? null,
	)
}

const board = () => {
	const sql = memory()
	const made = makeBoard(sql)
	made.people.join(ADA, "Ada", person(ADA, 1))
	made.people.invite(BOB, person("ada@example.com", 1))
	made.people.join(BOB, "Bob", person(BOB, 1))
	return { ...made, sql }
}

describe("code sessions", () => {
	it("starts once for its person, keeping the prompt, and a retry answers the same session", () => {
		const { code } = board()
		const started = code.host(NEW, claude, "k1")
		assert.strictEqual(started.owner, ADA)
		assert.strictEqual(started.prompt, "Fix the login page")
		assert.deepStrictEqual(code.host(NEW, ada(), "k2"), started)
		refused("NotYours", () => code.host(NEW, bob, "k3"))
		refused("BadInput", () => code.host({ ...NEW, id: "s2", title: " " }, ada(), "k4"))
	})

	it("only its owner renames, moves, archives or undoes it", () => {
		const { code, projects, undo, history } = board()
		code.host(NEW, ada(), "k1")
		projects.create({ id: "p", title: "Plan" }, ada(), "k2")
		refused("NotYours", () => code.edit("s1", "title", "Fix login", "Mine", bob, "k3"))
		code.edit("s1", "project", null, "p", claude, "k4")
		const renamed = code.edit("s1", "title", "Fix login", "Fix sign-in", ada(), "k5")
		assert.strictEqual(renamed.title, "Fix sign-in")
		const [, , rename] = history("code_session", "s1")
		refused("NotYours", () => undo(rename?.seq ?? 0, bob, "k6"))
		undo(rename?.seq ?? 0, ada(), "k7")
		assert.strictEqual(code.get("s1")?.title, "Fix login")
		code.edit("s1", "archived", false, true, ada(), "k8")
		refused("Archived", () => code.edit("s1", "title", "Fix login", "Again", ada(), "k9"))
		refused("HasChildren", () => {
			projects.edit("p", "archived", false, true, ada(), "k10")
			projects.purge("p", ada(), "k11")
		})
	})

	it("lists a person's sessions, newest first, a page at a time", () => {
		const { code } = board()
		code.host(NEW, ada(10), "k1")
		code.host({ ...NEW, id: "s2" }, ada(20), "k2")
		code.host({ ...NEW, id: "s3" }, bob, "k3")
		const first = code.list(ADA, {}, { take: 1 })
		assert.deepStrictEqual(
			first.entries.map((each) => each.id),
			["s2"],
		)
		const second = code.list(ADA, {}, { take: 1, after: first.cursor ?? "" })
		assert.deepStrictEqual([second.entries.map((each) => each.id), second.cursor], [["s1"], null])
	})

	it("a workspace from before keeps its machine sessions and loses the hosted runner's", () => {
		const sql = memory()
		// as it stood before the step that dropped them: the runner's columns, and a session with
		// no machine. The step is found by what it makes, so a later migration does not move it.
		const step = MIGRATIONS.findIndex((migration) => migration.includes("code_sessions_kept"))
		assert.isAtLeast(step, 0)
		migrate(sql, MIGRATIONS.slice(0, step))
		sql.run("INSERT INTO people (email, name, joined_at) VALUES (?, 'Ada', 1)", ADA)
		sql.run(
			"INSERT INTO machines (id, owner, name, connected_at) VALUES (?, ?, 'Studio', 1)",
			MINI.id,
			ADA,
		)
		const insert = `INSERT INTO code_sessions (id, owner, title, prompt, harness, model, checkfu, machine, terminal, state, asked_in, created_at, updated_at)
			VALUES (?, ?, ?, 'Fix it', ?, ?, ?, ?, ?, ?, ?, 5, 6)`
		sql.run(insert, "hosted", ADA, "Hosted", "pi", "m", "cf_1", null, null, null, null)
		sql.run(insert, "mine", ADA, "Mine", "claude-code", null, null, MINI.id, "t7", "idle", "m1")
		const { code, backup } = makeBoard(sql)
		assert.deepStrictEqual(
			code.list(ADA, { archived: true }, { take: 10 }).entries.map((each) => each.id),
			["mine"],
		)
		const kept = code.get("mine")
		assert.deepStrictEqual(
			[kept?.machine, kept?.life, kept?.askedIn, kept?.prompt, kept?.createdAt],
			[MINI.id, { _tag: "Running", terminal: "t7", standing: "idle" }, "m1", "Fix it", 5],
		)
		// the runner's columns came back later, empty: what the hosted session held is gone
		const [row] = backup().tables["code_sessions"] ?? []
		assert.deepStrictEqual(
			["model", "checkfu", "failure"].map((column) => (row ?? {})[column]),
			[null, null, null],
		)
		// a terminal is still one session's alone, and a purged message still asks nothing
		assert.throws(() =>
			sql.run(
				"INSERT INTO code_sessions (id, owner, title, harness, machine, terminal, created_at, updated_at) VALUES ('x', ?, 'X', 'codex', ?, 't7', 1, 1)",
				ADA,
				MINI.id,
			),
		)
	})

	it("a machine session's row is the same after the table is made again for hosted sessions", () => {
		const sql = memory()
		const step = MIGRATIONS.findLastIndex((migration) => migration.includes("code_sessions_kept"))
		migrate(sql, MIGRATIONS.slice(0, step))
		sql.run("INSERT INTO people (email, name, joined_at) VALUES (?, 'Ada', 1)", ADA)
		sql.run(
			"INSERT INTO machines (id, owner, name, connected_at) VALUES (?, ?, 'Studio', 1)",
			MINI.id,
			ADA,
		)
		sql.run(
			`INSERT INTO code_sessions (id, owner, title, prompt, project, harness, machine, terminal, state, start_failed, asked_in, archived, created_at, updated_at)
			VALUES ('mine', ?, 'Mine', 'Fix it', NULL, 'claude-code', ?, 't7', 'idle', NULL, 'm1', 1, 5, 6)`,
			ADA,
			MINI.id,
		)
		const before = sql.all("SELECT * FROM code_sessions")
		migrate(sql, MIGRATIONS)
		const after = sql.all("SELECT * FROM code_sessions")
		assert.deepStrictEqual(
			after,
			before.map((row) =>
				// and the columns later versions added, empty
				Object.assign({}, row, {
					model: null,
					checkfu: null,
					failure: null,
					said: null,
					unsent: null,
					issue: null,
					bot: null,
					standing: null,
					task: null,
					told: 0,
					woken_at: null,
					ended_why: null,
					asked_by: null,
					thread: null,
					reviewed: 0,
				}),
			),
		)
		// a terminal is still one session's alone
		assert.throws(() =>
			sql.run(
				"INSERT INTO code_sessions (id, owner, title, harness, machine, terminal, created_at, updated_at) VALUES ('x', ?, 'X', 'codex', ?, 't7', 1, 1)",
				ADA,
				MINI.id,
			),
		)
	})

	it("a backup taken before hosted sessions restores, its machine session as it was", () => {
		const sql = memory()
		const made = makeBoard(sql)
		made.people.join(ADA, "Ada", person(ADA, 1))
		// a session from when one ran on a person's machine: nothing writes such a row now
		sql.run(
			"INSERT INTO machines (id, owner, name, connected_at) VALUES (?, ?, 'Studio', 1)",
			MINI.id,
			ADA,
		)
		sql.run(
			`INSERT INTO code_sessions (id, owner, title, prompt, harness, machine, terminal, created_at, updated_at)
			VALUES (?, ?, 'Fix login', 'Fix the login page', 'claude-code', ?, 't7', 5, 6)`,
			NEW.id,
			ADA,
			MINI.id,
		)
		const taken = made.backup()
		// as an older Kira wrote it: the session's rows without the three later columns
		const older = {
			...taken,
			tables: {
				...taken.tables,
				code_sessions: (taken.tables["code_sessions"] ?? []).map(
					({ model: _m, checkfu: _c, failure: _f, ...row }) => row,
				),
			},
		}
		const copy = makeBoard(memory())
		copy.restore(older)
		assert.deepStrictEqual(copy.code.get(NEW.id), made.code.get(NEW.id))
		assert.deepStrictEqual(copy.code.get(NEW.id)?.life, {
			_tag: "Running",
			terminal: "t7",
			standing: null,
		})
	})

	describe("on the host", () => {
		const HOSTED = { id: "h1", title: "Fix login", prompt: "Fix the login bug", model: "sonnet" }

		it("starts with no machine, and is the caller's own", () => {
			const { code } = board()
			const session = code.host(HOSTED, ada(1), "k1")
			assert.deepStrictEqual(
				[session.owner, session.machine, session.harness, session.model, session.life],
				[ADA, null, "pi", "sonnet", { _tag: "Starting" }],
			)
			// started again it is the same session; someone else's id is refused
			assert.strictEqual(code.host(HOSTED, ada(2), "k2").createdAt, session.createdAt)
			refused("NotYours", () => code.host(HOSTED, bob, "k3"))
		})

		it("takes one run from the host, never another", () => {
			const { code } = board()
			code.host(HOSTED, ada(1), "k1")
			assert.deepStrictEqual(code.attach("h1", "run_1", ada(2), "k2").life, {
				_tag: "Hosted",
				run: "run_1",
				ended: false,
				standing: null,
			})
			assert.deepStrictEqual(code.attach("h1", "run_1", ada(3), "k3").life._tag, "Hosted")
			refused("IdTaken", () => code.attach("h1", "run_2", ada(4), "k4"))
			refused("IdTaken", () => code.fail("h1", "refused", ada(5), "k5"))
		})

		it("waits for a run until one starts; a failed start waits for its owner to try again", () => {
			const { code, sql } = board()
			code.host(HOSTED, ada(1), "k1")
			const waiting = () => code.unstarted(10).map((session) => session.id)
			assert.deepStrictEqual(waiting(), ["h1"])
			refused("BadInput", () => code.retry("h1", ada(2), "r0"))
			assert.deepStrictEqual(code.fail("h1", "unreachable", ada(2), "k2").life, {
				_tag: "NotStarted",
				why: "unreachable",
			})
			// a start that failed is not asked for again until its owner says so
			assert.deepStrictEqual(waiting(), [])
			refused("NotYours", () => code.retry("h1", bob, "r1"))
			assert.deepStrictEqual(code.retry("h1", ada(3), "r2").life, { _tag: "Starting" })
			assert.deepStrictEqual(waiting(), ["h1"])
			assert.deepStrictEqual(code.attach("h1", "run_1", ada(4), "k4").life._tag, "Hosted")
			assert.deepStrictEqual(waiting(), [])
			refused("IdTaken", () => code.retry("h1", ada(5), "r3"))
			// an archived session, and one on a machine, wait for no run
			code.host({ ...HOSTED, id: "h2" }, ada(6), "k6")
			code.edit("h2", "archived", false, true, ada(7), "k7")
			old(sql, NEW.id)
			assert.deepStrictEqual(waiting(), [])
		})

		it("is looked over by its person once it has ended, and that can be undone", () => {
			const { code, records } = board()
			code.host(HOSTED, ada(1), "k1")
			// not before it ran and ended
			refused("BadInput", () => code.edit("h1", "reviewed", false, true, ada(2), "r1"))
			code.attach("h1", "run_1", ada(3), "k3")
			refused("BadInput", () => code.edit("h1", "reviewed", false, true, ada(4), "r2"))
			code.finished("h1", 5, "finished")
			// a bot may not say so for its person, nor anyone else for its owner
			refused("PeopleOnly", () => code.edit("h1", "reviewed", false, true, claude, "r3"))
			refused("NotYours", () => code.edit("h1", "reviewed", false, true, bob, "r4"))
			assert.isFalse(code.get("h1")?.reviewed)
			assert.isTrue(code.edit("h1", "reviewed", false, true, ada(6), "r5").reviewed)
			assert.isTrue(
				code.list(ADA, {}, { take: 10 }).entries.find((each) => each.id === "h1")?.reviewed,
			)
			// a change like any other: in its history, and put back by undo
			const line = records.history("code_session", "h1").find((each) => each.field === "reviewed")
			assert.strictEqual(line?.now, true)
			records.undo(line?.seq ?? 0, ada(7), "u1")
			assert.isFalse(code.get("h1")?.reviewed)
		})

		it("runs three of a person's at a time: the next waits, oldest first, for one to end", () => {
			const { code } = board()
			const host = (id: string, who: string, at: number) =>
				code.host({ id, title: id, prompt: "Go" }, person(who, at), `k${id}`)
			for (const [n, id] of ["a1", "a2", "a3"].entries()) {
				host(id, ADA, n + 1)
				code.attach(id, `run_${id}`, ada(n + 1), `r${id}`)
			}
			host("a4", ADA, 4)
			host("a5", ADA, 5)
			host("b1", BOB, 6)
			assert.strictEqual(code.slotsTaken(ADA), 3)
			// Ada's wait; Bob's own slots are free
			assert.deepStrictEqual(
				code.unstarted(10).map((each) => each.id),
				["b1"],
			)
			// one of Ada's ends: her oldest waiting one takes its slot, and only that one
			code.finished("a2", 7, "stopped")
			assert.deepStrictEqual(
				code.unstarted(10).map((each) => each.id),
				["a4", "b1"],
			)
		})

		it("says which are queued: exactly those tending will not start yet, in the list and alone", () => {
			const { code } = board()
			const host = (id: string, at: number) =>
				code.host({ id, title: id, prompt: "Go" }, person(ADA, at), `k${id}`)
			host("a1", 1)
			code.attach("a1", "run_a1", ada(1), "ra1")
			host("a2", 2)
			code.attach("a2", "run_a2", ada(2), "ra2")
			for (const [n, id] of ["a3", "a4", "a5"].entries()) {
				host(id, n + 3)
			}
			const queued = (owner: string | null) =>
				code
					.list(owner, {}, { take: 20 })
					.entries.filter((each) => each.waitsForSlot)
					.map((each) => each.id)
					.sort()
			assert.deepStrictEqual(queued(ADA), ["a4", "a5"])
			assert.deepStrictEqual(queued(null), ["a4", "a5"])
			assert.deepStrictEqual(
				code.unstarted(10).map((each) => each.id),
				["a3"],
			)
			assert.deepStrictEqual(
				["a1", "a3", "a4"].map((id) => code.waitsForSlot(id)),
				[false, false, true],
			)
			// one ends: the oldest queued is next, and only it
			code.finished("a1", 9, "finished")
			assert.deepStrictEqual(queued(ADA), ["a5"])
		})

		it("starts exactly one in a pass for a person with two going and three waiting", () => {
			const { code } = board()
			const host = (id: string, at: number) =>
				code.host({ id, title: id, prompt: "Go" }, person(ADA, at), `k${id}`)
			host("a1", 1)
			code.attach("a1", "run_a1", ada(1), "ra1")
			host("a2", 2)
			code.attach("a2", "run_a2", ada(2), "ra2")
			host("a3", 3)
			host("a4", 4)
			host("a5", 5)
			assert.deepStrictEqual(
				code.unstarted(10).map((each) => each.id),
				["a3"],
			)
		})

		it("is said to have ended once the host says so, and stays so; only one with a run", () => {
			const { code, sql } = board()
			code.host(HOSTED, ada(1), "k1")
			// no run yet: nothing to have ended, said in words
			refused("BadInput", () => code.finished("h1", 2, "finished"))
			old(sql, NEW.id)
			refused("BadInput", () => code.finished(NEW.id, 2, "finished"))
			refused("NotFound", () => code.finished("nope", 2, "finished"))
			code.attach("h1", "run_1", ada(3), "k3")
			assert.deepStrictEqual(code.finished("h1", 9, "finished").life, {
				_tag: "Hosted",
				run: "run_1",
				ended: true,
				standing: null,
			})
			assert.strictEqual(code.get("h1")?.endedWhy, "finished")
			// said again it changes nothing, not even when it was said, nor why
			const again = code.finished("h1", 20, "stopped")
			assert.deepStrictEqual(
				[again.life._tag, again.updatedAt, again.endedWhy],
				["Hosted", 9, "finished"],
			)
			assert.deepStrictEqual(
				code.list(ADA, {}, { take: 10 }).entries.find((each) => each.id === "h1")?.life,
				{ _tag: "Hosted", run: "run_1", ended: true, standing: null },
			)
		})

		it("stands as the server last saw it: a reading with its time, no history, none once over", () => {
			const { code, history, sql } = board()
			code.host(HOSTED, ada(1), "k1")
			// no run yet, or on a machine: nothing stands
			refused("BadInput", () => code.stood("h1", "working", 2))
			old(sql, NEW.id)
			refused("BadInput", () => code.stood(NEW.id, "working", 2))
			refused("NotFound", () => code.stood("nope", "working", 2))
			code.attach("h1", "run_1", ada(3), "k3")
			const working = code.stood("h1", "working", 5)
			assert.deepStrictEqual(
				[working.life, working.updatedAt],
				[{ _tag: "Hosted", run: "run_1", ended: false, standing: "working" }, 5],
			)
			// said again it changes nothing, not even when; a new standing is kept with its time
			assert.strictEqual(code.stood("h1", "working", 7).updatedAt, 5)
			const waiting = code.stood("h1", "waiting", 8)
			assert.deepStrictEqual(
				[waiting.life, waiting.updatedAt],
				[{ _tag: "Hosted", run: "run_1", ended: false, standing: "waiting" }, 8],
			)
			assert.strictEqual(
				code.list(ADA, {}, { take: 10 }).entries.find((each) => each.id === "h1")?.life._tag,
				"Hosted",
			)
			assert.ok(!history("code_session", "h1").some((line) => line.field === "state"))
			// over, it stands no way, and nothing makes it stand again
			assert.deepStrictEqual(code.finished("h1", 9, "finished").life, {
				_tag: "Hosted",
				run: "run_1",
				ended: true,
				standing: null,
			})
			refused("BadInput", () => code.stood("h1", "idle", 10))
		})
	})

	describe("from when a session ran on a person's machine", () => {
		it("reads each life such a row can hold, and nothing starts one again", () => {
			const sql = memory()
			const { code, people } = makeBoard(sql)
			people.join(ADA, "Ada", person(ADA, 1))
			old(sql, "waiting")
			old(sql, "failed", { state: "ended", startFailed: "tool_missing" })
			old(sql, "running", { terminal: "t1", state: "working" })
			old(sql, "bare", { terminal: "t2" })
			old(sql, "over", { terminal: "t3", state: "ended" })
			assert.deepStrictEqual(
				["waiting", "failed", "running", "bare", "over"].map((id) => code.get(id)?.life),
				[
					{ _tag: "Starting" },
					{ _tag: "NotStarted", why: "tool_missing" },
					{ _tag: "Running", terminal: "t1", standing: "working" },
					{ _tag: "Running", terminal: "t2", standing: null },
					{ _tag: "Ended", terminal: "t3" },
				],
			)
			assert.deepStrictEqual(
				[code.get("running")?.machine, code.get("running")?.harness, code.get("running")?.model],
				[MINI.id, "claude-code", null],
			)
			// its owner still renames it and puts it away; its start is never tried again
			code.edit("failed", "title", "failed", "Old one", ada(), "k1")
			refused("BadInput", () => code.retry("failed", ada(), "k2"))
		})

		it("leaves out a session whose columns hold no life, and says which", () => {
			const sql = memory()
			const said: Array<string> = []
			const { code, people } = makeBoard(sql, (line) => said.push(line))
			people.join(ADA, "Ada", person(ADA, 1))
			old(sql, "m1")
			// what nothing ever wrote: at work, with no terminal to be at work in
			old(sql, "m2", { state: "working" })
			assert.deepStrictEqual(
				code.list(ADA, {}, { take: 10 }).entries.map((each) => each.id),
				["m1"],
			)
			assert.strictEqual(code.get("m2"), undefined)
			assert.ok(said.every((line) => line.includes("m2")))
			assert.strictEqual(said.length, 2)
		})
	})

	it("lists everyone's sessions when asked, and a person's own otherwise", () => {
		const { code } = board()
		code.host({ ...NEW, id: "m1" }, ada(), "k1")
		code.host({ ...NEW, id: "m2", title: "Bob's" }, bob, "k2")
		assert.deepStrictEqual(
			code.list(ADA, {}, { take: 10 }).entries.map((each) => each.id),
			["m1"],
		)
		assert.deepStrictEqual(
			code.list(null, {}, { take: 10 }).entries.map((each) => [each.id, each.owner]),
			[
				["m2", BOB],
				["m1", ADA],
			],
		)
	})
})

/** A board with Ada's hosted session code_s, its run started. */
const hosted = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", ada(1))
	board.code.host(
		{ id: "code_s", title: "Fix it", project: null, prompt: "Fix it" },
		ada(2),
		"h",
		null,
	)
	board.code.attach("code_s", "sesn_run", ada(3), "a")
	return board
}

describe("what is said to a hosted session", () => {
	it("waits only until it is sent or dropped, and a backup never holds it", () => {
		const board = hosted()
		board.code.say("code_s", { id: "say_1", text: "the secret plan" }, claude, "s1")
		// said again with the same key: once
		board.code.say("code_s", { id: "say_1", text: "the secret plan" }, claude, "s1")
		assert.deepStrictEqual(
			board.code.unsaid(10).map((each) => [each.id, each.text, each.at]),
			[["say_1", "the secret plan", 20]],
		)
		assert.notInclude(JSON.stringify(board.backup()), "the secret plan")
		// dropped: gone, and its history says something said was not sent, never what
		board.code.dropped("say_1", ada(40))
		board.code.dropped("say_1", ada(41))
		assert.deepStrictEqual(board.code.unsaid(10), [])
		const lines = board.history("code_session", "code_s")
		assert.deepStrictEqual(
			lines
				.filter((line) => line.field === "said" || line.field === "unsent")
				.map((line) => [line.field, line.by]),
			[
				["said", claude.by],
				["unsent", ADA],
			],
		)
		assert.notInclude(JSON.stringify(lines), "the secret plan")
	})

	it("is said only to a run that started and has not ended, by its person or their bots", () => {
		const board = hosted()
		refused("NotYours", () => board.code.say("code_s", { id: "say_b", text: "hi" }, bob, "b"))
		board.code.finished("code_s", 50, "finished")
		refused("BadInput", () => board.code.say("code_s", { id: "say_e", text: "hi" }, ada(51), "e"))
		assert.deepStrictEqual(board.code.unsaid(10), [])
	})
})
