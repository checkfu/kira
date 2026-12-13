import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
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
			yield* page.expect(Locator.text("Starting")).toExist()
			// the machine could not start it: a reading, which writes no history and still moves the pulse
			board.code.told("s1", "ended", person(BEA, 4), 4, "tool_missing")
			// time alone shows nothing new
			yield* TestClock.adjust("1 minute")
			yield* page.expect(Locator.text("Starting")).toExist()
			yield* pulse
			yield* TestHost.settle
			yield* TestClock.adjust("2 seconds")
			yield* page.expect(Locator.text("Didn't start")).toExist()
			yield* page.expect(Locator.text("Starting")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	it("keeps your sessions that are over in an Ended group, closed until opened", async () => {
		const { layer } = world(
			(board) => {
				const bea = person(BEA, 2)
				for (const [id, title] of [
					["h1", "Live one"],
					["h2", "Over one"],
					["h3", "Unseen one"],
				] as const) {
					board.code.host({ id, title, project: null, prompt: title }, bea, `k${id}`, null)
					board.code.attach(id, `run_${id}`, bea, `a${id}`)
				}
				board.code.stood("h1", "waiting", 3)
				board.code.finished("h2", 4, "finished")
				board.code.finished("h3", 4, "finished")
				// looked over: it waits in the closed group
				board.code.edit("h2", "reviewed", false, true, person(BEA, 5), "r2")
			},
			[],
			["sonnet"],
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Sidebar, {})
			yield* page.expect(Locator.text("Live one")).toExist()
			// one not looked over yet is in its own open group above, marked unread
			const unseen = HtmlLocator.role("button", { name: /To look over/u })
			yield* page.expect(unseen).toHaveAttribute("aria-expanded", "true")
			yield* page.expect(Locator.text("Unseen one")).toExist()
			const ended = HtmlLocator.role("button", { name: /Ended/u })
			yield* page.expect(ended).toHaveAttribute("aria-expanded", "false")
			yield* page.expect(Locator.text("Over one")).toBeAbsent()
			yield* page.click(ended)
			yield* page.expect(ended).toHaveAttribute("aria-expanded", "true")
			yield* page.expect(Locator.text("Over one")).toExist()
			yield* page.click(ended)
			yield* page.expect(Locator.text("Over one")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	it("shows everyone's sessions, the team's ended ones under Ended, until the Display menu asks for yours", async () => {
		const ADA = "ada@example.com"
		const { layer } = world(
			(board) => {
				board.people.invite(ADA, person(BEA, 1))
				board.people.join(ADA, "Ada", person(ADA, 1))
				for (const [id, title, who] of [
					["h1", "My live one", BEA],
					["h2", "My over one", BEA],
					["h3", "Ada's live one", ADA],
					["h4", "Ada's over one", ADA],
				] as const) {
					board.code.host(
						{ id, title, project: null, prompt: title },
						person(who, 2),
						`k${id}`,
						null,
					)
					board.code.attach(id, `run_${id}`, person(who, 2), `a${id}`)
				}
				board.code.stood("h1", "waiting", 3)
				board.code.stood("h3", "working", 3)
				board.code.finished("h2", 4, "finished")
				board.code.finished("h4", 4, "finished")
			},
			[],
			["sonnet"],
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Sidebar, {})
			const team = HtmlLocator.role("list", { name: "Team" })
			const ended = HtmlLocator.role("button", { name: /Ended/u })
			// everyone's, to begin with: the team's live ones under Team, and the ended ones of all
			yield* page.expect(Locator.text("My live one")).toExist()
			yield* page.expect(Locator.inside(team, Locator.text("Ada's live one"))).toExist()
			yield* page.click(ended)
			yield* page.expect(Locator.text("My over one")).toExist()
			yield* page.expect(Locator.text("Ada's over one")).toExist()
			// the Display menu, at the end of the heading's line
			yield* page.click(HtmlLocator.role("button", { name: "Display" }))
			yield* page
				.expect(HtmlLocator.role("menuitemradio", { name: "Everyone’s" }))
				.toHaveAttribute("aria-checked", "true")
			// this list groups by project: the menu offers no grouping
			yield* page.expect(HtmlLocator.role("menuitemradio", { name: "Repository" })).toBeAbsent()
			yield* page.click(HtmlLocator.role("menuitemradio", { name: "Mine" }))
			// yours only: no Team, and Ended keeps yours
			yield* page.expect(team).toBeAbsent()
			yield* page.expect(Locator.text("Ada's live one")).toBeAbsent()
			yield* page.expect(Locator.text("Ada's over one")).toBeAbsent()
			yield* page.expect(Locator.text("My over one")).toExist()
			yield* page.expect(Locator.text("My live one")).toExist()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})
})
