import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Router } from "effect/ui"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import {
	CHANNEL_ARCHIVED,
	ChatPage,
	DIRECT_ARCHIVED,
	mirroredFrom,
	NOT_SAVED,
	typedOver,
	wasOf,
} from "../src/ChatPage.ts"
import { LiveIssues } from "../src/LiveIssues.ts"
import { NowProvider } from "../src/Now.ts"
import { ProjectPage } from "../src/ProjectPage.ts"
import { ThreadsPage } from "../src/ThreadsPage.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

const ADA = "ada@example.com"
const more = HtmlLocator.role("button", { name: "More" })

// A channel on a real board in memory: muted from its page, and about a project, where the
// project's page lists it.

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
							view: () => ChatPage(h, { key: "page", props: { id: "c1" } }),
						}),
				}),
		}),
})

/** The channel's page as its address has it: with a message of the thread opened beside it, or none. */
const AtThread = Html.component({
	name: "AtThread",
	props: Schema.Struct({ thread: Schema.NullOr(Schema.String) }),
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
							view: () => ChatPage(h, { key: "page", props: { id: "c1", thread: h.props.thread } }),
						}),
				}),
		}),
})

/** A channel with one thread: Bea asks, Ada and Bea answer. */
const threaded = () =>
	world((made) => {
		made.people.invite(ADA, person(BEA, 1))
		made.people.join(ADA, "Ada", person(ADA, 1))
		made.channels.create({ id: "c1", title: "general" }, person(BEA, 2), "c1")
		made.messages.post(
			{ id: "m1", homeType: "channel", home: "c1", body: "Ship it?" },
			person(BEA, 3),
			"m1",
		)
		made.messages.post(
			{ id: "r1", homeType: "channel", home: "c1", body: "Not yet", parent: "m1" },
			person(ADA, 4),
			"r1",
		)
	})

/** A channel's page, for a channel whose id the test learns once its world is made. */
const AChannel = Html.component({
	name: "AChannel",
	props: Schema.Struct({ id: Schema.String }),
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
							view: () => ChatPage(h, { key: "page", props: { id: h.props.id } }),
						}),
				}),
		}),
})

const TheProject = Html.component({
	name: "TheProject",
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
							view: () => ProjectPage(h, { key: "page", props: { id: "p1" } }),
						}),
				}),
		}),
})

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
					view: () => ThreadsPage(h, { key: "page", props: {} }),
				}),
		}),
})

describe("a person's threads", () => {
	it("lists the ones they follow with what is new, each a link to it on its channel", async () => {
		const { layer } = world((made) => {
			made.people.invite(ADA, person(BEA, 1))
			made.people.join(ADA, "Ada", person(ADA, 1))
			made.channels.create({ id: "c1", title: "general" }, person(BEA, 2), "c1")
			made.messages.post(
				{ id: "m1", homeType: "channel", home: "c1", body: "Ship it?" },
				person(BEA, 3),
				"m1",
			)
			made.messages.post(
				{ id: "r1", homeType: "channel", home: "c1", body: "Yes", parent: "m1" },
				person(ADA, 4),
				"r1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheThreads, {})
			const thread = HtmlLocator.role("link", { name: /Ship it\?/u })
			yield* page.expect(thread).toHaveAttribute("href", "/chat/c1?thread=m1#message-m1")
			yield* page.expect(HtmlLocator.label("1 new")).toExist()
			yield* page.expect(Locator.text("1 reply")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says so when there are none", async () => {
		const { layer } = world(() => {})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheThreads, {})
			yield* page.expect(Locator.text("No threads yet")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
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

/** A channel's row on chat's own page, by its name. */
const row = (name: string) => HtmlLocator.role("link", { name: new RegExp(name, "u") })

describe("chat's own page", () => {
	it("says when each channel was last talked in, and counts nothing new in a muted one", async () => {
		const { layer } = world((made) => {
			made.people.invite(ADA, person(BEA, 1))
			made.people.join(ADA, "Ada", person(ADA, 1))
			made.channels.create({ id: "c1", title: "general" }, person(BEA, 2), "c1")
			made.channels.create({ id: "c2", title: "random" }, person(BEA, 2), "c2")
			made.channels.create({ id: "c3", title: "quiet" }, person(BEA, 2), "c3")
			made.messages.post(
				{ id: "m1", homeType: "channel", home: "c1", body: "Hi" },
				person(ADA, 3),
				"m1",
			)
			made.messages.post(
				{ id: "m2", homeType: "channel", home: "c2", body: "Yo" },
				person(ADA, 3),
				"m2",
			)
			made.channels.mute("c2", true, person(BEA, 4))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheChat, {})
			yield* page.expect(Locator.inside(row("general"), HtmlLocator.label("1 new"))).toExist()
			yield* page.expect(Locator.inside(row("general"), Locator.text(" ago"))).toExist()
			// muted: no count, as in the sidebar, and says so
			yield* page.expect(Locator.inside(row("random"), HtmlLocator.label("1 new"))).toBeAbsent()
			yield* page.expect(Locator.inside(row("random"), Locator.text("Muted"))).toExist()
			// nobody has talked there: no time at all
			yield* page.expect(Locator.inside(row("quiet"), Locator.text(" ago"))).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("a channel's page", () => {
	it("reads as a conversation: what was said scrolls in its own region, the composer under it", async () => {
		const { layer } = world((made) => {
			made.channels.create({ id: "c1", title: "general" }, person(BEA, 2), "c1")
			made.messages.post(
				{ id: "m1", homeType: "channel", home: "c1", body: "Ship it?" },
				person(BEA, 3),
				"m1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheChannel, {})
			yield* page
				.expect(HtmlLocator.role("region", { name: "Messages in the channel" }))
				.toHaveText(/Ship it\?/u)
			yield* page.expect(HtmlLocator.label("Message the channel")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("shows a thread as one row, opens it beside the channel, and a new message there starts its own", async () => {
		const { board, layer } = world((made) => {
			made.people.invite(ADA, person(BEA, 1))
			made.people.join(ADA, "Ada", person(ADA, 1))
			made.channels.create({ id: "c1", title: "general" }, person(BEA, 2), "c1")
			made.messages.post(
				{ id: "m1", homeType: "channel", home: "c1", body: "Ship it?" },
				person(BEA, 3),
				"m1",
			)
			for (const [id, who, body, at] of [
				["r1", ADA, "Not yet", 4],
				["r2", BEA, "Why not?", 5],
			] as const) {
				made.messages.post(
					{ id, homeType: "channel", home: "c1", body, parent: "m1" },
					person(who, at),
					id,
				)
			}
		})
		const row = HtmlLocator.role("button", { name: "2 replies to Bea's message" })
		const pane = HtmlLocator.role("complementary", { name: "Thread" })
		const said = HtmlLocator.role("region", { name: "Messages in the channel" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheChannel, {})
			// the channel shows the thread's first message and one row for its replies
			yield* page.expect(said).toHaveText(/Ship it\?.*2 replies.*Last reply/u)
			yield* page.expect(Locator.text("Not yet")).toBeAbsent()
			yield* page.expect(pane).toBeAbsent()
			yield* page.click(row)
			yield* page.expect(row).toHaveAttribute("aria-pressed", "true")
			yield* page.expect(pane).toHaveText(/Ship it\?.*2 replies.*Not yet.*Why not\?/u)
			// the channel's own composer still starts a new thread, and the open one stays open
			const box = Locator.inside(HtmlLocator.label("Message the channel"), Locator.tag("textarea"))
			yield* page.type(box, "Lunch?")
			yield* page.keydown(box, "Enter")
			yield* page.expect(pane).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Close thread" }))
			yield* page.expect(pane).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const lunch = board.messages.thread("channel", "c1").find((m) => m.body === "Lunch?")
		assert.strictEqual(lunch?.parent, null)
	})

	it("holds the open thread in its address: a link to a reply lands in its thread, and Close and a row move", async () => {
		const pane = HtmlLocator.role("complementary", { name: "Thread" })
		const row = HtmlLocator.role("button", { name: "1 reply to Bea's message" })
		// the address names the reply: its thread is the one beside the channel
		const { board, layer } = threaded()
		const closed = await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AtThread, { thread: "r1" })
			yield* page.expect(pane).toHaveText(/Ship it\?.*1 reply.*Not yet/u)
			yield* page.expect(row).toHaveAttribute("aria-pressed", "true")
			// a reply there goes under the thread's first message, not under the reply named
			const box = Locator.inside(HtmlLocator.label("Write a reply"), Locator.tag("textarea"))
			yield* page.type(box, "Friday then")
			yield* page.keydown(box, "Enter")
			yield* page.click(HtmlLocator.role("button", { name: "Close thread" }))
			const router = yield* Router.Router
			return router.location().url
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(closed, "/chat/c1")
		assert.strictEqual(
			board.messages.thread("channel", "c1").find((m) => m.body === "Friday then")?.parent,
			"m1",
		)
		// with none open, a thread's row moves to the address that opens it
		const opened = await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AtThread, { thread: null })
			yield* page.expect(pane).toBeAbsent()
			yield* page.click(row)
			const router = yield* Router.Router
			return router.location().url
		}).pipe(Effect.scoped, Effect.provide(threaded().layer), Effect.runPromise)
		assert.strictEqual(opened, "/chat/c1?thread=m1")
	})

	it("mutes it for the reader, and sets the project it is about", async () => {
		const { board, layer } = world((made) => {
			made.projects.create({ id: "p1", title: "Billing" }, person(BEA, 2), "p1")
			made.channels.create({ id: "c1", title: "general" }, person(BEA, 3), "c1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheChannel, {})
			yield* page.click(more)
			yield* page.click(HtmlLocator.role("menuitem", { name: "Mute" }))
			assert.isTrue(board.channels.list(BEA).find((each) => each.id === "c1")?.muted)
			yield* page.click(more)
			yield* page.expect(HtmlLocator.role("menuitem", { name: "Unmute" })).toExist()
			yield* page.change(HtmlLocator.label("About"), "p1")
			yield* page.expect(HtmlLocator.label("About")).toHaveValue("p1")
			assert.strictEqual(board.channels.get("c1")?.project, "p1")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN: its header had three worded buttons where every other page's has small round ones.
	// Details stays in the header; Mute and Archive wait behind More, as a doc's rarer actions do
	it("keeps Details and More in its header, and Mute and Archive in More", async () => {
		const { board, layer } = world((made) => {
			made.channels.create({ id: "c1", title: "general" }, person(BEA, 3), "c1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheChannel, {})
			yield* page.expect(HtmlLocator.role("button", { name: "Details" })).toExist()
			yield* page.expect(more).toExist()
			for (const name of ["Mute", "Archive"]) {
				yield* page.expect(HtmlLocator.role("button", { name })).toBeAbsent()
			}
			yield* page.click(more)
			for (const name of ["Mute", "Archive"]) {
				yield* page.expect(HtmlLocator.role("menuitem", { name })).toExist()
			}
			yield* page.click(HtmlLocator.role("menuitem", { name: "Archive" }))
			assert.isTrue(board.channels.get("c1")?.archived)
			yield* page.expect(Locator.text(CHANNEL_ARCHIVED)).toExist()
			yield* page.click(more)
			yield* page.click(HtmlLocator.role("menuitem", { name: "Restore" }))
			assert.isFalse(board.channels.get("c1")?.archived)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

// SEEN: an archived channel's page said to restore it to post in it again, but Restore was out of
// sight, inside More. The words that say it is archived carry Restore beside them, as an archived
// table's or doc's do.
describe("an archived channel's page", () => {
	const banner = HtmlLocator.role("status")
	const restore = Locator.inside(banner, HtmlLocator.role("button", { name: "Restore" }))

	it("says it is archived with Restore beside the words, which brings it back", async () => {
		const { board, layer } = world((made) => {
			made.channels.create({ id: "c1", title: "general" }, person(BEA, 3), "c1")
			made.channels.edit("c1", "archived", false, true, person(BEA, 4), "put-away")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheChannel, {})
			yield* page.expect(Locator.text(CHANNEL_ARCHIVED)).toExist()
			yield* page.click(restore)
			assert.isFalse(board.channels.get("c1")?.archived)
			yield* page.expect(Locator.text(CHANNEL_ARCHIVED)).toBeAbsent()
			yield* page.expect(restore).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("an archived direct conversation's has Restore too", async () => {
		const { board, layer } = world((made) => {
			made.people.invite(ADA, person(BEA, 1))
			made.people.join(ADA, "Ada", person(ADA, 1))
			made.channels.start({ id: "c1", with: [ADA] }, person(BEA, 3), "d1")
			made.channels.edit("c1", "archived", false, true, person(BEA, 4), "put-away")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheChannel, {})
			yield* page.expect(Locator.text(DIRECT_ARCHIVED)).toExist()
			yield* page.click(restore)
			assert.isFalse(board.channels.get("c1")?.archived)
			yield* page.expect(Locator.text(DIRECT_ARCHIVED)).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("a live channel's page has no such words and no Restore", async () => {
		const { layer } = world((made) => {
			made.channels.create({ id: "c1", title: "general" }, person(BEA, 3), "c1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheChannel, {})
			yield* page.expect(HtmlLocator.role("button", { name: "Details" })).toExist()
			yield* page.expect(Locator.text(CHANNEL_ARCHIVED)).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "Restore" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})

// SEEN on the live app: a channel's Details said "Listener: Nobody", a word a stranger does not
// know. It says "Bot that answers here", None or the bot, with one line on what such a bot does.
describe("a channel's listener", () => {
	const CLAUDE = `agent_${"c".repeat(32)}`
	it("is picked from the connected bots, says what it does, and is taken off again", async () => {
		const { board, layer } = world((made) => {
			made.bots.connect(CLAUDE, "Claude Code", person(BEA, 2))
			made.channels.create({ id: "c1", title: "general" }, person(BEA, 3), "c1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheChannel, {})
			// its settings are in its details, closed until a button in the header opens them: the page
			// is for what was said
			const details = HtmlLocator.role("dialog", { name: "Channel details" })
			const settings = Locator.inside(
				details,
				HtmlLocator.role("group", { name: "Channel settings" }),
			)
			yield* page.expect(details).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Details" }))
			yield* page.expect(Locator.inside(settings, HtmlLocator.label("About"))).toExist()
			yield* page
				.expect(Locator.inside(settings, HtmlLocator.label("Bot that answers here")))
				.toExist()
			yield* page
				.expect(HtmlLocator.role("option", { name: "None" }))
				.toHaveAttribute("selected", "")
			yield* page
				.expect(
					Locator.inside(
						settings,
						Locator.text("A bot set here reads each message and may answer."),
					),
				)
				.toExist()
			yield* page.expect(Locator.text("Listener", { exact: false })).toBeAbsent()
			yield* page.expect(HtmlLocator.role("option", { name: "Claude Code (Bea)" })).toExist()
			yield* page.change(HtmlLocator.label("Bot that answers here"), CLAUDE)
			yield* page.expect(HtmlLocator.label("Bot that answers here")).toHaveValue(CLAUDE)
			yield* page
				.expect(Locator.text("A bot set here reads each message and may answer."))
				.toHaveCount(1)
			assert.strictEqual(board.channels.get("c1")?.listener, CLAUDE)
			yield* page.change(HtmlLocator.label("Bot that answers here"), "")
			yield* page.expect(HtmlLocator.label("Bot that answers here")).toHaveValue("")
			assert.strictEqual(board.channels.get("c1")?.listener, null)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

// SEEN 2026-12-19 (KIR-1209): an app connected again and again was listed as many identical
// "Driver scratch agent (Driver)" options; each is listed by its one name, the door's
describe("a channel's listener, among an app connected twice", () => {
	it("lists each connection by its one name", async () => {
		const { layer } = world((made) => {
			made.bots.connect(`agent_${"c".repeat(32)}`, "Claude Code", person(BEA, 2))
			made.bots.connect(`agent_${"d".repeat(32)}`, "Claude Code", person(BEA, 3))
			made.channels.create({ id: "c1", title: "general" }, person(BEA, 4), "c1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheChannel, {})
			yield* page.click(HtmlLocator.role("button", { name: "Details" }))
			yield* page.expect(HtmlLocator.role("option", { name: "Claude Code (Bea)" })).toHaveCount(1)
			yield* page.expect(HtmlLocator.role("option", { name: "Claude Code 2 (Bea)" })).toHaveCount(1)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

// Who listens is chosen among the bots one may use; a teammate's private bot that listens already is
// named there, so that everyone sees who hears them, and may be taken out.
describe("a channel's listener, among teammates' bots", () => {
	const ANSWERS = HtmlLocator.label("Bot that answers here")
	const bot = (letter: string) => `agent_${letter.repeat(32)}`
	const teammates = (listening: boolean) =>
		world((made) => {
			made.people.invite(ADA, person(BEA, 1))
			made.people.join(ADA, "Ada", person(ADA, 1))
			made.bots.connect(bot("c"), "Claude Code", person(BEA, 2))
			made.bots.connect(bot("d"), "Codex", person(ADA, 2))
			for (const [id, name] of [
				[bot("a"), "Max"],
				[bot("e"), "Pal"],
			] as const) {
				made.hosted.make({ id, name, emoji: "🦊", instructions: "" }, person(ADA, 3), null)
				made.hosted.made(id, { agent: name, vault: name, keyDigest: name }, 4)
			}
			made.hosted.edit(bot("e"), { shared: true }, person(ADA, 5))
			made.channels.create({ id: "c1", title: "general" }, person(BEA, 6), "c1")
			if (listening) {
				made.channels.edit("c1", "listener", null, bot("a"), person(ADA, 7), "listen")
			}
		})

	it("offers one's own and those shared with one, and no other", async () => {
		const { board, layer } = teammates(false)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheChannel, {})
			yield* page.click(HtmlLocator.role("button", { name: "Details" }))
			yield* page.expect(HtmlLocator.role("option", { name: "Claude Code (Bea)" })).toExist()
			yield* page.expect(HtmlLocator.role("option", { name: "Pal (Ada)" })).toExist()
			yield* page.expect(HtmlLocator.role("option", { name: "Max (Ada)" })).toBeAbsent()
			yield* page.expect(HtmlLocator.role("option", { name: "Codex (Ada)" })).toBeAbsent()
			yield* page.change(ANSWERS, bot("e"))
			assert.strictEqual(board.channels.get("c1")?.listener, bot("e"))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("names a teammate's bot that listens already, and takes it out", async () => {
		const { board, layer } = teammates(true)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheChannel, {})
			yield* page.click(HtmlLocator.role("button", { name: "Details" }))
			yield* page
				.expect(HtmlLocator.role("option", { name: "Max (Ada)" }))
				.toHaveAttribute("selected", "")
			yield* page.change(ANSWERS, "")
			assert.isNull(board.channels.get("c1")?.listener)
			yield* page.expect(HtmlLocator.role("option", { name: "Max (Ada)" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("a channel mirrored from outside", () => {
	const CLAUDE = `agent_${"c".repeat(32)}`
	it("has no listener and no new thread of a member's, only replies, and says where it comes from", async () => {
		let id = ""
		const { layer } = world((made) => {
			made.bots.connect(CLAUDE, "Claude Code", person(BEA, 2))
			id = made.bridge.channel("chat", "C1", "general", 3)
			made.bridge.message({
				system: "chat",
				id: "M1",
				channel: "C1",
				from: { id: "U1", name: "Sam" },
				sentAt: 4,
				body: "Ship it today",
			})
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AChannel, { id })
			yield* page.expect(Locator.text("Ship it today")).toExist()
			yield* page
				.expect(Locator.text("Mirrored from Chat: new messages come from there.", { exact: false }))
				.toExist()
			yield* page.expect(HtmlLocator.label("About")).toExist()
			yield* page.expect(HtmlLocator.label("Bot that answers here")).toBeAbsent()
			yield* page.expect(HtmlLocator.label("Message the channel")).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Reply" }))
			yield* page.expect(HtmlLocator.label("Write a reply")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("names where it comes from by the system its bridge gives", () => {
		assert.strictEqual(mirroredFrom("chat:C1"), "Chat")
		assert.strictEqual(mirroredFrom(":C1"), "outside")
	})
})

describe("a project's page", () => {
	it("lists the channels about it", async () => {
		const { layer } = world((made) => {
			made.projects.create({ id: "p1", title: "Billing" }, person(BEA, 2), "p1")
			made.channels.create({ id: "c1", title: "billing-talk" }, person(BEA, 3), "c1")
			made.channels.edit("c1", "project", null, "p1", person(BEA, 4), "about")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProject, {})
			yield* page
				.expect(HtmlLocator.role("link", { name: /billing-talk/u }))
				.toHaveAttribute("href", "/chat/c1")
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})

/** A channel's page that hears the workspace's pulse, as in the app: someone else's change reaches it. */
const LiveChannel = Html.component({
	name: "LiveChannel",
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
								h.div.children(
									LiveIssues(h, { key: "live" }),
									ChatPage(h, { key: "page", props: { id: "c1" } }),
								),
						}),
				}),
		}),
})

/** The page hears that the board moved, and reads again. */
const heard = (pulse: Effect.Effect<unknown>) =>
	Effect.gen(function* () {
		yield* pulse
		yield* TestHost.settle
		yield* TestClock.adjust("2 seconds")
		yield* TestHost.settle
	})

// A channel's name and what it is for are changed in its Details. Two people may write the name at
// once: the first to save is kept, and the second is told, with their words still in the field.
describe("a channel's name and what it is for", () => {
	const SAM = "sam@example.com"
	const made = () =>
		world((board) => {
			board.people.invite(SAM, person(BEA, 1))
			board.people.join(SAM, "Sam", person(SAM, 1))
			board.channels.create({ id: "c1", title: "general" }, person(BEA, 2), "c1")
			board.channels.create({ id: "c2", title: "random" }, person(BEA, 3), "c2")
		})
	const details = HtmlLocator.role("dialog", { name: "Channel details" })
	const name = Locator.inside(details, HtmlLocator.label("Name"))
	const about = Locator.inside(details, HtmlLocator.label("Description"))

	it("renames it in Details, and the header says the new name", async () => {
		const { board, layer } = made()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(LiveChannel, {})
			yield* page.click(HtmlLocator.role("button", { name: "Details" }))
			yield* page.expect(name).toHaveValue("general")
			yield* page.type(name, "launch")
			yield* page.change(name, "launch")
			assert.strictEqual(board.channels.get("c1")?.title, "launch")
			yield* page.expect(HtmlLocator.role("heading", { name: "launch" })).toExist()
			yield* page.expect(name).toHaveValue("launch")
			yield* page.expect(HtmlLocator.role("alert")).toHaveCount(0)
		}).pipe(Effect.scoped, Effect.provide([layer, TestClock.layer()]), Effect.runPromise)
	})

	it("keeps what it is for", async () => {
		const { board, layer } = made()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(LiveChannel, {})
			yield* page.click(HtmlLocator.role("button", { name: "Details" }))
			yield* page.expect(about).toHaveValue("")
			yield* page.type(about, "Where the launch is planned")
			yield* page.change(about, "Where the launch is planned")
			assert.strictEqual(board.channels.get("c1")?.description, "Where the launch is planned")
			yield* page.expect(about).toHaveValue("Where the launch is planned")
			yield* page.expect(HtmlLocator.role("alert")).toHaveCount(0)
		}).pipe(Effect.scoped, Effect.provide([layer, TestClock.layer()]), Effect.runPromise)
	})

	it.each([
		["title", name, "general", "launch"],
		["description", about, "", "Launch plans"],
	] as const)(
		"keeps their %s when a refused autosave is followed by blur without edits",
		async (field, box, before, words) => {
			const { board, layer, pulse } = made()
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(LiveChannel, {})
				yield* page.click(HtmlLocator.role("button", { name: "Details" }))
				yield* heard(pulse)
				yield* page.type(box, words)
				board.channels.edit("c1", field, before, "spring", person(SAM, 30), "k-other")
				yield* TestClock.adjust("2 seconds")
				yield* TestHost.settle
				yield* heard(pulse)
				yield* page.expect(Locator.text(NOT_SAVED[field])).toExist()
				yield* page.change(box, words)
				assert.strictEqual(board.channels.get("c1")?.[field], "spring")
				yield* page.expect(box).toHaveValue(words)
				yield* page.expect(Locator.text(NOT_SAVED[field])).toExist()
				yield* page.type(box, "launch-week")
				yield* page.change(box, "launch-week")
				assert.strictEqual(board.channels.get("c1")?.[field], "launch-week")
			}).pipe(Effect.scoped, Effect.provide([layer, TestClock.layer()]), Effect.runPromise)
		},
	)

	it("keeps the first one's name when someone else renamed it while this one typed", async () => {
		const { board, layer, pulse } = made()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(LiveChannel, {})
			yield* page.click(HtmlLocator.role("button", { name: "Details" }))
			yield* page.expect(name).toHaveValue("general")
			yield* page.type(name, "launch")
			// someone else renames it while this one is still typing, and the page hears of it
			board.channels.edit("c1", "title", "general", "spring", person(SAM, 30), "k-other")
			yield* heard(pulse)
			yield* page.type(name, "launch-week")
			yield* page.change(name, "launch-week")
			yield* heard(pulse)
			// theirs is kept, and was never replaced
			assert.strictEqual(board.channels.get("c1")?.title, "spring")
			yield* page.expect(HtmlLocator.role("heading", { name: "spring" })).toExist()
			// this person is told, and their words are still in the field
			yield* page.expect(Locator.text(NOT_SAVED.title)).toExist()
			yield* page.expect(name).toHaveValue("launch-week")
		}).pipe(Effect.scoped, Effect.provide([layer, TestClock.layer()]), Effect.runPromise)
	})

	it("keeps the words typed, with why, when the board refuses a name for another reason", async () => {
		const { board, layer } = made()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(LiveChannel, {})
			yield* page.click(HtmlLocator.role("button", { name: "Details" }))
			yield* page.type(name, "random")
			yield* page.change(name, "random")
			assert.strictEqual(board.channels.get("c1")?.title, "general")
			yield* page
				.expect(Locator.text("There's already a channel named random.", { exact: false }))
				.toExist()
			yield* page.expect(name).toHaveValue("random")
			// SEEN 2026-12-19 (KIR-1345): the page's line is behind the open popover, so the field says it too
			yield* page
				.expect(
					Locator.inside(
						details,
						Locator.text("There's already a channel named random.", { exact: false }),
					),
				)
				.toExist()
			yield* page.expect(name).toHaveAttribute("aria-invalid", "true")
		}).pipe(Effect.scoped, Effect.provide([layer, TestClock.layer()]), Effect.runPromise)
	})

	it("says a save was over what was shown as the typing began, until someone else's was seen", () => {
		assert.strictEqual(
			wasOf(typedOver(typedOver(undefined, "a", "Old"), "ab", "Theirs"), "Theirs"),
			"Old",
		)
		// refused for another reason, nobody else's words were seen: still over what was shown first
		assert.strictEqual(
			wasOf({ _tag: "NotKept", words: "x", saw: "Old", reason: "No" }, "Theirs"),
			"Old",
		)
		// told theirs came first, the next save goes against what is held then
		assert.strictEqual(wasOf({ _tag: "NotSaved", words: "x", atWarning: "x" }, "Theirs"), "Theirs")
		assert.strictEqual(wasOf(undefined, "Held"), "Held")
	})
})
