import { assert, describe, it } from "vitest"
import { actorOf } from "../src/Bots.ts"
import { makeBoard } from "../src/Board.ts"
import { turnOf } from "../src/AutomationLocal.ts"
import { makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/DoorSchemas.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// A scheduled task on a model of its own: cheaper than its bot's when the bot sets it, and in a chat
// of its own, so that one conversation keeps one model.

const ADA = "ada@example.com"
const MAX = `agent_${"a".repeat(32)}`
const T0 = Date.UTC(2026, 11, 15, 8, 0)
const DAILY = { prompt: "Is the site up?", cron: "0 9 * * *", timezone: "UTC" }

const setUp = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.hosted.make(
		{ id: MAX, name: "Max", emoji: "M", instructions: "", model: "house/usual" },
		person(ADA, 2),
		null,
	)
	board.hosted.made(MAX, { agent: "agent_1", vault: "vlt_1", keyDigest: "d1" }, 3)
	const door = makeDoor(board, true)
	let ids = 0
	const call: DoorCall = {
		actor: actorOf(ADA, MAX, "mcp", T0),
		link: (path) => path,
		newId: (type) => `${type}_01taskmodel${(ids += 1)}`,
		models: new Map([
			["house/usual", 10],
			["house/fast", 2],
			["house/large", 40],
			["house/unpriced", null],
		]),
	}
	return { board, door, call }
}

const refusedAs = (work: () => void): string => {
	try {
		work()
	} catch (error) {
		return isRefused(error) ? error.tag : String(error)
	}
	return "none"
}

describe("a bot's task on a model of its own", () => {
	it("runs in a chat of its own on it, and in its conversation once that is taken off", () => {
		const { board, door, call } = setUp()
		const made = door.act({ command: "TaskAdd", input: { ...DAILY, model: "house/fast" } }, call)
		assert.include(made.done, "in a chat of its own, on house/fast")
		const task = board.automations.list()[0]?.id ?? ""
		const turn = () => {
			const kept = board.automations.version(task, board.automations.get(task)?.latest ?? 0)
			assert(kept !== undefined)
			const said = turnOf(kept.definition, "chat", { trigger: null, outputs: new Map() })
			assert(said._tag === "Chat")
			return said
		}
		assert.include(turn(), { runsIn: "local", model: "house/fast" })
		assert.strictEqual(door.whoami(call).automations?.[0]?.model, "house/fast")
		// other words leave its model as it is
		door.act({ command: "TaskChange", input: { task, prompt: "Is it up?" } }, call)
		assert.include(turn(), { prompt: "Is it up?", model: "house/fast" })
		door.act({ command: "TaskChange", input: { task, model: null } }, call)
		assert.include(turn(), { prompt: "Is it up?", runsIn: "chat", model: null })
	})

	it("is no dearer than the bot's, nor one with no price: that is its person's to pick", () => {
		const { board, door, call } = setUp()
		const add = (model: string) =>
			refusedAs(() => door.act({ command: "TaskAdd", input: { ...DAILY, model } }, call))
		assert.strictEqual(add("house/large"), "NotAllowedHere")
		assert.strictEqual(add("house/unpriced"), "NotAllowedHere")
		assert.strictEqual(add("house/gone"), "BadInput")
		assert.deepStrictEqual(board.automations.list(), [])
		assert.strictEqual(add("house/usual"), "none")
		const task = board.automations.list()[0]?.id ?? ""
		assert.strictEqual(
			refusedAs(() =>
				door.act({ command: "TaskChange", input: { task, model: "house/large" } }, call),
			),
			"NotAllowedHere",
		)
	})
})
