import { person } from "@kira/board/Values"
import { Refused } from "@kira/board/Refused"
import { Deferred, Effect, Option, Schema } from "effect"
import { Router } from "effect/ui"
import type { View } from "effect/ui"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { ChatPage } from "../src/ChatPage.ts"
import { ThreadsPage } from "../src/ThreadsPage.ts"
import { ChatSidebar } from "../src/ChatSidebar.ts"
import { NowProvider } from "../src/Now.ts"
import { AppRoute } from "../src/routes.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// Private channels on Bea's screens, on a real board in memory: made private from New channel,
// marked with a lock, and their Details list who is in them, with Add and Leave. One Bea is not
// in is nowhere on them.

const SAM = "sam@example.com"
const CY = "cy@example.com"
/** Bea and Sam's private channel, and Sam's own that Bea is not in. */
const OURS = `channel_${"a".repeat(32)}`
const THEIRS = `channel_${"b".repeat(32)}`

const seeded = (memberAdds: Effect.Effect<void, Refused> | null = null) =>
	world(
		(board) => {
			for (const [email, name] of [
				[SAM, "Sam"],
				[CY, "Cy"],
			] as const) {
				board.people.invite(email, person(BEA, 1))
				board.people.join(email, name, person(email, 1))
			}
			board.channels.create({ id: "c1", title: "general" }, person(BEA, 2), "c1")
			board.channels.create({ id: OURS, title: "hiring" }, person(BEA, 2), "p1", "private")
			board.channels.addMember(OURS, SAM, person(BEA, 2), "add-sam")
			board.channels.create(
				{ id: THEIRS, title: "surprise-party" },
				person(SAM, 2),
				"p2",
				"private",
			)
			board.messages.post(
				{ id: "m1", homeType: "channel", home: THEIRS, body: "Bea must not read this" },
				person(SAM, 3),
				"m1",
			)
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
		memberAdds,
	)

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

const channels = HtmlLocator.role("navigation", { name: "Channels" })

/** The address the reader is at, read as the app reads it. */
const routeAt = (at: string) => Option.getOrUndefined(AppRoute.parse(at))

/**
 * Chat as the shell draws it for the address the router is at: its sidebar, which stays, beside
 * the page, which is drawn again for each channel.
 */
const Shell = Html.component({
	name: "ChatShell",
	model: Schema.Struct({ at: Schema.String }),
	message: Schema.Struct({ at: Schema.String }),
}).make({
	init: () => ({ at: "/" }),
	update: ($, { at }) => $.evolve({ at }),
	subscriptions: ({ model }) => {
		const held = routeAt(model.at)
		return held === undefined
			? []
			: [Router.subscription(AppRoute, held, (route) => ({ at: AppRoute.print(route) }))]
	},
	view: (h, model) => {
		const route = routeAt(model.at)
		return LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () =>
				NowProvider(h, {
					key: "now",
					view: () =>
						ToastProvider(h, {
							props: {},
							view: () =>
								h.div.children(
									h.aside.attrs({ "aria-label": "Sidebar" }).children(
										ChatSidebar(h, {
											key: "chat-sidebar",
											props: {
												current: route?._tag === "Channel" ? route.params.id : null,
												onThreads: false,
											},
										}),
									),
									route?._tag === "Channel"
										? ChatPage(h, {
												key: `chat:${route.params.id}`,
												props: { id: route.params.id },
											})
										: route?._tag === "Chat"
											? ChatPage(h, { key: "chat", props: { id: null } })
											: null,
								),
						}),
				}),
		})
	},
})

/** Goes where an address leads, as following a link does. */
const follow = (href: string) =>
	Effect.gen(function* () {
		const router = yield* Router.Router
		yield* router.navigate(href)
		yield* TestHost.settle
	})

describe("a private channel in Chat's sidebar", () => {
	// a small team's workspace: every channel is open. New channel asks only a name; the private
	// channels made before keep their lock, their people, Add a person and Leave
	it("New channel offers no access choice and makes an open channel", async () => {
		const { layer, board } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ChatSidebar, { current: null, onThreads: false })
			yield* page.click(HtmlLocator.role("button", { name: "New channel" }))
			const name = HtmlLocator.role("textbox", { name: "New channel's name" })
			yield* page.expect(name).toExist()
			yield* page.expect(HtmlLocator.role("switch")).toBeAbsent()
			yield* page.expect(HtmlLocator.role("checkbox")).toBeAbsent()
			yield* page.expect(Locator.text("Private: only people you add can see it")).toBeAbsent()
			yield* page.type(name, "plans")
			yield* page.submit(name)
			yield* TestHost.settle
			const made = board.channels.list(BEA).find((each) => each.title === "plans")
			assert.deepStrictEqual([made?.private, made?.members], [false, []])
			assert.isTrue(board.channels.mayRead(made?.id ?? "", SAM))
			const opened = yield* Router.currentRoute(AppRoute)
			assert.deepStrictEqual(opened._tag === "Channel" ? opened.params.id : null, made?.id)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("New channel left as it is makes one everyone reads, marked as before", async () => {
		const { layer, board } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ChatSidebar, { current: null, onThreads: false })
			yield* page.click(HtmlLocator.role("button", { name: "New channel" }))
			const name = HtmlLocator.role("textbox", { name: "New channel's name" })
			yield* page.type(name, "open-plans")
			yield* page.submit(name)
			yield* TestHost.settle
			const made = board.channels.list(BEA).find((each) => each.title === "open-plans")
			assert.deepStrictEqual([made?.private, made?.members], [false, []])
			assert.isTrue(board.channels.mayRead(made?.id ?? "", SAM))
			yield* page
				.expect(Locator.inside(channels, HtmlLocator.role("link", { name: /^open-plans/u })))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("lists Bea's with a lock and the open ones with a #; one she is not in is not there", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ChatSidebar, { current: null, onThreads: false })
			yield* page
				.expect(Locator.inside(channels, HtmlLocator.role("link", { name: /^Private\s*hiring/u })))
				.toHaveAttribute("href", `/chat/${OURS}`)
			yield* page
				.expect(Locator.inside(channels, HtmlLocator.role("link", { name: /^general/u })))
				.toExist()
			yield* page.expect(Locator.inside(channels, HtmlLocator.role("link"))).toHaveCount(2)
			yield* page.expect(Locator.text("surprise-party")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("a private channel's page", () => {
	it("says it is private, and its Details list who is in it, with no listener", async () => {
		const { layer } = seeded()
		const Ours = staged("Ours", (h) => ChatPage(h, { key: "page", props: { id: OURS } }))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Ours, {})
			yield* page
				.expect(
					Locator.text(
						"It's private: only the people in it can read it. Details lists them, and adds others.",
					),
				)
				.toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Details" }))
			const people = HtmlLocator.role("list", { name: "People in it" })
			yield* page.expect(Locator.inside(people, HtmlLocator.role("listitem"))).toHaveCount(2)
			yield* page.expect(Locator.inside(people, Locator.text("Bea (you)"))).toExist()
			yield* page.expect(Locator.inside(people, Locator.text("Sam"))).toExist()
			yield* page.expect(Locator.text("Private: only the people in it can read it.")).toExist()
			// no bot reads it, so none listens; its name and topic are its people's to set
			yield* page.expect(HtmlLocator.label("Bot that answers here")).toBeAbsent()
			yield* page.expect(HtmlLocator.label("Name")).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("adds a person from its Details, offering only those not in it", async () => {
		const { layer, board } = seeded()
		const Ours = staged("Ours", (h) => ChatPage(h, { key: "page", props: { id: OURS } }))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Ours, {})
			yield* page.click(HtmlLocator.role("button", { name: "Details" }))
			const add = HtmlLocator.label("Add a person")
			// Cy is offered; Bea and Sam are in it already
			yield* page.expect(Locator.inside(add, HtmlLocator.role("option", { name: "Cy" }))).toExist()
			// SEEN: Arrow down and Enter on the closed list chose nobody: the list opened on its
			// "Choose a person" line, and Enter chose that. The line is a placeholder now, not a
			// choice: hidden, the list holds only people, and the keys reach the first of them
			const placeholder = Locator.inside(add, Locator.text("Choose a person"))
			yield* page.expect(placeholder).toHaveAttribute("hidden", "")
			yield* page.expect(add).toHaveValue("")
			yield* page.change(add, CY)
			yield* TestHost.settle
			assert.deepStrictEqual(board.channels.get(OURS)?.members, [BEA, CY, SAM])
			assert.isTrue(board.channels.mayRead(OURS, CY))
			const people = HtmlLocator.role("list", { name: "People in it" })
			yield* page.expect(Locator.inside(people, HtmlLocator.role("listitem"))).toHaveCount(3)
			yield* page
				.expect(Locator.inside(add, HtmlLocator.role("option", { name: "Cy" })))
				.toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	// SEEN on a slow stage: the added name showed some 8 s later, the field already back at "Choose
	// a person", with no sign of work: a person added them again or thought it failed. Their row
	// shows at once as on its way, and they are not offered again while it is.
	it("shows a person added at once, as on their way, until the board answers", async () => {
		const answer = Deferred.makeUnsafe<void, Refused>()
		const { layer, board } = seeded(Deferred.await(answer))
		const Ours = staged("Ours", (h) => ChatPage(h, { key: "page", props: { id: OURS } }))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Ours, {})
			yield* page.click(HtmlLocator.role("button", { name: "Details" }))
			const add = HtmlLocator.label("Add a person")
			const people = HtmlLocator.role("list", { name: "People in it" })
			const rows = Locator.inside(people, HtmlLocator.role("listitem"))
			yield* page.expect(rows).toHaveCount(2)
			yield* page.change(add, CY)
			yield* TestHost.settle
			// the answer is held: Cy is listed at once, said to be on the way, and not offered again
			assert.deepStrictEqual(board.channels.get(OURS)?.members, [BEA, SAM])
			yield* page.expect(rows).toHaveCount(3)
			yield* page.expect(Locator.inside(people, Locator.text("Cy, adding…"))).toExist()
			yield* page
				.expect(Locator.inside(add, HtmlLocator.role("option", { name: "Cy" })))
				.toBeAbsent()
			yield* Deferred.succeed(answer, undefined)
			yield* TestHost.settle
			assert.deepStrictEqual(board.channels.get(OURS)?.members, [BEA, CY, SAM])
			yield* page.expect(rows).toHaveCount(3)
			yield* page.expect(Locator.inside(people, Locator.text("Cy"))).toExist()
			yield* page.expect(Locator.inside(people, Locator.text("Cy, adding…"))).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("takes a refused add back, says why, and offers the person again", async () => {
		const answer = Deferred.makeUnsafe<void, Refused>()
		const { layer, board } = seeded(Deferred.await(answer))
		const Ours = staged("Ours", (h) => ChatPage(h, { key: "page", props: { id: OURS } }))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Ours, {})
			yield* page.click(HtmlLocator.role("button", { name: "Details" }))
			const add = HtmlLocator.label("Add a person")
			const rows = Locator.inside(
				HtmlLocator.role("list", { name: "People in it" }),
				HtmlLocator.role("listitem"),
			)
			yield* page.change(add, CY)
			yield* TestHost.settle
			yield* page.expect(rows).toHaveCount(3)
			yield* Deferred.fail(answer, new Refused({ tag: "Unavailable", message: "Not now." }))
			yield* TestHost.settle
			assert.deepStrictEqual(board.channels.get(OURS)?.members, [BEA, SAM])
			yield* page.expect(rows).toHaveCount(2)
			yield* page.expect(HtmlLocator.role("alert")).toExist()
			yield* page.expect(Locator.inside(add, HtmlLocator.role("option", { name: "Cy" }))).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	// SEEN: after Cy was added the field read the next person, Dee, who was not added; choosing
	// Dee then sent nothing, as the field's value did not change. The field is the page's: it reads
	// "Choose a person" again after each add, and the next person is added as the first was.
	it("reads Choose a person again after each add, and adds the next one picked", async () => {
		const { layer, board } = seeded()
		const DEE = "dee@example.com"
		board.people.invite(DEE, person(BEA, 1))
		board.people.join(DEE, "Dee", person(DEE, 1))
		const Ours = staged("Ours", (h) => ChatPage(h, { key: "page", props: { id: OURS } }))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Ours, {})
			yield* page.click(HtmlLocator.role("button", { name: "Details" }))
			const add = HtmlLocator.label("Add a person")
			yield* page.expect(Locator.inside(add, HtmlLocator.role("option", { name: "Dee" }))).toExist()
			yield* page.change(add, CY)
			yield* TestHost.settle
			yield* page.expect(add).toHaveValue("")
			yield* page.change(add, DEE)
			yield* TestHost.settle
			yield* page.expect(add).toHaveValue("")
			assert.deepStrictEqual(board.channels.get(OURS)?.members, [BEA, CY, DEE, SAM])
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	// SEEN: one press of Leave took a person out of a private channel, with no question and no way
	// back but someone adding them again. It asks first; Cancel keeps them in.
	it("Leave asks first, and Cancel keeps Bea in it", async () => {
		const { layer, board } = seeded()
		const Ours = staged("Ours", (h) => ChatPage(h, { key: "page", props: { id: OURS } }))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Ours, {})
			yield* page.click(HtmlLocator.role("button", { name: "Details" }))
			yield* page.click(HtmlLocator.role("button", { name: "Leave channel" }))
			yield* TestHost.settle
			const question = HtmlLocator.role("dialog", { name: "Leave hiring?" })
			yield* page.expect(question).toExist()
			yield* page
				.expect(Locator.inside(question, Locator.text("You will need someone to add you back.")))
				.toExist()
			assert.isTrue(board.channels.mayRead(OURS, BEA))
			yield* page.click(Locator.inside(question, HtmlLocator.role("button", { name: "Cancel" })))
			yield* TestHost.settle
			yield* page.expect(question).toBeAbsent()
			assert.isTrue(board.channels.mayRead(OURS, BEA))
			assert.notStrictEqual((yield* Router.currentRoute(AppRoute))._tag, "Chat")
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	// SEEN: alone in a private channel, Leave said "You will need someone to add you back", and the
	// board refuses the last one's leave (nobody could open it again). It offers Archive instead.
	it("alone in it, Leave offers Archive instead, and Archive archives it", async () => {
		const { layer, board } = seeded()
		const SOLO = `channel_${"c".repeat(32)}`
		board.channels.create({ id: SOLO, title: "solo" }, person(BEA, 3), "p3", "private")
		const Solo = staged("Solo", (h) => ChatPage(h, { key: "page", props: { id: SOLO } }))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Solo, {})
			yield* page.click(HtmlLocator.role("button", { name: "Details" }))
			yield* page.click(HtmlLocator.role("button", { name: "Leave channel" }))
			yield* TestHost.settle
			const question = HtmlLocator.role("dialog", { name: "Leave solo?" })
			yield* page
				.expect(
					Locator.inside(
						question,
						Locator.text("You are the only one here. Archive the channel instead."),
					),
				)
				.toExist()
			yield* page.expect(Locator.text("You will need someone to add you back.")).toBeAbsent()
			yield* page
				.expect(Locator.inside(question, HtmlLocator.role("button", { name: "Leave" })))
				.toBeAbsent()
			yield* page.click(Locator.inside(question, HtmlLocator.role("button", { name: "Archive" })))
			yield* TestHost.settle
			yield* page.expect(question).toBeAbsent()
			assert.isTrue(board.channels.get(SOLO)?.archived ?? false)
			assert.isTrue(board.channels.mayRead(SOLO, BEA))
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("Leave, answered, takes Bea out of it and back to Chat: she reads none of it from then on", async () => {
		const { layer, board } = seeded()
		const Ours = staged("Ours", (h) => ChatPage(h, { key: "page", props: { id: OURS } }))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Ours, {})
			yield* page.click(HtmlLocator.role("button", { name: "Details" }))
			yield* page.click(HtmlLocator.role("button", { name: "Leave channel" }))
			yield* page.click(
				Locator.inside(
					HtmlLocator.role("dialog", { name: "Leave hiring?" }),
					HtmlLocator.role("button", { name: "Leave" }),
				),
			)
			yield* TestHost.settle
			assert.deepStrictEqual(board.channels.get(OURS)?.members, [SAM])
			assert.isFalse(board.channels.mayRead(OURS, BEA))
			assert.strictEqual((yield* Router.currentRoute(AppRoute))._tag, "Chat")
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("after Leave, Chat's sidebar beside the page no longer lists it", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Shell, {})
			yield* follow(`/chat/${OURS}`)
			const listed = Locator.inside(
				HtmlLocator.role("complementary", { name: "Sidebar" }),
				Locator.inside(channels, HtmlLocator.role("link")),
			)
			yield* page.expect(listed).toHaveCount(2)
			yield* page.click(HtmlLocator.role("button", { name: "Details" }))
			yield* page.click(HtmlLocator.role("button", { name: "Leave channel" }))
			yield* page.click(
				Locator.inside(
					HtmlLocator.role("dialog", { name: "Leave hiring?" }),
					HtmlLocator.role("button", { name: "Leave" }),
				),
			)
			yield* TestHost.settle
			assert.strictEqual((yield* Router.currentRoute(AppRoute))._tag, "Chat")
			yield* page.expect(listed).toHaveCount(1)
			yield* page.expect(Locator.text("hiring")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("one Bea is not in is not found: its words are nowhere on her page", async () => {
		const { layer } = seeded()
		const Theirs = staged("Theirs", (h) => ChatPage(h, { key: "page", props: { id: THEIRS } }))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Theirs, {})
			yield* page.expect(Locator.text("No channel like that")).toExist()
			yield* page.expect(Locator.text("Bea must not read this")).toBeAbsent()
			yield* page.expect(Locator.text("surprise-party")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("its header and its start line mark it with the sidebar's lock, not a #", async () => {
		const { layer } = seeded()
		const Ours = staged("Ours", (h) => ChatPage(h, { key: "page", props: { id: OURS } }))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Ours, {})
			const heading = HtmlLocator.role("heading", { name: /^Private\s*hiring$/u })
			yield* page.expect(heading).toExist()
			yield* page.expect(Locator.inside(heading, Locator.text("#"))).toBeAbsent()
			const start = Locator.text("This is the start of")
			yield* page
				.expect(Locator.inside(start, HtmlLocator.role("img", { name: "Private" })))
				.toExist()
			yield* page.expect(Locator.text("# hiring")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	// SEEN: Threads named a private channel's thread "# hiring" where the sidebar shows its lock
	it("Threads names a private channel's thread with its lock, as the sidebar does", async () => {
		const { layer, board } = seeded()
		board.messages.post(
			{ id: "t1", homeType: "channel", home: OURS, body: "Who do we hire?" },
			person(SAM, 4),
			"t1",
		)
		board.messages.post(
			{ id: "t2", homeType: "channel", home: OURS, body: "Ada", parent: "t1" },
			person(BEA, 5),
			"t2",
		)
		const TheThreads = staged("TheThreads", (h) => ThreadsPage(h, { key: "page", props: {} }))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheThreads, {})
			const thread = HtmlLocator.role("link", { name: /Who do we hire\?/u })
			yield* page.expect(thread).toExist()
			yield* page
				.expect(Locator.inside(thread, HtmlLocator.role("img", { name: "Private" })))
				.toExist()
			yield* page.expect(Locator.inside(thread, Locator.text("# hiring"))).toBeAbsent()
			yield* page.expect(Locator.inside(thread, Locator.text("hiring"))).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("an open channel's header and start line keep its #", async () => {
		const { layer } = seeded()
		const General = staged("General", (h) => ChatPage(h, { key: "page", props: { id: "c1" } }))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(General, {})
			const heading = HtmlLocator.role("heading", { name: /general$/u })
			yield* page.expect(Locator.inside(heading, Locator.text("#"))).toExist()
			yield* page.expect(Locator.text("This is the start of # general")).toExist()
			yield* page.expect(HtmlLocator.role("img", { name: "Private" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("an open channel's Details are as they were: a listener, and no members", async () => {
		const { layer } = seeded()
		const General = staged("General", (h) => ChatPage(h, { key: "page", props: { id: "c1" } }))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(General, {})
			yield* page.click(HtmlLocator.role("button", { name: "Details" }))
			yield* page.expect(HtmlLocator.label("Bot that answers here")).toExist()
			yield* page.expect(HtmlLocator.role("list", { name: "People in it" })).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "Leave channel" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})
