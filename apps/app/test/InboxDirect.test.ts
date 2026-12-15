import type { Board } from "@kira/board/Board"
import { person } from "@kira/board/Values"
import { Effect, Option, Schema } from "effect"
import { Router } from "effect/ui"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { ChatPage } from "../src/ChatPage.ts"
import { InboxSubject } from "../src/InboxSubject.ts"
import { NowProvider } from "../src/Now.ts"
import { AppRoute, noticeHref } from "../src/routes.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, world } from "./world.ts"

// SEEN: Sam wrote to Bea in their direct conversation, and Bea opened the notice from her inbox.
// She landed on the message's thread, the cursor in "Write a reply", so her answer went under
// Sam's message as a reply: Sam read "1 reply" and had to open a thread to see it. A direct
// conversation is one conversation: its notice opens the conversation, the cursor in its own
// field. A notice about a thread (a channel's mention, a reply in a thread) opens the thread.

const SAM = "sam@example.com"
const OURS = `channel_${"a".repeat(32)}`

/** Sam here, and the conversation Sam started with Bea. */
const withSam = (board: Board) => {
	board.people.invite(SAM, person(BEA, 1))
	board.people.join(SAM, "Sam", person(SAM, 1))
	board.channels.start({ id: OURS, with: [BEA] }, person(SAM, 3), "d1")
}

/** The address the reader is at, read as the app reads it. */
const routeAt = (at: string) => Option.getOrUndefined(AppRoute.parse(at))

/**
 * The two screens a notice goes through, drawn as the shell draws them for the address the
 * router is at: the notice open beside the inbox, then the channel's page with what its address
 * holds. The test follows a link by its own address.
 */
const Shell = Html.component({
	name: "TheShell",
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
	view: (h, model) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () =>
				NowProvider(h, {
					key: "now",
					view: () =>
						// one screen at a time, as the address says; each under its own toasts, as a
						// provider's view draws one page
						h.div.children(
							routeAt(model.at)?._tag === "InboxNotice" &&
								ToastProvider(h, {
									key: "toasts-inbox",
									props: {},
									view: () => {
										const route = routeAt(model.at)
										return route?._tag === "InboxNotice"
											? InboxSubject(h, {
													key: `inbox-subject:${route.params.notice}`,
													props: {
														notice: route.params.notice,
														shows: route.params.filter,
														site: "https://kira.test",
													},
												})
											: h.div
									},
								}),
							routeAt(model.at)?._tag === "Channel" &&
								ToastProvider(h, {
									key: "toasts-chat",
									props: {},
									view: () => {
										const route = routeAt(model.at)
										return route?._tag === "Channel"
											? ChatPage(h, {
													key: `chat:${route.params.id}`,
													props: { id: route.params.id, thread: route.search.thread ?? null },
												})
											: h.div
									},
								}),
						),
				}),
		}),
})

/** Goes where an address leads, as following a link does. */
const follow = (href: string) =>
	Effect.gen(function* () {
		const router = yield* Router.Router
		yield* router.navigate(href)
		yield* TestHost.settle
	})

/** What each composer on the page asks of its field, in the order drawn. */
const asks = Effect.gen(function* () {
	const { host } = yield* TestHost.TestHost
	return host
		.mounts()
		.filter((m) => m.mount.name === "Composer.FocusDraft")
		.map((m) => m.mount.args)
})

const onItsOwn = HtmlLocator.role("link", { name: "Open on its own" })
// a direct conversation's own field is named for who it writes to
const ownField = HtmlLocator.label("Message Sam")
const replyField = HtmlLocator.label("Write a reply")
const openThread = HtmlLocator.role("button", { name: "Close the thread" })

/** Bea's one notice, with what it is about. */
const noticeOf = (board: Board) => {
	const [notice] = board.notices.inbox(BEA).entries
	return {
		id: String(notice?.id),
		about: [notice?.subjectType, notice?.reason, notice?.message],
	}
}

describe("a notice about something said in chat, opened from the inbox", () => {
	it("a direct message's opens the conversation, the cursor in its own field, no thread open", async () => {
		const { board, layer } = world((board) => {
			withSam(board)
			board.messages.post(
				{ id: "m1", homeType: "channel", home: OURS, body: "Lunch at noon?" },
				person(SAM, 4),
				"m1",
			)
		})
		const notice = noticeOf(board)
		assert.deepStrictEqual(notice.about, ["channel", "direct", "m1"])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Shell, {})
			yield* follow(noticeHref("all", notice.id))
			const conversation = `/chat/${OURS}`
			yield* page.expect(onItsOwn).toHaveAttribute("href", conversation)
			// beside the inbox: the conversation itself, to answer in its own field, not a link to it
			yield* page.expect(HtmlLocator.role("link", { name: "Open Sam" })).toBeAbsent()
			yield* page.expect(Locator.text("Lunch at noon?")).toExist()
			yield* page.expect(ownField).toExist()
			yield* page.expect(replyField).toBeAbsent()
			yield* follow(conversation)
			const at = yield* Router.currentRoute(AppRoute)
			assert.deepStrictEqual(at._tag === "Channel" ? [at.params.id, at.search.thread] : at._tag, [
				OURS,
				undefined,
			])
			yield* page.expect(Locator.text("Lunch at noon?")).toExist()
			yield* page.expect(ownField).toExist()
			yield* page.expect(replyField).toBeAbsent()
			yield* page.expect(openThread).toBeAbsent()
			// the conversation's own field is the one asked to take the cursor
			assert.deepStrictEqual(yield* asks, [{ focus: true, fine: true }])
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("a reply in a direct conversation's thread opens that thread, where its words are", async () => {
		const { board, layer } = world((board) => {
			withSam(board)
			board.messages.post(
				{ id: "m1", homeType: "channel", home: OURS, body: "Lunch at noon?" },
				person(SAM, 4),
				"m1",
			)
			board.messages.post(
				{
					id: "m2",
					homeType: "channel",
					home: OURS,
					parent: "m1",
					body: "Or one, if later suits.",
				},
				person(SAM, 5),
				"m2",
			)
		})
		const notice = noticeOf(board)
		assert.deepStrictEqual(notice.about, ["channel", "direct", "m2"])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Shell, {})
			yield* follow(noticeHref("all", notice.id))
			const thread = `/chat/${OURS}?thread=m2#message-m2`
			yield* page.expect(onItsOwn).toHaveAttribute("href", thread)
			yield* follow(thread)
			yield* page.expect(openThread).toExist()
			yield* page.expect(replyField).toExist()
			// the conversation's own field stops asking; the reply's asks
			assert.deepStrictEqual(yield* asks, [{ focus: false }, { focus: true }])
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("a channel's mention opens the message's thread beside the channel, as before", async () => {
		const { board, layer } = world((board) => {
			withSam(board)
			board.channels.create({ id: "c1", title: "general" }, person(SAM, 2), "c1")
			board.messages.post(
				{ id: "m1", homeType: "channel", home: "c1", body: `@${BEA} can you look?` },
				person(SAM, 4),
				"m1",
			)
		})
		const notice = noticeOf(board)
		assert.deepStrictEqual(notice.about, ["channel", "mention", "m1"])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Shell, {})
			yield* follow(noticeHref("all", notice.id))
			const thread = "/chat/c1?thread=m1#message-m1"
			yield* page.expect(onItsOwn).toHaveAttribute("href", thread)
			// beside the inbox: the message in its thread, to answer there, not a link to it
			yield* page.expect(HtmlLocator.role("link", { name: "Open general" })).toBeAbsent()
			yield* page.expect(Locator.text("can you look?", { exact: false })).toExist()
			yield* page.expect(replyField).toExist()
			yield* follow(thread)
			const at = yield* Router.currentRoute(AppRoute)
			assert.deepStrictEqual(at._tag === "Channel" ? [at.params.id, at.search.thread] : at._tag, [
				"c1",
				"m1",
			])
			yield* page.expect(openThread).toExist()
			yield* page.expect(replyField).toExist()
			assert.deepStrictEqual(yield* asks, [{ focus: false }, { focus: true }])
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("a reply in a channel's thread opens that thread, as before", async () => {
		const { board, layer } = world((board) => {
			withSam(board)
			board.channels.create({ id: "c1", title: "general" }, person(BEA, 2), "c1")
			board.messages.post(
				{ id: "m1", homeType: "channel", home: "c1", body: "Who has the keys?" },
				person(BEA, 4),
				"m1",
			)
			board.messages.post(
				{ id: "m2", homeType: "channel", home: "c1", parent: "m1", body: "I do." },
				person(SAM, 5),
				"m2",
			)
		})
		const notice = noticeOf(board)
		assert.deepStrictEqual(notice.about, ["channel", "reply", "m2"])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Shell, {})
			yield* follow(noticeHref("all", notice.id))
			yield* page.expect(onItsOwn).toHaveAttribute("href", "/chat/c1?thread=m2#message-m2")
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})
