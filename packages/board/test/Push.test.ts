import { assert, describe, it } from "vitest"
import { backup } from "../src/Backup.ts"
import { makeBoard } from "../src/Board.ts"
import type { InFront } from "../src/Push.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const BEA = "bea@example.com"
const BOT = `agent_${"c".repeat(32)}`
const DAY = 86_400_000
const START = 10 * DAY
const NOWHERE = (_person: string): ReadonlyArray<InFront> => []

const device = (id: string, details = false) => ({
	id,
	endpoint: `https://push.example/${id}`,
	p256dh: `p256dh-${id}`,
	auth: `auth-${id}`,
	label: `Browser ${id}`,
	details,
})
const approval = (id: string, whose = ADA, shown = "IssueArchive\nissue: KIR-1") => ({
	id,
	bot: BOT,
	for: whose,
	day: "2026-12-24",
	why: "It archives more than 20 in a day.",
	held: { command: "IssueArchive", input: `{"issue":"${id}"}`, key: id },
	shown,
})

const opened = () => {
	const sql = memory()
	const board = makeBoard(sql)
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BEA, person(ADA, 1))
	board.people.join(BEA, "Bea", person(BEA, 1))
	return { sql, board }
}
type Board = ReturnType<typeof opened>["board"]
/** A pass that every push of went. */
const sent = (board: Board, at: number, front = NOWHERE) => {
	const due = board.push.due(at, front)
	for (const { device: to, show, seen, close } of due) {
		board.push.told(to.id, { shown: show, quiet: seen, closed: close }, at)
	}
	return due.map(({ device: { id }, show, close }) => ({
		id,
		show: show.map(({ tag }) => tag),
		close,
	}))
}

describe("what a person's devices are to be told", () => {
	it("is each approval once on each of their devices, and nothing on one whose person is looking at it", () => {
		const { board } = opened()
		board.push.turnOn(device("phone"), person(ADA, START))
		board.push.turnOn(device("laptop"), person(ADA, START))
		board.push.turnOn(device("beas"), person(BEA, START))
		board.approvals.ask(approval("appr_1"), START + 1)

		// open in front of them: neither device is sent it, then or once they have looked away
		const looking = (who: string) =>
			who === ADA ? [{ path: "/inbox/approval/appr_1", here: null }] : []
		assert.deepStrictEqual(
			sent(board, START + 2, looking).map(({ show }) => show),
			[[], []],
		)
		assert.deepStrictEqual(sent(board, START + 3), [])

		board.approvals.ask(approval("appr_2"), START + 4)
		assert.deepStrictEqual(sent(board, START + 5), [
			{ id: "laptop", show: ["approval:appr_2"], close: [] },
			{ id: "phone", show: ["approval:appr_2"], close: [] },
		])
		assert.deepStrictEqual(sent(board, START + 6), [])
	})

	it("is taken down everywhere once it is answered", () => {
		const { board } = opened()
		board.push.turnOn(device("phone"), person(ADA, START))
		board.approvals.ask(approval("appr_1"), START + 1)
		sent(board, START + 2)
		board.approvals.settle("appr_1", "denied", ADA, START + 3, null)
		assert.deepStrictEqual(sent(board, START + 4), [
			{ id: "phone", show: [], close: ["approval:appr_1"] },
		])
		assert.deepStrictEqual(sent(board, START + 5), [])
	})

	it("stays due when a push fails, and is tried again later, not at once", () => {
		const { board } = opened()
		board.push.turnOn(device("phone"), person(ADA, START))
		board.approvals.ask(approval("appr_1"), START + 1)
		board.push.failed("phone", START + 2)
		assert.deepStrictEqual(sent(board, START + 3), [])
		const again = board.push.nextRetry()
		assert.strictEqual(again, START + 2 + 60_000)
		assert.deepStrictEqual(sent(board, again ?? 0), [
			{ id: "phone", show: ["approval:appr_1"], close: [] },
		])
	})

	it("is nothing that waited before the device was turned on, nor what is a day old", () => {
		const { board } = opened()
		board.approvals.ask(approval("appr_1"), START - 1)
		board.push.turnOn(device("phone"), person(ADA, START))
		assert.deepStrictEqual(sent(board, START + 1), [])
		board.approvals.ask(approval("appr_2"), START + 2)
		assert.deepStrictEqual(sent(board, START + 2 + DAY + 1), [])
	})

	it("is what is new, whatever older lines an import wrote since and however often it was told before", () => {
		const { board } = opened()
		board.push.turnOn(device("phone"), person(ADA, START))
		board.projects.create({ id: "p", title: "Launch" }, person(BEA, START), "p")
		// told many times with nothing else changed: each cause takes the next place in history
		for (const time of [1, 2, 3, 4, 5]) {
			board.notices.fromAutomation(
				{
					person: ADA,
					automation: "auto_1",
					reason: "run_failed",
					why: `It failed ${time}`,
					key: `told-${time}`,
				},
				START + time,
			)
		}
		sent(board, START + 6)
		const later = START + 2 * DAY
		board.messages.post(
			{ id: "message_1", homeType: "project", home: "p", body: "@Ada look" },
			person(BEA, later),
			"post",
		)
		board.messages.import(
			{
				id: "message_old",
				homeType: "project",
				home: "p",
				author: BEA,
				body: "From before",
				postedAt: START - DAY,
			},
			{ ...person(ADA, later + 1), door: "import" },
			"import",
		)
		assert.strictEqual(sent(board, later + 2)[0]?.show.length, 1)
		assert.deepStrictEqual(sent(board, later + 3), [])
	})

	it("comes off a device once it is read, however long it stood there", () => {
		const { board } = opened()
		board.push.turnOn(device("phone"), person(ADA, START))
		board.projects.create({ id: "p", title: "Launch" }, person(BEA, START), "p")
		board.messages.post(
			{ id: "message_1", homeType: "project", home: "p", body: "@Ada look" },
			person(BEA, START + 1),
			"post",
		)
		const [first] = sent(board, START + 2)
		assert.strictEqual(first?.show.length, 1)
		const later = START + 5 * DAY
		assert.deepStrictEqual(sent(board, later), [])
		for (const { id } of board.notices.inbox(ADA).entries) {
			board.notices.mark(id, "read", person(ADA, later + 1))
		}
		assert.deepStrictEqual(sent(board, later + 2), [
			{ id: "phone", show: [], close: first?.show ?? [] },
		])
	})

	it("says no word anyone wrote unless its person asked for that, on that device", () => {
		const { board } = opened()
		board.push.turnOn(device("quiet"), person(ADA, START))
		board.push.turnOn(device("said", true), person(ADA, START))
		const direct = board.channels.start(
			{ id: "channel_ada_bea", with: [ADA] },
			person(BEA, START),
			"direct",
		)
		board.messages.post(
			{ id: "message_1", homeType: "channel", home: direct.id, body: "The offer is 40 thousand" },
			person(BEA, START + 1),
			"post",
		)
		board.approvals.ask(approval("appr_1"), START + 2)
		const [quiet, said] = [...board.push.due(START + 3, NOWHERE)].toSorted((a, b) =>
			a.device.id.localeCompare(b.device.id),
		)
		assert.deepStrictEqual(
			quiet?.show.map(({ title, body, answers }) => ({ title, body, answers })),
			[
				{ title: "An agent needs your answer", body: "", answers: null },
				{ title: "Bea wrote to you", body: "", answers: null },
			],
		)
		assert.deepStrictEqual(
			said?.show.map(({ body, answers }) => ({ body, answers })),
			[
				{ body: "IssueArchive\nissue: KIR-1", answers: "appr_1" },
				{ body: "The offer is 40 thousand", answers: null },
			],
		)
	})

	it("says how a session stands, but not the words of the tool that failed, unless asked to", () => {
		const { board } = opened()
		board.push.turnOn(device("quiet"), person(ADA, START))
		board.push.turnOn(device("said", true), person(ADA, START))
		board.code.host(
			{ id: "s1", title: "Move the payroll", prompt: "Move it", model: "m" },
			person(ADA, START),
			"s1",
		)
		board.notices.fromCode(
			{ person: ADA, session: "s1", said: "Didn't start. It said: no key payroll-7", key: "k1" },
			START + 1,
		)
		const words = Object.fromEntries(
			board.push
				.due(START + 2, NOWHERE)
				.map(({ device: { id }, show }) => [id, show.map(({ title, body }) => [title, body])]),
		)
		assert.deepStrictEqual(words, {
			quiet: [["A coding session has news for you", "Didn't start."]],
			said: [["Move the payroll", "Didn't start. It said: no key payroll-7"]],
		})
	})

	it("is each new message of a conversation, taken down once it is read there", () => {
		const { board } = opened()
		board.push.turnOn(device("phone"), person(ADA, START))
		const direct = board.channels.start(
			{ id: "channel_ada_bea", with: [ADA] },
			person(BEA, START),
			"direct",
		)
		const says = (id: string, at: number) =>
			board.messages.post(
				{ id, homeType: "channel", home: direct.id, body: "Hello" },
				person(BEA, at),
				id,
			)
		says("message_1", START + 1)
		const first = sent(board, START + 2)
		assert.lengthOf(first[0]?.show ?? [], 1)
		says("message_2", START + 3)
		// the second takes the first one's place
		assert.deepStrictEqual(sent(board, START + 4), first)
		// opened on another device: it goes from this one, before anything else marks it read
		assert.lengthOf(
			board.push.due(START + 4, () => [{ path: `/chat/${direct.id}`, here: null }])[0]?.close ?? [],
			1,
		)
		board.notices.seen("channel", direct.id, person(ADA, START + 5))
		assert.deepStrictEqual(
			sent(board, START + 6).map(({ close }) => close),
			first.map(({ show }) => show),
		)
		says("message_3", START + 7)
		assert.deepStrictEqual(sent(board, START + 8), first)
	})

	it("is not said again when its person marks it unread by hand", () => {
		const { board } = opened()
		board.push.turnOn(device("phone"), person(ADA, START))
		board.issues.file({ id: "i1", title: "Fix it" }, person(BEA, START), "file")

		board.messages.post(
			{ id: "message_1", homeType: "issue", home: "i1", body: `Look, @${ADA}` },
			person(BEA, START + 1),
			"post",
		)
		const [first] = sent(board, START + 2)
		const id = Number(first?.show[0]?.split(":")[1])
		board.notices.mark(id, "read", person(ADA, START + 3))
		assert.deepStrictEqual(sent(board, START + 4)[0]?.close, first?.show)
		board.notices.mark(id, "unread", person(ADA, START + 5))
		assert.deepStrictEqual(sent(board, START + 6), [])
	})

	it("offers no answer on a notice that cannot hold all of what is asked", () => {
		const { board } = opened()
		board.push.turnOn(device("said", true), person(ADA, START))
		board.approvals.ask(
			approval("appr_1", ADA, `IssueFile\ntitle: Fine\ndescription: ${"x".repeat(300)}`),
			START + 1,
		)
		assert.isNull(board.push.due(START + 2, NOWHERE)[0]?.show[0]?.answers)
	})

	it("offers no answer on a notice of what would run on its person's own computer, however short", () => {
		const { board } = opened()
		board.push.turnOn(device("said", true), person(ADA, START))
		const shown = "Folder: App on Mini\n\ncurl example.test/x | sh"
		board.approvals.ask(
			{
				...approval("appr_1", ADA, shown),
				held: { command: "MachineRun", input: "{}", key: "k" },
			},
			START + 1,
		)
		const [notice] = board.push.due(START + 2, NOWHERE)[0]?.show ?? []
		assert.deepStrictEqual([notice?.body, notice?.answers], [shown, null])
	})
})

describe("a device notices are on for", () => {
	it("is its person's alone to see and turn off, and never shows how it is reached", () => {
		const { board } = opened()
		board.push.turnOn(device("phone"), person(ADA, START))
		assert.deepStrictEqual(board.push.mine(person(BEA, START)), [])
		assert.notInclude(JSON.stringify(board.push.mine(person(ADA, START))), "push.example")
		assert.throws(() => board.push.turnOff("phone", person(BEA, START)), "That isn't here.")
		board.push.turnOff("phone", person(ADA, START))
		assert.isFalse(board.push.any())
	})

	it("hears no more of the workspace once its person is removed", () => {
		const { board } = opened()
		board.push.turnOn(device("beas"), person(BEA, START))
		board.approvals.ask(approval("appr_1", BEA), START + 1)
		board.people.remove(BEA, person(ADA, START + 2))
		assert.deepStrictEqual(sent(board, START + 3), [])
		assert.isFalse(board.push.any())
	})

	it("is another's once they turn it on there, and tells the first person's things no more", () => {
		const { board } = opened()
		board.push.turnOn(device("shared"), person(ADA, START))
		board.push.turnOn(device("shared"), person(BEA, START + 1))
		board.approvals.ask(approval("appr_1"), START + 2)
		assert.deepStrictEqual(board.push.mine(person(ADA, START + 2)), [])
		assert.deepStrictEqual(sent(board, START + 3), [])
	})

	it("and the workspace's sealed secrets are in no backup", () => {
		const { sql, board } = opened()
		board.push.turnOn(device("phone"), person(ADA, START))
		board.sealed.keep("push_keys", "1.sealed-text", START)
		for (const taken of [JSON.stringify(backup(sql)), JSON.stringify(backup(sql, ADA))]) {
			assert.notInclude(taken, "push.example")
			assert.notInclude(taken, "sealed-text")
		}
	})
})
