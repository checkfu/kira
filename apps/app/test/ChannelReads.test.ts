import { person } from "@kira/board/Values"
import { Deferred, Effect, Layer, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { ChannelPages } from "../src/Kira.ts"
import { NowProvider } from "../src/Now.ts"
import { asksFor, channelRead, startOf } from "../src/thread/ChannelRead.ts"
import { ThreadPanel } from "../src/ThreadPanel.ts"
import { ObserveViewport } from "../src/ui/uicontext/components/ConversationViewport.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// KIR-638. A channel opens where its reader left off, on one page each way, and reads on as they
// scroll. The host records the scroller's watch instead of running it, so a test says what it saw.

const ADA = "ada@example.com"

/** 200 messages, Ada's unless named as mine, said at 1001, 1002 …; the tenth has two replies. */
const seeded = (mine: ReadonlyArray<number> = []) =>
	world((board) => {
		const bea = person(BEA, 2)
		board.people.invite(ADA, bea)
		board.people.join(ADA, "Ada", person(ADA, 2))
		board.channels.create({ id: "c1", title: "general" }, bea, "c1")
		const say = (id: string, body: string, at: number, parent: string | null = null, by = ADA) =>
			board.messages.post(
				{ id, homeType: "channel", home: "c1", body, parent },
				person(by, at),
				`said-${id}`,
			)
		for (let n = 1; n <= 200; n++) {
			say(`m${n}`, `Message ${n}`, 1000 + n, null, mine.includes(n) ? BEA : ADA)
		}
		say("r1", "First reply", 1300, "m10")
		say("r2", "Second reply", 1301, "m10", BEA)
	})

/** The channel as its page draws it, `since` the reader last looked; a press opens a message's thread. */
const stage = (given: { readonly since: number | null; readonly thread: string | null }) =>
	Html.component({
		name: "Stage",
		model: Schema.Struct({ thread: Schema.NullOr(Schema.String) }),
		message: Schema.Union([StageMessage, Schema.Struct({ open: Schema.String })]),
	}).make({
		init: () => ({ thread: given.thread }),
		update: ($, message) => ("open" in message ? $.evolve({ thread: message.open }) : $.model),
		view: (h, { thread }) =>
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
										...["m10", "m30", "m195"].map((id) =>
											h.button
												.key(id)
												.attrs({ type: "button" })
												.on("click", { open: id })
												.children(`Go to ${id}`),
										),
										ThreadPanel(h, {
											key: "thread",
											props: {
												homeType: "channel",
												home: "c1",
												archived: false,
												since: given.since,
												start: startOf({
													thread: given.thread,
													seenAt: given.since,
													unread: given.since === null ? 0 : 1200 - given.since,
												}),
												thread,
											},
										}),
									),
							}),
					}),
			}),
	})

/** What each scroller is given now: the channel's, then the open thread's. */
const scrollers = Effect.gen(function* () {
	const { host } = yield* TestHost.TestHost
	return host
		.mounts()
		.filter((each) => each.mount.name === "ConversationViewport.Observe")
		.map((each) => each.mount.args)
})
const scroller = Effect.map(scrollers, (all) => all[0])

/** The channel's own list, the open thread beside it left out. */
const LIST = HtmlLocator.role("region", { name: "Messages in the channel" })
const said = (n: number) => Locator.text(`Message ${n}`, { exact: true }).pipe(Locator.inside(LIST))

describe("what is left to read of a channel", () => {
	const page = {
		items: [],
		pages: [],
		more: { _tag: "Available" as const },
	}
	it("is asked for neither way until both have an answer", () => {
		const read = channelRead(
			{ _tag: "Seen", at: 1 },
			AsyncResult.success(page),
			AsyncResult.initial(true),
		)
		assert.deepStrictEqual(
			[read.settled, asksFor(read.older), asksFor(read.newer)],
			[false, false, false],
		)
	})

	it("is the older way alone from the newest", () => {
		const read = channelRead(
			{ _tag: "Newest" },
			AsyncResult.success(page),
			AsyncResult.initial(false),
		)
		assert.deepStrictEqual([read.settled, read.older, read.newer], [true, "Available", "End"])
	})
})

describe("a channel whose messages are on their way", () => {
	// SEEN: an empty box with only "Jump to latest" in it, for eight seconds
	it("shows a placeholder, and nothing to jump to, until they are drawn", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const answer = yield* Deferred.make<void>()
			const slow = ChannelPages.toLayer(
				Effect.succeed(() => Effect.as(Deferred.await(answer), { messages: [], next: null })),
			)
			yield* Effect.gen(function* () {
				const page = yield* HtmlPlay.make(stage({ since: 1120, thread: null }), {})
				const placeholder = Locator.text("Loading the messages", { exact: true })
				yield* page.expect(placeholder).toExist()
				yield* page.expect(HtmlLocator.role("button", { name: "Jump to latest" })).toBeAbsent()
				yield* Deferred.succeed(answer, undefined)
				yield* page.expect(Locator.text("Nobody has written here yet.")).toExist()
				yield* page.expect(placeholder).toBeAbsent()
			}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, slow)))
		}).pipe(Effect.runPromise)
	})
})

describe("a channel with more messages than a page", () => {
	it("opens on the newest, and reads older ones as its reader nears the top", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage({ since: null, thread: null }), {})
			yield* page.expect(said(200)).toExist()
			yield* page.expect(said(151)).toExist()
			yield* page.expect(said(150)).toBeAbsent()
			yield* page.mounted(ObserveViewport, { _tag: "ReachedTop" })
			yield* page.expect(said(150)).toExist()
			yield* page.expect(said(101)).toExist()
			yield* page.expect(said(100)).toBeAbsent()
			yield* page.expect(said(200)).toExist()
			// back at the newest, only its page is held, and the older ones are there to read in again
			yield* page.mounted(ObserveViewport, { _tag: "FollowingChanged", following: true })
			yield* page.expect(said(150)).toBeAbsent()
			yield* page.expect(said(200)).toExist()
			yield* page.mounted(ObserveViewport, { _tag: "ReachedTop" })
			yield* page.expect(said(150)).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("opens at the unread line with a page each side, and reads on to the newest", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage({ since: 1120, thread: null }), {})
			yield* page.expect(HtmlLocator.role("separator", { name: "New messages" })).toExist()
			yield* page.expect(said(71)).toExist()
			yield* page.expect(said(70)).toBeAbsent()
			yield* page.expect(said(170)).toExist()
			yield* page.expect(said(171)).toBeAbsent()
			assert.include(yield* scroller, { unread: "unread-line", unfinished: true })
			yield* page.mounted(ObserveViewport, { _tag: "UnreadAboveChanged", above: true })
			yield* page.expect(Locator.text("50+ new messages")).toExist()
			yield* page.mounted(ObserveViewport, { _tag: "ReachedBottom" })
			yield* page.expect(said(200)).toExist()
			yield* page.expect(Locator.text("80 new messages")).toExist()
			assert.include(yield* scroller, { unfinished: false })
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("opens around an old message a link names, and Jump to latest leaves it for the newest", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage({ since: 1200, thread: "r1" }), {})
			yield* page.expect(said(10)).toExist()
			yield* page.expect(said(1)).toExist()
			yield* page.expect(said(59)).toExist()
			yield* page.expect(said(60)).toBeAbsent()
			// a reply's link: the list opens at the message its thread begins with
			assert.include(yield* scroller, { openAt: "message-m10", unfinished: true })
			yield* page.expect(Locator.text("Second reply")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Jump to latest" }))
			yield* page.expect(said(200)).toExist()
			yield* page.expect(said(10)).toBeAbsent()
			// and the thread stays open beside it
			yield* page.expect(Locator.text("Second reply")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("goes to an old message a link names while it is open, and stays put for one it shows", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage({ since: 1200, thread: null }), {})
			yield* page.click(HtmlLocator.role("button", { name: "Go to m195" }))
			yield* page.expect(said(200)).toExist()
			assert.include(yield* scroller, { openAt: undefined })
			yield* page.click(HtmlLocator.role("button", { name: "Go to m10" }))
			yield* page.expect(said(10)).toExist()
			yield* page.expect(said(200)).toBeAbsent()
			assert.include(yield* scroller, { openAt: "message-m10" })
			// another thread opened from the list it shows: the list is not taken anywhere
			yield* page.click(HtmlLocator.role("button", { name: "Go to m30" }))
			yield* page.expect(said(10)).toExist()
			assert.include(yield* scroller, { openAt: undefined })
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("a reply sent in an open thread is followed there, and the channel stays where it was", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage({ since: null, thread: "m10" }), {})
			yield* page.expect(said(10)).toExist()
			yield* page.expect(Locator.text("Second reply")).toExist()
			const [channel, thread] = yield* scrollers
			assert.include(channel, { openAt: "message-m10", unfinished: true, latest: undefined })
			// it opens at its newest, as a channel does
			assert.include(thread, { openAt: undefined, unfinished: false, latest: undefined })
			const box = Locator.inside(HtmlLocator.label("Write a reply"), Locator.tag("textarea"))
			yield* page.type(box, "My own reply")
			yield* page.keydown(box, "Enter")
			yield* page.expect(Locator.text("My own reply")).toExist()
			const [still, followed] = yield* scrollers
			assert.include(followed, { latest: "1" })
			assert.deepStrictEqual(still, channel)
			yield* page.expect(said(10)).toExist()
		}).pipe(Effect.scoped, Effect.provide(seeded().layer), Effect.runPromise)
	})

	it("a link to one reply opens its thread at that reply", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage({ since: null, thread: "r1" }), {})
			yield* page.expect(Locator.text("First reply")).toExist()
			assert.include((yield* scrollers)[1], { openAt: "message-r1" })
		}).pipe(Effect.scoped, Effect.provide(seeded().layer), Effect.runPromise)
	})

	it.each(["channel", "thread"])(
		"edits my latest message in the %s after jumping to the latest page",
		async (where) => {
			const { board, layer } = seeded([10, 200])
			board.messages.post(
				{
					id: "r3",
					homeType: "channel",
					home: "c1",
					parent: "m10",
					body: "Third reply",
					alsoInChannel: true,
				},
				person(BEA, 1302),
				"said-r3",
			)
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(stage({ since: null, thread: "r1" }), {})
				yield* page.expect(said(10)).toExist()
				yield* page.click(HtmlLocator.role("button", { name: "Jump to latest" }))
				yield* page.expect(said(10)).toBeAbsent()
				yield* page.expect(said(200)).toExist()
				const thread = where === "thread"
				const box = HtmlLocator.role("combobox", {
					name: thread ? "Write a reply" : "Message the channel",
				})
				yield* page.keydown(box, "ArrowUp")
				const pane = HtmlLocator.role("region", { name: `Messages in the ${where}` })
				const edit = Locator.inside(pane, HtmlLocator.label("Message"))
				yield* page.expect(edit).toHaveValue(thread ? "Third reply" : "Message 200")
				yield* page.type(edit, "Corrected")
				yield* page.keydown(edit, "Enter")
				assert.strictEqual(board.messages.get(thread ? "r3" : "m200")?.body, "Corrected")
				assert.strictEqual(
					board.messages.get(thread ? "r2" : "m10")?.body,
					thread ? "Second reply" : "Message 10",
				)
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		},
	)

	it.each([210, 275])("keeps the editor as the latest page moves to message %i", async (latest) => {
		const { board, layer, nudge } = seeded([159, 160])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage({ since: null, thread: null }), {})
			yield* page.expect(said(160)).toExist()
			yield* page.mounted(ObserveViewport, { _tag: "FollowingChanged", following: false })
			yield* page.keydown(HtmlLocator.role("combobox", { name: "Message the channel" }), "ArrowUp")
			const edit = HtmlLocator.label("Message")
			yield* page.type(edit, "Still writing")
			yield* page.expect(said(150)).toBeAbsent()
			const before = page.root.get(edit)
			for (let n = 201; n <= latest; n++) {
				board.messages.post(
					{ id: `m${n}`, homeType: "channel", home: "c1", body: `Message ${n}` },
					person(ADA, 1300 + n),
					`said-${n}`,
				)
			}
			yield* nudge("c1")
			yield* TestHost.settle
			yield* page.expect(said(latest)).toExist()
			yield* page.expect(said(latest - 51)).toBeAbsent()
			yield* page.expect(edit).toHaveValue("Still writing")
			assert.isTrue(page.root.get(edit) === before)
			const earlier = HtmlLocator.role("button", { name: "Load earlier messages" })
			yield* page.click(earlier)
			if (latest === 275) {
				yield* page.click(earlier)
			}
			yield* page.expect(said(159)).toExist()
			yield* page.expect(earlier).toBeAbsent()
			yield* page.mounted(ObserveViewport, { _tag: "FollowingChanged", following: true })
			yield* page.expect(edit).toHaveValue("Still writing")
			assert.isTrue(page.root.get(edit) === before)
			yield* page.type(edit, "Finished")
			yield* page.keydown(edit, "Enter")
			assert.strictEqual(board.messages.get("m160")?.body, "Finished")
			yield* page.expect(Locator.text("Finished")).toBeAbsent()
			yield* page.mounted(ObserveViewport, { _tag: "FollowingChanged", following: false })
			yield* page.mounted(ObserveViewport, { _tag: "ReachedTop" })
			if (latest === 275) {
				yield* page.mounted(ObserveViewport, { _tag: "ReachedTop" })
			}
			yield* page.expect(Locator.text("Finished")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says what a message's thread holds without reading it", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage({ since: 1005, thread: null }), {})
			yield* page
				.expect(HtmlLocator.role("button", { name: "2 replies to Ada's message" }))
				.toExist()
			yield* page.expect(Locator.text("First reply")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
