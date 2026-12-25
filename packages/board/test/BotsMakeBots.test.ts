import { assert, describe, it } from "vitest"
import { actorOf } from "../src/Bots.ts"
import { makeBoard } from "../src/Board.ts"
import { makeDoor } from "../src/Door.ts"
import type { Command, DoorCall } from "../src/DoorSchemas.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// A bot asked by its person for another bot, or to change one of theirs, asks them first, every time.

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const MAX = `agent_${"a".repeat(32)}`
const OWL = `agent_${"b".repeat(32)}`
const BOBS = `agent_${"c".repeat(32)}`
const T0 = Date.UTC(2026, 11, 15, 8, 0)
const DOOR = "https://kira.example/mcp"

const refusedAs = (work: () => unknown): string => {
	try {
		work()
	} catch (error) {
		return isRefused(error) ? error.tag : String(error)
	}
	return "ran"
}

const setUp = () => {
	const b = makeBoard(memory())
	b.people.join(ADA, "Ada", person(ADA, 1))
	b.people.invite(BOB, person(ADA, 1))
	b.people.join(BOB, "Bob", person(BOB, 1))
	const bot = (id: string, name: string, owner: string) =>
		b.hosted.make(
			{ id, name, emoji: "drop-blue", instructions: `Be ${name}.` },
			person(owner, 2),
			DOOR,
		)
	bot(MAX, "Max", ADA)
	bot(OWL, "Owl", ADA)
	bot(BOBS, "Rex", BOB)
	const door = makeDoor(b, true)
	let ids = 0
	const call = (more: Partial<DoorCall["actor"]> = {}): DoorCall => ({
		actor: { ...actorOf(ADA, MAX, "mcp", T0), ...more },
		link: (path) => path,
		newId: (type) => `${type}_01door${"0".repeat(8)}${(ids += 1)}`,
		models: new Map([
			["house/usual", 10],
			["house/large", 40],
		]),
	})
	const act = (command: Command, input: unknown, key = `k${(ids += 1)}`, by = call()) =>
		refusedAs(() => door.act({ command, input, key }, by))
	const answer = (yes: boolean, who = ADA) => {
		const [asked] = b.approvals.open(T0)
		return door.answer(asked?.id ?? "", yes, person(who, T0 + 1))
	}
	const names = (who = ADA) =>
		b.hosted
			.of(who)
			.map(({ name }) => name)
			.toSorted()
	return { b, door, call, act, answer, names }
}

describe("a bot that makes another", () => {
	it("asks its person every time, who reads all it was given to do, and is the one to answer", () => {
		const { b, door, act, answer, names } = setUp()
		// "free" is how a bot starts: it still asks
		assert.strictEqual(b.hosted.get(MAX)?.mode, "free")
		const input = { name: "Scout", instructions: "Read the news.\nSay what matters." }
		assert.strictEqual(act("BotMake", input, "make"), "NeedsApproval")
		assert.deepStrictEqual(names(), ["Max", "Owl"])
		const [asked] = b.approvals.open(T0)
		assert.include(asked?.shown ?? "", input.instructions)
		assert.strictEqual(
			refusedAs(() => door.answer(asked?.id ?? "", true, person(BOB, T0 + 1))),
			"NotYours",
		)
		assert.strictEqual(answer(true).state, "used")
		assert.deepStrictEqual(names(), ["Max", "Owl", "Scout"])
		assert.deepStrictEqual(names(BOB), ["Rex"])
		// its answer was lost and it asks again: the bot there is, and no second question
		assert.strictEqual(act("BotMake", input, "make"), "ran")
		assert.lengthOf(b.approvals.open(T0), 0)
		assert.deepStrictEqual(names(), ["Max", "Owl", "Scout"])
	})

	it("makes none when they say no", () => {
		const { act, answer, names } = setUp()
		act("BotMake", { name: "Scout", instructions: "Read the news." })
		assert.strictEqual(answer(false).state, "denied")
		assert.deepStrictEqual(names(), ["Max", "Owl"])
	})

	it("gives it no more than it has itself, and where the agent service reaches kira", () => {
		const { b, act, answer } = setUp()
		b.hosted.edit(
			MAX,
			{ mode: "careful", limit: 5_000_000, tools: [{ tool: "browser", on: false }] },
			person(ADA, 3),
		)
		act("BotMake", { name: "Scout", instructions: "Read the news." })
		answer(true)
		const made = b.hosted.of(ADA).find(({ name }) => name === "Scout")
		assert.strictEqual(made?.mode, "careful")
		assert.deepStrictEqual(made?.toolsOff, ["browser"])
		assert.strictEqual(b.botBudgets.limitOf(made?.id ?? ""), 5_000_000)
		assert.isFalse(b.bots.get(made?.id ?? "")?.trusted)
		assert.strictEqual(b.hosted.work().find(({ bot }) => bot.id === made?.id)?.door, DOOR)
	})

	it("says what a dearer model costs, and refuses one there is not", () => {
		const { b, act } = setUp()
		const input = { name: "Scout", instructions: "Read the news." }
		assert.strictEqual(act("BotMake", { ...input, model: "house/none" }), "BadInput")
		assert.lengthOf(b.approvals.open(T0), 0)
		act("BotMake", { ...input, model: "house/large" })
		assert.include(b.approvals.open(T0)[0]?.shown ?? "", "Costs more")
	})
})

describe("a bot that changes another of its person's", () => {
	it("reads what it should do first, asks, and leaves lines its person puts back", () => {
		const { b, door, call, act, answer } = setUp()
		const text = { bot: "Owl", instructions: "Sort the inbox." }
		assert.strictEqual(act("BotChange", text), "BadInput")
		const read = door.get({ bot: "owl" }, call()).bot
		assert.strictEqual(read?.instructions, "Be Owl.")
		const input = { ...text, name: "Night owl", base: read?.base }
		assert.strictEqual(act("BotChange", input), "NeedsApproval")
		assert.strictEqual(b.hosted.get(OWL)?.name, "Owl")
		assert.strictEqual(answer(true).state, "used")
		assert.strictEqual(b.hosted.get(OWL)?.name, "Night owl")
		assert.strictEqual(b.hosted.get(OWL)?.instructions, "Sort the inbox.")
		const lines = b.history("hosted_bot", OWL)
		assert.deepStrictEqual(
			lines.map(({ field, by }) => [field, by]),
			[
				["name", MAX],
				["instructions", MAX],
			],
		)
		for (const { seq } of lines) {
			b.undo(seq, person(ADA, T0 + 2), `undo-${seq}`)
		}
		assert.strictEqual(b.hosted.get(OWL)?.name, "Owl")
		assert.strictEqual(b.hosted.get(OWL)?.instructions, "Be Owl.")
	})

	it("never writes over what its person changed while the question waited", () => {
		const { b, door, call, act, answer } = setUp()
		const base = door.get({ bot: "Owl" }, call()).bot?.base
		act("BotChange", { bot: "Owl", instructions: "Sort the inbox.", base })
		b.hosted.edit(OWL, { instructions: "Ada's own words." }, person(ADA, T0))
		assert.strictEqual(answer(true).state, "failed")
		assert.strictEqual(b.hosted.get(OWL)?.instructions, "Ada's own words.")
	})

	it("is refused for itself, for someone else's bot, in a teammate's chat, and with nothing to change", () => {
		const { b, door, call, act } = setUp()
		assert.strictEqual(act("BotChange", { bot: "Max", name: "X" }), "NotFound")
		assert.strictEqual(act("BotChange", { bot: "Rex", name: "X" }), "NotFound")
		assert.strictEqual(act("BotChange", { bot: BOBS, name: "X" }), "NotFound")
		assert.strictEqual(act("BotChange", { bot: "Owl" }), "BadInput")
		b.hosted.edit(MAX, { shared: true }, person(ADA, 6))
		const bobs = call({ for: BOB })
		assert.strictEqual(act("BotChange", { bot: "Rex", name: "X" }, "bob", bobs), "NotYours")
		assert.strictEqual(
			refusedAs(() => door.get({ bot: "Rex" }, bobs)),
			"NotYours",
		)
		assert.lengthOf(b.approvals.open(T0), 0)
	})
})
