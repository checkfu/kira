import { DIRECT_MOST } from "@kira/board/Channels"
import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Router } from "effect/ui"
import type { View } from "effect/ui"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { LiveIssues } from "../src/LiveIssues.ts"
import { ChatPage } from "../src/ChatPage.ts"
import { ChatSidebar } from "../src/ChatSidebar.ts"
import { InboxNotices } from "../src/InboxNotices.ts"
import { NowProvider } from "../src/Now.ts"
import { AppRoute } from "../src/routes.ts"
import { ThreadsPage } from "../src/ThreadsPage.ts"
import { ObserveViewport } from "../src/ui/uicontext/components/ConversationViewport.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// Direct conversations on Bea's screens, on a real board in memory: each named by who else is in
// it, never by its stored title (only its id); started from the sidebar; and one Bea is not in is
// nowhere on them.

const SAM = "sam@example.com"
const CY = "cy@example.com"
/** Bea and Sam's conversation, and Sam and Cy's, which Bea is not in. */
const OURS = `channel_${"a".repeat(32)}`
const THEIRS = `channel_${"b".repeat(32)}`

const seeded = () =>
	world((board) => {
		board.people.invite(SAM, person(BEA, 1))
		board.people.invite(CY, person(BEA, 1))
		board.people.join(SAM, "Sam", person(SAM, 1))
		board.people.join(CY, "Cy", person(CY, 1))
		board.channels.create({ id: "c1", title: "general" }, person(BEA, 2), "c1")
		board.channels.start({ id: OURS, with: [BEA] }, person(SAM, 3), "d1")
		board.channels.start({ id: THEIRS, with: [CY] }, person(SAM, 3), "d2")
		board.messages.post(
			{ id: "m1", homeType: "channel", home: OURS, body: "Lunch at noon?" },
			person(SAM, 4),
			"m1",
		)
		board.messages.post(
			{ id: "m2", homeType: "channel", home: THEIRS, body: "Bea must not read this" },
			person(SAM, 4),
			"m2",
		)
	})

/** A screen in the providers the shell gives it. */
const staged = <R>(
	name: string,
	screen: (h: Html.H<typeof StageMessage.Type>) => View.Content<typeof StageMessage.Type, R>,
) =>
	Html.component({
		name,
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
						view: () => ToastProvider(h, { props: {}, view: () => screen(h) }),
					}),
			}),
	})

const directs = HtmlLocator.role("navigation", { name: "Direct messages" })
const channels = HtmlLocator.role("navigation", { name: "Channels" })

// SEEN on a fresh one-person install: the picker read "Nobody by that name" before anything was
// typed, a new channel was a blank page, and New channel sat among the links with no heading
describe("Chat on a workspace's first day", () => {
	it("says the person is alone, and where to invite, where New message would offer people", async () => {
		const { layer } = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ChatSidebar, { current: null, onThreads: false })
			yield* page.click(HtmlLocator.role("button", { name: "New message" }))
			yield* page.expect(Locator.text("You're the only person here so far.")).toExist()
			yield* page.expect(HtmlLocator.role("link", { name: "Invite someone" })).toExist()
			yield* page.expect(Locator.text("Nobody by that name")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("still says nobody by that name when others are here and the words find none", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ChatSidebar, { current: null, onThreads: false })
			yield* page.click(HtmlLocator.role("button", { name: "New message" }))
			// before anything is typed, the people are offered
			yield* page.expect(HtmlLocator.role("button", { name: "Sam" })).toExist()
			yield* page.type(HtmlLocator.role("searchbox", { name: "Who to write to" }), "zzz")
			yield* page.expect(Locator.text("Nobody by that name")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("leaves the Enter that settles a composed name to the input method", async () => {
		const { layer } = seeded()
		const who = HtmlLocator.role("searchbox", { name: "Who to write to" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ChatSidebar, { current: null, onThreads: false })
			yield* page.click(HtmlLocator.role("button", { name: "New message" }))
			yield* page.type(who, "sa")
			// the input method's own Enter: nothing is opened, the form stays as it is
			yield* page.keydown(who, "Enter", { composing: true })
			yield* page.expectIgnored()
			yield* TestHost.settle
			yield* page.expect(who).toExist()
			assert.notStrictEqual((yield* Router.currentRoute(AppRoute))._tag, "Channel")
			// the person's own Enter opens the conversation with the first person offered
			yield* page.keydown(who, "Enter")
			assert.strictEqual((yield* Router.currentRoute(AppRoute))._tag, "Channel")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// the two starts were two flags, and both could be up: two open fields sharing one failure line
	it("has one start open at a time: opening New channel closes New message, and the other way", async () => {
		const { layer } = seeded()
		const who = HtmlLocator.role("searchbox", { name: "Who to write to" })
		const name = HtmlLocator.role("textbox", { name: "New channel's name" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ChatSidebar, { current: null, onThreads: false })
			yield* page.click(HtmlLocator.role("button", { name: "New message" }))
			yield* page.expect(who).toExist()
			// the form that opens has the caret: the next keys are its words
			yield* page.expect(who).toBeFocused()
			yield* page.click(HtmlLocator.role("button", { name: "New channel" }))
			yield* page.expect(name).toBeFocused()
			yield* page.expect(who).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "New message" }))
			yield* page.expect(who).toBeFocused()
			yield* page.expect(name).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("heads the channels, with New channel under them", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ChatSidebar, { current: null, onThreads: false })
			yield* page.expect(HtmlLocator.role("heading", { name: "Channels" })).toExist()
			yield* page
				.expect(HtmlLocator.role("button", { name: "New channel" }).pipe(Locator.inside(channels)))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("opens a channel nobody has written in by saying what it is and who reads it", async () => {
		const { layer } = world((board) => {
			board.channels.create(
				{ id: "c1", title: "launch", description: "Plans for the launch." },
				person(BEA, 2),
				"c1",
			)
		})
		const TheChannel = staged("TheChannel", (h) =>
			ChatPage(h, { key: "page", props: { id: "c1" } }),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheChannel, {})
			yield* page.expect(Locator.text("This is the start of # launch")).toExist()
			yield* page
				.expect(
					Locator.text(
						"Plans for the launch. Everyone in this workspace, people and bots, can read it.",
					),
				)
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says where to set what a channel is for while it says nothing: in Details, the gear above", async () => {
		const { layer } = world((board) => {
			board.channels.create({ id: "c1", title: "launch" }, person(BEA, 2), "c1")
		})
		const TheChannel = staged("TheChannel", (h) =>
			ChatPage(h, { key: "page", props: { id: "c1" } }),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheChannel, {})
			yield* page
				.expect(
					Locator.text(
						"Everyone in this workspace, people and bots, can read it. Say what it is for in Details, the gear above.",
					),
				)
				.toExist()
			// the gear it names, by the words it is found by
			yield* page
				.expect(HtmlLocator.role("button", { name: "Details" }))
				.toHaveAttribute("title", "Details")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("opens a direct conversation nobody has written in with no purpose to set", async () => {
		const { layer } = world((board) => {
			board.people.invite(SAM, person(BEA, 1))
			board.people.join(SAM, "Sam", person(SAM, 1))
			board.channels.start({ id: OURS, with: [BEA] }, person(SAM, 3), "d1")
		})
		const Ours = staged("Ours", (h) => ChatPage(h, { key: "page", props: { id: OURS } }))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Ours, {})
			yield* page.expect(Locator.text("This is the start of your conversation with Sam")).toExist()
			yield* page.expect(Locator.text("Only the people in it read it.")).toExist()
			yield* page.expect(Locator.text("what it is for")).toBeAbsent()
			yield* page.expect(Locator.text("the gear above")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("direct conversations in Chat's sidebar", () => {
	it("are named by who else is in them, apart from the channels; one Bea is not in is not there", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ChatSidebar, { current: null, onThreads: false })
			yield* page
				.expect(Locator.inside(directs, HtmlLocator.role("link", { name: /^Sam/u })))
				.toHaveAttribute("href", `/chat/${OURS}`)
			yield* page.expect(Locator.inside(directs, HtmlLocator.role("link"))).toHaveCount(1)
			yield* page.expect(Locator.inside(channels, HtmlLocator.role("link"))).toHaveCount(1)
			yield* page
				.expect(Locator.inside(channels, HtmlLocator.role("link", { name: /general/u })))
				.toExist()
			// a stored title is only an id: never shown
			yield* page.expect(Locator.text(OURS)).toBeAbsent()
			yield* page.expect(Locator.text("Cy")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("New message finds a person by name and opens the conversation with them, the one there is or a new one", async () => {
		const { layer, board } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ChatSidebar, { current: null, onThreads: false })
			yield* page.click(HtmlLocator.role("button", { name: "New message" }))
			const who = HtmlLocator.role("searchbox", { name: "Who to write to" })
			yield* page.expect(who).toExist()
			// everyone else is offered, never Bea herself
			const offered = HtmlLocator.role("group", { name: "People" })
			yield* page.expect(Locator.inside(offered, HtmlLocator.role("button"))).toHaveCount(2)
			yield* page.type(who, "sa")
			yield* page.expect(Locator.inside(offered, HtmlLocator.role("button"))).toHaveCount(1)
			// SEEN: a press only ticked the person, the conversation waited behind a second button,
			// and the words typed meanwhile went to the channel still open. One press opens it.
			yield* page.click(HtmlLocator.role("button", { name: "Sam" }))
			yield* page.expect(who).toBeAbsent()
			const opened = yield* Router.currentRoute(AppRoute)
			assert.strictEqual(opened._tag, "Channel")
			assert.deepStrictEqual(opened._tag === "Channel" ? opened.params.id : null, OURS)
			// a new one with Cy, Bea's own
			yield* page.click(HtmlLocator.role("button", { name: "New message" }))
			yield* page.type(who, "cy")
			yield* page.keydown(who, "Enter")
			const started = yield* Router.currentRoute(AppRoute)
			const id = started._tag === "Channel" ? started.params.id : ""
			assert.notStrictEqual(id, THEIRS)
			assert.deepStrictEqual(
				board.channels
					.list(BEA)
					.find((each) => each.id === id)
					?.members.toSorted(),
				[BEA, CY].toSorted(),
			)
			yield* page
				.expect(Locator.inside(directs, HtmlLocator.role("link", { name: /^Cy/u })))
				.toHaveAttribute("href", `/chat/${id}`)
			// Escape puts the row back
			yield* page.click(HtmlLocator.role("button", { name: "New message" }))
			yield* page.keydown(who, "Escape")
			yield* page.expect(who).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("New message's open button", () => {
	it("rests quiet while nobody is chosen, filled once someone is; a line says bots are under Bots", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ChatSidebar, { current: null, onThreads: false })
			yield* page.click(HtmlLocator.role("button", { name: "New message" }))
			const nobody = HtmlLocator.role("button", { name: "Choose who to write to" })
			yield* page.expect(nobody).toHaveAttributes({ "data-look": "quiet", disabled: /^/u })
			yield* page.expect(Locator.text("To talk to a bot, open Bots.")).toExist()
			// chosen for a group with Shift: the press alone would open the conversation
			yield* page.fire(HtmlLocator.role("button", { name: "Cy" }), "click", { shift: true })
			yield* page
				.expect(HtmlLocator.role("button", { name: "Message Cy" }))
				.toHaveAttributes({ "data-look": "filled", disabled: false })
			// chosen again, nobody is: quiet again
			yield* page.click(HtmlLocator.role("button", { name: "Cy" }))
			yield* page.expect(nobody).toHaveAttributes({ "data-look": "quiet", disabled: /^/u })
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("a direct conversation's page", () => {
	it("is named by who else is in it, lists its people, and writes to them", async () => {
		const { layer } = seeded()
		const TheDirect = staged("TheDirect", (h) => ChatPage(h, { key: "page", props: { id: OURS } }))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDirect, {})
			yield* page.expect(Locator.text("Lunch at noon?")).toExist()
			yield* page.expect(Locator.text("Sam")).toExist()
			yield* page.expect(Locator.text(OURS)).toBeAbsent()
			yield* page.expect(HtmlLocator.placeholder("Message Sam…")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Details" }))
			const people = HtmlLocator.role("list", { name: "People in it" })
			yield* page.expect(Locator.inside(people, HtmlLocator.role("listitem"))).toHaveCount(2)
			yield* page.expect(Locator.inside(people, Locator.text("Bea (you)"))).toExist()
			yield* page.expect(Locator.text("Only the people in it can read it.")).toExist()
			// no topic, project or listener: a direct conversation is its people's
			yield* page.expect(HtmlLocator.label("About")).toBeAbsent()
			yield* page.expect(HtmlLocator.label("Bot that answers here")).toBeAbsent()
			// as a channel's header: Details and More, with Mute and Archive behind More
			for (const name of ["Mute", "Archive"]) {
				yield* page.expect(HtmlLocator.role("button", { name })).toBeAbsent()
			}
			yield* page.click(HtmlLocator.role("button", { name: "More" }))
			for (const name of ["Mute", "Archive"]) {
				yield* page.expect(HtmlLocator.role("menuitem", { name })).toExist()
			}
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	// SEEN: a screen reader heard "Message the channel" in a conversation with one person
	it("names its field for who is written to; a named channel's field keeps its own words", async () => {
		const { layer } = seeded()
		const TheDirect = staged("TheDirect", (h) => ChatPage(h, { key: "page", props: { id: OURS } }))
		const TheChannel = staged("TheChannel", (h) =>
			ChatPage(h, { key: "page", props: { id: "c1" } }),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDirect, {})
			yield* page.expect(Locator.text("Lunch at noon?")).toExist()
			yield* page.expect(HtmlLocator.role("combobox", { name: "Message Sam" })).toExist()
			yield* page.expect(HtmlLocator.label("Message the channel")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheChannel, {})
			yield* page.expect(HtmlLocator.role("combobox", { name: "Message the channel" })).toExist()
			yield* page.expect(HtmlLocator.label("Message Sam")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("one Bea is not in is not found: its words are nowhere on her page", async () => {
		const { layer } = seeded()
		const Theirs = staged("Theirs", (h) => ChatPage(h, { key: "page", props: { id: THEIRS } }))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Theirs, {})
			yield* page.expect(Locator.text("No channel like that")).toExist()
			yield* page.expect(Locator.text("Bea must not read this")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("Chat's own list, as a phone shows it, has Bea's under Direct messages by name", async () => {
		const { layer } = seeded()
		const TheChat = staged("TheChat", (h) => ChatPage(h, { key: "page", props: { id: null } }))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheChat, {})
			// the lists a wide page shows; a phone's page is the sidebar itself, pinned below
			const lists = Locator.testId("chat-lists")
			const inLists = (region: typeof directs, name?: RegExp) =>
				HtmlLocator.role("link", name === undefined ? {} : { name }).pipe(
					Locator.inside(region),
					Locator.inside(lists),
				)
			yield* page.expect(inLists(directs, /Sam/u)).toHaveAttribute("href", `/chat/${OURS}`)
			yield* page.expect(inLists(directs)).toHaveCount(1)
			yield* page.expect(inLists(channels)).toHaveCount(1)
			yield* page.expect(Locator.text(OURS)).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})

// SEEN at 390: Chat's own page listed the channels and nothing else, so nothing could be started
// without finding the button that shows the sidebar
describe("Chat's own page on a phone", () => {
	it("carries the search and both starts itself, and New channel makes one from there", async () => {
		const { layer, board } = seeded()
		const TheChat = staged("TheChat", (h) => ChatPage(h, { key: "page", props: { id: null } }))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheChat, {})
			yield* page.expect(HtmlLocator.role("searchbox", { name: "Search messages" })).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "New message" })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "New channel" }))
			const name = HtmlLocator.role("textbox", { name: "New channel's name" })
			yield* page.type(name, "plans")
			yield* page.submit(name)
			assert.isTrue(board.channels.list(BEA).some((each) => each.title === "plans"))
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	// with no channels yet the page said "Make one with New channel in the sidebar", and a
	// phone's sidebar is put away
	it("with no channels yet, carries New channel itself; the words naming the sidebar are a wide page's", async () => {
		const { layer, board } = world(() => {})
		const TheChat = staged("TheChat", (h) => ChatPage(h, { key: "page", props: { id: null } }))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheChat, {})
			const wide = Locator.testId("chat-lists")
			const sidebarWords = Locator.text("Make one with New channel.")
			yield* page.expect(Locator.inside(wide, Locator.text("No channels yet"))).toExist()
			yield* page.expect(sidebarWords).toHaveCount(1)
			yield* page.expect(Locator.inside(wide, sidebarWords)).toExist()
			// the phone's own: New channel on the page, outside what only a wide page shows
			yield* page
				.expect(Locator.inside(wide, HtmlLocator.role("button", { name: "New channel" })))
				.toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "New channel" }))
			const name = HtmlLocator.role("textbox", { name: "New channel's name" })
			yield* page.type(name, "plans")
			yield* page.submit(name)
			assert.isTrue(board.channels.list(BEA).some((each) => each.title === "plans"))
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})

describe("a direct conversation elsewhere", () => {
	it("Bea's inbox lists nothing of what Sam wrote, and chat keeps its own count of it", async () => {
		const { layer, board } = seeded()
		const TheInbox = staged("TheInbox", (h) =>
			InboxNotices(h, { key: "page", props: { open: null } }),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox, {})
			yield* page.expect(Locator.text("Sam wrote to you")).toBeAbsent()
			// neither conversation is named there, by id or by who is in it
			yield* page.expect(Locator.text(OURS)).toBeAbsent()
			yield* page.expect(Locator.text("Sam")).toBeAbsent()
			// what Sam wrote still counts in the conversation itself, not in the inbox
			assert.strictEqual(board.channels.list(BEA).find((each) => each.id === OURS)?.unread, 1)
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), TestClock.layer())),
			Effect.runPromise,
		)
	})

	it("Bea's threads sign a thread her bot started with the bot's name, as the channel does (KIR-1075)", async () => {
		const { layer, board } = seeded()
		const MAX = `agent_${"d".repeat(32)}`
		board.bots.connect(MAX, "Max", person(BEA, 2))
		board.messages.post(
			{ id: "t1", homeType: "channel", home: "c1", body: "The cache is warm" },
			{ by: MAX, kind: "agent", for: BEA, door: "mcp", at: 5 },
			"t1",
		)
		board.messages.post(
			{ id: "t2", homeType: "channel", home: "c1", body: "Thanks", parent: "t1" },
			person(SAM, 6),
			"t2",
		)
		const TheThreads = staged("TheThreads", (h) => ThreadsPage(h, { key: "page", props: {} }))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheThreads, {})
			yield* page.expect(HtmlLocator.role("link", { name: /The cache is warm/u })).toExist()
			yield* page.expect(Locator.text("Max · ")).toExist()
			yield* page.expect(Locator.text("Bea · ")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("Bea's threads name a direct conversation's thread by who else is in it", async () => {
		const { layer, board } = seeded()
		board.messages.post(
			{ id: "r1", homeType: "channel", home: OURS, body: "Yes", parent: "m1" },
			person(BEA, 5),
			"r1",
		)
		const TheThreads = staged("TheThreads", (h) => ThreadsPage(h, { key: "page", props: {} }))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheThreads, {})
			yield* page.expect(HtmlLocator.role("link", { name: /Lunch at noon\?/u })).toExist()
			yield* page.expect(Locator.text("Sam")).toExist()
			yield* page.expect(Locator.text(OURS)).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})

describe("what is new in a conversation", () => {
	it("a line marks the first message someone else wrote since Bea last looked, and stays while she reads", async () => {
		const { layer, board } = seeded()
		// Bea had read up to Sam's first message, then wrote, then Sam wrote twice more
		board.notices.seen("channel", OURS, person(BEA, 4))
		board.messages.post(
			{ id: "m3", homeType: "channel", home: OURS, body: "On my way" },
			person(BEA, 5),
			"m3",
		)
		board.messages.post(
			{ id: "m4", homeType: "channel", home: OURS, body: "Table by the window" },
			person(SAM, 6),
			"m4",
		)
		board.messages.post(
			{ id: "m5", homeType: "channel", home: OURS, body: "Bring the plan" },
			person(SAM, 7),
			"m5",
		)
		const TheDirect = staged("TheDirect", (h) => ChatPage(h, { key: "page", props: { id: OURS } }))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDirect, {})
			yield* page.expect(Locator.text("Bring the plan")).toExist()
			const line = HtmlLocator.role("separator", { name: "New messages" })
			yield* page.expect(line).toHaveCount(1)
			// over Sam's first new message: not over Bea's own, which came after her mark
			const said = HtmlLocator.role("region", { name: "Messages in the channel" })
			yield* page.expect(said).toHaveText(/On my way.*New.*Table by the window.*Bring the plan/su)
			// SEEN: 43 messages that came in below the view were marked seen, so the next visit began
			// after them. Nothing is marked while the newest is not in view
			const unread = () => board.channels.list(BEA).find((each) => each.id === OURS)?.unread
			yield* page.mounted(ObserveViewport, { _tag: "FollowingChanged", following: false })
			yield* TestClock.adjust("8 seconds")
			yield* TestHost.settle
			assert.strictEqual(unread(), 2)
			// once it is, the page marks it seen; the line stays where it was while Bea is here
			yield* page.mounted(ObserveViewport, { _tag: "FollowingChanged", following: true })
			yield* TestClock.adjust("4 seconds")
			yield* TestHost.settle
			assert.strictEqual(unread(), 0)
			yield* page.expect(line).toHaveCount(1)
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), TestClock.layer())),
			Effect.runPromise,
		)
	})

	it("is counted beside the conversation's name until its newest is in view, and not as it comes there", async () => {
		const { layer, board, pulse } = seeded()
		board.notices.seen("channel", OURS, person(BEA, 4))
		const say = (id: string, at: number) =>
			board.messages.post(
				{ id, homeType: "channel", home: OURS, body: `Said ${id}` },
				person(SAM, at),
				id,
			)
		say("m4", 6)
		const Both = staged("Both", (h) =>
			h.div.children(
				LiveIssues(h, { key: "live" }),
				ChatSidebar(h, { key: "sidebar", props: { current: OURS, onThreads: false } }),
				ChatPage(h, { key: "page", props: { id: OURS } }),
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Both, {})
			const count = Locator.attr("aria-label", /^\d+ new$/u)
			const pass = TestClock.adjust("5 seconds").pipe(Effect.andThen(TestHost.settle))
			yield* page.mounted(ObserveViewport, { _tag: "FollowingChanged", following: false })
			yield* pass
			yield* page.expect(count).toHaveCount(1)
			yield* page.mounted(ObserveViewport, { _tag: "FollowingChanged", following: true })
			yield* pass
			yield* page.expect(count).toBeAbsent()
			// more come while its end is in view: read as they come
			for (const [n, id] of ["m5", "m6", "m7"].entries()) {
				say(id, 10 + n)
				yield* pulse
				yield* pass
			}
			yield* page.expect(Locator.text("Said m7")).toExist()
			yield* page.expect(count).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), TestClock.layer())),
			Effect.runPromise,
		)
	})

	it("no line where nothing is new, or where only Bea wrote since", async () => {
		const { layer, board } = seeded()
		board.notices.seen("channel", OURS, person(BEA, 4))
		board.messages.post(
			{ id: "m3", homeType: "channel", home: OURS, body: "On my way" },
			person(BEA, 5),
			"m3",
		)
		const TheDirect = staged("TheDirect", (h) => ChatPage(h, { key: "page", props: { id: OURS } }))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDirect, {})
			yield* page.expect(Locator.text("On my way")).toExist()
			yield* page.expect(HtmlLocator.role("separator", { name: "New messages" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})

describe("a group conversation", () => {
	it("is started with everyone chosen, named by them all, and found again by the same set", async () => {
		const { layer, board } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ChatSidebar, { current: null, onThreads: false })
			yield* page.click(HtmlLocator.role("button", { name: "New message" }))
			const open = HtmlLocator.role("button", { name: /^(Message|Choose)/u })
			// nobody chosen yet: nothing to open
			yield* page.expect(open).toHaveAttribute("disabled", "")
			// Shift adds the first to a group without opening; once one is chosen, a press adds
			yield* page.fire(HtmlLocator.role("button", { name: "Sam" }), "click", { shift: true })
			yield* page
				.expect(HtmlLocator.role("button", { name: "Sam" }))
				.toHaveAttribute("aria-pressed", "true")
			yield* page.click(HtmlLocator.role("button", { name: "Cy" }))
			// a press again takes them out; and back in
			yield* page.click(HtmlLocator.role("button", { name: "Cy" }))
			yield* page.expect(open).toHaveText("Message Sam")
			yield* page.click(HtmlLocator.role("button", { name: "Cy" }))
			// what is typed finds others; the chosen stay
			yield* page.type(HtmlLocator.role("searchbox", { name: "Who to write to" }), "zz")
			yield* page.expect(HtmlLocator.role("button", { name: "Sam" })).toExist()
			yield* page.expect(open).toHaveText("Message Sam and Cy")
			yield* page.click(open)
			const started = yield* Router.currentRoute(AppRoute)
			const id = started._tag === "Channel" ? started.params.id : ""
			assert.deepStrictEqual(
				board.channels
					.list(BEA)
					.find((each) => each.id === id)
					?.members.toSorted(),
				[BEA, CY, SAM].toSorted(),
			)
			yield* page
				.expect(Locator.inside(directs, HtmlLocator.role("link", { name: /^Cy and Sam/u })))
				.toHaveAttribute("href", `/chat/${id}`)
			// the same set again opens the same conversation
			yield* page.click(HtmlLocator.role("button", { name: "New message" }))
			yield* page.fire(HtmlLocator.role("button", { name: "Cy" }), "click", { shift: true })
			yield* page.click(HtmlLocator.role("button", { name: "Sam" }))
			yield* page.click(open)
			const again = yield* Router.currentRoute(AppRoute)
			assert.strictEqual(again._tag === "Channel" ? again.params.id : "", id)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN: a ninth pick did nothing and said nothing, so the person could not tell why
	it("says how many it holds once that many are chosen, and one more is not taken", async () => {
		const others = Array.from({ length: DIRECT_MOST }, (_, at) => ({
			email: `p${at + 1}@example.com`,
			name: `Person ${at + 1}`,
		}))
		const { layer } = world((board) => {
			for (const each of others) {
				board.people.invite(each.email, person(BEA, 1))
				board.people.join(each.email, each.name, person(each.email, 1))
			}
		})
		const full = Locator.text(`A direct message holds you and ${DIRECT_MOST - 1} others at most.`)
		const open = HtmlLocator.role("button", { name: /^(Message|Choose)/u })
		const who = HtmlLocator.role("searchbox", { name: "Who to write to" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ChatSidebar, { current: null, onThreads: false })
			yield* page.click(HtmlLocator.role("button", { name: "New message" }))
			for (const each of others.slice(0, DIRECT_MOST - 1)) {
				yield* page.expect(full).toBeAbsent()
				yield* page.type(who, each.name)
				yield* page.fire(HtmlLocator.role("button", { name: each.name }), "click", { shift: true })
			}
			const chosen = `Message ${others
				.slice(0, DIRECT_MOST - 1)
				.map((each) => each.name)
				.join(", ")
				.replace(/, (?=[^,]*$)/u, ", and ")}`
			yield* page.expect(open).toHaveText(chosen)
			yield* page.expect(full).toExist()
			// one more: the words stay, and the chosen are as they were
			const last = others[DIRECT_MOST - 1]?.name ?? ""
			yield* page.type(who, last)
			yield* page.click(HtmlLocator.role("button", { name: last }))
			yield* page.expect(full).toExist()
			yield* page
				.expect(HtmlLocator.role("button", { name: last }))
				.toHaveAttribute("aria-pressed", "false")
			yield* page.expect(open).toHaveText(chosen)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
