import { assert, describe, it } from "vitest"
import { actorOf } from "../src/Bots.ts"
import { makeBoard } from "../src/Board.ts"
import { makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/DoorSchemas.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// A bot splits work among helpers that run side by side: a chat for each, made as a hand-off is and
// counted as one, and the bot told once when all have stopped.

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const bot = (letter: string) => `agent_${letter.repeat(32)}`
const [MAX, OWL] = [bot("a"), bot("b")]
const CHAT = "chat_00000001"
const DAY = Date.UTC(2026, 11, 14, 8, 0)
const THREE = [{ what: "Read the docs." }, { what: "Read the code.", bot: "Owl" }, { what: "Ask." }]

const refusal = (work: () => void): string => {
	try {
		work()
		return "ran"
	} catch (error) {
		return isRefused(error) ? error.tag : String(error)
	}
}

const world = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BOB, person(ADA, 1))
	board.people.join(BOB, "Bob", person(BOB, 1))
	for (const [id, name] of [
		[MAX, "Max"],
		[OWL, "Owl"],
	] as const) {
		board.hosted.make(
			{ id, name, emoji: "🦊", instructions: "", model: "house/usual" },
			person(ADA, 2),
			null,
		)
		board.hosted.made(id, { agent: `host_${name}`, vault: "vlt", keyDigest: `d_${name}` }, 3)
	}
	board.hosted.startChat({ id: CHAT, bot: MAX, text: "Hi" }, person(ADA, 4))
	board.hosted.attach(CHAT, "sesn_max", 5)
	const door = makeDoor(board, true)
	const callOf = (by = MAX, at = DAY): DoorCall => ({
		actor: actorOf(ADA, by, "mcp", at),
		link: (path) => path,
		newId: (type) => `${type}_${by.slice(6, 9)}${at}`,
		models: new Map([
			["house/usual", 10],
			["house/fast", 2],
			["house/large", 40],
		]),
	})
	const start = (helpers: ReadonlyArray<object>, key = "h1", call = callOf()) =>
		door.act({ command: "HelpersStart", input: { helpers }, key }, call)
	return { board, door, callOf, start }
}

describe("a bot splitting work among helpers", () => {
	it("starts them at once, each in its own chat, and has one report for them all", () => {
		const { board, start } = world()
		assert.include(start(THREE).done, "Started 3 helpers")
		const chats = board.hosted.unstarted(9)
		assert.sameMembers(
			chats.map((each) => each.chat.bot),
			[MAX, OWL, MAX],
		)
		// the same key again is the set there is
		start(THREE)
		assert.strictEqual(board.hosted.unstarted(9).length, 3)
		const [set] = board.helpers.open()
		assert.deepStrictEqual(
			set?.helpers.map((each) => [each.name, each.title, each.state]),
			[
				["Max", "Read the docs.", { _tag: "Running", standing: "starting" }],
				["Owl", "Read the code.", { _tag: "Running", standing: "starting" }],
				["Max", "Ask.", { _tag: "Running", standing: "starting" }],
			],
		)
		// told in the chat it was working in, once
		assert.strictEqual(set?.run, "sesn_max")
		for (const [index, helper] of (set?.helpers ?? []).entries()) {
			board.helpers.ended(
				helper.chat,
				index === 1
					? { _tag: "Failed", why: "no way in" }
					: { _tag: "Done", said: `Part ${index}` },
			)
		}
		assert.deepStrictEqual(
			board.helpers.open()[0]?.helpers.map((each) => each.state),
			[
				{ _tag: "Done", said: "Part 0" },
				{ _tag: "Failed", why: "no way in" },
				{ _tag: "Done", said: "Part 2" },
			],
		)
		board.helpers.told(set?.id ?? "", true, DAY + 9)
		assert.deepStrictEqual(board.helpers.open(), [])
		assert.isNull(board.helpers.waiting())
		// they are helpers, not hand-offs, on the chat's cards
		assert.deepStrictEqual(board.handoffs.ofChat(CHAT), [])
		assert.strictEqual(board.helpers.ofChat(CHAT)[0]?.helpers.length, 3)
	})

	it("starts no helpers of a helper, and none beside those at work", () => {
		const { callOf, start } = world()
		start(THREE)
		assert.strictEqual(
			refusal(() => start(THREE, "h2")),
			"TooMany",
		)
		assert.strictEqual(
			refusal(() => start([{ what: "a" }, { what: "b" }], "o1", callOf(OWL))),
			"TooMany",
		)
	})

	it("counts each as a hand-off of the day's ten", () => {
		const { board, start } = world()
		for (const key of ["a", "b", "c"]) {
			start(THREE, key)
			const [set] = board.helpers.open()
			for (const helper of set?.helpers ?? []) {
				board.helpers.ended(helper.chat, { _tag: "Done", said: null })
			}
			board.helpers.told(set?.id ?? "", true, DAY)
		}
		assert.strictEqual(
			refusal(() => start([{ what: "a" }, { what: "b" }], "d")),
			"TooMany",
		)
	})

	it("takes two to four", () => {
		const { start } = world()
		assert.strictEqual(
			refusal(() => start([{ what: "Alone" }])),
			"BadInput",
		)
		assert.strictEqual(
			refusal(() => start([...THREE, ...THREE])),
			"BadInput",
		)
	})

	it("waits for its person's yes, theirs alone, once it read words from outside", () => {
		const { board, door, callOf, start } = world()
		const marked = { ...callOf(), actor: { ...callOf().actor, outside: true } }
		assert.strictEqual(
			refusal(() => start(THREE, "h1", marked)),
			"NeedsApproval",
		)
		assert.strictEqual(board.hosted.unstarted(9).length, 0)
		const [asked] = board.approvals.open(DAY)
		assert.include(asked?.shown ?? "", "2. Owl\nRead the code.")
		assert.strictEqual(
			refusal(() => door.answer(asked?.id ?? "", true, person(BOB, DAY + 1))),
			"NotYours",
		)
		door.answer(asked?.id ?? "", true, person(ADA, DAY + 1))
		assert.strictEqual(board.helpers.open()[0]?.helpers.length, 3)
		// sent again as its answer was lost: the set there is, and nobody is asked twice
		assert.include(start(THREE, "h1", marked).done, "Started 3 helpers")
		assert.lengthOf(board.approvals.open(DAY + 2), 0)
		assert.strictEqual(board.hosted.unstarted(9).length, 3)
	})

	it("waits for a yes to a model that costs more, and starts on a cheaper one", () => {
		const dear = world()
		assert.strictEqual(
			refusal(() => dear.start([{ what: "a", model: "house/large" }, { what: "b" }])),
			"NeedsApproval",
		)
		assert.include(dear.board.approvals.open(DAY)[0]?.shown ?? "", "Price: Costs more")
		const cheap = world()
		cheap.start([{ what: "a", model: "house/fast" }, { what: "b" }])
		assert.sameMembers(
			cheap.board.hosted.unstarted(9).map((each) => each.ownModel),
			["house/fast", null],
		)
	})

	it("is stopped by its person alone, and one not started never starts", () => {
		const { board, start } = world()
		start(THREE)
		const set = board.helpers.open()[0]
		assert.strictEqual(
			refusal(() => board.helpers.stop(set?.id ?? "", person(BOB, DAY + 1))),
			"NotFound",
		)
		board.helpers.stop(set?.id ?? "", person(ADA, DAY + 1))
		assert.strictEqual(board.helpers.waiting()?.stopAt, DAY + 1)
		for (const helper of set?.helpers ?? []) {
			board.helpers.neverStarts(helper.chat)
		}
		assert.strictEqual(board.hosted.unstarted(9).length, 0)
		assert.isTrue(board.helpers.open()[0]?.helpers.every((each) => each.state._tag === "Stopped"))
	})
})

describe("a hand-off that waits for a yes", () => {
	it("is its person's alone to answer", () => {
		const { board, door, callOf } = world()
		const marked = { ...callOf(), actor: { ...callOf().actor, outside: true } }
		assert.strictEqual(
			refusal(() =>
				door.act({ command: "Handoff", input: { bot: "Owl", what: "Do it." }, key: "x" }, marked),
			),
			"NeedsApproval",
		)
		const [asked] = board.approvals.open(DAY)
		assert.strictEqual(
			refusal(() => door.answer(asked?.id ?? "", true, person(BOB, DAY + 1))),
			"NotYours",
		)
	})
})
