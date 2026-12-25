import { makeBoard } from "@kira/board/Board"
import type { CodeEvent } from "@kira/board/CodeFeed"
import { person } from "@kira/board/Values"
import { Effect, Option, Schema } from "effect"
import { HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { runMessage } from "@kira/board/ConversationRuns"
import { assert, describe, it } from "vitest"
import { nameWords, spoken, spokenInSession, targetWords } from "../src/bots/CallWords.ts"
import { BotChatPage } from "../src/bots/ChatPage.ts"
import { ToolCall } from "../src/ui/uicontext/components/domain/ToolCall.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { BEA } from "./world.ts"
import { hearing } from "./Hearing.ts"

// What a bot's chat says of its steps: each in a person's words, never a tool's own name, and no
// time for a step that took under a second.

const MAX = `agent_${"d".repeat(32)}`
const CHAT = `chat_${"1".repeat(32)}`
const ME = { email: BEA, name: "Bea", prefix: "KIR" }

const at = (second: number) => `2026-01-01T00:00:${String(second).padStart(2, "0")}.000Z`

const event = (
	seq: number,
	type: string,
	second: number,
	more: Partial<CodeEvent> = {},
): CodeEvent => ({
	seq,
	id: `e${seq}`,
	type,
	at: at(second),
	text: "",
	tool: null,
	toolId: null,
	kind: null,
	isError: false,
	tokens: 0,
	change: null,
	...more,
})

const got = (e: CodeEvent) => ({ _tag: "Event", event: e }) as const

/** A chat that has its run, with its board to move it on as the server would. */
const chatOf = () => {
	const board = makeBoard(memory())
	board.people.join(BEA, "Bea", person(BEA, 1))
	board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(BEA, 3), null)
	board.hosted.made(MAX, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
	board.hosted.startChat({ id: CHAT, bot: MAX, text: "What is stuck?" }, person(BEA, 5))
	board.hosted.attach(CHAT, "run_1", 6)
	return board
}

const readCalls = Schema.decodeUnknownOption(Schema.Array(ToolCall))

/** The steps a view hands its tool-call groups to draw, as each one's words, target and time. */
const callsShown = (view: unknown) => {
	const found: Array<{ label: string | undefined; target: string; duration: number | undefined }> =
		[]
	const seen = new Set<unknown>()
	const walk = (node: unknown): void => {
		if (node === null || typeof node !== "object" || seen.has(node)) {
			return
		}
		seen.add(node)
		if ("_tag" in node && node._tag === "Child" && "props" in node) {
			const props: unknown = node.props
			if (props !== null && typeof props === "object" && "calls" in props) {
				for (const call of Option.getOrElse(readCalls(props.calls), () => [])) {
					found.push({ label: call.label, target: call.target, duration: call.duration })
				}
			}
		}
		for (const value of Object.values(node)) {
			walk(value)
		}
	}
	walk(view)
	return found
}

/** A call kira labeled by the tool it called, as the chat says it. */
const call = (label: string, target: string, status: "running" | "succeeded" = "succeeded") =>
	spoken({ id: "c", kind: "other", target, status, label: `Called ${label}` })

describe("a bot's steps in its chat", () => {
	it("are said in words, not by the tool's name, and a step under a second shows no time", () => {
		const board = chatOf()
		// as the agent service gives them: each tool by its own name, its server apart
		const steps = [
			{ type: "agent.tool_use", tool: "tool_search", text: "kira whoami search act describe" },
			{ type: "agent.mcp_tool_use", tool: "whoami", text: "" },
			{ type: "agent.mcp_tool_use", tool: "describe", text: "IssueFile" },
			{ type: "agent.mcp_tool_use", tool: "act", text: "IssueFile" },
		]
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(BotChatPage, { id: CHAT }), (s) => {
					const hears = hearing()
					s.loaded("pins", [])
					s.loaded("thinking", false)
						.loaded("chat", board.hosted.ownChat(CHAT, person(BEA, 7)))
						.loaded("costs", [])
						.loaded("bots", board.hosted.of(BEA))
						.loaded("shared", [])
						.loaded("approvals", [])
						.loaded("files", [])
						.loaded("me", ME)
						.loaded("feed", hears(got(event(1, "user.message", 1, { text: "File the bug" }))))
					for (const [i, step] of steps.entries()) {
						const id = `t${i}`
						s.loaded("feed", hears(got(event(2 + i * 2, step.type, 2, { ...step, toolId: id }))))
						if (i < steps.length - 1) {
							// each answered in the same second it was asked
							s.loaded(
								"feed",
								hears(
									got(
										event(
											3 + i * 2,
											step.type === "agent.tool_use"
												? "agent.tool_result"
												: "agent.mcp_tool_result",
											2,
											{ toolId: id },
										),
									),
								),
							)
						}
					}
					assert.deepStrictEqual(callsShown(s.view).at(-1), {
						label: "Filing an issue",
						target: "",
						duration: undefined,
					})
					s.loaded("feed", hears(got(event(9, "agent.mcp_tool_result", 2, { toolId: "t3" }))))
						.loaded("feed", hears(got(event(10, "agent.message", 7, { text: "Filed KIR-1." }))))
						.loaded("feed", hears(got(event(11, "session.status_idle", 7, { text: "end_turn" }))))
						.loaded("files", [])
					assert.deepStrictEqual(callsShown(s.view), [
						{ label: "Looked for the right tool", target: "", duration: undefined },
						{ label: "Checked who it acts as", target: "", duration: undefined },
						{ label: "Read up on filing an issue", target: "", duration: undefined },
						{ label: "Filed an issue", target: "", duration: undefined },
					])
					// once the turn's cost is read, its footer says it, and that it is not all of it
					const ended = event(11, "session.status_idle", 7, { text: "end_turn" })
					const cost = { _tag: "AtLeast", micros: 420_000 } as const
					s.expect(Locator.text("at least $0.42"))
						.toBeAbsent()
						.loaded("costs", [{ turn: 1, at: Date.parse(ended.at), cost }])
						.expect(Locator.text("at least $0.42"))
						.toExist()
				}),
			),
		)
	})

	it("read as code run when the bot runs code, and the code is never shown", () => {
		const board = chatOf()
		// as a real chat gave them: the agent service's code tool, its code calling the door
		const code = [
			"const who = await tools.mcp__kira__whoami({}); text(who);",
			'const d = await tools.mcp__kira__describe({}); text(typeof d === "string" ? d.slice(0, 4000) : JSON.stringify(d).slice(0, 4000));',
			'const r = await tools.mcp__kira__act({ command: "IssueFile", input: { title: "Words check two" } }); text(typeof r === "string" ? r : JSON.stringify(r));',
		]
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(BotChatPage, { id: CHAT }), (s) => {
					const hears = hearing()
					s.loaded("pins", [])
					s.loaded("thinking", false)
						.loaded("chat", board.hosted.ownChat(CHAT, person(BEA, 7)))
						.loaded("costs", [])
						.loaded("bots", board.hosted.of(BEA))
						.loaded("shared", [])
						.loaded("approvals", [])
						.loaded("files", [])
						.loaded("me", ME)
						.loaded("feed", hears(got(event(1, "user.message", 1, { text: "File the bug" }))))
					for (const [i, text] of code.entries()) {
						const toolId = `t${i}`
						s.loaded(
							"feed",
							hears(got(event(2 + i * 2, "agent.tool_use", 2, { tool: "codemode", toolId, text }))),
						).loaded("feed", hears(got(event(3 + i * 2, "agent.tool_result", 2, { toolId }))))
					}
					s.loaded("feed", hears(got(event(8, "agent.message", 7, { text: "Filed KIR-2." }))))
						.loaded("feed", hears(got(event(9, "session.status_idle", 7, { text: "end_turn" }))))
						.loaded("files", [])
					assert.deepStrictEqual(callsShown(s.view), [
						{ label: "Ran some code", target: "", duration: undefined },
						{ label: "Ran some code", target: "", duration: undefined },
						{ label: "Ran some code", target: "", duration: undefined },
					])
				}),
			),
		)
		assert.strictEqual(
			spoken({ id: "c", kind: "other", target: "text(1)", status: "running" }, "Codemode").label,
			"Running some code",
		)
	})

	it("never say a command that failed was done", () => {
		const act = (status: "succeeded" | "failed") =>
			spoken({ id: "c", kind: "other", target: "DocRename", status, label: "Called act" }).label
		assert.strictEqual(act("succeeded"), "Renamed a doc")
		assert.strictEqual(act("failed"), "Renaming a doc")
	})

	it("say that a skill is used when its file is read", () => {
		const read = (target: string, status: "running" | "succeeded") =>
			spoken({ id: "c", kind: "read", target, status }, "read_file")
		const file = "/mnt/skills/weekly-report/SKILL.md"
		assert.strictEqual(read(file, "running").label, "Using the skill weekly-report")
		assert.strictEqual(read(file, "succeeded").label, "Used the skill weekly-report")
		assert.strictEqual(read(file, "succeeded").target, "")
		assert.notInclude(read("/workspace/SKILL.md", "succeeded").label ?? "", "the skill")
	})

	it("say each of the door's tools and commands in words, and any other tool by its name made words", () => {
		assert.deepStrictEqual(
			[
				call("mcp__kira__act", "IssueFile", "running"),
				call("mcp__kira__act", "DocWrite"),
				call("mcp__kira__act", "SomethingNew"),
				call("mcp__kira__get", '{"key":"KIR-12"}'),
				call("mcp__kira__whoami", "{}"),
				call("mcp__kira__act_many", '{"commands":[{},{},{}]}', "running"),
				call("mcp__tracker__issues_list", '{"limit":5}'),
				call("IssueFile", ""),
			].map(({ label, target }) => [label, target]),
			[
				["Filing an issue", ""],
				["Wrote a doc", ""],
				["Something new", ""],
				["Read", "KIR-12"],
				["Checked who it acts as", ""],
				["Making 3 changes", ""],
				["Issues list", ""],
				["Issue file", ""],
			],
		)
		assert.strictEqual(nameWords("issues_list"), "Issues list")
		assert.strictEqual(nameWords("DocWrite"), "Doc write")
		assert.strictEqual(targetWords("src/main.ts"), "src/main.ts")
		assert.strictEqual(targetWords('{"text":"login bug","status":"open"}'), "login bug")
		// the agent service says a command with all it was given: only what was done is said
		assert.strictEqual(
			call("act", 'SelfSet {"input":{"name":"Scout"}}').label,
			"Changed its own settings",
		)
		// a step that took a second or more keeps its time; one under a second shows none
		assert.strictEqual(
			spoken({ id: "c", kind: "run", target: "ls", status: "succeeded", duration: 0 }).duration,
			undefined,
		)
		assert.strictEqual(
			spoken({ id: "c", kind: "run", target: "ls", status: "succeeded", duration: 2500 }).duration,
			2500,
		)
	})
})

describe("a coding session's calls to kira", () => {
	const shown = (tool: string, target: string, kind: ToolCall["kind"] = "other") => {
		const { label, target: on } = spokenInSession(
			{ id: "c", kind, target, status: "succeeded", label: `Called ${tool}` },
			tool,
		)
		return [label, on]
	}

	it("read in words by the name they have now and the one before, in both shapes", () => {
		const filed = '{"command":"IssueFile","input":{"title":"Login fails"}}'
		for (const door of [
			"mcp__kira_session__",
			"kira_session: ",
			"mcp__kira_bot_0a1b2c3d4e5f__",
			"kira_bot_0a1b2c3d4e5f: ",
			"mcp__kira__",
			"kira: ",
		]) {
			assert.deepStrictEqual(shown(`${door}act`, filed), ["Filed an issue", ""])
			assert.deepStrictEqual(shown(`${door}get`, '{"key":"KIR-12"}'), ["Read", "KIR-12"])
			assert.deepStrictEqual(shown(`${door}whoami`, `${door}whoami`), [
				"Checked who it acts as",
				"",
			])
			// some agents say every tool server's call as one that runs
			assert.deepStrictEqual(shown(`${door}act`, filed, "run"), ["Filed an issue", ""])
		}
		assert.deepStrictEqual(shown("kira_session: act", '{"input":{"title":"cut sh…'), [
			"Made a change",
			"",
		])
	})

	it("never hide a command an agent ran under a name of kira's, and leave any other call as it is", () => {
		for (const ran of [
			"rm -rf build",
			'{"command":"rm -rf build"}',
			'{"cmd":"rm"}',
			'{"command":"rm',
		]) {
			assert.strictEqual(shown("kira_session: act", ran, "run")[1], ran)
			assert.strictEqual(shown("kira: whoami", ran, "run")[1], ran)
		}
		assert.deepStrictEqual(shown("mcp__tracker__get", "KIR-1"), [
			"Called mcp__tracker__get",
			"KIR-1",
		])
		assert.deepStrictEqual(shown("get", "KIR-1"), ["Called get", "KIR-1"])
	})
})

describe("a task's run in the conversation", () => {
	it("shows as a card with its title and time, not as a message its person wrote", () => {
		const board = chatOf()
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(BotChatPage, { id: CHAT }), (s) => {
					const hears = hearing()
					s.loaded("pins", [])
					s.loaded("thinking", false)
						.loaded("chat", board.hosted.ownChat(CHAT, person(BEA, 7)))
						.loaded("costs", [])
						.loaded("bots", board.hosted.of(BEA))
						.loaded("shared", [])
						.loaded("approvals", [])
						.loaded("files", [])
						.loaded("me", ME)
						.loaded(
							"feed",
							hears(
								got(
									event(1, "user.message", 1, {
										text: runMessage("task", "Morning summary", "9:00", "What is due today?"),
									}),
								),
							),
						)
						.loaded("feed", hears(got(event(2, "agent.message", 3, { text: "Nothing is due." }))))
						.loaded("feed", hears(got(event(3, "session.status_idle", 3, { text: "end_turn" }))))
						.loaded("files", [])
						.expect(Locator.text("Task: Morning summary, 9:00"))
						.toExist()
						// the mark kira sends it under is not shown as words
						.expect(Locator.text("kira run:", { exact: false }))
						.toBeAbsent()
				}),
			),
		)
	})
})
