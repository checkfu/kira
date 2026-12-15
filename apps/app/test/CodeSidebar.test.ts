import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { DISPLAY } from "../src/CodeRows.ts"
import { CodeSidebar } from "../src/CodeSidebar.ts"
import { OPEN } from "../src/Sidebar.ts"
import { LiveIssues } from "../src/LiveIssues.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"
import type { Seeded } from "./world.ts"

// Code's sidebar on a real board in memory. Nothing there runs on a clock of
// its own: what the host says of a session reaches it on the workspace's pulse.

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
	it("says how many terminals close before it archives a session open on a machine", async () => {
		const machine = `machine_${"a".repeat(32)}`
		const { board, layer } = world((board) => {
			const bea = person(BEA, 3)
			board.machines.connect({ id: machine, name: "Studio" }, bea)
			board.code.start({ id: "s1", title: "Fix login", machine, harness: "codex" }, bea, "k1")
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
			yield* TestHost.settle
			assert.isTrue(archived())
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("shows how a session stands once the host has said so, with no clock of its own", async () => {
		const { board, layer, pulse } = world((board) => {
			board.code.host(
				{ id: "s1", title: "Fix login", project: null, prompt: "Fix the login bug" },
				person(BEA, 3),
				"k1",
				null,
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Sidebar, {})
			yield* page.expect(Locator.text("Fix login")).toExist()
			yield* page.expect(Locator.text("Starting")).toExist()
			// the host could not start it: said on the board, behind the page's back
			board.code.fail("s1", "refused", person(BEA, 4), "f1")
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

	it("says how each session stands in its row's own words: no two read alike", async () => {
		const { layer } = world(
			(board) => {
				const bea = person(BEA, 2)
				for (const id of ["h1", "h2", "h3", "h4", "h5", "h6", "h7"]) {
					board.code.host(
						{ id, title: `Session ${id}`, project: null, prompt: id },
						bea,
						`k${id}`,
						null,
					)
				}
				// h1..h3 fill her runs: at work, waiting on her, at rest
				for (const id of ["h1", "h2", "h3", "h5", "h6"]) {
					board.code.attach(id, `run_${id}`, bea, `a${id}`)
				}
				board.code.stood("h1", "working", 3)
				board.code.stood("h2", "waiting", 3)
				board.code.stood("h3", "idle", 3)
				// h4 could not start; h5 finished and h6 failed, neither looked over; h7 waits for a run to end
				board.code.fail("h4", "unreachable", bea, "f4")
				board.code.finished("h5", 4, "finished")
				board.code.finished("h6", 4, "failed")
			},
			["sonnet"],
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Sidebar, {})
			for (const name of [
				/Session h1, Working/u,
				/Session h2, Needs you/u,
				/Session h3, Ready for you/u,
				/Session h4, Didn't start/u,
				/Session h5, Finished, unread/u,
				/Session h6, Failed, unread/u,
				/Session h7, Queued/u,
			]) {
				yield* page.expect(HtmlLocator.role("link", { name })).toExist()
			}
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	it("says a finished session's open pull request, which is what is left to do about it", async () => {
		const { layer } = world(
			(board) => {
				const bea = person(BEA, 2)
				board.projects.create({ id: "p1", title: "Web" }, bea, "p1")
				board.projects.edit("p1", "repo", null, "https://github.com/acme/web", bea, "p1r")
				board.code.host(
					{ id: "h1", title: "Fix login", project: "p1", prompt: "Fix it" },
					bea,
					"k1",
					null,
				)
				board.code.attach("h1", "run_1", bea, "a1")
				board.code.finished("h1", 4, "finished")
				board.pullRequests.seen(
					{
						repo: "acme/web",
						number: 7,
						title: "Fix login",
						url: "https://github.com/acme/web/pull/7",
						state: "open",
						body: "",
						branch: "kira/h1",
					},
					100,
				)
			},
			["sonnet"],
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Sidebar, {})
			yield* page
				.expect(HtmlLocator.role("link", { name: /Fix login, Pull request open, unread/u }))
				.toExist()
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
			["sonnet"],
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Sidebar, {})
			yield* page.expect(Locator.text("Live one")).toExist()
			// one not looked over yet is in its own open group above, named for what its page offers
			// ("Mark reviewed"). SEEN: a session its person watched and ended themself was "Unread".
			const unseen = HtmlLocator.role("button", { name: /To review/u })
			yield* page.expect(HtmlLocator.role("button", { name: /Unread/u })).toBeAbsent()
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
			// the Display menu, an item among the sidebar's rows
			yield* page.click(HtmlLocator.role("button", { name: "Display" }))
			yield* page
				.expect(HtmlLocator.role("menuitemradio", { name: "Everyone’s sessions" }))
				.toHaveAttribute("aria-checked", "true")
			// grouped by project to begin with; by status is the other way, and there is no ungrouped one
			yield* page
				.expect(HtmlLocator.role("menuitemradio", { name: "Project" }))
				.toHaveAttribute("aria-checked", "true")
			yield* page.expect(HtmlLocator.role("menuitemradio", { name: "Status" })).toExist()
			yield* page.expect(HtmlLocator.role("menuitemradio", { name: "No grouping" })).toBeAbsent()
			yield* page.expect(HtmlLocator.role("menuitemradio", { name: "Repository" })).toBeAbsent()
			yield* page.click(HtmlLocator.role("menuitemradio", { name: "My sessions" }))
			// yours only: no Team, and Ended keeps yours
			yield* page.expect(team).toBeAbsent()
			yield* page.expect(Locator.text("Ada's live one")).toBeAbsent()
			yield* page.expect(Locator.text("Ada's over one")).toBeAbsent()
			yield* page.expect(Locator.text("My over one")).toExist()
			yield* page.expect(Locator.text("My live one")).toExist()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})
})

describe("Code's sidebar pins", () => {
	const ADA = "ada@example.com"
	const sessions = (board: Seeded) => {
		board.people.invite(ADA, person(BEA, 1))
		board.people.join(ADA, "Ada", person(ADA, 1))
		for (const [id, title, who] of [
			["h1", "First one", BEA],
			["h2", "Second one", BEA],
			["h3", "Ada's one", ADA],
		] as const) {
			board.code.host({ id, title, project: null, prompt: title }, person(who, 2), `k${id}`, null)
			board.code.attach(id, `run_${id}`, person(who, 2), `a${id}`)
			board.code.stood(id, "working", 3)
		}
	}
	const inGroup = (group: string, title: string) =>
		Locator.inside(HtmlLocator.role("list", { name: group }), Locator.text(title))

	it("pins a session of yours from its row and lets it go again, as a change that is recorded", async () => {
		const { board, layer } = world(sessions, ["sonnet"])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Sidebar, {})
			yield* page.expect(HtmlLocator.role("list", { name: "Pinned" })).toBeAbsent()
			// someone else's is not yours to pin
			yield* page.expect(HtmlLocator.role("button", { name: "Pin Ada's one" })).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Pin Second one" }))
			yield* TestHost.settle
			assert.isTrue(board.code.get("h2")?.pinned)
			// it moves to the top, out of the group it was in
			yield* page.expect(inGroup("Pinned", "Second one")).toExist()
			yield* page.expect(inGroup("No project", "Second one")).toBeAbsent()
			yield* page.expect(inGroup("No project", "First one")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Unpin Second one" }))
			yield* TestHost.settle
			assert.isFalse(board.code.get("h2")?.pinned)
			yield* page.expect(HtmlLocator.role("list", { name: "Pinned" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	it("keeps a pinned session on top under Status too, whatever its status", async () => {
		const { board, layer } = world(
			(board) => {
				sessions(board)
				board.code.edit("h1", "pinned", false, true, person(BEA, 4), "p1")
			},
			["sonnet"],
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Sidebar, {})
			yield* page.expect(inGroup("Pinned", "First one")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Display" }))
			yield* page.click(HtmlLocator.role("menuitemradio", { name: "Status" }))
			yield* page.expect(inGroup("Pinned", "First one")).toExist()
			yield* page.expect(inGroup("Working", "Second one")).toExist()
			yield* page.expect(inGroup("Working", "First one")).toBeAbsent()
			assert.isTrue(board.code.get("h1")?.pinned)
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})
})

describe("Code's sidebar grouped by status", () => {
	const ADA = "ada@example.com"
	it("lists what needs you first, then what works, what is ready to look over, what sleeps, the team's, and what is done", async () => {
		const { layer } = world(
			(board) => {
				board.people.invite(ADA, person(BEA, 1))
				board.people.join(ADA, "Ada", person(ADA, 1))
				const bea = person(BEA, 2)
				const ada = person(ADA, 2)
				for (const [id, title, who] of [
					["n1", "Waiting one", bea],
					["w1", "Working one", bea],
					["r1", "Resting one", bea],
					["d1", "Done one", bea],
					["u1", "Unseen one", bea],
					["t1", "Ada resting", ada],
					["t2", "Ada working", ada],
				] as const) {
					board.code.host({ id, title, project: null, prompt: title }, who, `k${id}`, null)
					board.code.attach(id, `run_${id}`, who, `a${id}`)
				}
				board.code.stood("n1", "waiting", 3)
				board.code.stood("w1", "working", 3)
				board.code.stood("r1", "idle", 3)
				board.code.stood("t1", "idle", 3)
				board.code.stood("t2", "working", 3)
				board.code.finished("d1", 4, "finished")
				board.code.finished("u1", 4, "finished")
				board.code.edit("d1", "reviewed", false, true, bea, "rd1")
			},
			["sonnet"],
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Sidebar, {})
			yield* page.click(HtmlLocator.role("button", { name: "Display" }))
			yield* page.click(HtmlLocator.role("menuitemradio", { name: "Status" }))
			const inGroup = (group: string, title: string) =>
				Locator.inside(HtmlLocator.role("list", { name: group }), Locator.text(title))
			yield* page.expect(inGroup("Needs you", "Waiting one")).toExist()
			yield* page.expect(inGroup("Working", "Working one")).toExist()
			// at work is at work, whoever's it is
			yield* page.expect(inGroup("Working", "Ada working")).toExist()
			yield* page.expect(inGroup("Ready for review", "Resting one")).toExist()
			yield* page.expect(inGroup("Ready for review", "Unseen one")).toExist()
			// someone else's that rests is nothing for the reader to do: under Team
			yield* page.expect(inGroup("Team", "Ada resting")).toExist()
			// what is done is folded away until opened
			yield* page
				.expect(HtmlLocator.role("button", { name: /Done/u }))
				.toHaveAttribute("aria-expanded", "false")
			yield* page.expect(Locator.text("Done one")).toBeAbsent()
			// and no group by project is left
			yield* page.expect(HtmlLocator.role("list", { name: "No project" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	it("says how many a folded group holds in its header", async () => {
		const { layer } = world(
			(board) => {
				const bea = person(BEA, 2)
				for (const id of ["d1", "d2", "d3"]) {
					board.code.host(
						{ id, title: `Done ${id}`, project: null, prompt: id },
						bea,
						`k${id}`,
						null,
					)
					board.code.attach(id, `run_${id}`, bea, `a${id}`)
					board.code.finished(id, 4, "finished")
					board.code.edit(id, "reviewed", false, true, bea, `r${id}`)
				}
			},
			["sonnet"],
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Sidebar, {})
			yield* page.click(HtmlLocator.role("button", { name: "Display" }))
			yield* page.click(HtmlLocator.role("menuitemradio", { name: "Status" }))
			yield* page.expect(HtmlLocator.role("button", { name: /Done.*3/u })).toExist()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})
})

/** The sidebar with Errors the page open. */
const OnErrors = Html.component({
	name: "OnErrors",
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
						CodeSidebar(h, {
							key: "sidebar",
							props: { current: null, home: false, machines: false, errors: true },
						}),
				}),
		}),
})

describe("Code's sidebar's Operator group", () => {
	const operator = HtmlLocator.role("button", { name: "Operator" })
	const errors = HtmlLocator.role("link", { name: "Errors" })
	const deploys = HtmlLocator.role("link", { name: "Deploys" })

	it("reads a sidebar an earlier build kept, with no Operator in it, as never pressed", () => {
		const { operator: _, ...kept } = Schema.encodeSync(CodeSidebar.model)({
			collapsed: ["Ended"],
			error: null,
			archiving: null,
			display: { ...DISPLAY, whose: "everyone" },
			operator: OPEN,
		})
		const read = Schema.decodeUnknownSync(CodeSidebar.model)(kept)
		assert.isNull(read.operator)
		assert.deepStrictEqual(read.collapsed, ["Ended"])
	})

	it("is folded at the foot until pressed, with Errors and Deploys inside", async () => {
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Sidebar, {})
			yield* page.expect(operator).toHaveAttribute("aria-expanded", "false")
			// with no sessions it holds rows only: the Code home says what starting one takes
			yield* page.expect(Locator.text("No sessions yet", { exact: false })).toBeAbsent()
			yield* page.expect(errors).toBeAbsent()
			yield* page.expect(deploys).toBeAbsent()
			yield* page.click(operator)
			yield* page.expect(errors).toHaveAttribute("href", "/errors")
			yield* page.expect(deploys).toHaveAttribute("href", "/deploys")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is open while one of its pages is the one open", async () => {
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(OnErrors, {})
			yield* page.expect(operator).toHaveAttribute("aria-expanded", "true")
			yield* page.expect(errors).toHaveAttribute("aria-current", "page")
			yield* page.expect(deploys).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
