import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestClock } from "effect/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { CodeHelperSessions } from "../src/CodeHelperSessions.ts"
import { SendCode } from "../src/CodeSend.ts"
import { NowProvider } from "../src/Now.ts"
import { BEA, StageMessage, world } from "./world.ts"

// The sessions a session on a machine started, listed above its box with how each stands.

const STUDIO = `machine_${"a".repeat(32)}`

/** The list as the session's page draws it: under the clock. */
const Stage = Html.component({
	name: "HelperSessionsStage",
	props: Schema.Struct({ lead: Schema.String, mine: Schema.Boolean }),
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		NowProvider(h, {
			key: "now",
			view: () => CodeHelperSessions(h, { key: "started", props: h.props }),
		}),
})

/** A session that started two: one at work, one at rest; and one of its person's own beside them. */
const started = () =>
	world((board, sql) => {
		const bea = person(BEA, 3)
		board.machines.connect({ id: STUDIO, name: "Studio" }, bea)
		board.machines.saidAcp(STUDIO, true)
		for (const [id, title] of [
			["lead", "Plan it"],
			["one", "Build the form"],
			["two", "Write the tests"],
			["own", "Something else"],
		] as const) {
			board.code.start(
				{ id, title, machine: STUDIO, harness: "acp", agent: "claude", agentName: "Claude" },
				bea,
				`start ${id}`,
			)
			board.code.placed(id, `agent-${id}`, bea, `placed ${id}`)
			board.code.told(id, "working", bea, 4)
		}
		board.code.told("two", "idle", bea, 5)
		sql.run("UPDATE code_sessions SET started_by = 'lead' WHERE id IN ('one', 'two')")
	})

describe("the sessions a session started", () => {
	it("are each listed with how they stand, and one press stops those at work", async () => {
		const stopped: Array<readonly [string, string | null]> = []
		const { layer } = started()
		const sends = SendCode.toLayer(
			Effect.succeed(({ id, text }) =>
				Effect.sync(() => {
					stopped.push([id, text])
					return null
				}),
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, { lead: "lead", mine: true })
			yield* page.expect(HtmlLocator.role("link", { name: /Build the form.*Working/u })).toExist()
			yield* page.expect(HtmlLocator.role("link", { name: /Write the tests/u })).toExist()
			yield* page.expect(Locator.text("Something else")).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Stop all" }))
			assert.deepStrictEqual(stopped, [["one", null]])
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(Layer.merge(layer, sends), TestClock.layer())),
			Effect.runPromise,
		)
	})

	it("are a teammate's to read, not to stop, and nothing is shown for one that started none", async () => {
		const { layer } = started()
		await Effect.gen(function* () {
			const theirs = yield* HtmlPlay.make(Stage, { lead: "lead", mine: false })
			yield* theirs.expect(HtmlLocator.role("link", { name: /Build the form/u })).toExist()
			yield* theirs.expect(HtmlLocator.role("button", { name: "Stop all" })).toBeAbsent()
			const none = yield* HtmlPlay.make(Stage, { lead: "own", mine: true })
			yield* none.expect(Locator.text("Sessions it started")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})
})
