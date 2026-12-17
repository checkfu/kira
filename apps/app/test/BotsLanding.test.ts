import { makeBoard } from "@kira/board/Board"
import type { Board } from "@kira/board/Board"
import { person } from "@kira/board/Values"
import { afterEach, assert, beforeEach, describe, it, vi } from "vitest"
import { Effect } from "effect"
import { Router } from "effect/ui"
import { whereTo } from "../src/bots/Landing.ts"
import { Locator } from "effect/ui/testing"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { appLayer, opened, standInBrowser } from "./boardApp.ts"
import { BEA } from "./world.ts"

// Bots opens into a conversation: the newest of the person's chats and groups, else the first bot
// they have, else Yours, which says how to make one: no bot is made for anyone. Read on the whole app, where the
// landing's address is replaced in the browser's history.

const MAX = `agent_${"d".repeat(32)}`
const SAM = `agent_${"e".repeat(32)}`

/** Bea's board, with her in it, and the clock the seeds' times come from. */
const beas = (): Board => {
	const board = makeBoard(memory())
	board.people.join(BEA, "Bea", person(BEA, 1))
	return board
}

describe("where the landing sends a person", () => {
	it("reads the newest of their chats and groups, else their first bot, else Yours", () => {
		const read = (id: string, updatedAt: number) => ({ id, updatedAt })
		assert.deepStrictEqual(whereTo([read("c1", 5), read("c2", 9)], [], [{ id: "b1" }], []), {
			_tag: "chat",
			id: "c2",
		})
		assert.deepStrictEqual(whereTo([read("c1", 9)], [read("g1", 10)], [{ id: "b1" }], []), {
			_tag: "group",
			id: "g1",
		})
		assert.deepStrictEqual(whereTo([], [], [{ id: "b1" }, { id: "b2" }], [{ id: "b3" }]), {
			_tag: "bot",
			id: "b1",
		})
		// none of their own, and none shared: Yours, which says how to make one
		assert.deepStrictEqual(whereTo([], [], [], []), { _tag: "yours" })
		// a read still on its way: not decided yet
		assert.strictEqual(whereTo([], [], undefined, []), null)
	})
})

describe("the Bots landing", () => {
	beforeEach(standInBrowser)
	afterEach(() => vi.unstubAllGlobals())
	it("lands in the newest chat", async () => {
		const board = beas()
		board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(BEA, 2), null)
		board.hosted.startChat(
			{ id: `chat_${"1".repeat(32)}`, bot: MAX, text: "Older" },
			person(BEA, 5),
		)
		board.hosted.startChat(
			{ id: `chat_${"2".repeat(32)}`, bot: MAX, text: "Newest" },
			person(BEA, 7),
		)
		const history = Router.memoryHistory("/bots")
		await Effect.gen(function* () {
			yield* opened
			assert.strictEqual(history.current().url, "/bots/chats/chat_22222222222222222222222222222222")
		}).pipe(Effect.scoped, Effect.provide(appLayer("/bots", { board, history })), Effect.runPromise)
	})

	it("lands in the group whose lane the newest chat is, never the lane alone", async () => {
		const board = beas()
		board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(BEA, 2), null)
		board.hosted.make({ id: SAM, name: "Sam", emoji: "🦉", instructions: "" }, person(BEA, 3), null)
		board.hosted.startChat(
			{ id: `chat_${"1".repeat(32)}`, bot: MAX, text: "Kept", main: true },
			person(BEA, 5),
		)
		board.botGroups.create(
			{
				id: `group_${"1".repeat(24)}`,
				title: "Planning",
				bots: [MAX, SAM],
				lead: MAX,
				chats: [`chat_${"1".repeat(32)}`],
			},
			person(BEA, 9),
			"k-g1",
		)
		const history = Router.memoryHistory("/bots")
		await Effect.gen(function* () {
			yield* opened
			assert.strictEqual(history.current().url, `/bots/groups/group_${"1".repeat(24)}`)
		}).pipe(Effect.scoped, Effect.provide(appLayer("/bots", { board, history })), Effect.runPromise)
	})

	it("lands in the conversation the person wrote in, though a group was made after", async () => {
		const board = beas()
		for (const [id, name] of [
			[MAX, "Max"],
			[SAM, "Sam"],
		] as const) {
			board.hosted.make({ id, name, emoji: "🦊", instructions: "" }, person(BEA, 2), null)
		}
		board.hosted.startChat(
			{ id: `chat_${"1".repeat(32)}`, bot: MAX, text: "A chat" },
			person(BEA, 5),
		)
		board.botGroups.create(
			{ id: `group_${"1".repeat(24)}`, title: "Planning", bots: [MAX, SAM], lead: MAX },
			person(BEA, 9),
			"k-g1",
		)
		// the person's own word puts the chat last for them; the group's being newer does not
		const history = Router.memoryHistory("/bots")
		await Effect.gen(function* () {
			yield* opened
			assert.strictEqual(history.current().url, `/bots/chats/chat_${"1".repeat(32)}`)
		}).pipe(Effect.scoped, Effect.provide(appLayer("/bots", { board, history })), Effect.runPromise)
	})

	it("lands on the first bot they have, where no conversation has begun", async () => {
		const board = beas()
		board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(BEA, 2), null)
		const history = Router.memoryHistory("/bots")
		await Effect.gen(function* () {
			yield* opened
			assert.strictEqual(history.current().url, `/bots/yours/${MAX}`)
		}).pipe(Effect.scoped, Effect.provide(appLayer("/bots", { board, history })), Effect.runPromise)
	})

	it("with no bot at all goes to Yours, and makes none", async () => {
		const board = beas()
		const history = Router.memoryHistory("/bots")
		await Effect.gen(function* () {
			const page = yield* opened
			assert.strictEqual(history.current().url, "/bots/yours")
			yield* page.expect(Locator.text("You have no bots yet")).toExist()
			assert.deepStrictEqual(board.hosted.of(BEA), [])
		}).pipe(Effect.scoped, Effect.provide(appLayer("/bots", { board, history })), Effect.runPromise)
	})
})
