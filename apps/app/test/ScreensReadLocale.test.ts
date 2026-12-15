import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { afterEach, assert, describe, it, vi } from "vitest"
import { Sessions } from "../src/bots/Sessions.ts"
import { AutomationsPage } from "../src/AutomationsPage.ts"
import { CodeReviewsPage } from "../src/CodeReviewsPage.ts"
import { ErrorsPage } from "../src/ErrorsPage.ts"
import { DeploysPage } from "../src/DeploysPage.ts"
import { DashboardsPage } from "../src/DashboardsPage.ts"
import { Refused } from "../src/bots/Refused.ts"
import { BotsPage } from "../src/BotsPage.ts"
import { Yours } from "../src/bots/Yours.ts"
import { ChatPage } from "../src/ChatPage.ts"
import { InboxNotices } from "../src/InboxNotices.ts"
import { NowProvider } from "../src/Now.ts"
import { ThreadsPage } from "../src/ThreadsPage.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { StageMessage, world } from "./world.ts"

// A screen that hands its `h` to a labelled piece reads the locale, or the piece's words stay
// English under any LocaleProvider. In development in a browser the pieces say so on the console
// (the provider checks for a `location`, stood in for here); these screens must not.

const TheThreads = Html.component({
	name: "TheThreads",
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
						ToastProvider(h, { props: {}, view: () => ThreadsPage(h, { key: "page", props: {} }) }),
				}),
		}),
})

const TheInbox = Html.component({
	name: "TheInbox",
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
						ToastProvider(h, {
							props: {},
							view: () => InboxNotices(h, { key: "page", props: { shows: "all", open: null } }),
						}),
				}),
		}),
})

const TheBotSessions = Html.component({
	name: "TheBotSessions",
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
					view: () => ToastProvider(h, { props: {}, view: () => Sessions(h, { key: "page" }) }),
				}),
		}),
})

const TheChat = Html.component({
	name: "TheChat",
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
						ToastProvider(h, {
							props: {},
							view: () => ChatPage(h, { key: "page", props: { id: null } }),
						}),
				}),
		}),
})

afterEach(() => {
	vi.restoreAllMocks()
	vi.unstubAllGlobals()
})

const TheAutomations = Html.component({
	name: "TheAutomations",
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
						ToastProvider(h, {
							props: {},
							view: () => AutomationsPage(h, { key: "page", props: {} }),
						}),
				}),
		}),
})

const TheReviews = Html.component({
	name: "TheReviews",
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
						ToastProvider(h, {
							props: {},
							view: () => CodeReviewsPage(h, { key: "page", props: {} }),
						}),
				}),
		}),
})

const TheErrors = Html.component({
	name: "TheErrors",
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
						ToastProvider(h, { props: {}, view: () => ErrorsPage(h, { key: "page", props: {} }) }),
				}),
		}),
})

const TheDeploys = Html.component({
	name: "TheDeploys",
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
						ToastProvider(h, { props: {}, view: () => DeploysPage(h, { key: "page", props: {} }) }),
				}),
		}),
})

const TheDashboards = Html.component({
	name: "TheDashboards",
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
						ToastProvider(h, {
							props: {},
							view: () => DashboardsPage(h, { key: "page", props: {} }),
						}),
				}),
		}),
})

const TheRefusals = Html.component({
	name: "TheRefusals",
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
					view: () => ToastProvider(h, { props: {}, view: () => Refused(h, { key: "page" }) }),
				}),
		}),
})

const TheConnected = Html.component({
	name: "TheConnected",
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
						ToastProvider(h, {
							props: {},
							view: () => BotsPage(h, { key: "page", props: { shows: { _tag: "Connected" } } }),
						}),
				}),
		}),
})

const TheYours = Html.component({
	name: "TheYours",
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
					view: () => ToastProvider(h, { props: {}, view: () => Yours(h, { key: "page" }) }),
				}),
		}),
})

/** What a screen said about ignoring the locale while `open` mounted it and showed `shows`. */
const ignoredBy = async (name: string, open: () => Promise<void>) => {
	vi.stubGlobal("location", new URL("http://localhost/"))
	const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined)
	await open()
	return warn.mock.calls
		.map((call) => String(call[0]))
		.filter((line) => line.startsWith(`${name} ignores the LocaleProvider`))
}

describe("screens read the reader's locale, so their labels follow the LocaleProvider above them", () => {
	it("ThreadsPage", async () => {
		const said = await ignoredBy("ThreadsPage", () =>
			Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheThreads, {})
				yield* page.expect(Locator.text("No threads yet")).toExist()
			}).pipe(Effect.scoped, Effect.provide(world().layer), Effect.runPromise),
		)
		assert.deepStrictEqual(said, [])
	})

	it("InboxNotices", async () => {
		const said = await ignoredBy("InboxNotices", () =>
			Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheInbox, {})
				yield* page.expect(Locator.text("Nothing needs you")).toExist()
			}).pipe(Effect.scoped, Effect.provide(world().layer), Effect.runPromise),
		)
		assert.deepStrictEqual(said, [])
	})

	it("BotSessions", async () => {
		const said = await ignoredBy("BotSessions", () =>
			Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheBotSessions, {})
				yield* page.expect(Locator.text("No bot has changed anything yet")).toExist()
			}).pipe(Effect.scoped, Effect.provide(world().layer), Effect.runPromise),
		)
		assert.deepStrictEqual(said, [])
	})

	it("ChatPage", async () => {
		const said = await ignoredBy("ChatPage", () =>
			Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheChat, {})
				yield* page.expect(Locator.text("No channels yet")).toExist()
			}).pipe(Effect.scoped, Effect.provide(world().layer), Effect.runPromise),
		)
		assert.deepStrictEqual(said, [])
	})
	it("AutomationsPage", async () => {
		const said = await ignoredBy("AutomationsPage", () =>
			Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheAutomations, {})
				yield* page.expect(HtmlLocator.role("heading")).toExist()
			}).pipe(Effect.scoped, Effect.provide(world().layer), Effect.runPromise),
		)
		assert.deepStrictEqual(said, [])
	})

	it("CodeReviewsPage", async () => {
		const said = await ignoredBy("CodeReviewsPage", () =>
			Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheReviews, {})
				yield* page.expect(HtmlLocator.role("heading")).toExist()
			}).pipe(Effect.scoped, Effect.provide(world().layer), Effect.runPromise),
		)
		assert.deepStrictEqual(said, [])
	})

	it("ErrorsPage", async () => {
		const said = await ignoredBy("ErrorsPage", () =>
			Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheErrors, {})
				yield* page.expect(HtmlLocator.role("heading")).toExist()
			}).pipe(Effect.scoped, Effect.provide(world().layer), Effect.runPromise),
		)
		assert.deepStrictEqual(said, [])
	})

	it("DeploysPage", async () => {
		const said = await ignoredBy("DeploysPage", () =>
			Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheDeploys, {})
				yield* page.expect(HtmlLocator.role("heading")).toExist()
			}).pipe(Effect.scoped, Effect.provide(world().layer), Effect.runPromise),
		)
		assert.deepStrictEqual(said, [])
	})

	it("DashboardsPage", async () => {
		const said = await ignoredBy("DashboardsPage", () =>
			Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheDashboards, {})
				yield* page.expect(HtmlLocator.role("heading")).toExist()
			}).pipe(Effect.scoped, Effect.provide(world().layer), Effect.runPromise),
		)
		assert.deepStrictEqual(said, [])
	})

	it("BotRefusals", async () => {
		const said = await ignoredBy("BotRefusals", () =>
			Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheRefusals, {})
				yield* page.expect(HtmlLocator.role("heading")).toExist()
			}).pipe(Effect.scoped, Effect.provide(world().layer), Effect.runPromise),
		)
		assert.deepStrictEqual(said, [])
	})

	it("BotsPage", async () => {
		const said = await ignoredBy("BotsPage", () =>
			Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheConnected, {})
				yield* page.expect(HtmlLocator.role("heading")).toExist()
			}).pipe(Effect.scoped, Effect.provide(world().layer), Effect.runPromise),
		)
		assert.deepStrictEqual(said, [])
	})

	it("BotsYours", async () => {
		const said = await ignoredBy("BotsYours", () =>
			Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheYours, {})
				yield* page.expect(HtmlLocator.role("heading")).toExist()
			}).pipe(Effect.scoped, Effect.provide(world().layer), Effect.runPromise),
		)
		assert.deepStrictEqual(said, [])
	})
})
