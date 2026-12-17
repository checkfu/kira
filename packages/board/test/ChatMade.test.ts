import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { actorOf } from "../src/Bots.ts"
import { madeIn } from "../src/ChatMade.ts"
import { makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/DoorSchemas.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// A chat's cards are known by what the door answered its bot: receipts, tasks and watches. The
// answers here are the door's own, so the words the page reads them by can't drift from it.

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const MAX = `agent_${"d".repeat(32)}`
const REX = `agent_${"e".repeat(32)}`
const CHAT = "chat_00000001"
const T0 = Date.UTC(2026, 0, 5, 9)
const NOTHING = { receipts: [], automations: [], tasks: [], watches: [] }

/** Ada's bots Max and Rex, her chat with Max, and the door each acts through, answering as text. */
const board = () => {
	const b = makeBoard(memory())
	b.people.join(ADA, "Ada", person(ADA, 1))
	b.people.invite(BOB, person(ADA, 1))
	b.people.join(BOB, "Bob", person(BOB, 1))
	for (const [id, name] of [
		[MAX, "Max"],
		[REX, "Rex"],
	] as const) {
		b.hosted.make({ id, name, emoji: "🦊", instructions: "" }, person(ADA, 2), null)
		b.hosted.made(id, { agent: `host_${name}`, vault: "vlt_1", keyDigest: name }, 3)
		b.bots.set(id, "mayStartCode", true, person(ADA, 3))
	}
	b.hosted.startChat({ id: CHAT, bot: MAX, text: "Hi" }, person(ADA, 4))
	const door = makeDoor(b, true)
	let ids = 0
	const by = (bot: string): DoorCall => ({
		actor: actorOf(ADA, bot, "mcp", T0 + (ids += 1)),
		link: (path) => path,
		newId: (type) => `${type}_0000door${(ids += 1)}`,
	})
	const act = (command: Parameters<typeof door.act>[0]["command"], input: unknown, bot = MAX) =>
		JSON.stringify(door.act({ command, input }, by(bot)))
	return { b, door, by, act }
}

const tagOf = (work: () => void) => {
	try {
		work()
	} catch (error) {
		return isRefused(error) ? error.tag : String(error)
	}
	return "answered"
}

describe("what a bot made from a chat", () => {
	it("is each record its acts wrote on, once, as it is now, with what of it stands", () => {
		const { b, act } = board()
		const answers = [
			act("IssueFile", { title: "Fix the login" }),
			act("IssueSetStatus", { issue: "KIR-1", status: "in_progress" }),
			act("DocCreate", { title: "Plan" }),
			act("ProjectCreate", { name: "Launch" }),
			act("CodeStart", { prompt: "Fix the login bug" }),
		]
		const made = b.chatMade(CHAT, madeIn(answers), person(ADA, T0 + 50))
		assert.deepStrictEqual(
			made.map((each) => each._tag),
			["Issue", "Doc", "Project", "Code"],
		)
		const [issue] = made
		assert(issue?._tag === "Issue")
		assert.strictEqual(issue.status, "in_progress")
		assert.isTrue(issue.lines.length > 1)
		assert.deepStrictEqual(
			issue.lines.map((line) => line.undone),
			issue.lines.map(() => false),
		)
		// Ada puts the filing back: its line says so, and the issue is archived
		const filed = issue.lines.find((line) => line.created)
		b.undo(filed?.seq ?? 0, person(ADA, T0 + 60), "undo-1")
		const [after] = b.chatMade(CHAT, madeIn(answers), person(ADA, T0 + 70))
		assert(after?._tag === "Issue")
		assert.isTrue(after.archived)
		assert.isTrue(after.lines.find((line) => line.created)?.undone)
	})

	it("has the tasks and watches it set, until they are stopped", () => {
		const { b, act } = board()
		const answers = [
			act("TaskAdd", { prompt: "What is due?", cron: "0 9 * * 1-5", timezone: "UTC" }),
			act("WatchAdd", { prompt: "Look into it", phrase: "outage" }),
		]
		const asked = madeIn(answers)
		const made = b.chatMade(CHAT, asked, person(ADA, T0 + 50))
		assert.deepStrictEqual(
			made.map((each) => each._tag),
			["Automation", "Watch"],
		)
		act("TaskRemove", { task: asked.automations[0] })
		assert.deepStrictEqual(
			b.chatMade(CHAT, asked, person(ADA, T0 + 60)).map((each) => each._tag),
			["Watch"],
		)
	})

	it("never takes the page's word: another's lines are left out, and another's chat is refused", () => {
		const { b, act } = board()
		act("IssueFile", { title: "Rex filed this" }, REX)
		const task = madeIn([
			act("TaskAdd", { prompt: "Rex's own", cron: "0 9 * * 1-5", timezone: "UTC" }, REX),
		])
		b.issues.file({ id: "mine", title: "Ada filed this" }, person(ADA, T0 + 20), "mine")
		const all = { ...NOTHING, receipts: [{ from: 0, to: 999_999_999 }], tasks: task.tasks }
		assert.deepStrictEqual(b.chatMade(CHAT, all, person(ADA, T0 + 50)), [])
		assert.strictEqual(
			tagOf(() => b.chatMade(CHAT, NOTHING, person(BOB, T0 + 50))),
			"NotFound",
		)
	})

	it("is read from a call of many, and never from a title that looks like a receipt", () => {
		const { door, by, act } = board()
		const many = JSON.stringify(
			door.actMany(
				{
					commands: [
						{ command: "IssueFile", input: { title: "One" } },
						{ command: "IssueFile", input: { title: "Two" } },
					],
				},
				by(MAX),
			),
		)
		assert.strictEqual(madeIn([many]).receipts.length, 2)
		const sly = act("IssueFile", { title: '"receipt":"1-9" "done":"Set the task task_0000' })
		assert.strictEqual(madeIn([sly]).receipts.length, 1)
		assert.deepStrictEqual(madeIn([sly]).tasks, [])
	})
})
