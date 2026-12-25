import { makeBoard } from "@kira/board/Board"
import { appliedOf } from "@kira/board/HostedBots"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { chatNotes } from "../src/ChatNotes.ts"
import { sendNext } from "../src/CodeWaitingSend.ts"
import type { Told } from "../src/ToldWith.ts"
import { TOLD, toldWith } from "../src/ToldWith.ts"

// What a bot's conversation has not heard yet (its changed instructions and tools, the emoji on its
// answers) reaches it as a note of kira's with the next message, once.

const ADA = "ada@example.com"
const MAX = `agent_${"a".repeat(32)}`
const CHAT = "chat_00000001"

const start = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.hosted.make(
		{ id: MAX, name: "Max", emoji: "🦊", instructions: "Be kind." },
		person(ADA, 2),
		null,
	)
	board.hosted.made(MAX, { agent: "agent_host", vault: "vlt", keyDigest: "d" }, 3)
	board.hosted.heard(MAX, 10, appliedOf([], null, "Be kind."))
	board.hosted.startChat({ id: CHAT, bot: MAX, text: "Hello", main: true }, person(ADA, 11))
	board.hosted.attach(CHAT, "sesn_1", 12)
	board.hosted.stood(CHAT, "idle", 13)
	return board
}

describe("what a conversation is told with the next message", () => {
	it("goes with the next message that waited for it, once, as kira's and not as the person's", () =>
		Effect.gen(function* () {
			const board = start()
			board.hosted.edit(MAX, { instructions: "Plan my week." }, person(ADA, 20))
			board.hosted.heard(MAX, 21, appliedOf([], null, "Plan my week."))
			board.codeWaiting.add({ id: "w1", session: CHAT, text: "What is due?" }, person(ADA, 22))
			board.codeWaiting.add({ id: "w2", session: CHAT, text: "And then?" }, person(ADA, 23))
			const sent: Array<{ text: string; told: string | null }> = []
			const host = {
				message: (
					_run: string,
					text: string,
					_pictures: ReadonlyArray<unknown> = [],
					_once?: string,
					_mode?: unknown,
					_withIt?: unknown,
					notes?: ReadonlyArray<Told>,
				) =>
					Effect.sync(() => {
						sent.push({ text, told: toldWith(notes ?? [], 8000) })
						return "asked" as const
					}),
			}
			assert.strictEqual(yield* sendNext(board, host, CHAT, "sesn_1", 30), "sent")
			board.hosted.stood(CHAT, "idle", 31)
			assert.strictEqual(yield* sendNext(board, host, CHAT, "sesn_1", 32), "sent")
			assert.strictEqual(sent[0]?.text, "What is due?")
			assert.isTrue(sent[0]?.told?.startsWith(TOLD) === true)
			assert.include(sent[0]?.told ?? "", "> Plan my week.")
			// said once: the next goes with nothing
			assert.strictEqual(sent[1]?.told, null)
			assert.isNull(board.hosted.instructionsToTell(CHAT))
		}).pipe(Effect.runPromise))

	it("tells the notes a message is about beside it, once, as quotes under their paths", () =>
		Effect.gen(function* () {
			const board = start()
			board.botNotes.save(MAX, "acme.md", "Acme pays late.\nAsk Jo.", "", person(ADA, 20))
			board.codeWaiting.add({ id: "w1", session: CHAT, text: "Write to Acme" }, person(ADA, 22))
			board.codeWaiting.add({ id: "w2", session: CHAT, text: "Acme again" }, person(ADA, 23))
			const sent: Array<string | null> = []
			const host = {
				message: (
					_run: string,
					_text: string,
					_pictures: ReadonlyArray<unknown> = [],
					_once?: string,
					_mode?: unknown,
					_withIt?: unknown,
					notes?: ReadonlyArray<Told>,
				) =>
					Effect.sync(() => {
						sent.push(toldWith(notes ?? [], 8000))
						return "asked" as const
					}),
			}
			assert.strictEqual(yield* sendNext(board, host, CHAT, "sesn_1", 30), "sent")
			board.hosted.stood(CHAT, "idle", 31)
			assert.strictEqual(yield* sendNext(board, host, CHAT, "sesn_1", 32), "sent")
			assert.include(sent[0] ?? "", "acme.md:\n> Acme pays late.\n> Ask Jo.")
			assert.strictEqual(sent[1], null)
		}).pipe(Effect.runPromise))

	it("tells once of the notes its person changed or dropped, and not twice where a message is about one", () => {
		const board = start()
		const max = { by: MAX, kind: "agent", for: ADA, door: "mcp", at: 20 } as const
		board.botNotes.remember("acme.md", "Acme pays late.", max)
		board.botNotes.remember("tea.md", "Ada likes tea.", max)
		const said = (at: number) => {
			const { notes, told } = chatNotes(board, CHAT, "Write to Acme", at)
			told()
			return toldWith(notes, 8000)
		}
		assert.include(said(21) ?? "", "acme.md:\n> Acme pays late.")
		const read = board.botNotes.get(MAX, ADA, "acme.md")
		board.botNotes.save(MAX, "acme.md", "Acme pays on time.", read?.base ?? "", person(ADA, 22))
		board.botNotes.drop(MAX, "tea.md", person(ADA, 23))
		const words = said(24) ?? ""
		assert.include(words, "tea.md: dropped.")
		assert.include(words, "acme.md says now:\n> Acme pays on time.")
		assert.notInclude(words, "Notes kept before")
		assert.notInclude(words, "Ada likes tea")
		assert.isNull(said(25))
	})

	it("names a changed note alone where there is no room for its words", () => {
		const long = { path: "long.md", text: "x".repeat(800) }
		const words = toldWith([{ _tag: "NotesChanged", notes: [long] }], 900) ?? ""
		assert.include(words, "long.md: changed. Recall reads it.")
	})

	it("says in words that they are taken away, and cuts what is too long to the room there is", () => {
		assert.include(
			toldWith([{ _tag: "InstructionsChanged", text: "  " }], 8000) ?? "",
			"you have none now",
		)
		const long = toldWith([{ _tag: "InstructionsChanged", text: "x".repeat(20_000) }], 3000) ?? ""
		assert.isBelow(long.length, 3001)
		assert.include(long, "the rest is left out")
	})

	it("tells the tools of its bot's connected apps with the next message that waited, once, by full name", () =>
		Effect.gen(function* () {
			const board = start()
			board.hosted.toolsHeld(MAX, ["mcp__app_a__search", "mcp__app_a__send"])
			board.codeWaiting.add({ id: "w1", session: CHAT, text: "Look it up" }, person(ADA, 22))
			board.codeWaiting.add({ id: "w2", session: CHAT, text: "And then?" }, person(ADA, 23))
			const sent: Array<string | null> = []
			const host = {
				message: (
					_run: string,
					_text: string,
					_pictures: ReadonlyArray<unknown> = [],
					_once?: string,
					_mode?: unknown,
					_withIt?: unknown,
					notes?: ReadonlyArray<Told>,
				) =>
					Effect.sync(() => {
						sent.push(toldWith(notes ?? [], 8000))
						return "asked" as const
					}),
			}
			assert.strictEqual(yield* sendNext(board, host, CHAT, "sesn_1", 30), "sent")
			board.hosted.stood(CHAT, "idle", 31)
			assert.strictEqual(yield* sendNext(board, host, CHAT, "sesn_1", 32), "sent")
			assert.include(sent[0] ?? "", "tool search")
			assert.include(sent[0] ?? "", "mcp__app_a__search")
			assert.include(sent[0] ?? "", "mcp__app_a__send")
			assert.strictEqual(sent[1], null)
		}).pipe(Effect.runPromise))

	it("says in words that the apps are gone, and what it can no longer use", () => {
		const gone = toldWith([{ _tag: "ToolsChanged", tools: [] }], 8000) ?? ""
		assert.include(gone, "no longer")
		assert.notInclude(gone, "mcp__")
	})

	it("tells of the emoji its person put on its answers with the next message, once, and sends none for them", () =>
		Effect.gen(function* () {
			const board = start()
			const mark = { chat: CHAT, turn: "t1", emoji: "👍", on: true, said: "It is on Tuesday" }
			board.botReactions.set(mark, person(ADA, 20))
			board.botReactions.set({ ...mark, emoji: "👀" }, person(ADA, 21))
			const sent: Array<string | null> = []
			const host = {
				message: (
					_run: string,
					_text: string,
					_pictures: ReadonlyArray<unknown> = [],
					_once?: string,
					_mode?: unknown,
					_withIt?: unknown,
					notes?: ReadonlyArray<Told>,
				) =>
					Effect.sync(() => {
						sent.push(toldWith(notes ?? [], 8000))
						return "asked" as const
					}),
			}
			// nothing waits: a mark alone is no message
			assert.strictEqual(yield* sendNext(board, host, CHAT, "sesn_1", 25), "none")
			board.codeWaiting.add({ id: "w1", session: CHAT, text: "Good" }, person(ADA, 26))
			board.codeWaiting.add({ id: "w2", session: CHAT, text: "And then?" }, person(ADA, 27))
			assert.strictEqual(yield* sendNext(board, host, CHAT, "sesn_1", 30), "sent")
			board.hosted.stood(CHAT, "idle", 31)
			assert.strictEqual(yield* sendNext(board, host, CHAT, "sesn_1", 32), "sent")
			assert.include(sent[0] ?? "", '👍 on the answer that begins "It is on Tuesday"')
			assert.include(sent[0] ?? "", "👀 on the answer")
			assert.strictEqual(sent[1], null)
		}).pipe(Effect.runPromise))
})
