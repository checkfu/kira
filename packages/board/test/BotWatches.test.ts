import { assert, describe, it } from "vitest"
import { actorOf } from "../src/Bots.ts"
import { makeBoard } from "../src/Board.ts"
import { makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/DoorSchemas.ts"
import { WATCH_AN_HOUR, WATCH_APART, watchChatId } from "../src/BotWatches.ts"
import { isRefused } from "../src/Refused.ts"
import type { RefusalTag } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const MAX = `agent_${"a".repeat(32)}`
const OTHER = `agent_${"b".repeat(32)}`
const WATCH = `watch_${"1".repeat(32)}`
const T0 = Date.UTC(2026, 11, 14, 8, 0)

const refused = (tag: RefusalTag, work: () => void) => {
	try {
		work()
	} catch (error) {
		assert.strictEqual(isRefused(error) ? error.tag : String(error), tag)
		return
	}
	assert.fail(`expected ${tag}`)
}

/** Ada with her bot Max, made on the host; Bob beside her; a channel to talk in. */
const board = () => {
	const b = makeBoard(memory())
	b.people.join(ADA, "Ada", person(ADA, 1))
	b.people.invite(BOB, person(ADA, 1))
	b.people.join(BOB, "Bob", person(BOB, 1))
	b.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(ADA, 2), null)
	b.hosted.made(MAX, { agent: "agent_host_1", vault: "vlt_1", keyDigest: "d1" }, 3)
	b.channels.create({ id: "c1", title: "ops" }, person(ADA, 3), "c1")
	let count = 0
	const say = (body: string, who: ReturnType<typeof person>) => {
		count += 1
		b.messages.post({ id: `m${count}`, homeType: "channel", home: "c1", body }, who, `m${count}`)
		return `m${count}`
	}
	return { b, say }
}
const OUTAGE = { id: WATCH, bot: MAX, prompt: "Look into it and tell me.", phrase: "Outage" }

describe("a bot's watches", () => {
	it("starts a chat when a person's message in a channel says its phrase, in any case", () => {
		const { b, say } = board()
		// said before it was set: nothing of it
		say("An outage last week was fixed.", person(BOB, T0 - 10))
		b.watches.add(OUTAGE, person(ADA, T0))
		assert.isNull(b.watches.due(T0))
		say("Lunch is at noon.", person(BOB, T0 + 1))
		assert.isNull(b.watches.due(T0 + 1))
		const said = say("There is an OUTAGE in billing!", person(BOB, T0 + 2))
		assert.isAtMost(b.watches.due(T0 + 3) ?? Infinity, T0 + 3)
		const [chat = ""] = b.watches.wake(T0 + 3)
		assert.strictEqual(chat, watchChatId(WATCH, T0 + 2))
		// the chat starts with the watch's words, then what was said and by whom, as Kira's telling
		const [waiting] = b.hosted.unstarted(5)
		assert.strictEqual(waiting?.chat.person, ADA)
		assert.strictEqual(waiting?.chat.title, "Look into it and tell me.")
		assert.match(waiting?.first ?? "", /^Look into it and tell me\.\n\nKira here, not your person/u)
		// what it finds is for its person: it posts where everyone reads only if the watch says to
		assert.match(
			waiting?.first ?? "",
			/\n\nWhat you say when you finish is what your person reads in their inbox: answer here, in words, with no tool\. Do not post in a channel or reply to the message unless what you are asked above says to\.$/u,
		)
		assert.include(
			waiting?.first,
			`- ${BOB} in #ops (message ${said}): There is an OUTAGE in billing!`,
		)
		// its person hears the answer, as for a task
		assert.isTrue(b.tasks.listening())
		// once: the same message starts nothing more
		assert.isNull(b.watches.due(T0 + WATCH_APART))
		assert.deepStrictEqual(b.watches.wake(T0 + WATCH_APART), [])
		assert.deepStrictEqual(
			b.watches.of(MAX, ADA).map((each) => [each.runs, each.lastChat]),
			[[1, chat]],
		)
	})

	// a phrase may be 80 characters: as one LIKE pattern it passed the 50 bytes a deployed board takes
	it("is started by a long phrase, said as itself: a % in it is a character, not a wildcard", () => {
		const { b, say } = board()
		const phrase = "the deploy to the eu region failed at 100% of the canary hosts again"
		assert.isAbove(phrase.length, 50)
		b.watches.add({ ...OUTAGE, phrase }, person(ADA, T0))
		say("The deploy to the EU region failed at 1000 of the canary hosts again", person(BOB, T0 + 1))
		assert.isNull(b.watches.due(T0 + 2))
		say(`Heads up: ${phrase.toUpperCase()}.`, person(BOB, T0 + 3))
		assert.isAtMost(b.watches.due(T0 + 4) ?? Infinity, T0 + 4)
		assert.lengthOf(b.watches.wake(T0 + 4), 1)
	})

	it("is not started by what a bot wrote, so it can't feed itself", () => {
		const { b, say } = board()
		b.watches.add(OUTAGE, person(ADA, T0))
		say("Outage report: all clear.", actorOf(ADA, MAX, "mcp", T0 + 1))
		assert.isNull(b.watches.due(T0 + 2))
	})

	it("takes what came within a minute of its last chat together, and twenty chats an hour at most", () => {
		const { b, say } = board()
		b.watches.add(OUTAGE, person(ADA, T0))
		say("outage one", person(BOB, T0 + 1))
		assert.lengthOf(b.watches.wake(T0 + 2), 1)
		say("outage two", person(BOB, T0 + 3))
		say("outage three", person(BOB, T0 + 4))
		// no sooner than a minute after the last chat, and then one chat for both
		assert.strictEqual(b.watches.due(T0 + 5), T0 + 2 + WATCH_APART)
		assert.deepStrictEqual(b.watches.wake(T0 + 5), [])
		assert.lengthOf(b.watches.wake(T0 + 2 + WATCH_APART), 1)
		const first = b.hosted.unstarted(5).at(-1)?.first ?? ""
		assert.include(first, "outage two")
		assert.include(first, "outage three")
		let at = T0 + 2 + WATCH_APART
		for (let n = 2; n < WATCH_AN_HOUR; n += 1) {
			at += WATCH_APART
			say(`outage again ${n}`, person(BOB, at - 1))
			assert.lengthOf(b.watches.wake(at), 1)
		}
		say("outage once more", person(BOB, at + 1))
		assert.strictEqual(b.watches.due(at + WATCH_APART), T0 + 2 + 60 * 60_000)
	})

	it("waits while it or its bot is paused, and what was said while it was paused starts nothing", () => {
		const { b, say } = board()
		b.watches.add(OUTAGE, person(ADA, T0))
		b.watches.pause(WATCH, true, person(ADA, T0 + 1))
		say("outage while paused", person(BOB, T0 + 2))
		assert.isNull(b.watches.due(T0 + 3))
		b.watches.pause(WATCH, false, person(ADA, T0 + 4))
		assert.isNull(b.watches.due(T0 + 5))
		b.bots.set(MAX, "paused", true, person(ADA, T0 + 5))
		say("outage with the bot paused", person(BOB, T0 + 6))
		assert.isNull(b.watches.due(T0 + 7))
	})

	it("is set and stopped by the bot itself at the door, for its person, and whoami lists it", () => {
		const { b } = board()
		const door = makeDoor(b)
		let ids = 0
		const call: DoorCall = {
			actor: actorOf(ADA, MAX, "mcp", T0),
			link: (path) => path,
			newId: (type) => `${type}_01door${"0".repeat(8)}${(ids += 1)}`,
		}
		const added = door.act(
			{ command: "WatchAdd", input: { phrase: "invoice overdue", prompt: "Chase it." } },
			call,
		)
		const [watch] = b.watches.of(MAX, ADA)
		assert.include(added.done, `Set the watch ${watch?.id ?? "none"}`)
		assert.deepStrictEqual(door.whoami(call).watches, [
			{ id: watch?.id, prompt: "Chase it.", phrase: "invoice overdue", paused: false },
		])
		door.act({ command: "WatchRemove", input: { watch: watch?.id } }, call)
		assert.deepStrictEqual(b.watches.of(MAX, ADA), [])
	})

	it("is its person's to set, pause and remove, or the bot's own for them: no one else's", () => {
		const { b } = board()
		refused("NotYours", () => b.watches.add(OUTAGE, person(BOB, T0)))
		refused("PeopleOnly", () => b.watches.add(OUTAGE, actorOf(ADA, OTHER, "mcp", T0)))
		refused("BadInput", () => b.watches.add({ ...OUTAGE, phrase: "a" }, person(ADA, T0)))
		b.watches.add(OUTAGE, person(ADA, T0))
		assert.deepStrictEqual(b.watches.of(MAX, BOB), [])
		refused("NotYours", () => b.watches.pause(WATCH, true, person(BOB, T0)))
		refused("NotYours", () => b.watches.remove(WATCH, person(BOB, T0)))
		b.watches.remove(WATCH, person(ADA, T0 + 1))
		assert.deepStrictEqual(b.watches.of(MAX, ADA), [])
	})
})
