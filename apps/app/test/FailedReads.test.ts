import { readdirSync, readFileSync } from "node:fs"
import { Refused } from "@kira/board/Refused"
import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { ChatPage } from "../src/ChatPage.ts"
import { ChatSidebar } from "../src/ChatSidebar.ts"
import { DocsPage } from "../src/DocsPage.ts"
import { DocsSidebar } from "../src/DocsSidebar.ts"
import { Channels, Docs, People, RowsOf, ChannelPages, ThreadsMine } from "../src/Kira.ts"
import { NowProvider } from "../src/Now.ts"
import { Members } from "../src/settings/Members.ts"
import { TablePage } from "../src/TablePage.ts"
import { ThreadPanel } from "../src/ThreadPanel.ts"
import { ThreadsPage } from "../src/ThreadsPage.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A read that failed is not "nothing here", and not a blank page: the place says it could not be
// loaded, with Try again. One rule (`failedRead`, `emptyWords`) asked by every place before its
// own empty words; here each place is drawn on a real board in memory whose one read fails.

/** A read that fails, as with the workspace away. */
const down = () => Effect.fail(new Refused({ tag: "Unavailable", message: "Not now." }))

// Each page as the shell draws it: under the words, the clock and the toasts.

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

const TheDocs = Html.component({
	name: "TheDocs",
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
							view: () => DocsPage(h, { key: "page", props: { kind: "doc" } }),
						}),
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

const TheChannel = Html.component({
	name: "TheChannel",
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
							view: () =>
								ThreadPanel(h, {
									key: "panel",
									props: { homeType: "channel", home: "c1", archived: false },
								}),
						}),
				}),
		}),
})

const TheTable = Html.component({
	name: "TheTable",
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
							view: () =>
								TablePage(h, {
									key: "page",
									props: { id: "t1", layout: null },
								}),
						}),
				}),
		}),
})

const TheDocsSidebar = Html.component({
	name: "TheDocsSidebar",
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
							view: () => DocsSidebar(h, { key: "sidebar", props: { kind: "doc", current: null } }),
						}),
				}),
		}),
})

const TheMembers = Html.component({
	name: "TheMembers",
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
						ToastProvider(h, { props: {}, view: () => Members(h, { key: "members", props: {} }) }),
				}),
		}),
})

const TheChatSidebar = Html.component({
	name: "TheChatSidebar",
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
							view: () =>
								ChatSidebar(h, { key: "sidebar", props: { current: null, onThreads: false } }),
						}),
				}),
		}),
})

const seeded = () =>
	world((board) => {
		board.channels.create({ id: "c1", title: "general" }, person(BEA, 2), "k1")
		board.tables.create({ id: "t1", title: "Launch tasks" }, person(BEA, 2), "k-t1")
	})

describe("a read that failed", () => {
	it("says it couldn't load your threads, and not that there are none", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheThreads, {})
			yield* page.expect(Locator.text("Couldn't load your threads")).toExist()
			yield* page.expect(Locator.text("No threads yet")).toHaveCount(0)
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), ThreadsMine.toLayer(Effect.succeed(down)))),
			Effect.runPromise,
		)
	})

	it("says it couldn't load the docs, and not that there are none", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDocs, {})
			yield* page.expect(Locator.text("Couldn't load the docs")).toExist()
			yield* page.expect(Locator.text("No docs yet")).toHaveCount(0)
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), Docs.toLayer(Effect.succeed(down)))),
			Effect.runPromise,
		)
	})

	it("says it couldn't load the channels, and not that there are none", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheChat, {})
			yield* page.expect(Locator.text("Couldn't load the channels")).toExist()
			yield* page.expect(Locator.text("No channels yet")).toHaveCount(0)
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), Channels.toLayer(Effect.succeed(down)))),
			Effect.runPromise,
		)
	})

	it("says it couldn't load the messages, and not that there are none", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheChannel, {})
			yield* page.expect(Locator.text("Couldn't load the messages")).toExist()
			yield* page.expect(Locator.text("Nobody has written here yet.")).toHaveCount(0)
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), ChannelPages.toLayer(Effect.succeed(down)))),
			Effect.runPromise,
		)
	})

	it("says it couldn't load the rows, and not that there are none", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* page.expect(Locator.text("Couldn't load the rows")).toExist()
			yield* page.expect(Locator.text("No rows yet")).toHaveCount(0)
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), RowsOf.toLayer(Effect.succeed(down)))),
			Effect.runPromise,
		)
	})

	it("says it couldn't load the docs in the docssidebar, and not that there are none", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDocsSidebar, {})
			yield* page.expect(Locator.text("Couldn't load the docs")).toExist()
			yield* page.expect(Locator.text("No docs yet.")).toHaveCount(0)
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), Docs.toLayer(Effect.succeed(down)))),
			Effect.runPromise,
		)
	})

	it("says it couldn't load the people in the members, and not that there are none", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheMembers, {})
			yield* page.expect(Locator.text("Couldn't load the people")).toExist()
			yield* page.expect(Locator.text("No one has joined yet.")).toHaveCount(0)
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), People.toLayer(Effect.succeed(down)))),
			Effect.runPromise,
		)
	})

	it("says it couldn't load the people in the chatsidebar, and not that there are none", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheChatSidebar, {})
			yield* page.click(HtmlLocator.role("button", { name: "New message" }))
			yield* page.expect(Locator.text("Couldn't load the people")).toExist()
			yield* page.expect(Locator.text("Nobody by that name")).toHaveCount(0)
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), People.toLayer(Effect.succeed(down)))),
			Effect.runPromise,
		)
	})

	it("says the place's own empty words when the read gave nothing", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheThreads, {})
			yield* page.expect(Locator.text("No threads yet")).toExist()
			yield* page.expect(Locator.text("Couldn't load your threads")).toHaveCount(0)
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})

// The rule as a check: a screen of ours that draws an empty state, or hands empty words to a
// list, asks about a failed read in the same file. A screen with no read of its own is named
// here with why.

const ROOT = new URL("../src/", import.meta.url)

/** Screens that say something is not here without reading anything. */
const NO_READ = new Map<string, string>([
	["NoSuchPage.ts", "an address that leads nowhere: nothing is read"],
	["NotLoaded.ts", "the could-not-load state itself"],
	["Looking.ts", "a page that only makes something, opened by a viewer: nothing is read"],
	["PageStays.ts", "a page a fault stopped: it says so, with Reload"],
	["Drawn.ts", "a page whose drawing threw: it says so, with Try again and Reload"],
	["LazyPage.ts", "a page whose file could not be fetched: it says so, with Reload"],
	[
		"SessionRun.ts",
		"a log that can't be read says why in its machine's words (`trouble`), and nothing of being empty",
	],
	[
		"CodeShell.ts",
		"its commands come from the feed the session page reads; a feed that broke is handed on as `unread` and said in its own words",
	],
])

/** Every TypeScript file under src that is ours (not the vendored kit), as a path from it. */
const files = (dir = ""): ReadonlyArray<string> =>
	readdirSync(new URL(dir, ROOT), { withFileTypes: true }).flatMap((entry) =>
		entry.isDirectory()
			? entry.name === "uicontext"
				? []
				: files(`${dir}${entry.name}/`)
			: entry.name.endsWith(".ts")
				? [`${dir}${entry.name}`]
				: [],
	)

/** The lines of a file that are code, not comment. */
const code = (text: string) =>
	text
		.split("\n")
		.filter((line) => !/^\s*(?:\/\/|\*|\/\*)/u.test(line))
		.join("\n")

/** Whether the code says something is not here: an empty state drawn, or empty words handed on. */
const saysEmpty = (text: string) =>
	/\bEmptyState\(|\bempty:\s*(?:\{\s*title:|emptyWords\()/u.test(text)

/** Whether the code asks about a failed read before it does; `notRead` and `loading` are the bots' pages' own (bots/parts.ts). */
const asksFailed = (text: string) =>
	/\b(?:failedRead|emptyWords|readFailed|nothingRead|notRead|NotLoaded|isFailure)\(|\bloading\(h, /u.test(
		text,
	)

describe("a screen that says nothing is here", () => {
	it("is found by the check, on the shapes it is written in", () => {
		assert.isTrue(saysEmpty('EmptyState(h, { title: "No threads yet" })'))
		assert.isTrue(saysEmpty('empty: { title: "No rows yet" },'))
		assert.isTrue(saysEmpty('empty: emptyWords(h.queries.rows, "the rows", {'))
		assert.isFalse(saysEmpty("const empty = rows.length === 0"))
		// a style named empty is not words
		assert.isFalse(saysEmpty("empty: { margin: 0, padding: 8 },"))
		assert.isTrue(asksFailed('failedRead(h, "your threads", h.queries.threads),'))
		assert.isFalse(asksFailed("loaded && threads.length === 0"))
	})

	it("asks first whether its read failed", () => {
		const saying = files().filter((path) =>
			saysEmpty(code(readFileSync(new URL(path, ROOT), "utf8"))),
		)
		// the check sees the screens it is for
		for (const known of ["ThreadsPage.ts", "ChatPage.ts", "TablePage.ts"]) {
			assert.include(saying, known)
		}
		assert.deepStrictEqual(
			saying.filter(
				(path) =>
					!NO_READ.has(path) && !asksFailed(code(readFileSync(new URL(path, ROOT), "utf8"))),
			),
			[],
			"A read that failed is not an empty list. Ask failedRead(h, what, read) before the empty words, or hand a list emptyWords(read, what, words).",
		)
	})
})
