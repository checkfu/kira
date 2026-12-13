import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { afterEach, assert, describe, it, vi } from "vitest"
import { Sessions } from "../src/bots/Sessions.ts"
import { ChatPage } from "../src/ChatPage.ts"
import { InboxPage } from "../src/InboxPage.ts"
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
							view: () => InboxPage(h, { key: "page", props: { shows: "all", open: null } }),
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

	it("InboxPage", async () => {
		const said = await ignoredBy("InboxPage", () =>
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
				yield* page.expect(Locator.text("No bot has changed anything yet.")).toExist()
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
})
