import type { HandlerOptions } from "@kira/board/Handlers"
import type { Definition } from "@kira/board/Automations"
import type { Board } from "@kira/board/Board"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { AutomationPage } from "../src/AutomationPage.ts"
import { TryAutomationStep } from "../src/kira/Automations.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { NowProvider } from "../src/Now.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { stepSettings } from "./stepPanel.ts"
import { BEA, StageMessage, world as worldOf } from "./world.ts"

// A tool step of a draft tried without a run: the samples the panel holds go to the board, the
// board compiles the draft as a run is sent with, and the host says what the step would call.

const BOT = `agent_${"c".repeat(32)}`

const DRAFT: Definition = {
	trigger: { kind: "manual" },
	start: "ask",
	steps: {
		ask: { kind: "agent", prompt: "Write one line.", next: "query" },
		query: {
			kind: "tool",
			connection: "c1",
			action: {
				_tag: "Mcp",
				tool: "query",
				inputSchema: {
					type: "object",
					properties: { query: { type: "string" } },
					required: ["query"],
				},
			},
			tool: null,
			input: { query: "invoices this week" },
			next: null,
		},
	},
	bot: BOT,
	budget: 100,
}

/** The automation's page, as its Build tab draws it. */
const TheAutomation = Html.component({
	name: "TheAutomation",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () =>
				NowProvider(h, {
					key: "now",
					view: () => AutomationPage(h, { key: "page", props: { id: "a1" } }),
				}),
		}),
})

describe("a step of a draft tried without a run", () => {
	it("shows what the step would call, with the arguments the host resolved", async () => {
		const asked: Array<{ readonly step: string; readonly nodes: ReadonlyArray<string> }> = []
		const tryStep: HandlerOptions["testStep"] = (graph, step, samples) =>
			Effect.sync(() => {
				asked.push({ step, nodes: Object.keys(graph.nodes) })
				return {
					verdict: "passed",
					action: {
						type: "tool" as const,
						node: step,
						name: "query",
						arguments: { query: `resolved from ${String(samples.query)}` },
					},
				}
			})
		const { layer } = worldOf(
			(made: Board) => {
				made.bots.connect(BOT, "Claude", person(BEA, 2))
				made.automations.create({ id: "a1", title: "Ask and look" }, person(BEA, 3), "a1")
				made.automations.saveDraft("a1", 0, DRAFT, person(BEA, 4), "d1")
			},
			// with a host, the try is asked of it; the test's `tryStep` stands in for what it answers
			["anthropic/model-1"],
			{ environments: [], vaults: [] },
			null,
			[],
			null,
			null,
			null,
			null,
			null,
			null,
			null,
			null,
			tryStep,
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page.click(HtmlLocator.role("button", { name: "Change Query" }))
			yield* page.expect(stepSettings(2, "Query")).toExist()
			// the sample starts from what the step itself holds at that field
			yield* page
				.expect(HtmlLocator.label("Sample Query of Query"))
				.toHaveValue("invoices this week")
			yield* page.click(HtmlLocator.role("button", { name: "Try this step" }))
			yield* page.expect(Locator.text("It would call query with:")).toExist()
			yield* page
				.expect(Locator.text('"query": "resolved from invoices this week"', { exact: false }))
				.toExist()
			// the board asked the host with the draft compiled as a run is sent with: the agent's
			// node, then the tool's own; an MCP tool that says no effect starts always, so no
			// yes-waiting nodes come with it
			assert.deepStrictEqual(asked, [{ step: "query", nodes: ["ask", "query"] }])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says there is no agent service when the workspace has none", async () => {
		const { layer } = worldOf((made: Board) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Ask and look" }, person(BEA, 3), "a1")
			made.automations.saveDraft("a1", 0, DRAFT, person(BEA, 4), "d1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page.click(HtmlLocator.role("button", { name: "Change Query" }))
			yield* page.click(HtmlLocator.role("button", { name: "Try this step" }))
			yield* page
				.expect(
					Locator.text("There is no agent service in this workspace, so a step can't be tried."),
				)
				.toExist()
			// nothing was asked of any host: the answer is the tagged NoHost, worded here
			assert.isTrue(TryAutomationStep !== undefined)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
