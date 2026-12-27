import { momentOf } from "../src/OnceMoment.ts"
import { AutomationGlance } from "@kira/board/Automations"
import type { Definition } from "@kira/board/Automations"
import type { Board } from "@kira/board/Board"
import { Refused } from "@kira/board/Refused"
import { person } from "@kira/board/Values"
import { Clock, Deferred, Effect, Layer, Redacted, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Router } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it, vi } from "vitest"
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
import { hookAddress, MakeAutomationHook, SaveAutomationDraft } from "../src/kira/Automations.ts"
import { KeepWebhookSecret } from "../src/kira/AutomationSecrets.ts"
import { GetDoor } from "../src/settings/Door.ts"
import { AutomationsPage, lastWords } from "../src/AutomationsPage.ts"
import { COULD_NOT_REACH, NO_STEP_FAILED, STEP_FAILED } from "../src/RunSteps.ts"
import { CatalogEntryOf } from "../src/bots/ConnectApp.ts"
import type { ApiOperation } from "@kira/board/ApiAutomation"
import type { CatalogDetail } from "@kira/board/Catalog"
import type { Sql } from "@kira/board/Sql"
import { AutomationNewPage } from "../src/AutomationNewPage.ts"
import { AutomationCopyPage } from "../src/AutomationCopyPage.ts"
import {
	automationCopyHref,
	automationHref,
	automationsArchivedHref,
	automationNewHref,
	automationsHref,
} from "../src/routes.ts"
import { DISCARDED } from "../src/UnsavedText.ts"
import { LiveIssues } from "../src/LiveIssues.ts"
import { NowProvider } from "../src/Now.ts"
import { ago } from "../src/Dates.ts"
import { readerTimeZone } from "../src/ui/uicontext/components/domain/Time.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { inStep, pickStep, stepSettings } from "./stepPanel.ts"
import { BEA, StageMessage, UNREACHED, world as worldOf } from "./world.ts"
import {
	APPEARS_IN,
	appearsIn,
	STARTS,
	startsOnEvent,
	startsOnEventId,
	startsWith,
} from "./automationStarts.ts"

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
					view: () => AutomationsPage(h, { key: "page", props: { view: { _tag: "Every" } } }),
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
					view: () => AutomationsPage(h, { key: "page", props: { view: { _tag: "On" } } }),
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
					view: () => AutomationsPage(h, { key: "page", props: { view: { _tag: "Archived" } } }),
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

/** The automation page's Settings tab, where each run's fields live. */
const TheSettings = Html.component({
	name: "TheSettings",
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
					view: () => AutomationPage(h, { key: "page", props: { id: "a1", tab: "settings" } }),
				}),
		}),
})

/** The automation page's Runs tab, where the runs it has had are listed. */
const TheRuns = Html.component({
	name: "TheRuns",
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
					view: () => AutomationPage(h, { key: "page", props: { id: "a1", tab: "runs" } }),
				}),
		}),
})
/** The runs a page has read: one, standing as told. */
const oneRun = (state: string) => [{ id: "a1.1", state }]

/** A flow of steps kira runs itself, and one with a step that needs the agent service. */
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

/**
 * A test that mounts the automation's page and clicks through a save or two: about half a second
 * alone, but past vitest's five on a loaded CI runner (two of them timed out there and passed on
 * rerun; run twelve at once with forty busy processes beside them, three of the twelve runs failed on
 * it, and with this limit none did). Given room, not
 * made quicker: the time is the page's mount and its clicks.
 */
const MOUNT_AND_CLICK = 30_000

/**
 * An address made: its secret's digest is WebCrypto's own work, which settling the page does not
 * wait for, and on a busy machine it comes after the page has gone quiet.
 */
const digested = (made: () => boolean) =>
	Effect.andThen(
		Effect.promise(async () => {
			for (let tries = 0; tries < 500 && !made(); tries += 1) {
				await new Promise((done) => {
					globalThis.setTimeout(done, 10)
				})
			}
		}),
		TestHost.settle,
	)

it(
	"shows live callers before stopping a child and leaves its callers on",
	async () => {
		const { board, layer } = world((b) => {
			made(b, morning, true)
			b.automations.create({ id: "parent", title: "Weekly digest" }, person(BEA, 6), "parent")
			const version = b.automations.saveDraft(
				"parent",
				0,
				{
					...morning,
					start: "summary",
					steps: { summary: { kind: "sub", automation: "a1", next: null } },
				},
				person(BEA, 7),
				"draft",
			)
			b.automations.turnOn("parent", 1, version.digest, {}, person(BEA, 8), "live")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			const click = (name: string) => page.click(HtmlLocator.role("button", { name }))
			yield* page.expect(Locator.text("Used by 1 live automation")).toExist()
			yield* page
				.expect(HtmlLocator.role("link", { name: "Weekly digest · summary" }))
				.toHaveAttribute("href", "/automation/parent/version/1?step=summary")
			yield* click("Turn off")
			yield* page
				.expect(Locator.text("Calls from Weekly digest will fail", { exact: false }))
				.toExist()
			yield* click("Cancel")
			assert.isTrue(board.automations.get("a1")?.on)
			yield* click("Turn off")
			yield* page.click(
				Locator.inside(
					HtmlLocator.role("dialog", { name: "Turn off Morning summary?" }),
					HtmlLocator.role("button", { name: "Turn off" }),
				),
			)
			assert.isFalse(board.automations.get("a1")?.on)
			assert.isTrue(board.automations.get("parent")?.on)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	},
	MOUNT_AND_CLICK,
)

describe("automations on a workspace with no agents' host", () => {
	it(
		"says nothing on the list while none that is on needs the agent service",
		async () => {
			const { layer } = world(() => {}, [])
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheList, {})
				yield* page.expect(Locator.text(NEEDS, { exact: false })).toBeAbsent()
				// a definition is still worth keeping before there is a host
				yield* page.expect(HtmlLocator.role("button", { name: "New automation" })).toExist()
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
			// one that is on and runs in kira itself, and one that needs the service but is not on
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
		},
		MOUNT_AND_CLICK,
	)

	// KIR-1081: one with no bot read Owner "nobody yet", though its runs act for whoever turned it on
	it("names whom one with no bot acts for in its Owner, not nobody", async () => {
		const { layer } = world((board) => made(board, { ...inKira, bot: "" }, true), [])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheList, {})
			yield* page.expect(Locator.text("Morning summary")).toExist()
			yield* page.expect(Locator.text("nobody yet", { exact: false })).toBeAbsent()
			yield* page.expect(Locator.text("Bea", { exact: false })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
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

	it("names the step that needs it on the automation's own page, and says nothing of one that runs in kira", async () => {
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
	it("offers no press the board would refuse: the reason stands, and a step kira runs is still tested", async () => {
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
		// one kira runs itself is turned on here, and one with a host that only didn't answer is too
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
	it("names its first step for what it does", async () => {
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
			// no way in but the builder: nothing asks for words to draft from
			yield* page.expect(Locator.text("Write it in plain words")).toBeAbsent()
			yield* page.expect(Locator.text("One of your own bots can draft it")).toBeAbsent()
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

	const TheWeekly = Html.component({
		name: "TheWeekly",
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
						view: () => AutomationNewPage(h, { key: "page", props: { from: "weekly-digest" } }),
					}),
			}),
	})

	it("starts from a ready draft, filled in to change and save", async () => {
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.channels.create({ id: "launch", title: "launch" }, person(BEA, 3), "c-launch")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheWeekly, {})
			// where it posts is the person's to pick: no channel is assumed
			yield* page.change(HtmlLocator.label("Channel to post in"), "launch")
			yield* page.click(HtmlLocator.role("button", { name: "Use this" }))
			yield* page.expect(HtmlLocator.label("Name")).toHaveValue("Weekly digest")
			yield* page.expect(Locator.text("Runs every Monday at 9:00", { exact: false })).toExist()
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
			// the app writes no once and no catchUp; the board's own decode of the write reads them in
			once: null,
			catchUp: false,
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
			const page = yield* HtmlPlay.make(TheWebhook, {})
			yield* page.type(HtmlLocator.label("Name"), "Bug reports")
			yield* page.expect(HtmlLocator.label("Name")).toHaveValue("Bug reports")
			yield* page.expect(Locator.text(WEBHOOK_NOTE, { exact: false })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Save draft" }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const [made] = board.automations.list()
		const saved = board.automations.version(made?.id ?? "", 1)
		assert.strictEqual(made?.title, "Bug reports")
		// no check is written none; the board's own decode of the write reads it back in
		assert.deepStrictEqual(saved?.definition.trigger, {
			kind: "webhook",
			verification: { _tag: "None" },
		})
		const file = saved?.definition.steps["file_issue"]
		assert.isTrue(file?.kind === "agent" && file.prompt.includes("{{trigger.body}}"))
	})

	/** The new page opened for the webhook recipe, as the empty list's gallery opens it. */
	const TheWebhook = Html.component({
		name: "TheWebhook",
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
						view: () => AutomationNewPage(h, { key: "page", props: { from: "webhook-issue" } }),
					}),
			}),
	})
	/** The new page opened for the daily-summary recipe, as the empty list's gallery opens it. */
	const TheDaily = Html.component({
		name: "TheDaily",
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
						view: () => AutomationNewPage(h, { key: "page", props: { from: "daily-summary" } }),
					}),
			}),
	})

	it("starts a daily summary whose second step posts what the first wrote", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.channels.create({ id: "launch", title: "launch" }, person(BEA, 3), "c-launch")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDaily, {})
			yield* page.change(HtmlLocator.label("Channel to post in"), "launch")
			yield* page.click(HtmlLocator.role("button", { name: "Use this" }))
			yield* page.expect(Locator.text("Runs every day at 9:00", { exact: false })).toExist()
			yield* page.expect(HtmlLocator.role("listitem", { name: "Step 2, Post summary" })).toExist()
			yield* inStep(
				page,
				"Write summary",
				page.expect(Locator.text("Post summary takes what it gives", { exact: false })).toExist(),
			)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says a schedule in words, its cron line behind a disclosure opened for one it can't name", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.channels.create({ id: "launch", title: "launch" }, person(BEA, 3), "c-launch")
		})
		const opened = Locator.and(Locator.tag("details"), Locator.attr("open"))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDaily, {})
			yield* page.change(HtmlLocator.label("Channel to post in"), "launch")
			yield* page.click(HtmlLocator.role("button", { name: "Use this" }))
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
			// SEEN (KIR-1250): a line naming no time read "Runs every day at 25:61"
			yield* page.type(HtmlLocator.label("As a cron line"), "61 25 * * *")
			yield* page
				.expect(Locator.text("That cron line names no time: its minute, 61, isn't 0–59."))
				.toExist()
			yield* page.expect(Locator.text("25:61", { exact: false })).toBeAbsent()
			yield* page.expect(Locator.text("Runs ", { exact: false })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("reads what a step fills in when it runs in words under its field, keeping what is written", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.channels.create({ id: "launch", title: "launch" }, person(BEA, 3), "c-launch")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDaily, {})
			yield* page.change(HtmlLocator.label("Channel to post in"), "launch")
			yield* page.click(HtmlLocator.role("button", { name: "Use this" }))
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
			const web = yield* HtmlPlay.make(TheWebhook, {})
			yield* inStep(web, "File issue", web.expect(Locator.text("Uses what started it.")).toExist())
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("puts what any step before gave in a step, not only the one just before", async () => {
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheNew, {})
			yield* inStep(
				page,
				"Ask a bot",
				page.type(HtmlLocator.label("What its bot is asked"), "Summarize the report."),
			)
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

	for (const tab of ["Build", "Settings"]) {
		it(`holds the ${tab} draft while saving and returns it for editing on failure`, async () => {
			const { layer } = world((made) => {
				made.bots.connect(BOT, "Claude", person(BEA, 2))
				made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
				made.automations.saveDraft("a1", 0, morning, person(BEA, 4), "d1")
			})
			const answer = Deferred.makeUnsafe<never, Refused>()
			const save = SaveAutomationDraft.toLayer(Effect.succeed(() => Deferred.await(answer)))
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(tab === "Build" ? TheAutomation : TheSettings, {})
				const button = (name: string) => HtmlLocator.role("button", { name })
				if (tab === "Build") {
					yield* page.click(button("More"))
					yield* page.click(HtmlLocator.role("menuitem", { name: "Edit as a new draft" }))
					yield* inStep(page, "Summarize", page.type(HtmlLocator.label("Step 1's name"), "Read up"))
				} else {
					yield* page.click(button("Change in a new draft"))
					yield* page.type(HtmlLocator.label("Spends at most, in dollars"), "0.50")
				}
				yield* page.click(button("Save draft"))
				yield* page.expect(button("Discard")).toBeAbsent()
				const field =
					tab === "Build"
						? button("Edit Read up")
						: HtmlLocator.role("textbox", { name: "Spends at most, in dollars" })
				yield* page.expect(field).toBeAbsent()
				yield* Deferred.fail(answer, new Refused({ tag: "Unavailable", message: "Offline" }))
				yield* TestHost.settle
				yield* page.expect(button("Discard")).toExist()
				yield* page.expect(field).toExist()
				if (tab === "Settings") {
					yield* page.expect(field).toHaveValue("0.50")
				}
			}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, save)), Effect.runPromise)
		})
	}

	it("saves each run's settings from the Settings tab of a draft", async () => {
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			made.automations.saveDraft("a1", 0, morning, person(BEA, 4), "d1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheSettings, {})
			yield* page.click(HtmlLocator.role("button", { name: "Change in a new draft" }))
			yield* page.type(HtmlLocator.label("Spends at most, in dollars"), "0.50")
			// what a run says when it ends, and how it paces itself, are here too
			yield* page.expect(Locator.text("Tell about a run")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Save draft" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Save draft" })).toBeAbsent()
			assert.strictEqual(board.automations.version("a1", 2)?.definition.budget, 50)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("saves an untouched bot step as an unfinished draft without sending its hint", async () => {
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheNew, {})
			yield* inStep(
				page,
				"Ask a bot",
				Effect.gen(function* () {
					const prompt = HtmlLocator.label("What its bot is asked")
					yield* page.expect(prompt).toHaveValue("")
					yield* page
						.expect(prompt)
						.toHaveAttribute("placeholder", "Say what this automation does.")
				}),
			)
			yield* page.click(HtmlLocator.role("button", { name: "Save draft" }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const [made] = board.automations.list()
		const saved = board.automations.version(made?.id ?? "", 1)
		const step = saved?.definition.steps["ask_a_bot"]
		assert.isTrue(step?.kind === "agent" && step.prompt === "")
		assert.deepStrictEqual(
			saved?.problems.map((problem) => problem.step),
			["ask_a_bot"],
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

	it("says on an app action step where to connect an app, while none is connected", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheNew, {})
			yield* page.click(HtmlLocator.role("button", { name: "Add a step at the end" }))
			yield* pickStep(page, "Outside kira", "App action")
			yield* page.click(HtmlLocator.role("button", { name: "Edit App action" }))
			yield* page.expect(HtmlLocator.role("link", { name: "Connect an app" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says on a step that asks a bot where to make one, while none of the person's bots can run it", async () => {
		const { layer } = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheNew, {})
			yield* inStep(
				page,
				"Ask a bot",
				page.expect(Locator.text("none of yours can run it yet", { exact: false })).toExist(),
			)
			yield* page.click(HtmlLocator.role("button", { name: "Edit Ask a bot" }))
			yield* page.expect(HtmlLocator.role("link", { name: "Make a bot" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says where a webhook's address is made, once one is picked to start it", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheNew, {})
			yield* startsWith(page, "When its webhook is called")
			yield* page.expect(Locator.text(WEBHOOK_NOTE)).toExist()
			// no automation yet: nothing to listen on, and no address to show
			yield* page
				.expect(HtmlLocator.role("button", { name: "Listen for a test request" }))
				.toBeAbsent()
			yield* page.expect(HtmlLocator.label("Its webhook address")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says a time zone isn't one as it is typed, never that it runs by its clock", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheNew, {})
			yield* startsWith(page, "On a schedule")
			yield* page.type(HtmlLocator.label("Time zone"), "Mars/Phobos")
			yield* page.expect(Locator.text("That isn't a time zone.", { exact: false })).toExist()
			yield* page.type(HtmlLocator.label("Time zone"), "Europe/Berlin")
			yield* page.expect(Locator.text("by the clock in Europe/Berlin.", { exact: false })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("saves a recurring schedule through its last local day", async () => {
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheNew, {})
			yield* startsWith(page, "On a schedule")
			yield* page.change(HtmlLocator.label("Last day"), "2020-03-12")
			yield* page.expect(Locator.text("Ended on 2020-03-12", { exact: false })).toExist()
			yield* page.expect(HtmlLocator.label("Run once at")).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Save draft" }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const [made] = board.automations.list()
		const trigger = board.automations.version(made?.id ?? "", 1)?.definition.trigger
		assert.strictEqual(trigger?.kind === "schedule" ? trigger.through : undefined, "2020-03-12")
	})

	it("picks a schedule by name, and offers a start by email", async () => {
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheNew, {})
			// the one list of starts offers it
			yield* page.click(STARTS)
			yield* page
				.expect(HtmlLocator.role("menuitem", { name: "When its address gets an email" }))
				.toExist()
			yield* page.click(HtmlLocator.role("menuitem", { name: "On a schedule" }))
			yield* page.change(HtmlLocator.label("How often"), "monday")
			yield* page.expect(Locator.text("Runs every Monday at 9:00", { exact: false })).toExist()
			// a missed run is dropped unless the person says it runs once when kira is back
			yield* page.click(
				HtmlLocator.role("checkbox", { name: "If a run is missed, run it once when kira is back" }),
			)
			// or one moment, typed as the schedule's own clock
			yield* page.change(HtmlLocator.label("Run once at"), "2027-01-15T09:00")
			yield* page.click(HtmlLocator.role("button", { name: "Save draft" }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const [made] = board.automations.list()
		const trigger = board.automations.version(made?.id ?? "", 1)?.definition.trigger
		assert.deepStrictEqual(trigger?.kind === "schedule" ? trigger.cron : trigger?.kind, "0 9 * * 1")
		assert.isTrue(trigger?.kind === "schedule" && trigger.catchUp === true)
		assert.strictEqual(
			trigger?.kind === "schedule" ? trigger.once : null,
			trigger?.kind === "schedule" ? momentOf("2027-01-15T09:00", trigger.timezone) : null,
		)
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

	it("builds a step that does something in kira by picking its app and action, and filling its fields", async () => {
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
				Effect.gen(function* () {
					// it opens with what it says and where, and no place's field until one is picked
					yield* page.expect(HtmlLocator.label("Body")).toExist()
					yield* page.expect(HtmlLocator.label("Where")).toExist()
					yield* page.expect(HtmlLocator.label("Channel")).toBeAbsent()
					yield* page.change(HtmlLocator.label("Where"), "channel")
					// the chosen place's field comes, and no other place's
					yield* page.expect(HtmlLocator.label("Issue")).toBeAbsent()
					yield* page.change(HtmlLocator.label("Channel"), "bugs")
				}),
			)
			yield* inStep(
				page,
				"Post a message",
				page.type(HtmlLocator.label("Body"), "New bug: {{trigger.body.title}}"),
			)
			yield* page.expect(Locator.text("Post a message in kira", { exact: false })).toBeAbsent()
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

	it("folds a message's quote, layer and reply under More, and takes the words of another place away when the place changes", async () => {
		const { layer } = world((made) => {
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
				Effect.gen(function* () {
					yield* page.expect(Locator.text("More")).toExist()
					yield* page.change(HtmlLocator.label("Where"), "channel")
					yield* page.change(HtmlLocator.label("Channel"), "bugs")
					// another place: the channel goes, and its own field comes
					yield* page.change(HtmlLocator.label("Where"), "issue")
					yield* page.expect(HtmlLocator.label("Channel")).toBeAbsent()
					yield* page.expect(HtmlLocator.label("Issue")).toExist()
				}),
			)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// KIR-1012: one control for what starts it, which says what is chosen; no select beside it for the same choice
	it("has one control for what starts it, saying what is chosen, and one more for where a start by hand appears", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheNew, {})
			yield* page.expect(STARTS).toHaveCount(1)
			yield* startsWith(page, "By hand")
			yield* page.expect(STARTS).toHaveText("By hand")
			// what it is run on is a second choice, said as one, not a bare "on nothing in particular"
			yield* page.expect(APPEARS_IN).toHaveText("Appears in: Nowhere in particular")
			yield* page.expect(HtmlLocator.role("combobox", { name: "What starts it" })).toBeAbsent()
			yield* page.expect(HtmlLocator.role("combobox", { name: "What it is run on" })).toBeAbsent()
			yield* appearsIn(page, "A doc's menu")
			yield* page.expect(APPEARS_IN).toHaveText("Appears in: A doc's menu")
			// picking another start says it on the same control, and the second choice goes with the kind
			yield* startsWith(page, "On a schedule")
			yield* page.expect(STARTS).toHaveText("On a schedule")
			yield* page.expect(APPEARS_IN).toHaveCount(0)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// KIR-1013: an event start is the one list and only the refinements it needs, each a named menu; no select
	it("draws an event start as the list and its refinements, with no native select among them", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.channels.create({ id: "c9", title: "support" }, person(BEA, 2), "c9")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheNew, {})
			yield* startsOnEventId(page, "message.in_channel")
			// the list says the event; the channel it is in is a refinement, named
			yield* page.expect(STARTS).toHaveText("A message is posted in a channel")
			yield* page.expect(HtmlLocator.role("button", { name: /^Which channel: / })).toHaveCount(1)
			yield* page.expect(HtmlLocator.role("combobox", { name: "Which app" })).toBeAbsent()
			yield* page.expect(HtmlLocator.role("combobox", { name: "Which event" })).toBeAbsent()
			yield* page.expect(HtmlLocator.role("combobox", { name: "Which channel" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// KIR-671: what starts it is found by typing, across the apps and their events
	it("finds what starts it by typing, and sets the app and event at once", async () => {
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheNew, {})
			yield* startsOnEvent(page)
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
			yield* startsWith(page, "When its webhook is called")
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
			yield* startsWith(page, "When its webhook is called")
			yield* page.type(
				HtmlLocator.label("A sample of what it receives (optional)"),
				'{"customer":{"email":"a@b.test"}}',
			)
			yield* inStep(
				page,
				"Ask a bot",
				Effect.gen(function* () {
					yield* page.type(HtmlLocator.label("What its bot is asked"), "Write to")
					yield* page.click(HtmlLocator.role("button", { name: "+ What started it" }))
					yield* page
						.expect(HtmlLocator.role("menuitem", { name: "Its customer › email" }))
						.toExist()
					yield* page.click(HtmlLocator.role("menuitem", { name: "Its customer › email" }))
					// the field keeps the same text; it is drawn as a chip while it is edited
					yield* page
						.expect(HtmlLocator.role("textbox", { name: "What its bot is asked, part 1" }))
						.toHaveValue("Write to ")
					yield* page.expect(Locator.text("customer › email")).toExist()
					yield* page.click(HtmlLocator.role("button", { name: "Take out customer › email" }))
					yield* page.expect(Locator.text("customer › email")).toBeAbsent()
					yield* page
						.expect(HtmlLocator.role("textbox", { name: "What its bot is asked" }))
						.toHaveValue("Write to ")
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

	// SEEN: a loop offered every kind of step and a second one, then refused the draft once saved
	it("offers in a loop what one runs, and one step of it", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheNew, {})
			yield* page.click(HtmlLocator.role("button", { name: /^Add a step at the end$/u }))
			yield* pickStep(page, "Flow", "Loop")
			const inside = HtmlLocator.role("button", { name: /in Loop, path 1$/u })
			yield* page.click(inside)
			yield* page.fire(HtmlLocator.role("menuitem", { name: "Outside kira" }), "keydown", {
				key: "ArrowRight",
			})
			yield* page.expect(HtmlLocator.role("menuitem", { name: "App action" })).toBeAbsent()
			yield* page.click(HtmlLocator.role("menuitem", { name: "Web request" }))
			yield* page.expect(HtmlLocator.role("listitem", { name: "Step 3, Web" })).toExist()
			// one step is all it runs: no other beside it, and no path for when that one fails
			yield* page.expect(inside).toBeAbsent()
			yield* page
				.expect(HtmlLocator.role("button", { name: "Add what it does if it fails" }))
				.toBeAbsent()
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
	}, 20_000)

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
					"Always allow sends it even when its words came from outside kira, with nobody asked.",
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
			assert.isFalse(board.automations.get("a1")?.on)
			const turningOn = HtmlLocator.role("button", { name: "Turning on…" })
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
			// what it is, read there: what starts it. Its bot, budget and version moved to Settings
			for (const fact of ["Every weekday at 9:00 (Europe/London)"]) {
				yield* page.expect(Locator.inside(state, Locator.text(fact))).toExist()
			}
			yield* page.expect(Locator.inside(state, Locator.text("Runs as"))).toBeAbsent()
			yield* page.click(Locator.inside(state, HtmlLocator.role("button", { name: "State: Off" })))
			yield* page.click(HtmlLocator.role("menuitem", { name: "On · version 1" }))
			assert.isTrue(board.automations.get("a1")?.on)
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

	// KIR-1042: Run now on one started by an issue ran its steps with every {{trigger.…}} empty
	it("offers no Run now where what starts it hands it something to run on", async () => {
		const runNow = HtmlLocator.role("button", { name: "Run now" })
		const onIssue: Definition = {
			...inKira,
			trigger: { kind: "event", on: "issue", when: { kind: "created" }, conditions: [] },
		}
		for (const [definition, offered] of [
			[inKira, true],
			[onIssue, false],
		] as const) {
			const { layer } = world((board) => made(board, definition, true))
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheAutomation, {})
				yield* page.expect(HtmlLocator.role("button", { name: "Turn off" })).toExist()
				yield* offered ? page.expect(runNow).toExist() : page.expect(runNow).toBeAbsent()
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		}
	})

	// KIR-1024: a bare "Done" under what starts it read as part of the trigger
	it("names its last run as one, with when it ended, in its properties", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			const saved = made.automations.saveDraft("a1", 0, morning, person(BEA, 4), "d1")
			made.automations.turnOn("a1", 1, saved.digest, {}, person(BEA, 5), "on")
			made.automations.runNow("a1", person(BEA, 6), "k1")
			made.automations.ended("a1.1", "done", 0, 7)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			const state = HtmlLocator.role("complementary", { name: "Properties" })
			yield* page
				.expect(Locator.inside(state, Locator.text("Last run done · ", { exact: false })))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN 2026-12-19 (KIR-1356): after Try it the page read "Failing" beside "Last run done" (the try),
	// where the list names the last real run
	it("names the last run that was not a try, as the list does", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
			const saved = made.automations.saveDraft("a1", 0, morning, person(BEA, 4), "d1")
			made.automations.turnOn("a1", 1, saved.digest, {}, person(BEA, 5), "on")
			made.automations.runNow("a1", person(BEA, 6), "k1")
			made.automations.ended("a1.1", "failed", 0, 7)
			made.automations.runNow("a1", person(BEA, 8), "k2", { dry: true, version: 1 })
			made.automations.ended("a1.2", "done", 0, 9)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			const state = HtmlLocator.role("complementary", { name: "Properties" })
			yield* page
				.expect(Locator.inside(state, Locator.text("Last run failed · ", { exact: false })))
				.toExist()
			yield* page
				.expect(Locator.inside(state, Locator.text("Last run done · ", { exact: false })))
				.toBeAbsent()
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
				.expect(Locator.inside(properties, Locator.text("None of its steps reach outside kira.")))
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

	it("draws each run as a row on its Runs tab: how it stands, its number, what started it, and when", async () => {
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
			const page = yield* HtmlPlay.make(TheRuns, {})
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

	const OPERATIONS: ReadonlyArray<ApiOperation> = [
		{
			name: "create_issue",
			description: "Creates an issue",
			method: "post",
			path: "/issues",
			parameters: [],
			effect: "write",
			input_schema: {
				type: "object",
				properties: { title: { type: "string", description: "What it is about" } },
				required: ["title"],
			},
		},
		{
			name: "list_issues",
			description: "Lists issues",
			method: "get",
			path: "/issues",
			parameters: [],
			effect: "read",
			input_schema: null,
		},
	]

	/** An API app connected to the workspace, as its row says: nothing found, nothing confirmed. */
	const apiConnection = (sql: Sql) =>
		sql.run(
			`INSERT INTO connections (id, owner, server, kind, catalog_id, credential_id, brings_outside, state, attempt, created_by, created_at, updated_at)
			VALUES ('c_api', 'workspace', 'https://api.example.com', 'api', 'entry_1', 'cred_1', 1, 'working', 1, ?, ?, ?)`,
			BEA,
			3,
			3,
		)

	/** A draft whose second step calls that app, with no action picked yet. */
	const withToolStep: Definition = {
		...morning,
		steps: {
			...morning.steps,
			summarize: { kind: "agent", prompt: "Summarize yesterday's issues.", next: "call" },
			call: {
				kind: "tool",
				connection: "c_api",
				tool: null,
				action: null,
				input: {},
				next: "post",
			},
		},
	}

	it("lists an API app's operations in a tool step, and picking one makes its fields", async () => {
		const { layer, board } = world(
			(made, sql) => {
				made.bots.connect(BOT, "Claude", person(BEA, 2))
				apiConnection(sql)
				made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 4), "a1")
				made.automations.saveDraft("a1", 0, withToolStep, person(BEA, 5), "d1")
			},
			[],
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
			null,
			() => Effect.succeed(OPERATIONS),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			// the draft opens from the "…" menu: the newest version is shown until then
			yield* page.click(HtmlLocator.role("button", { name: "More" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Edit as a new draft" }))
			yield* inStep(
				page,
				"Call",
				Effect.gen(function* () {
					// the app's operations, each with what a run would do, where a server's tools were
					yield* page.expect(HtmlLocator.role("option", { name: "create_issue — write" })).toExist()
					yield* page.expect(HtmlLocator.role("option", { name: "list_issues — read" })).toExist()
					// picking one makes the fields its schema says, and the raw JSON goes
					yield* page.change(HtmlLocator.label("Action"), "create_issue")
					yield* page.expect(HtmlLocator.label("Title *")).toExist()
					yield* page.expect(HtmlLocator.label("Input, as JSON")).toBeAbsent()
				}),
			)
			yield* page.click(HtmlLocator.role("button", { name: "Save draft" }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		// the seed's draft is the first version: this save is the next one
		const [createIssue] = OPERATIONS
		assert(createIssue !== undefined)
		assert.deepStrictEqual(board.automations.version("a1", 2)?.definition.steps["call"], {
			kind: "tool",
			connection: "c_api",
			action: { _tag: "Api", operation: createIssue },
			tool: null,
			input: {},
			next: "post",
		})
	})

	it("says so, and offers its app, where a connection has nothing to call yet", async () => {
		const tracker: CatalogDetail = {
			id: "entry_1",
			name: "Tracker",
			domain: null,
			categories: [],
			how: "sign_in",
			url: "https://api.example.com",
			settings: [],
			header: null,
			permissions: null,
		}
		const app = CatalogEntryOf.toLayer(Effect.succeed(() => Effect.succeed(tracker)))
		const { layer } = world((made, sql) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			apiConnection(sql)
			made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 4), "a1")
			made.automations.saveDraft("a1", 0, withToolStep, person(BEA, 5), "d1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			// the draft opens from the "…" menu: the newest version is shown until then
			yield* page.click(HtmlLocator.role("button", { name: "More" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Edit as a new draft" }))
			yield* inStep(
				page,
				"Call",
				Effect.gen(function* () {
					yield* page.expect(Locator.text("has nothing to call yet", { exact: false })).toExist()
					const connect = HtmlLocator.role("link", { name: "Connect Tracker" })
					yield* page.expect(connect).toExist()
					yield* page.expect(connect).toHaveAttribute("href", "/bots/connections")
				}),
			)
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, app)), Effect.runPromise)
	})

	it("warns of no budget only when a step spends: none for web and act steps", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.automations.create({ id: "a1", title: "File from a run" }, person(BEA, 3), "a1")
			made.automations.saveDraft(
				"a1",
				0,
				{
					...morning,
					start: "post",
					steps: {
						post: { kind: "web", method: "POST", url: "https://hooks.example.com/x", next: null },
					},
					budget: 0,
				},
				person(BEA, 4),
				"d1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page.expect(Locator.text("File from a run")).toExist()
			yield* page.expect(Locator.text("Its budget is 0¢", { exact: false })).toBeAbsent()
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
			const page = yield* HtmlPlay.make(TheRuns, {})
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
		const refusal = "Say what the person is asked."
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page.click(HtmlLocator.role("button", { name: "Write a draft" }))
			yield* page.click(HtmlLocator.role("button", { name: "Add a step at the end" }))
			yield* pickStep(page, "Flow", "Approval")
			yield* page.click(HtmlLocator.role("button", { name: "Save draft" }))
			yield* page.expect(Locator.text(refusal, { exact: false })).toExist()
			// nothing was asked of the board, so nothing is held: the editor shuts, and the failure with it
			yield* page.click(HtmlLocator.role("button", { name: "Discard" }))
			yield* page.expect(Locator.text(refusal, { exact: false })).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "Write a draft" })).toExist()
			assert.strictEqual(board.automations.get("a1")?.latest, 0)
			// what was built is let go, and Undo opens it again as it was. SEEN: Cancel dropped a
			// changed draft with one press, and nothing brought it back
			yield* page.expect(Locator.text(DISCARDED)).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Undo" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Save draft" })).toExist()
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
			yield* startsOnEventId(page, "issue.created")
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
			yield* startsOnEventId(page, "issue.status")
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
			yield* startsOnEventId(page, "issue.created")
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
			yield* startsOnEventId(page, "issue.created")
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
			yield* pickStep(page, "Outside kira", "Web request")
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
				budget: 100,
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

	it("says at which step the builder can't write a draft", async () => {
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
			yield* page.click(HtmlLocator.role("button", { name: "Save draft" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Save draft" })).toBeAbsent()
			const saved = board.automations.versions("a1").find((each) => each.number === 2)?.definition
			assert.deepStrictEqual(saved?.steps["wait"], { kind: "wait", seconds: 30, next: null })
			assert.strictEqual(saved?.start, "summarize")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("opens a definition the builder can't hold read-only, and says it is changed through the door", async () => {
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
						summarize: { kind: "agent", prompt: "Again", next: "summarize" },
					},
				},
				person(BEA, 4),
				"d1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page.click(HtmlLocator.role("button", { name: "More" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Edit as a new draft" }))
			// read-only: what it says of itself, why the builder can't hold it, and its steps as they run
			yield* page
				.expect(Locator.text("This automation was written outside the builder", { exact: false }))
				.toExist()
			yield* page
				.expect(Locator.text("Two of its paths share a step without coming together after it."))
				.toExist()
			yield* page.expect(Locator.text("Again")).toExist()
			// no draft was opened: nothing to save, and the raw JSON is not shown
			yield* page.expect(HtmlLocator.role("button", { name: "Save draft" })).toBeAbsent()
			yield* page.expect(HtmlLocator.label("Draft from version 1")).toBeAbsent()
			// what is offered of it keeps it: a copy, or putting it away
			yield* page.click(HtmlLocator.role("button", { name: "More" }))
			yield* page.expect(HtmlLocator.role("menuitem", { name: "Duplicate" })).toExist()
			yield* page.expect(HtmlLocator.role("menuitem", { name: "Archive" })).toExist()
			yield* page.expect(HtmlLocator.role("menuitem", { name: "Edit as a new draft" })).toBeAbsent()
			yield* page.expect(HtmlLocator.role("menuitem", { name: /^Try/u })).toBeAbsent()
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
			const page = yield* HtmlPlay.make(TheRuns, {})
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
			const page = yield* HtmlPlay.make(TheRuns, {})
			const failed = HtmlLocator.role("listitem", { name: /Run 1 failed/u })
			yield* page.expect(Locator.inside(failed, Locator.text(COULD_NOT_REACH))).toExist()
			yield* page.expect(Locator.inside(failed, Locator.text(raw))).toExist()
			yield* page.expect(Locator.inside(failed, Locator.text(STEP_FAILED))).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("shows kira's own reason for a failed run as it is, not under Details", async () => {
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
			const page = yield* HtmlPlay.make(TheRuns, {})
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
			const page = yield* HtmlPlay.make(TheRuns, {})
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
			const page = yield* HtmlPlay.make(TheRuns, {})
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
			const page = yield* HtmlPlay.make(TheRuns, {})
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
							"A try sends nothing outside kira. Its bot steps still act in kira as its bot, and spend model time.",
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
						"This runs the version from its start and stops after Summarize. Its bot steps act in kira as its bot and spend model time on this workspace's key, up to this automation's $2.00 a run. It sends nothing outside kira.",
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
			// its run says it is a test, and where it stops, on the Runs tab
			const runs = yield* HtmlPlay.make(TheRuns, {})
			yield* runs.expect(Locator.text("Run 1 · test to step 1, Summarize")).toExist()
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
			const page = yield* HtmlPlay.make(TheRuns, {})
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
			yield* startsWith(page, "For each record in a queue")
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

	it(
		"makes the webhook address at the draft's first save, and the button makes a new one",
		async () => {
			const { board, layer } = world(
				(made) => {
					made.bots.connect(BOT, "Claude", person(BEA, 2))
					made.automations.create({ id: "a1", title: "Triage" }, person(BEA, 3), "a1")
					made.automations.saveDraft(
						"a1",
						0,
						{ ...morning, trigger: { kind: "webhook" } },
						person(BEA, 4),
						"d1",
					)
				},
				[],
				undefined,
				"https://kira-door-test.example.workers.dev",
			)
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheAutomation, {})
				// opening the page makes nothing: the address is the first save's to make
				yield* TestHost.settle
				assert.strictEqual(board.automations.hookDigests("a1", 10).length, 0)
				yield* page.click(HtmlLocator.role("button", { name: "More" }))
				yield* page.click(HtmlLocator.role("menuitem", { name: "Edit as a new draft" }))
				yield* page.click(HtmlLocator.role("button", { name: "Save draft" }))
				const made = () => board.automations.hookDigests("a1", 10).length
				yield* digested(() => made() === 1)
				// the first save made the address, and the save answer said it, the once
				assert.strictEqual(made(), 1)
				// the button makes another, asked first, saying what happens to the one before
				yield* page.click(HtmlLocator.role("button", { name: "Make a new address" }))
				yield* page
					.expect(ask)
					.toHaveText(/keeps working for 10 minutes after the new one is made/u)
				assert.strictEqual(board.automations.hookDigests("a1", 10).length, 1)
				yield* page.click(
					Locator.inside(ask, HtmlLocator.role("button", { name: "Make a new address" })),
				)
				yield* digested(() => made() === 2)
				yield* page.expect(Locator.text("won't show it again")).toExist()
				assert.strictEqual(made(), 2)
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		},
		MOUNT_AND_CLICK,
	)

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
				made.automations.makeHook("a1", "digest-1", person(BEA, 6), "h1")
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
			// opening the page makes nothing: the address stands, and this session was not told it
			yield* TestHost.settle
			assert.strictEqual(board.automations.hookDigests("a1", 10).length, 1)
			// pressed with no address shown to this session, it says what the old one does, and
			// cancelled makes nothing
			yield* page.click(press)
			yield* page.expect(ask).toHaveText(/keeps working for 10 minutes after the new one is made/u)
			yield* page.click(Locator.inside(ask, HtmlLocator.role("button", { name: "Cancel" })))
			yield* page.expect(ask).toBeAbsent()
			assert.strictEqual(board.automations.hookDigests("a1", 10).length, 1)
			// a yes makes another, and the page shows it the once
			yield* page.click(press)
			yield* page.click(Locator.inside(ask, press))
			yield* page.expect(address).toHaveValue("https://door.example/hook/first")
			// pressed again with one shown, the address shown stays until the question is answered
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
/** What the builder says under a webhook start: its address is made when the draft with it is saved,
 * and a delivery to it starts no run until the automation is on. */
const WEBHOOK_NOTE =
	"Save this draft and its address is made: what is sent to it is kept as a sample until it is turned on."

/** A webhook whose automation is on, with a door, for the trigger card's tests. */
const webhookWorld = (off = false) =>
	world(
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
			if (off) {
				// off, with its address made at its save, as the server does for a webhook's draft
				made.automations.makeHookIfNone("a1", "digest-1", person(BEA, 5), "hook")
			} else {
				made.automations.turnOn("a1", 1, saved.digest, {}, person(BEA, 5), "on")
			}
			// the person's secret a signature check is picked to sign with
			made.secrets.added(
				{ name: "SIGN_KEY", site: "https://sender.example", header: "X-Signature", before: "" },
				{ vault: "v1", credential: "c1" },
				person(BEA, 6),
			)
		},
		[],
		undefined,
		"https://kira-door-test.example.workers.dev",
	)

describe("a webhook's trigger card", () => {
	const opens = Effect.gen(function* () {
		const page = yield* HtmlPlay.make(TheAutomation, {})
		yield* page.click(HtmlLocator.role("button", { name: "More" }))
		yield* page.click(HtmlLocator.role("menuitem", { name: "Edit as a new draft" }))
		return page
	})

	it("fills the draft's sample with what it heard, and takes it back out on Remove", async () => {
		const { board, layer } = webhookWorld()
		await Effect.gen(function* () {
			const page = yield* opens
			yield* page.click(HtmlLocator.role("button", { name: "Listen for a test request" }))
			// the sender sends one to its address while the card listens
			board.webhookSamples.kept(
				"a1",
				yield* Clock.currentTimeMillis,
				"{}",
				JSON.stringify({ customer: { email: "a@b.test" } }),
				null,
			)
			// the read again, every two seconds, hears it: the sample is the draft's
			yield* TestHost.settle
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			const sample = HtmlLocator.label("A sample of what it receives (optional)")
			yield* page.expect(sample).toHaveValue('{"customer":{"email":"a@b.test"}}')
			yield* page.expect(Locator.text("Heard a request at", { exact: false })).toExist()
			// removed, the field is a fill-out again, and it listens for another
			yield* page.click(HtmlLocator.role("button", { name: "Remove" }))
			yield* page.expect(sample).toHaveValue("")
			yield* page
				.expect(HtmlLocator.role("button", { name: "Listen for a test request" }))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	it("listens as long as the draft of a webhook that is off is open, and says Heard when a request comes", async () => {
		const { board, layer } = webhookWorld(true)
		await Effect.gen(function* () {
			const page = yield* opens
			// no press: it is listening already, and has no five-minute end while the automation is off
			yield* TestHost.settle
			yield* page.expect(Locator.text("Listening for a test request", { exact: false })).toExist()
			yield* page
				.expect(HtmlLocator.role("button", { name: "Listen for a test request" }))
				.toBeAbsent()
			yield* TestClock.adjust("10 minutes")
			yield* TestHost.settle
			yield* page.expect(Locator.text("Listening for a test request", { exact: false })).toExist()
			board.webhookSamples.kept(
				"a1",
				yield* Clock.currentTimeMillis,
				"{}",
				JSON.stringify({ customer: { email: "a@b.test" } }),
				null,
			)
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			yield* page.expect(Locator.text("Heard a request at", { exact: false })).toExist()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	// a delivery whose signature did not match is kept with why, and fills nothing
	it("says why a request it heard was not taken, and fills the sample with nothing of it", async () => {
		const { board, layer } = webhookWorld()
		await Effect.gen(function* () {
			const page = yield* opens
			yield* page.click(HtmlLocator.role("button", { name: "Listen for a test request" }))
			board.webhookSamples.kept(
				"a1",
				yield* Clock.currentTimeMillis,
				"{}",
				JSON.stringify({ customer: { email: "a@b.test" } }),
				"The signature did not match.",
			)
			yield* TestHost.settle
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			yield* page
				.expect(
					Locator.text("but it was not taken: The signature did not match.", { exact: false }),
				)
				.toExist()
			yield* page
				.expect(HtmlLocator.label("A sample of what it receives (optional)"))
				.toHaveValue("")
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	// a request that came before the press is no answer to it: the listen takes what arrives after
	it("leaves a sample kept before the listen began unheard", async () => {
		const { board, layer } = webhookWorld()
		await Effect.gen(function* () {
			const page = yield* opens
			// a request the sender sent a minute before the person pressed
			const at = yield* Clock.currentTimeMillis
			board.webhookSamples.kept(
				"a1",
				at - 60_000,
				"{}",
				JSON.stringify({ customer: { email: "old@b.test" } }),
				null,
			)
			yield* page.click(HtmlLocator.role("button", { name: "Listen for a test request" }))
			// the read again, every two seconds, answers with it: the listen does not take it
			yield* TestHost.settle
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			yield* page
				.expect(HtmlLocator.label("A sample of what it receives (optional)"))
				.toHaveValue("")
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	it("keeps the value a check signs with by the secret picked, and a second one on its own", async () => {
		const { layer } = webhookWorld()
		const kept: Array<{ automation: string; name: string; value: string }> = []
		const keeps = KeepWebhookSecret.toLayer(
			Effect.succeed(({ automation, name, value }) =>
				Effect.sync(() => {
					kept.push({ automation, name, value: Redacted.value(value) })
					return { error: null }
				}),
			),
		)
		await Effect.gen(function* () {
			const page = yield* opens
			yield* page.change(HtmlLocator.label("How a delivery must be signed"), "GitHub")
			const value = HtmlLocator.label("The secret's value")
			const keep = HtmlLocator.role("button", { name: "Keep it" })
			// no secret picked yet: it says to pick one, and sends nothing
			yield* page.type(value, "whsec-1234")
			yield* page.click(keep)
			yield* page
				.expect(Locator.text("Pick which of your secrets signs it first", { exact: false }))
				.toExist()
			assert.deepStrictEqual(kept, [])
			yield* page.click(HtmlLocator.role("button", { name: "Which secret signs it" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Secret: SIGN_KEY" }))
			yield* page.type(value, "whsec-1234")
			yield* page.click(keep)
			yield* TestHost.settle
			assert.deepStrictEqual(kept, [{ automation: "a1", name: "SIGN_KEY", value: "whsec-1234" }])
			// a value is never shown again: the card says it was kept, and the field starts anew
			yield* page.type(value, "whsec-5678")
			yield* page.expect(Locator.text("Kept.", { exact: false })).toExist()
			yield* page.click(keep)
			yield* TestHost.settle
			assert.deepStrictEqual(
				kept.map((each) => each.value),
				["whsec-1234", "whsec-5678"],
			)
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, keeps)), Effect.runPromise)
	})

	it(
		"writes a signature check said by a preset, and none where none is picked",
		async () => {
			const { board, layer } = webhookWorld()
			await Effect.gen(function* () {
				const page = yield* opens
				const check = HtmlLocator.label("How a delivery must be signed")
				// saved as it came: the trigger holds no check at all, for none is what it decodes to
				yield* page.click(HtmlLocator.role("button", { name: "Save draft" }))
				yield* digested(() => board.automations.version("a1", 2) !== undefined)
				// none is written none; the board's own decode of the write reads it back in
				assert.deepStrictEqual(board.automations.version("a1", 2)?.definition.trigger, {
					kind: "webhook",
					verification: { _tag: "None" },
				})
				// a save closes the editor: the next write opens the draft again
				yield* page.click(HtmlLocator.role("button", { name: "More" }))
				yield* page.click(HtmlLocator.role("menuitem", { name: "Edit as a new draft" }))
				// a preset picked: its words say where its secret goes
				yield* page.change(check, "GitHub")
				yield* page
					.expect(Locator.text("the repository's Settings → Webhooks", { exact: false }))
					.toExist()
				yield* page.click(HtmlLocator.role("button", { name: "Which secret signs it" }))
				yield* page.click(HtmlLocator.role("menuitem", { name: "Secret: SIGN_KEY" }))
				yield* page.click(HtmlLocator.role("button", { name: "Save draft" }))
				yield* digested(() => board.automations.version("a1", 3) !== undefined)
				assert.deepStrictEqual(board.automations.version("a1", 3)?.definition.trigger, {
					kind: "webhook",
					verification: { _tag: "GitHub", secretRef: "{{secrets.SIGN_KEY}}" },
				})
				// none picked again, and the check is gone: the draft is opened again for it
				yield* page.click(HtmlLocator.role("button", { name: "More" }))
				yield* page.click(HtmlLocator.role("menuitem", { name: "Edit as a new draft" }))
				yield* page.change(check, "None")
				yield* page.click(HtmlLocator.role("button", { name: "Save draft" }))
				yield* digested(() => board.automations.version("a1", 4) !== undefined)
				assert.deepStrictEqual(board.automations.version("a1", 4)?.definition.trigger, {
					kind: "webhook",
					verification: { _tag: "None" },
				})
			}).pipe(
				Effect.scoped,
				Effect.provide(Layer.merge(layer, TestClock.layer())),
				Effect.runPromise,
			)
		},
		MOUNT_AND_CLICK,
	)

	it("keeps a secret of the person's for the check to sign with", async () => {
		const { board, layer } = world(
			(made) => {
				made.bots.connect(BOT, "Claude", person(BEA, 2))
				made.automations.create({ id: "a1", title: "Triage" }, person(BEA, 3), "a1")
				made.automations.saveDraft(
					"a1",
					0,
					{ ...morning, trigger: { kind: "webhook" } },
					person(BEA, 4),
					"d1",
				)
				made.secrets.added(
					{
						name: "SIGN_KEY",
						site: "https://sender.example",
						header: "X-Signature",
						before: "",
					},
					{ vault: "v1", credential: "c1" },
					person(BEA, 5),
				)
			},
			[],
			undefined,
			"https://kira-door-test.example.workers.dev",
		)
		await Effect.gen(function* () {
			const page = yield* opens
			// the sender's own header, said with it
			yield* page.change(HtmlLocator.label("How a delivery must be signed"), "Header")
			yield* page.type(HtmlLocator.label("The header it signs in"), "X-Sent-Signature")
			// SEEN: the minutes a delivery may be late could not be changed: its handler built the
			// message and never returned it
			yield* page.type(HtmlLocator.label("Minutes a delivery may be late"), "10")
			yield* page.click(HtmlLocator.role("button", { name: "Which secret signs it" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Secret: SIGN_KEY" }))
			yield* page.click(HtmlLocator.role("button", { name: "Save draft" }))
			yield* TestHost.settle
			const trigger = board.automations.version("a1", 2)?.definition.trigger
			assert.deepStrictEqual(trigger?.kind === "webhook" ? trigger.verification : trigger?.kind, {
				_tag: "Header",
				secretRef: "{{secrets.SIGN_KEY}}",
				header: "X-Sent-Signature",
				algorithm: "sha256",
				tolerance: 600,
			})
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})
})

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
		assert.strictEqual(cronWords("61 25 * * *"), "on the cron schedule 61 25 * * *")
		assert.strictEqual(
			cronWords("0 9 30L * *"),
			"on day 30 of every month, or its last day, at 9:00",
		)
		assert.strictEqual(cronWords("5 4 * 2 *"), "on the cron schedule 5 4 * 2 *")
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

	it.each(["missing", "empty"] as const)(
		"offers a deliberate blank start when the source is %s",
		async (what) => {
			const { layer, board } = world((made) => {
				if (what === "empty") {
					made.automations.create({ id: "a1", title: "New" }, person(BEA, 3), "a1")
				}
			})
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheCopy, {})
				yield* page.expect(HtmlLocator.role("button", { name: "Save draft" })).toBeAbsent()
				yield* page
					.expect(
						Locator.text(
							what === "missing"
								? "This automation could not be found"
								: "This automation has no draft to copy",
						),
					)
					.toExist()
				yield* page.expect(HtmlLocator.role("link", { name: "Start a blank draft" })).toExist()
				yield* page.expect(HtmlLocator.role("link", { name: "Back to Automations" })).toExist()
				yield* page.expect(HtmlLocator.role("button", { name: "Try again" })).toBeAbsent()
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
			assert.lengthOf(board.automations.list(), what === "empty" ? 1 : 0)
		},
	)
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
		const read = vi.spyOn(board.automations, "get").mockImplementation(() => {
			throw new Refused({ tag: "Unavailable", message: "Offline" })
		})
		const at = await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheCopy, {})
			yield* page.expect(HtmlLocator.role("button", { name: "Save draft" })).toBeAbsent()
			read.mockRestore()
			yield* page.click(HtmlLocator.role("button", { name: "Try again" }))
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
			[
				// the schedule's once and catchUp are not written; the board's decode reads them in
				{ ...evening.trigger, once: null, catchUp: false },
				evening.start,
				evening.steps,
				evening.bot,
			],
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
			// whom it runs as is said on the Settings tab, where the fields are
			const settings = yield* HtmlPlay.make(TheSettings, {})
			yield* settings.expect(Locator.text("Runs as Ben via Rex · at most $2.00 a run")).toExist()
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
			assert.deepStrictEqual([board.automations.get("a1")?.live, runsAs()], [1, BEN])
			// the version names Ben's bot, and a run acts as one person: turning it on as hers is
			// refused until a draft of hers asks a bot of hers
			yield* page.click(HtmlLocator.role("button", { name: "Turn it on as mine" }))
			// the board's refusal names the step whose bot isn't hers
			yield* page.expect(Locator.text("Done by:", { exact: false })).toExist()
			assert.deepStrictEqual([board.automations.get("a1")?.live, runsAs()], [1, BEN])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("with no bot of hers that can run it, turning it on as hers is refused by its problems", async () => {
		const { board, layer } = world((made) => {
			bens(made)
			made.bots.disconnect(BOT, person(BEA, 6))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheAutomation, {})
			yield* page.click(HtmlLocator.role("button", { name: "More" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: /^Take it over/u }))
			yield* page.click(HtmlLocator.role("button", { name: "Turn it on as mine" }))
			yield* page.expect(Locator.text("Done by:", { exact: false })).toExist()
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
			const page = yield* HtmlPlay.make(TheSettings, {})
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
			yield* page.click(HtmlLocator.role("button", { name: "Save draft" }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const copy = board.automations.list().find((each) => each.id !== "a1")
		assert.strictEqual(board.automations.version(copy?.id ?? "", 1)?.definition.bot, BOT)
		assert.strictEqual(copy === undefined ? null : board.automations.runsAs(copy), BEA)
	})

	it("with no bot of hers that can run it, her copy starts on none, saves as a draft, and says to pick one", async () => {
		const { board, layer } = world((made) => {
			bens(made)
			made.bots.set(BOT, "paused", true, person(BEA, 6))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheCopy, {})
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
			[["", ["Pick which bot it asks."]]],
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

it("sends a reviewed example once with the draft test without changing its definition", async () => {
	const { board, layer } = world(
		(b) =>
			made(
				b,
				{
					...inKira,
					start: "file",
					steps: {
						file: { kind: "act", command: "IssueFile", input: { title: "New" }, next: null },
					},
				},
				false,
			),
		[],
	)
	await Effect.gen(function* () {
		const page = yield* HtmlPlay.make(TheAutomation, {})
		const field = HtmlLocator.label("Example for File")
		yield* page.type(field, "{}")
		yield* page.click(HtmlLocator.role("button", { name: /^Test to /u }))
		yield* page.expect(field).toHaveValue("")
		assert.deepStrictEqual(board.automations.work().local[0]?.examples, [
			{ step: "file", result: {} },
		])
		assert.strictEqual(board.automations.get("a1")?.latest, 1)
		assert.isUndefined(board.issues.byNumber(1))
	}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
})
