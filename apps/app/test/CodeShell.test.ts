import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import type { CodeEvent } from "@kira/board/CodeFeed"
import { turnsOf } from "../src/CodeRun.ts"
import { shellFiltered, shellOf, ShellPanel } from "../src/CodeShell.ts"
import type { ShellEntry } from "../src/CodeShell.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { StageMessage, world } from "./world.ts"

// Every command a hosted session's agent ran, folded out of its feed: the command, its output, how
// long it took, whether it failed; filtered by text or to the failed ones; a press brings its turn up.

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

const call = (seq: number, id: string, command: string, tool = "bash") =>
	event(seq, "agent.tool_use", { tool, toolId: id, kind: "execute", text: command })
const result = (seq: number, id: string, text: string, isError = false) =>
	event(seq, "agent.tool_result", { toolId: id, text, isError })

const events: ReadonlyArray<CodeEvent> = [
	event(1, "user.message", { text: "Fix the build" }),
	call(2, "c1", "bun install"),
	result(3, "c1", "installed 40 packages"),
	call(4, "c2", "bun test"),
	result(5, "c2", "1 test failed", true),
	// not a command: reading a file
	event(6, "agent.tool_use", { tool: "read", toolId: "c3", kind: "read", text: "src/a.ts" }),
	result(7, "c3", "export const a = 1"),
	event(8, "session.status_idle", { text: "end_turn" }),
	event(9, "user.message", { text: "Again" }),
	call(10, "c4", "bun test"),
	result(11, "c4", "all passed"),
	event(12, "session.status_idle", { text: "end_turn" }),
]

describe("the commands of a session, folded out of its turns", () => {
	const entries = shellOf(turnsOf(events, null))

	it("lists each command in order with its turn, output and outcome, and leaves out what is not a command", () => {
		assert.deepStrictEqual(
			entries.map(({ turn, command, failed, running, output }) => ({
				turn,
				command,
				failed,
				running,
				output,
			})),
			[
				{
					turn: "e1",
					command: "bun install",
					failed: false,
					running: false,
					output: "installed 40 packages",
				},
				{ turn: "e1", command: "bun test", failed: true, running: false, output: "1 test failed" },
				{ turn: "e9", command: "bun test", failed: false, running: false, output: "all passed" },
			],
		)
	})

	it("says a command still going is running, and has no output yet", () => {
		const going = shellOf(turnsOf([...events.slice(0, 2), call(3, "c9", "sleep 60")], null))
		assert.deepStrictEqual(
			going.map(({ command, running, output }) => ({ command, running, output })),
			[
				{ command: "bun install", running: true, output: null },
				{ command: "sleep 60", running: true, output: null },
			],
		)
	})

	it("says a command that waits for a yes is waiting, not running", () => {
		const [turn] = turnsOf(events, null)
		assert.isDefined(turn)
		const asked = turn.items.map((item) =>
			item._tag === "Tools"
				? { ...item, calls: item.calls.map((each) => ({ ...each, status: "waiting" as const })) }
				: item,
		)
		assert.deepStrictEqual(
			shellOf([{ ...turn, items: asked }]).map(({ running, waiting }) => ({ running, waiting })),
			[
				{ running: false, waiting: true },
				{ running: false, waiting: true },
			],
		)
	})

	it("filters by text in the command or its output, to the failed ones, or both", () => {
		assert.deepStrictEqual(
			shellFiltered(entries, "INSTALL", false).map((e) => e.output),
			["installed 40 packages"],
		)
		assert.strictEqual(shellFiltered(entries, "passed", false).length, 1)
		assert.deepStrictEqual(
			shellFiltered(entries, "", true).map((e) => e.output),
			["1 test failed"],
		)
		assert.strictEqual(shellFiltered(entries, "passed", true).length, 0)
		assert.strictEqual(shellFiltered(entries, "  ", false).length, 3)
	})
})

const Stage = (list: ReadonlyArray<ShellEntry>, jumped: Array<string>, unread = false) =>
	Html.component({
		name: "ShellStage",
		model: Schema.Struct({}),
		message: StageMessage,
	}).make({
		init: () => ({}),
		update: ($) => $.model,
		view: (h) =>
			LocaleProvider(h, {
				props: { locale: "en", labels: KIRA_WORDS },
				view: () =>
					ShellPanel(h, {
						key: "shell",
						props: { entries: list, unread },
						onEmit: ({ turn }) => {
							jumped.push(turn)
							return undefined
						},
					}),
			}),
	})

describe("a command whose output was not received", () => {
	const words = (more: Partial<ShellEntry>) => {
		const [entry] = shellOf(turnsOf(events, null))
		assert.isDefined(entry)
		return { ...entry, output: null, ...more }
	}

	it("says so, apart from one that printed nothing, one that goes on, and one that never ran", async () => {
		const list = [
			words({ id: "lost", command: "lost" }),
			words({ id: "quiet", command: "quiet", output: "" }),
			words({ id: "going", command: "going", running: true }),
			words({ id: "held", command: "held", notRun: true }),
		]
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage(list, []), {})
			for (const [command, said] of [
				["lost", "What it printed was not received, so it can't be shown."],
				["quiet", "It printed nothing."],
				["going", "It has not finished. What it prints is shown here when it does."],
				["held", "It did not run, so it printed nothing."],
			] as const) {
				const row = HtmlLocator.role("button", { name: command })
				yield* page.click(row)
				yield* page.expect(Locator.text(said)).toExist()
				yield* page.click(row)
				yield* page.expect(Locator.text(said)).toBeAbsent()
			}
		}).pipe(Effect.scoped, Effect.provide(world().layer), Effect.runPromise)
	})
})

describe("the Shell panel", () => {
	const list = shellOf(turnsOf(events, null))
	const layer = world().layer

	it("lists the commands, folds their output until asked, filters, and brings a turn up", async () => {
		const jumped: Array<string> = []
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage(list, jumped), {})
			yield* page.expect(HtmlLocator.role("button", { name: "bun install" })).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "bun test, failed" })).toExist()
			yield* page.expect(Locator.text("installed 40 packages")).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "bun install" }))
			yield* page.expect(Locator.text("installed 40 packages")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Failed only" }))
			yield* page.expect(HtmlLocator.role("button", { name: "bun install" })).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "bun test, failed" })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Failed only" }))
			yield* page.type(HtmlLocator.label("Filter the commands"), "nothing like this")
			yield* page.expect(Locator.text("No commands like that")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(jumped, [])
	})

	it("tells the page which turn a command ran in", async () => {
		const jumped: Array<string> = []
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage(list.slice(2), jumped), {})
			yield* page.click(HtmlLocator.role("button", { name: "Show where it ran: bun test" }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(jumped, ["e9"])
	})

	it("says it could not read what ran, not that nothing ran, while its feed is not coming through", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage([], [], true), {})
			yield* page.expect(Locator.text("Couldn't read what it ran")).toExist()
			yield* page.expect(Locator.text("No commands yet")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says there are no commands yet, and that this is a record", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage([], []), {})
			yield* page.expect(Locator.text("No commands yet")).toExist()
			yield* page.expect(Locator.text("has no terminal to type in", { exact: false })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("commands the agent ran inside its code tool", () => {
	// as the agent service sends it (read from a live session): one call named codemode, whose input is
	// the script; what its tools.bash calls ran is not an event of its own
	const script =
		'const out=[];for(let n=1;n<=3;n++){out.push(String(await tools.bash({command:`echo step ${n}`})).trim());}\nreturn out.join(",");'
	const ran = [
		event(1, "user.message", { text: "echo three times" }),
		event(2, "agent.tool_use", {
			tool: "codemode",
			toolId: "k1",
			kind: "checkfu",
			text: JSON.stringify({ code: script }),
		}),
		event(3, "agent.tool_result", { toolId: "k1", text: "step 1,step 2,step 3" }),
		event(4, "agent.tool_use", {
			tool: "codemode",
			toolId: "k2",
			kind: "checkfu",
			text: JSON.stringify({ code: "return await tools.bash({command:`false`})" }),
		}),
		event(5, "agent.tool_result", { toolId: "k2", text: "Script failed", isError: true }),
		event(6, "session.status_idle", { text: "end_turn" }),
	]

	it("lists a script as a command, with its output and whether it failed, in the Commands", () => {
		const entries = shellOf(turnsOf(ran, null))
		assert.deepStrictEqual(
			entries.map(({ command, output, failed }) => ({ command, output, failed })),
			[
				{ command: script, output: "step 1,step 2,step 3", failed: false },
				{
					command: "return await tools.bash({command:`false`})",
					output: "Script failed",
					failed: true,
				},
			],
		)
	})
})
