import { assert, describe, it } from "@effect/vitest"
import { Cause, Effect, Exit, Logger } from "effect"
import { RpcTest } from "effect/rpc"
import { actorOf } from "../src/Bots.ts"
import { Api } from "../src/Api.ts"
import type { Definition } from "../src/AutomationDefinition.ts"
import { makeBoard } from "../src/Board.ts"
import type { Board } from "../src/Board.ts"
import {
	ACTOR_HEADER,
	AGENT_HEADER,
	callerHeaders,
	handlers,
	PLAIN_HEADERS,
	served,
} from "../src/Handlers.ts"
import { NO_HOST } from "../src/CodeSessions.ts"
import { digestOf } from "../src/HookSecret.ts"
import { PERSON_ONLY } from "../src/People.ts"
import type { PersonOnly } from "../src/People.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { vouchingSetting } from "../src/Vouching.ts"
import type { Vouching } from "../src/Vouching.ts"
import { memory } from "./sqlite.ts"

const ADA = { headers: { [ACTOR_HEADER]: "ada@example.com" } }
const AGENT = `agent_${"c".repeat(32)}`
const CLAUDE = { headers: { [ACTOR_HEADER]: "ada@example.com", [AGENT_HEADER]: AGENT } }

/** A board where Ada has joined and connected Claude, as the consent page does on the server. */
const joined = () => {
	const board = makeBoard(memory())
	board.people.join("ada@example.com", "Ada", person("ada@example.com", 1))
	board.bots.connect(AGENT, "Claude", person("ada@example.com", 2), { trusted: false })
	return board
}
/** The same, on a workspace with an agents' host: there a session can start. */
const hostedClientOf = (board: Board) =>
	Effect.suspend(() => RpcTest.makeClient(Api)).pipe(
		Effect.provide(served(Effect.sync(() => handlers(board, PLAIN_HEADERS, { hosted: true })))),
	)

const clientOf = (board: Board) =>
	Effect.suspend(() => RpcTest.makeClient(Api)).pipe(
		Effect.provide(served(Effect.sync(() => handlers(board, PLAIN_HEADERS)))),
	)

/** The tag a call was refused with, or "ran". */
const refusedTag = <A, E extends { readonly tag: string }>(call: Effect.Effect<A, E>) =>
	Effect.match(call, { onFailure: (error) => error.tag, onSuccess: () => "ran" })

/** The tag a board call threw, or "ran". */
const thrown = (work: () => void) =>
	Effect.sync(() => {
		try {
			work()
			return "ran"
		} catch (error) {
			return isRefused(error) ? error.tag : "threw"
		}
	})

/** The same answers, on a deployment that vouches for these people and no one else. */
const vouchedClientOf = (board: Board, vouching: Vouching) =>
	Effect.suspend(() => RpcTest.makeClient(Api)).pipe(
		Effect.provide(served(Effect.sync(() => handlers(board, PLAIN_HEADERS, { vouching })))),
	)

const asPerson = (email: string) => ({ headers: { [ACTOR_HEADER]: email } })
const ACCOUNT: Vouching = { _tag: "These", emails: ["Ada@Example.com", "cy@example.com"] }

it.effect("keeps open import reviews but never polls past rosters", () =>
	Effect.gen(function* () {
		const payloads: Array<string> = []
		for (const size of [1, 100]) {
			const b = joined()
			const api = yield* clientOf(b)
			const ada = (at: number) => person("ada@example.com", at)
			const ended = ["done", "failed", "stopped"]
			const ids = [...ended, "running", "uploaded"]
			for (const [n, id] of ids.entries()) {
				b.imports.start(id, "tracker", ada(10 + n))
				const people = Array.from({ length: ended.includes(id) ? size : 2 }, (_, i) => ({
					id: `p${i}`,
					name: `${id} person ${i}`,
					email: null,
				}))
				b.imports.offer(id, {
					people,
					private: [{ id: "private", name: "Some team", seenBy: null }],
				})
				if (id === "uploaded") {
					continue
				}
				b.imports.confirm(
					id,
					Object.fromEntries(people.map((each) => [each.id, "ada@example.com"])),
					["private"],
					ada(20),
				)
				b.imports.progress(id, 2, 5)
				if (id === "done") {
					b.imports.finish(id, { counts: { issues: 2 } }, 30)
				}
				if (id === "failed") {
					b.imports.finish(id, { why: "Lost source" }, 30)
				}
				if (id === "stopped") {
					b.imports.stop(id, ada(30))
				}
			}
			const poll = yield* api.ImportList(undefined, ADA)
			assert.deepStrictEqual(yield* api.ImportList(undefined, ADA), poll)
			assert.deepStrictEqual(
				poll.map((job) => job.id),
				ids.toReversed(),
			)
			for (const job of poll) {
				const full = b.imports.existing(job.id)
				if (!ended.includes(job.id)) {
					assert.deepStrictEqual(job, full)
					continue
				}
				assert.lengthOf(full.offered.people, size)
				assert.lengthOf(Object.keys(full.people), size)
				assert.deepStrictEqual(full.ticked, ["private"])
				assert.deepStrictEqual(job, {
					...full,
					offered: { people: [], private: [] },
					people: {},
					ticked: [],
				})
			}
			payloads.push(JSON.stringify(poll))
		}
		assert.strictEqual(payloads[0], payloads[1])
	}),
)

describe("confirming a group undo", () => {
	it.effect("rejects a stale bot preview and undoes just the reviewed reversals", () =>
		Effect.gen(function* () {
			const made = joined()
			const api = yield* clientOf(made)
			const group = { by: AGENT, from: 0, until: Number.MAX_SAFE_INTEGER }
			const file = (id: string) =>
				made.issues.file({ id, title: id }, actorOf("ada@example.com", AGENT, "mcp", 3), id)
			file("a")
			const first = yield* api.GroupUndoPlan({ group }, ADA)
			file("b")
			const request = { action: { reviewed: first.reviewed }, key: "u" }
			assert.strictEqual(yield* refusedTag(api.GroupUndo(request, CLAUDE)), "PeopleOnly")
			assert.strictEqual(yield* refusedTag(api.GroupUndo(request, ADA)), "Changed")
			assert.deepStrictEqual(
				[made.lastLine(), made.issues.get("a")?.archived, made.issues.get("b")?.archived],
				[2, false, false],
			)
			const plan = yield* api.GroupUndoPlan({ group }, ADA)
			assert.deepStrictEqual(
				yield* api.GroupUndo({ action: { reviewed: plan.reviewed }, key: "u" }, ADA),
				plan.run,
			)
			assert.deepStrictEqual(
				[made.lastLine(), made.issues.get("a")?.archived, made.issues.get("b")?.archived],
				[4, true, true],
			)
			file("c")
			const back = { action: { undo: "u" }, key: "back" }
			const result = yield* api.GroupUndo(back, ADA)
			assert.strictEqual(result.undone, 2)
			assert.deepStrictEqual(yield* api.GroupUndo(back, ADA), result)
			assert.deepStrictEqual(
				[made.lastLine(), ...["a", "b", "c"].map((id) => made.issues.get(id)?.archived)],
				[7, false, false, false],
			)
		}),
	)
	it.effect("never shares a private review or its receipt with another member", () =>
		Effect.gen(function* () {
			const board = joined()
			const api = yield* clientOf(board)
			const ada = person("ada@example.com", 4)
			for (const who of ["bob@example.com", "cy@example.com"]) {
				board.people.invite(who, ada)
				board.people.join(who, "Member", person(who, 4))
			}
			board.channels.start({ id: "d1", with: ["bob@example.com"] }, ada, "d1")
			board.messages.post(
				{ id: "m", home: "d1", homeType: "channel", body: "Private content" },
				person("ada@example.com", 10),
				"m",
			)
			const group = { from: 10, until: 11 }
			const plan = yield* api.GroupUndoPlan({ group }, ADA)
			const cy = asPerson("cy@example.com")
			const hidden = yield* api.GroupUndoPlan({ group }, cy)
			assert.strictEqual(plan.run.undone, 1)
			assert.isEmpty(hidden.run.lines)
			const ask = { action: { reviewed: plan.reviewed }, key: "same" }
			assert.deepStrictEqual(yield* api.GroupUndo(ask, ADA), plan.run)
			assert.strictEqual(yield* refusedTag(api.GroupUndo(ask, cy)), "Changed")
			assert.deepStrictEqual(
				yield* api.GroupUndo({ action: { reviewed: hidden.reviewed }, key: "same" }, cy),
				hidden.run,
			)
			assert.isEmpty((yield* api.GroupUndo({ action: { undo: "same" }, key: "back" }, cy)).lines)
		}),
	)
	it.effect("replays the reviewed result across reopen without archiving later issues", () =>
		Effect.gen(function* () {
			const sql = memory()
			const board = makeBoard(sql)
			const email = "ada@example.com"
			board.people.join(email, "Ada", person(email, 1))
			board.bots.connect(AGENT, "Claude", person(email, 2), { trusted: true })
			const api = yield* clientOf(board)
			const group = { by: AGENT, from: 0, until: Number.MAX_SAFE_INTEGER }
			board.issues.file({ id: "a", title: "A" }, actorOf(email, AGENT, "mcp", 3), "a")
			const plan = yield* api.GroupUndoPlan({ group }, ADA)
			const request = { action: { reviewed: plan.reviewed }, key: "u1" }
			assert.deepStrictEqual([board.lastLine(), board.issues.get("a")?.archived], [1, false])
			const result = yield* api.GroupUndo(request, ADA)
			assert.deepStrictEqual(result, plan.run)
			assert.deepStrictEqual([board.lastLine(), board.issues.get("a")?.archived], [2, true])
			board.issues.file({ id: "c", title: "C" }, actorOf(email, AGENT, "mcp", 4), "c")
			const again = makeBoard(sql)
			const state = () => [
				again.lastLine(),
				again.issues.get("a")?.archived,
				again.issues.get("c")?.archived,
			]
			assert.deepStrictEqual(state(), [3, true, false])
			const retry = yield* clientOf(again)
			assert.deepStrictEqual(yield* retry.GroupUndo(request, ADA), result)
			assert.deepStrictEqual(state(), [3, true, false])
		}),
	)
})
describe("whom a deployment vouches for", () => {
	it.effect("starts an unclaimed workspace only for someone it vouches for", () =>
		Effect.gen(function* () {
			const board = makeBoard(memory())
			const api = yield* vouchedClientOf(board, ACCOUNT)
			const stranger = asPerson("eve@example.com")
			const me = yield* api.Me(undefined, stranger)
			assert.deepStrictEqual([me.claiming, me.mayJoin], [true, false])
			assert.strictEqual(
				(yield* Effect.flip(api.Join({ name: "Eve", prefix: "EVE" }, stranger))).tag,
				"NotInvited",
			)
			assert.strictEqual(
				(yield* Effect.flip(api.Join({ name: "Eve" }, stranger))).tag,
				"NotInvited",
			)
			assert.isTrue(board.people.claiming())
			// the address is matched as written in the account, however it is cased
			assert.isTrue((yield* api.Me(undefined, ADA)).mayJoin)
			yield* api.Join({ name: "Ada", prefix: "ACME" }, ADA)
			assert.isFalse(board.people.claiming())
		}),
	)

	it.effect("lets its people into a claimed workspace without an invitation, and no others", () =>
		Effect.gen(function* () {
			const board = makeBoard(memory())
			board.people.join("ada@example.com", "Ada", person("ada@example.com", 1))
			const api = yield* vouchedClientOf(board, ACCOUNT)
			const CY = asPerson("cy@example.com")
			const EVE = asPerson("eve@example.com")
			assert.isTrue((yield* api.Me(undefined, CY)).mayJoin)
			assert.isFalse((yield* api.Me(undefined, EVE)).mayJoin)
			assert.strictEqual((yield* Effect.flip(api.Join({ name: "Eve" }, EVE))).tag, "NotInvited")
			yield* api.Join({ name: "Cy" }, CY)
			assert.strictEqual((yield* api.Me(undefined, CY)).name, "Cy")
			// someone invited by a member joins whether or not the account holds them
			board.people.invite("dan@example.com", person("ada@example.com", 3))
			const DAN = asPerson("dan@example.com")
			assert.isTrue((yield* api.Me(undefined, DAN)).mayJoin)
			yield* api.Join({ name: "Dan" }, DAN)
			assert.strictEqual((yield* api.Me(undefined, DAN)).name, "Dan")
		}),
	)

	it.effect("keeps out someone removed, though the account holds them", () =>
		Effect.gen(function* () {
			const board = makeBoard(memory())
			board.people.join("ada@example.com", "Ada", person("ada@example.com", 1))
			const api = yield* vouchedClientOf(board, ACCOUNT)
			const CY = asPerson("cy@example.com")
			yield* api.Join({ name: "Cy" }, CY)
			board.people.remove("cy@example.com", person("ada@example.com", 5))
			assert.isFalse((yield* api.Me(undefined, CY)).mayJoin)
			assert.strictEqual((yield* Effect.flip(api.Join({ name: "Cy" }, CY))).tag, "NotInvited")
		}),
	)

	it.effect("lets in no one new when it vouches for no one, and anyone when it says so", () =>
		Effect.gen(function* () {
			const none = makeBoard(memory())
			const closed = yield* vouchedClientOf(none, { _tag: "These", emails: [] })
			assert.isFalse((yield* closed.Me(undefined, ADA)).mayJoin)
			const open = makeBoard(memory())
			const anyone = yield* vouchedClientOf(open, { _tag: "Anyone" })
			assert.isTrue((yield* anyone.Me(undefined, ADA)).mayJoin)
		}),
	)

	it("is written as one text a deployment carries", () => {
		assert.strictEqual(vouchingSetting({ _tag: "Anyone" }), '{"_tag":"Anyone"}')
	})
})

describe("the server's answers", () => {
	it.effect(
		"a read the database can't answer is Unavailable, and the call beside it still answers",
		() =>
			Effect.gen(function* () {
				const sql = memory()
				const board = makeBoard(sql)
				board.people.join("ada@example.com", "Ada", person("ada@example.com", 1))
				sql.run("DROP TABLE stars")
				const logged: Array<string> = []
				const api = yield* clientOf(board)
				const [stars, people] = yield* Effect.all(
					[refusedTag(api.Stars(undefined, ADA)), refusedTag(api.People(undefined, ADA))],
					{ concurrency: "unbounded" },
				).pipe(
					Effect.provide(
						Logger.layer([Logger.make(({ message }) => logged.push(JSON.stringify(message)))]),
					),
				)
				assert.deepStrictEqual([stars, people], ["Unavailable", "ran"])
				// still a bug to fix: the log names the read
				assert.isTrue(logged.some((line) => line.includes("Stars could not be read")))
			}),
	)

	it.effect(
		"Me, the first read a page makes, is Unavailable too when the database can't answer",
		() =>
			Effect.gen(function* () {
				const sql = memory()
				const board = makeBoard(sql)
				board.people.join("ada@example.com", "Ada", person("ada@example.com", 1))
				const api = yield* clientOf(board)
				assert.strictEqual((yield* api.Me(undefined, ADA)).name, "Ada")
				sql.run("DROP TABLE workspace")
				const logged: Array<string> = []
				const tag = yield* refusedTag(api.Me(undefined, ADA)).pipe(
					Effect.provide(
						Logger.layer([Logger.make(({ message }) => logged.push(JSON.stringify(message)))]),
					),
				)
				assert.strictEqual(tag, "Unavailable")
				assert.isTrue(logged.some((line) => line.includes("Me could not be read")))
			}),
	)

	it.effect("a command that fails mid-way fails that call only, and writes nothing", () =>
		Effect.gen(function* () {
			const sql = memory()
			const board = makeBoard(sql)
			board.people.join("ada@example.com", "Ada", person("ada@example.com", 1))
			// the issue row goes in, then its change line can't be written
			sql.run(
				"CREATE TRIGGER broken AFTER INSERT ON changes WHEN NEW.type = 'issue' BEGIN SELECT RAISE(ABORT, 'disk gone'); END",
			)
			const api = yield* clientOf(board)
			const [filed, people] = yield* Effect.all(
				[
					Effect.exit(api.IssueFile({ issue: { id: "a", title: "Fix it" }, key: "k1" }, ADA)),
					refusedTag(api.People(undefined, ADA)),
				],
				{ concurrency: "unbounded" },
			)
			assert.isTrue(Exit.isFailure(filed) && Cause.hasDies(filed.cause))
			assert.strictEqual(people, "ran")
			assert.isUndefined(board.issues.get("a"))
			assert.deepStrictEqual(board.history("issue", "a"), [])
		}),
	)

	it.effect(
		"someone signed in who hasn't joined is refused a read, and Me still answers beside it",
		() =>
			Effect.gen(function* () {
				const api = yield* clientOf(makeBoard(memory()))
				const stranger = { headers: { [ACTOR_HEADER]: "new@example.com" } }
				const [list, bots, code, stars, me] = yield* Effect.all(
					[
						Effect.flip(api.IssueList({ filter: {}, order: "board", take: 10 }, stranger)),
						Effect.flip(api.Bots(undefined, stranger)),
						Effect.flip(api.CodeList({ filter: {}, take: 10 }, stranger)),
						Effect.flip(api.Stars(undefined, stranger)),
						api.Me(undefined, stranger),
					],
					{ concurrency: "unbounded" },
				)
				for (const refused of [list, bots, code, stars]) {
					assert.strictEqual(refused._tag === "Refused" ? refused.tag : refused._tag, "NotAMember")
				}
				// nobody has joined this board: the first to sign in may start it
				assert.deepStrictEqual(me, {
					email: "new@example.com",
					name: null,
					prefix: "KIR",
					formerPrefixes: [],
					mayJoin: true,
					claiming: true,
					agentService: false,
					tracker: false,
				})
			}),
	)

	it.effect("whoever claims the workspace picks its prefix; nobody else may", () =>
		Effect.gen(function* () {
			const board = makeBoard(memory())
			const api = yield* clientOf(board)
			const bad = yield* Effect.flip(api.Join({ name: "Ada", prefix: "kira" }, ADA))
			assert.strictEqual(bad.tag, "BadInput")
			// a refused join leaves the prefix as it was
			const blank = yield* Effect.flip(api.Join({ name: " ", prefix: "ACME" }, ADA))
			assert.strictEqual(blank.tag, "BadInput")
			assert.strictEqual(board.settings.prefix(), "KIR")
			assert.isTrue((yield* api.Me(undefined, ADA)).claiming)
			yield* api.Join({ name: "Ada", prefix: "ACME" }, ADA)
			const me = yield* api.Me(undefined, ADA)
			assert.strictEqual(me.prefix, "ACME")
			assert.isFalse(me.claiming)
			board.people.invite("ben@example.com", person("ada@example.com", 3))
			const late = yield* Effect.flip(
				api.Join(
					{ name: "Ben", prefix: "BEN" },
					{ headers: { [ACTOR_HEADER]: "ben@example.com" } },
				),
			)
			assert.strictEqual(late.tag, "BadInput")
			assert.strictEqual(board.settings.prefix(), "ACME")
			// invited is not joined: no name yet, so the screen offers Join; then their own name
			const BEN = { headers: { [ACTOR_HEADER]: "ben@example.com" } }
			assert.deepStrictEqual(
				[(yield* api.Me(undefined, BEN)).name, (yield* api.Me(undefined, BEN)).mayJoin],
				[null, true],
			)
			yield* api.Join({ name: "Ben" }, BEN)
			assert.strictEqual((yield* api.Me(undefined, BEN)).name, "Ben")
			// and someone removed has no name here either
			board.people.remove("ben@example.com", person("ada@example.com", 5))
			assert.strictEqual((yield* api.Me(undefined, BEN)).name, null)
		}),
	)

	it.effect("any member reads every connected bot's name, and nothing its person chose", () =>
		Effect.gen(function* () {
			const board = joined()
			const api = yield* clientOf(board)
			const BEN = { headers: { [ACTOR_HEADER]: "ben@example.com" } }
			board.people.invite("ben@example.com", person("ada@example.com", 3))
			// not a member yet: nothing
			assert.strictEqual(yield* refusedTag(api.BotNames(undefined, BEN)), "NotAMember")
			yield* api.Join({ name: "Ben" }, BEN)
			const gone = `agent_${"d".repeat(32)}`
			board.bots.connect(gone, "Codex", person("ada@example.com", 4))
			board.bots.disconnect(gone, person("ada@example.com", 5))
			board.botNotes.save(AGENT, "review.md", "Short PRs.", "", person("ada@example.com", 6))
			const own = yield* api.Bots(undefined, ADA)
			assert.isTrue(own.find((bot) => bot.id === AGENT)?.hasNoteHistory)
			// Ben's own list holds none of Ada's; the names hold hers, by name and person only
			assert.deepStrictEqual(yield* api.Bots(undefined, BEN), [])
			assert.deepStrictEqual(yield* api.BotNames(undefined, BEN), [
				{ id: AGENT, client: "Claude", owner: "ada@example.com", connectedAt: 2, name: "Claude" },
			])
		}),
	)

	it.effect("a person joins, files an issue, a bot edits it, and history says who", () =>
		Effect.gen(function* () {
			const api = yield* clientOf(joined())
			assert.deepStrictEqual(yield* api.Me(undefined, ADA), {
				email: "ada@example.com",
				name: "Ada",
				prefix: "KIR",
				formerPrefixes: [],
				mayJoin: true,
				claiming: false,
				agentService: false,
				tracker: false,
			})
			const filed = yield* api.IssueFile({ issue: { id: "a", title: "First" }, key: "k1" }, ADA)
			assert.strictEqual(filed.number, 1)
			const edited = yield* api.IssueEdit(
				{ id: "a", field: "priority", was: "none", to: "high", key: "k2" },
				CLAUDE,
			)
			assert.strictEqual(edited.priority, "high")
			const { history } = yield* api.IssueGet({ number: 1 }, ADA)
			assert.deepStrictEqual(
				history.map((line) => [line.field, line.by, line.kind, line.for]),
				[
					["created", "ada@example.com", "person", "ada@example.com"],
					["priority", AGENT, "agent", "ada@example.com"],
				],
			)
			const page = yield* api.IssueList({ filter: {}, order: "board", take: 10 }, ADA)
			assert.deepStrictEqual(
				page.entries.map((issue) => issue.id),
				["a"],
			)
			assert.strictEqual(yield* api.Pulse(undefined, ADA), 3)
		}),
	)

	it.effect("a doc's read names what it sits under: an issue by number, a doc by id", () =>
		Effect.gen(function* () {
			const board = joined()
			const ada = person("ada@example.com", 5)
			const issue = board.issues.file({ id: "t1", title: "Ship it" }, ada, "k1")
			board.docs.create({ id: "top", title: "Plan" }, ada, "k2")
			board.docs.create({ id: "onIssue", title: "Notes", home: "issue:t1" }, ada, "k3")
			board.docs.create({ id: "inside", title: "Part", home: "doc:top" }, ada, "k4")
			const api = yield* clientOf(board)
			const under = (id: string) => Effect.map(api.DocGet({ id }, ADA), (got) => got.under)
			assert.deepStrictEqual(
				[yield* under("top"), yield* under("onIssue"), yield* under("inside")],
				[
					null,
					{ type: "issue", number: issue.number, title: "Ship it", project: null },
					{ type: "doc", id: "top", title: "Plan" },
				],
			)
		}),
	)

	// SEEN (KIR-1407): archiving 50 or more issues from Actions sent one edit each, and every one
	// read the projects and the counts again while the rest were on their way
	it.effect("a change to many issues at once makes each, and says why one was not made", () =>
		Effect.gen(function* () {
			const api = yield* clientOf(joined())
			yield* api.IssueFile({ issue: { id: "a", title: "First" }, key: "k1" }, ADA)
			yield* api.IssueFile({ issue: { id: "b", title: "Second" }, key: "k2" }, ADA)
			const answered = yield* api.IssueEditMany(
				{
					edits: [
						{ id: "a", field: "archived", was: false, to: true },
						{ id: "b", field: "archived", was: true, to: false },
					],
					key: "k3",
				},
				ADA,
			)
			assert.deepStrictEqual(
				answered.map(({ id, reason }) => [id, reason === null]),
				[
					["a", true],
					["b", false],
				],
			)
			const { issue } = yield* api.IssueGet({ number: 1 }, ADA)
			assert.isTrue(issue.archived)
		}),
	)

	// SEEN 2026-12-19 (KIR-1167): after Archive 2 issues from Actions, one Cmd+Z took back only one;
	// the press made one change per issue and the undo walked them one at a time
	it.effect(
		"one undo takes back a change to many issues made in one press; a single change on its own",
		() =>
			Effect.gen(function* () {
				const board = joined()
				const api = yield* clientOf(board)
				for (const [id, title, key] of [
					["a", "First", "k1"],
					["b", "Second", "k2"],
					["c", "Third", "k3"],
				] as const) {
					yield* api.IssueFile({ issue: { id, title }, key }, ADA)
				}
				yield* api.IssueEdit(
					{ id: "c", field: "status", was: "backlog", to: "todo", key: "k4" },
					ADA,
				)
				yield* api.IssueEditMany(
					{
						edits: [
							{ id: "a", field: "archived", was: false, to: true },
							{ id: "b", field: "archived", was: false, to: true },
						],
						key: "k5",
					},
					ADA,
				)
				const both = yield* api.UndoLast({ since: 0, key: "u1" }, ADA)
				assert.strictEqual(both.what, "your changes to 2 issues")
				assert.deepStrictEqual(
					["a", "b", "c"].map((id) => [
						board.issues.get(id)?.archived,
						board.issues.get(id)?.status,
					]),
					[
						[false, "backlog"],
						[false, "backlog"],
						[false, "todo"],
					],
				)
				yield* api.UndoLast({ since: 0, key: "u2" }, ADA)
				assert.strictEqual(board.issues.get("c")?.status, "backlog")
			}),
	)

	it.effect("a project date can take the other along only as the caller saw it", () =>
		Effect.gen(function* () {
			const board = joined()
			const api = yield* clientOf(board)
			const start = 20_270_305
			const target = 20_270_312
			const later = 20_270_315
			const earlier = 20_270_301
			yield* api.ProjectCreate(
				{ project: { id: "p", title: "Plan", start, target }, key: "p" },
				ADA,
			)
			const move = { id: "p", field: "start", to: later } as const
			for (const [key, was] of [
				["old page", start],
				["missing", { start, target: null }],
				["different", { start, target: 20_270_311 }],
			] as const) {
				assert.strictEqual(
					yield* refusedTag(api.ProjectEdit({ ...move, was, key }, ADA)),
					"Changed",
				)
			}
			const up = { ...move, was: { start, target }, key: "up" }
			const moved = yield* api.ProjectEdit(up, ADA)
			assert.deepStrictEqual([moved.start, moved.target], [later, later])
			const back = yield* api.ProjectEdit(
				{
					id: "p",
					field: "target",
					was: { start: later, target: later },
					to: earlier,
					key: "back",
				},
				ADA,
			)
			assert.deepStrictEqual([back.start, back.target], [earlier, earlier])
			const replay = yield* api.ProjectEdit(up, ADA)
			assert.deepStrictEqual([replay.start, replay.target], [earlier, earlier])
			const cleared = yield* api.ProjectEdit(
				{ id: "p", field: "start", was: earlier, to: null, key: "clear" },
				ADA,
			)
			assert.deepStrictEqual([cleared.start, cleared.target], [null, earlier])
		}),
	)

	it.effect("refusals reach the caller with their tag", () =>
		Effect.gen(function* () {
			const board = makeBoard(memory())
			const api = yield* clientOf(board)
			const stranger = yield* Effect.flip(
				api.IssueFile({ issue: { id: "a", title: "First" }, key: "k1" }, ADA),
			)
			assert.strictEqual(stranger.tag, "NotAMember")
			yield* api.Join({ name: "Ada" }, ADA)
			board.bots.connect(AGENT, "Claude", person("ada@example.com", 2), { trusted: false })
			yield* api.IssueFile({ issue: { id: "a", title: "First" }, key: "k1" }, ADA)
			yield* api.IssueEdit({ id: "a", field: "status", was: "backlog", to: "todo", key: "k2" }, ADA)
			const stale = yield* Effect.flip(
				api.IssueEdit({ id: "a", field: "status", was: "backlog", to: "done", key: "k3" }, ADA),
			)
			assert.strictEqual(stale.tag, "Changed")
			yield* api.ProjectCreate({ project: { id: "p", title: "Plan" }, key: "k4" }, ADA)
			yield* api.ProjectEdit({ id: "p", field: "archived", was: false, to: true, key: "k5" }, ADA)
			const signedOut = yield* Effect.flip(
				api.IssueFile({ issue: { id: "b", title: "B" }, key: "k7" }),
			)
			assert.strictEqual(signedOut.tag, "SignedOut")
			const { line, ...undone } = yield* api.Undo({ seq: 2, key: "k8" }, ADA)
			assert.deepStrictEqual(undone, { type: "issue", record: "a" })
			// it names the line it wrote: undoing that one is the redo
			assert.isAbove(line ?? 0, 2)
		}),
	)

	it.effect("given names of its own, the server takes no caller's word under the plain ones", () =>
		Effect.gen(function* () {
			const names = callerHeaders("made-up-by-the-server")
			const api = yield* Effect.suspend(() => RpcTest.makeClient(Api)).pipe(
				Effect.provide(served(Effect.sync(() => handlers(makeBoard(memory()), names)))),
			)
			const spoofed = yield* Effect.flip(api.Join({ name: "Mallory" }, ADA))
			assert.strictEqual(spoofed.tag, "SignedOut")
			yield* api.Join({ name: "Ada" }, { headers: { [names.actor]: "ada@example.com" } })
		}),
	)

	it.effect(
		"a person makes a key for a script, answered whole the once and kept as its digest",
		() =>
			Effect.gen(function* () {
				const board = joined()
				const api = yield* clientOf(board)
				const { bot, key } = yield* api.ScriptKeyMake({ name: "CI" }, ADA)
				assert.match(key, /^ksk_[0-9a-f]{64}$/u)
				assert.deepStrictEqual(board.scriptKeys.byKey(yield* digestOf(key)), {
					bot: bot.id,
					person: "ada@example.com",
				})
				const other = yield* api.ScriptKeyMake({ name: "CI" }, ADA)
				assert.notStrictEqual(other.key, key)
				const itself = yield* Effect.flip(api.ScriptKeyMake({ name: "Mine" }, CLAUDE))
				assert.strictEqual(itself.tag, "PeopleOnly")
			}),
	)

	it.effect("a person sees the apps they connected and disconnects one; it is let in no more", () =>
		Effect.gen(function* () {
			const board = joined()
			const api = yield* clientOf(board)
			assert.deepStrictEqual(
				(yield* api.Bots(undefined, ADA)).map((bot) => [bot.client, bot.connected]),
				[["Claude", true]],
			)
			yield* api.ProjectCreate({ project: { id: "p", title: "Plan" }, key: "k1" }, ADA)
			yield* api.ProjectEdit({ id: "p", field: "archived", was: false, to: true, key: "k2" }, ADA)
			const bot = yield* Effect.flip(api.ProjectPurge({ id: "p", key: "k3" }, CLAUDE))
			assert.strictEqual(bot.tag, "PeopleOnly")
			const itself = yield* Effect.flip(api.BotDisconnect({ id: AGENT }, CLAUDE))
			assert.strictEqual(itself.tag, "PeopleOnly")
			assert.isFalse((yield* api.BotDisconnect({ id: AGENT }, ADA)).connected)
			const after = yield* Effect.flip(
				api.IssueFile({ issue: { id: "a", title: "First" }, key: "k4" }, CLAUDE),
			)
			assert.strictEqual(after.tag, "SignedOut")
		}),
	)

	it.effect(
		"what an agent on a person's machine asks is answered to that person, not to others or agents",
		() =>
			Effect.gen(function* () {
				const board = joined()
				const ada = person("ada@example.com", 3)
				board.people.invite("bob@example.com", ada)
				board.people.join("bob@example.com", "Bob", person("bob@example.com", 3))
				const BOB = { headers: { [ACTOR_HEADER]: "bob@example.com" } }
				const machine = `machine_${"a".repeat(32)}`
				board.machines.connect({ id: machine, name: "Studio" }, ada)
				board.machines.saidAcp(machine, true)
				board.code.start({ id: "s1", title: "Fix", machine, harness: "acp" }, ada, "k1")
				board.code.placed("s1", "t7", ada, "k2")
				const asked = { kind: "permission", since: 4, message: "npm test" } as const
				board.code.told("s1", "waiting", ada, 4, undefined, "host", asked)
				const api = yield* clientOf(board)
				const seen = (who: typeof ADA) =>
					Effect.gen(function* () {
						const { session } = yield* api.CodeGet({ id: "s1" }, who)
						const list = yield* api.CodeList({ filter: { everyone: true }, take: 10 }, who)
						return [session, ...list.entries].map((each) => each.doing?.message)
					})
				assert.deepStrictEqual(yield* seen(ADA), ["npm test", "npm test"])
				assert.deepStrictEqual(yield* seen(BOB), [null, null])
				assert.deepStrictEqual(yield* seen(CLAUDE), [null, null])
			}),
	)

	// SEEN: the sidebar listed the session, and its page said there was no such session
	it.effect("a session is over, and still read, once its machine was disconnected", () =>
		Effect.gen(function* () {
			const board = joined()
			const ada = person("ada@example.com", 3)
			const machine = `machine_${"a".repeat(32)}`
			board.machines.connect({ id: machine, name: "Studio" }, ada)
			board.machines.saidAcp(machine, true)
			board.code.start({ id: "s1", title: "Fix", machine, harness: "acp" }, ada, "k1")
			board.code.placed("s1", "t7", ada, "k2")
			const api = yield* clientOf(board)
			board.code.start({ id: "s2", title: "Next", machine, harness: "acp" }, ada, "k3")
			board.code.told("s1", "waiting", ada, 4)
			yield* api.MachineRevoke({ id: machine }, ADA)
			const after = yield* api.CodeGet({ id: "s1" }, ADA)
			assert.strictEqual(after.session.title, "Fix")
			// its agent went with the machine: it waits for nobody, and one not begun never will be
			assert.strictEqual(after.session.life._tag, "Closed")
			assert.strictEqual(board.code.get("s2")?.life._tag, "NotStarted")
		}),
	)

	it.effect("a person starts a coding session and sees only their own", () =>
		Effect.gen(function* () {
			const board = joined()
			board.people.invite("bob@example.com", person("ada@example.com", 3))
			board.people.join("bob@example.com", "Bob", person("bob@example.com", 3))
			const BOB = { headers: { [ACTOR_HEADER]: "bob@example.com" } }
			const api = yield* hostedClientOf(board)
			const session = { id: "s1", title: "Fix login", prompt: "Fix it" } as const
			const started = yield* api.CodeHost({ session, key: "k1" }, CLAUDE)
			assert.strictEqual(started.owner, "ada@example.com")
			yield* api.CodeEdit(
				{ id: "s1", field: "title", was: "Fix login", to: "Sign-in", key: "k2" },
				ADA,
			)
			const { history, outside } = yield* api.CodeGet({ id: "s1" }, ADA)
			assert.deepStrictEqual(
				history.map((line) => line.field),
				["created", "title"],
			)
			// asked for by an agent whose sign-in its person does not trust: it is marked outside
			assert.deepStrictEqual(outside, ["created"])
			// everyone may read a session; the list is the caller's own unless they ask for everyone's
			assert.strictEqual((yield* api.CodeGet({ id: "s1" }, BOB)).session.owner, "ada@example.com")
			// what it cost is told to everyone who can open it: the money is the workspace's
			board.costs.keep("s1", [{ turn: 1, micros: 420_000, unpriced: 0, at: 4 }])
			const cost = { _tag: "Known" as const, micros: 420_000 }
			assert.deepStrictEqual((yield* api.CodeGet({ id: "s1" }, ADA)).cost, cost)
			assert.deepStrictEqual((yield* api.CodeGet({ id: "s1" }, CLAUDE)).cost, cost)
			assert.deepStrictEqual((yield* api.CodeGet({ id: "s1" }, BOB)).cost, cost)
			assert.deepStrictEqual(
				(yield* api.CodeList({ filter: { everyone: true }, take: 10 }, BOB)).entries.map(
					(each) => each.title,
				),
				["Sign-in"],
			)
			assert.deepStrictEqual((yield* api.CodeList({ filter: {}, take: 10 }, BOB)).entries, [])
			assert.deepStrictEqual(
				(yield* api.CodeList({ filter: {}, take: 10 }, ADA)).entries.map((each) => each.title),
				["Sign-in"],
			)
			// one its person asked for themselves carries no mark
			board.code.host({ id: "s9", title: "Mine", prompt: "Go" }, person("ada@example.com", 5), "k9")
			assert.deepStrictEqual((yield* api.CodeGet({ id: "s9" }, ADA)).outside, [])
		}),
	)

	it.effect("a person starts a session on a machine of their own", () =>
		Effect.gen(function* () {
			const board = joined()
			const api = yield* clientOf(board)
			const machine = `machine_${"a".repeat(32)}`
			board.machines.connect({ id: machine, name: "Studio" }, person("ada@example.com", 4))
			board.machines.saidAcp(machine, true)
			const session = { id: "s1", title: "Fix login", machine, harness: "acp" } as const
			const started = yield* api.CodeStart({ session, key: "k1" }, ADA)
			assert.deepStrictEqual(
				[started.owner, started.machine, started.life],
				["ada@example.com", machine, { _tag: "Starting" }],
			)
		}),
	)

	it.effect("a session starts with what its first words name of kira, read for its person", () =>
		Effect.gen(function* () {
			const board = joined()
			const api = yield* hostedClientOf(board)
			const machine = `machine_${"a".repeat(32)}`
			board.machines.connect({ id: machine, name: "Studio" }, person("ada@example.com", 4))
			board.machines.saidAcp(machine, true)
			yield* api.IssueFile({ issue: { id: "i1", title: "Login breaks" }, key: "i1" }, ADA)
			const on = { title: "Fix", machine, harness: "acp" } as const
			yield* api.CodeStart(
				{ session: { ...on, id: "s1", prompt: "Fix KIR-1 first" }, key: "k1" },
				ADA,
			)
			assert.deepStrictEqual(
				board.code.get("s1")?.sentWith?.attached?.map((item) => [item.name, item.title]),
				[["KIR-1", "Login breaks"]],
			)
			// on the agents' host too, beside what is kept for its files
			yield* api.CodeHost(
				{ session: { id: "s2", title: "Fix", prompt: "Look at KIR-1" }, key: "k2" },
				ADA,
			)
			assert.deepStrictEqual(
				board.code.get("s2")?.sentWith?.attached?.map((item) => item.name),
				["KIR-1"],
			)
			// one that names what is not there is not started, and says which
			const refused = yield* Effect.flip(
				api.CodeStart({ session: { ...on, id: "s3", prompt: "Fix KIR-77" }, key: "k3" }, ADA),
			)
			assert.include(refused.message, "KIR-77 isn't here")
			assert.isUndefined(board.code.get("s3"))
			// words that name nothing start as they always did, with nothing kept
			yield* api.CodeStart({ session: { ...on, id: "s4", prompt: "Use UTF-8" }, key: "k4" }, ADA)
			assert.isUndefined(board.code.get("s4")?.sentWith?.attached)
		}),
	)

	// SEEN (KIR-1168): a milestone's delete was in no history, so once the page was left nothing named it to undo
	it.effect("a project's page lists its milestones' changes, a deleted one's too", () =>
		Effect.gen(function* () {
			const board = joined()
			const api = yield* clientOf(board)
			yield* api.ProjectCreate({ project: { id: "p", title: "Plan" }, key: "p1" }, ADA)
			yield* api.MilestoneCreate(
				{ milestone: { id: "m", project: "p", name: "Beta" }, key: "m1" },
				ADA,
			)
			yield* api.MilestoneEdit({ id: "m", field: "archived", was: false, to: true, key: "m2" }, ADA)
			const { history, moreHooks } = yield* api.ProjectGet({ id: "p" }, ADA)
			assert.deepStrictEqual(moreHooks, [])
			assert.deepStrictEqual(
				history.map((line) => [line.type, line.field, line.now === true]),
				[
					["project", "created", false],
					["milestone", "created", false],
					["milestone", "archived", true],
				],
			)
		}),
	)

	it.effect("a project's page reads what machines said stayed of its deleted sessions", () =>
		Effect.gen(function* () {
			const board = joined()
			const api = yield* clientOf(board)
			const ada = person("ada@example.com", 4)
			const machine = `machine_${"a".repeat(32)}`
			board.machines.connect({ id: machine, name: "Studio" }, ada)
			board.machines.saidAcp(machine, true)
			yield* api.ProjectCreate({ project: { id: "p", title: "Plan" }, key: "p1" }, ADA)
			yield* api.ProjectCreate({ project: { id: "q", title: "Other" }, key: "p2" }, ADA)
			const session = {
				id: "s1",
				title: "Fix login",
				project: "p",
				machine,
				harness: "acp",
			} as const
			yield* api.CodeStart({ session, key: "k1" }, ADA)
			yield* api.CodeEdit({ id: "s1", field: "archived", was: false, to: true, key: "k2" }, ADA)
			yield* api.CodePurge({ id: "s1", key: "k3" }, ADA)
			// nothing is said of it until its machine says something stayed
			assert.deepStrictEqual((yield* api.ProjectGet({ id: "p" }, ADA)).left, [])
			const left = [{ _tag: "Branch", name: "kira/s1", at: "/Users/ada/code/web" }] as const
			board.code.couldNotForget(machine, "s1", left, 9)
			assert.deepStrictEqual((yield* api.ProjectGet({ id: "p" }, ADA)).left, [
				{ machine, session: "s1", title: "A deleted session", left },
			])
			// another project's page says nothing of it
			assert.deepStrictEqual((yield* api.ProjectGet({ id: "q" }, ADA)).left, [])
		}),
	)

	it.effect(
		"machines are listed with whether each line is up, as whoever holds the board says",
		() =>
			Effect.gen(function* () {
				const board = joined()
				const up = `machine_${"a".repeat(32)}`
				const down = `machine_${"b".repeat(32)}`
				const gone = `machine_${"c".repeat(32)}`
				for (const [id, name] of [
					[up, "Studio"],
					[down, "Laptop"],
					[gone, "Old"],
				] as const) {
					board.machines.connect({ id, name }, person("ada@example.com", 4))
				}
				// a revoked machine is not listed, so its line is never asked after
				board.machines.revoke(gone, person("ada@example.com", 5))
				const asked: Array<ReadonlyArray<string>> = []
				const api = yield* Effect.suspend(() => RpcTest.makeClient(Api)).pipe(
					Effect.provide(
						served(
							Effect.sync(() =>
								handlers(board, PLAIN_HEADERS, {
									linesUp: (ids) => {
										asked.push(ids)
										return Effect.succeed(new Set([up]))
									},
								}),
							),
						),
					),
				)
				const listed = yield* api.Machines(undefined, ADA)
				assert.deepStrictEqual(
					listed.map((each) => [each.name, each.online]),
					[
						["Studio", true],
						["Laptop", false],
					],
				)
				assert.deepStrictEqual(asked, [[up, down]])
				// with nobody to say, none is up
				const plain = yield* clientOf(board)
				assert.ok((yield* plain.Machines(undefined, ADA)).every((each) => !each.online))
			}),
	)

	it.effect(
		"a person suggests changes to a doc, takes one hunk, turns one down, and withdraws the rest",
		() =>
			Effect.gen(function* () {
				const board = joined()
				board.docs.create(
					{ id: "d", title: "Plan", text: "One.\n\nTwo.\n\nThree.\n" },
					person("ada@example.com", 3),
					"kd",
				)
				const api = yield* clientOf(board)
				const blocks = board.docs.blocks("d")
				const made = yield* api.DocSuggest(
					{
						id: "s1",
						doc: "d",
						summary: "Tidy",
						edits: [
							{ _tag: "Replace", block: blocks[0]?.id ?? "", markdown: "First." },
							{ _tag: "Delete", block: blocks[1]?.id ?? "" },
							{ _tag: "Insert", markdown: "Four.", after: blocks[2]?.id ?? "" },
						],
					},
					ADA,
				)
				assert.deepStrictEqual([made.state, made.hunks.length], ["open", 3])
				assert.deepStrictEqual(
					(yield* api.DocSuggestions({ doc: "d" }, ADA)).map((each) => each.id),
					["s1"],
				)
				const taken = yield* api.HunkAccept({ suggestion: "s1", i: 0, key: "h0" }, ADA)
				assert.strictEqual(taken.hunks[0]?.state, "accepted")
				assert.strictEqual(board.docs.get("d")?.text, "First.\n\nTwo.\n\nThree.\n")
				const left = yield* api.HunkReject({ suggestion: "s1", i: 1 }, ADA)
				assert.strictEqual(left.hunks[1]?.state, "rejected")
				const gone = yield* api.SuggestionWithdraw({ suggestion: "s1" }, ADA)
				assert.strictEqual(gone.state, "withdrawn")
				assert.strictEqual(
					yield* refusedTag(api.HunkAccept({ suggestion: "s1", i: 2, key: "h2" }, ADA)),
					"NotAllowedHere",
				)
			}),
	)

	// A tool is confirmed by its name only on the agent service's word that it can call it.
	it.effect(
		"confirms a tool by its name only when the agent service finds no problem with it",
		() =>
			Effect.gen(function* () {
				const board = joined()
				let says: string | null = "No credential in the bot's vault is for that server."
				const asked: Array<string> = []
				const api = yield* Effect.suspend(() => RpcTest.makeClient(Api)).pipe(
					Effect.provide(
						served(
							Effect.sync(() =>
								handlers(board, PLAIN_HEADERS, {
									hosted: true,
									checkTool: (connection, tool) =>
										Effect.sync(() => {
											asked.push(`${connection.id} ${tool}`)
											return says
										}),
								}),
							),
						),
					),
				)
				yield* api.ConnectionStart(
					{
						connection: { id: "c1", owner: AGENT, server: "https://tools.example.com/mcp" },
						key: "cs",
					},
					ADA,
				)
				// the host found a problem: refused, in its words, and nothing is confirmed
				assert.strictEqual(
					yield* refusedTag(api.ConnectionToolName({ id: "c1", tool: "search", key: "t1" }, ADA)),
					"BadInput",
				)
				assert.deepStrictEqual(
					[board.connections.get("c1")?.state, board.connections.get("c1")?.tools.length],
					["checking", 0],
				)
				// the host finds none: the tool is listed, never read-only, and the connection works
				says = null
				const made = yield* api.ConnectionToolName({ id: "c1", tool: "search", key: "t2" }, ADA)
				assert.deepStrictEqual(
					[made.state, made.tools.map((tool) => [tool.name, tool.readOnly, tool.policy])],
					["working", [["search", false, "each"]]],
				)
				assert.deepStrictEqual(asked, ["c1 search", "c1 search"])
				// a bot acting for its person does not confirm a tool, and the host is not asked for it
				assert.strictEqual(
					yield* refusedTag(api.ConnectionToolName({ id: "c1", tool: "send", key: "t3" }, CLAUDE)),
					"PeopleOnly",
				)
				assert.strictEqual(asked.length, 2)
				// a name that is no tool's name is refused before the host is asked
				assert.strictEqual(
					yield* refusedTag(api.ConnectionToolName({ id: "c1", tool: "a b/c", key: "t4" }, ADA)),
					"BadInput",
				)
				assert.strictEqual(asked.length, 2)
			}),
	)

	it.effect("gives an app connected from a bot's page to that bot, and only the caller's own", () =>
		Effect.gen(function* () {
			const board = joined()
			const api = yield* clientOf(board)
			const start = (id: string, bot: string) =>
				api.ConnectionStart(
					{
						connection: { id, owner: "workspace", server: "https://tools.example.com/mcp" },
						bot,
						key: `start-${id}`,
					},
					ADA,
				)
			const made = yield* start("c1", AGENT)
			// sent again, it is the same connection, given once; its tools still wait to be confirmed
			const again = yield* start("c1", AGENT)
			assert.deepStrictEqual(
				[made.attached, again.attached, again.state, again.tools.length],
				[[AGENT], [AGENT], "checking", 0],
			)
			// a bot that isn't the caller's: refused whole, so nothing is connected either
			assert.strictEqual(yield* refusedTag(start("c2", `agent_${"e".repeat(32)}`)), "NotFound")
			assert.strictEqual(board.connections.get("c2"), undefined)
		}),
	)

	it.effect("every person-only operation is refused to a bot acting for its person", () =>
		Effect.gen(function* () {
			const board = joined()
			const ada = person("ada@example.com", 3)
			board.projects.create({ id: "p", title: "Old" }, ada, "k0")
			board.projects.edit("p", "archived", false, true, ada, "k1")
			board.labels.create({ id: "label_x", name: "Bug", color: "red" }, ada, "k2")
			const api = yield* clientOf(board)
			const claude = board.bots.admit("ada@example.com", AGENT, "mcp", 4)
			// one call per entry: a new entry on the list without one here fails to compile
			const asBot: Record<PersonOnly, Effect.Effect<string>> = {
				Join: refusedTag(api.Join({ name: "Claude" }, CLAUDE)),
				Rename: refusedTag(api.PersonRename({ name: "Claude" }, CLAUDE)),
				ConnectBot: thrown(() => board.bots.connect(`agent_${"d".repeat(32)}`, "Other", claude)),
				Standing: refusedTag(api.StandingRevoke({ id: "none", key: "sr" }, CLAUDE)),
				DesignAgentEditsSeen: refusedTag(api.DesignAgentEditsSeen({ id: "none", at: 1 }, CLAUDE)),
				Connection: refusedTag(
					api.ConnectionStart(
						{
							connection: { id: "conn_1", owner: AGENT, server: "https://tools.example.com/mcp" },
							key: "cs",
						},
						CLAUDE,
					),
				),
				DisconnectBot: refusedTag(api.BotDisconnect({ id: AGENT }, CLAUDE)),
				AutomationSecret: refusedTag(api.AutomationSecretRemove({ name: "POST_KEY" }, CLAUDE)),
				UndoLast: refusedTag(api.UndoLast({ since: 0, key: "u" }, CLAUDE)),
				ImportIssue: refusedTag(
					api.ContactMirror(
						{ contact: { source: "tracker", sourceId: "u1", name: "Cy" }, key: "i" },
						CLAUDE,
					),
				),
				TakeBackup: thrown(() => board.ownBackup(claude)),
				PurgeProject: refusedTag(api.ProjectPurge({ id: "p", key: "x" }, CLAUDE)),
				PurgeIssue: refusedTag(api.IssuePurge({ id: "t", key: "y" }, CLAUDE)),
				PurgeDoc: refusedTag(api.DocPurge({ id: "d", key: "y2" }, CLAUDE)),
				DocDiscard: refusedTag(api.DocDiscard({ id: "d", key: "y3" }, CLAUDE)),
				TableDiscard: refusedTag(api.TableDiscard({ id: "t", key: "y4" }, CLAUDE)),
				PurgeContact: refusedTag(api.ContactPurge({ id: "c", key: "z" }, CLAUDE)),
				Emoji: refusedTag(api.EmojiSet({ message: "m", emoji: "👍", on: true }, CLAUDE)),
				LibraryItem: refusedTag(api.WhiteboardItemArchive({ id: "none", archived: true }, CLAUDE)),
				Star: refusedTag(api.StarSet({ type: "issue", id: "t", on: true }, CLAUDE)),
				View: refusedTag(api.ViewDelete({ id: "v" }, CLAUDE)),
				Notice: refusedTag(api.NoticeMark({ id: 1, state: "read" }, CLAUDE)),
				Follow: refusedTag(api.FollowSet({ type: "project", id: "p", on: true }, CLAUDE)),
				AnswerApproval: refusedTag(api.ApprovalAnswer({ id: "none", yes: true }, CLAUDE)),
				ChangeBot: refusedTag(api.BotSet({ id: AGENT, choice: "trusted", to: true }, CLAUDE)),
				ManagePeople: refusedTag(api.PersonInvite({ email: "new@example.com" }, CLAUDE)),
				Preferences: refusedTag(api.PreferencesSet({ keys: {} }, CLAUDE)),
				Notifications: refusedTag(api.NotificationsSet({ browser: false }, CLAUDE)),
				Machine: refusedTag(api.Machines(undefined, CLAUDE)),
				PurgeChannel: refusedTag(api.ChannelPurge({ id: "none", key: "z" }, CLAUDE)),
				RemovePerson: refusedTag(api.PersonRemove({ email: "ben@example.com", key: "rp" }, CLAUDE)),
				Channel: refusedTag(
					api.ChannelCreate({ channel: { id: "ch", title: "general" }, key: "ch" }, CLAUDE),
				),
				Label: refusedTag(
					api.LabelEdit(
						{ id: "label_x", field: "color", was: "red", to: "blue", key: "lc" },
						CLAUDE,
					),
				),
				Import: refusedTag(api.ImportList(undefined, CLAUDE)),
				AcceptHunk: refusedTag(api.HunkAccept({ suggestion: "s", i: 0, key: "h" }, CLAUDE)),
				SharedNote: refusedTag(api.AboutMeSave({ text: "x", was: "" }, CLAUDE)),
				Skill: refusedTag(api.SkillArchive({ id: "none", archived: true, key: "sk" }, CLAUDE)),
				Dashboard: refusedTag(
					api.DashboardCreate({ dashboard: { id: "dash_x", title: "Mine" }, key: "dc" }, CLAUDE),
				),
				TurnOnAutomation: refusedTag(
					api.AutomationTurnOn(
						{ id: "auto_x", was: 1, digest: "d", policies: {}, key: "ton" },
						CLAUDE,
					),
				),
				RunDry: refusedTag(api.AutomationRunNow({ id: "a1", key: "rd", dry: true }, CLAUDE)),
				RetryRun: refusedTag(api.AutomationRunRetry({ was: "a1.1", key: "rr" }, CLAUDE)),
				StopRun: refusedTag(api.AutomationRunStop({ run: "a1.1", key: "sr" }, CLAUDE)),
				PauseAutomations: refusedTag(api.AutomationsPause({ paused: true, key: "pa" }, CLAUDE)),
				SetBuiltInRule: refusedTag(
					api.BuiltInRuleSet(
						{ rule: "pr_opened", project: null, does: { _tag: "Off" }, key: "br" },
						CLAUDE,
					),
				),
				MakeAutomationHook: refusedTag(api.AutomationHookMake({ id: "auto_x", key: "mh" }, CLAUDE)),
				MakeBot: refusedTag(
					api.HostedBotMake(
						{ bot: { id: `agent_${"e".repeat(32)}`, name: "Max", emoji: "🤖", instructions: "" } },
						CLAUDE,
					),
				),
				ChatWithBot: refusedTag(
					api.BotChatStart({ chat: { id: "chat_aaaaaaaa", bot: AGENT, text: "Hi" } }, CLAUDE),
				),
				GoBack: refusedTag(
					api.GoBack(
						{ type: "issue", id: "t", reviewed: { seq: 1, revision: "preview" }, key: "g" },
						CLAUDE,
					),
				),
				UndoGroup: refusedTag(api.GroupUndo({ action: { undo: "prior" }, key: "gu" }, CLAUDE)),
				PurgeSession: refusedTag(api.CodePurge({ id: "code_x", key: "pg" }, CLAUDE)),
			}
			for (const operation of PERSON_ONLY) {
				assert.strictEqual(yield* asBot[operation], "PeopleOnly", operation)
			}
		}),
	)

	it.effect(
		"a refused command leaves a line in the gate log: who, which command, why, and none of its words",
		() =>
			Effect.gen(function* () {
				const board = joined()
				const api = yield* clientOf(board)
				const secret = "hunter2 is the password"
				const edit = { id: "missing", field: "title", was: "", to: secret, key: "k1" } as const
				assert.strictEqual(yield* refusedTag(api.IssueEdit(edit, ADA)), "NotFound")
				assert.strictEqual(
					yield* refusedTag(api.IssueEdit({ ...edit, key: "k2" }, CLAUDE)),
					"NotFound",
				)
				// a command that runs leaves nothing
				yield* api.IssueFile({ issue: { id: "t", title: "Ship" }, key: "k3" }, ADA)
				const noted = yield* api.Refusals({ take: 10 }, ADA)
				assert.deepStrictEqual(
					noted.map((line) => [
						line.command,
						line.refused,
						line.by,
						line.kind,
						line.for,
						line.door,
					]),
					[
						["IssueEdit", "NotFound", AGENT, "agent", "ada@example.com", "mcp"],
						["IssueEdit", "NotFound", "ada@example.com", "person", "ada@example.com", "screen"],
					],
				)
				assert.isFalse(JSON.stringify(noted).includes("hunter2"))
				assert.isFalse(JSON.stringify(board.backup()).includes("refusals"))
			}),
	)

	it.effect("a person starts a session from a standing message, which then shows it", () =>
		Effect.gen(function* () {
			const board = joined()
			const api = yield* hostedClientOf(board)
			const ada = person("ada@example.com", 4)
			board.channels.create({ id: "c1", title: "general" }, ada, "c1")
			for (const id of ["m1", "m2"]) {
				yield* api.MessagePost(
					{ message: { id, homeType: "channel", home: "c1", body: "Fix the login bug" }, key: id },
					ADA,
				)
			}
			// the message as a start reads it: its words, and who wrote it and where
			const read = yield* api.MessageGet({ id: "m1" }, ADA)
			assert.deepStrictEqual(
				[read.message.body, read.asked],
				["Fix the login bug", { words: "Ada in # general", path: "/chat/c1" }],
			)
			const start = (id: string, askedIn: string) =>
				api.CodeHost({ session: { id, title: id, prompt: "Go" }, key: `s:${id}`, askedIn }, ADA)
			assert.strictEqual((yield* start("s1", "m1")).askedIn, "m1")
			assert.deepStrictEqual(
				(yield* api.Thread({ homeType: "channel", home: "c1" }, ADA)).map(
					(message) => message.sessions,
				),
				[["s1"], []],
			)
			// a retracted message, or none, is nothing to start from: no session is made
			board.messages.edit("m2", "archived", false, true, ada, "r2")
			assert.strictEqual(yield* refusedTag(start("s2", "m2")), "NotFound")
			assert.strictEqual(yield* refusedTag(start("s3", "nothing")), "NotFound")
			assert.strictEqual(yield* refusedTag(api.MessageGet({ id: "m2" }, ADA)), "NotFound")
			assert.deepStrictEqual(
				board.code.list("ada@example.com", {}, { take: 10 }).entries.map((each) => each.id),
				["s1"],
			)
		}),
	)

	it.effect("neither way of starting a session takes a message from a direct conversation", () =>
		Effect.gen(function* () {
			const board = joined()
			const api = yield* hostedClientOf(board)
			const ada = person("ada@example.com", 4)
			board.people.invite("bob@example.com", ada)
			board.people.join("bob@example.com", "Bob", person("bob@example.com", 4))
			board.channels.start({ id: "d1", with: ["bob@example.com"] }, ada, "d1")
			for (const [id, home] of [["md", "d1"]] as const) {
				yield* api.MessagePost(
					{ message: { id, homeType: "channel", home, body: "The refund" }, key: id },
					ADA,
				)
			}
			// Ada reads it, and still neither way starts a session: a session is everyone's to read
			for (const askedIn of ["md"]) {
				const hosted = { id: `h_${askedIn}`, title: "Go", prompt: "Go" }
				assert.strictEqual(
					yield* refusedTag(api.CodeHost({ session: hosted, key: `h:${askedIn}`, askedIn }, ADA)),
					"BadInput",
				)
				const onMachine = {
					id: `s_${askedIn}`,
					title: "Go",
					machine: `machine_${"e".repeat(32)}`,
					harness: "acp" as const,
				}
				assert.strictEqual(
					yield* refusedTag(
						api.CodeStart({ session: onMachine, key: `s:${askedIn}`, askedIn }, ADA),
					),
					"BadInput",
				)
			}
			assert.deepStrictEqual(board.code.list("ada@example.com", {}, { take: 10 }).entries, [])
		}),
	)

	it.effect(
		"a hosted session is refused in words where no host is set up, and nothing is started",
		() =>
			Effect.gen(function* () {
				const board = joined()
				const api = yield* clientOf(board)
				const session = { id: "code_h", title: "Go", prompt: "Build it", model: "m" }
				const refused = yield* Effect.flip(api.CodeHost({ session, key: "k1" }, ADA))
				assert.deepStrictEqual([refused.tag, refused.message], ["NotAllowedHere", NO_HOST])
				assert.isUndefined(board.code.get("code_h"))
				assert.strictEqual(
					yield* refusedTag(api.CodeRetry({ id: "code_h", key: "r9" }, ADA)),
					"NotAllowedHere",
				)
			}),
	)

	it.effect(
		"a hosted session starts and waits for its run, and a failed start is tried again",
		() =>
			Effect.gen(function* () {
				const board = joined()
				const ada = person("ada@example.com", 4)
				const api = yield* Effect.suspend(() => RpcTest.makeClient(Api)).pipe(
					Effect.provide(
						served(Effect.sync(() => handlers(board, PLAIN_HEADERS, { hosted: true }))),
					),
				)
				board.channels.create({ id: "c1", title: "general" }, ada, "c1")
				board.messages.post(
					{ id: "m1", homeType: "channel", home: "c1", body: "Fix it" },
					ada,
					"m1",
				)
				const session = { id: "code_h", title: "Go", prompt: "Build it", model: "m" }
				const started = yield* api.CodeHost({ session, key: "k1", askedIn: "m1" }, ADA)
				assert.deepStrictEqual(
					[started.machine, started.harness, started.life, started.askedIn],
					[null, "pi", { _tag: "Starting" }, "m1"],
				)
				// a message that does not stand starts nothing
				assert.strictEqual(
					yield* refusedTag(
						api.CodeHost(
							{ session: { ...session, id: "code_i" }, key: "k2", askedIn: "nope" },
							ADA,
						),
					),
					"NotFound",
				)
				// still starting: not to be tried again; after the host said no, it is
				assert.strictEqual(
					yield* refusedTag(api.CodeRetry({ id: "code_h", key: "r0" }, ADA)),
					"BadInput",
				)
				// it waits for a run; after the host said no it waits for its owner, who tries again
				const waiting = () => board.code.unstarted(10).map((each) => each.id)
				assert.deepStrictEqual(waiting(), ["code_h"])
				board.code.fail("code_h", "refused", ada, "f1")
				assert.deepStrictEqual(waiting(), [])
				yield* api.CodeRetry({ id: "code_h", key: "r1" }, ADA)
				assert.deepStrictEqual(waiting(), ["code_h"])
			}),
	)

	it.effect("a session says where it was talked about: the messages that name it", () =>
		Effect.gen(function* () {
			const board = joined()
			const api = yield* hostedClientOf(board)
			const ada = person("ada@example.com", 4)
			board.channels.create({ id: "c1", title: "general" }, ada, "c1")
			for (const id of ["code_one", "code_one_more"]) {
				yield* api.CodeHost({ session: { id, title: id, prompt: "Go" }, key: `s:${id}` }, ADA)
			}
			const say = (id: string, body: string) =>
				api.MessagePost({ message: { id, homeType: "channel", home: "c1", body }, key: id }, ADA)
			yield* say("m1", "Look at /code/code_one before lunch")
			yield* say("m2", "and https://kira.example/code/code_one too")
			// another session's address that starts the same, a path that only ends the same, and no address
			yield* say("m3", "not this: /code/code_one_more")
			yield* say("m4", "nor this: /docs/code/code_one")
			yield* say("m5", "code_one, by name alone")
			yield* say("m6", "retracted: /code/code_one")
			board.messages.edit("m6", "archived", false, true, ada, "r6")
			const discussed = (yield* api.CodeGet({ id: "code_one" }, ADA)).discussed
			assert.deepStrictEqual(
				discussed.map((message) => [message.id, message.homeTitle]),
				[
					["m2", "general"],
					["m1", "general"],
				],
			)
			assert.deepStrictEqual(
				(yield* api.CodeGet({ id: "code_one_more" }, ADA)).discussed.map((message) => message.id),
				["m3"],
			)
		}),
	)

	it.effect("a thread says, under each message, the Code sessions asked for in it", () =>
		Effect.gen(function* () {
			const board = joined()
			const api = yield* clientOf(board)
			const ada = person("ada@example.com", 4)
			yield* api.IssueFile({ issue: { id: "t", title: "Login" }, key: "k1" }, ADA)
			for (const id of ["m1", "m2"]) {
				yield* api.MessagePost(
					{ message: { id, homeType: "issue", home: "t", body: "Fix the login bug" }, key: id },
					ADA,
				)
			}
			const start = (id: string, askedIn: string | null) =>
				board.code.host({ id, title: id, prompt: "Go" }, ada, `s:${id}`, askedIn)
			start("first", "m1")
			start("second", "m1")
			start("unasked", null)
			const sessions = () =>
				Effect.map(api.Thread({ homeType: "issue", home: "t" }, ADA), (thread) =>
					thread.map((message) => [message.id, message.sessions]),
				)
			assert.deepStrictEqual(yield* sessions(), [
				["m1", ["first", "second"]],
				["m2", []],
			])
			// an archived session is in no list, this one included
			board.code.edit("first", "archived", false, true, ada, "a1")
			assert.deepStrictEqual(yield* sessions(), [
				["m1", ["second"]],
				["m2", []],
			])
		}),
	)

	it.effect("the screens' reads say which words are from outside", () =>
		Effect.gen(function* () {
			const board = joined()
			const api = yield* clientOf(board)
			// Claude isn't trusted: what it files and says is marked
			yield* api.IssueFile({ issue: { id: "t", title: "From the bot" }, key: "k1" }, CLAUDE)
			yield* api.MessagePost(
				{ message: { id: "m1", homeType: "issue", home: "t", body: "Bot's words" }, key: "k2" },
				CLAUDE,
			)
			yield* api.MessagePost(
				{ message: { id: "m2", homeType: "issue", home: "t", body: "Ada's words" }, key: "k3" },
				ADA,
			)
			assert.deepStrictEqual((yield* api.IssueGet({ number: 1 }, ADA)).outside, ["created"])
			assert.deepStrictEqual(
				(yield* api.Thread({ homeType: "issue", home: "t" }, ADA)).map(
					(message) => message.outside,
				),
				[true, false],
			)
		}),
	)
	/** A draft with one tool step, as the builder holds it before it is saved. */
	const TOOL_DRAFT = {
		trigger: { kind: "manual" },
		start: "send",
		steps: {
			send: {
				kind: "tool",
				connection: "c1",
				action: {
					_tag: "Mcp",
					tool: "send",
					inputSchema: {
						type: "object",
						properties: { text: { type: "string" } },
						required: ["text"],
					},
				},
				tool: null,
				input: { text: "{{trigger.body.text}}" },
				next: null,
			},
		},
		bot: AGENT,
		budget: 100,
	} satisfies Definition

	it.effect(
		"a draft's step tried without a run says what it would call, on the graph a run is sent with",
		() =>
			Effect.gen(function* () {
				const board = joined()
				const asked: Array<{ readonly step: string; readonly nodes: ReadonlyArray<string> }> = []
				const api = yield* Effect.suspend(() => RpcTest.makeClient(Api)).pipe(
					Effect.provide(
						served(
							Effect.sync(() =>
								handlers(board, PLAIN_HEADERS, {
									hosted: true,
									testStep: (graph, step, samples) =>
										Effect.sync(() => {
											asked.push({ step, nodes: Object.keys(graph.nodes) })
											return {
												verdict: "passed",
												action: {
													type: "tool" as const,
													node: "send",
													name: "send",
													arguments: { text: samples.text ?? null },
												},
											}
										}),
								}),
							),
						),
					),
				)
				assert.deepStrictEqual(
					yield* api.AutomationStepTest(
						{ definition: TOOL_DRAFT, step: "send", samples: { text: "hello" } },
						ADA,
					),
					{ _tag: "Tested", verdict: "passed", arguments: { text: "hello" }, actionName: "send" },
				)
				// the step's node, as the compile of the draft made it: the tool node, with the yes
				// its starting policy puts before it, exactly as a run is sent with
				assert.deepStrictEqual(asked, [
					{ step: "send", nodes: ["send", "send__ask", "send__gate"] },
				])
			}),
	)

	it.effect("a step tried where there is no agents' host says so in the answer", () =>
		Effect.gen(function* () {
			const api = yield* clientOf(joined())
			assert.deepStrictEqual(
				yield* api.AutomationStepTest({ definition: TOOL_DRAFT, step: "send", samples: {} }, ADA),
				{ _tag: "NoHost" },
			)
		}),
	)
})

const MAX = `agent_${"a".repeat(32)}`
const ada = (at: number) => person("ada@example.com", at)
const sessionsOn = (board: Board) => board.code.list(null, { issue: "i1" }, { take: 10 }).entries

/** Ada, Claude, a project on a repository with an issue, and Ada's bot Max, made on the host. */
const ready = () => {
	const board = joined()
	board.projects.create({ id: "p1", title: "Web" }, ada(3), "p1")
	board.projects.edit("p1", "repo", null, "https://github.com/acme/web", ada(3), "p1r")
	board.issues.file({ id: "i1", title: "Make login work", project: "p1" }, ada(4), "i1")
	board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, ada(5), null)
	board.hosted.made(MAX, { agent: "agent_host_1", vault: "vlt_1", keyDigest: "d1" }, 6)
	return board
}

describe("delegating through the Api", () => {
	it.effect(
		"a person's delegation from the screen starts the session: it goes through the board's own edit",
		() =>
			Effect.gen(function* () {
				const board = ready()
				const api = yield* hostedClientOf(board)
				const edited = yield* api.IssueEdit(
					{ id: "i1", field: "delegate", was: null, to: MAX, key: "d1" },
					ADA,
				)
				assert.deepStrictEqual([edited.delegate, edited.status], [MAX, "in_progress"])
				assert.deepStrictEqual(
					sessionsOn(board).map((each) => [each.owner, each.issue]),
					[["ada@example.com", "i1"]],
				)
			}),
	)

	it.effect("a bot's delegation, for its person, names the bot and starts none", () =>
		Effect.gen(function* () {
			const board = ready()
			const api = yield* hostedClientOf(board)
			const edited = yield* api.IssueEdit(
				{ id: "i1", field: "delegate", was: null, to: MAX, key: "d1" },
				CLAUDE,
			)
			assert.strictEqual(edited.delegate, MAX)
			assert.deepStrictEqual(sessionsOn(board), [])
		}),
	)
})

/** A draft with a webhook start and one agent step. */
const HOOK_DRAFT = {
	trigger: { kind: "webhook" },
	start: "triage",
	steps: { triage: { kind: "agent", prompt: "Triage {{trigger.body.title}}", next: null } },
	bot: AGENT,
	budget: 100,
} satisfies Definition

describe("a webhook draft's first save", () => {
	it.effect("makes its address on the server, and says it the once", () =>
		Effect.gen(function* () {
			const board = joined()
			board.automations.create({ id: "a1", title: "Triage" }, person("ada@example.com", 3), "a1")
			const api = yield* clientOf(board)
			assert.deepStrictEqual(board.automations.hookDigests("a1", 10), [])
			const saved = yield* api.AutomationSaveDraft(
				{ id: "a1", was: 0, definition: HOOK_DRAFT, key: "t" },
				asPerson("ada@example.com"),
			)
			// the answer says the address the save made, the once
			assert.notStrictEqual(saved.address, null)
			assert.ok((saved.address ?? "").startsWith("/api/hooks/automation/a1/"))
			assert.strictEqual(board.automations.hookDigests("a1", 10).length, 1)
			// a save where an address stands makes none, and says none
			const again = yield* api.AutomationSaveDraft(
				{ id: "a1", was: 1, definition: HOOK_DRAFT, key: "t2" },
				asPerson("ada@example.com"),
			)
			assert.strictEqual(again.address, null)
			assert.strictEqual(board.automations.hookDigests("a1", 10).length, 1)
		}),
	)

	it.effect("makes no address for a draft whose start is not a webhook", () =>
		Effect.gen(function* () {
			const board = joined()
			board.automations.create({ id: "a1", title: "Manual" }, person("ada@example.com", 3), "a1")
			const api = yield* clientOf(board)
			const saved = yield* api.AutomationSaveDraft(
				{
					id: "a1",
					was: 0,
					definition: { ...HOOK_DRAFT, trigger: { kind: "manual" } },
					key: "t",
				},
				asPerson("ada@example.com"),
			)
			assert.strictEqual(saved.address, null)
			assert.deepStrictEqual(board.automations.hookDigests("a1", 10), [])
		}),
	)
})
