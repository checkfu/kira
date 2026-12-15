import { assert, describe, it } from "vitest"
import {
	CHANGE_TEXT_MOST,
	CHANGED_PATHS_MOST,
	CHANGED_PATHS_TEXT_MOST,
	browserUsed,
	hostLacks,
	changedFiles,
	handoffOf,
	PLAN_STEP_MOST,
	PLAN_STEPS_MOST,
	planOf,
	planProgress,
	setupFailure,
} from "../src/CodeFeed.ts"
import type { CodeEvent } from "../src/CodeFeed.ts"

// The files a session's agent changed, as the door says them: paths an agent
// wrote, kept within bounds.

let seq = 0
const edit = (path: string): CodeEvent => ({
	seq: (seq += 1),
	id: `e${seq}`,
	type: "agent.tool_use",
	at: "",
	text: path,
	tool: "edit",
	toolId: null,
	kind: "write",
	isError: false,
	tokens: 0,
	change: { path, edits: [{ before: "a", after: "b" }], whole: false, cut: false },
})

describe("the files a session changed", () => {
	it("cuts a long path as any feed text is cut", () => {
		const { files, more } = changedFiles([edit("x".repeat(CHANGE_TEXT_MOST + 50))])
		assert.strictEqual(files[0]?.path.length, CHANGE_TEXT_MOST)
		assert.isFalse(more)
	})

	it("keeps all its paths within a total, and says when it left some out", () => {
		// each at the most a path may be: ten fill the total, and two are left out
		const { files, more } = changedFiles(
			Array.from({ length: 12 }, (_, index) => edit(`${index}`.padEnd(CHANGE_TEXT_MOST, "x"))),
		)
		assert.strictEqual(files.length, CHANGED_PATHS_TEXT_MOST / CHANGE_TEXT_MOST)
		assert.isTrue(more)
		assert.isAtMost(
			files.reduce((sum, file) => sum + file.path.length, 0),
			CHANGED_PATHS_TEXT_MOST,
		)
	})

	it("names at most so many files, and still counts more edits to those it names", () => {
		const events = Array.from({ length: CHANGED_PATHS_MOST + 5 }, (_, index) => edit(`f${index}`))
		const { files, more } = changedFiles([...events, edit("f0")])
		assert.strictEqual(files.length, CHANGED_PATHS_MOST)
		assert.strictEqual(files[0]?.edits, 2)
		assert.isTrue(more)
	})
})

// The agent's plan: what its latest call of the plan tool set, read for what it is.

const planCall = (input: unknown, tool = "set_plan"): CodeEvent => ({
	seq: (seq += 1),
	id: `p${seq}`,
	type: "agent.custom_tool_use",
	at: "",
	text: typeof input === "string" ? input : JSON.stringify(input),
	tool,
	toolId: null,
	kind: null,
	isError: false,
	tokens: 0,
})

describe("the agent's plan", () => {
	it("is what its latest call of the plan tool set, and none before the first", () => {
		assert.isNull(planOf([edit("src/a.ts")]))
		const first = planCall({ steps: [{ text: "Read the code", state: "doing" }] })
		const second = planCall({
			steps: [
				{ text: "Read the code", state: "done" },
				{ text: "Fix it", state: "doing" },
				{ text: "Test it", state: "todo" },
			],
		})
		assert.deepStrictEqual(planOf([first, edit("src/a.ts"), second]), [
			{ text: "Read the code", state: "done" },
			{ text: "Fix it", state: "doing" },
			{ text: "Test it", state: "todo" },
		])
		assert.deepStrictEqual(planProgress(planOf([first, second]) ?? []), { done: 1, all: 3 })
	})

	it("leaves out a step it did not say well, cuts the long and the many, and ignores another tool's call", () => {
		const read = planOf([
			planCall({
				steps: [
					{ text: " Keep ", state: "todo" },
					{ text: "no state" },
					{ text: "", state: "todo" },
					{ text: "x".repeat(PLAN_STEP_MOST + 50), state: "done" },
					"not a step",
				],
			}),
		])
		assert.deepStrictEqual(
			read?.map((step) => [step.text.length, step.state]),
			[
				[4, "todo"],
				[PLAN_STEP_MOST, "done"],
			],
		)
		const many = planOf([
			planCall({
				steps: Array.from({ length: PLAN_STEPS_MOST + 10 }, (_, n) => ({
					text: `s${n}`,
					state: "todo",
				})),
			}),
		])
		assert.strictEqual(many?.length, PLAN_STEPS_MOST)
		// a call of another tool is not a plan; text that is not a plan gives none
		assert.isNull(planOf([planCall({ steps: [{ text: "a", state: "todo" }] }, "other")]))
		assert.isNull(planOf([planCall("not json")]))
		assert.isNull(planOf([planCall({ steps: [] })]))
	})
})

// The agent's browser: whether it has used it, and its request for its person to take it over.

const browserEvent = (
	type: string,
	tool: string | null,
	text = "",
	more: Partial<CodeEvent> = {},
): CodeEvent => ({
	seq: (seq += 1),
	id: `b${seq}`,
	type,
	at: "",
	text,
	tool,
	toolId: null,
	kind: null,
	isError: false,
	tokens: 0,
	...more,
})

describe("the agent's browser", () => {
	it("is in use once a call of it went through, or the agent asked to hand it over", () => {
		assert.isFalse(browserUsed([edit("src/a.ts")]))
		const call = browserEvent("agent.tool_use", "browser", "navigate", { toolId: "t1" })
		const back = (isError: boolean, text = "") =>
			browserEvent("agent.tool_result", "browser", text, { toolId: "t1", isError })
		assert.isFalse(browserUsed([call]), "nothing has opened yet")
		assert.isTrue(browserUsed([call, back(false)]))
		// SEEN on an agent service with no browser: the page offered to watch one that never opened
		const none = back(true, "This deployment has no browser. Tell the user.")
		assert.isFalse(browserUsed([call, none]))
		assert.deepStrictEqual(hostLacks([call, none]), { browser: true, pages: false })
		// another failure says nothing of what the service has
		assert.deepStrictEqual(hostLacks([call, back(true, "Timed out")]), {
			browser: false,
			pages: false,
		})
		assert.deepStrictEqual(
			hostLacks([
				browserEvent("agent.tool_use", "web_fetch", "{}", { toolId: "t2" }),
				browserEvent("agent.tool_result", null, "This deployment has no Workers AI binding, so…", {
					toolId: "t2",
					isError: true,
				}),
			]),
			{ browser: false, pages: true },
		)
		// the service was upgraded since: the same conversation's next call went through
		const later = browserEvent("agent.tool_use", "browser", "navigate", { toolId: "t3" })
		const opened = browserEvent("agent.tool_result", null, "", { toolId: "t3" })
		assert.deepStrictEqual(hostLacks([call, none, later, opened]), { browser: false, pages: false })
		assert.isTrue(browserUsed([browserEvent("agent.tool_use", "request_browser_handoff", "{}")]))
		// a person's words that name it are not its use
		assert.isFalse(browserUsed([browserEvent("user.message", "browser")]))
	})

	it("asks its person to take over while its turn rests on that and nothing has answered", () => {
		const asked = browserEvent(
			"agent.tool_use",
			"request_browser_handoff",
			'{"instructions":"Sign in to the dashboard"}',
			{
				gate: "asked",
			},
		)
		const resting = browserEvent("session.status_idle", null, "requires_action")
		assert.deepStrictEqual(handoffOf([asked, resting]), {
			ask: asked.id,
			instructions: "Sign in to the dashboard",
		})
		// the instructions as plain words when they are not a JSON object
		const plain = browserEvent("agent.tool_use", "request_browser_handoff", "Please log in", {
			gate: "asked",
		})
		assert.strictEqual(handoffOf([plain, resting])?.instructions, "Please log in")
		// the turn went on: it is not asking now
		assert.isNull(handoffOf([asked, resting, browserEvent("session.status_running", null)]))
		// it was stopped, not at the yes
		assert.isNull(handoffOf([asked, browserEvent("session.status_idle", null, "end_turn")]))
		// answered: allowed, and its result is in
		const withId = { ...asked, toolId: "h1" }
		assert.isNull(
			handoffOf([withId, browserEvent("agent.tool_result", null, "", { toolId: "h1" }), resting]),
		)
		assert.isNull(handoffOf([resting]))
	})
})

describe("the machine's setup that failed", () => {
	const result = (text: string, tool: string | null = "bash"): CodeEvent => ({
		seq: (seq += 1),
		id: `r${seq}`,
		type: "agent.tool_result",
		at: "",
		text,
		tool,
		toolId: null,
		kind: "execute",
		isError: false,
		tokens: 0,
	})

	// SEEN by reading: the service tells only the agent, in front of its first command's output, and the page said Working
	it("is read from the notice the service put before the first command's output, and is said to its person", () => {
		assert.strictEqual(
			setupFailure([
				result(
					"[The machine's setup failed at the npm packages. Later steps did not run. Its last output:]\nnpm ERR! 404 nope-pkg\nhello",
				),
			]),
			"The machine's setup failed at the npm packages. Later steps did not run.",
		)
		assert.strictEqual(
			setupFailure([result("[The machine's setup could not start. Its last output:]\nno space")]),
			"The machine's setup could not start.",
		)
	})

	it("is nothing for a setup that finished, for the words of a person or an agent, and for no events", () => {
		assert.isNull(setupFailure([]))
		assert.isNull(setupFailure([result("[The machine's setup finished in 12 seconds.]\nok")]))
		// what an agent printed itself is no notice of the service's: only a tool's own result counts, and a
		// message is not one
		const said: CodeEvent = {
			...result("[The machine's setup failed at the setup script. Its last output:]"),
			type: "agent.message",
			tool: null,
		}
		assert.isNull(setupFailure([said]))
	})
})
