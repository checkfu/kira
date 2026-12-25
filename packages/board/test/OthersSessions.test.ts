import { assert, describe, it } from "@effect/vitest"
import { Effect, Result } from "effect"
import { RpcTest } from "effect/rpc"
import { Api } from "../src/Api.ts"
import { actorOf } from "../src/Bots.ts"
import { makeBoard } from "../src/Board.ts"
import type { Board } from "../src/Board.ts"
import { answering, makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import { ACTOR_HEADER, AGENT_HEADER, handlers, PLAIN_HEADERS, served } from "../src/Handlers.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const BOB = "bob@example.com"
/** Ada's agent, and Bob's. */
const CLAUDE = `agent_${"c".repeat(32)}`
const CODEX = `agent_${"d".repeat(32)}`
/** Ada's bot that lives in kira, and her chat with it. */
const MAX = `agent_${"a".repeat(32)}`
const CHAT = "chat_00000001"
const MINI = { id: `machine_${"a".repeat(32)}`, name: "Studio Mac mini" } as const
const NOW = 1_800_000_000_000
const AS_ADA = { headers: { [ACTOR_HEADER]: ADA } }
const AS_BOB = { headers: { [ACTOR_HEADER]: BOB } }
const AS_CODEX = { headers: { [ACTOR_HEADER]: BOB, [AGENT_HEADER]: CODEX } }
const bob = person(BOB, NOW)
const codex = actorOf(BOB, CODEX, "mcp", NOW)
const PLACE = {
	_tag: "Worktree",
	path: "/w/repo",
	branch: "kira/code_m",
	base: "a".repeat(40),
} as const
const FILE = { path: "src/a.ts", kind: "changed", lines: { added: 1, removed: 0 } } as const

/**
 * A workspace with two members, each with an agent, where Ada has: a session on the host with its
 * run going, one on the host whose start failed, one on her machine in its terminal, and a chat
 * with her bot. Each has a change in its history someone could try to undo.
 */
const seeded = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BOB, person(ADA, 1))
	board.people.join(BOB, "Bob", person(BOB, 1))
	board.bots.connect(CLAUDE, "Claude", person(ADA, 2))
	board.bots.connect(CODEX, "Codex", person(BOB, 2))
	board.machines.connect(MINI, person(ADA, 2))
	board.machines.saidAcp(MINI.id, true)
	board.projects.create({ id: "p", title: "Plan" }, person(ADA, 2), "p")
	board.code.host(
		{ id: "code_h", title: "Fix login", project: null, prompt: "Fix the login bug" },
		person(ADA, 3),
		"h",
		null,
	)
	board.code.attach("code_h", "sesn_run", person(ADA, 4), "a")
	board.code.edit("code_h", "title", "Fix login", "Fix sign-in", person(ADA, 5), "t")
	board.code.host(
		{ id: "code_f", title: "Tidy", project: null, prompt: "Tidy up" },
		person(ADA, 6),
		"f",
		null,
	)
	board.code.fail("code_f", "unreachable", person(ADA, 7), "ff")
	board.code.start(
		{ id: "code_m", title: "Docs", prompt: "Write docs", machine: MINI.id, harness: "acp" },
		person(ADA, 8),
		"m",
	)
	board.code.placed("code_m", "t7", person(ADA, 9), "pl")
	board.code.housed("code_m", PLACE, person(ADA, 9))
	board.code.worked("code_m", { files: [FILE], more: 0 }, person(ADA, 9))
	board.hosted.make(
		{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
		person(ADA, 10),
		"https://kira-door-x.example.workers.dev",
	)
	board.hosted.startChat({ id: CHAT, bot: MAX, text: "Plan my week" }, person(ADA, 11))
	board.hosted.failChat(CHAT, "The host was down", 12)
	board.editChat(CHAT, "title", "Plan my week", "My week", person(ADA, 13), "ct")
	return board
}

const clientOf = (board: Board) =>
	Effect.suspend(() => RpcTest.makeClient(Api)).pipe(
		Effect.provide(served(Effect.sync(() => handlers(board, PLAIN_HEADERS, { hosted: true })))),
	)

/** The tag a call was refused with, or "ran". */
const refusedTag = <A, E extends { readonly tag: string }>(call: Effect.Effect<A, E>) =>
	Effect.match(call, { onFailure: (error) => error.tag, onSuccess: () => "ran" })

/** The tag a board call threw, or "ran". */
const thrown = <A>(work: () => A): string => {
	try {
		work()
		return "ran"
	} catch (error) {
		return isRefused(error) ? error.tag : "threw"
	}
}

/** The tag a door command was refused with, or "answered". */
const doorTag = (work: () => void): string => {
	const result = answering(work)
	return Result.isFailure(result) ? result.failure.refused : "answered"
}

/** The seq of the latest change to a record. */
const lastSeq = (board: Board, type: string, id: string): number =>
	board.history(type, id).at(-1)?.seq ?? 0

/** A call at the door by an agent, for its person. */
const doorCall = (agent: string, forWhom: string): DoorCall => ({
	actor: { by: agent, kind: "agent", for: forWhom, door: "mcp", at: NOW },
	link: (path) => `https://app.example${path}`,
	newId: (type) => `${type}_${agent.slice(-4)}`,
})

/** Everything about Ada's sessions and chat, as Ada reads it. */
const asAdaSees = (board: Board, api: Effect.Success<ReturnType<typeof clientOf>>) =>
	Effect.all({
		hosted: api.CodeGet({ id: "code_h" }, AS_ADA),
		failed: api.CodeGet({ id: "code_f" }, AS_ADA),
		machine: api.CodeGet({ id: "code_m" }, AS_ADA),
		chat: api.BotChatGet({ id: CHAT }, AS_ADA),
		chatHistory: Effect.sync(() => board.history("code_session", CHAT)),
		unsaid: Effect.sync(() => board.code.unsaid(10)),
		approvals: Effect.sync(() => board.approvals.list(NOW, 50)),
	})

describe("another member's coding session", () => {
	it.effect(
		"is read by every member, and acted on by its owner alone: another member and their agent are refused, and it stays as it was",
		() =>
			Effect.gen(function* () {
				const board = seeded()
				const api = yield* clientOf(board)
				const door = makeDoor(board, true)
				// Ada's agent asks to say more in her session: it waits for her yes, and only hers
				const asked = answering(() =>
					door.act(
						{ command: "CodeSay", input: { code: "code_h", text: "Also the tests" }, key: "s" },
						doorCall(CLAUDE, ADA),
					),
				)
				const approval =
					/approval ([^\s),]+)/u.exec(Result.isFailure(asked) ? asked.failure.reason : "")?.[1] ??
					""
				assert.strictEqual(board.approvals.get(approval)?.state, "asked")
				const renamed = lastSeq(board, "code_session", "code_h")
				const before = yield* asAdaSees(board, api)

				// every command that acts on a session, as Bob on a screen and as his agent
				const acts = (as: typeof AS_BOB) => ({
					rename: refusedTag(
						api.CodeEdit(
							{ id: "code_h", field: "title", was: "Fix sign-in", to: "Mine", key: "e1" },
							as,
						),
					),
					move: refusedTag(
						api.CodeEdit({ id: "code_h", field: "project", was: null, to: "p", key: "e2" }, as),
					),
					archive: refusedTag(
						api.CodeEdit({ id: "code_h", field: "archived", was: false, to: true, key: "e3" }, as),
					),
					reviewed: refusedTag(
						api.CodeEdit({ id: "code_h", field: "reviewed", was: false, to: true, key: "e4" }, as),
					),
					retry: refusedTag(api.CodeRetry({ id: "code_f", key: "r" }, as)),
					hostSameId: refusedTag(
						api.CodeHost(
							{ session: { id: "code_h", title: "Mine", prompt: "Do mine" }, key: "bh" },
							as,
						),
					),
					startSameId: refusedTag(
						api.CodeStart(
							{
								session: {
									id: "code_m",
									title: "Mine",
									machine: MINI.id,
									harness: "acp",
								},
								key: "st",
							},
							as,
						),
					),
					undo: refusedTag(api.Undo({ seq: renamed, key: "u" }, as)),
					answerYes: refusedTag(api.ApprovalAnswer({ id: approval, yes: true }, as)),
					answerNo: refusedTag(api.ApprovalAnswer({ id: approval, yes: false }, as)),
				})
				assert.deepStrictEqual(yield* Effect.all(acts(AS_BOB)), {
					rename: "NotYours",
					move: "NotYours",
					archive: "NotYours",
					reviewed: "NotYours",
					retry: "NotYours",
					hostSameId: "NotYours",
					startSameId: "NotYours",
					undo: "NotYours",
					answerYes: "NotYours",
					answerNo: "NotYours",
				})
				assert.deepStrictEqual(yield* Effect.all(acts(AS_CODEX)), {
					rename: "NotYours",
					move: "NotYours",
					archive: "NotYours",
					reviewed: "NotYours",
					retry: "NotYours",
					hostSameId: "NotYours",
					startSameId: "NotYours",
					undo: "NotYours",
					answerYes: "PeopleOnly",
					answerNo: "PeopleOnly",
				})

				// Bob's agent says something in it at the door: refused before anyone is asked
				assert.strictEqual(
					doorTag(() =>
						door.act(
							{ command: "CodeSay", input: { code: "code_h", text: "Stop" }, key: "b" },
							doorCall(CODEX, BOB),
						),
					),
					"NotYours",
				)

				// the rules the server's routes and a machine's line call, as Bob and as his agent
				const ruled = (actor: typeof bob) => ({
					say: thrown(() => board.code.say("code_h", { id: "say_b", text: "Stop" }, actor, "sb")),
					sayable: thrown(() => board.code.sayable("code_h", actor)),
					readFile: thrown(() => board.code.patchOf("code_m", FILE.path, actor)),
					placed: thrown(() => board.code.placed("code_m", "t7", actor, "pb")),
					told: thrown(() => board.code.told("code_m", "ended", actor, NOW)),
					housed: thrown(() => board.code.housed("code_m", { _tag: "Folder", path: "/b" }, actor)),
					worked: thrown(() => board.code.worked("code_m", { files: [], more: 0 }, actor)),
					showed: thrown(() => board.code.showed("code_m", 10, NOW, actor)),
				})
				assert.deepStrictEqual(ruled(bob), {
					say: "NotYours",
					sayable: "NotYours",
					readFile: "NotYours",
					placed: "NotYours",
					told: "NotYours",
					housed: "NotYours",
					worked: "NotYours",
					showed: "NotYours",
				})
				assert.deepStrictEqual(ruled(codex), {
					say: "NotYours",
					sayable: "NotYours",
					readFile: "PeopleOnly",
					placed: "NotYours",
					told: "NotYours",
					housed: "NotYours",
					worked: "NotYours",
					showed: "NotYours",
				})

				// Ada's sessions are as they were, her approval still waits for her, nothing waits to be said
				assert.deepStrictEqual(yield* asAdaSees(board, api), before)
				assert.strictEqual(board.approvals.get(approval)?.state, "asked")

				// reading is every member's: Bob reads her session and watches its terminal, never types in it
				assert.deepStrictEqual(
					(yield* api.CodeGet({ id: "code_h" }, AS_BOB)).session,
					before.hosted.session,
				)
				assert.deepStrictEqual(
					(yield* api.CodeList({ filter: { everyone: true }, take: 10 }, AS_BOB)).entries
						.map((each) => each.id)
						.toSorted(),
					["code_f", "code_h", "code_m"],
				)
				assert.deepStrictEqual(yield* api.CodeTerminal({ id: "code_m" }, AS_BOB), {
					machine: MINI.id,
					terminal: "code_m",
					steer: false,
				})
				assert.strictEqual(
					yield* refusedTag(api.CodeTerminal({ id: "code_m" }, AS_CODEX)),
					"PeopleOnly",
				)
				// while Ada steers her own
				assert.isTrue((yield* api.CodeTerminal({ id: "code_m" }, AS_ADA)).steer)
			}),
	)
})

describe("another member's chat with their bot", () => {
	it.effect(
		"is its person's alone: another member and their agent neither read it nor act on it by its id, and it stays as it was",
		() =>
			Effect.gen(function* () {
				const board = seeded()
				const api = yield* clientOf(board)
				const door = makeDoor(board, true)
				const renamed = lastSeq(board, "code_session", CHAT)
				const before = yield* asAdaSees(board, api)

				const tries = (as: typeof AS_BOB) => ({
					read: refusedTag(api.BotChatGet({ id: CHAT }, as)),
					readAsSession: refusedTag(api.CodeGet({ id: CHAT }, as)),
					rename: refusedTag(
						api.BotChatEdit(
							{ id: CHAT, field: "title", was: "My week", to: "Mine", key: "c1" },
							as,
						),
					),
					archive: refusedTag(
						api.BotChatEdit({ id: CHAT, field: "archived", was: false, to: true, key: "c2" }, as),
					),
					renameAsSession: refusedTag(
						api.CodeEdit({ id: CHAT, field: "title", was: "My week", to: "Mine", key: "c3" }, as),
					),
					retry: refusedTag(api.BotChatRetry({ id: CHAT }, as)),
					retryAsSession: refusedTag(api.CodeRetry({ id: CHAT, key: "c4" }, as)),
					startSameId: refusedTag(
						api.BotChatStart({ chat: { id: CHAT, bot: MAX, text: "Hi" } }, as),
					),
					undo: refusedTag(api.Undo({ seq: renamed, key: "c5" }, as)),
				})
				assert.deepStrictEqual(yield* Effect.all(tries(AS_BOB)), {
					read: "NotFound",
					readAsSession: "NotFound",
					rename: "NotFound",
					archive: "NotFound",
					renameAsSession: "NotYours",
					retry: "NotFound",
					retryAsSession: "NotFound",
					startSameId: "NotYours",
					undo: "NotYours",
				})
				assert.deepStrictEqual(yield* Effect.all(tries(AS_CODEX)), {
					read: "NotFound",
					readAsSession: "NotFound",
					rename: "PeopleOnly",
					archive: "PeopleOnly",
					renameAsSession: "NotYours",
					retry: "PeopleOnly",
					retryAsSession: "NotFound",
					startSameId: "PeopleOnly",
					undo: "NotYours",
				})
				// nor is anything said in it at the door, as if it were a session
				assert.strictEqual(
					doorTag(() =>
						door.act(
							{ command: "CodeSay", input: { code: CHAT, text: "Hi" }, key: "cs" },
							doorCall(CODEX, BOB),
						),
					),
					"NotFound",
				)
				assert.strictEqual(
					thrown(() => board.hosted.ownChat(CHAT, bob)),
					"NotFound",
				)
				assert.strictEqual(
					thrown(() => board.code.say(CHAT, { id: "say_c", text: "Hi" }, bob, "cs2")),
					"NotFound",
				)

				assert.deepStrictEqual(yield* asAdaSees(board, api), before)
				// and Bob's own lists hold none of it
				assert.deepStrictEqual(yield* api.BotChatsMine(undefined, AS_BOB), [])
			}),
	)
})
