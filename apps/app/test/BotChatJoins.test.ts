import { makeBoard } from "@kira/board/Board"
import type { Board } from "@kira/board/Board"
import { person } from "@kira/board/Values"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { Router } from "effect/ui"
import { Effect } from "effect"
import { HtmlLocator } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { beforeEach, assert, describe, it } from "vitest"
import { appLayer, opened, standInBrowser } from "./boardApp.ts"
import { BEA } from "./world.ts"

// SEEN in a browser: a bot added to a one-bot conversation turned the page into the group's, but
// the chat's page stopped on the way there — the command's answer was run as a message. The move
// is held here as the browser drove it: a chat of the person's own, Add a bot, and the group made
// of it with the chat kept as the first member's own.

const MAX = `agent_${"d".repeat(32)}`
const KIRA = `agent_${"e".repeat(32)}`
const CHAT = `chat_${"1".repeat(32)}`

/** Bea's board: her two bots, and her main chat with Max. */
const beas = (): Board => {
	const board = makeBoard(memory())
	board.people.join(BEA, "Bea", person(BEA, 1))
	for (const [id, name] of [
		[MAX, "Max"],
		[KIRA, "kira"],
	] as const) {
		board.hosted.make({ id, name, emoji: "🦊", instructions: "" }, person(BEA, 3), null)
		board.hosted.made(id, { agent: `a${name}`, vault: `v${name}`, keyDigest: `k${name}` }, 4)
	}
	board.hosted.startChat({ id: CHAT, bot: MAX, text: "What is stuck?", main: true }, person(BEA, 5))
	return board
}

describe("a bot joins a one-bot conversation", () => {
	beforeEach(standInBrowser)

	it("makes the group of it with the chat kept, and the page stays up", async () => {
		const board = beas()
		const history = Router.memoryHistory(`/bots/chats/${CHAT}`)
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.click(HtmlLocator.role("button", { name: "More about this conversation" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Add a bot" }))
			yield* page.click(HtmlLocator.role("button", { name: /Add kira/u }))
			// the group's page says what the conversation is; the chat stays Max's own in it
			yield* page.expect(Locator.text("Max and kira")).toExist()
			const groups = board.botGroups.list(person(BEA, 6))
			assert.strictEqual(groups.length, 1)
			assert.deepStrictEqual(
				groups[0]?.members.map((member) => [member.bot, member.chat]),
				[
					[MAX, CHAT],
					[KIRA, null],
				],
			)
		}).pipe(
			Effect.scoped,
			Effect.provide(appLayer(`/bots/chats/${CHAT}`, { board, history })),
			Effect.runPromise,
		)
	})

	it("says so when there is no other bot to add, and what to do", async () => {
		const board = makeBoard(memory())
		board.people.join(BEA, "Bea", person(BEA, 1))
		board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(BEA, 3), null)
		board.hosted.made(MAX, { agent: "aMax", vault: "vMax", keyDigest: "kMax" }, 4)
		board.hosted.startChat(
			{ id: CHAT, bot: MAX, text: "What is stuck?", main: true },
			person(BEA, 5),
		)
		const history = Router.memoryHistory(`/bots/chats/${CHAT}`)
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.click(HtmlLocator.role("button", { name: "More about this conversation" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Add a bot" }))
			yield* page
				.expect(Locator.text("No other bot of yours is free to join. Make another bot first."))
				.toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide(appLayer(`/bots/chats/${CHAT}`, { board, history })),
			Effect.runPromise,
		)
	})
})
