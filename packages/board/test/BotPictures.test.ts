import { assert, describe, it } from "vitest"
import { actorOf } from "../src/Bots.ts"
import { makeBoard } from "../src/Board.ts"
import { monthOf } from "../src/BotBudgets.ts"
import { pictureSaid } from "../src/BotPictures.ts"
import { makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/DoorSchemas.ts"
import { PICTURES_A_DAY } from "../src/Pictures.ts"
import { isRefused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// The pictures a bot asks for: only with a key, never past its monthly limit, each paid for once, and
// what it may have cost counted until it is known.

const ADA = "ada@example.com"
const MAX = `agent_${"a".repeat(32)}`
const HOST = "agent_host"
const CHAT = "chat_00000001"
const DAY = Date.UTC(2026, 11, 14, 8)
const MINUTE = 60_000

const world = (keyed = true) => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(ADA, 2), null)
	board.hosted.made(MAX, { agent: HOST, vault: "vlt", keyDigest: "d" }, 3)
	board.hosted.startChat({ id: CHAT, bot: MAX, text: "Draw the harbour" }, person(ADA, 4))
	board.hosted.attach(CHAT, "run_1", 5)
	board.hosted.edit(MAX, { pictures: true }, person(ADA, 5))
	if (keyed) {
		board.sealed.keep("picture_key", "sealed", 6)
	}
	const door = makeDoor(board, true)
	const callOf = (at: number): DoorCall => ({
		actor: actorOf(ADA, MAX, "mcp", at),
		link: (path) => path,
		newId: (type) => `${type}_${at}`,
	})
	const ask = (key: string | undefined, at = DAY, input: Record<string, string> = {}) =>
		door.act(
			{ command: "PictureMake", input: { name: "Harbour", prompt: "A harbour", ...input }, key },
			callOf(at),
		)
	/** Asked for, and the id it has. */
	const asked = (key: string, at = DAY) => ask(key, at).picture ?? ""
	const limited = (limit: number, spent: number) => {
		board.hosted.edit(MAX, { limit }, person(ADA, DAY))
		board.botBudgets.kept({ bot: MAX, agent: HOST }, { budget: "bdg", limit, spent }, DAY)
	}
	const spent = (at = DAY) => {
		const stands = board.botBudgets.standing(MAX, at)
		return "spent" in stands ? stands.spent : null
	}
	/** The bot's call after it read words from outside. */
	const marked = (): DoorCall => {
		const call = callOf(DAY)
		return { ...call, actor: { ...call.actor, outside: true } }
	}
	return { board, door, ask, asked, limited, spent, marked }
}

const ASK = {
	command: "PictureMake",
	input: { name: "Harbour", prompt: "A harbour" },
	key: "held",
} as const

const refusedAs = (work: () => void): string => {
	try {
		work()
		return "ran"
	} catch (error) {
		return isRefused(error) ? error.tag : String(error)
	}
}

describe("a picture a bot asks for", () => {
	it("is refused without a key of its own to be told apart by, and nothing is asked for", () => {
		const { board, ask } = world()
		assert.strictEqual(
			refusedAs(() => ask(undefined)),
			"BadInput",
		)
		assert.deepStrictEqual(board.pictures.wanted(), [])
	})

	it("is refused where the workspace has no key to pay with, or where its person has not turned pictures on", () => {
		assert.strictEqual(
			refusedAs(() => world(false).ask("a")),
			"NotAllowedHere",
		)
		const { board, ask } = world()
		board.hosted.edit(MAX, { pictures: false }, person(ADA, DAY))
		assert.strictEqual(
			refusedAs(() => ask("a")),
			"NotAllowedHere",
		)
		assert.deepStrictEqual(board.pictures.wanted(), [])
	})

	it("is one picture however often its key comes, and is asked of the service once", () => {
		const { board, asked, ask } = world()
		const id = asked("a")
		assert.strictEqual(asked("a", DAY + 1), id)
		assert.strictEqual(
			refusedAs(() => ask("a", DAY, { prompt: "Something else" })),
			"IdTaken",
		)
		assert.strictEqual(
			refusedAs(() => ask("a", DAY, { quality: "high" })),
			"IdTaken",
		)
		assert.deepStrictEqual(board.pictures.wanted(), [id])
		assert.strictEqual(board.pictures.begin(id, DAY)?.id, id)
		assert.isUndefined(board.pictures.begin(id, DAY))
		assert.deepStrictEqual(board.pictures.wanted(), [])
	})

	it("starts off for a bot, and is its person's alone to turn on, with a line of history", () => {
		const { board } = world()
		const other = `agent_${"b".repeat(32)}`
		board.hosted.make(
			{ id: other, name: "Owl", emoji: "🦉", instructions: "" },
			person(ADA, 6),
			null,
		)
		assert.isFalse(board.hosted.get(other)?.pictures)
		assert.strictEqual(
			refusedAs(() =>
				board.hosted.edit(other, { pictures: true }, actorOf(ADA, other, "mcp", DAY)),
			),
			"PeopleOnly",
		)
		board.hosted.edit(other, { pictures: true }, person(ADA, DAY))
		assert.isTrue(board.hosted.get(other)?.pictures)
		const line = board.line(board.lastLine())
		assert.deepInclude(line, { type: "hosted_bot", field: "pictures", was: 0, now: 1 })
		board.undo(line?.seq ?? 0, person(ADA, DAY + 1), "u")
		assert.isFalse(board.hosted.get(other)?.pictures)
	})

	it("waits for its person's yes where its words may be from outside, and is made once after it", () => {
		const { board, ask, door, marked } = world()
		const waits = () => door.act(ASK, marked())
		assert.strictEqual(refusedAs(waits), "NeedsApproval")
		assert.strictEqual(refusedAs(waits), "NeedsApproval")
		assert.deepStrictEqual(board.pictures.wanted(), [])
		const [card, more] = board.approvals.open(DAY)
		assert.isUndefined(more)
		assert.include(card?.shown ?? "", "$0.09 is set aside")
		assert.include(card?.shown ?? "", "A harbour")
		assert.include(card?.shown ?? "", "Name: Harbour.png\nShape: square\nQuality: medium")
		door.answer(card?.id ?? "", true, person(ADA, DAY + 1))
		const wanted = board.pictures.wanted()
		assert.strictEqual(wanted.length, 1)
		// sent again, it is the one asked for, and nobody is asked about it again
		assert.strictEqual(door.act(ASK, marked()).picture, wanted[0])
		// one it may not ask for is refused at once
		board.hosted.edit(MAX, { pictures: false }, person(ADA, DAY + 2))
		assert.strictEqual(
			refusedAs(() => ask("other", DAY, { prompt: "Another" })),
			"NotAllowedHere",
		)
		assert.strictEqual(board.approvals.open(DAY + 2).length, 0)
	})

	it("waits as the gate marks its bot: one read from outside today, or one its person doesn't trust", () => {
		const cases: ReadonlyArray<
			readonly [how: string, sets: (board: ReturnType<typeof makeBoard>) => void]
		> = [
			["ran", () => undefined],
			["NeedsApproval", (board) => board.bots.mark(MAX, DAY, "a page from outside")],
			["NeedsApproval", (board) => board.hosted.edit(MAX, { mode: "careful" }, person(ADA, DAY))],
		]
		for (const [how, sets] of cases) {
			const { board, door, marked } = world()
			sets(board)
			const actor = board.bots.admit(ADA, MAX, "mcp", DAY + 1)
			assert.strictEqual(
				refusedAs(() => door.act(ASK, { ...marked(), actor })),
				how,
			)
		}
	})

	it("counts the most it can cost until what it did cost is known, and nothing once refused", () => {
		const { board, asked, limited, spent } = world()
		limited(1_000_000, 200_000)
		const id = asked("a")
		// the picture at its most, and nine letters at a token each
		assert.strictEqual(spent(), 200_000 + 90_000 + 9 * 5)
		board.pictures.begin(id, DAY)
		board.pictures.made(id, { blob: "pictures/1", size: 9, micros: 43_000 })
		assert.strictEqual(spent(), 243_000)
		assert.deepStrictEqual(board.costs.of(CHAT), { _tag: "Known", micros: 43_000 })
		assert.deepStrictEqual(board.costs.ofBot(MAX, monthOf(DAY).from), {
			_tag: "Known",
			micros: 43_000,
		})
		const other = asked("b")
		board.pictures.begin(other, DAY)
		board.pictures.refused(other, "No.")
		assert.strictEqual(spent(), 243_000)
		// and a new month begins with none of it
		assert.strictEqual(spent(monthOf(DAY).to), 0)
	})

	it("is taken off what the agent service lets its bot spend, until the month ends", () => {
		const { board, asked, limited } = world()
		limited(1_000_000, 200_000)
		const untold = (at = DAY) => board.botBudgets.untold(at, 9)
		/** the service told what it is to be, and saying what is spent in models */
		const told = (at = DAY, unpriced = false) => {
			for (const { bot, agent, limit, less } of untold(at)) {
				board.botBudgets.kept(
					{ bot, agent },
					{ budget: "bdg", limit, less, spent: 200_000, unpriced },
					at,
				)
			}
		}
		assert.deepStrictEqual(untold(), [])
		const most = 90_000 + 9 * 5
		const id = asked("a")
		assert.deepInclude(untold()[0], { limit: 1_000_000 - most, less: most, budget: "bdg" })
		told()
		assert.deepStrictEqual(untold(), [])
		// the limit is still the one its person set
		assert.deepInclude(board.botBudgets.standing(MAX, DAY), {
			_tag: "Within",
			limit: 1_000_000,
			spent: 200_000 + most,
		})
		board.pictures.begin(id, DAY)
		board.pictures.made(id, { blob: "pictures/1", size: 9, micros: 43_000 })
		assert.deepInclude(untold()[0], { limit: 957_000, less: 43_000 })
		told()
		assert.isTrue(board.botBudgets.anyLess())
		// a reading changes nothing of what was told
		board.botBudgets.kept(
			{ bot: MAX, agent: HOST },
			{ budget: "bdg", limit: 957_000, spent: 957_000 },
			DAY,
		)
		assert.deepInclude(board.botBudgets.standing(MAX, DAY), { _tag: "Reached", limit: 1_000_000 })
		assert.deepStrictEqual(untold(), [])
		assert.deepInclude(untold(monthOf(DAY).to)[0], { limit: 1_000_000, less: 0 })
	})

	it("that came to less lets go no bot stopped for a request with no price", () => {
		const { board, asked, limited } = world()
		limited(1_000_000, 0)
		const id = asked("a")
		const [due] = board.botBudgets.untold(DAY, 9)
		board.botBudgets.kept(
			{ bot: MAX, agent: HOST },
			{ budget: "bdg", limit: due?.limit ?? 0, less: due?.less ?? 0, spent: 5, unpriced: true },
			DAY,
		)
		board.pictures.begin(id, DAY)
		board.pictures.refused(id, "No.")
		assert.deepStrictEqual(board.botBudgets.untold(DAY, 9), [])
		board.hosted.edit(MAX, { limit: 2_000_000 }, person(ADA, DAY))
		assert.deepInclude(board.botBudgets.untold(DAY, 9)[0], { limit: 2_000_000, less: 0 })
	})

	it("is refused where it could pass the monthly limit, and pictures alone can reach it", () => {
		const { board, ask, asked, limited } = world()
		limited(150_000, 0)
		const id = asked("a")
		assert.strictEqual(
			refusedAs(() => ask("b", DAY, { prompt: "Another" })),
			"TooMany",
		)
		board.pictures.begin(id, DAY)
		board.pictures.made(id, { blob: "pictures/1", size: 9, micros: 150_000 })
		assert.isTrue(board.botBudgets.stopped(MAX, DAY))
		assert.isTrue(board.botBudgets.anyStopped(DAY))
		assert.isFalse(board.botBudgets.stopped(MAX, monthOf(DAY).to))
	})

	it("is the one being made where the same words come again under another key", () => {
		const { board, asked } = world()
		const id = asked("a")
		assert.strictEqual(asked("b"), id)
		board.pictures.begin(id, DAY)
		assert.strictEqual(asked("c"), id)
		board.pictures.made(id, { blob: "pictures/1", size: 9, micros: 1 })
		assert.notStrictEqual(asked("d"), id)
	})

	it("is refused past so many in a day, by a bot with no limit too", () => {
		const { ask } = world()
		for (let each = 0; each < PICTURES_A_DAY; each++) {
			ask(`k${each}`, DAY, { prompt: `Harbour ${each}` })
		}
		assert.strictEqual(
			refusedAs(() => ask("over", DAY, { prompt: "One more" })),
			"TooMany",
		)
		assert.strictEqual(
			refusedAs(() => ask("tomorrow", DAY + 86_400_000, { prompt: "One more" })),
			"ran",
		)
	})

	it("is never asked for again where its answer was lost, and stays counted as the most it can cost", () => {
		const { board, asked, limited, spent } = world()
		limited(1_000_000, 0)
		const id = asked("a")
		assert.strictEqual(board.pictures.nextDue(DAY), DAY)
		board.pictures.begin(id, DAY)
		assert.strictEqual(board.pictures.nextDue(DAY), DAY + 10 * MINUTE)
		board.pictures.giveUp(DAY + 9 * MINUTE)
		assert.strictEqual(board.pictures.get(id)?.state, "making")
		board.pictures.giveUp(DAY + 10 * MINUTE)
		assert.strictEqual(board.pictures.get(id)?.state, "unsure")
		assert.isNull(board.pictures.nextDue(DAY + 10 * MINUTE))
		assert.deepStrictEqual(board.pictures.wanted(), [])
		assert.strictEqual(spent(), 90_000 + 9 * 5)
		const told = board.pictures.get(id)
		assert.include(told === undefined ? "" : pictureSaid(told), "$0.09 is counted")
	})

	it("is a file of its conversation alone, and what it cost is counted", () => {
		const { board, asked } = world()
		const id = asked("a")
		board.pictures.begin(id, DAY)
		assert.deepStrictEqual(board.pictures.of(CHAT), [])
		board.pictures.made(id, { blob: "pictures/1", size: 9, micros: 43_000 })
		assert.deepStrictEqual(
			board.pictures.of(CHAT).map(({ name, made }) => ({ name, micros: made.micros })),
			[{ name: "Harbour.png", micros: 43_000 }],
		)
		assert.deepStrictEqual(board.pictures.bytesOf(CHAT, id), {
			blob: "pictures/1",
			name: "Harbour.png",
		})
		assert.isUndefined(board.pictures.bytesOf("chat_00000002", id))
		assert.deepStrictEqual(board.costs.ofBot(MAX, monthOf(DAY).from), {
			_tag: "Known",
			micros: 43_000,
		})
	})

	it("stays in its conversation, which nobody deletes, once its bot is deleted for good", () => {
		const { board, asked } = world()
		const id = asked("a")
		board.pictures.begin(id, DAY)
		board.pictures.made(id, { blob: "pictures/1", size: 9, micros: 43_000 })
		board.disconnectBot(MAX, person(ADA, DAY + 1))
		board.deleteBot(MAX, person(ADA, DAY + 2))
		assert.strictEqual(
			refusedAs(() => board.code.purge(CHAT, person(ADA, DAY + 3), "purge")),
			"NotFound",
		)
		assert.strictEqual(board.pictures.bytesOf(CHAT, id)?.blob, "pictures/1")
		assert.deepStrictEqual(board.files.sweep(DAY + 4), [])
	})
})
