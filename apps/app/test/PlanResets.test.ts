import type { CodeEvent } from "@kira/board/CodeFeed"
import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestClock } from "effect/testing"
import { assert, describe, it } from "vitest"
import { sidebarRowOf, standingOf } from "../src/CodeRows.ts"
import { turnsOf } from "../src/CodeRun.ts"
import { clockTime } from "../src/Dates.ts"
import { NowProvider } from "../src/Now.ts"
import { PlanResets } from "../src/PlanResets.ts"
import { sessionRow } from "./codeSessionRow.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A session stopped at its plan's limit says when it can go on, and one press has it go on then.

const STUDIO = `machine_${"a".repeat(32)}`
const NOW = new Date(2027, 0, 5, 13, 0).getTime()
const RESETS = new Date(2027, 0, 5, 15, 0).getTime()
const THREE = clockTime(RESETS)

const event = (seq: number, type: string, more: Partial<CodeEvent> = {}): CodeEvent => ({
	seq,
	id: `s-${seq}`,
	type,
	at: new Date(NOW).toISOString(),
	text: "",
	tool: null,
	toolId: null,
	kind: null,
	isError: false,
	tokens: 0,
	...more,
})
const STOPPED = [
	event(1, "user.message", { text: "Build it" }),
	event(2, "session.error", {
		kind: "plan_limit",
		isError: true,
		text: "Used up.",
		resets: RESETS,
	}),
	event(3, "session.status_idle", { text: "end_turn" }),
]

const Stage = Html.component({
	name: "PlanResetsStage",
	props: Schema.Struct({
		resumesAt: Schema.NullOr(Schema.Int),
		mine: Schema.Boolean,
		resets: Schema.NullOr(Schema.Int),
	}),
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		NowProvider(h, {
			key: "now",
			view: () => PlanResets(h, { key: "plan", props: { id: "s", machine: "Studio", ...h.props } }),
		}),
})

const stopped = () =>
	world((board) => {
		const bea = person(BEA, 3)
		board.machines.connect({ id: STUDIO, name: "Studio" }, bea)
		board.machines.saidAcp(STUDIO, true)
		board.code.start({ id: "s", title: "Go", machine: STUDIO, harness: "acp" }, bea, "s")
		board.code.placed("s", "agent", bea, "p")
		board.code.said("s", STOPPED, bea)
		board.code.told("s", "idle", bea, 5)
	})

const played = (work: Effect.Effect<void, unknown, never>) => Effect.runPromise(work)

describe("a session stopped at its plan's limit", () => {
	it("offers to go on at that time, and the press is kept; it is called off as easily", async () => {
		const { board, layer } = stopped()
		await played(
			Effect.gen(function* () {
				yield* TestClock.setTime(NOW)
				const page = yield* HtmlPlay.make(Stage, { resumesAt: null, mine: true, resets: RESETS })
				yield* page.click(HtmlLocator.role("button", { name: `Continue at ${THREE}` }))
				assert.strictEqual(board.code.get("s")?.resumesAt, RESETS)
				const after = yield* HtmlPlay.make(Stage, { resumesAt: RESETS, mine: true, resets: RESETS })
				yield* after.click(HtmlLocator.role("button", { name: "Don't continue" }))
				assert.isNull(board.code.get("s")?.resumesAt)
			}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer()))),
		)
	}, 30_000)

	it("offers nothing to a teammate, nor where its agent did not say when", async () => {
		const { layer } = stopped()
		await played(
			Effect.gen(function* () {
				yield* TestClock.setTime(NOW)
				for (const props of [
					{ resumesAt: null, mine: false, resets: RESETS },
					{ resumesAt: RESETS, mine: false, resets: RESETS },
					{ resumesAt: null, mine: true, resets: null },
				]) {
					const page = yield* HtmlPlay.make(Stage, props)
					yield* page.expect(HtmlLocator.role("button")).toBeAbsent()
				}
			}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer()))),
		)
	}, 30_000)

	it("is told from its turn, until its agent began again with none of it", () => {
		const turns = (events: ReadonlyArray<CodeEvent>) =>
			turnsOf(events, null, undefined, "a coding session").at(-1)?.planResets
		assert.strictEqual(turns(STOPPED), RESETS)
		assert.isUndefined(turns([...STOPPED, event(4, "session.started_over")]))
		assert.isUndefined(turns([...STOPPED, event(4, "user.message", { text: "Go" })]))
	})

	it("says in the sidebar until when it waits", () => {
		const session = sessionRow({
			machine: STUDIO,
			harness: "acp",
			life: { _tag: "Terminal", terminal: "agent", standing: "idle" },
			resumesAt: RESETS,
		})
		const row = sidebarRowOf(session, standingOf(session), false, NOW)
		assert.strictEqual(row.activity, `Waits until ${THREE}`)
	})
})
