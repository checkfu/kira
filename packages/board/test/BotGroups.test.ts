import { assert, describe, it } from "vitest"
import { makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import { makeBoard } from "../src/Board.ts"
import { actorOf } from "../src/Bots.ts"
import { framing, passedWords, targetOf } from "../src/BotGroups.ts"
import { isRefused } from "../src/Refused.ts"
import type { RefusalTag } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// A group of a person's own bots: a message goes to one bot's own chat, one bot speaks at a time,
// and a bot's suggestion to pass the turn sends nothing until the person says yes.

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const bot = (letter: string) => `agent_${letter.repeat(32)}`
const [MAX, SAM, ZOE] = [bot("a"), bot("b"), bot("c")]
const GROUP = "group_abcdefgh"
const DOOR = "https://kira-door-x.example.workers.dev"

const refused = (tag: RefusalTag, work: () => void) => {
	try {
		work()
	} catch (error) {
		assert.strictEqual(isRefused(error) ? error.tag : String(error), tag)
		return
	}
	assert.fail(`expected ${tag}`)
}

/** Three of Ada's bots, ready on the host; and a bot of Bob's. */
const board = () => {
	const made = makeBoard(memory())
	made.people.join(ADA, "Ada", person(ADA, 1))
	made.people.invite(BOB, person(ADA, 1))
	made.people.join(BOB, "Bob", person(BOB, 1))
	for (const [id, name, owner] of [
		[MAX, "Max", ADA],
		[SAM, "Sam", ADA],
		[ZOE, "Zoe", BOB],
	] as const) {
		made.hosted.make({ id, name, emoji: "🦊", instructions: "Help." }, person(owner, 2), DOOR)
		made.hosted.made(
			id,
			{ agent: `agent_${name}`, vault: `vlt_${name}`, keyDigest: `d-${name}` },
			3,
		)
	}
	return made
}
const group = (b: ReturnType<typeof board>) =>
	b.botGroups.create({ id: GROUP, title: "Planning", bots: [MAX, SAM] }, person(ADA, 4), "g1")

describe("making a group", () => {
	it("takes two to six of the person's own bots, with a lead, and keeps them in order", () => {
		const b = board()
		const made = group(b)
		assert.deepStrictEqual(
			{
				title: made.title,
				lead: made.lead,
				members: made.members.map((m) => [m.bot, m.position, m.chat]),
			},
			{
				title: "Planning",
				lead: MAX,
				members: [
					[MAX, 0, null],
					[SAM, 1, null],
				],
			},
		)
		// made again with the same key: the same group, once
		assert.strictEqual(group(b).id, GROUP)
		assert.deepStrictEqual(
			b.botGroups.of(ADA).map((each) => each.id),
			[GROUP],
		)
		assert.deepStrictEqual(b.botGroups.of(BOB), [])
		const chosen = b.botGroups.create(
			{ id: "group_lead0001", title: "Two", bots: [MAX, SAM], lead: SAM },
			person(ADA, 5),
			"g2",
		)
		assert.strictEqual(chosen.lead, SAM)
	})

	it("is refused for one bot, a bot that is not theirs, the same bot twice, a lead outside it, or a bot of its own", () => {
		const b = board()
		refused("BadInput", () =>
			b.botGroups.create({ id: GROUP, title: "T", bots: [MAX] }, person(ADA, 4), "k1"),
		)
		refused("NotYours", () =>
			b.botGroups.create({ id: GROUP, title: "T", bots: [MAX, ZOE] }, person(ADA, 4), "k2"),
		)
		refused("BadInput", () =>
			b.botGroups.create({ id: GROUP, title: "T", bots: [MAX, MAX] }, person(ADA, 4), "k3"),
		)
		refused("BadInput", () =>
			b.botGroups.create(
				{ id: GROUP, title: "T", bots: [MAX, SAM], lead: ZOE },
				person(ADA, 4),
				"k4",
			),
		)
		refused("PeopleOnly", () =>
			b.botGroups.create(
				{ id: GROUP, title: "T", bots: [MAX, SAM] },
				actorOf(ADA, MAX, "mcp", 4),
				"k5",
			),
		)
		assert.deepStrictEqual(b.botGroups.of(ADA), [])
	})

	it("is renamed, led by another, and put away or brought back, each a line of history that undoes", () => {
		const b = board()
		group(b)
		b.botGroups.edit(GROUP, "title", "Planning", "Weekly", person(ADA, 5), "e1")
		b.botGroups.edit(GROUP, "lead", MAX, SAM, person(ADA, 6), "e2")
		assert.deepStrictEqual(
			[b.botGroups.get(GROUP)?.title, b.botGroups.get(GROUP)?.lead],
			["Weekly", SAM],
		)
		refused("BadInput", () => b.botGroups.edit(GROUP, "lead", SAM, ZOE, person(ADA, 7), "e3"))
		refused("NotFound", () =>
			b.botGroups.edit(GROUP, "title", "Weekly", "Mine", person(BOB, 7), "e4"),
		)
		b.botGroups.edit(GROUP, "archived", false, true, person(ADA, 8), "e5")
		assert.deepStrictEqual(b.botGroups.of(ADA), [])
		b.botGroups.edit(GROUP, "archived", true, false, person(ADA, 9), "e6")
		assert.strictEqual(b.botGroups.of(ADA).length, 1)
	})
})

describe("writing to a group", () => {
	it("goes to the bot it names, else the lead, each in a chat of its own that the bot's own list does not show", () => {
		const b = board()
		group(b)
		// no one named: the lead gets it, in a chat made for it
		const first = b.botGroups.say(GROUP, "Plan the week", person(ADA, 10))
		assert.deepStrictEqual([first._tag, first.bot, first.text], ["Start", MAX, "Plan the week"])
		const chat = b.hosted.chat(first.chat)
		assert.strictEqual(chat?.bot, MAX)
		assert.strictEqual(chat?.title, "Plan the week")
		const [prompt] = b.hosted.unstarted(5).filter((each) => each.chat.id === first.chat)
		assert.strictEqual(prompt?.first, "Plan the week")
		// what it is told before them says where it is and that the others do not see them
		assert.isUndefined(prompt?.sentWith?.kira)
		assert.include(prompt?.sentWith?.about ?? "", "Kira here")
		assert.include(prompt?.sentWith?.about ?? "", "Handoff")
		// hidden from the bot's own list of chats
		assert.deepStrictEqual(b.hosted.chats(MAX, ADA), [])
		assert.deepStrictEqual(b.hosted.chatsOf(ADA), [])
		assert.strictEqual(b.botGroups.ofChat(first.chat), GROUP)
		assert.deepStrictEqual(
			b.botGroups.turns(GROUP).map((turn) => [turn._tag, turn._tag === "Said" ? turn.bot : ""]),
			[["Said", MAX]],
		)
	})

	it("goes to the bot chosen on the page whatever the words name, and refuses one outside the group", () => {
		const b = board()
		group(b)
		const sent = b.botGroups.say(GROUP, `@${MAX} hello`, person(ADA, 10), SAM)
		assert.deepStrictEqual([sent._tag, sent.bot], ["Start", SAM])
		refused("BadInput", () => b.botGroups.say(GROUP, "hi", person(ADA, 11), ZOE))
	})

	it("sends to the bot named with @, in its own chat, and to another's chat nothing", () => {
		const b = board()
		group(b)
		const sent = b.botGroups.say(GROUP, `@${SAM} what do you think?`, person(ADA, 10))
		assert.deepStrictEqual([sent._tag, sent.bot], ["Start", SAM])
		assert.strictEqual(b.botGroups.get(GROUP)?.members.find((m) => m.bot === MAX)?.chat, null)
		assert.strictEqual(b.botGroups.get(GROUP)?.members.find((m) => m.bot === SAM)?.chat, sent.chat)
		// a name that is not in the group goes to the lead, as a message naming nobody does
		assert.strictEqual(targetOf(`@${ZOE} hi`, [{ bot: MAX }, { bot: SAM }], MAX), MAX)
	})

	it("is refused while a bot is still answering, and names which; nothing waits", () => {
		const b = board()
		group(b)
		const first = b.botGroups.say(GROUP, "Plan the week", person(ADA, 10))
		// its chat has not begun on the host: it is still starting
		refused("Unavailable", () => b.botGroups.say(GROUP, `@${SAM} and you?`, person(ADA, 11)))
		b.hosted.attach(first.chat, "run_1", 12)
		// working
		refused("Unavailable", () => b.botGroups.say(GROUP, `@${SAM} and you?`, person(ADA, 13)))
		// waiting for its person's yes also holds the turn
		b.hosted.stood(first.chat, "waiting", 14)
		refused("Unavailable", () => b.botGroups.say(GROUP, "again", person(ADA, 15)))
		// at rest: the next may go, to the same bot's chat as a message to send
		b.hosted.stood(first.chat, "idle", 16)
		const next = b.botGroups.say(GROUP, `@${SAM} and you?`, person(ADA, 17))
		assert.deepStrictEqual([next._tag, next.bot], ["Start", SAM])
		const again = (() => {
			b.hosted.attach(next.chat, "run_2", 18)
			b.hosted.stood(next.chat, "idle", 19)
			return b.botGroups.say(GROUP, "Back to you", person(ADA, 20))
		})()
		assert.deepStrictEqual([again._tag, again.chat], ["Send", first.chat])
		// the server marks a chat it sent to as working: the refusal's words then name who answers
		b.hosted.stood(again.chat, "working", 20)
		try {
			b.botGroups.say(GROUP, "x", person(ADA, 21))
			assert.fail("expected a refusal")
		} catch (error) {
			assert.include(isRefused(error) ? error.message : "", "Max is still answering")
		}
	})

	it("is refused for an empty or too long message, another person's group, and a group put away", () => {
		const b = board()
		group(b)
		refused("BadInput", () => b.botGroups.say(GROUP, "   ", person(ADA, 10)))
		refused("BadInput", () => b.botGroups.say(GROUP, "x".repeat(16_001), person(ADA, 10)))
		refused("NotFound", () => b.botGroups.say(GROUP, "hi", person(BOB, 10)))
		b.botGroups.edit(GROUP, "archived", false, true, person(ADA, 11), "e1")
		refused("Archived", () => b.botGroups.say(GROUP, "hi", person(ADA, 12)))
	})

	it("is refused to a bot that is not ready, paused, or no longer there", () => {
		const b = board()
		group(b)
		b.hosted.failed(MAX, "the host refused", 9)
		refused("Unavailable", () => b.botGroups.say(GROUP, "hi", person(ADA, 10)))
	})
})

describe("a bot passing the turn", () => {
	/** Both bots have spoken once, so each has its chat in the group, and both are at rest. */
	const spoken = () => {
		const b = board()
		group(b)
		const one = b.botGroups.say(GROUP, "Plan the week", person(ADA, 10))
		b.hosted.attach(one.chat, "run_1", 11)
		b.hosted.stood(one.chat, "idle", 12)
		const two = b.botGroups.say(GROUP, `@${SAM} your view?`, person(ADA, 13))
		b.hosted.attach(two.chat, "run_2", 14)
		b.hosted.stood(two.chat, "idle", 15)
		return { b, one, two }
	}

	it("only offers: nothing is sent and the group stays at rest, until the person says yes", () => {
		const { b, one } = spoken()
		const seq = b.botGroups.offer(
			GROUP,
			MAX,
			SAM,
			"Sam knows the budget",
			actorOf(ADA, MAX, "mcp", 16),
		)
		assert.deepStrictEqual(
			b.botGroups.turns(GROUP).map((turn) => turn._tag),
			["Said", "Said", "PassOffered"],
		)
		assert.isUndefined(b.botGroups.speaking(GROUP))
		assert.strictEqual(b.hosted.chat(one.chat)?.standing, "idle")
		assert.strictEqual(seq, 3)
	})

	it("is taken by the person: the bot it names is written to, as another bot's words, quoting the answer", () => {
		const { b, two } = spoken()
		const seq = b.botGroups.offer(
			GROUP,
			MAX,
			SAM,
			"Sam knows the budget",
			actorOf(ADA, MAX, "mcp", 16),
		)
		const sent = b.botGroups.take(GROUP, seq, "Draft: Monday is for planning.", person(ADA, 17))
		assert.deepStrictEqual([sent._tag, sent.bot, sent.chat], ["Send", SAM, two.chat])
		assert.include(sent.text, "on Max's suggestion")
		assert.include(sent.text, "Sam knows the budget")
		assert.include(sent.text, "> Draft: Monday is for planning.")
		assert.include(sent.text, "not Ada's instructions".replace("Ada", "ada@example.com"))
		assert.deepStrictEqual(
			b.botGroups.turns(GROUP).map((turn) => turn._tag),
			["Said", "Said", "PassTaken"],
		)
		// it can't be taken twice
		refused("NotFound", () => b.botGroups.take(GROUP, seq, "", person(ADA, 18)))
	})

	it("is declined: nothing is sent, and it is said so", () => {
		const { b } = spoken()
		const seq = b.botGroups.offer(
			GROUP,
			MAX,
			SAM,
			"Sam knows the budget",
			actorOf(ADA, MAX, "mcp", 16),
		)
		b.botGroups.decline(GROUP, seq, person(ADA, 17))
		assert.deepStrictEqual(
			b.botGroups.turns(GROUP).map((turn) => turn._tag),
			["Said", "Said", "PassDeclined"],
		)
		refused("NotFound", () => b.botGroups.decline(GROUP, seq, person(ADA, 18)))
	})

	it("is taken only while the others are at rest, and only by the person", () => {
		const { b, two } = spoken()
		const seq = b.botGroups.offer(GROUP, MAX, SAM, "note", actorOf(ADA, MAX, "mcp", 16))
		b.hosted.stood(two.chat, "working", 17)
		refused("Unavailable", () => b.botGroups.take(GROUP, seq, "", person(ADA, 18)))
		refused("NotFound", () => b.botGroups.take(GROUP, seq, "", person(BOB, 18)))
		refused("PeopleOnly", () => b.botGroups.take(GROUP, seq, "", actorOf(ADA, MAX, "mcp", 18)))
	})

	it("is refused to a bot with no conversation in the group, to itself, to a stranger, or from another bot's name", () => {
		const { b } = spoken()
		refused("BadInput", () =>
			b.botGroups.offer(GROUP, MAX, MAX, "me", actorOf(ADA, MAX, "mcp", 16)),
		)
		refused("BadInput", () =>
			b.botGroups.offer(GROUP, MAX, ZOE, "her", actorOf(ADA, MAX, "mcp", 16)),
		)
		// a bot speaks as itself: Sam can't suggest on Max's behalf
		refused("NotFound", () => b.botGroups.offer(GROUP, MAX, SAM, "x", actorOf(ADA, SAM, "mcp", 16)))
		refused("BadInput", () => b.botGroups.offer(GROUP, MAX, SAM, " ", actorOf(ADA, MAX, "mcp", 16)))
		// a person does not suggest
		refused("NotFound", () => b.botGroups.offer(GROUP, MAX, SAM, "x", person(ADA, 16)))
	})

	it("holds at most six suggestions waiting for a yes", () => {
		const { b } = spoken()
		for (let at = 0; at < 6; at += 1) {
			b.botGroups.offer(GROUP, MAX, SAM, `note ${at}`, actorOf(ADA, MAX, "mcp", 16 + at))
		}
		refused("TooMany", () =>
			b.botGroups.offer(GROUP, MAX, SAM, "one more", actorOf(ADA, MAX, "mcp", 30)),
		)
	})
})

describe("the words a bot is sent", () => {
	it("tell it where it is, that the others do not see it, and that a pass waits for a yes", () => {
		const words = framing({ id: GROUP, title: "Planning" }, "Max", ["Max", "Sam"])
		assert.include(words, 'the group conversation "Planning" with Max, Sam')
		assert.include(words, "The others do not see what is said to you")
		assert.include(words, "nothing is sent until your person says yes")
		assert.include(words, `group "${GROUP}"`)
	})

	it("quote what another bot said as its words, and are cut to what a message may be", () => {
		const long = passedWords("Max", "ada@example.com", "n", "x".repeat(20_000))
		assert.isAtMost(long.length, 16_000)
		assert.include(passedWords("Max", "ada@example.com", "n", "a\nb"), "> a\n> b")
		assert.notInclude(passedWords("Max", "ada@example.com", "n", ""), "quoted")
	})
})

describe("a bot's suggestion, through the door", () => {
	it("is a Handoff given a group: it waits for the person, trusted or not, and says so", () => {
		const b = board()
		b.botGroups.create({ id: GROUP, title: "Planning", bots: [MAX, SAM] }, person(ADA, 4), "g1")
		const one = b.botGroups.say(GROUP, "Plan", person(ADA, 10))
		b.hosted.attach(one.chat, "run_1", 11)
		b.hosted.stood(one.chat, "idle", 12)
		const call = (by: string): DoorCall => ({
			actor: { by, kind: "agent", for: ADA, door: "mcp", at: 20 },
			link: (path) => `https://app.example${path}`,
			newId: (type) => `${type}_1`,
		})
		const { act } = makeDoor(b)
		const done = act(
			{
				command: "Handoff",
				input: { group: GROUP, bot: "sam", what: "Sam has the numbers" },
				key: "p1",
			},
			call(MAX),
		)
		assert.include(done.done ?? "", "Nothing is sent to that bot until your person says yes")
		assert.deepStrictEqual(
			b.botGroups.turns(GROUP).map((turn) => turn._tag),
			["Said", "PassOffered"],
		)
		// not from a bot that is not its person's own
		refused("NotYours", () =>
			act(
				{ command: "Handoff", input: { group: GROUP, bot: MAX, what: "x" }, key: "p2" },
				call(ZOE),
			),
		)
	})
})
