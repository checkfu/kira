import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestClock } from "effect/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { CodeSidebar } from "../src/CodeSidebar.ts"
import { LiveIssues } from "../src/LiveIssues.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, inTerminal, StageMessage, world } from "./world.ts"

// Code's sidebar on a real board in memory: one group per workspace, the
// sessions of no workspace under Other, Machines at the bottom. A row is a
// status dot and a title. Archived sessions are not here.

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
								props: { current: null, home: true, machines: false, pulls: false },
							}),
						),
				}),
		}),
})

describe("Code's sidebar", () => {
	it("names a failed start in the sidebar and its accessible link", async () => {
		const { layer } = world((board) => {
			const bea = person(BEA, 2)
			board.code.host({ id: "s1", title: "Retry fork", prompt: "Go" }, bea, "k1")
			board.code.fail("s1", "refused", bea, "k2")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Sidebar, {})
			yield* page.expect(HtmlLocator.role("link", { name: /Retry fork.*Didn't start/u })).toExist()
			yield* page.expect(Locator.text("Checks failed")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	}, 30_000)
	it("says how many terminals close before it archives a session open on a machine", async () => {
		const machine = `machine_${"a".repeat(32)}`
		const { board, layer } = world((board, sql) => {
			const bea = person(BEA, 3)
			board.machines.connect({ id: machine, name: "Studio" }, bea)
			board.machines.saidAcp(machine, true)
			board.code.start({ id: "s1", title: "Fix login", machine, harness: "acp" }, bea, "k1")
			inTerminal(sql, "s1")
			board.code.placed("s1", "t1", bea, "k2")
			board.codeTerminals.add({ id: "x1", tool: null }, "s1", bea, 4)
		})
		const archived = () => board.code.get("s1")?.archived
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Sidebar, {})
			yield* page.click(HtmlLocator.role("button", { name: /^Archive/u }))
			yield* page
				.expect(Locator.text("all 2 of its terminals close on Studio, once that machine is back."))
				.toExist()
			assert.isFalse(archived())
			yield* page.click(HtmlLocator.role("button", { name: "Archive and close" }))
			assert.isTrue(archived())
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// KIR-1477: an agent is not a terminal, and is not said to be one
	it("says an agent's session stops, with no terminal in it, and when the machine is away", async () => {
		const machine = `machine_${"a".repeat(32)}`
		const { layer } = world((board) => {
			const bea = person(BEA, 3)
			board.machines.connect({ id: machine, name: "Studio" }, bea)
			board.machines.saidAcp(machine, true)
			board.code.start(
				{ id: "s1", title: "Fix login", machine, harness: "acp", agent: "codex" },
				bea,
				"k1",
			)
			board.code.placed("s1", "acp", bea, "k2")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Sidebar, {})
			yield* page.click(HtmlLocator.role("button", { name: /^Archive/u }))
			yield* page
				.expect(
					Locator.text("Its agent stops on Studio, once that machine is back.", { exact: false }),
				)
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("groups its sessions by workspace, whoever started them", async () => {
		const { layer } = world((board) => {
			const bea = person(BEA, 2)
			board.projects.create({ id: "p1", title: "Web", code: true }, bea, "kp1")
			board.projects.create({ id: "p2", title: "Api", code: true }, bea, "kp2")
			board.code.host(
				{ id: "s1", title: "Fix login", project: "p1", prompt: "Fix it" },
				bea,
				"k1",
				null,
			)
			board.code.host(
				{ id: "s2", title: "Rate limit", project: "p2", prompt: "Add it" },
				bea,
				"k2",
				null,
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Sidebar, {})
			yield* page.expect(Locator.text("Web")).toExist()
			yield* page.expect(Locator.text("Fix login")).toExist()
			yield* page.expect(Locator.text("Api")).toExist()
			yield* page.expect(Locator.text("Rate limit")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("puts the sessions of no workspace under Other, only when there are any", async () => {
		const { board, layer, pulse } = world((board) => {
			const bea = person(BEA, 2)
			board.projects.create({ id: "p1", title: "Web", code: true }, bea, "kp1")
			board.code.host(
				{ id: "s1", title: "Fix login", project: "p1", prompt: "Fix it" },
				bea,
				"k1",
				null,
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Sidebar, {})
			yield* page.expect(Locator.text("Other")).toBeAbsent()
			board.code.host(
				{ id: "s2", title: "Loose ends", project: null, prompt: "Tidy" },
				person(BEA, 3),
				"k2",
				null,
			)
			yield* pulse
			yield* TestHost.settle
			yield* TestClock.adjust("2 seconds")
			yield* page.expect(Locator.text("Other")).toExist()
			yield* page.expect(Locator.text("Loose ends")).toExist()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	it("keeps archived sessions out, and the old groups and the display menu gone", async () => {
		const { layer } = world((board) => {
			const bea = person(BEA, 2)
			board.projects.create({ id: "p1", title: "Web", code: true }, bea, "kp1")
			board.code.host(
				{ id: "s1", title: "Fix login", project: "p1", prompt: "Fix it" },
				bea,
				"k1",
				null,
			)
			board.code.host(
				{ id: "s2", title: "Over and read", project: "p1", prompt: "Go" },
				bea,
				"k2",
				null,
			)
			board.code.attach("s2", "run_2", bea, "a2")
			board.code.finished("s2", 4, "finished")
			board.code.edit("s2", "reviewed", false, true, bea, "r2")
			board.code.edit("s1", "pinned", false, true, bea, "pn1")
			board.code.edit("s2", "archived", false, true, bea, "ar2")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Sidebar, {})
			yield* page.expect(Locator.text("Over and read")).toBeAbsent()
			for (const gone of ["Ended", "Team", "To review", "Pinned"]) {
				yield* page.expect(Locator.text(gone)).toBeAbsent()
			}
			yield* page.expect(HtmlLocator.role("button", { name: "Display" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})
})

describe("Code's sidebar's saved state", () => {
	it("reads one an earlier build kept, with Operator and a display in it, without either", () => {
		const read = Schema.decodeSync(CodeSidebar.model)({
			collapsed: ["p1"],
			error: null,
			archiving: null,
			display: { whose: "everyone", grouping: "status", foldWorking: false, facts: [] },
			operator: "shown",
		})
		assert.deepStrictEqual(read.collapsed, ["p1"])
		assert.strictEqual("operator" in read, false)
		assert.strictEqual("display" in read, false)
	})
})
