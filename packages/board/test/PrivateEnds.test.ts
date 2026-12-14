import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { RpcTest } from "effect/rpc"
import { Api } from "../src/Api.ts"
import { makeBoard } from "../src/Board.ts"
import type { Board } from "../src/Board.ts"
import { makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import { ACTOR_HEADER, AGENT_HEADER, handlers, PLAIN_HEADERS } from "../src/Handlers.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// Two ends of the one rule for channels only their members read (`readable` in Channels.ts),
// asked through the RPCs the screens call. The last one who can open a private channel does not
// leave it, so no channel is left that nobody can reach; and a doc's "Mentioned in" lists a
// message said in a direct conversation or a private channel only to those in it.

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const CY = "cy@example.com"
const SECRET = "zebraplan"
const AGENT_OF_CY = `agent_${"d".repeat(32)}`
/** A bot hosted in Kira, made by Bob: the workspace's, so it reads as itself even acting for Bob. */
const MAX = `agent_${"a".repeat(32)}`

/** The two kinds of channel only their members read. */
const KINDS = ["direct", "private"] as const
type Kind = (typeof KINDS)[number]
const HELD: Record<Kind, string> = { direct: "a direct conversation", private: "a private channel" }

/** What the leave refusal says: the person is told why, and what to do instead. */
const LAST_ONE =
	"Nobody else in this channel can open it: add someone before you leave, or archive it."

type As = { readonly headers: Readonly<Record<string, string>> }
const as = (who: string): As => ({ headers: { [ACTOR_HEADER]: who } })
const AS_CYS_AGENT: As = { headers: { [ACTOR_HEADER]: CY, [AGENT_HEADER]: AGENT_OF_CY } }
const AS_MAX_FOR_BOB: As = { headers: { [ACTOR_HEADER]: BOB, [AGENT_HEADER]: MAX } }

/**
 * Ada, Bob and Cy in the workspace, and a doc everyone reads. Ada and Bob have `held`, of the kind
 * asked; Cy is not in it. In it Ada links the doc; in "general", which everyone reads, Cy does.
 */
const world = (kind: Kind) => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	for (const [email, name] of [
		[BOB, "Bob"],
		[CY, "Cy"],
	] as const) {
		board.people.invite(email, person(ADA, 1))
		board.people.join(email, name, person(email, 2))
	}
	board.bots.connect(AGENT_OF_CY, "Helper", person(CY, 3))
	board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(BOB, 3), null)
	board.hosted.made(MAX, { agent: "agent_host_1", vault: "vlt_1", keyDigest: "d1" }, 3)
	board.docs.create({ id: "plan", title: "Roadmap" }, person(ADA, 4), "doc0")
	board.channels.create({ id: "general", title: "general" }, person(ADA, 4), "c0")
	if (kind === "direct") {
		board.channels.start({ id: "held", with: [BOB] }, person(ADA, 5), "h0")
	} else {
		board.channels.create({ id: "held", title: `${SECRET}-room` }, person(ADA, 5), "h0", "private")
		board.channels.addMember("held", BOB, person(ADA, 5), "h1")
	}
	board.messages.post(
		{ id: "inside", homeType: "channel", home: "held", body: `${SECRET}: see /doc/plan` },
		person(ADA, 6),
		"m1",
	)
	board.messages.post(
		{ id: "open", homeType: "channel", home: "general", body: "the plan: /doc/plan" },
		person(CY, 7),
		"m2",
	)
	return board
}

/** The door, called by Cy's agent. */
const cysDoorCall: DoorCall = {
	actor: { by: AGENT_OF_CY, kind: "agent", for: CY, door: "mcp", at: 20 },
	link: (path) => `https://app.example${path}`,
	newId: (type) => `${type}_x`,
}

const clientOf = (board: Board) =>
	Effect.suspend(() => RpcTest.makeClient(Api)).pipe(
		Effect.provide(Api.toLayer(Effect.sync(() => handlers(board, PLAIN_HEADERS)))),
	)

/** The ids of the messages a doc's "Mentioned in" lists, asked as the screen asks it. */
const mentionedIn = (board: Board, who: As) =>
	Effect.gen(function* () {
		const api = yield* clientOf(board)
		const found = yield* api.DocMentionedIn({ id: "plan" }, who)
		return found.messages.map((message) => message.id)
	})

/** A private channel's leave, asked as the screen asks it: its refusal's tag and words, or "left". */
const leave = (board: Board, id: string, who: string, key = `leave-${who}`) =>
	Effect.gen(function* () {
		const api = yield* clientOf(board)
		const got = yield* Effect.result(api.ChannelLeave({ id, key }, as(who)))
		return got._tag === "Success" ? "left" : `${got.failure.tag}: ${got.failure.message}`
	})

describe("the last one who can open a private channel", () => {
	it.effect("alone in it, its maker is refused the leave, told why, and archives it instead", () =>
		Effect.gen(function* () {
			const board = world("private")
			board.channels.create({ id: "solo", title: "solo" }, person(CY, 10), "s0", "private")
			assert.strictEqual(yield* leave(board, "solo", CY), `BadInput: ${LAST_ONE}`)
			// nothing changed: still in it, still reading it
			assert.deepStrictEqual(board.channels.get("solo")?.members, [CY])
			assert.isTrue(board.channels.mayRead("solo", CY))
			const api = yield* clientOf(board)
			yield* api.ChannelEdit(
				{ id: "solo", field: "archived", was: false, to: true, key: "a1" },
				as(CY),
			)
			assert.isTrue(board.channels.get("solo")?.archived ?? false)
			// archived, it is still theirs to find and bring back
			assert.include(
				(yield* api.Channels({ archived: true }, as(CY))).map((each) => each.id),
				"solo",
			)
		}),
	)

	it.effect("the others leave one by one; the last is refused", () =>
		Effect.gen(function* () {
			const board = world("private")
			assert.strictEqual(yield* leave(board, "held", ADA), "left")
			assert.deepStrictEqual(board.channels.get("held")?.members, [BOB])
			assert.strictEqual(yield* leave(board, "held", BOB), `BadInput: ${LAST_ONE}`)
			assert.isTrue(board.channels.mayRead("held", BOB))
		}),
	)

	it.effect("one whose only other member was removed from the workspace is refused too", () =>
		Effect.gen(function* () {
			const board = world("private")
			// removed as a board did before removal took people out of private channels
			board.people.remove(BOB, person(ADA, 10))
			// Bob is still listed in it, and can sign in to nothing: Ada leaving would leave it to nobody
			assert.deepStrictEqual(board.channels.get("held")?.members, [ADA, BOB])
			assert.strictEqual(yield* leave(board, "held", ADA), `BadInput: ${LAST_ONE}`)
			assert.isTrue(board.channels.mayRead("held", ADA))
			// with someone else in it who can open it, they leave
			board.channels.addMember("held", CY, person(ADA, 11), "add-cy")
			assert.strictEqual(yield* leave(board, "held", ADA), "left")
			assert.deepStrictEqual(board.channels.get("held")?.members, [BOB, CY])
		}),
	)
})

for (const kind of KINDS) {
	describe(`a doc's "Mentioned in", linked from ${HELD[kind]}`, () => {
		it.effect("lists the message to those in it, and not to anyone else", () =>
			Effect.gen(function* () {
				const board = world(kind)
				// newest first: Cy's open message, then Ada's in the held one
				assert.deepStrictEqual(yield* mentionedIn(board, as(ADA)), ["open", "inside"])
				assert.deepStrictEqual(yield* mentionedIn(board, as(BOB)), ["open", "inside"])
				assert.deepStrictEqual(yield* mentionedIn(board, as(CY)), ["open"])
				assert.deepStrictEqual(yield* mentionedIn(board, AS_CYS_AGENT), ["open"])
				// a hosted bot reads as itself, never as Bob: it is in no such channel
				assert.deepStrictEqual(yield* mentionedIn(board, AS_MAX_FOR_BOB), ["open"])
			}),
		)

		it("the door has no read of it: its doc answer holds nothing of the message for Cy", () => {
			const board = world(kind)
			const answer = makeDoor(board).get({ doc: "plan" }, cysDoorCall)
			// the matcher is proven: the doc's answer is read, its title is in it
			assert.include(JSON.stringify(answer), "Roadmap")
			assert.notInclude(JSON.stringify(answer), SECRET)
			assert.notInclude(JSON.stringify(answer), "inside")
		})
	})
}

describe(`a doc's "Mentioned in" follows who is in a private channel`, () => {
	it.effect("someone added sees the message; once they leave, they do not", () =>
		Effect.gen(function* () {
			const board = world("private")
			board.channels.addMember("held", CY, person(BOB, 10), "add-cy")
			assert.deepStrictEqual(yield* mentionedIn(board, as(CY)), ["open", "inside"])
			assert.strictEqual(yield* leave(board, "held", CY), "left")
			assert.deepStrictEqual(yield* mentionedIn(board, as(CY)), ["open"])
		}),
	)
})

/** A private channel's lines of who came in and who went, as its page asks for them: by, was, now. */
const membersLines = (board: Board, id: string, who: As) =>
	Effect.gen(function* () {
		const api = yield* clientOf(board)
		const { history } = yield* api.ChannelGet({ id }, who)
		return history.flatMap((line) =>
			line.field === "members" ? [{ by: line.by, was: line.was, now: line.now }] : [],
		)
	})

describe("who is in a private channel is history", () => {
	it.effect("a person added and a person leaving each write one line, once for each key", () =>
		Effect.gen(function* () {
			const board = world("private")
			const api = yield* clientOf(board)
			// Bob adds Cy; the same send again, a retry, adds nothing and writes nothing
			for (let sent = 0; sent < 2; sent++) {
				yield* api.ChannelMemberAdd({ id: "held", person: CY, key: "add-cy" }, as(BOB))
			}
			// then Cy leaves; the same send again does nothing, and is no refusal
			assert.strictEqual(yield* leave(board, "held", CY, "cy-goes"), "left")
			assert.strictEqual(yield* leave(board, "held", CY, "cy-goes"), "left")
			assert.deepStrictEqual(yield* membersLines(board, "held", as(ADA)), [
				// the world's own: Ada added Bob
				{ by: ADA, was: null, now: BOB },
				{ by: BOB, was: null, now: CY },
				{ by: CY, was: CY, now: null },
			])
			// what history says can't be put back: a person added leaves by themselves
			const [added] = board
				.history("channel", "held")
				.filter((line) => line.field === "members" && line.now === CY)
			assert.isDefined(added)
			const undone = (() => {
				try {
					board.undo(added?.seq ?? 0, person(BOB, 30), "u1")
					return "undone"
				} catch (error) {
					return isRefused(error) ? error.tag : String(error)
				}
			})()
			assert.strictEqual(undone, "CannotUndo")
		}),
	)

	it.effect("the lines are the channel's: nobody outside it reads them", () =>
		Effect.gen(function* () {
			const board = world("private")
			const got = yield* Effect.result(membersLines(board, "held", as(CY)))
			assert.strictEqual(got._tag === "Failure" ? got.failure.tag : "read", "NotFound")
		}),
	)
})

describe("a person removed from the workspace", () => {
	it.effect("is out of every private channel, invited back or not; their direct ones stay", () =>
		Effect.gen(function* () {
			const board = world("private")
			board.channels.start({ id: "talk", with: [BOB] }, person(ADA, 8), "t0")
			board.removePerson(BOB, person(ADA, 10), "rm-bob")
			assert.deepStrictEqual(board.channels.get("held")?.members, [ADA])
			// the line says who took them out, and when
			assert.deepStrictEqual((yield* membersLines(board, "held", as(ADA))).at(-1), {
				by: ADA,
				was: BOB,
				now: null,
			})
			board.people.invite(BOB, person(ADA, 11))
			board.people.join(BOB, "Bob", person(BOB, 12))
			// back in the workspace, and nothing of the private channel comes back with them
			assert.isFalse(board.channels.mayRead("held", BOB))
			assert.deepStrictEqual(board.channels.get("held")?.members, [ADA])
			const api = yield* clientOf(board)
			assert.notInclude(
				(yield* api.Channels({}, as(BOB))).map((each) => each.id),
				"held",
			)
			assert.deepStrictEqual(yield* mentionedIn(board, as(BOB)), ["open"])
			// the direct conversation is theirs still: its history is theirs
			assert.isTrue(board.channels.mayRead("talk", BOB))
			assert.deepStrictEqual(board.channels.get("talk")?.members, [ADA, BOB])
		}),
	)

	it("the last one in a private channel is removed all the same, and it is left to nobody", () => {
		const board = world("private")
		board.channels.create({ id: "solo", title: "solo" }, person(BOB, 9), "s0", "private")
		board.removePerson(BOB, person(ADA, 10), "rm-bob")
		assert.isFalse(board.people.has(BOB))
		assert.deepStrictEqual(board.channels.get("solo")?.members, [])
		for (const reader of [ADA, BOB, CY]) {
			assert.isFalse(board.channels.mayRead("solo", reader))
		}
	})
})
