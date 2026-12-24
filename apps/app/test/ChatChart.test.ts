import type { CodeEvent } from "@kira/board/CodeFeed"
import { Effect, Option, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { chartIn } from "../src/bots/ChatChart.ts"
import { shownTurns, turnView } from "../src/bots/TurnView.ts"
import { turnsOf } from "../src/CodeRun.ts"
import { StageMessage, world } from "./world.ts"

const block = (chart: unknown) => chartIn(Option.some("chart"), JSON.stringify(chart))
const rows = (many: number, series?: (at: number) => string) =>
	Array.from({ length: many }, (_, at) => ({
		label: `Day ${at}`,
		value: at,
		...(series === undefined ? {} : { series: series(at) }),
	}))

const event = (seq: number, type: string, text: string): CodeEvent => ({
	seq,
	id: `e${seq}`,
	type,
	at: `2026-12-20T09:00:0${seq}.000Z`,
	text,
	tool: null,
	toolId: null,
	kind: null,
	isError: false,
	tokens: 0,
})

describe("a chart in a bot's answer", () => {
	it("is read from a chart block that says one", () => {
		const chart = {
			title: "Issues closed",
			shape: "line" as const,
			rows: rows(200, (at) => `S${at % 8}`),
		}
		assert.deepStrictEqual(block(chart), chart)
	})

	it("is left as code where the block says none, or more than is drawn", () => {
		assert.isUndefined(chartIn(Option.some("json"), '{"title":"A","shape":"bar","rows":[]}'))
		assert.isUndefined(chartIn(Option.some("chart"), '{"title": "Issues'))
		assert.isUndefined(block({ title: "A", shape: "pie", rows: rows(2) }))
		assert.isUndefined(block({ title: "A", shape: "bar", rows: [] }))
		assert.isUndefined(block({ title: "A", shape: "bar", rows: rows(201) }))
		assert.isUndefined(block({ title: "A", shape: "bar", rows: rows(9, (at) => `S${at}`) }))
		assert.isUndefined(block({ title: "A", shape: "bar", rows: [{ label: "x", value: "3" }] }))
	})

	it("is drawn where the answer has it, and one that can't be read is its code", async () => {
		const said = [
			"Here it is.",
			'```chart\n{"title": "Issues closed", "shape": "bar", "rows": [{"label": "Mon", "value": 3}]}\n```',
			'```chart\n{"title": "Broken"\n```',
		].join("\n\n")
		const events = [
			event(1, "user.message", "How many?"),
			event(2, "agent.message", said),
			event(3, "session.status_idle", ""),
		]
		const Page = Html.component({
			name: "Answer",
			model: Schema.Struct({}),
			message: StageMessage,
		}).make({
			init: () => ({}),
			update: ($) => $.model,
			view: (h) =>
				h.div.children(
					shownTurns(events, turnsOf(events, null), {
						tools: new Map(),
						costs: [],
						madeOf: () => [],
						answerer: undefined,
					}).map((turn) => turnView(h, turn, "chat_00000001", false, [], false)),
				),
		})
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(HtmlLocator.role("figure", { name: "Issues closed" })).toExist()
			yield* page.expect(Locator.text("Issues closed")).toExist()
			yield* page.expect(HtmlLocator.role("region", { name: "chart code" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
