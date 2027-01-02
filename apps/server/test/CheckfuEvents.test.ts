import { sentWithBlock } from "@kira/board/SentWith"
import { CHANGE_TEXT_MOST } from "@kira/board/CodeFeed"
import { assert, describe, it } from "@effect/vitest"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import {
	changeOf,
	codeEventOf,
	DENY_REASON_SHOWN,
	readStreamData,
	StoredEvent,
	textOf,
	withPictures,
} from "../src/CheckfuEvents.ts"
import * as Tools from "../src/CheckfuTools.ts"
import * as Whole from "../src/Checkfu.ts"

// The host's events, read on their own: what kira keeps of one event as the host stores it, and the
// one shape it leaves as. No client is built here: these are the decoders, as the feed uses them.

const stored = (fields: Partial<typeof StoredEvent.Encoded>) =>
	Schema.decodeSync(StoredEvent)({ id: "evt_1", seq: 1, type: "agent.message", ...fields })

/** The line a tool call with this input is shown as in the feed. */
const inputLine = (input: unknown) =>
	codeEventOf(stored({ type: "agent.tool_use", name: "bash", input })).text

/** Where the feed carries an event's gate: none where it has none. */
const gateOf = (fields: Partial<typeof StoredEvent.Encoded>) =>
	codeEventOf(stored(fields)).gate ?? null

describe("a tool call's input, said in a line", () => {
	it("is its command (a list joined by spaces), else its path, pattern, query or address", () => {
		assert.strictEqual(inputLine({ command: "ls -la" }), "ls -la")
		assert.strictEqual(inputLine({ cmd: ["git", "status"] }), "git status")
		// a command with all it was given: its row says what is asked for, and what ran
		assert.strictEqual(
			inputLine({ command: "rm", args: ["-rf", "/"], timeout: 5 }),
			'rm {"args":["-rf","/"]}',
		)
		assert.strictEqual(inputLine({ file_path: "/a/b.ts", content: "x" }), "/a/b.ts")
		assert.strictEqual(inputLine({ pattern: "TODO" }), "TODO")
		assert.strictEqual(inputLine({ url: "https://example.com" }), "https://example.com")
	})

	it("is its JSON when it names none of them, and nothing when there was no input", () => {
		assert.strictEqual(inputLine({ other: 1 }), '{"other":1}')
		assert.strictEqual(inputLine(undefined), "")
	})
})

describe("what a tool call did to a file", () => {
	it("is each edit's before and after, for an edit; the whole file, for a write", () => {
		assert.deepStrictEqual(changeOf({ path: "a.ts", oldText: "x", newText: "y" }), {
			path: "a.ts",
			edits: [{ before: "x", after: "y" }],
			whole: false,
			cut: false,
		})
		assert.deepStrictEqual(changeOf({ file_path: "b.ts", content: "all of it" }), {
			path: "b.ts",
			edits: [{ before: "", after: "all of it" }],
			whole: true,
			cut: false,
		})
		assert.deepStrictEqual(
			changeOf({ path: "c.ts", edits: [{ old_string: "1", new_string: "2" }] })?.edits,
			[{ before: "1", after: "2" }],
		)
	})

	it("is nothing for a call that is not an edit, one with no path, or one saying half an edit", () => {
		assert.isNull(changeOf({ command: "ls" }))
		assert.isNull(changeOf({ oldText: "x", newText: "y" }))
		assert.isNull(changeOf({ path: "a.ts", oldText: "x" }))
		assert.isNull(changeOf(undefined))
	})

	it("is cut to the most a change carries, and says it was", () => {
		const long = "z".repeat(CHANGE_TEXT_MOST + 5)
		const change = changeOf({ path: "a.ts", content: long })
		assert.isTrue(change?.cut)
		assert.strictEqual(change?.edits[0]?.after.length, CHANGE_TEXT_MOST)
	})
})

describe("words said in a session", () => {
	it("are a plain string, or the text blocks of a message with its pictures counted", () => {
		assert.strictEqual(textOf("hello"), "hello")
		assert.strictEqual(textOf(undefined), "")
		const blocks = stored({
			type: "user.message",
			content: [{ type: "text", text: "look at this" }, { type: "image" }, { type: "image" }],
		}).content
		assert.strictEqual(textOf(blocks), "look at this\n\n(2 pictures)")
	})

	it("count a lone picture as one, and add nothing for none", () => {
		assert.strictEqual(withPictures("hi", 0), "hi")
		assert.strictEqual(withPictures("", 1), "(a picture)")
		assert.strictEqual(withPictures("hi", 1), "hi\n\n(a picture)")
	})
})

// KIR-835: the feed carries a person's words as they wrote them; a picture is the file it was kept
// as, or, where none was kept, a count, and never a line in their words
describe("a message sent with pictures", () => {
	const PATH = "/mnt/session/uploads/a/shot.png"
	const made = (blocks: ReadonlyArray<{ type: string; text?: string }>) =>
		codeEventOf(stored({ type: "user.message", content: blocks }))

	it("shows a picture it kept as a file, and puts nothing among the words", () => {
		const event = made([
			{ type: "text", text: sentWithBlock({ files: [{ name: "shot.png", size: 9, path: PATH }] }) },
			{ type: "text", text: "What is wrong here?" },
			{ type: "image" },
		])
		assert.strictEqual(event.text, "What is wrong here?")
		assert.deepStrictEqual(event.files, [{ name: "shot.png", size: 9, path: PATH }])
		assert.isUndefined(event.pictures)
	})

	it("counts a picture it did not keep, with no placeholder among the words", () => {
		const event = made([{ type: "text", text: "Look" }, { type: "image" }, { type: "image" }])
		assert.strictEqual(event.text, "Look")
		assert.strictEqual(event.pictures, 2)
		// alone, it has no words at all
		assert.deepStrictEqual(
			[made([{ type: "image" }]).text, made([{ type: "image" }]).pictures],
			["", 1],
		)
	})

	it("counts only the pictures that no file shows", () => {
		const event = made([
			{ type: "text", text: sentWithBlock({ files: [{ name: "shot.png", size: 9, path: PATH }] }) },
			{ type: "text", text: "Two" },
			{ type: "image" },
			{ type: "image" },
		])
		assert.strictEqual(event.pictures, 1)
	})

	it("is still told to an agent with the count in its words, as it always was", () => {
		assert.strictEqual(
			textOf(stored({ type: "user.message", content: [{ type: "image" }] }).content),
			"(a picture)",
		)
	})
})

describe("where a tool call stands with its person's yes", () => {
	it("is asked on a call that stopped to ask, and none on one that ran unasked", () => {
		assert.strictEqual(gateOf({ type: "agent.tool_use", evaluated_permission: "ask" }), "asked")
		assert.isNull(gateOf({ type: "agent.mcp_tool_use", evaluated_permission: "allow" }))
	})

	it("is allowed or denied on the person's answer, and denied on a result that never ran", () => {
		assert.strictEqual(gateOf({ type: "user.tool_confirmation", result: "allow" }), "allowed")
		assert.strictEqual(gateOf({ type: "user.tool_confirmation", result: "deny" }), "denied")
		assert.strictEqual(gateOf({ type: "agent.tool_result", rejected: "blocked" }), "denied")
		assert.isNull(gateOf({ type: "agent.tool_result" }))
	})
})

describe("an event as kira's feed carries it", () => {
	it("keeps a message's words, its time and the tokens it cost", () => {
		const event = codeEventOf(
			stored({
				seq: 4,
				created_at: "2026-01-01T00:00:00Z",
				content: [{ type: "text", text: "Done." }],
				usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 3 },
			}),
		)
		assert.strictEqual(event.seq, 4)
		assert.strictEqual(event.text, "Done.")
		assert.strictEqual(event.at, "2026-01-01T00:00:00Z")
		assert.strictEqual(event.tokens, 18)
		assert.isFalse(event.isError)
	})

	it("says a call by its input line and what it changed, with its tool and its id", () => {
		const event = codeEventOf(
			stored({
				type: "agent.tool_use",
				name: "edit",
				tool_use_id: "tu_1",
				evaluated_permission: "ask",
				input: { path: "a.ts", oldText: "x", newText: "y" },
			}),
		)
		assert.strictEqual(event.text, "a.ts")
		assert.strictEqual(event.tool, "edit")
		assert.strictEqual(event.toolId, "tu_1")
		assert.strictEqual(event.gate, "asked")
		assert.deepStrictEqual(event.change?.edits, [{ before: "x", after: "y" }])
	})

	it("says an error by its message, an idle by why it stopped, and a no by its reason cut short", () => {
		assert.strictEqual(
			codeEventOf(stored({ type: "session.error", error: { type: "limit", message: "Too much." } }))
				.text,
			"Too much.",
		)
		assert.strictEqual(
			codeEventOf(stored({ type: "session.error", error: { type: "limit" } })).kind,
			"limit",
		)
		assert.strictEqual(
			codeEventOf(stored({ type: "session.status_idle", stop_reason: { type: "end_turn" } })).text,
			"end_turn",
		)
		const reason = "n".repeat(DENY_REASON_SHOWN + 50)
		assert.strictEqual(
			codeEventOf(stored({ type: "user.tool_confirmation", result: "deny", deny_message: reason }))
				.text.length,
			DENY_REASON_SHOWN,
		)
		// a yes that changed the call says what it was changed to
		assert.strictEqual(
			codeEventOf(
				stored({
					type: "user.tool_confirmation",
					result: "allow",
					edited_input: { body: "Hello" },
				}),
			).text,
			'{"body":"Hello"}',
		)
	})
})

describe("the host's stream, read a line at a time", () => {
	it("reads a started preview, a delta of it, and a whole stored event", () => {
		const start = readStreamData(
			'{"type":"event_start","event":{"id":"e1","type":"agent.message"}}',
		)
		const delta = readStreamData(
			'{"type":"event_delta","event_id":"e1","delta":{"content":{"text":"Hi"}}}',
		)
		const whole = readStreamData('{"id":"e1","seq":2,"type":"agent.message"}')
		assert.isTrue(Option.isSome(start) && Option.isSome(delta) && Option.isSome(whole))
	})

	it("reads nothing from what is not one of them", () => {
		assert.isTrue(Option.isNone(readStreamData("not json")))
		assert.isTrue(Option.isNone(readStreamData('{"type":"event_start"}')))
	})
})

describe("what moved out of Checkfu.ts", () => {
	it("is still reachable from it, as the same thing, so no caller changed", () => {
		assert.strictEqual(Whole.StoredEvent, StoredEvent)
		assert.strictEqual(Whole.changeOf, changeOf)
		assert.strictEqual(Whole.codeEventOf, codeEventOf)
		assert.strictEqual(Whole.DENY_REASON_SHOWN, DENY_REASON_SHOWN)
		assert.strictEqual(Whole.readOnlyTools, Tools.readOnlyTools)
		assert.strictEqual(Whole.askOnlyTools, Tools.askOnlyTools)
		assert.strictEqual(Whole.botSystem, Tools.botSystem)
		assert.strictEqual(Whole.planApprovedBy, Tools.planApprovedBy)
		assert.strictEqual(Whole.AFTER_A_YES, Tools.AFTER_A_YES)
		assert.strictEqual(Whole.BOT_DOOR_PATH, Tools.BOT_DOOR_PATH)
	})

	it("keeps the prompts and tools apart from the client: a plan approved names its plan", () => {
		assert.include(Tools.planApprovedBy("Fix the login"), "Fix the login")
		assert.isAbove(Tools.readOnlyTools.length, Tools.askOnlyTools.length)
	})
})
