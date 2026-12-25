import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import type { CodeEvent } from "@kira/board/CodeFeed"
import { helpersAtWork, helpersWords, turnsOf } from "../src/CodeRun.ts"
import { shellOf } from "../src/CodeShell.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { ToolCallGroup } from "../src/ui/uicontext/components/ToolCallGroup.ts"
import type { ToolCall } from "../src/ui/uicontext/components/ToolCallGroup.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { StageMessage, world } from "./world.ts"

// An agent hands parts of its work to helpers and leaves a command running: each helper is one row
// with its own steps under it, the calls of two at once kept apart, and the line above the box says
// who is at work until they are done.

const event = (seq: number, type: string, more: Partial<CodeEvent> = {}): CodeEvent => ({
	seq,
	id: `e${seq}`,
	type,
	at: `2026-01-01T00:00:${String(seq).padStart(2, "0")}Z`,
	text: "",
	tool: null,
	toolId: null,
	kind: null,
	isError: false,
	tokens: 0,
	...more,
})
const call = (seq: number, toolId: string, tool: string, more: Partial<CodeEvent> = {}) =>
	event(seq, "agent.tool_use", { toolId, tool, text: tool, kind: "other", ...more })
const result = (seq: number, toolId: string) => event(seq, "agent.tool_result", { toolId })

const begun: ReadonlyArray<CodeEvent> = [
	event(1, "user.message", { text: "Look into it" }),
	call(2, "h1", "Map the routes"),
	call(3, "h2", "Find the tests"),
	call(4, "r1", "Read a.ts", { kind: "read", text: "a.ts", parent: "h1" }),
	call(5, "s1", "Grep", { kind: "search", text: "describe", parent: "h2" }),
	result(6, "r1"),
	call(7, "c1", "Bash", { kind: "execute", text: "bun test", parent: "h1" }),
	call(8, "bg", "Bash", { kind: "execute", text: "bun dev", background: true }),
	result(9, "bg"),
]
const done: ReadonlyArray<CodeEvent> = [
	...begun,
	result(10, "c1"),
	result(11, "s1"),
	result(12, "h1"),
	result(13, "h2"),
	event(14, "agent.message", { text: "Done." }),
	event(15, "session.status_idle", { text: "end_turn" }),
]
const callsOf = (events: ReadonlyArray<CodeEvent>): ReadonlyArray<ToolCall> =>
	turnsOf(events, null).flatMap(({ items }) =>
		items.flatMap((item) => (item._tag === "Tools" ? item.calls : [])),
	)
const shape = (calls: ReadonlyArray<ToolCall>) =>
	calls.map(({ kind, target, status, steps, note }) => [
		kind,
		target,
		status,
		...(steps === undefined
			? []
			: [steps.map((step) => `${step.kind} ${step.target} ${step.status}`)]),
		...(note === undefined ? [] : [note]),
	])

const stageOf = (calls: ReadonlyArray<ToolCall>) =>
	Html.component({
		name: "HelpersStage",
		model: Schema.Struct({}),
		message: StageMessage,
	}).make({
		init: () => ({}),
		update: ($) => $.model,
		view: (h) =>
			LocaleProvider(h, {
				props: { locale: "en", labels: KIRA_WORDS },
				view: () => ToolCallGroup(h, { key: "g", props: { id: "g", calls } }),
			}),
	})

describe("the helpers of an agent", () => {
	it("are a row each with their own steps, and named while they work", () => {
		assert.deepStrictEqual(shape(callsOf(begun)), [
			["helper", "Map the routes", "running", ["read a.ts succeeded", "run bun test running"]],
			["helper", "Find the tests", "running", ["search describe running"]],
			["run", "bun dev", "succeeded", "In the background"],
		])
		const helpers = helpersAtWork(turnsOf(begun, null))
		assert.strictEqual(
			helpersWords(helpers),
			"2 helpers at work: Map the routes, Find the tests. Stop ends the whole turn.",
		)
		// a helper's commands are in the list of commands with the agent's own
		assert.deepStrictEqual(
			shellOf(turnsOf(begun, null)).map(({ command }) => command),
			["bun test", "bun dev"],
		)
	})

	it("are no longer at work once done, or once the turn stopped", () => {
		assert.deepStrictEqual(helpersAtWork(turnsOf(done, null)), [])
		const stopped = [...begun, event(10, "session.status_idle", { text: "cancelled" })]
		assert.deepStrictEqual(helpersAtWork(turnsOf(stopped, null)), [])
		assert.deepStrictEqual(shape(callsOf(stopped))[0], [
			"helper",
			"Map the routes",
			"stopped",
			["read a.ts succeeded", "run bun test stopped"],
		])
	})

	it("leave a feed with none as it was, and a call whose helper is not in it among the agent's", () => {
		const plain = [
			event(1, "user.message", { text: "Go" }),
			call(2, "r1", "Read a.ts", { kind: "read", text: "a.ts" }),
			call(3, "r2", "Read b.ts", { kind: "read", text: "b.ts", parent: "gone" }),
		]
		assert.deepStrictEqual(shape(callsOf(plain)), [
			["read", "a.ts", "running"],
			["read", "b.ts", "running"],
		])
	})

	it("are drawn with what each does now, folded, and what it did once done", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stageOf(callsOf(begun)), {})
			yield* page.expect(Locator.text("Running bun test")).toExist()
			yield* page.expect(Locator.text("Searching describe")).toExist()
			yield* page.expect(Locator.text("In the background")).toExist()
		}).pipe(Effect.scoped, Effect.provide(world().layer), Effect.runPromise)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stageOf(callsOf(done)), {})
			yield* page.click(
				HtmlLocator.role("button", { name: "Ran 1 command, had help from 2 helpers" }),
			)
			yield* page.expect(Locator.text("Read 1 file, ran 1 command")).toExist()
		}).pipe(Effect.scoped, Effect.provide(world().layer), Effect.runPromise)
	})
})
