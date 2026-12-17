import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { RpcTest } from "effect/rpc"
import { Api } from "../src/Api.ts"
import { makeBoard } from "../src/Board.ts"
import type { Board } from "../src/Board.ts"
import { makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import { ACTOR_HEADER, AGENT_HEADER, handlers, PLAIN_HEADERS, served } from "../src/Handlers.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// Two ends of the one rule for what only its members read, a direct conversation (`readable` in
// Channels.ts), asked through the RPCs the screens call: a doc's "Mentioned in" lists a message
// said in one only to those in it, and a person removed from the workspace keeps theirs.

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const CY = "cy@example.com"
const SECRET = "zebraplan"
const AGENT_OF_CY = `agent_${"d".repeat(32)}`
/** A bot hosted in kira, made by Bob: the workspace's, so it reads as itself even acting for Bob. */
const MAX = `agent_${"a".repeat(32)}`

type As = { readonly headers: Readonly<Record<string, string>> }
const as = (who: string): As => ({ headers: { [ACTOR_HEADER]: who } })
const AS_CYS_AGENT: As = { headers: { [ACTOR_HEADER]: CY, [AGENT_HEADER]: AGENT_OF_CY } }
const AS_MAX_FOR_BOB: As = { headers: { [ACTOR_HEADER]: BOB, [AGENT_HEADER]: MAX } }

/**
 * Ada, Bob and Cy in the workspace, and a doc everyone reads. Ada and Bob have `held`, a direct
 * conversation; Cy is not in it. In it Ada links the doc; in "general", which everyone reads, Cy does.
 */
const world = () => {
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
	board.channels.start({ id: "held", with: [BOB] }, person(ADA, 5), "h0")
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
		Effect.provide(served(Effect.sync(() => handlers(board, PLAIN_HEADERS)))),
	)

/** The ids of the messages a doc's "Mentioned in" lists, asked as the screen asks it. */
const mentionedIn = (board: Board, who: As) =>
	Effect.gen(function* () {
		const api = yield* clientOf(board)
		const found = yield* api.DocMentionedIn({ id: "plan" }, who)
		return found.messages.map((message) => message.id)
	})

describe(`a doc's "Mentioned in", linked from a direct conversation`, () => {
	it.effect("lists the message to those in it, and not to anyone else", () =>
		Effect.gen(function* () {
			const board = world()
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
		const board = world()
		const answer = makeDoor(board).get({ doc: "plan" }, cysDoorCall)
		// the matcher is proven: the doc's answer is read, its title is in it
		assert.include(JSON.stringify(answer), "Roadmap")
		assert.notInclude(JSON.stringify(answer), SECRET)
		assert.notInclude(JSON.stringify(answer), "inside")
	})
})

describe("a person removed from the workspace", () => {
	it("keeps their direct conversations: what was said there is theirs too", () => {
		const board = world()
		board.removePerson(BOB, person(ADA, 10), "rm-bob")
		board.people.invite(BOB, person(ADA, 11))
		board.people.join(BOB, "Bob", person(BOB, 12))
		assert.isTrue(board.channels.mayRead("held", BOB))
		assert.deepStrictEqual(board.channels.get("held")?.members, [ADA, BOB])
		assert.isFalse(board.channels.mayRead("held", CY))
	})
})
