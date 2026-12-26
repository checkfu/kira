import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { BotId } from "../src/Bots.ts"
import { makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import type { Command } from "../src/DoorSchemas.ts"
import { person } from "../src/Values.ts"
import { refusedAs } from "./refused.ts"
import { memory } from "./sqlite.ts"

/**
 * What one person's conversation with a shared bot shows of another's: Ada's bot Max has worked for
 * her all day, then Ben talks to it. What Max is told at the door in Ben's is Ben's, and hers stays hers.
 */

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const MAX = `agent_${"a".repeat(32)}`
const DAY = 1_800_000_000_000

const world = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BEN, person(ADA, 1))
	board.people.join(BEN, "Ben", person(BEN, 1))
	board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(ADA, 2), null)
	board.hosted.made(MAX, { agent: "agent_host", vault: "vlt_ada", keyDigest: "digest_ada" }, 3)
	board.hosted.edit(MAX, { shared: true }, person(ADA, 4))
	const door = makeDoor(board, true)
	let ids = 0
	const callFor = (who: string, at = DAY): DoorCall => ({
		actor: { by: MAX, kind: "agent", for: who, door: "mcp", at },
		link: (path) => `https://kira.example${path}`,
		newId: (type) => `${type}_${(ids += 1)}`,
	})
	const act = (who: string, command: Command, input: unknown, key: string, at = DAY) =>
		door.act({ command, input, key }, callFor(who, at))
	return { board, door, callFor, act }
}

const heldStart = (made: ReturnType<typeof world>, who: string, prompt: string, key: string) => {
	try {
		made.act(who, "CodeStart", { prompt }, key)
	} catch {
		// it waits for a yes: what is asked is what is looked at
	}
}

describe("a conversation with a shared bot", () => {
	it("is told of the asks made in it, never of those another person was asked", () => {
		const made = world()
		heldStart(made, ADA, "Ada's private plan", "a1")
		heldStart(made, BEN, "Ben's private plan", "b1")
		const adas = JSON.stringify(made.door.approvals(made.callFor(ADA)))
		const bens = JSON.stringify(made.door.approvals(made.callFor(BEN)))
		assert.include(adas, "Ada's private plan")
		assert.notInclude(adas, "Ben's private plan")
		assert.include(bens, "Ben's private plan")
		assert.notInclude(bens, "Ada's private plan")
	})

	it("does what it is asked though the same key was used in another person's, and once in each", () => {
		const made = world()
		made.act(ADA, "IssueFile", { title: "Hers" }, "same")
		made.act(BEN, "IssueFile", { title: "Theirs" }, "same")
		made.act(BEN, "IssueFile", { title: "Theirs" }, "same")
		made.act(ADA, "IssueFile", { title: "Hers" }, "same")
		assert.deepStrictEqual(
			made.board.issues
				.list({}, { take: 10 })
				.entries.map((each) => each.title)
				.toSorted(),
			["Hers", "Theirs"],
		)
	})

	it("lists none of the automations it made for its person", () => {
		const made = world()
		made.act(
			ADA,
			"TaskAdd",
			{ prompt: "Ada's morning list", cron: "0 9 * * *", timezone: "UTC" },
			"task",
		)
		assert.include(JSON.stringify(made.door.whoami(made.callFor(ADA))), "Ada's morning list")
		assert.notInclude(JSON.stringify(made.door.whoami(made.callFor(BEN))), "Ada's morning list")
	})

	it("shows none of what its person keeps with it, whatever it looks at", () => {
		const made = world()
		made.board.bots.set(MAX, "trusted", true, person(ADA, 5))
		made.board.hosted.startChat(
			{ id: "chat_00000001", bot: MAX, text: "A zebra for the party" },
			person(ADA, 6),
		)
		made.act(ADA, "Remember", { path: "memory.md", text: "Zebra is a secret" }, "n1")
		made.act(ADA, "Remember", { path: "zebra.md", text: "Zebra is a secret" }, "n2")
		made.act(ADA, "WatchAdd", { phrase: "zebra", prompt: "Look for the zebra" }, "w1")
		heldStart(made, ADA, "Paint the zebra", "c1")
		const reads = (who: string) => {
			const call = made.callFor(who)
			return {
				whoami: made.door.whoami(call),
				approvals: made.door.approvals(call),
				activity: made.door.activity({}, call),
				mine: made.door.activity({ mine: true }, call),
				search: made.door.search({ text: "zebra", conversations: true, said: true }, call),
			}
		}
		const telling = (who: string) =>
			Object.entries(reads(who)).flatMap(([name, answer]) =>
				/zebra/iu.test(JSON.stringify(answer)) ? [name] : [],
			)
		assert.includeMembers(telling(ADA), ["whoami", "approvals"])
		assert.deepStrictEqual(telling(BEN), [])
	})

	it("counts as its own changes only what it did for whoever it is talking to", () => {
		const made = world()
		made.act(ADA, "IssueFile", { title: "Hers" }, "a")
		made.act(BEN, "IssueFile", { title: "Theirs" }, "b")
		const of = (who: string) =>
			JSON.stringify(made.door.activity({ mine: true }, made.callFor(who)).lines)
		assert.include(of(ADA), "KIR-1")
		assert.notInclude(of(ADA), "KIR-2")
		assert.include(of(BEN), "KIR-2")
		assert.notInclude(of(BEN), "KIR-1")
	})
})

describe("what each person reads of a shared bot", () => {
	it("is read again by open pages when who may use it changes, or anything else its person sets", () => {
		const { board } = world()
		board.moved()
		const edits = [
			{ sharing: { _tag: "Mine" } },
			{ sharing: { _tag: "People", people: [BEN] } },
			{ sharing: { _tag: "Everyone" } },
			{ purpose: "Looks after the plan" },
			{ offered: true },
		] as const
		for (const [at, edit] of edits.entries()) {
			board.hosted.edit(MAX, edit, person(ADA, 10 + at))
			assert.isNotNull(board.moved(), JSON.stringify(edit))
		}
	})

	it("keeps what it was refused in a teammate's conversation out of its person's timeline", () => {
		const made = world()
		const refuse = (who: string, command: string) =>
			made.board.refusals.note(command, "NotFound", {
				by: MAX,
				kind: "agent",
				for: who,
				door: "mcp",
				at: DAY,
			})
		refuse(ADA, "IssueSet")
		refuse(BEN, "DocWrite")
		const shown = JSON.stringify(
			made.board.timeline.of({ bot: BotId.make(MAX), take: 50 }, person(ADA, DAY + 1)),
		)
		assert.include(shown, "IssueSet")
		assert.notInclude(shown, "DocWrite")
	})
})

describe("a conversation of its person's that somebody else woke", () => {
	/** Ada trusts Max with coding sessions, and Ben names it in a channel. */
	const woken = () => {
		const made = world()
		const { board, door } = made
		board.bots.set(MAX, "trusted", true, person(ADA, 5))
		board.bots.set(MAX, "mayStartCode", true, person(ADA, 6))
		const own = made.callFor(ADA)
		const call: DoorCall = { ...own, actor: { ...own.actor, bare: true } }
		const name = () => {
			board.channels.create({ id: "c1", title: "general" }, person(ADA, 8), "c1")
			board.messages.post(
				{ id: "m1", homeType: "channel", home: "c1", body: `@${MAX} fix the crash` },
				person(BEN, DAY - 1),
				"m1",
			)
			return board.tasks.wakeNamed(DAY)
		}
		const act = (command: Command, input: unknown, key: string) =>
			door.act({ command, input, key }, call)
		return { ...made, call, name, own, act }
	}

	it("asks its person before it starts a coding session or speaks in one, and says who set it off", () => {
		const { board, door, own, name, act } = woken()
		// in its person's own it starts at once
		const code = door.act({ command: "CodeStart", input: { prompt: "Hers" }, key: "own" }, own).code
		board.code.attach(code ?? "", "run_1", person(ADA, DAY), "attach")
		assert.lengthOf(board.approvals.open(DAY), 0)
		assert.lengthOf(name(), 1)
		assert.strictEqual(
			refusedAs(() => act("CodeStart", { prompt: "Fix the crash" }, "c1")),
			"NeedsApproval",
		)
		assert.strictEqual(
			refusedAs(() => act("CodeSay", { code, text: "Go on" }, "c2")),
			"NeedsApproval",
		)
		// nor does it stop one: it may be of its person's own chat
		assert.strictEqual(
			refusedAs(() => act("CodeStop", { code }, "c3")),
			"NotAllowedHere",
		)
		assert.isDefined(board.code.stoppable(code ?? "", own.actor))
		const asked = board.approvals.open(DAY)
		assert.deepStrictEqual(
			asked.map((each) => [each.command, each.for]),
			[
				["CodeStart", ADA],
				["CodeSay", ADA],
			],
		)
		for (const { shown } of asked) {
			assert.include(shown, "Ben set it off, not you.")
		}
	})

	// SEEN on a card asked for by its person's own words there: "Somebody else set it off, not you"
	it("asks there still once that work is done, and says who began it, not who wrote last", () => {
		const { board, name, act } = woken()
		const [chat = ""] = name()
		board.tasks.told(chat, { _tag: "Said", text: "On it" }, DAY)
		assert.strictEqual(
			refusedAs(() => act("CodeStart", { prompt: "Fix the crash" }, "c1")),
			"NeedsApproval",
		)
		const [asked] = board.approvals.open(DAY)
		assert.include(asked?.shown, "Somebody else began the conversation this came from, not you.")
	})

	it("has none of the automations, answers or changes of its person's own", () => {
		const { board, door, call, own, act } = woken()
		door.act(
			{
				command: "TaskAdd",
				input: { prompt: "Ada's morning list", cron: "0 9 * * *", timezone: "UTC" },
				key: "t",
			},
			own,
		)
		door.act({ command: "IssueFile", input: { title: "Hers" }, key: "same" }, own)
		act("IssueFile", { title: "Asked for" }, "same")
		assert.lengthOf(board.issues.list({}, { take: 10 }).entries, 2)
		assert.include(JSON.stringify(door.whoami(own)), "Ada's morning list")
		assert.notInclude(JSON.stringify(door.whoami(call)), "Ada's morning list")
		assert.strictEqual(
			refusedAs(() => door.activity({ mine: true }, call)),
			"NotAllowedHere",
		)
		assert.strictEqual(
			refusedAs(() => act("UndoSession", {}, "u")),
			"NotAllowedHere",
		)
	})
})
