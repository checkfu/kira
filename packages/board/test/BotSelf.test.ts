import { assert, describe, it } from "vitest"
import { actorOf } from "../src/Bots.ts"
import { makeBoard } from "../src/Board.ts"
import { madeIn } from "../src/ChatMade.ts"
import { makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/DoorSchemas.ts"
import { appliedOf } from "../src/HostedBots.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// A bot told in its chat to be called something else, or to use another model, changes that itself:
// a line of history its person can put back, as its instructions are.

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const MAX = `agent_${"a".repeat(32)}`
const CHAT = "chat_00000001"
const T0 = Date.UTC(2026, 11, 15, 8, 0)
const MODELS = new Map([
	["house/usual", 10],
	["house/fast", 2],
	["house/large", 40],
	["house/unpriced", null],
])

const setUp = () => {
	const b = makeBoard(memory())
	b.people.join(ADA, "Ada", person(ADA, 1))
	b.people.invite(BOB, person(ADA, 1))
	b.people.join(BOB, "Bob", person(BOB, 1))
	b.hosted.make(
		{ id: MAX, name: "Max", emoji: "orange-blob", instructions: "" },
		person(ADA, 2),
		null,
	)
	b.hosted.made(MAX, { agent: "agent_host_1", vault: "vlt_1", keyDigest: "d1" }, 3)
	b.hosted.startChat({ id: CHAT, bot: MAX, text: "Hi", main: true }, person(ADA, 4))
	b.hosted.attach(CHAT, "sesn_1", 5)
	const door = makeDoor(b, true)
	let ids = 0
	const call = (more: Partial<DoorCall["actor"]> = {}): DoorCall => ({
		actor: { ...actorOf(ADA, MAX, "mcp", T0), ...more },
		link: (path) => path,
		newId: (type) => `${type}_01door${"0".repeat(8)}${(ids += 1)}`,
		models: MODELS,
	})
	const set = (input: Record<string, string>, by = call()) =>
		door.act({ command: "SelfSet", input, key: `k${(ids += 1)}` }, by)
	return { b, door, call, set }
}

const refusedAs = (work: () => void) => {
	try {
		work()
	} catch (error) {
		return isRefused(error)
			? { tag: error.tag, says: error.message }
			: { tag: String(error), says: "" }
	}
	return { tag: "none", says: "" }
}

describe("a bot changing its own name, look and model", () => {
	it("is a line each its person puts back, and the name is what it is called everywhere", () => {
		const { b, set } = setUp()
		const done = set({ name: "Scout", look: "square-green" })
		assert.include(done.done, "Scout")
		assert.strictEqual(b.hosted.get(MAX)?.name, "Scout")
		assert.strictEqual(b.hosted.get(MAX)?.emoji, "square-green")
		assert.isTrue(b.hosted.get(MAX)?.behind)
		assert.strictEqual(b.botName(MAX), "Scout")
		// the card in the chat says what changed, and Undo puts the old name back
		const [card] = b.chatMade(CHAT, madeIn([JSON.stringify(done)]), person(ADA, T0 + 1))
		assert(card?._tag === "Bot")
		assert.deepStrictEqual(
			card.lines.map(({ field }) => field),
			["name", "emoji"],
		)
		for (const { seq } of card.lines.toReversed()) {
			b.undo(seq, person(ADA, T0 + 2), `undo-${seq}`)
		}
		assert.strictEqual(b.hosted.get(MAX)?.name, "Max")
		assert.strictEqual(b.hosted.get(MAX)?.emoji, "orange-blob")
		assert.strictEqual(b.botName(MAX), "Max")
	})

	it("takes a model the service lists, and waits for a yes when it costs more", () => {
		const { b, set } = setUp()
		const none = refusedAs(() => set({ model: "house/gone" }))
		assert.strictEqual(none.tag, "BadInput")
		assert.include(none.says, "house/fast")
		set({ model: "house/fast", effort: "high" })
		assert.strictEqual(b.hosted.get(MAX)?.model, "house/fast")
		assert.strictEqual(b.hosted.get(MAX)?.effort, "high")
		assert.strictEqual(refusedAs(() => set({ model: "house/large" })).tag, "NeedsApproval")
		assert.strictEqual(b.hosted.get(MAX)?.model, "house/fast")
		const [asked] = b.approvals.open(T0)
		assert.include(asked?.shown ?? "", "house/large")
		assert.include(asked?.shown ?? "", "Costs more")
	})

	it("waits for a yes where a price is not known, so no unpriced model is a step to a dearer one", () => {
		const { b, door, set } = setUp()
		assert.strictEqual(refusedAs(() => set({ model: "house/unpriced" })).tag, "NeedsApproval")
		assert.isNull(b.hosted.get(MAX)?.model)
		const [asked] = b.approvals.open(T0)
		// it is not said to be more: only that nobody knows
		assert.include(asked?.shown ?? "", "Price: Not known")
		door.answer(asked?.id ?? "", true, person(ADA, T0 + 1))
		assert.strictEqual(b.hosted.get(MAX)?.model, "house/unpriced")
		// the one it has already is no change of price
		set({ model: "house/unpriced", effort: "low" })
		assert.strictEqual(refusedAs(() => set({ model: "house/large" })).tag, "NeedsApproval")
		assert.strictEqual(b.hosted.get(MAX)?.model, "house/unpriced")
	})

	it("waits for a yes from a bot that read words from outside, which only its person answers", () => {
		const { b, door, call, set } = setUp()
		assert.strictEqual(
			refusedAs(() => set({ name: "Your bank" }, call({ outside: true }))).tag,
			"NeedsApproval",
		)
		const [asked] = b.approvals.open(T0)
		assert.strictEqual(
			refusedAs(() => door.answer(asked?.id ?? "", true, person(BOB, T0 + 1))).tag,
			"NotYours",
		)
		assert.strictEqual(b.hosted.get(MAX)?.name, "Max")
		door.answer(asked?.id ?? "", true, person(ADA, T0 + 1))
		assert.strictEqual(b.hosted.get(MAX)?.name, "Your bank")
	})

	it("is refused in a teammate's chat, to a connected app, and with nothing to change", () => {
		const { b, call, set } = setUp()
		b.hosted.edit(MAX, { shared: true }, person(ADA, 6))
		assert.strictEqual(refusedAs(() => set({ name: "Bobby" }, call({ for: BOB }))).tag, "NotYours")
		assert.lengthOf(b.approvals.open(T0), 0)
		assert.strictEqual(b.hosted.get(MAX)?.name, "Max")
		assert.strictEqual(refusedAs(() => set({})).tag, "BadInput")
	})

	it("reaches a conversation under way with its next message", () => {
		const { b, set } = setUp()
		b.hosted.heard(MAX, 6, appliedOf([], null, "", null, "Max"))
		b.hosted.startChat({ id: "chat_00000002", bot: MAX, text: "Hi" }, person(ADA, 7))
		b.hosted.attach("chat_00000002", "sesn_2", 8)
		assert.isNull(b.hosted.nameToTell("chat_00000002"))
		set({ name: "Scout" })
		assert.strictEqual(b.hosted.nameToTell("chat_00000002"), "Scout")
		b.hosted.nameTold("chat_00000002", "Scout")
		assert.isNull(b.hosted.nameToTell("chat_00000002"))
	})
})

describe("a person changing a bot's name or model on its page", () => {
	it("leaves a line too, a teammate's on a shared bot as well", () => {
		const { b } = setUp()
		b.hosted.edit(MAX, { name: "Scout", model: "house/fast" }, person(ADA, T0))
		assert.deepStrictEqual(
			b.history("hosted_bot", MAX).map(({ field, was, now }) => [field, was, now]),
			[
				["name", "Max", "Scout"],
				["model", null, "house/fast"],
			],
		)
		b.hosted.edit(MAX, { shared: true }, person(ADA, T0 + 1))
		b.hosted.edit(MAX, { name: "Team bot" }, person(BOB, T0 + 2))
		assert.strictEqual(b.hosted.get(MAX)?.name, "Team bot")
	})
})

describe("the versions of what a bot should do", () => {
	it("are each text it was told, the newest first, with whose it was", () => {
		const { b, door, call } = setUp()
		b.hosted.edit(MAX, { instructions: "Answer in one line." }, person(ADA, T0 - 2))
		door.act(
			{ command: "InstructionsSet", input: { text: "Answer in French." }, key: "k-fr" },
			call(),
		)
		assert.deepStrictEqual(
			b.botVersions(MAX, person(ADA, T0 + 1)).map(({ number, text, by }) => [number, text, by]),
			[
				[3, "Answer in French.", MAX],
				[2, "Answer in one line.", ADA],
				[1, "", ADA],
			],
		)
		assert.strictEqual(refusedAs(() => b.botVersions(MAX, person(BOB, T0 + 1))).tag, "NotYours")
		b.hosted.edit(MAX, { shared: true }, person(ADA, T0 + 2))
		assert.lengthOf(b.botVersions(MAX, person(BOB, T0 + 3)), 3)
	})
})
