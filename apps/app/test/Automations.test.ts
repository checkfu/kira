import { AutomationGlance } from "@kira/board/Automations"
import type { Definition } from "@kira/board/Automations"
import type { Board } from "@kira/board/Board"
import type { Refused } from "@kira/board/Refused"
import { person } from "@kira/board/Values"
import { Clock, Deferred, Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Router } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { ONLY_GET_AGAIN } from "../src/AutomationBuilder.ts"
import { AutomationPage, stillTrue } from "../src/AutomationPage.ts"
import {
	ARCHIVE_MEANS,
	ARCHIVED_SAYS,
	STAYS_ON,
	TEST_WITHOUT_TURNING_ON,
	wouldWords,
} from "../src/AutomationPageWording.ts"
import {
	causeWords,
	EMAIL_STARTS_NOTHING,
	newerSaved,
	stepWords,
	triggerWords,
} from "../src/AutomationPageWords.ts"
import { cronWords } from "../src/ScheduleWords.ts"
import { hookAddress, MakeAutomationHook } from "../src/kira/Automations.ts"
import { GetDoor } from "../src/settings/Door.ts"
import { AutomationsPage, lastWords } from "../src/AutomationsPage.ts"
import { COULD_NOT_REACH, NO_STEP_FAILED, STEP_FAILED } from "../src/RunSteps.ts"
import { AutomationNewPage } from "../src/AutomationNewPage.ts"
import { AutomationCopyPage } from "../src/AutomationCopyPage.ts"
import {
	automationCopyHref,
	automationHref,
	automationsArchivedHref,
	automationNewHref,
	automationsHref,
	automationDraftingHref,
	botChatHref,
} from "../src/routes.ts"
import { draftAsk, draftingWords, titleFrom, UNTITLED } from "../src/PlainWordsDraft.ts"
import { DISCARDED, NOT_SAVED_YET } from "../src/UnsavedText.ts"
import { LiveIssues } from "../src/LiveIssues.ts"
import { NowProvider } from "../src/Now.ts"
import { ago } from "../src/Dates.ts"
import { readerTimeZone } from "../src/ui/uicontext/components/domain/Time.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { inStep, pickStep, stepSettings } from "./stepPanel.ts"
import { BEA, StageMessage, UNREACHED, world as worldOf } from "./world.ts"

// Automations on a real board in memory: the list, and one automation's page, where a person
// turns on the version shown with a policy for each step that reaches outside.

const BOT = `agent_${"c".repeat(32)}`
const BOT_AGAIN = `agent_${"d".repeat(32)}`
const MADE = `agent_${"e".repeat(32)}`

/** A workspace with an agent service, as most of these have: one with none is given no models. */
const world = (...[seed, models = ["anthropic/model-1"], ...rest]: Parameters<typeof worldOf>) =>
	worldOf(seed, models, ...rest)

const morning: Definition = {
	trigger: { kind: "schedule", cron: "0 9 * * 1-5", timezone: "Europe/London" },
	start: "summarize",
	steps: {
		summarize: { kind: "agent", prompt: "Summarize yesterday's issues.", next: "post" },
		post: {
			kind: "web",
			method: "POST",
			url: "https://hooks.example.com/{{trigger.day}}",
			next: null,
		},
	},
	bot: BOT,
	budget: 200,
}

const TheList = Html.component({
	name: "TheList",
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
					view: () => AutomationsPage(h, { key: "page", props: {} }),
				}),
		}),
})

/** The list as the sidebar's On opens it: the turned-on automations only. */
const TheOnList = Html.component({
	name: "TheOnList",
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
					view: () => AutomationsPage(h, { key: "page", props: { on: true } }),
				}),
		}),
})

/** The list as the sidebar's Archived opens it: the archived automations only. */
const TheArchivedList = Html.component({
	name: "TheArchivedList",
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
					view: () => AutomationsPage(h, { key: "page", props: { archived: true } }),
				}),
		}),
})

const TheNew = Html.component({
	name: "TheNew",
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
					view: () => AutomationNewPage(h, { key: "page", props: {} }),
				}),
		}),
})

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

/** The same page beside what listens to the workspace's pulse, so it reads again as the app does. */
const TheAutomationLive = Html.component({
	name: "TheAutomationLive",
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
							AutomationPage(h, { key: "page", props: { id: "a1" } }),
						),
				}),
		}),
})

/** The page opened just after a bot was asked to draft it in chat_00000001, as the address says. */
const TheAutomationDrafting = Html.component({
	name: "TheAutomationDrafting",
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
							AutomationPage(h, { key: "page", props: { id: "a1", drafting: "chat_00000001" } }),
						),
				}),
		}),
})

/** The runs a page has read: one, standing as told. */
const oneRun = (state: string) => [{ id: "a1.1", state }]

/** A flow of steps Kira runs itself, and one with a step that needs the agent service. */
const inKira: Definition = {
	trigger: { kind: "manual" },
	start: "pause",
	steps: { pause: { kind: "wait", seconds: 5, next: null } },
	bot: BOT,
	budget: 0,
}
const needingHost: Definition = {
	...inKira,
	start: "pause",
	steps: {
		pause: { kind: "wait", seconds: 5, next: "ask" },
		ask: { kind: "agent", prompt: "Say hi.", next: null },
	},
}

/** An automation `a1` with a saved version, turned on or not. */
const made = (board: Board, definition: Definition, on: boolean) => {
	board.bots.connect(BOT, "Claude", person(BEA, 2))
	board.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
	const saved = board.automations.saveDraft("a1", 0, definition, person(BEA, 4), "d1")
	if (on) {
		board.automations.turnOn("a1", 1, saved.digest, {}, person(BEA, 5), "on")
	}
}

const NEEDS = "needs the agent service"

describe("automations on a workspace with no agents' host", () => {
	it("says nothing on the list while none that is on needs the agent service", async () => {
		const { layer } = world(() => {}, [])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheList, {})
			yield* page.expect(Locator.text(NEEDS, { exact: false })).toBeAbsent()
			// a definition is still worth keeping before there is a host
			yield* page.expect(HtmlLocator.role("button", { name: "New automation" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		// one that is on and runs in Kira itself, and one that needs the service but is not on
		const kept = world((board) => made(board, inKira, true), [])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheList, {})
			yield* page.expect(Locator.text(NEEDS, { exact: false })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(kept.layer), Effect.runPromise)
		const drafted = world((board) => made(board, needingHost, false), [])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheList, {})
			yield* page.expect(Locator.text(NEEDS, { exact: false })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(drafted.layer), Effect.runPromise)
	})

	it("says on the list that an automation that is on needs it", async () => {
		const { layer } = world((board) => made(board, needingHost, true), [])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheList, {})
			yield* page
				.expect(Locator.text("An automation that is on needs the agent service", { exact: false }))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("names the step that needs it on the automation's own page, and says nothing of one that runs in Kira", async () => {
		const { layer } = world((board) => made(board, needingHost, false), [])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page
				.expect(Locator.text("Step 2, Bot, needs the agent service, and this workspace has none."))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const here = world((board) => made(board, inKira, false), [])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page.expect(Locator.text(NEEDS, { exact: false })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(here.layer), Effect.runPromise)
	})

	// SEEN: posts and a loop, saved with nothing wrong, under "Turn on version 1". Pressing it was
	// refused in the very words that stood above it, so nothing on the page changed
	it("offers no press the board would refuse: the reason stands, and a step Kira runs is still tested", async () => {
		const looping: Definition = {
			...inKira,
			steps: {
				pause: { kind: "wait", seconds: 5, next: "each" },
				each: { kind: "loop", items: "{{trigger.body.names}}", max: 5, each: "post", next: null },
				post: {
					kind: "act",
					command: "MessagePost",
					input: { channel: "general", body: "Hi {{trigger.item}}" },
					next: null,
				},
			},
		}
		const turnsOn = HtmlLocator.role("button", { name: "Turn on version 1" })
		const { layer } = world((board) => made(board, looping, false), [])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page
				.expect(
					Locator.text("needs the agent service, and this workspace has none.", { exact: false }),
				)
				.toExist()
			yield* page.expect(turnsOn).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "Run now" })).toBeAbsent()
			yield* page.expect(Locator.text("Test to here")).toHaveCount(1)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		// one Kira runs itself is turned on here, and one with a host that only didn't answer is too
		for (const offered of [
			world((board) => made(board, inKira, false), []),
			world((board) => made(board, looping, false), UNREACHED),
		]) {
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheAutomation, {})
				yield* page.expect(turnsOn).toExist()
			}).pipe(Effect.scoped, Effect.provide(offered.layer), Effect.runPromise)
		}
	})

	it("says nothing of it where there is a host", async () => {
		const { layer } = world((board) => made(board, needingHost, true), ["anthropic/model-1"])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheList, {})
			yield* page.expect(Locator.text(NEEDS, { exact: false })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("automations on a workspace whose agents' host does not answer", () => {
	it("says on the list that one that is on needs it and it did not answer, not that none is set up", async () => {
		const { layer } = world((board) => made(board, needingHost, true), UNREACHED)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheList, {})
			yield* page.expect(Locator.text("didn't answer", { exact: false })).toExist()
			yield* page.expect(Locator.text("has none", { exact: false })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("names the step on an automation's own page too", async () => {
		const { layer } = world((board) => made(board, needingHost, false), UNREACHED)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page
				.expect(
					Locator.text("Step 2, Bot, needs the agent service, which didn't answer", {
						exact: false,
					}),
				)
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("a webhook's address", () => {
	it("is on the public door where the app knows it, and on the app's own address where it does not", () => {
		const path = "/api/hooks/automation/a1/secret"
		// no sign-in stands in front of the door: an outside service can reach it
		assert.strictEqual(
			hookAddress("https://kira-door-x.example.workers.dev/", "https://kira-app-x.example", path),
			`https://kira-door-x.example.workers.dev${path}`,
		)
		assert.strictEqual(
			hookAddress(null, "https://kira.example", path),
			`https://kira.example${path}`,
		)
	})
})

describe("the automations page", () => {
	it("says what an automation is when there are none", async () => {
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheList, {})
			yield* page.expect(Locator.text("No automations yet")).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "New automation" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("lists only the turned-on ones under On", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			made.automations.create({ id: "a2", title: "Evening digest" }, person(BEA, 3), "a2")
			const saved = made.automations.saveDraft("a1", 0, morning, person(BEA, 4), "d1")
			made.automations.turnOn("a1", 1, saved.digest, {}, person(BEA, 5), "on")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheOnList, {})
			yield* page.expect(Locator.text("Morning summary")).toExist()
			yield* page.expect(Locator.text("Evening digest")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// KIR-671: a long list is found by typing, as the reference's is
	it("narrows the list to what the words find, in a name or what it says it does", async () => {
		const { layer } = world((made) => {
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			made.automations.create({ id: "a2", title: "Evening digest" }, person(BEA, 3), "a2")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheList, {})
			yield* page.expect(Locator.text("Evening digest")).toExist()
			yield* page.type(HtmlLocator.label("Find an automation"), "morn")
			yield* page.expect(Locator.text("Morning summary")).toExist()
			yield* page.expect(Locator.text("Evening digest")).toBeAbsent()
			yield* page.type(HtmlLocator.label("Find an automation"), "mornzzz")
			yield* page.expect(Locator.text("No automation matches “mornzzz”")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Clear find" }))
			yield* page.expect(Locator.text("Evening digest")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("makes nothing on New automation: it opens a new one's page", async () => {
		const { board, layer } = world(() => {})
		const at = await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheList, {})
			yield* page.click(HtmlLocator.role("button", { name: "New automation" }))
			const router = yield* Router.Router
			return router.location().url
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(at, automationNewHref())
		assert.strictEqual(board.automations.list().length, 0)
	})

	it("lists one with its state and draft", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			made.automations.saveDraft("a1", 0, morning, person(BEA, 4), "d1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheList, {})
			yield* page
				.expect(HtmlLocator.role("link", { name: /Morning summary/u }))
				.toHaveAttribute("href", "/automation/a1")
			yield* page.expect(Locator.text("Version 1")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says each one's bot and how it last ran, failing ones first", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			const saved = made.automations.saveDraft("a1", 0, morning, person(BEA, 4), "d1")
			made.automations.turnOn("a1", 1, saved.digest, {}, person(BEA, 5), "on")
			made.automations.runNow("a1", person(BEA, 6), "k1")
			made.automations.ended("a1.1", "failed", 0, 7)
			made.automations.create({ id: "a2", title: "Newer and off" }, person(BEA, 8), "a2")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheList, {})
			yield* page.expect(Locator.text("Failing · 1 in a row")).toExist()
			yield* page.expect(Locator.text("Bea via Claude")).toExist()
			yield* page.expect(Locator.text("Failed · ", { exact: false })).toExist()
			yield* page.expect(Locator.text("Not run yet")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN: tested with "Test to here", its row still said only "Not run yet"
	it("says when one that has not run was tested, and only its run once it has run", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Tested only" }, person(BEA, 3), "a1")
			made.automations.saveDraft("a1", 0, morning, person(BEA, 4), "d1")
			made.automations.runNow("a1", person(BEA, 5), "t1", { dry: true, version: 1 })
			made.automations.ended("a1.1", "done", 0, 6)
			made.automations.create({ id: "a2", title: "Tested and run" }, person(BEA, 7), "a2")
			const saved = made.automations.saveDraft("a2", 0, morning, person(BEA, 8), "d2")
			made.automations.runNow("a2", person(BEA, 9), "t2", { dry: true, version: 1 })
			made.automations.ended("a2.1", "done", 0, 10)
			made.automations.turnOn("a2", 1, saved.digest, {}, person(BEA, 11), "on")
			made.automations.runNow("a2", person(BEA, 12), "k2")
			made.automations.ended("a2.2", "done", 0, 13)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheList, {})
			const tested = HtmlLocator.role("row", { name: /Tested only/u })
			const ran = HtmlLocator.role("row", { name: /Tested and run/u })
			yield* page
				.expect(Locator.inside(tested, Locator.text("Not run yet · tested ", { exact: false })))
				.toExist()
			// once it has run, its run is all it says
			yield* page.expect(Locator.inside(ran, Locator.text("Done · ", { exact: false }))).toExist()
			yield* page
				.expect(Locator.inside(ran, Locator.text("· tested", { exact: false })))
				.toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// for minutes after a deploy an old server answers a new page: its glance has no last test
	it("says plain Not run yet for a glance from a server that does not say when it was tested", () => {
		const old = Schema.decodeSync(AutomationGlance)({
			id: "a1",
			bot: null,
			lastRun: null,
			nextRunAt: null,
			spentToday: 0,
			spentMonth: 0,
		})
		assert.strictEqual(lastWords(old, 100), "Not run yet")
	})
})

describe("a new automation", () => {
	it("names its first step for what it does, and heads plain words only where there is a field", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheNew, {})
			yield* page.expect(HtmlLocator.role("listitem", { name: "Step 1, Ask a bot" })).toExist()
			yield* inStep(
				page,
				"Ask a bot",
				page.expect(HtmlLocator.label("Step 1's name")).toHaveValue("Ask a bot"),
			)
			// none of theirs lives in Kira to draft it: a line says how to get one, under no heading
			yield* page
				.expect(Locator.text("One of your own bots can draft it from what you say"))
				.toExist()
			yield* page.expect(Locator.text("Write it in plain words")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is made by its first save, named, with that draft as its first version", async () => {
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
		})
		const at = await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheNew, {})
			yield* page.type(HtmlLocator.label("Name"), "Morning summary")
			yield* inStep(
				page,
				"Ask a bot",
				page.type(HtmlLocator.label("What its bot is asked"), "Summarize yesterday's issues."),
			)
			assert.strictEqual(board.automations.list().length, 0)
			yield* page.click(HtmlLocator.role("button", { name: "Save draft" }))
			const router = yield* Router.Router
			return router.location().url
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const [made] = board.automations.list()
		assert.deepStrictEqual([made?.title, made?.latest, made?.on], ["Morning summary", 1, false])
		assert.deepStrictEqual(board.automations.version(made?.id ?? "", 1)?.definition.steps, {
			ask_a_bot: { kind: "agent", prompt: "Summarize yesterday's issues.", next: null },
		})
		assert.strictEqual(at, automationHref(made?.id ?? ""))
	})

	it("starts from a ready draft, filled in to change and save", async () => {
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheNew, {})
			yield* page.click(HtmlLocator.role("button", { name: "Weekly digest" }))
			yield* page.expect(HtmlLocator.label("Name")).toHaveValue("Weekly digest")
			yield* page.expect(Locator.text("Runs every Monday at 9:00", { exact: false })).toExist()
			// picked, the choices stay, the one picked pressed
			yield* page
				.expect(HtmlLocator.role("button", { name: "Weekly digest" }))
				.toHaveAttribute("aria-pressed", "true")
			yield* inStep(
				page,
				"Digest",
				page.type(HtmlLocator.label("What its bot is asked"), "Write this week's digest, short."),
			)
			yield* page.click(HtmlLocator.role("button", { name: "Save draft" }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const [made] = board.automations.list()
		const saved = board.automations.version(made?.id ?? "", 1)
		assert.strictEqual(made?.title, "Weekly digest")
		assert.deepStrictEqual(saved?.definition.trigger, {
			kind: "schedule",
			cron: "0 9 * * 1",
			timezone: readerTimeZone(),
		})
		const digest = saved?.definition.steps["digest"]
		assert.isTrue(digest?.kind === "agent" && digest.prompt === "Write this week's digest, short.")
		assert.deepStrictEqual(saved?.problems, [])
	})

	it("starts a webhook that files an issue from what it was sent, keeping a name typed", async () => {
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheNew, {})
			yield* page.type(HtmlLocator.label("Name"), "Bug reports")
			yield* page.click(HtmlLocator.role("button", { name: "Issue from a webhook" }))
			yield* page.expect(HtmlLocator.label("Name")).toHaveValue("Bug reports")
			yield* page.expect(Locator.text(WEBHOOK_NOTE, { exact: false })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Save draft" }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const [made] = board.automations.list()
		const saved = board.automations.version(made?.id ?? "", 1)
		assert.strictEqual(made?.title, "Bug reports")
		assert.deepStrictEqual(saved?.definition.trigger, { kind: "webhook" })
		const file = saved?.definition.steps["file_issue"]
		assert.isTrue(file?.kind === "agent" && file.prompt.includes("{{trigger.body}}"))
	})

	it("starts a daily summary whose second step posts what the first wrote", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheNew, {})
			yield* page.click(HtmlLocator.role("button", { name: "Daily summary" }))
			yield* page.expect(Locator.text("Runs every day at 9:00", { exact: false })).toExist()
			yield* page.expect(HtmlLocator.role("listitem", { name: "Step 2, Post summary" })).toExist()
			yield* inStep(
				page,
				"Write summary",
				page.expect(Locator.text("Post summary takes what it gives", { exact: false })).toExist(),
			)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("keeps the ready drafts, and asks before one goes over a changed draft", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
		})
		const replace = HtmlLocator.role("dialog", { name: "Start from Weekly digest?" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheNew, {})
			// unchanged since it was picked: another goes in its place at once, renamed for it
			yield* page.click(HtmlLocator.role("button", { name: "Daily summary" }))
			yield* page.click(HtmlLocator.role("button", { name: "Weekly digest" }))
			yield* page.expect(replace).toBeAbsent()
			yield* page.expect(HtmlLocator.label("Name")).toHaveValue("Weekly digest")
			yield* page.expect(HtmlLocator.role("listitem", { name: "Step 1, Digest" })).toExist()
			// changed since: what was written is only put over after a yes
			yield* inStep(page, "Digest", page.type(HtmlLocator.label("What its bot is asked"), "Mine."))
			yield* page.click(HtmlLocator.role("button", { name: "Daily summary" }))
			const asked = HtmlLocator.role("dialog", { name: "Start from Daily summary?" })
			yield* page.expect(asked).toExist()
			yield* page.click(Locator.inside(asked, HtmlLocator.role("button", { name: "Cancel" })))
			yield* inStep(
				page,
				"Digest",
				page.expect(HtmlLocator.label("What its bot is asked")).toHaveValue("Mine."),
			)
			yield* page.expect(HtmlLocator.label("Name")).toHaveValue("Weekly digest")
			yield* page.click(HtmlLocator.role("button", { name: "Daily summary" }))
			yield* page.click(HtmlLocator.role("button", { name: "Replace the draft" }))
			yield* page.expect(HtmlLocator.label("Name")).toHaveValue("Daily summary")
			yield* page.expect(HtmlLocator.role("listitem", { name: "Step 2, Post summary" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("asks before a ready draft goes over the blank one once it is written in", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheNew, {})
			yield* inStep(
				page,
				"Ask a bot",
				page.type(HtmlLocator.label("What its bot is asked"), "Mine."),
			)
			yield* page.expect(HtmlLocator.role("group", { name: "Start from" })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Weekly digest" }))
			yield* page
				.expect(HtmlLocator.role("dialog", { name: "Start from Weekly digest?" }))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says a schedule in words, its cron line behind a disclosure opened for one it can't name", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
		})
		const opened = Locator.and(Locator.tag("details"), Locator.attr("open"))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheNew, {})
			yield* page.click(HtmlLocator.role("button", { name: "Daily summary" }))
			// the plain schedule first, as its page says it
			yield* page
				.expect(
					Locator.and(HtmlLocator.role("option", { name: "Every day" }), Locator.attr("selected")),
				)
				.toExist()
			yield* page.expect(HtmlLocator.label("At")).toHaveValue("09:00")
			yield* page.expect(Locator.text("Runs every day at 9:00", { exact: false })).toExist()
			// another time of day is picked, not written
			yield* page.type(HtmlLocator.label("At"), "16:52")
			yield* page.expect(Locator.text("Runs every day at 16:52", { exact: false })).toExist()
			yield* page.expect(HtmlLocator.label("As a cron line")).toHaveValue("52 16 * * *")
			yield* page.expect(opened).toBeAbsent()
			yield* page
				.expect(Locator.inside(Locator.tag("details"), HtmlLocator.label("As a cron line")))
				.toExist()
			yield* page.expect(opened).toBeAbsent()
			yield* page.type(HtmlLocator.label("As a cron line"), "30 7 * * 2")
			yield* page.expect(Locator.text("Runs every Tuesday at 7:30", { exact: false })).toExist()
			yield* page.expect(opened).toExist()
			yield* page.expect(HtmlLocator.label("At")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("reads what a step fills in when it runs in words under its field, keeping what is written", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheNew, {})
			yield* page.click(HtmlLocator.role("button", { name: "Daily summary" }))
			yield* inStep(
				page,
				"Post summary",
				page.expect(Locator.text("Uses what step 1, Write summary, wrote.")).toExist(),
			)
			// the first fills in nothing, and says nothing
			yield* inStep(
				page,
				"Write summary",
				page.expect(Locator.text("Uses", { exact: false })).toBeAbsent(),
			)
			yield* page.click(HtmlLocator.role("button", { name: "Issue from a webhook" }))
			yield* inStep(
				page,
				"File issue",
				page.expect(Locator.text("Uses what started it.")).toExist(),
			)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("puts what any step before gave in a step, not only the one just before", async () => {
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheNew, {})
			yield* page.click(HtmlLocator.role("button", { name: "Add a step at the end" }))
			yield* pickStep(page, "Flow", "Bot")
			yield* page.click(HtmlLocator.role("button", { name: "Add a step at the end" }))
			yield* pickStep(page, "Flow", "Bot")
			// the second has one step before it: that one is offered as it was
			yield* inStep(
				page,
				"Ask a bot 2",
				page
					.expect(
						HtmlLocator.role("button", {
							name: "Put what the step before gave in Ask a bot 2's prompt",
						}),
					)
					.toExist(),
			)
			// the third has two: each is offered by its number and name
			yield* inStep(
				page,
				"Ask a bot 3",
				Effect.gen(function* () {
					yield* page.click(HtmlLocator.role("button", { name: "+ What a step before gave" }))
					yield* page
						.expect(HtmlLocator.role("menuitem", { name: "Step 2, Ask a bot 2" }))
						.toExist()
					yield* page.click(HtmlLocator.role("menuitem", { name: "Step 1, Ask a bot" }))
				}),
			)
			yield* page.click(HtmlLocator.role("button", { name: "Save draft" }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const [made] = board.automations.list()
		const saved = board.automations.version(made?.id ?? "", 1)
		const third = saved?.definition.steps["ask_a_bot_3"]
		assert.deepStrictEqual(
			third?.kind === "agent" ? third.prompt : third,
			"{{nodes.ask_a_bot.output.text}}",
		)
		// the one before it has nothing for its bot yet: that is said, not left to fail every run
		assert.deepStrictEqual(
			saved?.problems.map((problem) => problem.step),
			["ask_a_bot_2"],
		)
	})

	it("names each of a person's bots apart under Runs as", async () => {
		const { layer } = world((made) => {
			// one app, connected twice by one person
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.bots.connect(BOT_AGAIN, "Claude", person(BEA, 3))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheNew, {})
			yield* page
				.expect(HtmlLocator.role("option", { name: /^Claude · connected .* · …cccc$/u }))
				.toExist()
			yield* page
				.expect(HtmlLocator.role("option", { name: /^Claude · connected .* · …dddd$/u }))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("offers only a bot that can run one, and starts on it: the saved draft can be tried", async () => {
		const { board, layer } = world((made) => {
			// the first of theirs has signed out; the second can run it
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.bots.disconnect(BOT, person(BEA, 3))
			made.bots.connect(BOT_AGAIN, "Codex", person(BEA, 4))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheNew, {})
			yield* page.expect(HtmlLocator.role("option", { name: /^Codex/u })).toExist()
			yield* page.expect(HtmlLocator.role("option", { name: /^Claude/u })).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Save draft" }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const [made] = board.automations.list()
		const saved = board.automations.version(made?.id ?? "", 1)
		assert.deepStrictEqual([saved?.definition.bot, saved?.problems], [BOT_AGAIN, []])
		// tried, as its page offers once it has no problems
		assert.deepStrictEqual(
			board.automations.runNow(made?.id ?? "", person(BEA, 9), "try", { dry: true, version: 1 })
				.outcome,
			"admitted",
		)
	})

	it("saves a first draft that runs as a bot made here, typed into at once", async () => {
		const { board, layer } = world((made) => {
			made.hosted.make(
				{ id: MADE, name: "Max", emoji: "🦊", instructions: "" },
				person(BEA, 3),
				null,
			)
			made.hosted.made(MADE, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheNew, {})
			yield* inStep(
				page,
				"Ask a bot",
				page.type(HtmlLocator.label("What its bot is asked"), "Say hello."),
			)
			yield* page.click(HtmlLocator.role("button", { name: "Save draft" }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const [made] = board.automations.list()
		assert.strictEqual(board.automations.version(made?.id ?? "", 1)?.definition.bot, MADE)
	})

	// SEEN: it said its address was made once it was turned on; nothing makes one but Make a new address
	it("says where a webhook's address is made, once one is picked to start it", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheNew, {})
			yield* page.change(HtmlLocator.label("What starts it"), "webhook")
			yield* page.expect(Locator.text(WEBHOOK_NOTE)).toExist()
			yield* page
				.expect(Locator.text("Its address is made once it's turned on.", { exact: false }))
				.toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("picks a schedule by name, and offers a start by email", async () => {
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheNew, {})
			yield* page
				.expect(HtmlLocator.role("option", { name: "When its address gets an email" }))
				.toExist()
			yield* page.change(HtmlLocator.label("What starts it"), "schedule")
			yield* page.change(HtmlLocator.label("How often"), "monday")
			yield* page.expect(Locator.text("Runs every Monday at 9:00", { exact: false })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Save draft" }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const [made] = board.automations.list()
		const trigger = board.automations.version(made?.id ?? "", 1)?.definition.trigger
		assert.deepStrictEqual(trigger?.kind === "schedule" ? trigger.cron : trigger?.kind, "0 9 * * 1")
	})

	it("says before the save that no bot can run one, with where to make one", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.bots.set(BOT, "paused", true, person(BEA, 3))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheNew, {})
			yield* page.expect(HtmlLocator.role("option", { name: "No bot can run it" })).toExist()
			yield* page
				.expect(HtmlLocator.role("link", { name: "Make or resume one under Bots" }))
				.toHaveAttribute("href", "/bots/yours")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// under deploy skew a board from before takes the automation and drops its draft
	it("saves its draft to one a board made without it, and opens it", async () => {
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			// the board as it was before: it makes the automation and says nothing of a definition
			const create = made.automations.create
			Object.assign(made.automations, {
				create: (
					given: Parameters<typeof create>[0],
					actor: Parameters<typeof create>[1],
					key: string,
				) => {
					const { definition: _, ...without } = given
					return create(without, actor, key)
				},
			})
		})
		const at = await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheNew, {})
			yield* page.type(HtmlLocator.label("Name"), "Morning summary")
			yield* inStep(
				page,
				"Ask a bot",
				page.type(HtmlLocator.label("What its bot is asked"), "Summarize yesterday's issues."),
			)
			yield* page.click(HtmlLocator.role("button", { name: "Save draft" }))
			const router = yield* Router.Router
			return router.location().url
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const [made] = board.automations.list()
		assert.strictEqual(board.automations.list().length, 1)
		assert.strictEqual(made?.latest, 1)
		assert.deepStrictEqual(board.automations.version(made?.id ?? "", 1)?.definition.steps, {
			ask_a_bot: { kind: "agent", prompt: "Summarize yesterday's issues.", next: null },
		})
		assert.strictEqual(at, automationHref(made?.id ?? ""))
	})

	it("builds a step that does something in Kira by picking its app and action, and filling its fields", async () => {
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.channels.create({ id: "chn_bugs", title: "bugs" }, person(BEA, 3), "c-bugs")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheNew, {})
			yield* page.click(HtmlLocator.role("button", { name: /^Add a step at the end$/u }))
			yield* pickStep(page, "Chat", "Post a message")
			yield* inStep(
				page,
				"Post a message",
				page.change(HtmlLocator.label("Channel (optional)"), "bugs"),
			)
			yield* inStep(
				page,
				"Post a message",
				page.type(HtmlLocator.label("Body"), "New bug: {{trigger.body.title}}"),
			)
			yield* page.expect(Locator.text("Post a message in Kira", { exact: false })).toBeAbsent()
			yield* page.expect(Locator.text("Post a message: New bug: title", { exact: false })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Save draft" }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const [made] = board.automations.list()
		const steps = board.automations.version(made?.id ?? "", 1)?.definition.steps
		assert.deepStrictEqual(steps?.["post_a_message"], {
			kind: "act",
			command: "MessagePost",
			input: { channel: "bugs", body: "New bug: {{trigger.body.title}}" },
			next: null,
		})
	})

	// KIR-671: what starts it is found by typing, across the apps and their events
	it("finds what starts it by typing, and sets the app and event at once", async () => {
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheNew, {})
			yield* page.click(HtmlLocator.role("button", { name: "Find what starts it" }))
			yield* page.type(HtmlLocator.label("Find what starts it…"), "past its sla")
			yield* page.click(HtmlLocator.role("menuitem", { name: /An issue is past its SLA/u }))
			yield* page.click(HtmlLocator.role("button", { name: "Save draft" }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const [made] = board.automations.list()
		const trigger = board.automations.version(made?.id ?? "", 1)?.definition.trigger
		assert.deepStrictEqual(trigger?.kind === "event" && [trigger.on, trigger.when], [
			"issue",
			{ kind: "happens", event: "sla_breached" },
		])
	})

	// KIR-671: the step list is searched by what a step does, across every app, not walked app by app
	it("finds a step by typing what it does, across the apps", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheNew, {})
			yield* page.click(HtmlLocator.role("button", { name: /^Add a step at the end$/u }))
			yield* page.type(HtmlLocator.label("Find a step…"), "post a mess")
			yield* page.click(HtmlLocator.role("menuitem", { name: /Post a message/u }))
			yield* page.expect(Locator.text("Step 2 · Post a message", { exact: false })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// KIR-671: the fields a step can take from the run are found by typing, as its steps are
	it("finds a field of what started it by typing, in the step's field", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheNew, {})
			yield* page.change(HtmlLocator.label("What starts it"), "webhook")
			yield* page.type(
				HtmlLocator.label("A sample of what it receives (optional)"),
				'{"customer":{"email":"a@b.test"},"order":{"total":5}}',
			)
			yield* inStep(
				page,
				"Ask a bot",
				Effect.gen(function* () {
					yield* page.click(HtmlLocator.role("button", { name: "+ What started it" }))
					yield* page.type(
						HtmlLocator.label("Find what started it for Ask a bot's prompt…"),
						"email",
					)
					yield* page.click(HtmlLocator.role("menuitem", { name: /customer › email/u }))
					yield* page.expect(Locator.text("customer › email")).toExist()
				}),
			)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("offers a webhook's sample fields to a step, beside the whole delivery", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheNew, {})
			yield* page.change(HtmlLocator.label("What starts it"), "webhook")
			yield* page.type(
				HtmlLocator.label("A sample of what it receives (optional)"),
				'{"customer":{"email":"a@b.test"}}',
			)
			yield* inStep(
				page,
				"Ask a bot",
				Effect.gen(function* () {
					yield* page.click(HtmlLocator.role("button", { name: "+ What started it" }))
					yield* page
						.expect(HtmlLocator.role("menuitem", { name: "Its customer › email" }))
						.toExist()
					yield* page.click(HtmlLocator.role("menuitem", { name: "Its customer › email" }))
					// the field keeps the same text; it is drawn as a chip while it is edited
					yield* page
						.expect(HtmlLocator.role("textbox", { name: "What its bot is asked, part 1" }))
						.toHaveValue("Say what this automation does. ")
					yield* page.expect(Locator.text("customer › email")).toExist()
					yield* page.click(HtmlLocator.role("button", { name: "Take out customer › email" }))
					yield* page.expect(Locator.text("customer › email")).toBeAbsent()
					yield* page
						.expect(HtmlLocator.role("textbox", { name: "What its bot is asked" }))
						.toHaveValue("Say what this automation does. ")
				}),
			)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("an if's rule is a comparison of values, placed in its path", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheNew, {})
			yield* page.click(HtmlLocator.role("button", { name: /^Add a step at the end$/u }))
			yield* pickStep(page, "Flow", "If")
			yield* page.click(HtmlLocator.role("button", { name: "Compare values instead" }))
			yield* page.type(HtmlLocator.label("Value of comparison 1"), "{{nodes.ask_a_bot.output}}")
			yield* page.expect(HtmlLocator.role("group", { name: "If, path 1's comparison" })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Say it in words instead" }))
			yield* page.expect(HtmlLocator.label("If, path 1: when")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("draws a step's paths side by side, and puts a step inside one", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheNew, {})
			yield* page.click(HtmlLocator.role("button", { name: /^Add a step at the end$/u }))
			yield* pickStep(page, "Flow", "Approval")
			yield* page.expect(HtmlLocator.role("listitem", { name: "Approve: Yes" })).toExist()
			yield* page.expect(HtmlLocator.role("listitem", { name: "Approve: No" })).toExist()
			yield* page.click(
				HtmlLocator.role("button", { name: "Add a step at the end in Approve, path 1" }),
			)
			yield* pickStep(page, "Flow", "Wait")
			yield* page.expect(HtmlLocator.role("listitem", { name: "Step 3, Wait" })).toExist()
			// an approval asks something of a person: said when it is saved with nothing
			yield* page.click(HtmlLocator.role("button", { name: "Save draft" }))
			yield* page
				.expect(
					Locator.inside(
						HtmlLocator.role("alert"),
						Locator.text("Say what the person is asked", { exact: false }),
					),
				)
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// KIR-332: where paths come together again is said above the step they all go on to
	it("says 'then' over the step its paths continue to, and not when nothing follows", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheNew, {})
			const then = HtmlLocator.role("listitem", { name: "After Approve's paths, then" })
			yield* page.click(HtmlLocator.role("button", { name: /^Add a step at the end$/u }))
			yield* pickStep(page, "Flow", "Approval")
			// the approval is last: its paths end the run or the automation, with nothing after
			yield* page.expect(then).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: /^Add a step at the end$/u }))
			yield* pickStep(page, "Flow", "Wait")
			yield* page.expect(then).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// KIR-332: no one can type an automation's id: the step picks one by name
	it("runs another automation picked by name, not typed by id", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheNew, {})
			yield* page.click(HtmlLocator.role("button", { name: /^Add a step at the end$/u }))
			yield* pickStep(page, "Flow", "Run another automation")
			yield* inStep(
				page,
				"Run automation",
				Effect.gen(function* () {
					yield* page.expect(HtmlLocator.role("button", { name: "Pick an automation" })).toExist()
					yield* page
						.expect(HtmlLocator.role("textbox", { name: "The automation it runs" }))
						.toBeAbsent()
				}),
			)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("makes nothing for a draft that can't be written, nor for one left", async () => {
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheNew, {})
			yield* page.click(HtmlLocator.role("button", { name: "Add a step at the end" }))
			yield* pickStep(page, "Flow", "Wait")
			yield* inStep(page, "Wait", page.type(HtmlLocator.label("How long to wait"), "soon"))
			yield* page.click(HtmlLocator.role("button", { name: "Save draft" }))
			yield* page
				.expect(
					Locator.inside(
						HtmlLocator.role("alert"),
						Locator.text("Say how long it waits", { exact: false }),
					),
				)
				.toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Cancel" }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(board.automations.list().length, 0)
	})

	// SEEN: the bot could not be asked, and the words left the box with nothing said
	it("keeps the words and says why when the bot can't be asked to draft it", async () => {
		const HELPER = `agent_${"d".repeat(32)}`
		// no agent service here: the board refuses to start the bot's chat
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.hosted.make(
				{ id: HELPER, name: "Max", emoji: "🦊", instructions: "" },
				person(BEA, 3),
				null,
			)
			made.hosted.made(HELPER, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
		}, [])
		const words = "post yesterday's new issues at 9."
		const at = await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheNew, {})
			const box = HtmlLocator.label("Write it in plain words")
			yield* page.type(box, words)
			yield* page.click(HtmlLocator.role("button", { name: "Draft it with Max" }))
			yield* page.expect(box).toHaveValue(words)
			// still not let go: asked of nobody
			yield* page.expect(Locator.text(NOT_SAVED_YET)).toExist()
			yield* page
				.expect(HtmlLocator.role("alert"))
				.toHaveText(/This workspace has no agent service\./u)
			yield* page.expect(HtmlLocator.role("button", { name: "Draft it with Max" })).toExist()
			const router = yield* Router.Router
			return router.location().url
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.notMatch(at, /^\/automation\//u)
	})

	it("is made when a bot is asked to draft it, named from the words, and opens", async () => {
		const HELPER = `agent_${"d".repeat(32)}`
		const { board, layer } = world(
			(made) => {
				made.bots.connect(BOT, "Claude", person(BEA, 2))
				made.hosted.make(
					{ id: HELPER, name: "Max", emoji: "🦊", instructions: "" },
					person(BEA, 3),
					null,
				)
				made.hosted.made(HELPER, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
			},
			["a-model"],
		)
		const at = await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheNew, {})
			yield* page.type(
				HtmlLocator.label("Write it in plain words"),
				"post yesterday's new issues at 9.",
			)
			assert.strictEqual(board.automations.list().length, 0)
			yield* page.expect(Locator.text(NOT_SAVED_YET)).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Draft it with Max" }))
			// asked: the words are let go
			yield* page.expect(Locator.text(NOT_SAVED_YET)).toBeAbsent()
			const router = yield* Router.Router
			return router.location().url
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const [made] = board.automations.list()
		assert.strictEqual(made?.title, "Post yesterday's new issues at 9")
		assert.strictEqual(made?.latest, 0)
		assert.strictEqual(board.hosted.chats(HELPER, BEA).length, 1)
		assert.include(board.hosted.chats(HELPER, BEA)[0]?.title ?? "", "Post yesterday")
		// and asked for a short name, in place of the one from the words
		assert.include(
			board.hosted.unstarted(10)[0]?.first ?? "",
			`name = { was: "Post yesterday's new issues at 9", to:`,
		)
		// its page is told the chat drafting it, to say the bot is at work
		assert.strictEqual(
			at,
			automationDraftingHref(made?.id ?? "", board.hosted.chats(HELPER, BEA)[0]?.id ?? ""),
		)
	})
})

// SEEN: off, its page offered only Turn on: someone who wanted to run it by hand was not told
// it had to be on first. Run now stands there too, and asks to turn it on and run it
const offTidy = () =>
	world((made) => {
		made.bots.connect(BOT, "Claude", person(BEA, 2))
		made.automations.create({ id: "a1", title: "Tidy" }, person(BEA, 3), "a1")
		made.automations.saveDraft(
			"a1",
			0,
			{
				trigger: { kind: "manual" },
				start: "tidy",
				steps: { tidy: { kind: "agent", prompt: "Tidy the board.", next: null } },
				bot: BOT,
				budget: 100,
			},
			person(BEA, 4),
			"d1",
		)
	})

describe("an automation's page", () => {
	// SEEN: asked to draft it, its new page said "No draft yet" and offered to write one, with no
	// sign of the bot at work, until version 1 showed by itself
	it("says the bot asked to draft it is at work, with its chat, until the draft is saved", async () => {
		const HELPER = `agent_${"d".repeat(32)}`
		const CHAT = "chat_00000001"
		const { board, layer, pulse } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.hosted.make(
				{ id: HELPER, name: "Max", emoji: "🦊", instructions: "" },
				person(BEA, 3),
				null,
			)
			made.hosted.made(HELPER, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 5), "a1")
			made.hosted.startChat({ id: CHAT, bot: HELPER, text: "Draft it" }, person(BEA, 6))
			made.hosted.attach(CHAT, "run_1", 7)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomationDrafting, {})
			yield* page.expect(Locator.text("Max is drafting it…")).toExist()
			yield* page.expect(Locator.text("No draft yet")).toBeAbsent()
			yield* page
				.expect(HtmlLocator.role("link", { name: "Open the chat" }))
				.toHaveAttribute("href", botChatHref(CHAT))
			// writing one stays offered, quietly beside it; asking again is not
			yield* page.expect(HtmlLocator.role("button", { name: "Write a draft" })).toExist()
			yield* page.expect(HtmlLocator.label("Write it in plain words")).toBeAbsent()
			// it saves its draft and rests: the page reads the version, the line goes, and so does
			// the chat from the address, so a reload or a shared link opens it as it is
			board.automations.saveDraft("a1", 0, morning, person(BEA, 8), "d1")
			board.hosted.stood(CHAT, "idle", 9)
			yield* pulse
			yield* TestHost.settle
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			yield* page.expect(Locator.text("Max is drafting it…")).toBeAbsent()
			yield* page.expect(HtmlLocator.role("link", { name: "Open the chat" })).toBeAbsent()
			const router = yield* Router.Router
			assert.strictEqual(router.location().url, automationHref("a1"))
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	it("says the bot asked to draft it waits for its person, or its chat didn't start and why", async () => {
		const HELPER = `agent_${"d".repeat(32)}`
		const CHAT = "chat_00000001"
		const asked = (then: (board: Board) => void) =>
			world((made) => {
				made.bots.connect(BOT, "Claude", person(BEA, 2))
				made.hosted.make(
					{ id: HELPER, name: "Max", emoji: "🦊", instructions: "" },
					person(BEA, 3),
					null,
				)
				made.hosted.made(HELPER, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
				made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 5), "a1")
				made.hosted.startChat({ id: CHAT, bot: HELPER, text: "Draft it" }, person(BEA, 6))
				then(made)
			})
		const waiting = asked((made) => {
			made.hosted.attach(CHAT, "run_1", 7)
			made.hosted.stood(CHAT, "waiting", 8)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomationDrafting, {})
			yield* page.expect(Locator.text("Max is waiting for you")).toExist()
			yield* page.expect(HtmlLocator.role("link", { name: "Open the chat" })).toExist()
			yield* page.expect(HtmlLocator.label("Write it in plain words")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(waiting.layer), Effect.runPromise)
		const failed = asked((made) => {
			made.hosted.failChat(CHAT, "The agent service refused it.", 7)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomationDrafting, {})
			yield* page.expect(Locator.text("Max's chat didn't start")).toExist()
			yield* page.expect(Locator.text("The agent service refused it.")).toExist()
			yield* page.expect(HtmlLocator.role("link", { name: "Open the chat" })).toExist()
			// it may be asked again
			yield* page.expect(HtmlLocator.label("Write it in plain words")).toExist()
		}).pipe(Effect.scoped, Effect.provide(failed.layer), Effect.runPromise)
		// the chat rests with no version saved: no draft yet, and the chat says why
		const rested = asked((made) => {
			made.hosted.attach(CHAT, "run_1", 7)
			made.hosted.stood(CHAT, "idle", 8)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomationDrafting, {})
			yield* page.expect(Locator.text("No draft yet")).toExist()
			yield* page.expect(HtmlLocator.role("link", { name: "Open the chat" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(rested.layer), Effect.runPromise)
	})

	it("renames it from its title, and keeps the name when the title is left empty", async () => {
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			made.automations.saveDraft("a1", 0, morning, person(BEA, 4), "d1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			const title = HtmlLocator.label("Title")
			yield* page.expect(title).toHaveValue("Morning summary")
			yield* page.change(title, "  Weekday summary ")
			assert.strictEqual(board.automations.get("a1")?.title, "Weekday summary")
			yield* page.expect(title).toHaveValue("Weekday summary")
			// an empty title is not a name: the one it has stays
			yield* page.change(title, "")
			assert.strictEqual(board.automations.get("a1")?.title, "Weekday summary")
			yield* page.expect(title).toHaveValue("Weekday summary")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN: a rename refused (renamed meanwhile) put the old title back, and the typed one was gone
	it("keeps a typed title the board refused, with why", async () => {
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			made.automations.saveDraft("a1", 0, morning, person(BEA, 4), "d1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			const title = HtmlLocator.label("Title")
			yield* page.expect(title).toHaveValue("Morning summary")
			// someone else renames it, and the page hasn't read it yet
			board.automations.edit(
				"a1",
				"title",
				"Morning summary",
				"Daily summary",
				person(BEA, 5),
				"e1",
			)
			yield* page.change(title, "Weekday summary")
			assert.strictEqual(board.automations.get("a1")?.title, "Daily summary")
			yield* page.expect(title).toHaveValue("Weekday summary")
			yield* page.expect(HtmlLocator.role("alert")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("leaves the title on Enter, so it is kept, and puts the name back on Escape", async () => {
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			made.automations.saveDraft("a1", 0, morning, person(BEA, 4), "d1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			const title = HtmlLocator.label("Title")
			// SEEN: Enter put a second line in the title, and nothing was kept
			yield* page.focus(title)
			yield* page.type(title, "Weekday summary")
			yield* page.keydown(title, "Enter")
			yield* page.expect(title).toBeFocused(false)
			// leaving a field commits it: its change keeps the title
			yield* page.change(title, "Weekday summary")
			assert.strictEqual(board.automations.get("a1")?.title, "Weekday summary")
			// Escape puts back the name it has, and leaving keeps nothing
			yield* page.focus(title)
			yield* page.type(title, "Something else")
			yield* page.keydown(title, "Escape")
			yield* page.expect(title).toHaveValue("Weekday summary")
			yield* page.expect(title).toBeFocused(false)
			assert.strictEqual(board.automations.get("a1")?.title, "Weekday summary")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("asks before archiving it, then stays on its page with Restore, and the list no longer has it", async () => {
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			const saved = made.automations.saveDraft("a1", 0, morning, person(BEA, 4), "d1")
			made.automations.turnOn("a1", 1, saved.digest, {}, person(BEA, 5), "on")
		})
		const question = HtmlLocator.role("dialog", { name: "Archive Morning summary?" })
		const at = await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			// a quiet action: behind More, so the bar fits a phone
			yield* page.click(HtmlLocator.role("button", { name: "More" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Archive" }))
			yield* page.expect(Locator.inside(question, Locator.text(ARCHIVE_MEANS))).toExist()
			// a cancel archives nothing
			yield* page.click(Locator.inside(question, HtmlLocator.role("button", { name: "Cancel" })))
			yield* page.expect(question).toBeAbsent()
			assert.isFalse(board.automations.get("a1")?.archived)
			yield* page.click(HtmlLocator.role("button", { name: "More" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Archive" }))
			yield* page.click(Locator.inside(question, HtmlLocator.role("button", { name: "Archive" })))
			// it stays on its page, as every other record does, saying so beside Restore
			yield* page.expect(Locator.text(ARCHIVED_SAYS)).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Restore" })).toExist()
			const router = yield* Router.Router
			return router.location().url
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.notStrictEqual(at, automationsHref())
		// archived, it is off too
		assert.isTrue(board.automations.get("a1")?.archived)
		assert.isFalse(board.automations.get("a1")?.on)
		await Effect.gen(function* () {
			const list = yield* HtmlPlay.make(TheList, {})
			// SEEN: "No automations yet" while Archived held one
			yield* list.expect(Locator.text("No automations here")).toExist()
			yield* list.expect(Locator.text("1 is archived.")).toExist()
			yield* list
				.expect(HtmlLocator.role("link", { name: "Show archived" }))
				.toHaveAttribute("href", automationsArchivedHref())
			yield* list.expect(Locator.text("No automations yet")).toBeAbsent()
			yield* list.expect(Locator.text("Morning summary")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says how an archived one last ran, under Archived", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			const saved = made.automations.saveDraft("a1", 0, morning, person(BEA, 4), "d1")
			made.automations.turnOn("a1", 1, saved.digest, {}, person(BEA, 5), "on")
			made.automations.runNow("a1", person(BEA, 6), "k1")
			made.automations.ended("a1.1", "done", 0, 7)
			made.automations.edit("a1", "archived", false, true, person(BEA, 8), "archive")
		})
		await Effect.gen(function* () {
			const archived = yield* HtmlPlay.make(TheArchivedList, {})
			yield* archived.expect(Locator.text("Morning summary")).toExist()
			// SEEN: it said "Not run yet", though it ran
			yield* archived.expect(Locator.text("Not run yet")).toBeAbsent()
			yield* archived.expect(Locator.text("Done · ", { exact: false })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("lists an archived one under Archived, and Restore brings it back to All automations", async () => {
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			made.automations.create({ id: "a2", title: "Weekly digest" }, person(BEA, 4), "a2")
			made.automations.saveDraft("a1", 0, morning, person(BEA, 5), "d1")
			made.automations.edit("a1", "archived", false, true, person(BEA, 6), "archive")
		})
		await Effect.gen(function* () {
			const archived = yield* HtmlPlay.make(TheArchivedList, {})
			yield* archived.expect(Locator.text("Morning summary")).toExist()
			// only the archived ones
			yield* archived.expect(Locator.text("Weekly digest")).toBeAbsent()
			const all = yield* HtmlPlay.make(TheList, {})
			yield* all.expect(Locator.text("Weekly digest")).toExist()
			yield* all.expect(Locator.text("Morning summary")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page.expect(Locator.text(ARCHIVED_SAYS)).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Restore" }))
			yield* page.expect(Locator.text(ARCHIVED_SAYS)).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "Restore" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		// back among the others, off as it was archived
		assert.isFalse(board.automations.get("a1")?.archived)
		assert.isFalse(board.automations.get("a1")?.on)
		await Effect.gen(function* () {
			const all = yield* HtmlPlay.make(TheList, {})
			yield* all.expect(Locator.text("Morning summary")).toExist()
			const archived = yield* HtmlPlay.make(TheArchivedList, {})
			yield* archived.expect(Locator.text("Nothing is archived")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("turns on the version shown, with the policy picked for each outward step", async () => {
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			made.automations.saveDraft("a1", 0, morning, person(BEA, 4), "d1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page.expect(HtmlLocator.role("list", { name: "Steps" })).toExist()
			// the web step's path is filled in at run time: it starts on ask
			const policy = HtmlLocator.label("Post: each run")
			yield* page.expect(policy).toHaveValue("ask")
			// the step's words stand over its select, and a long name falls back to its title
			yield* page
				.expect(
					Locator.make("the step's words", (root) =>
						Locator.elements(root).filter((node) =>
							/^Step \d+, Post · web$/u.test(node.attrs?.["title"] ?? ""),
						),
					),
				)
				.toHaveCount(1)
			yield* page.expect(HtmlLocator.role("option", { name: "Allow unless marked" })).toExist()
			yield* page.expect(HtmlLocator.role("option", { name: "Ask every time" })).toExist()
			yield* page.expect(HtmlLocator.role("option", { name: "Off" })).toExist()
			yield* page.change(policy, "always")
			// its words may come from outside, so always says what it gives up
			yield* page
				.expect(HtmlLocator.role("alert"))
				.toHaveText(
					"Always allow sends it even when its words came from outside Kira, with nobody asked.",
				)
			yield* page.click(HtmlLocator.role("button", { name: "Turn on version 1" }))
			// where it stands reads at its head, as an issue's status does, and turns it off from there
			yield* page.expect(HtmlLocator.role("button", { name: "State: On · version 1" })).toExist()
			assert.isTrue(board.automations.get("a1")?.on)
			assert.deepStrictEqual(board.automations.policies("a1"), { post: "always" })
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("holds Run now a second after Turn on, so a double click turns it on without spending a run", async () => {
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			made.automations.saveDraft("a1", 0, morning, person(BEA, 4), "d1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page.click(HtmlLocator.role("button", { name: "Turn on version 1" }))
			assert.isTrue(board.automations.get("a1")?.on)
			// Run now is where Turn on was: the double click's second press finds it held
			const run = HtmlLocator.role("button", { name: "Run now" })
			yield* page.expect(run).toBeDisabled()
			yield* TestClock.adjust("900 millis")
			yield* TestHost.settle
			yield* page.expect(run).toBeDisabled()
			assert.isUndefined(board.automations.run("a1.1"))
			yield* TestClock.adjust("100 millis")
			yield* TestHost.settle
			yield* page.expect(run).toBeDisabled(false)
			yield* page.click(run)
			assert.isDefined(board.automations.run("a1.1"))
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	it("puts Turn off where Turn on was, and Run now before it, never under the pointer that turned it on", async () => {
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			made.automations.saveDraft("a1", 0, morning, person(BEA, 4), "d1")
		})
		// the page's bar: the header that holds its More
		const more = HtmlLocator.role("button", { name: "More" })
		const bar = Locator.make("the page's bar", (root) =>
			Locator.all(root, Locator.tag("header")).filter(
				(header) => Locator.query(header, more) !== undefined,
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			// off: Turn on is the header's last button
			yield* page.expect(bar).toHaveText(/Turn on version 1(Turning on…)?\s*$/u)
			yield* page.click(HtmlLocator.role("button", { name: "Turn on version 1" }))
			assert.isTrue(board.automations.get("a1")?.on)
			// on: Turn off in its spot, so a second press there undoes; Run now before it. Each keeps
			// its width while it works: the words for working are there, hidden until it is
			yield* page.expect(bar).toHaveText(/Run now\s*Turn off(Turning off…)?\s*$/u)
			yield* page.click(HtmlLocator.role("button", { name: "Turn off" }))
			assert.isFalse(board.automations.get("a1")?.on)
			assert.isUndefined(board.automations.run("a1.1"))
			yield* page.expect(bar).toHaveText(/Turn on version 1(Turning on…)?\s*$/u)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN: a press of Turn off changed nothing for seconds, so a person would press again. The
	// board's answer is held back here until the test lets it go.
	it("says Turning on… and Turning off… at once, and a second press meanwhile sends nothing", async () => {
		const asked = { times: 0 }
		const answer = { now: Deferred.makeUnsafe<void, Refused>() }
		const hold = Effect.suspend(() => {
			asked.times += 1
			return Deferred.await(answer.now)
		})
		const { board, layer } = world(
			(made) => {
				made.bots.connect(BOT, "Claude", person(BEA, 2))
				made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
				made.automations.saveDraft("a1", 0, morning, person(BEA, 4), "d1")
			},
			undefined,
			undefined,
			null,
			[],
			null,
			null,
			null,
			hold,
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			const turnOn = HtmlLocator.role("button", { name: "Turn on version 1" })
			yield* page.click(turnOn)
			// before the board answers: the button says it is working, in its place
			const turningOn = HtmlLocator.role("button", { name: "Turning on…" })
			yield* page.expect(turningOn).toHaveAttribute("aria-busy", "true")
			assert.isFalse(board.automations.get("a1")?.on)
			yield* page.click(turningOn)
			assert.strictEqual(asked.times, 1)
			yield* Deferred.succeed(answer.now, undefined)
			yield* TestHost.settle
			assert.isTrue(board.automations.get("a1")?.on)
			answer.now = Deferred.makeUnsafe<void, Refused>()
			yield* page.click(HtmlLocator.role("button", { name: "Turn off" }))
			const turningOff = HtmlLocator.role("button", { name: "Turning off…" })
			yield* page.expect(turningOff).toHaveAttribute("aria-busy", "true")
			assert.isTrue(board.automations.get("a1")?.on)
			yield* page.click(turningOff)
			assert.strictEqual(asked.times, 2)
			yield* Deferred.succeed(answer.now, undefined)
			yield* TestHost.settle
			assert.isFalse(board.automations.get("a1")?.on)
			yield* page.expect(turnOn).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says what it is in a column of properties, and turns it on and off from its state there", async () => {
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			made.automations.saveDraft("a1", 0, morning, person(BEA, 4), "d1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			// beside the page, as an issue's status is
			const state = HtmlLocator.role("complementary", { name: "Properties" })
			// what it is, read there: what starts it, its bot, what a run may spend, what is on, who saved it
			for (const fact of [
				"Every weekday at 9:00 (Europe/London)",
				// as the list says it: the bot, and for whom
				"Runs as Bea via Claude",
				"At most $2.00 a run",
				"No version is on",
				"Saved by ",
			]) {
				yield* page.expect(Locator.inside(state, Locator.text(fact))).toExist()
			}
			yield* page.click(Locator.inside(state, HtmlLocator.role("button", { name: "State: Off" })))
			yield* page.click(HtmlLocator.role("menuitem", { name: "On · version 1" }))
			assert.isTrue(board.automations.get("a1")?.on)
			yield* page.expect(Locator.inside(state, Locator.text("Version 1 is on"))).toExist()
			// on, the page's one action is to run it
			yield* page.expect(HtmlLocator.role("button", { name: "Run now" })).toExist()
			yield* page.click(
				Locator.inside(state, HtmlLocator.role("button", { name: "State: On · version 1" })),
			)
			yield* page.click(HtmlLocator.role("menuitem", { name: "Off" }))
			assert.isFalse(board.automations.get("a1")?.on)
			yield* page
				.expect(Locator.inside(state, HtmlLocator.role("button", { name: "State: Off" })))
				.toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Turn on version 1" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says in words what a step takes from one before, and never a step's id or a {{…}}", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Word count" }, person(BEA, 3), "a1")
			made.automations.saveDraft(
				"a1",
				0,
				{
					trigger: { kind: "manual" },
					start: "work",
					steps: {
						work: { kind: "agent", prompt: "Write one short line about today.", next: "count" },
						count: {
							kind: "agent",
							prompt: "Count the words in {{nodes.work.output}}.",
							next: null,
						},
					},
					bot: BOT,
					budget: 100,
				},
				person(BEA, 4),
				"d1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page
				.expect(
					Locator.inside(
						HtmlLocator.role("listitem", { name: "Step 2, Count" }),
						Locator.text("Count the words in what step 1, Work, wrote."),
					),
				)
				.toExist()
			yield* page.expect(Locator.text("{{")).toBeAbsent()
			yield* page.expect(Locator.text("nodes.")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says once what turning it on will do, under its state, with no second Turn on", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Tidy" }, person(BEA, 3), "a1")
			made.automations.saveDraft(
				"a1",
				0,
				{
					trigger: { kind: "manual" },
					start: "bot",
					steps: {
						bot: { kind: "agent", prompt: "Tidy the board.", next: "bot_2" },
						bot_2: { kind: "agent", prompt: "Say what was tidied.", next: null },
					},
					bot: BOT,
					budget: 100,
				},
				person(BEA, 4),
				"d1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			const properties = HtmlLocator.role("complementary", { name: "Properties" })
			yield* page
				.expect(Locator.inside(properties, Locator.text("None of its steps reach outside Kira.")))
				.toExist()
			yield* page.expect(HtmlLocator.role("heading", { name: "Turn on version 1" })).toBeAbsent()
			// the one Turn on is the page's action
			yield* page.expect(HtmlLocator.role("button", { name: "Turn on version 1" })).toExist()
			// steps never named read as their kind, once
			const second = HtmlLocator.role("listitem", { name: "Step 2, Bot" })
			yield* page.expect(Locator.inside(second, Locator.text("Bot", { exact: true }))).toExist()
			yield* page.expect(Locator.inside(second, Locator.text("bot", { exact: true }))).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "Test to step 2" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	const runNow = HtmlLocator.role("button", { name: "Run now" })
	const askRun = HtmlLocator.role("dialog", { name: "Turn on version 1 and run it now?" })

	it("offers Run now while it is off: asked first, it turns it on and runs it", async () => {
		const { board, layer } = offTidy()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			// and says a step can be tried without turning it on, while it is off
			yield* page.expect(Locator.text(TEST_WITHOUT_TURNING_ON)).toExist()
			yield* page.click(runNow)
			yield* page.expect(askRun).toExist()
			yield* page.expect(Locator.inside(askRun, Locator.text(STAYS_ON))).toExist()
			yield* page.click(
				Locator.inside(askRun, HtmlLocator.role("button", { name: "Turn on and run" })),
			)
			yield* TestHost.settle
			yield* page.expect(askRun).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "Turn off" })).toExist()
			yield* page.expect(Locator.text("Queued run 1.")).toExist()
			yield* page.expect(Locator.text(TEST_WITHOUT_TURNING_ON)).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.isTrue(board.automations.get("a1")?.on)
		assert.isDefined(board.automations.run("a1.1"))
	})

	it("leaves it off and runs nothing when Run now's question is cancelled", async () => {
		const { board, layer } = offTidy()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page.click(runNow)
			yield* page.click(Locator.inside(askRun, HtmlLocator.role("button", { name: "Cancel" })))
			yield* page.expect(askRun).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "Turn on version 1" })).toExist()
			yield* page.expect(runNow).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.isFalse(board.automations.get("a1")?.on)
		assert.isUndefined(board.automations.run("a1.1"))
	})

	it("draws each run as a row: how it stands, its number, what started it, and when", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			const saved = made.automations.saveDraft("a1", 0, morning, person(BEA, 4), "d1")
			made.automations.turnOn("a1", 1, saved.digest, {}, person(BEA, 5), "on")
			made.automations.runNow("a1", person(BEA, 6), "k1")
			made.automations.ended("a1.1", "done", 0, 7)
			made.automations.runNow("a1", person(BEA, 8), "k2")
			made.automations.ended("a1.2", "failed", 0, 9)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			const now = yield* Clock.currentTimeMillis
			const done = HtmlLocator.role("listitem", { name: "Run 1 done" })
			const failed = HtmlLocator.role("listitem", { name: "Run 2 failed" })
			yield* page.expect(Locator.inside(done, HtmlLocator.role("img", { name: "Done" }))).toExist()
			yield* page.expect(Locator.inside(done, Locator.text("Run 1"))).toExist()
			yield* page.expect(Locator.inside(done, Locator.text("Run by hand"))).toExist()
			yield* page.expect(Locator.inside(done, Locator.text(ago(6, now)))).toExist()
			yield* page
				.expect(Locator.inside(failed, HtmlLocator.role("img", { name: "Failed" })))
				.toExist()
			yield* page
				.expect(Locator.inside(failed, HtmlLocator.role("button", { name: "Retry run 2" })))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says so plainly when an untrusted bot saved the draft", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			made.automations.saveDraft(
				"a1",
				0,
				morning,
				{ by: BOT, kind: "agent", for: BEA, door: "mcp", at: 4, untrusted: true, outside: true },
				"d1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page
				.expect(Locator.text("A bot its person doesn't trust wrote this version"))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("offers no turn-on while the draft has problems", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			made.automations.saveDraft("a1", 0, { ...morning, start: "nowhere" }, person(BEA, 4), "d1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page.expect(Locator.text("It can't be turned on yet")).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Turn on version 1" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("reads the steps in run order, says what each fills in, and puts a problem on its step", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			made.automations.saveDraft(
				"a1",
				0,
				{
					...morning,
					steps: {
						...morning.steps,
						summarize: { kind: "agent", prompt: "Summarize yesterday's issues.", next: "send" },
						send: { kind: "tool", connection: null, tool: null, input: {}, next: "post" },
					},
				},
				person(BEA, 4),
				"d1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			// its schedule in words, as the reference says it, never as a cron line
			yield* page.expect(Locator.text("Every weekday at 9:00 (Europe/London)")).toExist()
			const summarize = HtmlLocator.role("listitem", { name: "Step 1, Summarize" })
			const post = HtmlLocator.role("listitem", { name: "Step 3, Post" })
			const send = HtmlLocator.role("listitem", { name: "Step 2, Send" })
			yield* page
				.expect(Locator.inside(summarize, Locator.text("Summarize yesterday's issues.")))
				.toExist()
			// what it fills in when it runs is said in words, never as it is written
			yield* page
				.expect(
					Locator.inside(
						post,
						Locator.text(
							"Sends a POST request to hooks.example.com, using a value filled in when it runs",
						),
					),
				)
				.toExist()
			yield* page.expect(Locator.inside(send, HtmlLocator.role("alert"))).toExist()
			yield* page.expect(Locator.text("step needs fixing")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("has one of the person's own bots draft it from plain words, in a chat", async () => {
		const HELPER = `agent_${"d".repeat(32)}`
		const { board, layer } = world(
			(made) => {
				made.bots.connect(BOT, "Claude", person(BEA, 2))
				made.hosted.make(
					{ id: HELPER, name: "Max", emoji: "🦊", instructions: "" },
					person(BEA, 3),
					null,
				)
				made.hosted.made(HELPER, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
				made.automations.create({ id: "a1", title: UNTITLED }, person(BEA, 5), "a1")
			},
			["a-model"],
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page.type(
				HtmlLocator.label("Write it in plain words"),
				"post yesterday's new issues at 9.",
			)
			yield* page.click(HtmlLocator.role("button", { name: "Draft it with Max" }))
			yield* page.expect(Locator.text("Max is drafting it.")).toExist()
			yield* page.expect(HtmlLocator.role("link", { name: "Open the chat" })).toExist()
			// what was asked stays, beside the chat drafting it
			yield* page
				.expect(HtmlLocator.label("Write it in plain words"))
				.toHaveValue("post yesterday's new issues at 9.")
			const chats = board.hosted.chats(HELPER, BEA)
			assert.strictEqual(chats.length, 1)
			// an untitled one is named from the person's own words
			assert.strictEqual(board.automations.get("a1")?.title, "Post yesterday's new issues at 9")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("has the bot it runs as draft the next version, unless another is picked", async () => {
		const MAX = `agent_${"d".repeat(32)}`
		const ROSE = `agent_${"e".repeat(32)}`
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			for (const [id, name] of [
				[MAX, "Max"],
				[ROSE, "Rose"],
			] as const) {
				made.hosted.make({ id, name, emoji: "🦊", instructions: "" }, person(BEA, 3), null)
				made.hosted.made(id, { agent: `host-${id}`, vault: `vault-${id}`, keyDigest: id }, 4)
			}
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 5), "a1")
			made.automations.saveDraft("a1", 0, { ...morning, bot: ROSE }, person(BEA, 6), "d1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page.expect(HtmlLocator.role("button", { name: "Draft it with Rose" })).toExist()
			yield* page.change(HtmlLocator.label("Bot that drafts it"), MAX)
			yield* page.expect(HtmlLocator.role("button", { name: "Draft it with Max" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says a budget of nothing stops any run that spends", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			made.automations.saveDraft("a1", 0, { ...morning, budget: 0 }, person(BEA, 4), "d1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page
				.expect(
					Locator.text(
						"Its budget is 0¢, so a run that spends anything is stopped. Give it one in a new draft.",
					),
				)
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says an automation started by email never starts in a workspace with no mail address", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Inbox triage" }, person(BEA, 3), "a1")
			made.automations.saveDraft(
				"a1",
				0,
				{ ...morning, trigger: { kind: "email" } },
				person(BEA, 4),
				"d1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			// it still reads as it was saved
			yield* page.expect(Locator.text("When its address gets an email")).toExist()
			yield* page.expect(Locator.text(EMAIL_STARTS_NOTHING)).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN: the host refused one, it turned itself off at once, and the page said only "Off"
	it("says why it is off when it turned itself off", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			const saved = made.automations.saveDraft("a1", 0, morning, person(BEA, 4), "d1")
			made.automations.turnOn("a1", 1, saved.digest, {}, person(BEA, 5), "on")
			made.automations.unsendable("a1", [{ step: "post", why: "It was refused." }], 6)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page.expect(Locator.text("Off")).toExist()
			yield* page
				.expect(
					Locator.text(
						"It turned itself off. The agent service cannot run it: post: It was refused.",
					),
				)
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says a trigger's label by its name", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.labels.create({ id: "l_bug", name: "Bug", color: "red" }, person(BEA, 2), "l1")
			made.automations.create({ id: "a1", title: "First replies" }, person(BEA, 3), "a1")
			made.automations.saveDraft(
				"a1",
				0,
				{
					...morning,
					trigger: {
						kind: "event",
						on: "issue",
						when: { kind: "changed", field: "labels" },
						conditions: [{ field: "labels", has: "bug" }],
					},
				},
				person(BEA, 4),
				"d1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page
				.expect(Locator.text("When an issue's labels change, if it has the label Bug"))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("starts a first draft from the page when there is none", async () => {
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page.click(HtmlLocator.role("button", { name: "Write a draft" }))
			yield* page.click(HtmlLocator.role("button", { name: "Save draft" }))
			yield* page.expect(Locator.text("Saved by")).toExist()
			assert.strictEqual(board.automations.get("a1")?.latest, 1)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("runs one that is on by hand, and lists the run", async () => {
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			const saved = made.automations.saveDraft("a1", 0, morning, person(BEA, 4), "d1")
			made.automations.turnOn("a1", 1, saved.digest, {}, person(BEA, 5), "on")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page.click(HtmlLocator.role("button", { name: "Run now" }))
			yield* page.expect(Locator.text("Queued run 1.")).toExist()
			yield* page.expect(HtmlLocator.role("list", { name: "Runs" })).toExist()
			assert.strictEqual(board.automations.runs("a1")[0]?.forPerson, BEA)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says a thing of a run only while it is so: its row says the rest", () => {
		const queued = { run: "a1.1", until: "started" } as const
		const stopping = { run: "a1.1", until: "ended" } as const
		// "Queued run 1.": while it waits, and before the page has read the run at all
		assert.isTrue(stillTrue(queued, oneRun("queued")))
		assert.isTrue(stillTrue(queued, []))
		for (const state of ["running", "waiting", "ended"]) {
			assert.isFalse(stillTrue(queued, oneRun(state)), state)
		}
		// "Stopping run 1.": until it has ended
		for (const state of ["queued", "running", "waiting"]) {
			assert.isTrue(stillTrue(stopping, oneRun(state)), state)
		}
		assert.isFalse(stillTrue(stopping, oneRun("ended")))
		// what was said of no run ("No run started.") holds until the next ask
		assert.isTrue(stillTrue(null, oneRun("ended")))
	})

	it("what the last ask came to is taken down by the next one", async () => {
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			const saved = made.automations.saveDraft("a1", 0, morning, person(BEA, 4), "d1")
			made.automations.turnOn("a1", 1, saved.digest, {}, person(BEA, 5), "on")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page.click(HtmlLocator.role("button", { name: "Run now" }))
			yield* page.expect(Locator.text("Queued run 1.")).toExist()
			// turned off: that is the last thing asked now, and it has nothing to say
			yield* page.click(HtmlLocator.role("button", { name: "State: On · version 1" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Off" }))
			yield* page.expect(Locator.text("Queued run 1.")).toBeAbsent()
			assert.isFalse(board.automations.get("a1")?.on)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says a draft that can't be saved, and takes that down when the editor shuts", async () => {
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
		})
		const refusal = "That isn't a definition this can save"
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page.click(HtmlLocator.role("button", { name: "Write a draft" }))
			yield* page.click(HtmlLocator.role("button", { name: "Edit as text" }))
			yield* page.type(HtmlLocator.label("First draft"), "not a definition")
			yield* page.click(HtmlLocator.role("button", { name: "Save draft" }))
			yield* page.expect(Locator.text(refusal, { exact: false })).toExist()
			// nothing was asked of the board, so nothing is held: the editor shuts, and the failure with it
			yield* page.click(HtmlLocator.role("button", { name: "Discard" }))
			yield* page.expect(Locator.text(refusal, { exact: false })).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "Write a draft" })).toExist()
			assert.strictEqual(board.automations.get("a1")?.latest, 0)
			// what was typed is let go, and Undo opens it again as it was. SEEN: Cancel dropped a
			// changed draft with one press, and nothing brought it back
			yield* page.expect(Locator.text(DISCARDED)).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Undo" }))
			yield* page.expect(HtmlLocator.label("First draft")).toHaveValue("not a definition")
			yield* page.expect(Locator.text(DISCARDED)).toBeAbsent()
			// unchanged, it closes as Cancel, with nothing to bring back
			yield* page.click(HtmlLocator.role("button", { name: "Discard" }))
			yield* page.click(HtmlLocator.role("button", { name: "Write a draft" }))
			yield* page.click(HtmlLocator.role("button", { name: "Cancel" }))
			yield* page.expect(Locator.text(DISCARDED)).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// KIR-325: a condition's operator is picked in the builder: words are contained, a number is
	// compared, and "is empty" has no value to type
	it("picks a condition's operator in the builder: contains on words, and is empty with no value", async () => {
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Login bugs" }, person(BEA, 3), "a1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page.click(HtmlLocator.role("button", { name: "Write a draft" }))
			yield* page.change(HtmlLocator.label("What starts it"), "event")
			yield* page.change(HtmlLocator.label("Which event"), "issue.created")
			yield* page.click(HtmlLocator.role("button", { name: "Only if…" }))
			yield* page.change(HtmlLocator.label("Field for condition 1"), "title")
			yield* page.change(HtmlLocator.label("How condition 1 compares"), "contains")
			yield* page.type(HtmlLocator.label("Value for condition 1"), "login")
			yield* page.click(HtmlLocator.role("button", { name: "And only if…" }))
			yield* page.change(HtmlLocator.label("Field for condition 2"), "assignee")
			yield* page.change(HtmlLocator.label("How condition 2 compares"), "isEmpty")
			// nothing to compare an empty with: its value is not asked
			yield* page.expect(HtmlLocator.label("Value for condition 2")).toBeAbsent()
			yield* inStep(
				page,
				"Ask a bot",
				page.type(HtmlLocator.label("What its bot is asked"), "Say what this is about."),
			)
			yield* page.type(HtmlLocator.label("Spends at most, in dollars"), "0.50")
			yield* page.click(HtmlLocator.role("button", { name: "Save draft" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Save draft" })).toBeAbsent()
			const trigger = board.automations.versions("a1")[0]?.definition.trigger
			assert.deepStrictEqual(trigger?.kind === "event" ? trigger.conditions : null, [
				{ field: "title", contains: "login" },
				{ field: "assignee", isEmpty: true },
			])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// KIR-325: a status that went from In Progress to Done, by a person, priority High or more
	it("asks in the builder what it was before, and whether a person changed it", async () => {
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Done by a person" }, person(BEA, 3), "a1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page.click(HtmlLocator.role("button", { name: "Write a draft" }))
			yield* page.change(HtmlLocator.label("What starts it"), "event")
			yield* page.change(HtmlLocator.label("Which event"), "issue.status")
			const ask = function* (at: number, field: string, value: string) {
				yield* page.click(
					HtmlLocator.role("button", { name: at === 1 ? "Only if…" : "And only if…" }),
				)
				yield* page.change(HtmlLocator.label(`Field for condition ${at}`), field)
				yield* page.change(HtmlLocator.label(`Value for condition ${at}`), value)
			}
			yield* page.click(HtmlLocator.role("button", { name: "Only if…" }))
			yield* page
				.expect(HtmlLocator.role("option", { name: "its status before the change" }))
				.toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Remove condition 1" }))
			yield* ask(1, "was.status", "in_progress")
			yield* ask(2, "status", "done")
			yield* ask(3, "by_kind", "person")
			yield* inStep(
				page,
				"Ask a bot",
				page.type(HtmlLocator.label("What its bot is asked"), "Say it is done."),
			)
			yield* page.type(HtmlLocator.label("Spends at most, in dollars"), "0.50")
			yield* page.click(HtmlLocator.role("button", { name: "Save draft" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Save draft" })).toBeAbsent()
			const trigger = board.automations.versions("a1")[0]?.definition.trigger
			assert.deepStrictEqual(trigger?.kind === "event" ? trigger.conditions : null, [
				{ field: "was.status", is: "in_progress" },
				{ field: "status", is: "done" },
				{ field: "by_kind", is: "person" },
			])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	}, 30_000)

	// KIR-325: "Any of these": one of a group must hold besides every other condition
	it("writes an any-of group in the builder, apart from the conditions that all hold", async () => {
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create(
				{ id: "a1", title: "Urgent logins and payments" },
				person(BEA, 3),
				"a1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page.click(HtmlLocator.role("button", { name: "Write a draft" }))
			yield* page.change(HtmlLocator.label("What starts it"), "event")
			yield* page.change(HtmlLocator.label("Which event"), "issue.created")
			yield* page.click(HtmlLocator.role("button", { name: "Only if…" }))
			yield* page.change(HtmlLocator.label("Field for condition 1"), "priority")
			yield* page.change(HtmlLocator.label("Value for condition 1"), "urgent")
			yield* page.click(HtmlLocator.role("button", { name: "Any of these…" }))
			yield* page.change(HtmlLocator.label("Field for any-of condition 1"), "title")
			yield* page.change(HtmlLocator.label("How any-of condition 1 compares"), "contains")
			yield* page.type(HtmlLocator.label("Value for any-of condition 1"), "login")
			yield* page.click(HtmlLocator.role("button", { name: "Or this…" }))
			yield* page.change(HtmlLocator.label("Field for any-of condition 2"), "title")
			yield* page.change(HtmlLocator.label("How any-of condition 2 compares"), "contains")
			yield* page.type(HtmlLocator.label("Value for any-of condition 2"), "payment")
			yield* inStep(
				page,
				"Ask a bot",
				page.type(HtmlLocator.label("What its bot is asked"), "Say what this is about."),
			)
			yield* page.type(HtmlLocator.label("Spends at most, in dollars"), "0.50")
			yield* page.click(HtmlLocator.role("button", { name: "Save draft" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Save draft" })).toBeAbsent()
			const trigger = board.automations.versions("a1")[0]?.definition.trigger
			assert.deepStrictEqual(trigger?.kind === "event" ? [trigger.conditions, trigger.any] : null, [
				[{ field: "priority", is: "urgent" }],
				[
					{ field: "title", contains: "login" },
					{ field: "title", contains: "payment" },
				],
			])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("writes a first draft in the builder: an issue filed with a label, a step taking the one before's words", async () => {
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.labels.create({ id: "l_bug", name: "Bug", color: "red" }, person(BEA, 2), "l1")
			made.automations.create({ id: "a1", title: "Bug triage" }, person(BEA, 3), "a1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page.click(HtmlLocator.role("button", { name: "Write a draft" }))
			yield* page.change(HtmlLocator.label("What starts it"), "event")
			yield* page.change(HtmlLocator.label("Which event"), "issue.created")
			yield* page.click(HtmlLocator.role("button", { name: "Only if…" }))
			// a label is picked by its name
			yield* page.expect(HtmlLocator.role("option", { name: "Bug" })).toExist()
			yield* page.change(HtmlLocator.label("Label for condition 1"), "l_bug")
			yield* inStep(
				page,
				"Ask a bot",
				page.type(HtmlLocator.label("What its bot is asked"), "Say what this bug is about."),
			)
			yield* page.click(HtmlLocator.role("button", { name: "Add a step at the end" }))
			yield* pickStep(page, "Outside Kira", "Web request")
			yield* inStep(
				page,
				"Web",
				Effect.gen(function* () {
					// a GET can be tried again; a POST isn't, and lets that go
					yield* page.change(HtmlLocator.label("If Web fails"), "2")
					yield* page.expect(HtmlLocator.label("If Web fails")).toHaveValue("2")
					yield* page.change(HtmlLocator.label("Web's method"), "POST")
					yield* page.expect(HtmlLocator.label("If Web fails")).toBeAbsent()
					yield* page.expect(Locator.text(ONLY_GET_AGAIN)).toExist()
					yield* page.type(HtmlLocator.label("Address"), "https://hooks.example.com/bugs")
					yield* page.click(
						HtmlLocator.role("button", { name: "Put what the step before gave in Web's body" }),
					)
				}),
			)
			yield* page.type(HtmlLocator.label("Spends at most, in dollars"), "0.50")
			yield* page.click(HtmlLocator.role("button", { name: "Save draft" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Save draft" })).toBeAbsent()
			assert.deepStrictEqual(board.automations.versions("a1")[0]?.definition, {
				trigger: {
					kind: "event",
					on: "issue",
					when: { kind: "created" },
					conditions: [{ field: "labels", has: "l_bug" }],
				},
				start: "ask_a_bot",
				steps: {
					ask_a_bot: { kind: "agent", prompt: "Say what this bug is about.", next: "web" },
					web: {
						kind: "web",
						method: "POST",
						url: "https://hooks.example.com/bugs",
						body: "{{nodes.ask_a_bot.output.text}}",
						next: null,
					},
				},
				bot: BOT,
				budget: 50,
			})
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN by the tester: a click on a step's card did nothing; a draft was opened only from "…"
	it("opens a new draft at a step when its card's name is clicked", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			made.automations.saveDraft(
				"a1",
				0,
				{
					...morning,
					steps: {
						summarize: { kind: "agent", prompt: "Summarize yesterday's issues.", next: "post" },
						post: {
							kind: "web",
							method: "POST",
							url: "https://hooks.example.com/kira",
							body: "{{nodes.summarize.output.text}}",
							next: null,
						},
					},
				},
				person(BEA, 4),
				"d1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page.click(HtmlLocator.role("button", { name: "Change Post" }))
			// its settings are open beside the path, at that step
			yield* page.expect(stepSettings(2, "Post")).toExist()
			yield* page.expect(HtmlLocator.label("Step 2's name")).toHaveValue("Post")
			yield* page.expect(HtmlLocator.role("button", { name: "Save draft" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("adds a step on the line between two, and renames one with what takes from it", async () => {
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			made.automations.saveDraft(
				"a1",
				0,
				{
					...morning,
					steps: {
						summarize: { kind: "agent", prompt: "Summarize yesterday's issues.", next: "post" },
						post: {
							kind: "web",
							method: "POST",
							url: "https://hooks.example.com/kira",
							body: "{{nodes.summarize.output.text}}",
							next: null,
						},
					},
				},
				person(BEA, 4),
				"d1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			// a step's kind reads as a person says it: a bot, not an agent
			yield* page
				.expect(
					Locator.inside(
						HtmlLocator.role("listitem", { name: "Step 1, Summarize" }),
						// its kind, said on its card after its number: "Step 1 · Bot"
						Locator.text("Bot"),
					),
				)
				.toExist()
			yield* page.click(HtmlLocator.role("button", { name: "More" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Edit as a new draft" }))
			yield* page.click(HtmlLocator.role("button", { name: "Add a step before step 2" }))
			// an end closes the path: it is offered only at its end
			yield* page.fire(HtmlLocator.role("menuitem", { name: "Flow" }), "keydown", {
				key: "ArrowRight",
			})
			yield* page.expect(HtmlLocator.role("menuitem", { name: "End" })).toBeAbsent()
			yield* pickStep(page, "Flow", "Wait")
			// renaming a step others take from says so, and they follow
			yield* inStep(
				page,
				"Summarize",
				Effect.gen(function* () {
					yield* page
						.expect(Locator.text("Post takes what it gives: renaming it changes that step too."))
						.toExist()
					yield* page.type(HtmlLocator.label("Step 1's name"), "Read up")
				}),
			)
			yield* page.click(HtmlLocator.role("button", { name: "Save draft" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Save draft" })).toBeAbsent()
			assert.deepStrictEqual(board.automations.version("a1", 2)?.definition.steps, {
				read_up: { kind: "agent", prompt: "Summarize yesterday's issues.", next: "wait" },
				wait: { kind: "wait", seconds: 60, next: "post" },
				post: {
					kind: "web",
					method: "POST",
					url: "https://hooks.example.com/kira",
					body: "{{nodes.read_up.output.text}}",
					next: null,
				},
			})
			assert.strictEqual(board.automations.version("a1", 2)?.definition.start, "read_up")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("turns on a version saved while an older one is on, from beside its name", async () => {
		const manual: Definition = {
			...morning,
			trigger: { kind: "manual" },
			start: "done",
			steps: { done: { kind: "end" } },
		}
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			const saved = made.automations.saveDraft("a1", 0, manual, person(BEA, 4), "d1")
			made.automations.turnOn("a1", 1, saved.digest, {}, person(BEA, 5), "on")
			made.automations.saveDraft("a1", 1, { ...manual, budget: 300 }, person(BEA, 6), "d2")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page.click(HtmlLocator.role("button", { name: "Turn on version 2" }))
			assert.strictEqual(board.automations.get("a1")?.live, 2)
			yield* page.expect(HtmlLocator.role("button", { name: "Turn on version 2" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN in the code: the page sent the newest version it had read as the one a save replaces,
	// so a draft opened on version 1 replaced a version 2 saved meanwhile without a word.
	it("does not save a draft over a version saved while it was open, and says which", async () => {
		const { board, layer, pulse } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			made.automations.saveDraft("a1", 0, morning, person(BEA, 4), "d1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomationLive, {})
			yield* page.click(HtmlLocator.role("button", { name: "More" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Edit as a new draft" }))
			yield* page.expect(Locator.text("Draft from version 1")).toExist()
			// someone saves version 2, and the page reads it
			board.automations.saveDraft(
				"a1",
				1,
				{ ...morning, trigger: { kind: "manual" } },
				person(BEA, 5),
				"d2",
			)
			yield* pulse
			yield* TestHost.settle
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			// the draft is still the one from version 1, and says what happened
			yield* page.expect(Locator.text("Draft from version 1")).toExist()
			yield* page.expect(Locator.text(newerSaved(2))).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Save draft" })).toBeDisabled()
			assert.deepStrictEqual(
				board.automations
					.versions("a1")
					.map((each) => each.number)
					.toSorted((a, b) => a - b),
				[1, 2],
			)
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	// SEEN: "Step 2" over two cards and "Step 3" over three, and "{{trigger.index}} {{trigger.item}}"
	it("gives each step its own number once paths split, and says a loop's item in words", async () => {
		const filing = (title: string, next: string | null) =>
			({ kind: "act", command: "IssueFile", input: { title }, next }) as const
		const { layer } = world((board) =>
			made(
				board,
				{
					...inKira,
					start: "each",
					steps: {
						each: {
							kind: "loop",
							items: "{{trigger.body.names}}",
							max: 5,
							each: "post",
							next: "both",
						},
						post: filing("{{trigger.index}} {{trigger.item.name}}", null),
						both: { kind: "parallel", branches: ["left", "right"], next: "last" },
						left: filing("Left", null),
						right: filing("Right", null),
						last: filing("Last", null),
					},
				},
				false,
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page.click(HtmlLocator.role("button", { name: "More" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Edit as a new draft" }))
			for (const name of ["1, Each", "2, Post", "3, Both", "4, Left", "5, Right", "6, Last"]) {
				yield* page.expect(HtmlLocator.role("listitem", { name: `Step ${name}` })).toExist()
			}
			yield* page
				.expect(Locator.text("Its place in the list The item › name", { exact: false }))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says at which step the builder can't write a draft, and moves between it and text", async () => {
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			made.automations.saveDraft("a1", 0, morning, person(BEA, 4), "d1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page.click(HtmlLocator.role("button", { name: "More" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Edit as a new draft" }))
			// the version's schedule, read back in words
			yield* page.expect(Locator.text("Runs every weekday at 9:00", { exact: false })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Add a step at the end" }))
			yield* pickStep(page, "Flow", "Wait")
			yield* inStep(page, "Wait", page.type(HtmlLocator.label("How long to wait"), "soon"))
			yield* page.click(HtmlLocator.role("button", { name: "Save draft" }))
			yield* page.expect(Locator.text("Wait: Say how long it waits", { exact: false })).toExist()
			yield* inStep(
				page,
				"Wait",
				Effect.gen(function* () {
					yield* page.change(HtmlLocator.label("Unit of waiting"), "seconds")
					yield* page.type(HtmlLocator.label("How long to wait"), "30")
				}),
			)
			// what the builder says, as text, saves as it was
			yield* page.click(HtmlLocator.role("button", { name: "Edit as text" }))
			yield* page.click(HtmlLocator.role("button", { name: "Save draft" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Save draft" })).toBeAbsent()
			const saved = board.automations.versions("a1").find((each) => each.number === 2)?.definition
			assert.deepStrictEqual(saved?.steps["wait"], { kind: "wait", seconds: 30, next: null })
			assert.strictEqual(saved?.start, "summarize")
			// written to go back to a step it came from, the builder can't show it, and says so
			yield* page.click(HtmlLocator.role("button", { name: "More" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Edit as a new draft" }))
			yield* page.click(HtmlLocator.role("button", { name: "Edit as text" }))
			const branching = JSON.stringify({
				...morning,
				steps: {
					...morning.steps,
					summarize: { kind: "agent", prompt: "Again", next: "summarize" },
				},
			})
			yield* page.type(HtmlLocator.label("Draft from version 2"), branching)
			yield* page.click(HtmlLocator.role("button", { name: "Edit in the builder" }))
			yield* page
				.expect(Locator.text("The builder can't show this one.", { exact: false }))
				.toExist()
			assert.strictEqual(board.automations.get("a1")?.latest, 2)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("retries a failed run from the page, and says which run the retry is of", async () => {
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			const saved = made.automations.saveDraft("a1", 0, morning, person(BEA, 4), "d1")
			made.automations.turnOn("a1", 1, saved.digest, {}, person(BEA, 5), "on")
			made.automations.runNow("a1", person(BEA, 6), "k1")
			made.automations.ended(
				"a1.1",
				"failed",
				0,
				7,
				undefined,
				undefined,
				"summarize: The model refused.",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			// a failed run says at which step, by its title, and keeps the host's line under Details
			const failed = HtmlLocator.role("listitem", { name: /Run 1 failed/u })
			yield* page.expect(Locator.inside(failed, Locator.text("Failed at Summarize."))).toExist()
			yield* page.expect(Locator.inside(failed, Locator.text("Details"))).toExist()
			yield* page.expect(failed).toHaveText(/summarize: The model refused\./u)
			yield* page.click(HtmlLocator.role("button", { name: "Retry run 1" }))
			yield* page.expect(Locator.text("Queued run 2, from the step that failed.")).toExist()
			yield* page.expect(Locator.text("Retry of #1", { exact: false })).toExist()
			assert.strictEqual(board.automations.run("a1.2")?.triggerKey, "retry:a1.1")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says a run whose bot could not reach the workspace in words, with the raw line under Details", async () => {
		const raw = "write_summary: The MCP server request failed: MCP HTTP status 502"
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			const saved = made.automations.saveDraft("a1", 0, morning, person(BEA, 4), "d1")
			made.automations.turnOn("a1", 1, saved.digest, {}, person(BEA, 5), "on")
			made.automations.runNow("a1", person(BEA, 6), "k1")
			made.automations.ended("a1.1", "failed", 0, 7, undefined, undefined, raw)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			const failed = HtmlLocator.role("listitem", { name: /Run 1 failed/u })
			yield* page.expect(Locator.inside(failed, Locator.text(COULD_NOT_REACH))).toExist()
			yield* page.expect(Locator.inside(failed, Locator.text(raw))).toExist()
			yield* page.expect(Locator.inside(failed, Locator.text(STEP_FAILED))).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("shows Kira's own reason for a failed run as it is, not under Details", async () => {
		const why =
			"It can't run: post: Its host is left to be filled in at run time, or isn't https: name it."
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			const saved = made.automations.saveDraft("a1", 0, morning, person(BEA, 4), "d1")
			made.automations.turnOn("a1", 1, saved.digest, {}, person(BEA, 5), "on")
			made.automations.runNow("a1", person(BEA, 6), "k1")
			made.automations.ended("a1.1", "failed", 0, 7, undefined, undefined, why)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			const failed = HtmlLocator.role("listitem", { name: /Run 1 failed/u })
			yield* page.expect(Locator.inside(failed, Locator.text(why))).toExist()
			yield* page.expect(Locator.inside(failed, Locator.text("Details"))).toBeAbsent()
			yield* page.expect(Locator.inside(failed, Locator.text(STEP_FAILED))).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says only that a run failed when its line names no step, claiming nothing of its steps", async () => {
		const raw = "The workflow script could not complete."
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			const saved = made.automations.saveDraft("a1", 0, morning, person(BEA, 4), "d1")
			made.automations.turnOn("a1", 1, saved.digest, {}, person(BEA, 5), "on")
			made.automations.runNow("a1", person(BEA, 6), "k1")
			made.automations.ended("a1.1", "failed", 0, 7, undefined, undefined, raw)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			const failed = HtmlLocator.role("listitem", { name: /Run 1 failed/u })
			yield* page.expect(Locator.inside(failed, Locator.text(NO_STEP_FAILED))).toExist()
			yield* page.expect(Locator.inside(failed, Locator.text(STEP_FAILED))).toBeAbsent()
			yield* page.expect(Locator.inside(failed, Locator.text(raw))).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("offers no Retry and no drafting on an archived one: only Restore and Duplicate act", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			const saved = made.automations.saveDraft("a1", 0, morning, person(BEA, 4), "d1")
			made.automations.turnOn("a1", 1, saved.digest, {}, person(BEA, 5), "on")
			made.automations.runNow("a1", person(BEA, 6), "k1")
			made.automations.ended("a1.1", "failed", 0, 7, undefined, undefined, "It broke.")
			made.automations.edit("a1", "archived", false, true, person(BEA, 8), "archive")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page.expect(HtmlLocator.role("button", { name: "Restore" })).toExist()
			yield* page.expect(HtmlLocator.role("listitem", { name: /Run 1 failed/u })).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Retry run 1" })).toBeAbsent()
			yield* page.expect(HtmlLocator.label("Write it in plain words")).toBeAbsent()
			yield* page
				.expect(Locator.text("One of your own bots can draft it", { exact: false }))
				.toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "More" }))
			yield* page.expect(HtmlLocator.role("menuitem", { name: "Duplicate" })).toExist()
			yield* page.expect(HtmlLocator.role("menuitem", { name: "Edit as a new draft" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says by the run why a retry is refused while it is off", async () => {
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			const saved = made.automations.saveDraft("a1", 0, morning, person(BEA, 4), "d1")
			made.automations.turnOn("a1", 1, saved.digest, {}, person(BEA, 5), "on")
			made.automations.runNow("a1", person(BEA, 6), "k1")
			made.automations.ended("a1.1", "failed", 0, 7, undefined, undefined, "It broke.")
			made.automations.turnOff("a1", person(BEA, 8), "off")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page.click(HtmlLocator.role("button", { name: "Retry run 1" }))
			// SEEN: it did nothing to be seen; the board's refusal now reads under the run
			const failed = HtmlLocator.role("listitem", { name: /Run 1 failed/u })
			yield* page
				.expect(Locator.inside(failed, HtmlLocator.role("alert")))
				.toHaveText("Turn it on to retry a run.")
			assert.isUndefined(board.automations.run("a1.2"))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("tries a draft before it is turned on, saying a try still spends model time", async () => {
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			made.automations.saveDraft("a1", 0, morning, person(BEA, 4), "d1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			// said beside the button, not as the page's first words
			yield* page.click(HtmlLocator.role("button", { name: "More" }))
			yield* page
				.expect(
					Locator.inside(
						HtmlLocator.role("menuitem", { name: /^Try this draft/u }),
						Locator.text(
							"A try sends nothing outside Kira. Its bot steps still act in Kira as its bot, and spend model time.",
						),
					),
				)
				.toExist()
			yield* page.click(HtmlLocator.role("menuitem", { name: /^Try this draft/u }))
			yield* page.expect(Locator.text("Queued try 1: it sends nothing outside.")).toExist()
			assert.deepStrictEqual(
				[board.automations.run("a1.1")?.dry, board.automations.run("a1.1")?.version],
				[true, 1],
			)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("tests a draft up to one step, saying first what a test that meets a bot spends", async () => {
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			made.automations.saveDraft("a1", 0, morning, person(BEA, 4), "d1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page.click(HtmlLocator.role("button", { name: "Test to Summarize" }))
			// nothing has run: it says what it spends, and waits for a yes
			assert.strictEqual(board.automations.runs("a1").length, 0)
			yield* page
				.expect(
					Locator.text(
						"This runs the version from its start and stops after Summarize. Its bot steps act in Kira as its bot and spend model time on this workspace's key, up to this automation's $2.00 a run. It sends nothing outside Kira.",
					),
				)
				.toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Cancel" }))
			assert.strictEqual(board.automations.runs("a1").length, 0)
			yield* page.click(HtmlLocator.role("button", { name: "Test to Summarize" }))
			yield* page.click(HtmlLocator.role("button", { name: "Run the test" }))
			yield* page
				.expect(Locator.text("Queued test 1: it stops after Summarize and sends nothing outside."))
				.toExist()
			assert.deepStrictEqual(
				[
					board.automations.run("a1.1")?.dry,
					board.automations.run("a1.1")?.version,
					board.automations.run("a1.1")?.only,
				],
				[true, 1, "summarize"],
			)
			// its run says it is a test, and where it stops
			yield* page.expect(Locator.text("Run 1 · test to step 1, Summarize")).toExist()
			// one at a time: a second is refused in the board's words while the first goes
			yield* page.click(HtmlLocator.role("button", { name: "Test to Post" }))
			yield* page.click(HtmlLocator.role("button", { name: "Run the test" }))
			yield* page.expect(Locator.text("A test of it is still going. Wait for it to end.")).toExist()
			assert.strictEqual(board.automations.runs("a1").length, 1)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says what an action would have done in words, with every field it would send", () => {
		assert.strictEqual(
			wouldWords({ command: "MessagePost", input: { channel: "general", body: "Hello" } }),
			"Post a message: Hello (channel general)",
		)
		assert.strictEqual(
			wouldWords({ command: "IssueSetPriority", input: { issue: "KIR-12", priority: "high" } }),
			"Set an issue's priority (issue KIR-12, priority high)",
		)
	})

	it("shows what a try would have sent", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			made.automations.saveDraft("a1", 0, morning, person(BEA, 4), "d1")
			made.automations.runNow("a1", person(BEA, 5), "k1", { dry: true, version: 1 })
			made.automations.ended("a1.1", "done", 0, 6, undefined, [
				{ step: "post", would: { method: "POST", url: "https://hooks.example.com/mon" } },
			])
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page
				.expect(HtmlLocator.label("What try 1 would have sent"))
				.toHaveText("Step 2, Post: POST https://hooks.example.com/mon")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says a step that runs another automation doesn't pass its result on yet", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			made.automations.create({ id: "a2", title: "Weekly report" }, person(BEA, 3), "a2")
			made.automations.saveDraft(
				"a1",
				0,
				{
					...morning,
					start: "child",
					steps: { child: { kind: "sub", automation: "a2", next: null } },
				},
				person(BEA, 4),
				"d1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page
				.expect(Locator.text("Runs Weekly report; its result isn't passed on yet"))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("starts from every unassigned High issue, built by hand, with how many match as it is built", async () => {
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			for (const [id, priority, assignee] of [
				["t1", "high", null],
				["t2", "high", BEA],
				["t3", "low", null],
			] as const) {
				made.issues.file({ id, title: id, priority, assignee }, person(BEA, 3), id)
			}
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheNew, {})
			yield* page.change(HtmlLocator.label("What starts it"), "queue")
			yield* page.change(HtmlLocator.label("Field for filter 1"), "assignee")
			yield* page.change(HtmlLocator.label("How filter 1 compares"), "empty")
			yield* page.expect(Locator.text("2 issues match now.", { exact: false })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "And where…" }))
			yield* page.change(HtmlLocator.label("Field for filter 2"), "priority")
			yield* page.change(HtmlLocator.label("Value for filter 2"), "high")
			yield* page.expect(Locator.text("1 issue matches now.", { exact: false })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Save draft" }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const [made] = board.automations.list()
		assert.strictEqual(board.automations.queueMatching(made?.id ?? "", 1, 10), 1)
	})

	it("turning on a queue says how many match now, and can leave them for only new ones", async () => {
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.issues.file(
				{ id: "t1", title: "Card declined", priority: "urgent" },
				person(BEA, 3),
				"t1",
			)
			made.automations.create({ id: "a1", title: "Work urgent issues" }, person(BEA, 3), "a1")
			made.automations.saveDraft(
				"a1",
				0,
				{
					...morning,
					trigger: {
						kind: "queue",
						view: "lake_issues",
						filters: [{ column: "priority", op: "eq", value: "urgent" }],
						on: ["issue"],
					},
				},
				person(BEA, 4),
				"d1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page.expect(Locator.text("1 record matches its queue now.")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Turn on for only new ones from now" }))
			yield* page.expect(HtmlLocator.role("button", { name: "State: On · version 1" })).toExist()
			assert.strictEqual(board.automations.queueMatching("a1", 1, 10), 0)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("makes a webhook address and shows it once", async () => {
		const { board, layer } = world(
			(made) => {
				made.bots.connect(BOT, "Claude", person(BEA, 2))
				made.automations.create({ id: "a1", title: "Triage" }, person(BEA, 3), "a1")
				const saved = made.automations.saveDraft(
					"a1",
					0,
					{ ...morning, trigger: { kind: "webhook" } },
					person(BEA, 4),
					"d1",
				)
				made.automations.turnOn("a1", 1, saved.digest, {}, person(BEA, 5), "on")
			},
			[],
			undefined,
			"https://kira-door-test.example.workers.dev",
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page.expect(HtmlLocator.role("heading", { name: "Webhook" })).toExist()
			// one may be in use: asked first, saying what happens to it
			yield* page.click(HtmlLocator.role("button", { name: "Make a new address" }))
			yield* page.expect(ask).toHaveText(/keeps working for 10 minutes after the new one is made/u)
			assert.strictEqual(board.automations.hookDigests("a1", 10).length, 0)
			yield* page.click(
				Locator.inside(ask, HtmlLocator.role("button", { name: "Make a new address" })),
			)
			yield* page.expect(HtmlLocator.label("Webhook address")).toExist()
			yield* page.expect(Locator.text("won't show it again")).toExist()
			assert.strictEqual(board.automations.hookDigests("a1", 10).length, 1)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("makes an email address at the workspace's own", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Inbox" }, person(BEA, 3), "a1")
			const saved = made.automations.saveDraft(
				"a1",
				0,
				{ ...morning, trigger: { kind: "email" } },
				person(BEA, 4),
				"d1",
			)
			made.automations.turnOn("a1", 1, saved.digest, {}, person(BEA, 5), "on")
		})
		const takesMail = GetDoor.toLayer(
			Effect.succeed(() => Effect.succeed({ url: null, mail: "kira@example.com" })),
		)
		// the secret is random: what the page asks for is checked, and what it is given is shown
		const shown = "kira+secret@example.com"
		const asked: Array<unknown> = []
		const made = MakeAutomationHook.toLayer(
			Effect.succeed((args) =>
				Effect.sync(() => {
					asked.push(args)
					return shown
				}),
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page.expect(Locator.text(EMAIL_STARTS_NOTHING)).toBeAbsent()
			const press = HtmlLocator.role("button", { name: "Make a new address" })
			yield* page.click(press)
			yield* page.click(Locator.inside(ask, press))
			yield* page.expect(HtmlLocator.label("Email address")).toHaveValue(shown)
			assert.deepStrictEqual(asked, [
				{ id: "a1", takes: { _tag: "Email", address: "kira@example.com" } },
			])
		}).pipe(Effect.scoped, Effect.provide([layer, takesMail, made]), Effect.runPromise)
	})

	it("takes the newest run's input as the webhook's sample, and offers its fields to a step", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Triage" }, person(BEA, 3), "a1")
			const saved = made.automations.saveDraft(
				"a1",
				0,
				{ ...morning, trigger: { kind: "webhook" } },
				person(BEA, 4),
				"d1",
			)
			made.automations.turnOn("a1", 1, saved.digest, {}, person(BEA, 5), "on")
			made.automations.admit(
				"a1",
				{
					key: "hook:1",
					cause: { kind: "webhook" },
					outside: true,
					input: JSON.stringify({ customer: { email: "a@b.test" } }),
				},
				6,
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page.click(HtmlLocator.role("button", { name: "More" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Edit as a new draft" }))
			yield* page.click(HtmlLocator.role("button", { name: "Use the latest run's input" }))
			yield* page
				.expect(HtmlLocator.label("A sample of what it receives (optional)"))
				.toHaveValue('{\n  "customer": {\n    "email": "a@b.test"\n  }\n}')
			yield* inStep(
				page,
				"Summarize",
				Effect.gen(function* () {
					yield* page.click(HtmlLocator.role("button", { name: "+ What started it" }))
					yield* page
						.expect(HtmlLocator.role("menuitem", { name: "Its customer › email" }))
						.toExist()
				}),
			)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN: a second press cleared the address shown at once, its secret not yet copied and gone for good
	it("asks before a new address takes the place of one shown, and a cancel keeps it as it is", async () => {
		const { layer } = world(
			(made) => {
				made.bots.connect(BOT, "Claude", person(BEA, 2))
				made.automations.create({ id: "a1", title: "Triage" }, person(BEA, 3), "a1")
				const saved = made.automations.saveDraft(
					"a1",
					0,
					{ ...morning, trigger: { kind: "webhook" } },
					person(BEA, 4),
					"d1",
				)
				made.automations.turnOn("a1", 1, saved.digest, {}, person(BEA, 5), "on")
			},
			[],
			undefined,
			"https://kira-door-test.example.workers.dev",
		)
		// each address the board would give, in turn, so the one shown can be told from the next
		const given = ["https://door.example/hook/first", "https://door.example/hook/second"]
		const hooks = MakeAutomationHook.toLayer(
			Effect.succeed(() => Effect.sync(() => given.shift() ?? null)),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			const address = HtmlLocator.label("Webhook address")
			const press = HtmlLocator.role("button", { name: "Make a new address" })
			yield* page.click(press)
			yield* page.click(Locator.inside(ask, press))
			yield* page.expect(address).toHaveValue("https://door.example/hook/first")
			// pressed again: the address shown stays until the question is answered
			yield* page.click(press)
			yield* page.expect(ask).toHaveText(/The address shown now won't be shown again/u)
			yield* page.expect(address).toHaveValue("https://door.example/hook/first")
			yield* page.click(Locator.inside(ask, HtmlLocator.role("button", { name: "Cancel" })))
			yield* page.expect(ask).toBeAbsent()
			yield* page.expect(address).toHaveValue("https://door.example/hook/first")
			// asked again, a yes makes another in its place
			yield* page.click(press)
			yield* page.click(Locator.inside(ask, press))
			yield* page.expect(address).toHaveValue("https://door.example/hook/second")
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, hooks)), Effect.runPromise)
	})
})

const ask = HtmlLocator.role("dialog", { name: "Make a new address?" })
/** What the builder says under a webhook start: its address is made by hand, on its page. */
const WEBHOOK_NOTE = "Once it's turned on, make its address on its page: it is shown once."

describe("an automation's words", () => {
	it("says a schedule as a person would, and a cron it cannot say as it is", () => {
		assert.strictEqual(cronWords("0 9 * * 1-5"), "every weekday at 9:00")
		assert.strictEqual(cronWords("30 8 * * *"), "every day at 8:30")
		assert.strictEqual(cronWords("0 17 * * 5"), "every Friday at 17:00")
		assert.strictEqual(cronWords("0 9 * * 1,3"), "every Monday and Wednesday at 9:00")
		assert.strictEqual(cronWords("0 9 * * 0,6"), "every weekend day at 9:00")
		assert.strictEqual(cronWords("*/15 * * * *"), "every 15 minutes")
		assert.strictEqual(cronWords("0 * * * *"), "every hour")
		assert.strictEqual(cronWords("0 9 1 * *"), "on day 1 of every month at 9:00")
		assert.strictEqual(cronWords("0 9 31L * *"), "on the last day of every month at 9:00")
		assert.strictEqual(
			cronWords("0 9 30L * *"),
			"on day 30 of every month, or its last day, at 9:00",
		)
		assert.strictEqual(cronWords("5 4 * 2 *"), "on the cron schedule 5 4 * 2 *")
	})

	it("names an untitled one from the person's first words, cut at a word", () => {
		assert.strictEqual(
			titleFrom("post yesterday's new issues at 9."),
			"Post yesterday's new issues at 9",
		)
		assert.strictEqual(
			titleFrom("  \nEvery Monday, list the open bugs.\nThen post them."),
			"Every Monday, list the open bugs",
		)
		assert.strictEqual(
			titleFrom(
				"Every weekday morning collect the issues filed overnight and summarize them for the team",
			),
			"Every weekday morning collect the issues filed overnight and…",
		)
	})

	it("asks the drafting bot to pass each step's answer on, and to set a budget", () => {
		const ask = draftAsk({
			id: "a1",
			title: "Morning summary",
			was: 0,
			words: "Post the list.",
			named: null,
		})
		assert.include(ask, "{{nodes.<step id>.output}}")
		assert.include(ask, "0 stops every run")
	})

	it("asks the drafting bot to act in Kira from an agent step, and to say what it can't", () => {
		const ask = draftAsk({ id: "a1", title: "Bugs", was: 0, words: "Reply to bugs.", named: null })
		assert.include(ask, "in an agent step")
		assert.include(ask, "tell me rather than leaving it out")
	})

	// SEEN: one drafted from plain words kept the person's whole sentence as its title
	it("asks the drafting bot for a short name only while its title is the one made from the words", () => {
		const words = "When run by hand, reply with the single word PLAIN"
		const asked = draftAsk({ id: "a1", title: words, was: 0, words, named: words })
		assert.include(asked, `name = { was: "${words}", to:`)
		assert.include(asked, "2 to 5 words")
		const theirs = draftAsk({ id: "a1", title: "PLAIN replies", was: 0, words, named: null })
		assert.notInclude(theirs, "name = {")
	})

	// SEEN: "When a issue changes" for a trigger waiting on a label, and "kira · act" for a post
	// SEEN: "A issue changed" for a run on a label put on
	it("says what started a run on a change: which record, and made or which field", () => {
		assert.strictEqual(
			causeWords({ kind: "event", type: "issue", record: "t1", field: "labels" }),
			"An issue's labels changed",
		)
		assert.strictEqual(
			causeWords({ kind: "event", type: "issue", record: "t1", field: "created" }),
			"An issue was filed",
		)
		assert.strictEqual(
			causeWords({ kind: "event", type: "message", record: "m1", field: "created" }),
			"A message was posted",
		)
	})

	it("says every condition a trigger holds, and what a step does and where", () => {
		assert.strictEqual(
			triggerWords({ kind: "event", on: "issue", fields: { priority: "urgent", done: false } }),
			"When an issue is filed or changes, if its priority is Urgent and its done is no",
		)
		assert.strictEqual(
			triggerWords({ kind: "event", on: "doc", project: "p1", when: { kind: "created" } }),
			"When a doc is made in a project",
		)
		assert.strictEqual(
			triggerWords(
				{
					kind: "event",
					on: "issue",
					when: { kind: "changed", field: "labels" },
					conditions: [
						{ field: "labels", has: "l_bug" },
						{ field: "labels", hasNot: "l_ui" },
					],
				},
				(_, id) => (id === "l_bug" ? "Bug" : "Design"),
			),
			"When an issue's labels change, if it has the label Bug and it doesn't have the label Design",
		)
		assert.strictEqual(
			triggerWords({ kind: "event", on: "message", when: { kind: "changed" } }),
			"When a message changes",
		)
		assert.strictEqual(
			stepWords({
				kind: "tool",
				connection: "kira",
				tool: "act",
				input: {
					command: "MessagePost",
					input: { channel: "general", body: "{{nodes.a.output}}" },
				},
				next: null,
			}),
			"kira · act · command MessagePost, channel general, body {{nodes.a.output}}",
		)
	})

	it("says the bot is drafting it until a newer version is saved, then says which", () => {
		assert.strictEqual(
			draftingWords("Max", 0, 0),
			"Max is drafting it. The draft shows here as a new version when it's saved. ",
		)
		assert.strictEqual(
			draftingWords("Max", 0, 1),
			"Max saved a draft: version 1. Read it, try it, then turn it on. ",
		)
	})
})

const TheCopy = Html.component({
	name: "TheCopy",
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
					view: () => AutomationCopyPage(h, { key: "page", props: { id: "a1" } }),
				}),
		}),
})

describe("a copy of an automation", () => {
	/** Its newest draft, after the version that is on: the copy begins from this one. */
	const evening: Definition = {
		...morning,
		steps: {
			...morning.steps,
			summarize: { kind: "agent", prompt: "Summarize today's issues.", next: "post" },
		},
	}

	it("is offered on its page, on or off", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			const saved = made.automations.saveDraft("a1", 0, morning, person(BEA, 4), "d1")
			made.automations.turnOn("a1", 1, saved.digest, {}, person(BEA, 5), "on")
		})
		const at = await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page.click(HtmlLocator.role("button", { name: "More" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Duplicate" }))
			const router = yield* Router.Router
			return router.location().url
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(at, automationCopyHref("a1"))
	})

	it("opens named as a copy, with its newest draft, and makes one that is off only when saved", async () => {
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			const saved = made.automations.saveDraft("a1", 0, morning, person(BEA, 4), "d1")
			made.automations.turnOn("a1", 1, saved.digest, {}, person(BEA, 5), "on")
			made.automations.saveDraft(
				"a1",
				1,
				evening,
				{ ...person(BEA, 6), outside: true, untrusted: true },
				"d2",
			)
		})
		const at = await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheCopy, {})
			yield* page.expect(HtmlLocator.label("Name")).toHaveValue("Copy of Morning summary")
			// it begins from the one copied: no starting drafts to pick over it
			yield* page.expect(HtmlLocator.role("group", { name: "Start from" })).toBeAbsent()
			yield* inStep(
				page,
				"Summarize",
				page
					.expect(HtmlLocator.label("What its bot is asked"))
					.toHaveValue("Summarize today's issues."),
			)
			assert.strictEqual(board.automations.list().length, 1)
			yield* page.click(HtmlLocator.role("button", { name: "Save draft" }))
			const router = yield* Router.Router
			return router.location().url
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const copy = board.automations.list().find((each) => each.id !== "a1")
		assert.deepStrictEqual(
			[copy?.title, copy?.latest, copy?.on],
			["Copy of Morning summary", 1, false],
		)
		// copied as it was, its words are still the untrusted bot's
		assert.isTrue(board.automations.version(copy?.id ?? "", 1)?.outside)
		const definition = board.automations.version(copy?.id ?? "", 1)?.definition
		assert.deepStrictEqual(
			[definition?.trigger, definition?.start, definition?.steps, definition?.bot],
			[evening.trigger, evening.start, evening.steps, evening.bot],
		)
		// the one copied is as it was
		assert.deepStrictEqual(
			[board.automations.get("a1")?.on, board.automations.get("a1")?.latest],
			[true, 2],
		)
		assert.strictEqual(at, automationHref(copy?.id ?? ""))
	})
})

// SEEN on a dev stage: Cara opened Ben's automation, "Runs as Ben via Rex", turned it on and it
// acted as Ben. An automation acts and spends as one person, whoever runs it: anyone edits it, runs
// it, stops it and puts it away, and turned on by someone else, with a bot of theirs, it is theirs.
describe("an automation that runs as someone else", () => {
	const BEN = "ben@example.com"
	const REX = `agent_${"f".repeat(32)}`
	/** Ben's automation, on, running as his Rex; Bea, who reads it, has a bot of her own. */
	const bens = (made: Parameters<NonNullable<Parameters<typeof world>[0]>>[0]) => {
		made.people.invite(BEN, person(BEA, 1))
		made.people.join(BEN, "Ben", person(BEN, 2))
		made.bots.connect(REX, "Rex", person(BEN, 2))
		made.bots.connect(BOT, "Claude", person(BEA, 2))
		made.automations.create({ id: "a1", title: "Morning summary" }, person(BEN, 3), "a1")
		const saved = made.automations.saveDraft(
			"a1",
			0,
			{ ...morning, bot: REX },
			person(BEN, 4),
			"d1",
		)
		made.automations.turnOn("a1", 1, saved.digest, {}, person(BEN, 5), "on")
	}

	it("is edited, run and stopped by anyone, and runs as its person", async () => {
		const { board, layer } = world(bens)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			const side = HtmlLocator.role("complementary", { name: "Properties" })
			yield* page.expect(Locator.inside(side, Locator.text("Runs as Ben via Rex"))).toExist()
			yield* page
				.expect(
					Locator.text(
						"Runs as Ben, whoever runs it: it acts and spends as them. Turn it on yourself to make it yours.",
					),
				)
				.toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "State: On · version 1" })).toExist()
			yield* page.expect(HtmlLocator.role("textbox", { name: "Title" })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "More" }))
			for (const item of [
				/^Try it/u,
				"Duplicate",
				"Archive",
				"Edit as a new draft",
				/^Take it over/u,
			]) {
				yield* page.expect(HtmlLocator.role("menuitem", { name: item })).toExist()
			}
			yield* page.click(HtmlLocator.role("button", { name: "More" }))
			yield* page.click(HtmlLocator.role("button", { name: "Run now" }))
			yield* TestHost.settle
			assert.strictEqual(board.automations.run("a1.1")?.forPerson, BEN)
			yield* page.click(HtmlLocator.role("button", { name: "Turn off" }))
			yield* TestHost.settle
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.isFalse(board.automations.get("a1")?.on)
	})

	it("is taken over with a bot of the reader's, once they say yes to what that means", async () => {
		const { board, layer } = world(bens)
		const runsAs = () => {
			const automation = board.automations.get("a1")
			return automation === undefined ? null : board.automations.runsAs(automation)
		}
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page.click(HtmlLocator.role("button", { name: "More" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: /^Take it over/u }))
			// asked first, and not turned on by asking
			yield* page
				.expect(Locator.text("Until now it did so as Ben, who is told.", { exact: false }))
				.toExist()
			yield* page.expect(HtmlLocator.label("Runs as")).toHaveValue(BOT)
			assert.deepStrictEqual([board.automations.get("a1")?.live, runsAs()], [1, BEN])
			yield* page.click(HtmlLocator.role("button", { name: "Turn it on as mine" }))
			yield* TestHost.settle
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual([board.automations.get("a1")?.live, runsAs()], [2, BEA])
		assert.strictEqual(board.automations.version("a1", 2)?.definition.bot, BOT)
	})

	it("with no bot of the reader's that can run it, says so and can't be turned on as theirs", async () => {
		const { board, layer } = world((made) => {
			bens(made)
			made.bots.disconnect(BOT, person(BEA, 6))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page.click(HtmlLocator.role("button", { name: "More" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: /^Take it over/u }))
			yield* page
				.expect(Locator.text("None of your bots can run it now.", { exact: false }))
				.toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Turn it on as mine" })).toBeDisabled()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(board.automations.get("a1")?.live, 1)
	})

	it("archived, anyone puts it back, off", async () => {
		const { board, layer } = world((made) => {
			bens(made)
			made.automations.edit("a1", "archived", false, true, person(BEN, 6), "ar")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page.expect(Locator.text(ARCHIVED_SAYS)).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Restore" }))
			yield* TestHost.settle
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const automation = board.automations.get("a1")
		assert.deepStrictEqual([automation?.archived, automation?.on], [false, false])
	})

	it("is handed over by asking: the one picked is told, and it runs as before", async () => {
		const { board, layer } = world((made) => {
			made.people.invite(BEN, person(BEA, 1))
			made.people.join(BEN, "Ben", person(BEN, 2))
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			const saved = made.automations.saveDraft("a1", 0, morning, person(BEA, 4), "d1")
			made.automations.turnOn("a1", 1, saved.digest, {}, person(BEA, 5), "on")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page.click(HtmlLocator.role("button", { name: "Hand over to…" }))
			yield* page.expect(HtmlLocator.label("To")).toHaveValue(BEN)
			yield* page.click(HtmlLocator.role("button", { name: "Ask them" }))
			yield* page.expect(Locator.text("Ben was asked", { exact: false })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(board.notices.inbox(BEN).entries[0]?.subject, "a1")
		const automation = board.automations.get("a1")
		assert.strictEqual(automation === undefined ? "" : board.automations.runsAs(automation), BEA)
	})

	it("is the page it always was to the person it runs as", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			const saved = made.automations.saveDraft("a1", 0, morning, person(BEA, 4), "d1")
			made.automations.turnOn("a1", 1, saved.digest, {}, person(BEA, 5), "on")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page.expect(HtmlLocator.role("button", { name: "Run now" })).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "State: On · version 1" })).toExist()
			yield* page.expect(HtmlLocator.role("textbox", { name: "Title" })).toExist()
			yield* page
				.expect(Locator.text("Turn it on yourself to make it yours.", { exact: false }))
				.toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "More" }))
			for (const item of ["Edit as a new draft", "Duplicate", "Archive"]) {
				yield* page.expect(HtmlLocator.role("menuitem", { name: item })).toExist()
			}
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("duplicated, the copy runs as the one who saved it, on a bot of theirs", async () => {
		const { board, layer } = world(bens)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheCopy, {})
			// Ben's Rex is not offered to her, so it runs as her own Claude
			yield* page.expect(HtmlLocator.role("option", { name: /^Rex/u })).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Save draft" }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const copy = board.automations.list().find((each) => each.id !== "a1")
		assert.strictEqual(board.automations.version(copy?.id ?? "", 1)?.definition.bot, BOT)
		assert.strictEqual(copy === undefined ? null : board.automations.runsAs(copy), BEA)
	})

	// SEEN in a browser: her copy form held Ben's bot, preselected and named by its id
	// ("agent_… (not a bot of yours)"), so her first save was refused
	it("her copy form names neither his bot nor any id: Runs as starts on her own", async () => {
		const { layer } = world(bens)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheCopy, {})
			yield* page.expect(HtmlLocator.role("option", { name: /^Claude · connected/u })).toExist()
			yield* page.expect(HtmlLocator.role("option", { name: /agent_/u })).toBeAbsent()
			yield* page.expect(HtmlLocator.role("option", { name: /^Rex/u })).toBeAbsent()
			yield* page
				.expect(HtmlLocator.role("option", { name: "A bot that isn't yours" }))
				.toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("with no bot of hers that can run it, her copy starts on none, saves as a draft, and says to pick one", async () => {
		const { board, layer } = world((made) => {
			bens(made)
			made.bots.set(BOT, "paused", true, person(BEA, 6))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheCopy, {})
			yield* page.expect(HtmlLocator.role("option", { name: "No bot can run it" })).toExist()
			yield* page
				.expect(HtmlLocator.role("link", { name: "Make or resume one under Bots" }))
				.toHaveAttribute("href", "/bots/yours")
			yield* page.expect(HtmlLocator.role("option", { name: /agent_/u })).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Save draft" }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		// a draft with no bot is saved all the same (KIR-339): the copy is made, runs as none, and says
		// the one thing to fix; it cannot be turned on until she picks a bot
		const made = board.automations.list().filter((each) => each.id !== "a1")
		assert.lengthOf(made, 1)
		assert.deepStrictEqual(
			board.automations
				.versions(made[0]?.id ?? "")
				.map((version) => [version.definition.bot, version.problems.map((problem) => problem.why)]),
			[["", ["Pick who it runs as."]]],
		)
	})

	it("the person it runs as copies it on the same bot, though another of theirs comes first", async () => {
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			// connected later, so listed first, and what a new one starts on
			made.bots.connect(BOT_AGAIN, "Codex", person(BEA, 3))
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 4), "a1")
			made.automations.saveDraft("a1", 0, morning, person(BEA, 5), "d1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheCopy, {})
			yield* page.click(HtmlLocator.role("button", { name: "Save draft" }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const copy = board.automations.list().find((each) => each.id !== "a1")
		assert.strictEqual(board.automations.version(copy?.id ?? "", 1)?.definition.bot, BOT)
	})
})

describe("leaving a draft that isn't saved", () => {
	const leave = HtmlLocator.role("dialog", { name: "Leave without saving?" })
	it("on a new automation, a second press after its save opens that one and makes no other", async () => {
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
		})
		const at = await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheNew, {})
			yield* inStep(
				page,
				"Ask a bot",
				page.type(HtmlLocator.label("What its bot is asked"), "Summarize the week."),
			)
			yield* page.click(HtmlLocator.role("button", { name: "Save draft" }))
			// its page is on the way, and this one still stands
			yield* page.expect(HtmlLocator.role("button", { name: "Save draft" })).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Opening…" }))
			const router = yield* Router.Router
			return router.location().url
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const made = board.automations.list()
		assert.strictEqual(made.length, 1)
		assert.strictEqual(made[0]?.latest, 1)
		assert.strictEqual(at, automationHref(made[0]?.id ?? ""))
	})

	const leaveDraft = HtmlLocator.role("dialog", { name: "Leave without saving this draft?" })

	it("on a new automation, asks before a move away once it is written in, and goes on a yes", async () => {
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheNew, {})
			const router = yield* Router.Router
			const before = router.location().url
			yield* inStep(
				page,
				"Ask a bot",
				page.type(HtmlLocator.label("What its bot is asked"), "Summarize the week."),
			)
			yield* page.click(HtmlLocator.role("button", { name: "Cancel" }))
			yield* page.expect(leave).toExist()
			assert.strictEqual(router.location().url, before)
			// staying keeps what was written
			yield* page.click(Locator.inside(leave, HtmlLocator.role("button", { name: "Cancel" })))
			yield* page.expect(leave).toBeAbsent()
			yield* inStep(
				page,
				"Ask a bot",
				page.expect(HtmlLocator.label("What its bot is asked")).toHaveValue("Summarize the week."),
			)
			yield* page.click(HtmlLocator.role("button", { name: "Cancel" }))
			yield* page.click(Locator.inside(leave, HtmlLocator.role("button", { name: "Leave" })))
			yield* TestHost.settle
			assert.strictEqual(router.location().url, automationsHref())
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(board.automations.list().length, 0)
	})

	it("on a new automation, goes at once when nothing was written, and after a save", async () => {
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
		})
		const left = await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheNew, {})
			yield* page.click(HtmlLocator.role("button", { name: "Cancel" }))
			yield* page.expect(leave).toBeAbsent()
			const router = yield* Router.Router
			return router.location().url
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(left, automationsHref())
		const at = await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheNew, {})
			yield* inStep(
				page,
				"Ask a bot",
				page.type(HtmlLocator.label("What its bot is asked"), "Summarize the week."),
			)
			yield* page.click(HtmlLocator.role("button", { name: "Save draft" }))
			yield* page.expect(leave).toBeAbsent()
			const router = yield* Router.Router
			return router.location().url
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(at, automationHref(board.automations.list()[0]?.id ?? ""))
	})

	it("on an automation's page, asks before a move away from a changed draft, and not from one saved", async () => {
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			made.automations.saveDraft("a1", 0, morning, person(BEA, 4), "d1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			const router = yield* Router.Router
			const before = router.location().url
			yield* page.click(HtmlLocator.role("button", { name: "More" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Edit as a new draft" }))
			// opened and untouched, a move away is not held
			yield* inStep(
				page,
				"Summarize",
				page.expect(HtmlLocator.label("What its bot is asked")).toExist(),
			)
			yield* inStep(
				page,
				"Summarize",
				page.type(HtmlLocator.label("What its bot is asked"), "Summarize the week."),
			)
			yield* page.click(HtmlLocator.role("button", { name: "More" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Duplicate" }))
			yield* page.expect(leaveDraft).toExist()
			assert.strictEqual(router.location().url, before)
			yield* page.click(Locator.inside(leaveDraft, HtmlLocator.role("button", { name: "Cancel" })))
			// saved, nothing is left to lose: the move goes at once
			yield* page.click(HtmlLocator.role("button", { name: "Save draft" }))
			assert.strictEqual(board.automations.get("a1")?.latest, 2)
			yield* page.click(HtmlLocator.role("button", { name: "More" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Duplicate" }))
			yield* page.expect(leaveDraft).toBeAbsent()
			assert.strictEqual(router.location().url, automationCopyHref("a1"))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("on an automation's page, leaves a changed draft on a yes", async () => {
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			made.automations.saveDraft("a1", 0, morning, person(BEA, 4), "d1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			const router = yield* Router.Router
			yield* page.click(HtmlLocator.role("button", { name: "More" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Edit as a new draft" }))
			yield* inStep(
				page,
				"Summarize",
				page.type(HtmlLocator.label("What its bot is asked"), "Summarize the week."),
			)
			yield* page.click(HtmlLocator.role("button", { name: "More" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Duplicate" }))
			yield* page.click(Locator.inside(leaveDraft, HtmlLocator.role("button", { name: "Leave" })))
			yield* TestHost.settle
			assert.strictEqual(router.location().url, automationCopyHref("a1"))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(board.automations.get("a1")?.latest, 1)
	})
})

describe("a draft turned to text", () => {
	it("takes the caret on a new automation", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheNew, {})
			yield* page.click(HtmlLocator.role("button", { name: "Edit as text" }))
			yield* page.expect(HtmlLocator.label("First draft")).toBeFocused()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("takes the caret on an automation's page, from the builder or as it opens", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			made.automations.saveDraft("a1", 0, morning, person(BEA, 4), "d1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			const text = HtmlLocator.label("Draft from version 1")
			yield* page.click(HtmlLocator.role("button", { name: "More" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Edit as a new draft" }))
			yield* page.click(HtmlLocator.role("button", { name: "Edit as text" }))
			yield* page.expect(text).toBeFocused()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
