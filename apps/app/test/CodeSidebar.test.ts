import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Html } from "effect/ui/html"
import { HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { describe, it } from "vitest"
import { CodeSidebar } from "../src/CodeSidebar.ts"
import { LiveIssues } from "../src/LiveIssues.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// Code's sidebar on a real board in memory. Nothing there runs on a clock of
// its own: what a machine says reaches it on the workspace's pulse.

const STUDIO = `machine_${"a".repeat(32)}`

/** The sidebar as the shell draws it: under the words and the clock, beside what listens for the pulse. */
const Sidebar = Html.component({
	name: "Sidebar",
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
					view: () =>
						h.div.children(
							LiveIssues(h, { key: "live" }),
							CodeSidebar(h, {
								key: "sidebar",
								props: { current: null, home: true, machines: false },
							}),
						),
				}),
		}),
})

describe("Code's sidebar", () => {
	it("shows how a session stands once its machine has said so, with no clock of its own", async () => {
		const { board, layer, pulse } = world(
			(board) => {
				board.machines.connect({ id: STUDIO, name: "Studio" }, person(BEA, 2))
				board.code.start(
					{ id: "s1", title: "Fix login", machine: STUDIO, harness: "claude-code" },
					person(BEA, 3),
					"k1",
				)
			},
			[STUDIO],
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Sidebar, {})
			yield* page.expect(Locator.text("Fix login")).toExist()
			yield* page.expect(Locator.text("Starting on its machine")).toExist()
			// the machine could not start it: a reading, which writes no history and still moves the pulse
			board.code.told("s1", "ended", person(BEA, 4), 4, "tool_missing")
			// time alone shows nothing new
			yield* TestClock.adjust("1 minute")
			yield* page.expect(Locator.text("Starting on its machine")).toExist()
			yield* pulse
			yield* TestHost.settle
			yield* TestClock.adjust("2 seconds")
			yield* page.expect(Locator.text("Didn't start")).toExist()
			yield* page.expect(Locator.text("Starting on its machine")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})
})
