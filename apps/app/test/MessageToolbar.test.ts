import { MESSAGES_A_PAGE } from "@kira/board/Messages"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Router } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { ToastProvider } from "effect/ui/kit"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { NowProvider } from "../src/Now.ts"
import { ThreadPanel } from "../src/ThreadPanel.ts"
import { messageLinkPath } from "../src/routes.ts"
import { MESSAGE_MORE } from "../src/thread/MessageView.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// What a reader may do with a message sits in one toolbar: where a pointer hovers it floats over
// the message's top edge until wanted, so a thread reads as words. With no emoji yet the picker is
// in that toolbar too; once there are some, it follows their chips.

/** A thread on its page: a channel's messages, or the comments on a doc, a design or a whiteboard. */
const threadOn = (homeType: "channel" | "doc" | "issue", home: string, finds = false) =>
	Html.component({
		name: "ThreadOn",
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
										key: "thread",
										props: { homeType, home, archived: false, finds },
									}),
							}),
					}),
			}),
	})

const General = threadOn("channel", "c1")
const Comments = threadOn("doc", "doc_a")
const OnAnIssue = threadOn("issue", "issue_a")

const withResolved = (homeType: "doc" | "issue") =>
	world((board) => {
		const home = homeType === "doc" ? "doc_a" : "issue_a"
		const by = person(BEA, 2)
		if (homeType === "doc") {
			board.docs.create({ id: home, title: "Plan", text: "Plan" }, by, "doc")
		} else {
			board.issues.file({ id: home, title: "Plan" }, by, "issue")
		}
		for (const id of ["first", "second", "open"]) {
			board.messages.post({ id, homeType, home, body: id }, by, id)
			if (id === "first") {
				board.messages.post(
					{ id: "answer", homeType, home, body: "Reply", parent: id },
					by,
					"reply",
				)
			}
			if (id !== "open") {
				board.messages.edit(id, "resolved", false, true, by, `resolve-${id}`)
			}
		}
	})

const anchor = (id: string) => Locator.attr("id", `message-${id}`)

describe("a link to a resolved conversation", () => {
	it.each(["doc", "issue"] as const)(
		"lands on a reply and then another root in the same %s",
		async (kind) => {
			const { layer } = withResolved(kind)
			const path = kind === "doc" ? "/doc/doc_a" : "/issue/KIR-1"
			await Effect.gen(function* () {
				const router = yield* Router.Router
				yield* router.navigate(`${path}#message-answer`)
				const page = yield* HtmlPlay.make(kind === "doc" ? Comments : OnAnIssue, {})
				yield* page.expect(anchor("answer")).toExist()
				yield* page.expect(anchor("first")).toExist()
				yield* page.expect(anchor("second")).toBeAbsent()
				yield* page.expect(anchor("open")).toExist()
				yield* page.click(HtmlLocator.role("button", { name: "Hide resolved" }))
				yield* page.expect(anchor("answer")).toBeAbsent()
				yield* router.navigate(`${path}#message-second`)
				yield* TestHost.settle
				yield* page.expect(anchor("second")).toExist()
				yield* page.expect(anchor("answer")).toBeAbsent()
				yield* router.navigate(`${path}#message-open`)
				yield* TestHost.settle
				yield* page.expect(anchor("open")).toExist()
				yield* page.expect(anchor("second")).toBeAbsent()
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		},
	)

	it("honors the reader's filter and search until a new link arrives", async () => {
		const { layer } = withResolved("doc")
		await Effect.gen(function* () {
			const router = yield* Router.Router
			yield* router.navigate("/doc/doc_a#message-first")
			const page = yield* HtmlPlay.make(threadOn("doc", "doc_a", true), {})
			yield* page.expect(anchor("first")).toExist()
			yield* page.expect(anchor("open")).toBeAbsent()
			yield* page.click(HtmlLocator.role("radio", { name: "Open" }))
			yield* page.expect(anchor("first")).toBeAbsent()
			yield* page.type(HtmlLocator.label("Search comments"), "absent")
			yield* page.expect(anchor("open")).toBeAbsent()
			yield* router.navigate("/doc/doc_a#message-answer")
			yield* TestHost.settle
			yield* page.expect(anchor("answer")).toExist()
			yield* page.type(HtmlLocator.label("Search comments"), "second")
			yield* page.expect(anchor("answer")).toBeAbsent()
			yield* page.expect(anchor("second")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

const message = (author: string) => HtmlLocator.role("article", { name: `${author}'s message` })
const toolbar = (author: string) =>
	Locator.inside(message(author), HtmlLocator.role("toolbar", { name: "Message actions" }))

/** A message's own More, in its toolbar: what is not done every minute, such as starting a session. */
const more = (author: string) =>
	Locator.inside(toolbar(author), HtmlLocator.role("button", { name: MESSAGE_MORE }))

describe("a message's actions", () => {
	it("sit in one toolbar, the picker with them until the message has emoji, then after the chips", async () => {
		const { layer } = world((made) => {
			const bea = person(BEA, 2)
			made.channels.create({ id: "c1", title: "general" }, bea, "c1")
			made.messages.post({ id: "m1", homeType: "channel", home: "c1", body: "Lunch?" }, bea, "m1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(General, {})
			yield* page.expect(Locator.text("Lunch?")).toExist()
			yield* page.expect(toolbar("Bea")).toHaveCount(1)
			for (const name of ["Reply", "Edit"]) {
				yield* page
					.expect(Locator.inside(toolbar("Bea"), HtmlLocator.role("button", { name })))
					.toExist()
			}
			// retracting, like starting a Code session, waits behind the message's own More, last in the
			// toolbar: the row of actions is the same few words wide and never wraps in a narrow thread
			yield* page
				.expect(Locator.inside(toolbar("Bea"), HtmlLocator.role("button", { name: "Delete" })))
				.toBeAbsent()
			yield* page.expect(more("Bea")).toExist()
			yield* page.click(more("Bea"))
			yield* page.expect(HtmlLocator.role("menuitem", { name: /^Delete/u })).toHaveCount(1)
			// no emoji yet: the picker is an action like the others, with no row of its own
			yield* page
				.expect(
					Locator.inside(toolbar("Bea"), HtmlLocator.role("button", { name: "Add a reaction" })),
				)
				.toExist()
			yield* page.expect(HtmlLocator.role("group", { name: "Reactions" })).toBeAbsent()
			yield* page.click(
				Locator.inside(toolbar("Bea"), HtmlLocator.role("button", { name: "Add a reaction" })),
			)
			yield* page.click(HtmlLocator.role("button", { name: "+1" }))
			// with one, the chips show and the picker follows them, out of the toolbar
			const reactions = HtmlLocator.role("group", { name: "Reactions" })
			yield* page
				.expect(Locator.inside(reactions, HtmlLocator.role("button", { name: "Add a reaction" })))
				.toExist()
			yield* page
				.expect(
					Locator.inside(toolbar("Bea"), HtmlLocator.role("button", { name: "Add a reaction" })),
				)
				.toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN in a browser: the emoji picker opened over the message above and the More menu below
	// it; on the way there the pointer left the message, its bar hid and took no pointer, and the
	// popup in it, still drawn, took no click: no emoji could be picked, no session started. Focus
	// in a popup is not focus within the bar. While a popup of the bar is open, the bar stays.
	it("stay shown and pressable while a popup of the bar is open", async () => {
		const { layer } = world((made) => {
			const bea = person(BEA, 2)
			made.channels.create({ id: "c1", title: "general" }, bea, "c1")
			made.messages.post({ id: "m1", homeType: "channel", home: "c1", body: "Lunch?" }, bea, "m1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(General, {})
			yield* page.expect(Locator.text("Lunch?")).toExist()
			// both popups open inside the bar, so the bar's own rule reaches them
			yield* page.click(
				Locator.inside(toolbar("Bea"), HtmlLocator.role("button", { name: "Add a reaction" })),
			)
			yield* page
				.expect(Locator.inside(toolbar("Bea"), HtmlLocator.role("button", { name: "+1" })))
				.toExist()
			yield* page.click(more("Bea"))
			yield* page
				.expect(
					Locator.inside(
						toolbar("Bea"),
						HtmlLocator.role("menuitem", { name: /Start a session/u }),
					),
				)
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it.each(["open", "retracted"])(
		"show a resolved doc comment older than a page of %s comments",
		async (kind) => {
			const { layer } = world((board) => {
				board.docs.create({ id: "doc_a", title: "Plan", text: "Plan" }, person(BEA, 1), "doc")
				for (let i = 0; i <= MESSAGES_A_PAGE; i++) {
					const id = `comment${i}`
					const by = person(BEA, i + 2)
					board.messages.post(
						{ id, homeType: "doc", home: "doc_a", body: i === 0 ? "First question" : id },
						by,
						id,
					)
					if (i === 0 || kind === "retracted") {
						board.messages.edit(id, i === 0 ? "resolved" : "archived", false, true, by, `edit${i}`)
					}
				}
			})
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Comments, {})
				if (kind === "retracted") {
					yield* page.click(HtmlLocator.role("button", { name: "Show earlier comments" }))
				}
				yield* page.click(HtmlLocator.role("button", { name: "Show resolved (1)" }))
				yield* page.expect(Locator.text("First question")).toExist()
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		},
	)

	it("settle a comment on an issue, as on a doc: Resolve takes it out of the way, Show resolved brings it back", async () => {
		const { layer } = world((made) => {
			const bea = person(BEA, 2)
			made.issues.file({ id: "issue_a", title: "Plan" }, bea, "k1")
			made.messages.post(
				{ id: "m1", homeType: "issue", home: "issue_a", body: "Looks right" },
				bea,
				"m1",
			)
			made.channels.create({ id: "c1", title: "general" }, bea, "c1")
			made.messages.post({ id: "m2", homeType: "channel", home: "c1", body: "Lunch?" }, bea, "m2")
		})
		await Effect.gen(function* () {
			const resolve = Locator.inside(
				toolbar("Bea"),
				HtmlLocator.role("button", { name: "Resolve" }),
			)
			const issue = yield* HtmlPlay.make(OnAnIssue, {})
			yield* issue.expect(Locator.text("Looks right")).toExist()
			yield* issue.expect(resolve).toExist()
			yield* issue.click(resolve)
			yield* issue.expect(Locator.text("Looks right")).toBeAbsent()
			yield* issue.click(HtmlLocator.role("button", { name: "Show resolved (1)" }))
			yield* issue.expect(Locator.text("Looks right")).toExist()
			yield* issue
				.expect(Locator.inside(toolbar("Bea"), HtmlLocator.role("button", { name: "Reopen" })))
				.toExist()
			// a channel's message is talk, which is never settled
			const talk = yield* HtmlPlay.make(General, {})
			yield* talk.expect(Locator.text("Lunch?")).toExist()
			yield* talk.expect(resolve).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("offer a Code session on a message, and only the link on a comment about a page", async () => {
		const { layer } = world((made) => {
			const bea = person(BEA, 2)
			made.docs.create({ id: "doc_a", title: "Plan", text: "First words.\n" }, bea, "k1")
			made.messages.post(
				{ id: "m1", homeType: "doc", home: "doc_a", body: "Looks right" },
				bea,
				"m1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Comments, {})
			yield* page.expect(Locator.text("Looks right")).toExist()
			yield* page
				.expect(Locator.inside(toolbar("Bea"), HtmlLocator.role("button", { name: "Reply" })))
				.toExist()
			// a comment's More holds the link and no session: Start a session is for a message
			yield* page.click(more("Bea"))
			yield* page
				.expect(
					Locator.inside(toolbar("Bea"), HtmlLocator.role("menuitem", { name: /Copy link/u })),
				)
				.toExist()
			yield* page
				.expect(
					Locator.inside(
						toolbar("Bea"),
						HtmlLocator.role("menuitem", { name: /Start a session/u }),
					),
				)
				.toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN by the owner: pressing Edit on a message with reactions opened its editor and the emoji picker
	// over it. A message being edited does not draw its reactions row, so there is no picker to open.
	it("hides the reactions row, and with it the picker, while the message is edited", async () => {
		const { layer } = world((made) => {
			const bea = person(BEA, 2)
			made.channels.create({ id: "c1", title: "general" }, bea, "c1")
			made.messages.post({ id: "m1", homeType: "channel", home: "c1", body: "Lunch?" }, bea, "m1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(General, {})
			yield* page.expect(Locator.text("Lunch?")).toExist()
			// reacted: the chips, with the picker after them
			yield* page.click(
				Locator.inside(toolbar("Bea"), HtmlLocator.role("button", { name: "Add a reaction" })),
			)
			yield* page.click(HtmlLocator.role("button", { name: "+1" }))
			yield* page.expect(HtmlLocator.role("group", { name: "Reactions" })).toExist()
			yield* page.click(
				Locator.inside(toolbar("Bea"), HtmlLocator.role("button", { name: "Edit" })),
			)
			yield* page.expect(HtmlLocator.role("button", { name: "Save" })).toExist()
			yield* page.expect(HtmlLocator.role("group", { name: "Reactions" })).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "+1" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("offer a link to the message in their More", async () => {
		const { layer } = world((made) => {
			const bea = person(BEA, 2)
			made.channels.create({ id: "c1", title: "general" }, bea, "c1")
			made.messages.post({ id: "m1", homeType: "channel", home: "c1", body: "Lunch?" }, bea, "m1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(General, {})
			yield* page.expect(Locator.text("Lunch?")).toExist()
			yield* page.click(more("Bea"))
			const link = Locator.inside(
				toolbar("Bea"),
				HtmlLocator.role("menuitem", { name: /Copy link/u }),
			)
			yield* page.expect(link).toExist()
			yield* page.click(link)
			// the test host has no clipboard to write to, so pressing it only has to leave the thread
			// standing; the address it would copy is `messageLinkPath`, below
			yield* TestHost.settle
			yield* page.expect(Locator.text("Lunch?")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("marking a channel unread from a message", () => {
	it("is in a channel message's More, and the channel reads as new from that message", async () => {
		const { board, layer } = world((made) => {
			const bea = person(BEA, 2)
			made.people.invite("ada@example.com", bea)
			made.people.join("ada@example.com", "Ada", person("ada@example.com", 2))
			made.channels.create({ id: "c1", title: "general" }, bea, "c1")
			made.messages.post(
				{ id: "m1", homeType: "channel", home: "c1", body: "Lunch?" },
				person("ada@example.com", 5),
				"m1",
			)
			// Bea has read it all
			made.notices.seen("channel", "c1", person(BEA, 100))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(General, {})
			yield* page.expect(Locator.text("Lunch?")).toExist()
			assert.strictEqual(board.channels.list(BEA).find((c) => c.id === "c1")?.unread, 0)
			yield* page.click(more("Ada"))
			yield* page.click(
				Locator.inside(
					toolbar("Ada"),
					HtmlLocator.role("menuitem", { name: /Mark unread from here/u }),
				),
			)
			yield* TestHost.settle
			assert.strictEqual(board.channels.list(BEA).find((c) => c.id === "c1")?.unread, 1)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("pinning a message", () => {
	it("is in a channel message's More, and not in a comment's, and pins it to the channel", async () => {
		const { board, layer } = world((made) => {
			const bea = person(BEA, 2)
			made.channels.create({ id: "c1", title: "general" }, bea, "c1")
			made.messages.post({ id: "m1", homeType: "channel", home: "c1", body: "Lunch?" }, bea, "m1")
			made.docs.create({ id: "doc_a", title: "Plan", text: "First words.\n" }, bea, "k1")
			made.messages.post(
				{ id: "m2", homeType: "doc", home: "doc_a", body: "Looks right" },
				bea,
				"m2",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(General, {})
			yield* page.expect(Locator.text("Lunch?")).toExist()
			yield* page.click(more("Bea"))
			yield* page.click(
				Locator.inside(toolbar("Bea"), HtmlLocator.role("menuitem", { name: /Pin to channel/u })),
			)
			yield* TestHost.settle
			assert.deepStrictEqual(
				board.pins.list("c1", BEA).map((pin) => pin.message),
				["m1"],
			)
			// pinned, its menu offers to take it off
			yield* page.click(more("Bea"))
			yield* page
				.expect(Locator.inside(toolbar("Bea"), HtmlLocator.role("menuitem", { name: /Unpin/u })))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const comments = world((made) => {
			const bea = person(BEA, 2)
			made.docs.create({ id: "doc_a", title: "Plan", text: "First words.\n" }, bea, "k1")
			made.messages.post(
				{ id: "m2", homeType: "doc", home: "doc_a", body: "Looks right" },
				bea,
				"m2",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Comments, {})
			yield* page.expect(Locator.text("Looks right")).toExist()
			yield* page.click(more("Bea"))
			yield* page
				.expect(
					Locator.inside(toolbar("Bea"), HtmlLocator.role("menuitem", { name: /Pin to channel/u })),
				)
				.toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(comments.layer), Effect.runPromise)
	})
})

describe("a message an agent wrote", () => {
	const MAX = `agent_${"d".repeat(32)}`

	// SEEN 2026-12-19 (KIR-1305): the person an agent works for could not delete what it wrote, though
	// the board lets them take it down; editing its words stays with it
	it("can be deleted by the person it was written for, who cannot edit it", async () => {
		const { board, layer } = world((made) => {
			made.channels.create({ id: "c1", title: "general" }, person(BEA, 2), "c1")
			made.bots.connect(MAX, "Max", person(BEA, 3))
			made.messages.post(
				{ id: "m1", homeType: "channel", home: "c1", body: "Lunch is at noon." },
				made.bots.admit(BEA, MAX, "mcp", 4),
				"m1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(General, {})
			yield* page.expect(Locator.text("Lunch is at noon.")).toExist()
			yield* page
				.expect(Locator.inside(toolbar("Max"), HtmlLocator.role("button", { name: "Edit" })))
				.toBeAbsent()
			yield* page.click(more("Max"))
			yield* page.click(HtmlLocator.role("menuitem", { name: /^Delete/u }))
			yield* TestHost.settle
			// taken down: with no replies it goes from the channel
			yield* page.expect(Locator.text("Lunch is at noon.")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.isTrue(board.messages.thread("channel", "c1").find((m) => m.id === "m1")?.archived)
	})
})

describe("the link to a message", () => {
	it("lands on it in its channel, beside the thread it is in, and on another page where it is read", () => {
		assert.strictEqual(
			messageLinkPath("channel", "c1", "m1", "/issues/KIR-1"),
			"/chat/c1?thread=m1#message-m1",
		)
		assert.strictEqual(
			messageLinkPath("issue", "i1", "m1", "/issues/KIR-1?tab=activity"),
			"/issues/KIR-1?tab=activity#message-m1",
		)
		// a page that already holds a message's anchor is moved to this one
		assert.strictEqual(
			messageLinkPath("doc", "d", "m2", "/docs/d#message-m1"),
			"/docs/d#message-m2",
		)
	})
})
