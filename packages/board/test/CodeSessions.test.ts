import * as Schema from "effect/Schema"
import { assert, describe, it } from "vitest"
import { actorOf } from "../src/Bots.ts"
import { backup } from "../src/Backup.ts"
import { makeBoard } from "../src/Board.ts"
import type { CodeEvent } from "../src/CodeFeed.ts"
import {
	EVENT_TEXT_MOST,
	EVENTS_PAGE,
	FORGET_AGAIN,
	HARNESS_LABELS,
	SESSION_EVENTS_MOST,
	SHOWN_MOST,
	startFailedWords,
	terminalIn,
} from "../src/CodeSessions.ts"
import { migrate, rows } from "../src/Sql.ts"
import { MIGRATIONS } from "../src/Tables.ts"
import { isRefused } from "../src/Refused.ts"
import type { RefusalTag } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory, unmigrated } from "./sqlite.ts"

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const ada = (at = 10) => person(ADA, at)
const claude = actorOf(ADA, `agent_${"c".repeat(32)}`, "mcp", 20)
const bob = person(BOB, 30)
const MINI = { id: `machine_${"a".repeat(32)}`, name: "Studio Mac mini" } as const
const LAPTOP = { id: `machine_${"b".repeat(32)}`, name: "Laptop" } as const
const NEW = {
	id: "s1",
	title: "Fix login",
	prompt: "Fix the login page",
	machine: MINI.id,
	harness: "acp",
} as const

const refused = (tag: RefusalTag, work: () => void) => {
	try {
		work()
	} catch (error) {
		assert.strictEqual(isRefused(error) ? error.tag : String(error), tag)
		return
	}
	assert.fail(`expected ${tag}`)
}
const board = () => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", person(ADA, 1))
	made.people.invite(BOB, person("ada@example.com", 1))
	made.people.join(BOB, "Bob", person(BOB, 1))
	made.machines.connect(MINI, person(ADA, 2))
	made.machines.saidAcp(MINI.id, true)
	made.machines.connect(LAPTOP, person(BOB, 2))
	made.machines.saidAcp(LAPTOP.id, true)
	return made
}

const sqlPayloads = (sql: ReturnType<typeof memory>) =>
	sql.all("SELECT payload FROM session_events")

const event = (seq: number, text = "said") => ({
	seq,
	id: `e${seq}`,
	type: "agent.message",
	at: "2026-12-17T00:00:00.000Z",
	text,
	tool: null,
	toolId: null,
	kind: null,
	isError: false,
	tokens: 0,
})

describe("code sessions", () => {
	it("keeps what an agent said once, in pages, with a long text cut and the oldest dropped past the most", () => {
		const { code } = board()
		code.start(NEW, ada(), "k1")
		code.said("s1", [event(1), event(2), event(2), event(1, "again")], ada())
		assert.deepStrictEqual(
			code.eventsOf("s1", 0).map((each) => each.seq),
			[1, 2],
		)
		assert.deepStrictEqual(
			code.eventsOf("s1", 1).map((each) => each.seq),
			[2],
		)
		code.said("s1", [event(3, "x".repeat(EVENT_TEXT_MOST + 10))], ada())
		const cut = code.eventsOf("s1", 2)[0]
		assert.strictEqual(cut?.text.length, EVENT_TEXT_MOST + " [cut]".length)
		// past the most, the oldest go, and one read gives a page
		code.said(
			"s1",
			Array.from({ length: SESSION_EVENTS_MOST + 5 }, (_, at) => event(at + 4)),
			ada(),
		)
		const first = code.eventsOf("s1", 0)
		assert.strictEqual(first.length, EVENTS_PAGE)
		assert.strictEqual(first[0]?.seq, 9)
	}, 60_000)

	it("gives what an ask says to its person to nobody else, and keeps it only until the ask is over", () => {
		const whole = {
			title: "Terminal",
			input: "PASSWORD=hunter2 mysql",
			changes: [
				{ path: ".env", edits: [{ before: "", after: "hunter2" }], whole: true, cut: false },
			],
			moreChanges: 1,
		}
		const asked = (seq: number, toolId = "t1") => ({
			...event(seq, "PASSWORD=[hidden] mysql"),
			type: "agent.tool_use",
			tool: "Terminal",
			toolId,
			gate: "asked" as const,
			ask: { id: toolId, choices: [], whole },
		})
		const rests = { ...event(2, "requires_action"), type: "session.status_idle" }
		const asking = () => {
			const sql = memory()
			const made = makeBoard(sql)
			made.people.join(ADA, "Ada", person(ADA, 1))
			made.machines.connect(MINI, person(ADA, 2))
			made.machines.saidAcp(MINI.id, true)
			made.code.start(NEW, ada(), "k1")
			made.code.placed("s1", "agent", ada(), "k2")
			made.code.said("s1", [asked(1), rests], ada())
			made.code.told("s1", "waiting", ada(), 11)
			return { ...made, sql }
		}
		const kept = ({ sql }: ReturnType<typeof asking>) =>
			JSON.stringify(sql.all("SELECT * FROM session_events")).includes("hunter2")

		const open = asking()
		assert.deepStrictEqual(open.code.eventsOf("s1", 0, true)[0]?.ask?.whole, whole)
		assert.notInclude(JSON.stringify(open.code.eventsOf("s1", 0)), "hunter2")
		assert.notInclude(JSON.stringify(sqlPayloads(open.sql)), "hunter2")
		assert.isTrue(kept(open))
		for (const reader of [undefined, ADA, BOB]) {
			assert.notInclude(JSON.stringify(backup(open.sql, reader)), "hunter2")
		}

		const says = (type: string, more: Partial<CodeEvent> = {}) => ({
			...event(3, ""),
			type,
			...more,
		})
		const said = (each: CodeEvent) => (on: ReturnType<typeof asking>) => {
			on.code.said("s1", [each], ada())
		}
		const ways = {
			yes: said(says("user.tool_confirmation", { toolId: "t1", gate: "allowed" })),
			no: said(says("user.tool_confirmation", { toolId: "t1", gate: "denied" })),
			"its call came to an end": said(says("agent.tool_result", { toolId: "t1" })),
			stopped: said(says("session.status_idle", { text: "cancelled" })),
			"told something else": said(says("user.message", { text: "Never mind" })),
			"its agent died": said(says("session.status_terminated", { text: "gone" })),
			"the session ended": ({ code }) => void code.told("s1", "ended", ada(12), 12),
			"the session was archived": ({ code }) =>
				void code.edit("s1", "archived", false, true, ada(12), "k3"),
			"the session was deleted": ({ code }) => {
				code.edit("s1", "archived", false, true, ada(12), "k3")
				code.purge("s1", ada(13), "k4")
			},
			"its machine is gone": ({ machines }) => void machines.revoke(MINI.id, ada(12)),
		} satisfies { readonly [way: string]: (on: ReturnType<typeof asking>) => void }
		for (const [way, ends] of Object.entries(ways)) {
			const on = asking()
			ends(on)
			assert.isFalse(kept(on), way)
		}

		// one of two asks answered leaves the other, and what comes after the end is not kept
		const two = asking()
		two.code.said("s1", [asked(3, "t2"), { ...rests, seq: 4 }], ada())
		two.code.said(
			"s1",
			[{ ...event(5, ""), type: "user.tool_confirmation", toolId: "t1", gate: "allowed" }],
			ada(),
		)
		assert.deepStrictEqual(
			two.code.eventsOf("s1", 0, true).flatMap((each) => (each.ask?.whole ? [each.seq] : [])),
			[3],
		)
		two.code.told("s1", "ended", ada(12), 12)
		two.code.said("s1", [asked(6, "t3")], ada())
		assert.isFalse(kept(two))
	})

	it("is gone with all it left when purged, and a pull request it opened stays, session none", () => {
		const sql = memory()
		const { code } = (() => {
			const made = makeBoard(sql)
			made.people.join(ADA, "Ada", person(ADA, 1))
			made.machines.connect(MINI, person(ADA, 2))
			made.machines.saidAcp(MINI.id, true)
			return made
		})()
		code.start(NEW, ada(), "k1")
		code.said("s1", [event(1)], ada())
		sql.run("INSERT INTO code_says (id, session, text, at) VALUES ('say1', 's1', 'hi', 1)")
		sql.run("INSERT INTO host_silences (session, since) VALUES ('s1', 1)")
		sql.run(
			"INSERT INTO code_changes (id, repo, number, title, url, state, session, opened_at, at) VALUES ('c1', 'r', 1, 't', 'u', 'open', 's1', 1, 1)",
		)
		refused("BadInput", () => code.purge("s1", ada(), "k2"))
		code.edit("s1", "archived", false, true, ada(), "k3")
		code.purge("s1", ada(), "k4")
		for (const table of ["code_sessions", "session_events", "code_says", "host_silences"]) {
			assert.strictEqual(sql.all(`SELECT 1 FROM ${table}`).length, 0, table)
		}
		assert.deepStrictEqual(sql.all("SELECT id, session FROM code_changes"), [
			{ id: "c1", session: null },
		])
	})

	/** Ada's archived session on her machine, in project p1, purged: what the board keeps for its machine. */
	const purgedOnMachine = () => {
		const sql = memory()
		const made = makeBoard(sql)
		made.people.join(ADA, "Ada", person(ADA, 1))
		made.machines.connect(MINI, person(ADA, 2))
		made.machines.saidAcp(MINI.id, true)
		made.projects.create({ id: "p1", title: "Web" }, person(ADA, 3), "p0")
		made.code.start({ ...NEW, project: "p1" }, person(ADA, 4), "k1")
		made.code.edit("s1", "archived", false, true, person(ADA, 5), "k3")
		made.code.purge("s1", person(ADA, 6), "k4")
		return { sql, code: made.code, machines: made.machines }
	}

	it("keeps a purged session for its machine until it says it is forgotten, in the purge's own write", () => {
		const { sql, code } = purgedOnMachine()
		// written with the purge: a machine that was away hears of it when it is next in touch
		assert.deepStrictEqual(code.forgetsOn(MINI.id, 1000), ["s1"])
		assert.deepStrictEqual(sql.all("SELECT * FROM code_forgets"), [
			{ machine: MINI.id, session: "s1", project: "p1", said: null, tried_at: null },
		])
		// another machine is told nothing of it
		assert.deepStrictEqual(code.forgetsOn(LAPTOP.id, 1000), [])
		code.forgot(MINI.id, "s1")
		assert.deepStrictEqual(code.forgetsOn(MINI.id, 1000), [])
		assert.deepStrictEqual(sql.all("SELECT 1 FROM code_forgets"), [])
	})

	it("keeps what a machine could not remove of a deleted session for its person, and asks again later", () => {
		const { sql, code } = purgedOnMachine()
		const left = [{ _tag: "Branch", name: "kira/s1", at: "/Users/ada/code/web" }] as const
		code.couldNotForget(MINI.id, "s1", left, 1000)
		// said on its project's page, with what its machine said stayed
		assert.deepStrictEqual(code.leftOn("p1"), [
			{ machine: MINI.id, session: "s1", title: "A deleted session", left },
		])
		assert.deepStrictEqual(code.leftOn("p2"), [])
		// not asked again at once: its person has to let it go first
		assert.deepStrictEqual(code.forgetsOn(MINI.id, 1000 + FORGET_AGAIN - 1), [])
		assert.deepStrictEqual(code.forgetsOn(MINI.id, 1000 + FORGET_AGAIN), ["s1"])
		// asked again and gone this time: what it said before is not said any more
		code.forgot(MINI.id, "s1")
		assert.deepStrictEqual(code.leftOn("p1"), [])
		assert.deepStrictEqual(sql.all("SELECT 1 FROM code_forgets"), [])
	})

	it("asks a machine again at its next look when it could not be reached, and later when it said nothing", () => {
		const { code } = purgedOnMachine()
		// reached, and it said nothing of what it removed: asked again later, and nothing is said to
		// its person of what stayed, as the machine did not say
		code.couldNotForget(MINI.id, "s1", null, 1000)
		assert.deepStrictEqual(code.forgetsOn(MINI.id, 1000 + FORGET_AGAIN - 1), [])
		assert.deepStrictEqual(code.leftOn("p1"), [])
		assert.deepStrictEqual(code.forgetsOn(MINI.id, 1000 + FORGET_AGAIN), ["s1"])
		// a machine that was not reached at all is asked at its next look: nothing was written
		const other = purgedOnMachine()
		assert.deepStrictEqual(other.code.forgetsOn(MINI.id, 5), ["s1"])
		assert.deepStrictEqual(other.code.forgetsOn(MINI.id, 6), ["s1"])
	})

	it("says nothing of a deleted session's leftovers once its machine is disconnected", () => {
		const { code, machines } = purgedOnMachine()
		code.couldNotForget(MINI.id, "s1", [{ _tag: "Saved", name: "refs/kira/saved/s1/abc" }], 1000)
		assert.lengthOf(code.leftOn("p1"), 1)
		machines.revoke(MINI.id, person(ADA, 7))
		assert.deepStrictEqual(code.leftOn("p1"), [])
	})

	it("keeps which of its machine's agents runs an agent session, and its name", () => {
		const { code } = board()
		const named = {
			...NEW,
			id: "a1",
			harness: "acp",
			agent: "gemini",
			agentName: "Gemini CLI",
		} as const
		code.start(named, ada(), "k1")
		assert.strictEqual(code.agentOf("a1"), "gemini")
		// the name is kept with the session: said to everyone, and while its machine is away
		assert.strictEqual(code.get("a1")?.agentName, "Gemini CLI")
		code.start({ ...NEW, id: "a2", harness: "acp" }, ada(), "k2")
		assert.strictEqual(code.agentOf("a2"), null)
		assert.strictEqual(code.get("a2")?.agentName, null)
		refused("BadInput", () =>
			code.start({ ...NEW, id: "a4", harness: "acp", agentName: "Gemini CLI" }, ada(), "k4"),
		)
	})

	// SEEN: every session after a machine's first said "Starting the agent…" for ever while it worked
	it("begins every agent session of one machine, whatever address it says for them", () => {
		const { code, machines } = board()
		machines.saidAcp(MINI.id, true)
		for (const id of ["a1", "a2"]) {
			code.start({ ...NEW, id, harness: "acp" }, ada(), `start:${id}`)
			code.placed(id, "acp", ada(), `placed:${id}`)
			code.told(id, "idle", ada(), 5)
			// said again by a connector that started again
			code.placed(id, "acp", ada(), `again:${id}`)
		}
		assert.deepStrictEqual(
			["a1", "a2"].map((id) => code.get(id)?.life),
			["a1", "a2"].map((terminal) => ({
				_tag: "Terminal" as const,
				terminal,
				standing: "idle" as const,
			})),
		)
	})

	// SEEN: the page of a session stopped working for good once its machine's connector had restarted
	it("gives each event of a machine's feed an id of its own, though its machine counts them anew", () => {
		const { code, machines } = board()
		machines.saidAcp(MINI.id, true)
		code.start({ ...NEW, id: "a1", harness: "acp" }, ada(), "k1")
		code.said(
			"a1",
			[
				{ ...event(1), id: "a1-1" },
				{ ...event(2), id: "a1-2" },
			],
			ada(),
		)
		code.said("a1", [{ ...event(3), id: "a1-1" }], ada())
		assert.deepStrictEqual(
			code.eventsOf("a1", 0).map((each) => each.id),
			["a1-1", "a1-2", "a1-3"],
		)
	})

	it("refuses a session on a machine that has not said it runs agents in words that say what to do", () => {
		const { code, machines } = board()
		machines.saidAcp(MINI.id, false)
		try {
			code.start({ ...NEW, id: "a0", harness: "acp" }, ada(), "k0")
			assert.fail("expected a refusal")
		} catch (error) {
			assert.ok(isRefused(error))
			assert.strictEqual(error.tag, "BadInput")
			assert.strictEqual(
				error.message,
				startFailedWords("machine_too_old", { tool: HARNESS_LABELS.acp, machine: MINI.name }),
			)
			assert.notInclude(error.message, "machine_too_old")
		}
	})

	it("starts once for its person, keeping the prompt, and a retry answers the same session", () => {
		const { code } = board()
		const started = code.start(NEW, claude, "k1")
		assert.strictEqual(started.owner, ADA)
		assert.strictEqual(started.prompt, "Fix the login page")
		assert.deepStrictEqual(code.start(NEW, ada(), "k2"), started)
		refused("NotYours", () => code.start(NEW, bob, "k3"))
		refused("BadInput", () => code.start({ ...NEW, id: "s2", title: " " }, ada(), "k4"))
	})

	describe("a session asked for in a thread", () => {
		const asked = () => {
			const made = board()
			made.channels.create({ id: "c", title: "general" }, ada(), "c")
			for (const id of ["first", "other"]) {
				made.messages.post({ id, homeType: "channel", home: "c", body: "Fix login" }, ada(), id)
			}
			return made
		}

		it("cannot take its replacement's seat through restore or undo", () => {
			const made = asked()
			const { code } = made
			code.start(NEW, claude, "k1", "first")
			code.edit("s1", "archived", false, true, ada(21), "archive")
			const archive = made.lastLine()
			const next = code.start({ ...NEW, id: "s2" }, claude, "k2", "first")
			assert.strictEqual(next.id, "s2")
			const line = made.lastLine()
			refused("IdTaken", () => code.edit("s1", "archived", true, false, ada(22), "restore"))
			refused("IdTaken", () => made.undo(archive, ada(23), "undo"))
			assert.strictEqual(made.lastLine(), line)
			assert.isTrue(code.get("s1")?.archived)
			assert.deepStrictEqual(
				code.onMachine(MINI.id).map((session) => session.id),
				["s2"],
			)
			assert.strictEqual(code.seated(claude, "first")?.id, "s2")

			code.start({ ...NEW, id: "s3" }, claude, "k3", "other")
			code.edit("s2", "archived", false, true, ada(24), "away")
			code.edit("s1", "archived", true, false, ada(25), "restore")
			assert.strictEqual(code.seated(claude, "first")?.id, "s1")
			assert.strictEqual(code.seated(claude, "other")?.id, "s3")
		})

		it("can be restored alongside its replacement once ended", () => {
			const { code } = asked()
			code.start(NEW, claude, "k1", "first")
			code.placed("s1", "t7", ada(21), "placed")
			code.told("s1", "ended", ada(22), 22)
			code.edit("s1", "archived", false, true, ada(23), "archive")
			code.start({ ...NEW, id: "s2" }, claude, "k2", "first")
			assert.isFalse(code.edit("s1", "archived", true, false, ada(24), "restore").archived)
			assert.strictEqual(code.seated(claude, "first")?.id, "s2")
		})

		it("cannot take its replacement's seat by retrying a failed start", () => {
			const { code } = asked()
			code.host({ id: "h1", title: "Fix", prompt: "Fix login" }, claude, "k1", "first")
			code.fail("h1", "unreachable", ada(21), "failed")
			code.start(NEW, claude, "k2", "first")
			refused("IdTaken", () => code.retry("h1", ada(22), "retry"))
			assert.strictEqual(code.get("h1")?.life._tag, "NotStarted")
			assert.deepStrictEqual(code.unstarted(10), [])
			code.edit("s1", "archived", false, true, ada(23), "away")
			assert.strictEqual(code.retry("h1", ada(24), "retry").life._tag, "Starting")
			assert.strictEqual(code.seated(claude, "first")?.id, "h1")
		})
	})

	it("keeps where it starts from, a branch or a pull request of its project, and starts from the base branch otherwise", () => {
		const made = board()
		const { code, projects, pullRequests } = made
		projects.create({ id: "p", title: "Plan" }, ada(), "kp")
		projects.edit("p", "repo", null, "https://github.com/acme/web", ada(), "kr")
		pullRequests.seen(
			{
				repo: "acme/web",
				number: 7,
				title: "Make login work",
				url: "https://github.com/acme/web/pull/7",
				state: "open",
				body: "",
				branch: "fix/login",
				fork: true,
			},
			5,
		)
		assert.isNull(code.start(NEW, ada(), "k1").base)
		assert.deepStrictEqual(
			code.start(
				{ ...NEW, id: "s2", project: "p", base: { kind: "branch", name: "release/2" } },
				ada(),
				"k2",
			).base,
			{ kind: "branch", name: "release/2" },
		)
		const hosted = {
			id: "h2",
			title: "Review",
			prompt: "Look at it",
			model: "sonnet",
			project: "p",
		} as const
		assert.deepStrictEqual(
			code.host({ ...hosted, base: { kind: "pull", number: 7 } }, ada(), "k3").base,
			{ kind: "pull", number: 7, branch: "fix/login", fork: true },
		)
		// kept, listed and read back
		assert.deepStrictEqual(code.get("h2")?.base, {
			kind: "pull",
			number: 7,
			branch: "fix/login",
			fork: true,
		})
		assert.deepStrictEqual(
			code.list(ADA, {}, { take: 10 }).entries.find((each) => each.id === "s2")?.base,
			{ kind: "branch", name: "release/2" },
		)
		// a name git must not be given, and a pull request that is not there, start nothing
		refused("BadInput", () =>
			code.start({ ...NEW, id: "s3", base: { kind: "branch", name: "--evil" } }, ada(), "k4"),
		)
		refused("NotFound", () =>
			code.host({ ...hosted, id: "h3", base: { kind: "pull", number: 99 } }, ada(), "k5"),
		)
		assert.isUndefined(code.get("s3"))
		assert.isUndefined(code.get("h3"))
	})

	it("only its owner renames, moves, archives or undoes it", () => {
		const { code, projects, undo, history } = board()
		code.start(NEW, ada(), "k1")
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
		code.start(NEW, ada(10), "k1")
		code.start({ ...NEW, id: "s2" }, ada(20), "k2")
		code.start({ ...NEW, id: "s3", machine: LAPTOP.id }, bob, "k3")
		const first = code.list(ADA, {}, { take: 1 })
		assert.deepStrictEqual(
			first.entries.map((each) => each.id),
			["s2"],
		)
		const second = code.list(ADA, {}, { take: 1, after: first.cursor ?? "" })
		assert.deepStrictEqual([second.entries.map((each) => each.id), second.cursor], [["s1"], null])
	})

	it("a workspace from before keeps its machine sessions and loses the hosted runner's", () => {
		const sql = unmigrated()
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
			[MINI.id, { _tag: "Terminal", terminal: "t7", standing: "idle" }, "m1", "Fix it", 5],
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
		const sql = unmigrated()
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
		const whole = Schema.Record(Schema.String, Schema.Unknown)
		const before = rows(sql, whole, "SELECT * FROM code_sessions")
		migrate(sql, MIGRATIONS)
		const after = rows(sql, whole, "SELECT * FROM code_sessions")
		// each of its columns as it was: what later versions add beside them is theirs to test
		assert.deepStrictEqual(
			after.map((row) => Object.fromEntries(Object.keys(before[0] ?? {}).map((k) => [k, row[k]]))),
			before,
		)
		assert.lengthOf(after, 1)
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
		const made = board()
		made.code.start(NEW, claude, "k1")
		made.code.placed(NEW.id, "t7", ada(11), "k2")
		const taken = made.backup()
		// as an older kira wrote it: the session's rows without the three later columns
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
		assert.deepStrictEqual(copy.code.get(NEW.id)?.life._tag, "Terminal")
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
				_tag: "Started",
				run: "run_1",
			})
			assert.deepStrictEqual(code.attach("h1", "run_1", ada(3), "k3").life._tag, "Started")
			refused("IdTaken", () => code.attach("h1", "run_2", ada(4), "k4"))
			refused("IdTaken", () => code.fail("h1", "refused", ada(5), "k5"))
		})

		it("waits for a run until one starts; a failed start waits for its owner to try again", () => {
			const { code } = board()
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
			assert.deepStrictEqual(code.attach("h1", "run_1", ada(4), "k4").life._tag, "Started")
			assert.deepStrictEqual(waiting(), [])
			refused("IdTaken", () => code.retry("h1", ada(5), "r3"))
			// an archived session, and one on a machine, wait for no run
			code.host({ ...HOSTED, id: "h2" }, ada(6), "k6")
			code.edit("h2", "archived", false, true, ada(7), "k7")
			code.start(NEW, claude, "k8")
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

		it("is pinned by its person, in any state, and that can be undone", () => {
			const { code, records } = board()
			code.host(HOSTED, ada(1), "k1")
			assert.isFalse(code.get("h1")?.pinned)
			// its person's alone: not another's, and not a bot's for them
			refused("NotYours", () => code.edit("h1", "pinned", false, true, bob, "p1"))
			refused("PeopleOnly", () => code.edit("h1", "pinned", false, true, claude, "p2"))
			assert.isTrue(code.edit("h1", "pinned", false, true, ada(2), "p3").pinned)
			assert.isTrue(
				code.list(ADA, {}, { take: 10 }).entries.find((each) => each.id === "h1")?.pinned,
			)
			// it stays pinned as it runs and ends
			code.attach("h1", "run_1", ada(3), "k3")
			code.finished("h1", 5, "finished")
			assert.isTrue(code.get("h1")?.pinned)
			// a change like any other: in its history, and put back by undo
			const line = records.history("code_session", "h1").find((each) => each.field === "pinned")
			assert.strictEqual(line?.now, true)
			records.undo(line?.seq ?? 0, ada(7), "u1")
			assert.isFalse(code.get("h1")?.pinned)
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
			const { code } = board()
			code.host(HOSTED, ada(1), "k1")
			// no run yet: nothing to have ended, said in words
			refused("BadInput", () => code.finished("h1", 2, "finished"))
			code.start(NEW, claude, "k8")
			refused("BadInput", () => code.finished(NEW.id, 2, "finished"))
			refused("NotFound", () => code.finished("nope", 2, "finished"))
			code.attach("h1", "run_1", ada(3), "k3")
			assert.deepStrictEqual(code.finished("h1", 9, "finished").life, {
				_tag: "Ended",
				run: "run_1",
			})
			assert.strictEqual(code.get("h1")?.endedWhy, "finished")
			// said again it changes nothing, not even when it was said, nor why
			const again = code.finished("h1", 20, "stopped")
			assert.deepStrictEqual(
				[again.life._tag, again.updatedAt, again.endedWhy],
				["Ended", 9, "finished"],
			)
			assert.deepStrictEqual(
				code.list(ADA, {}, { take: 10 }).entries.find((each) => each.id === "h1")?.life,
				{ _tag: "Ended", run: "run_1" },
			)
		})

		it("stands as the server last saw it: a reading with its time, no history, none once over", () => {
			const { code, history } = board()
			code.host(HOSTED, ada(1), "k1")
			// no run yet, or on a machine: nothing stands
			refused("BadInput", () => code.stood("h1", "working", 2))
			code.start(NEW, claude, "k8")
			refused("BadInput", () => code.stood(NEW.id, "working", 2))
			refused("NotFound", () => code.stood("nope", "working", 2))
			code.attach("h1", "run_1", ada(3), "k3")
			const working = code.stood("h1", "working", 5)
			assert.deepStrictEqual(
				[working.life, working.updatedAt],
				[{ _tag: "Working", run: "run_1" }, 5],
			)
			// said again it changes nothing, not even when; a new standing is kept with its time
			assert.strictEqual(code.stood("h1", "working", 7).updatedAt, 5)
			const waiting = code.stood("h1", "waiting", 8)
			assert.deepStrictEqual(
				[waiting.life, waiting.updatedAt],
				[{ _tag: "Waiting", run: "run_1" }, 8],
			)
			assert.strictEqual(
				code.list(ADA, {}, { take: 10 }).entries.find((each) => each.id === "h1")?.life._tag,
				"Waiting",
			)
			assert.ok(!history("code_session", "h1").some((line) => line.field === "state"))
			// over, it stands no way, and nothing makes it stand again
			assert.deepStrictEqual(code.finished("h1", 9, "finished").life, {
				_tag: "Ended",
				run: "run_1",
			})
			refused("BadInput", () => code.stood("h1", "idle", 10))
		})

		it("has no terminal, and no machine may speak for it", () => {
			const { code } = board()
			code.host(HOSTED, ada(1), "k1")
			refused("BadInput", () => code.placed("h1", "t1", ada(2), "k2"))
			refused("BadInput", () => code.told("h1", "idle", ada(2), 2))
		})
	})

	describe("on a machine", () => {
		const ON_MINI = {
			id: "m1",
			title: "Fix login",
			machine: MINI.id,
			harness: "acp",
		} as const
		const withMachines = board

		it("starts on the person's own machine, bare when no prompt is given", () => {
			const { code } = withMachines()
			const opened = code.start(ON_MINI, ada(), "k1")
			assert.deepStrictEqual(
				[opened.owner, opened.machine, opened.life, opened.prompt],
				[ADA, MINI.id, { _tag: "Starting" }, null],
			)
			assert.deepStrictEqual(code.start(ON_MINI, ada(), "k2"), opened)
			// with the first thing to ask, when the person wrote one in kira
			const asked = code.start({ ...ON_MINI, id: "m9", prompt: "Fix the login bug" }, ada(), "k9")
			assert.strictEqual(asked.prompt, "Fix the login bug")
			assert.strictEqual(
				code.onMachine(MINI.id).find((each) => each.id === "m9")?.prompt,
				asked.prompt,
			)
			// a bot opens one only for its person, on that person's machine; the session is theirs.
			// The door holds a bot's start for that person's yes: see Door.test.ts.
			assert.strictEqual(code.start({ ...ON_MINI, id: "m2" }, claude, "k3").owner, ADA)
			refused("NotYours", () =>
				code.start(
					{ ...ON_MINI, id: "m5" },
					actorOf(BOB, `agent_${"d".repeat(32)}`, "mcp", 21),
					"k6",
				),
			)
			refused("NotYours", () => code.start({ ...ON_MINI, id: "m3" }, bob, "k4"))
			refused("BadInput", () => code.start({ ...ON_MINI, id: "m4", title: " " }, ada(), "k5"))
		})

		it("takes its terminal once, from its owner's machine", () => {
			const { code } = withMachines()
			code.start(ON_MINI, ada(), "k1")
			refused("NotYours", () => code.placed("m1", "t7", bob, "k2"))
			refused("BadInput", () => code.placed("m1", "not a terminal", ada(), "k3"))
			const running = { _tag: "Terminal", terminal: "m1", standing: null } as const
			assert.deepStrictEqual(code.placed("m1", "t7", ada(), "k4").life, running)
			assert.deepStrictEqual(code.placed("m1", "t7", ada(), "k5").life, running)
			// whatever word its machine has for it, it is kept as started under its own id
			assert.deepStrictEqual(code.placed("m1", "t8", ada(), "k6").life, running)
		})

		it("is spoken to by its owner alone, once its agent has started", () => {
			const { code } = withMachines()
			code.start(ON_MINI, ada(), "k1")
			refused("Unavailable", () => code.steered("m1", ada()))
			code.placed("m1", "t7", ada(), "k2")
			assert.deepStrictEqual(code.steered("m1", ada()), { machine: MINI.id, over: false })
			refused("NotYours", () => code.steered("m1", bob))
			refused("PeopleOnly", () => code.steered("m1", claude))
			refused("NotFound", () => code.steered("missing", bob))
		})

		it("is closed to everyone once its machine is revoked", () => {
			const { code, machines } = withMachines()
			code.start(ON_MINI, ada(), "k1")
			code.placed("m1", "t7", ada(), "k2")
			machines.revoke(MINI.id, ada())
			refused("NotFound", () => code.steered("m1", ada()))
			refused("NotFound", () => code.start({ ...ON_MINI, id: "m2" }, ada(), "k3"))
		})

		it("keeps where on its machine a session works, as the machine says", () => {
			const { code } = withMachines()
			code.start(ON_MINI, ada(), "k1")
			// nothing is known before the machine says
			assert.strictEqual(code.get("m1")?.place, null)
			const worktree = {
				_tag: "Worktree",
				path: "/Users/ada/.config/kira/worktrees/repo-m1",
				branch: "kira/m1",
				base: "0123456789abcdef0123456789abcdef01234567",
			} as const
			assert.deepStrictEqual(code.housed("m1", worktree, ada()).place, worktree)
			// in the list too, and unchanged by what else the machine says
			code.placed("m1", "t7", ada(), "k2")
			code.told("m1", "ended", ada(), 9)
			assert.deepStrictEqual(code.get("m1")?.place, worktree)
			// said after it ended: only then is it known whether anything was left
			const cleared = { _tag: "Cleared", branch: "kira/m1" } as const
			assert.deepStrictEqual(code.housed("m1", cleared, ada()).place, cleared)
			const folder = { _tag: "Folder", path: "/Users/ada/notes" } as const
			code.start({ ...ON_MINI, id: "m2" }, ada(), "k3")
			assert.deepStrictEqual(code.housed("m2", folder, ada()).place, folder)
			// only its owner's machine speaks of it, and never of one on the host
			refused("NotYours", () => code.housed("m1", folder, bob))
			refused("NotFound", () => code.housed("none", folder, ada()))
		})

		it("keeps what a session's work changed as its machine last said, and never in a list", () => {
			const { code } = withMachines()
			code.start(ON_MINI, ada(), "k1")
			// nothing is known before the machine says
			assert.strictEqual(code.work("m1"), null)
			const first = {
				files: [
					{ path: "src/login.ts", kind: "changed", lines: { added: 3, removed: 1 } },
					{ path: "logo.png", kind: "added", lines: null },
				],
				more: 0,
			} as const
			assert.deepStrictEqual(code.worked("m1", first, ada()), first)
			assert.deepStrictEqual(code.work("m1"), first)
			// the latest reading replaces the one before, at any time in its life
			code.placed("m1", "t7", ada(), "k2")
			code.told("m1", "ended", ada(), 9)
			const last = {
				files: [{ path: "b.ts", kind: "renamed", from: "a.ts", lines: { added: 0, removed: 0 } }],
				more: 4,
			} as const
			code.worked("m1", last, ada())
			assert.deepStrictEqual(code.work("m1"), last)
			// a session, alone or in a list, does not carry it
			assert.strictEqual("work" in (code.get("m1") ?? {}), false)
			assert.strictEqual("work" in (code.list(ADA, {}, { take: 1 }).entries[0] ?? {}), false)
			// more files than a reading may hold is not taken
			const many = Array.from({ length: 201 }, (_, at) => ({
				path: `f${at}`,
				kind: "added" as const,
				lines: null,
			}))
			refused("BadInput", () => code.worked("m1", { files: many, more: 0 }, ada()))
			// only its owner's machine speaks of it
			refused("NotYours", () => code.worked("m1", first, bob))
			refused("NotFound", () => code.worked("none", first, ada()))
		})

		it("keeps how much of what a session's terminal showed is kept, and where, never the text", () => {
			const { code } = withMachines()
			code.start(ON_MINI, ada(), "k1")
			assert.strictEqual(code.shown("m1"), null)
			// nothing kept yet is nothing to read
			refused("NotFound", () => code.shownOf("m1", ada()))
			// where its bytes go is the board's to say: one key a session, so a later reading replaces
			assert.deepStrictEqual(code.showed("m1", 1200, 50, ada()), {
				key: "terminals/m1",
				size: 1200,
				at: 50,
			})
			assert.deepStrictEqual(code.shown("m1"), { size: 1200, at: 50 })
			code.placed("m1", "t7", ada(), "k2")
			code.told("m1", "ended", ada(), 9)
			code.showed("m1", 3400, 90, ada())
			assert.deepStrictEqual(code.shown("m1"), { size: 3400, at: 90 })
			// a session, alone or in a list, does not carry it
			assert.strictEqual("shown" in (code.get("m1") ?? {}), false)
			assert.strictEqual("shown" in (code.list(ADA, {}, { take: 1 }).entries[0] ?? {}), false)
			// whoever may watch a session's terminal may read what it showed: anyone in the workspace
			assert.deepStrictEqual(code.shownOf("m1", ada()), { key: "terminals/m1", size: 3400 })
			assert.deepStrictEqual(code.shownOf("m1", bob), { key: "terminals/m1", size: 3400 })
			// never more than is kept of one, and never nothing
			refused("BadInput", () => code.showed("m1", SHOWN_MOST + 1, 95, ada()))
			refused("BadInput", () => code.showed("m1", 0, 95, ada()))
			// only its owner's machine speaks of it
			refused("NotYours", () => code.showed("m1", 10, 95, bob))
			refused("NotFound", () => code.showed("none", 10, 95, ada()))
			// a session on the host has no terminal to keep
			code.host({ id: "h1", title: "Fix login", prompt: "Fix it", model: "sonnet" }, ada(), "k5")
			refused("BadInput", () => code.showed("h1", 10, 95, ada()))
			refused("NotFound", () => code.shownOf("h1", ada()))
		})

		it("keeps what a terminal showed readable after its machine is disconnected: it is kept until its session is archived", () => {
			const { code, machines } = withMachines()
			code.start(ON_MINI, ada(), "k1")
			code.placed("m1", "t7", ada(), "k2")
			code.told("m1", "ended", ada(), 9)
			code.showed("m1", 3400, 90, ada())
			machines.revoke(MINI.id, ada())
			assert.deepStrictEqual(code.shownOf("m1", ada()), { key: "terminals/m1", size: 3400 })
			assert.deepStrictEqual(code.shownOf("m1", bob), { key: "terminals/m1", size: 3400 })
			// an agent is still no reader of it
			refused("PeopleOnly", () => code.shownOf("m1", claude))
		})

		it("lets only the person whose session and machine it is read a changed file, and only one its machine named", () => {
			const { code, machines } = withMachines()
			code.start(ON_MINI, ada(), "k1")
			const place = {
				_tag: "Worktree",
				path: "/w/repo-m1",
				branch: "kira/m1",
				base: "a".repeat(40),
			} as const
			const file = { path: "src/a.ts", kind: "changed", lines: { added: 1, removed: 0 } } as const
			// before its machine has said where it works or what changed, there is nothing to read
			refused("NotAllowedHere", () => code.patchOf("m1", "src/a.ts", ada()))
			code.housed("m1", place, ada())
			refused("NotFound", () => code.patchOf("m1", "src/a.ts", ada()))
			code.worked("m1", { files: [file], more: 0 }, ada())
			assert.deepStrictEqual(code.patchOf("m1", "src/a.ts", ada()), { machine: MINI.id, file })
			// a file it did not name, whatever the path says
			refused("NotFound", () => code.patchOf("m1", "../outside.txt", ada()))
			refused("NotFound", () => code.patchOf("m1", "src/b.ts", ada()))
			// another member watches its terminal, and reads no file from Ada's computer; an agent never
			refused("NotYours", () => code.patchOf("m1", "src/a.ts", bob))
			refused("PeopleOnly", () => code.patchOf("m1", "src/a.ts", claude))
			// a session in its folder itself has nothing to compare with
			code.housed("m1", { _tag: "Folder", path: "/w/repo" }, ada())
			refused("NotAllowedHere", () => code.patchOf("m1", "src/a.ts", ada()))
			code.housed("m1", place, ada())
			machines.revoke(MINI.id, ada())
			refused("NotFound", () => code.patchOf("m1", "src/a.ts", ada()))
		})

		it("lets go of what a terminal showed when its session is archived, once its bytes are gone", () => {
			const { code } = withMachines()
			code.start(ON_MINI, ada(), "k1")
			code.showed("m1", 1200, 50, ada())
			assert.deepStrictEqual(code.shownGone(), [])
			code.edit("m1", "archived", false, true, ada(), "k2")
			// put away: nobody reads it, and nothing more is kept of it
			refused("NotFound", () => code.shownOf("m1", ada()))
			refused("NotFound", () => code.showed("m1", 1300, 60, ada()))
			// its bytes are the bucket's to delete; the board forgets them only once told they are gone
			assert.deepStrictEqual(code.shownGone(), [{ id: "m1", key: "terminals/m1" }])
			assert.deepStrictEqual(code.shown("m1"), { size: 1200, at: 50 })
			code.shownSwept(["m1"])
			assert.deepStrictEqual(code.shownGone(), [])
			assert.strictEqual(code.shown("m1"), null)
			// brought back, it says nothing was kept
			code.edit("m1", "archived", true, false, ada(), "k3")
			refused("NotFound", () => code.shownOf("m1", ada()))
		})

		it("answers what an agent on a machine asks to that person alone, and lets go of it at the end", () => {
			const { code, backup } = withMachines()
			code.start(ON_MINI, ada(), "k1")
			code.placed("m1", "t7", ada(), "k2")
			const detail = { kind: "permission", since: 5, message: "cat /Users/ada/notes" } as const
			const bare = { ...detail, message: null }
			// read by anyone, it has what it waits for and since when, never what it asks
			const waiting = code.told("m1", "waiting", ada(), 6, undefined, "host", detail)
			assert.deepStrictEqual(waiting.doing, bare)
			const listed = code.list(null, {}, { take: 10 }).entries
			assert.deepStrictEqual(
				[code.get("m1"), ...code.onMachine(MINI.id), ...listed].map((each) => each?.doing),
				[bare, bare, bare],
			)
			assert.deepStrictEqual(code.asksTo(waiting, ada()).doing, detail)
			assert.deepStrictEqual(code.asksTo(waiting, bob).doing, bare)
			assert.deepStrictEqual(code.asksTo(waiting, claude).doing, bare)
			// nor is it in anyone's backup
			assert.notInclude(JSON.stringify(backup()), "/Users/ada/notes")
			// said beside a standing it does not fit, or too long, it is refused
			refused("BadInput", () => code.told("m1", "idle", ada(), 7, undefined, "host", detail))
			const long = { ...detail, message: "a".repeat(301) }
			refused("BadInput", () => code.told("m1", "waiting", ada(), 7, undefined, "host", long))
			// asked anew, the latest stands; a machine that says none, as an older one does, leaves none
			const next = { ...detail, message: "npm test" }
			const again = code.told("m1", "waiting", ada(), 8, undefined, "host", next)
			assert.deepStrictEqual(code.asksTo(again, ada()).doing, next)
			assert.strictEqual(code.told("m1", "waiting", ada(), 9).doing, null)
			code.told("m1", "idle", ada(), 10, undefined, "host", {
				kind: "done",
				since: 9,
				message: null,
			})
			assert.strictEqual(code.told("m1", "ended", ada(), 11).doing, null)
		})

		it("keeps how a session stands as its machine says, and ended stays ended", () => {
			const { code, history, backup } = withMachines()
			code.start(ON_MINI, ada(), "k1")
			// nothing to say of a session with no terminal
			refused("BadInput", () => code.told("m1", "working", ada(), 5))
			// a start that failed on the machine ends the session, with no terminal ever
			code.start({ ...ON_MINI, id: "m7" }, ada(), "k7")
			const failed = code.told("m7", "ended", ada(), 5, "tool_missing")
			const missing = { _tag: "NotStarted", why: "tool_missing" } as const
			assert.deepStrictEqual(failed.life, missing)
			// said again with another word, the first stands: it ended once
			assert.deepStrictEqual(code.told("m7", "ended", ada(), 6, "other").life, missing)
			// it never started: it stands no way, and there is no terminal to give it now
			refused("BadInput", () => code.told("m7", "working", ada(), 6))
			refused("BadInput", () => code.placed("m7", "t9", ada(), "k9"))
			// a machine that gives no word, as an older connector does, means "other"
			code.start({ ...ON_MINI, id: "m8" }, ada(), "k8")
			assert.deepStrictEqual(code.told("m8", "ended", ada(), 5).life, {
				_tag: "NotStarted",
				why: "other",
			})
			code.placed("m1", "t7", ada(), "k2")
			assert.deepStrictEqual(code.get("m1")?.life, {
				_tag: "Terminal",
				terminal: "m1",
				standing: null,
			})
			assert.deepStrictEqual(code.told("m1", "waiting", ada(), 6).life, {
				_tag: "Terminal",
				terminal: "m1",
				standing: "waiting",
			})
			// the session's own person only
			refused("NotYours", () => code.told("m1", "idle", bob, 7))
			// one that had its terminal and ended did not fail to start, whatever is said
			const ended = code.told("m1", "ended", ada(), 8, "other")
			assert.deepStrictEqual(ended.life, { _tag: "Closed", terminal: "m1" })
			assert.deepStrictEqual(code.told("m1", "working", ada(), 9).life, ended.life)
			// it ends once: said to have started again, it stays ended
			assert.deepStrictEqual(code.placed("m1", "t8", ada(), "k10").life, ended.life)
			// it goes with a backup, and a backup from before it was kept still restores
			const taken = backup()
			const copy = makeBoard(memory())
			copy.restore(taken)
			assert.deepStrictEqual(copy.code.get("m1")?.life, ended.life)
			const older = makeBoard(memory())
			older.restore({
				...taken,
				tables: {
					...taken.tables,
					code_sessions: (taken.tables["code_sessions"] ?? []).map(
						({ state: _, start_failed: __, ...row }) => row,
					),
				},
			})
			assert.deepStrictEqual(older.code.get("m1")?.life, {
				_tag: "Terminal",
				terminal: "m1",
				standing: null,
			})
			assert.deepStrictEqual(copy.code.get("m7")?.life, missing)
			assert.deepStrictEqual(older.code.get("m7")?.life, { _tag: "Starting" })
			// a reading, not a change: no history line
			assert.ok(!history("code_session", "m1").some((line) => line.field === "state"))
		})

		it("a machine's word moves the pulse only when it changes how the session stands", () => {
			const made = withMachines()
			const { code, history, backup } = made
			code.start(ON_MINI, ada(), "k1")
			code.placed("m1", "t7", ada(), "k2")
			const lines = history("code_session", "m1").length
			let pulse = made.pulse()
			const moved = () => {
				const before = pulse
				pulse = made.pulse()
				return pulse - before
			}
			code.told("m1", "working", ada(), 5)
			assert.strictEqual(moved(), 1)
			// said again the same: nothing is written, and no page reads again
			code.told("m1", "working", ada(), 6)
			assert.strictEqual(moved(), 0)
			assert.strictEqual(code.get("m1")?.updatedAt, 5)
			code.told("m1", "waiting", ada(), 7)
			code.told("m1", "ended", ada(), 8)
			assert.strictEqual(moved(), 2)
			// ended stays ended, silently
			code.told("m1", "working", ada(), 9)
			assert.strictEqual(moved(), 0)
			// a reading is no change: no history, and a beat is nothing a backup holds
			assert.strictEqual(history("code_session", "m1").length, lines)
			assert.ok(!("beats" in backup().tables))
			// a change after beats still moves it on: the pulse only grows
			code.edit("m1", "title", ON_MINI.title, "Renamed", ada(), "k3")
			assert.strictEqual(moved(), 1)
			made.beat()
			assert.strictEqual(moved(), 1)
		})

		it("reads every row, even one whose columns nothing ever wrote: it is still starting", () => {
			const sql = memory()
			const said: Array<string> = []
			const { code, people, machines } = makeBoard(sql, (line) => said.push(line))
			people.join(ADA, "Ada", person(ADA, 1))
			machines.connect(MINI, ada())
			machines.saidAcp(MINI.id, true)
			code.start(ON_MINI, ada(), "k1")
			code.start({ ...ON_MINI, id: "m2", title: "Second" }, ada(), "k2")
			// what nothing here writes: at work, with no terminal to be at work in
			sql.run("UPDATE code_sessions SET state = 'working' WHERE id = 'm2'")
			assert.deepStrictEqual(
				code.list(ADA, {}, { take: 10 }).entries.map((each) => [each.id, each.life]),
				[
					["m2", { _tag: "Starting" }],
					["m1", { _tag: "Starting" }],
				],
			)
			assert.deepStrictEqual(code.get("m2")?.life, { _tag: "Starting" })
			assert.deepStrictEqual(
				code.onMachine(MINI.id).map((each) => each.id),
				["m1", "m2"],
			)
			assert.deepStrictEqual(said, [])
		})

		it("names to a machine the archived sessions whose worktrees it still has, once they are over", () => {
			const { code } = withMachines()
			const place = {
				_tag: "Worktree",
				path: "/w/m1",
				branch: "kira/m1",
				base: "0123456789abcdef",
			} as const
			code.start(ON_MINI, ada(), "k1")
			code.start({ ...ON_MINI, id: "m2", title: "In a folder" }, ada(), "k2")
			code.placed("m1", "t7", ada(), "k3")
			code.housed("m1", place, ada())
			code.housed("m2", { _tag: "Folder", path: "/w" }, ada())
			assert.deepStrictEqual(code.archivedOn(MINI.id), [])
			code.edit("m1", "archived", false, true, ada(), "k4")
			code.edit("m2", "archived", false, true, ada(), "k5")
			// its terminal still goes
			assert.deepStrictEqual(code.archivedOn(MINI.id), [])
			code.told("m1", "ended", ada(), 9)
			assert.deepStrictEqual(code.archivedOn(MINI.id), ["m1"])
			assert.deepStrictEqual(code.archivedOn(LAPTOP.id), [])
			assert.deepStrictEqual(code.onMachine(MINI.id), [])
			const away = { _tag: "Cleared", branch: "kira/m1", saved: true } as const
			code.housed("m1", away, ada())
			assert.deepStrictEqual(code.get("m1")?.place, away)
			assert.deepStrictEqual(code.archivedOn(MINI.id), [])
			// restored, it is among the machine's again, and the machine says where it is
			code.edit("m1", "archived", true, false, ada(), "k7")
			assert.deepStrictEqual(
				code.onMachine(MINI.id).map(({ id }) => id),
				["m1"],
			)
			code.housed("m1", place, ada())
			assert.deepStrictEqual(code.get("m1")?.place, place)
			assert.deepStrictEqual(code.archivedOn(MINI.id), [])
		})

		it("tells a machine its live sessions, and the server every live session", () => {
			const { code, machines } = withMachines()
			code.start(ON_MINI, ada(), "k1")
			code.start({ ...ON_MINI, id: "m2", title: "Second" }, ada(), "k2")
			code.start({ id: "m3", title: "Bob's", machine: LAPTOP.id, harness: "acp" }, bob, "k3")
			code.placed("m1", "t7", ada(), "k4")
			code.edit("m2", "archived", false, true, ada(), "k5")
			assert.deepStrictEqual(
				code.onMachine(MINI.id).map((each) => [each.id, terminalIn(each.life)]),
				[["m1", "m1"]],
			)
			// live: not archived, on a machine that stands, with its terminal once it has one
			assert.deepStrictEqual(code.liveOnMachines(), [
				{ session: "m1", machine: MINI.id, terminal: "m1" },
				{ session: "m3", machine: LAPTOP.id, terminal: null },
			])
			code.placed("m3", "t1", bob, "k6")
			machines.revoke(MINI.id, ada())
			assert.deepStrictEqual(code.liveOnMachines(), [
				{ session: "m3", machine: LAPTOP.id, terminal: "m3" },
			])
		})

		it("lists everyone's sessions when asked, and a person's own otherwise", () => {
			const { code } = withMachines()
			code.start(ON_MINI, ada(), "k1")
			code.start({ id: "m2", title: "Bob's", machine: LAPTOP.id, harness: "acp" }, bob, "k2")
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

describe("what a session stops to ask its person before", () => {
	it("is nothing unless chosen, the same on the host and on a machine", () => {
		const made = board()
		made.code.host({ id: "code_a", title: "A", project: null, prompt: "Do A" }, ada(2), "a", null)
		made.code.start({ ...NEW, id: "code_m" }, ada(3), "m")
		assert.strictEqual(made.code.get("code_a")?.asks, "never")
		assert.strictEqual(made.code.get("code_m")?.asks, "never")
	})

	it("is kept as chosen for a session on the host, and said in its history", () => {
		const made = board()
		const started = made.code.host(
			{ id: "code_b", title: "B", project: null, prompt: "Do B", asks: "commands_and_files" },
			ada(2),
			"b",
			null,
		)
		assert.strictEqual(started.asks, "commands_and_files")
		assert.strictEqual(made.code.get("code_b")?.asks, "commands_and_files")
	})
})

describe("how far a session's plan is", () => {
	const HOSTED = { id: "h1", title: "Plan it", prompt: "Go", model: "m" } as const

	it("is none until the agent has a plan, then what it last set, written only when the numbers change and never moving the row's time", () => {
		const { code } = board()
		code.host(HOSTED, ada(), "k1")
		assert.deepStrictEqual([code.get("h1")?.planDone, code.get("h1")?.planAll], [null, null])
		const at = code.get("h1")?.updatedAt
		code.planned("h1", 1, 4)
		assert.deepStrictEqual([code.get("h1")?.planDone, code.get("h1")?.planAll], [1, 4])
		// the same numbers again, and a new plan: the row's time is where it was
		code.planned("h1", 1, 4)
		code.planned("h1", 3, 4)
		assert.deepStrictEqual([code.get("h1")?.planDone, code.get("h1")?.planAll], [3, 4])
		assert.strictEqual(code.get("h1")?.updatedAt, at)
		// and the list says it too
		assert.deepStrictEqual(
			code
				.list(ADA, {}, { take: 10 })
				.entries.filter((each) => each.id === "h1")
				.map((each) => [each.planDone, each.planAll]),
			[[3, 4]],
		)
	})

	it("is for a session that is there: none asks for none", () => {
		const { code } = board()
		code.planned("missing", 1, 2)
		assert.isUndefined(code.get("missing"))
	})
})

it("searches only the signed-in person's active original prompts, with bounded excerpts", () => {
	const made = board()
	const { code, projects } = made
	const phrase = "決定 waterfall %_"
	code.start(
		{ ...NEW, prompt: "Review login\n" + "🎉".repeat(95) + phrase + "!".repeat(300) },
		ada(),
		"k1",
	)
	code.edit("s1", "title", "Fix login", "Renamed", ada(11), "k2")
	code.host({ id: "s2", title: "Cloud", prompt: "Find the waterfall" }, ada(12), "k3")
	code.host({ id: "s3", title: "Other", prompt: phrase }, bob, "k4")
	const bot = `agent_${"d".repeat(32)}`
	made.hosted.make({ id: bot, name: "Max", emoji: "🦊", instructions: "" }, ada(5), null)
	made.hosted.made(bot, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 6)
	made.hosted.startChat({ id: `chat_${"1".repeat(32)}`, bot, text: phrase, main: true }, ada(7))
	const hits = code.findPrompts("waterfall", ada()).hits
	assert.deepStrictEqual(
		hits.map((h) => h.id),
		["s2", "s1"],
	)
	const local = code.findPrompts(phrase, ada()).hits[0]
	assert.ok(local)
	assert.strictEqual(local.title, "Renamed")
	assert.include(local.excerpt, phrase)
	assert.isAtMost(new TextEncoder().encode(local.excerpt).byteLength, 512)
	assert.deepStrictEqual(
		code.findPrompts(phrase, bob).hits.map((h) => h.id),
		["s3"],
	)
	refused("NotYours", () => code.findPrompts(phrase, claude))
	projects.create({ id: "p", title: "Web" }, ada(13), "k5")
	code.edit("s1", "project", null, "p", ada(14), "k6")
	projects.edit("p", "archived", false, true, ada(15), "k7")
	code.edit("s2", "archived", false, true, ada(16), "k8")
	assert.deepStrictEqual(code.findPrompts("waterfall", ada()).hits, [])
})
