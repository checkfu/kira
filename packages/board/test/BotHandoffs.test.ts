import { assert, describe, it } from "vitest"
import { actorOf } from "../src/Bots.ts"
import { makeBoard } from "../src/Board.ts"
import { appliedOf } from "../src/HostedBots.ts"
import { HANDOFF_DEPTH, HANDOFFS_A_DAY, handoffChatId } from "../src/BotHandoffs.ts"
import { makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/DoorSchemas.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// One of a person's bots hands work to another of theirs: a chat for the other, the first told when
// it stops. Held for a yes unless both are trusted; their own person's bots only; three deep; ten a day.

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const bot = (letter: string) => `agent_${letter.repeat(32)}`
const [MAX, OWL, FOX, EEL, COD] = [bot("a"), bot("b"), bot("c"), bot("d"), bot("e")]
const DAY = Date.UTC(2026, 11, 14, 8, 0)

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
		[FOX, "Fox"],
		[EEL, "Eel"],
		[COD, "Cod"],
	] as const) {
		board.hosted.make({ id, name, emoji: "🦊", instructions: "" }, person(ADA, 2), null)
		board.hosted.made(
			id,
			{ agent: `agent_host_${id.slice(6, 8)}`, vault: "vlt", keyDigest: `d_${id}` },
			3,
		)
	}
	const door = makeDoor(board, true)
	const callOf = (by: string, at = DAY, who = ADA): DoorCall => ({
		actor: actorOf(who, by, "mcp", at),
		link: (path) => path,
		newId: (type) => `${type}_${by.slice(6, 9)}${at}`,
	})
	return { board, door, callOf }
}

describe("a bot handing work to another of its person's", () => {
	it("is refused while the other is stopped at its monthly limit, and no chat is made", () => {
		const { board, door, callOf } = world()
		const spent = (id: string, micros: number) => {
			board.hosted.edit(id, { limit: 5_000_000 }, person(ADA, DAY))
			board.botBudgets.kept(
				{ bot: id, agent: `agent_host_${id.slice(6, 8)}` },
				{ budget: `bdg_${id}`, limit: 5_000_000, spent: micros },
				DAY,
			)
		}
		const hand = (key: string) =>
			refusal(() =>
				door.act(
					{ command: "Handoff", input: { bot: "Owl", what: "Draft it." }, key },
					callOf(MAX),
				),
			)
		spent(OWL, 5_000_000)
		assert.strictEqual(hand("h1"), "TooMany")
		assert.deepStrictEqual(board.hosted.unstarted(5), [])
		// it draws on the limit of the bot that does the work, not of the one that hands it on
		spent(OWL, 0)
		spent(MAX, 5_000_000)
		assert.strictEqual(hand("h2"), "ran")
		assert.strictEqual(board.hosted.unstarted(5).length, 1)
	})

	it("makes a chat for the other bot with the words, and the first is told when it stops", () => {
		const { board, door, callOf } = world()
		const done = door.act(
			{ command: "Handoff", input: { bot: "Owl", what: "Draft the release notes." }, key: "h1" },
			callOf(MAX),
		)
		assert.include(done.done, "Handed the work to Owl")
		const chat = handoffChatId(`${MAX}:h1`)
		// a chat of its own for the other bot, to be started as any chat is
		assert.deepStrictEqual(
			board.hosted.unstarted(5).map((each) => [each.chat.id, each.chat.bot]),
			[[chat, OWL]],
		)
		assert.include(
			board.hosted.unstarted(5)[0]?.first,
			"Max, another of your person's bots, hands you this work",
		)
		assert.include(board.hosted.unstarted(5)[0]?.first, "Draft the release notes.")
		assert.deepStrictEqual(board.hosted.unstarted(5)[0]?.sentWith, {
			kira: { kind: "handed", line: "Max handed over: Draft the release notes." },
		})
		// the first bot is told when it stops: Max works in a chat of its own with its person
		assert.strictEqual(board.handoffs.get(chat)?.depth, 1)
		// the same key again is the hand-off there is
		door.act(
			{ command: "Handoff", input: { bot: "Owl", what: "Draft the release notes." }, key: "h1" },
			callOf(MAX),
		)
		assert.strictEqual(board.hosted.unstarted(5).length, 1)
		assert.strictEqual(board.handoffs.of(MAX).length, 1)
	})

	it("waits for its person's yes unless both bots are trusted, and a no hands nothing on", () => {
		const { board, door, callOf } = world()
		board.bots.set(OWL, "trusted", false, person(ADA, 4))
		assert.strictEqual(
			refusal(() =>
				door.act(
					{ command: "Handoff", input: { bot: "Owl", what: "Do it." }, key: "h1" },
					callOf(MAX),
				),
			),
			"NeedsApproval",
		)
		assert.strictEqual(board.hosted.unstarted(5).length, 0)
		const [asked] = board.approvals.open(DAY)
		assert.include(asked?.shown ?? "", "To: Owl")
		// its person's yes alone: the bot itself can't answer
		assert.strictEqual(
			refusal(() => door.answer(asked?.id ?? "", true, actorOf(ADA, MAX, "mcp", DAY))),
			"PeopleOnly",
		)
		door.answer(asked?.id ?? "", true, person(ADA, DAY + 1))
		// it starts once the host has heard how Owl asks now
		assert.strictEqual(board.hosted.unstarted(5).length, 0)
		board.hosted.heard(OWL, DAY + 2, appliedOf([], null, ""))
		assert.strictEqual(board.hosted.unstarted(5).length, 1)
		// the first bot untrusted waits too
		const other = world()
		other.board.bots.set(MAX, "trusted", false, person(ADA, 4))
		assert.strictEqual(
			refusal(() =>
				other.door.act(
					{ command: "Handoff", input: { bot: "Owl", what: "Do it." }, key: "h1" },
					other.callOf(MAX),
				),
			),
			"NeedsApproval",
		)
		// and one that read words from outside today
		const marked = world()
		assert.strictEqual(
			refusal(() =>
				marked.door.act(
					{ command: "Handoff", input: { bot: "Owl", what: "Do it." }, key: "h1" },
					{ ...marked.callOf(MAX), actor: { ...marked.callOf(MAX).actor, outside: true } },
				),
			),
			"NeedsApproval",
		)
	})

	it("is to another bot of the same person only, never itself, one not ready or paused, or a teammate's", () => {
		const { board, door, callOf } = world()
		const act = (to: string, by = MAX, who = ADA) =>
			refusal(() =>
				door.act(
					{ command: "Handoff", input: { bot: to, what: "Do it." }, key: `h_${to}` },
					callOf(by, DAY, who),
				),
			)
		assert.strictEqual(act("Max"), "NotFound")
		assert.strictEqual(act("Nobody"), "NotFound")
		board.hosted.make(
			{ id: bot("f"), name: "Bobs", emoji: "🐻", instructions: "" },
			person(BOB, 2),
			null,
		)
		assert.strictEqual(act("Bobs"), "NotFound")
		board.bots.set(OWL, "paused", true, person(ADA, 4))
		assert.strictEqual(act("Owl"), "Unavailable")
		// a shared bot in a teammate's chat hands nothing on
		board.hosted.edit(MAX, { shared: true }, person(ADA, 5))
		assert.strictEqual(act("Fox", MAX, BOB), "NotYours")
	})

	it("sent again with its key as its answer was lost, is the hand-off there is, on the day's last too", () => {
		const { board, door, callOf } = world()
		const hand = (key: string, call = callOf(MAX)) =>
			door.act({ command: "Handoff", input: { bot: "Owl", what: "Do it." }, key }, call).done
		for (let index = 1; index < HANDOFFS_A_DAY; index += 1) {
			hand(`k${index}`)
		}
		board.bots.set(MAX, "trusted", false, person(ADA, 4))
		assert.strictEqual(
			refusal(() => hand("last")),
			"NeedsApproval",
		)
		// still open after midnight, the same key is the same question
		assert.strictEqual(
			refusal(() => hand("last", callOf(MAX, DAY + 17 * 3_600_000))),
			"NeedsApproval",
		)
		const [asked, ...more] = board.approvals.open(DAY)
		assert.lengthOf(more, 0)
		door.answer(asked?.id ?? "", true, person(ADA, DAY + 1))
		assert.lengthOf(board.handoffs.of(MAX), HANDOFFS_A_DAY)
		// with a yes behind it: nobody is asked again, and the day's most does not refuse it
		assert.include(hand("last"), "Handed the work to Owl")
		assert.lengthOf(board.approvals.open(DAY + 2), 0)
		// and one that needed none
		board.bots.set(MAX, "trusted", true, person(ADA, DAY + 3))
		assert.include(hand("k1"), "Handed the work to Owl")
		assert.lengthOf(board.handoffs.of(MAX), HANDOFFS_A_DAY)
		assert.strictEqual(
			refusal(() => hand("more")),
			"TooMany",
		)
	})

	it("goes three deep at most, and ten a day for a bot", () => {
		const { board, door, callOf } = world()
		// Max hands to Owl, which is working in the chat it was handed, hands to Fox, which hands to Eel
		const chain: ReadonlyArray<readonly [string, string, string]> = [
			[MAX, "Owl", "a"],
			[OWL, "Fox", "b"],
			[FOX, "Eel", "c"],
		]
		for (const [from, to, key] of chain) {
			assert.include(
				door.act({ command: "Handoff", input: { bot: to, what: "Pass it on." }, key }, callOf(from))
					.done,
				`Handed the work to ${to}`,
			)
			// the chat made for the other has its run: it works in it now
			const made = board.hosted.unstarted(5).find((each) => each.chat.bot !== from)
			board.hosted.attach(made?.chat.id ?? "", `sesn_${key}`, DAY + 1)
		}
		assert.strictEqual(HANDOFF_DEPTH, 3)
		// Eel was handed it three deep: a fourth is refused, in words
		assert.strictEqual(
			refusal(() =>
				door.act(
					{ command: "Handoff", input: { bot: "Cod", what: "More." }, key: "d" },
					callOf(EEL),
				),
			),
			"TooMany",
		)
		// ten a day for one bot, then the day after
		const busy = world()
		for (let index = 0; index < HANDOFFS_A_DAY; index += 1) {
			busy.door.act(
				{ command: "Handoff", input: { bot: "Owl", what: `Job ${index}` }, key: `k${index}` },
				busy.callOf(MAX, DAY + index),
			)
		}
		assert.strictEqual(
			refusal(() =>
				busy.door.act(
					{ command: "Handoff", input: { bot: "Owl", what: "One more" }, key: "z" },
					busy.callOf(MAX, DAY + 20),
				),
			),
			"TooMany",
		)
		assert.strictEqual(
			refusal(() =>
				busy.door.act(
					{ command: "Handoff", input: { bot: "Owl", what: "Tomorrow" }, key: "t" },
					busy.callOf(MAX, DAY + 24 * 3_600_000),
				),
			),
			"ran",
		)
	})
})
