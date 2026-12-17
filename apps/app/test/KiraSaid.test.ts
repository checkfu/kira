import { CARRY_ON } from "@kira/board/CarryOn"
import type { CodeEvent } from "@kira/board/CodeFeed"
import { runMessage } from "@kira/board/ConversationRuns"
import { KIRA_NOTES, noteOf } from "@kira/board/SentWith"
import { assert, describe, it } from "vitest"
import { saidBy, turnsOf } from "../src/CodeRun.ts"
import { conversationText } from "../src/bots/Export.ts"
import { firstAsked } from "../src/CodeCarryOn.ts"
import { openedLabel, openedBy } from "../src/KiraSaid.ts"
import { sentAs } from "../src/SentFiles.ts"

// A message Kira wrote by itself opens its turn as Kira's, by the note it carried.

const event = (
	seq: number,
	type: string,
	text: string,
	more: Partial<CodeEvent> = {},
): CodeEvent => ({
	seq,
	id: `e${seq}`,
	type,
	at: `2026-01-01T09:3${seq}:00Z`,
	text,
	tool: null,
	toolId: null,
	kind: null,
	isError: false,
	tokens: 0,
	...more,
})

describe("a message kira wrote by itself", () => {
	for (const kind of KIRA_NOTES.filter((each) => each !== "about")) {
		it(`opens its turn as kira's, with its words to open: ${kind}`, () => {
			const turns = turnsOf(
				[
					event(1, "user.message", "Hand it on"),
					event(2, "session.status_idle", "end_turn"),
					event(3, "user.message", "kira's own words", { kira: noteOf(kind, "The line") }),
					event(4, "agent.message", "Done."),
				],
				null,
			)
			assert.deepStrictEqual(
				turns.map((turn) => openedBy(turn)),
				[
					{ _tag: "Person", words: "Hand it on" },
					{ _tag: "Kira", line: "The line", words: "kira's own words" },
				],
			)
		})
	}

	it("is told by its note and never by its words", () => {
		const words = "kira here, not Bea: Owl has stopped."
		assert.deepStrictEqual(openedBy({ prompt: words }), { _tag: "Person", words })
	})

	it("is kept with the first turn when it began the session", () => {
		const [turn] = turnsOf(
			[
				event(1, "user.message", "The project is kira.", { kira: noteOf("about", "About it") }),
				event(2, "user.message", "Fix the login page"),
				event(3, "agent.message", "On it."),
			],
			null,
		)
		assert.strictEqual(turn?.prompt, "Fix the login page")
		assert.strictEqual(turn?.about, "The project is kira.")
	})

	it("opens a conversation kira began, with what it told the agent first", () => {
		const [turn] = turnsOf(
			[
				event(1, "user.message", "You are in a group.", { kira: noteOf("about", "About it") }),
				event(2, "user.message", "Your turn.", { kira: noteOf("group-turn", "Asked to answer") }),
				event(3, "agent.message", "On it."),
			],
			null,
		)
		assert.strictEqual(turn?.kira?.line, "Asked to answer")
		assert.strictEqual(turn?.about, "You are in a group.")
	})

	it("is still known when it was sent before messages carried a note", () => {
		assert.deepStrictEqual(openedBy({ prompt: CARRY_ON }), {
			_tag: "Kira",
			line: "Carried on by itself",
			words: "",
		})
		const run = openedBy({ prompt: runMessage("task", "What's due", "9:00", "List it.") })
		assert.deepStrictEqual(run, { _tag: "Kira", line: "Task: What's due, 9:00", words: "List it." })
		assert.strictEqual(openedLabel(run), "Turn: Task: What's due, 9:00")
	})

	it("is said by nobody: a bot's later words are not put on it", () => {
		const turns = turnsOf(
			[
				event(1, "user.message", "Build it"),
				event(2, "user.message", "Checks failed", { kira: noteOf("pull", "Failed checks") }),
				event(3, "user.message", "Add a test"),
			],
			null,
		)
		const said = saidBy(turns, [
			{ field: "said", by: "agent_1", at: Date.parse("2026-01-01T09:32:00Z") },
		])
		assert.deepStrictEqual([...said], [["e3", "agent_1"]])
	})

	it("is kira's in the file made of the conversation", () => {
		const turns = turnsOf(
			[
				event(1, "user.message", "Owl has stopped.", {
					kira: noteOf("handed-back", "Owl finished"),
				}),
			],
			null,
		)
		const file = conversationText("Max", "Max", turns)
		assert.include(file, "## kira (2026-01-01 09:31 UTC)\n\nOwl finished\n\nOwl has stopped.")
		assert.notInclude(file, "## You")
	})
})

describe("the files a person sent with a message", () => {
	const path = "/mnt/session/uploads/a/note.txt"

	it("are the turn's, beside its words, and not in the file made of the conversation", () => {
		const files = [{ name: "note.txt", size: 12, path }]
		const turns = turnsOf([event(1, "user.message", "Read it", { files })], null)
		assert.deepStrictEqual([turns[0]?.prompt, turns[0]?.files], ["Read it", files])
		assert.notInclude(conversationText("Max", "Max", turns), path)
	})

	it("are read from the first words of a session from before, under what it was told of an earlier one", () => {
		assert.deepStrictEqual(firstAsked(`Read it\n\nAttached:\n- ${path}`, undefined), {
			prompt: "Read it",
			files: [{ name: "note.txt", path }],
		})
		assert.deepStrictEqual(firstAsked("Read it", undefined), { prompt: "Read it" })
	})

	it("go under the words to a server from before, which would drop them beside", () => {
		assert.deepStrictEqual(sentAs("Read it", [{ name: "note.txt", path }]), {
			text: `Read it\n\nAttached:\n- ${path}`,
			attached: [],
		})
		assert.deepStrictEqual(sentAs("Read it", [{ name: "note.txt", path, size: 12 }]), {
			text: "Read it",
			attached: [{ name: "note.txt", path, size: 12 }],
		})
	})
})
