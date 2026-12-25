import { assert, describe, it } from "vitest"
import { makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import { makeBoard } from "../src/Board.ts"
import { actorOf } from "../src/Bots.ts"
import { framing, passedWords, targetsOf } from "../src/BotGroups.ts"
import type { GroupAnswers, GroupSend } from "../src/BotGroups.ts"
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
/** What was said and goes at once: a test that means it to wait reads the answer itself. */
const atOnce = (send: GroupSend) => {
	if (send._tag === "Waits") {
		throw new Error("it waits")
	}
	return send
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

	it("says conversation, not group, in the words a person reads when it is refused", () => {
		const b = board()
		const said = (work: () => void): string => {
			try {
				work()
			} catch (error) {
				return isRefused(error) ? error.message : String(error)
			}
			return ""
		}
		const words = [
			said(() => b.botGroups.create({ id: GROUP, title: "T", bots: [MAX] }, person(ADA, 4), "w1")),
			said(() =>
				b.botGroups.create(
					{ id: GROUP, title: "T", bots: [MAX, SAM], lead: ZOE },
					person(ADA, 4),
					"w2",
				),
			),
		]
		for (const each of words) {
			assert.notStrictEqual(each, "")
			assert.notMatch(each, /\bgroups?\b/iu)
		}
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
		const first = atOnce(b.botGroups.say(GROUP, "Plan the week", person(ADA, 10)))
		assert.deepStrictEqual([first._tag, first.bot, first.text], ["Start", MAX, "Plan the week"])
		const chat = b.hosted.chat(first.chat)
		assert.strictEqual(chat?.bot, MAX)
		assert.strictEqual(chat?.title, "Plan the week")
		const [prompt] = b.hosted.unstarted(5).filter((each) => each.chat.id === first.chat)
		assert.strictEqual(prompt?.first, "Plan the week")
		// what it is told before them says where it is and that the others do not see them
		assert.isUndefined(prompt?.sentWith?.kira)
		assert.include(prompt?.sentWith?.about ?? "", "kira here")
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
		const sent = atOnce(b.botGroups.say(GROUP, `@${MAX} hello`, person(ADA, 10), SAM))
		assert.deepStrictEqual([sent._tag, sent.bot], ["Start", SAM])
		refused("BadInput", () => b.botGroups.say(GROUP, "hi", person(ADA, 11), ZOE))
	})

	it("sends to the bot named with @, in its own chat, and to another's chat nothing", () => {
		const b = board()
		group(b)
		const sent = atOnce(b.botGroups.say(GROUP, `@${SAM} what do you think?`, person(ADA, 10)))
		assert.deepStrictEqual([sent._tag, sent.bot], ["Start", SAM])
		assert.strictEqual(b.botGroups.get(GROUP)?.members.find((m) => m.bot === MAX)?.chat, null)
		assert.strictEqual(b.botGroups.get(GROUP)?.members.find((m) => m.bot === SAM)?.chat, sent.chat)
		// a name that is not in the group is nobody's, as a message naming nobody is
		const here = [{ bot: MAX }, { bot: SAM }]
		assert.deepStrictEqual(targetsOf(`@${ZOE} hi`, here), { _tag: "Default" })
		assert.deepStrictEqual(targetsOf("mail me@everyone.example", here), { _tag: "Default" })
	})

	/** Max has its chat in the group and is at work on the first message. */
	const atWork = () => {
		const b = board()
		group(b)
		const first = atOnce(b.botGroups.say(GROUP, "Plan the week", person(ADA, 10)))
		assert.strictEqual(first._tag, "Start")
		const chat = b.botGroups.get(GROUP)?.members[0]?.chat ?? ""
		b.hosted.attach(chat, "run_1", 12)
		return { b, chat }
	}
	const waiting = (b: ReturnType<typeof board>) =>
		b.botGroups.view(GROUP, person(ADA, 99)).waiting.map((each) => [each.bot, each.text])

	it("numbers the second bot of one name, so that a name says which", () => {
		const b = board()
		const [TWIN, THIRD, NUMBERED] = [bot("d"), bot("e"), bot("f")]
		for (const [id, name] of [
			[TWIN, "max"],
			[THIRD, "Max"],
			[NUMBERED, "Max 2"],
		] as const) {
			b.hosted.make({ id, name, emoji: "🦊", instructions: "Help." }, person(ADA, 2), DOOR)
			b.hosted.made(id, { agent: `agent_${id}`, vault: `vlt_${id}`, keyDigest: `d-${id}` }, 3)
		}
		b.botGroups.create(
			{ id: GROUP, title: "Planning", bots: [MAX, TWIN, NUMBERED, THIRD] },
			person(ADA, 4),
			"g1",
		)
		const names = b.botGroups.list(person(ADA, 5))[0]?.members.map((member) => member.name)
		assert.deepStrictEqual(names, ["Max", "max 3", "Max 2", "Max 4"])
	})

	it("lists what a member said that its person has not read, from the member's own chat", () => {
		const { b, chat } = atWork()
		const unread = () =>
			b.botGroups.list(person(ADA, 99)).flatMap((each) => each.members.map((m) => m.unreadAt))
		// at work and nothing answered yet: nothing to read
		assert.deepStrictEqual(unread(), [null, null])
		b.hosted.stood(chat, "idle", 30)
		assert.deepStrictEqual(unread(), [30, null])
		// opened: it is read
		b.hosted.seen(chat, 30, person(ADA, 31))
		assert.deepStrictEqual(unread(), [null, null])
	})

	it("waits its turn while a bot is starting, answering or resting on its person, and goes once all rest", () => {
		const { b, chat } = atWork()
		assert.strictEqual(b.botGroups.say(GROUP, `@${SAM} and you?`, person(ADA, 13))._tag, "Waits")
		b.hosted.stood(chat, "waiting", 14)
		assert.strictEqual(b.botGroups.say(GROUP, "again", person(ADA, 15))._tag, "Waits")
		assert.deepStrictEqual(waiting(b), [
			[SAM, `@${SAM} and you?`],
			[MAX, "again"],
		])
		// what waits is not yet said
		assert.strictEqual(b.botGroups.turns(GROUP).length, 1)
		assert.deepStrictEqual(b.botGroups.ready(16), [])
		b.hosted.stood(chat, "idle", 17)
		// the oldest goes first, and one at a time: the next waits for its answer
		assert.deepStrictEqual(b.botGroups.ready(18), [GROUP])
		const sent = b.botGroups.claim(GROUP, 18)
		assert.deepStrictEqual([sent?._tag, sent?.bot, sent?.text], ["Start", SAM, `@${SAM} and you?`])
		assert.deepStrictEqual(b.botGroups.ready(19), [])
		assert.deepStrictEqual(waiting(b), [[MAX, "again"]])
		const two = b.botGroups.get(GROUP)?.members[1]?.chat ?? ""
		b.hosted.attach(two, "run_2", 20)
		b.hosted.stood(two, "idle", 21)
		// one written now stands behind the one that waits, though nobody is answering
		assert.strictEqual(b.botGroups.say(GROUP, "third", person(ADA, 22))._tag, "Waits")
		const next = b.botGroups.claim(GROUP, 23)
		assert.deepStrictEqual([next?._tag, next?.bot, next?.text], ["Send", MAX, "again"])
	})

	it("goes to every bot named, in the roster's order, each once the one before it is done", () => {
		const b = board()
		group(b)
		const text = `@${SAM} and @${MAX}, what do you think?`
		assert.strictEqual(b.botGroups.say(GROUP, text, person(ADA, 10))._tag, "Waits")
		assert.deepStrictEqual(waiting(b), [
			[MAX, text],
			[SAM, text],
		])
		const first = b.botGroups.claim(GROUP, 11)
		assert.deepStrictEqual([first?._tag, first?.bot], ["Start", MAX])
		// the first answers: the second is not written to yet
		assert.isUndefined(b.botGroups.claim(GROUP, 12))
		b.hosted.attach(first?.chat ?? "", "run_1", 13)
		b.hosted.stood(first?.chat ?? "", "idle", 14)
		assert.strictEqual(b.botGroups.claim(GROUP, 15)?.bot, SAM)
	})

	it("goes to all for @everyone, chosen or written, but for one that can't answer", () => {
		const b = board()
		group(b)
		b.botGroups.say(GROUP, "@everyone hello", person(ADA, 10))
		b.botGroups.say(GROUP, "again", person(ADA, 11), "everyone")
		assert.deepStrictEqual(
			waiting(b).map(([to]) => to),
			[MAX, SAM, MAX, SAM],
		)
		b.hosted.failed(MAX, "the host refused", 12)
		b.botGroups.say(GROUP, "and you?", person(ADA, 13), "everyone")
		assert.deepStrictEqual(waiting(b).at(-1), [SAM, "and you?"])
		b.hosted.failed(SAM, "the host refused", 14)
		refused("Unavailable", () => b.botGroups.say(GROUP, "hi", person(ADA, 15), "everyone"))
	})

	it("goes to several or to none of them: too many to wait keeps no part of it", () => {
		const { b } = atWork()
		for (let n = 0; n < 7; n += 1) {
			b.botGroups.say(GROUP, `message ${n}`, person(ADA, 13))
		}
		refused("TooMany", () => b.botGroups.say(GROUP, "@everyone", person(ADA, 14)))
		assert.strictEqual(waiting(b).length, 7)
	})

	const answering = (b: ReturnType<typeof board>, to: GroupAnswers) =>
		b.botGroups.edit(GROUP, "answers", "lead", to, person(ADA, 5), `answers-${to}`)

	it("goes to all where the group says everyone answers, and to the one named all the same", () => {
		const b = board()
		group(b)
		answering(b, "everyone")
		b.botGroups.say(GROUP, "Plan the week", person(ADA, 10))
		assert.deepStrictEqual(
			waiting(b).map(([to]) => to),
			[MAX, SAM],
		)
		const c = board()
		group(c)
		answering(c, "everyone")
		assert.strictEqual(atOnce(c.botGroups.say(GROUP, `@${SAM} you`, person(ADA, 10))).bot, SAM)
	})

	it("is kept and heard by nobody where only a bot that is named answers, until it is given to one", () => {
		const b = board()
		group(b)
		answering(b, "mentions")
		b.botGroups.say(GROUP, "Thinking aloud", person(ADA, 10))
		assert.deepStrictEqual(b.botGroups.turns(GROUP), [
			{ _tag: "Unheard", seq: 1, text: "Thinking aloud", at: 10 },
		])
		assert.strictEqual(b.botGroups.list(person(ADA, 11))[0]?.said, "Thinking aloud")
		assert.deepStrictEqual(b.botGroups.ready(11), [])
		refused("BadInput", () => b.botGroups.give(GROUP, 1, ZOE, person(ADA, 12)))
		refused("NotFound", () => b.botGroups.give(GROUP, 1, SAM, person(BOB, 12)))
		b.botGroups.give(GROUP, 1, SAM, person(ADA, 12))
		refused("NotFound", () => b.botGroups.give(GROUP, 1, MAX, person(ADA, 13)))
		assert.deepStrictEqual(waiting(b), [[SAM, "Thinking aloud"]])
		assert.strictEqual(b.botGroups.claim(GROUP, 14)?.bot, SAM)
	})

	it("is kira's to pick for only where the group says so, nobody is named, and two can answer", () => {
		const b = board()
		group(b)
		const picks = (text: string, to?: string) =>
			b.botGroups.candidates(GROUP, text, person(ADA, 10), to)?.map((each) => each.name) ?? null
		assert.isNull(picks("Plan the week"))
		answering(b, "automatic")
		assert.deepStrictEqual(picks("Plan the week"), ["Max", "Sam"])
		assert.isNull(picks(`@${SAM} you`))
		assert.isNull(picks("@everyone"))
		assert.isNull(picks("Plan the week", SAM))
		// not picked for: the lead's
		assert.strictEqual(atOnce(b.botGroups.say(GROUP, "Plan", person(ADA, 10))).bot, MAX)
		b.hosted.failed(SAM, "the host refused", 11)
		assert.isNull(picks("Plan the week"))
	})

	it("tells a bot the group's instructions at the start, and again once when they changed", () => {
		const b = board()
		group(b)
		const instruct = (was: string, to: string) =>
			b.botGroups.edit(GROUP, "instructions", was, to, person(ADA, 5), `say-${to}`)
		instruct("", "Answer in Dutch.")
		const first = atOnce(b.botGroups.say(GROUP, "Plan the week", person(ADA, 10)))
		const [prompt] = b.hosted.unstarted(5)
		assert.include(prompt?.sentWith?.about ?? "", "Answer in Dutch.")
		b.hosted.attach(first.chat, "run_1", 11)
		b.hosted.stood(first.chat, "idle", 12)
		const about = (text: string, at: number) => {
			const sent = atOnce(b.botGroups.say(GROUP, text, person(ADA, at)))
			return sent._tag === "Send" ? sent : assert.fail("it starts a chat")
		}
		assert.isNull(about("and then?", 13).about)
		instruct("Answer in Dutch.", "Answer in French.")
		const told = about("go on", 14)
		assert.include(told.about ?? "", "Answer in French.")
		// one that did not reach it is told again; one that did is not
		assert.include(about("go on", 15).about ?? "", "Answer in French.")
		b.botGroups.told(told.chat, told.instructions)
		assert.isNull(about("go on", 16).about)
		instruct("Answer in French.", "")
		assert.include(about("go on", 17).about ?? "", "no longer holds")
		refused("BadInput", () => instruct("", "x".repeat(2001)))
	})

	it("is sent under one name until it is known to have gone, and waits again when it was turned away", () => {
		const { b, chat } = atWork()
		b.botGroups.say(GROUP, "again", person(ADA, 13))
		b.hosted.stood(chat, "idle", 17)
		const one = b.botGroups.claim(GROUP, 18)
		const same = b.botGroups.claim(GROUP, 19)
		assert.strictEqual(one?._tag === "Send" ? one.once : "", `kira-group-${GROUP}-3`)
		assert.deepStrictEqual(same, one)
		// on its way, it can't be taken back; turned away, it can
		refused("NotFound", () => b.botGroups.takeBack(GROUP, 3, person(ADA, 20)))
		b.botGroups.turnedAway(GROUP, 3)
		assert.strictEqual(b.botGroups.takeBack(GROUP, 3, person(ADA, 21)), "again")
		assert.deepStrictEqual(waiting(b), [])
		b.botGroups.say(GROUP, "once more", person(ADA, 22))
		assert.strictEqual(b.botGroups.turns(GROUP).length, 2)
	})

	it("becomes a turn when it has gone, at the time it went", () => {
		const { b, chat } = atWork()
		b.botGroups.say(GROUP, "again", person(ADA, 13))
		b.hosted.stood(chat, "idle", 17)
		b.botGroups.claim(GROUP, 18)
		b.botGroups.gone(GROUP, 3)
		assert.deepStrictEqual(b.botGroups.turns(GROUP).at(-1), {
			_tag: "Said",
			seq: 3,
			bot: MAX,
			text: "again",
			at: 18,
			picked: false,
		})
		assert.deepStrictEqual(waiting(b), [])
	})

	it("holds eight at most, its person's alone to take back, and none while its bot can't answer", () => {
		const { b, chat } = atWork()
		for (let n = 0; n < 8; n += 1) {
			b.botGroups.say(GROUP, `message ${n}`, person(ADA, 13))
		}
		refused("TooMany", () => b.botGroups.say(GROUP, "one more", person(ADA, 14)))
		refused("NotFound", () => b.botGroups.takeBack(GROUP, 2, person(BOB, 15)))
		b.hosted.stood(chat, "idle", 17)
		b.hosted.failed(MAX, "the host refused", 18)
		assert.deepStrictEqual(b.botGroups.ready(19), [])
		assert.isUndefined(b.botGroups.claim(GROUP, 19))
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
		const one = atOnce(b.botGroups.say(GROUP, "Plan the week", person(ADA, 10)))
		b.hosted.attach(one.chat, "run_1", 11)
		b.hosted.stood(one.chat, "idle", 12)
		const two = atOnce(b.botGroups.say(GROUP, `@${SAM} your view?`, person(ADA, 13)))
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

	it("is offered once when the bot sends the same call again with its key", () => {
		const { b } = spoken()
		const door = makeDoor(b, true)
		const hand = () =>
			door.act(
				{
					command: "Handoff",
					input: { bot: SAM, what: "Sam knows the budget", group: GROUP },
					key: "h1",
				},
				{
					actor: actorOf(ADA, MAX, "mcp", 16),
					link: (path) => path,
					newId: (type) => `${type}_01door1`,
				},
			).done
		assert.include(hand(), "Suggested it")
		assert.include(hand(), "ran before")
		assert.deepStrictEqual(
			b.botGroups.turns(GROUP).map((turn) => turn._tag),
			["Said", "Said", "PassOffered"],
		)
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
		const sent = atOnce(
			b.botGroups.take(GROUP, seq, "Draft: Monday is for planning.", person(ADA, 17)),
		)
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
	it("tell it where it is, that it is told what was said there, and that a pass waits for a yes", () => {
		const words = framing({ id: GROUP, title: "Planning" }, "Max", ["Max", "Sam"])
		assert.include(words, 'the group conversation "Planning" with Max, Sam')
		assert.include(words, "kira first tells you what was said in the group since you last spoke")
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
		const one = atOnce(b.botGroups.say(GROUP, "Plan", person(ADA, 10)))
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
