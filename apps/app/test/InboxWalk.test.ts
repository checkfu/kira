import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Router } from "effect/ui"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { InboxNotices } from "../src/InboxNotices.ts"
import { NowProvider } from "../src/Now.ts"
import { onwardFrom } from "../src/ui/uicontext/components/Inbox.core.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN by a tester against the reference: with a notice open beside the inbox, j and k moved only
// the list's cursor, and the open notice stayed. There, the keys walk the notices: the next one
// opens in the open one's place, at the message behind it, and is read, as a click on it does.

const ADA = "ada@example.com"

const TheInbox = (open: string | null) =>
	Html.component({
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
								view: () => InboxNotices(h, { key: "inbox", props: { open } }),
							}),
					}),
			}),
	})

/** Ada names Bea on two issues: oldest first, "Sign-in page" then "Launch checklist". */
const seeded = () =>
	world((board) => {
		board.people.invite(ADA, person(BEA, 2))
		board.people.join(ADA, "Ada", person(ADA, 2))
		board.issues.file({ id: "c1", title: "Sign-in page" }, person(BEA, 2), "c1")
		board.issues.file({ id: "c2", title: "Launch checklist" }, person(BEA, 2), "c2")
		board.messages.post(
			{ id: "m1", homeType: "issue", home: "c1", body: `@${BEA} one` },
			person(ADA, 3),
			"m1",
		)
		board.messages.post(
			{ id: "m2", homeType: "issue", home: "c2", body: `@${BEA} two` },
			person(ADA, 4),
			"m2",
		)
	})

/** Where the router stands: its address and hash. */
const at = (router: Router.Router) => `${router.location().url}${router.location().hash}`

describe("j and k with a notice open", () => {
	it("open the next and the one before in its place, at its message, and read it", async () => {
		const { board, layer } = seeded()
		const id = (subject: string) =>
			String(board.notices.inbox(BEA).entries.find((entry) => entry.subject === subject)?.id)
		// the open one is the first, "Sign-in page": j from the page, outside the list, opens the next
		const down = await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox(id("c1")), {})
			yield* page.press("j")
			return at(yield* Effect.service(Router.Router))
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
		const read = board.notices.inbox(BEA).entries.find((e) => e.subject === "c2")?.state
		// "Launch checklist" open, the last row: k on its row opens "Sign-in page", the one before
		const up = await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox(id("c2")), {})
			yield* page.focus(HtmlLocator.role("link", { name: /Launch checklist/u }))
			yield* page.keydown(HtmlLocator.role("link", { name: /Launch checklist/u }), "k")
			return at(yield* Effect.service(Router.Router))
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
		const seen = { down, read, up }
		assert.match(seen.down, new RegExp(`/inbox/notice/${id("c2")}#message-m2$`, "u"))
		assert.strictEqual(seen.read, "read")
		assert.match(seen.up, new RegExp(`/inbox/notice/${id("c1")}#message-m1$`, "u"))
	})

	it.each(["click", "j", "Done"])(
		"keeps a notice dismissed on another device when opened by %s",
		async (action) => {
			const { board, layer } = seeded()
			const notices = board.notices.inbox(BEA).entries
			const open = notices.find((entry) => entry.subject === "c1")
			const next = notices.find((entry) => entry.subject === "c2")
			assert.isDefined(next)
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheInbox(String(open?.id)), {})
				yield* TestHost.settle
				board.notices.mark(next.id, "done", person(BEA, 9))
				if (action === "click") {
					yield* page.click(HtmlLocator.role("link", { name: /Launch checklist/u }))
				} else if (action === "Done") {
					yield* page.click(HtmlLocator.role("button", { name: "Done: Sign-in page" }))
				} else {
					yield* page.press("j")
				}
				yield* TestHost.settle
				assert.isFalse(board.notices.inbox(BEA).entries.some((entry) => entry.id === next.id))
			}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
		},
	)

	it("with none open, only move the cursor", async () => {
		const { layer } = seeded()
		const url = await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox(null), {})
			const router = yield* Effect.service(Router.Router)
			yield* TestHost.settle
			const before = router.location().url
			// oldest first: the first j lands on "Sign-in page", the next moves to "Launch checklist"
			yield* page.press("j")
			yield* page.keydown(HtmlLocator.role("link", { name: /Sign-in page/u }), "j")
			yield* page
				.expect(HtmlLocator.role("link", { name: /Launch checklist/u }))
				.toHaveAttribute("tabindex", "0")
			return { before, after: router.location().url }
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
		assert.strictEqual(url.after, url.before)
	})
})

const row = (id: string, read: boolean) => ({
	id,
	title: id,
	summary: "",
	href: "",
	at: "",
	read,
})

describe("done with the open notice", () => {
	// asked for by the owner: done is how an inbox is worked through, one after the other
	it("opens the next one that needs something in its place, and reads it; Undo opens the first again", async () => {
		const { board, layer } = seeded()
		const id = (subject: string) =>
			String(board.notices.inbox(BEA).entries.find((entry) => entry.subject === subject)?.id)
		const [launch, general] = [id("c2"), id("c1")]
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox(launch), {})
			const url = Effect.map(Effect.service(Router.Router), at)
			yield* page.click(HtmlLocator.role("button", { name: "Done: Launch checklist" }))
			assert.include(yield* url, `/inbox/notice/${general}`)
			assert.strictEqual(
				board.notices.inbox(BEA).entries.find((entry) => entry.subject === "c1")?.state,
				"read",
			)
			yield* page.keydown(HtmlLocator.role("list", { name: "Inbox" }), "z")
			assert.include(yield* url, `/inbox/notice/${launch}`)
			assert.isTrue(board.notices.inbox(BEA).entries.some((entry) => entry.subject === "c2"))
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	// KIR-666: on the open notice's own page, outside the list, e is done and z takes it back, as in the list
	it("takes e from the page too, opening the next, and z brings it back", async () => {
		const { board, layer } = seeded()
		const id = (subject: string) =>
			String(board.notices.inbox(BEA).entries.find((entry) => entry.subject === subject)?.id)
		const [launch, general] = [id("c2"), id("c1")]
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox(launch), {})
			const url = Effect.map(Effect.service(Router.Router), at)
			yield* page.press("e")
			assert.include(yield* url, `/inbox/notice/${general}`)
			assert.isFalse(board.notices.inbox(BEA).entries.some((entry) => entry.subject === "c2"))
			yield* page.press("z")
			assert.include(yield* url, `/inbox/notice/${launch}`)
			assert.isTrue(board.notices.inbox(BEA).entries.some((entry) => entry.subject === "c2"))
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	// nothing shows read state, so the walk goes in list order: the rows after, then the ones before
	it("goes down the list, and back up from its end, in the list's own order", () => {
		const rows = [row("waits", false), row("a", true), row("open", true), row("b", true)]
		assert.deepStrictEqual(onwardFrom(rows, "open"), ["b", "waits", "a"])
		assert.deepStrictEqual(onwardFrom(rows, "b"), ["waits", "a", "open"])
		assert.deepStrictEqual(onwardFrom([...rows, row("c", false)], "open")[0], "b")
	})

	it("goes to the list's own page when it was the last one", async () => {
		const { board, layer } = seeded()
		const open = board.notices.inbox(BEA).entries.find((entry) => entry.subject === "c2")
		for (const { id, subject } of board.notices.inbox(BEA).entries) {
			if (subject !== "c2") {
				board.notices.mark(id, "done", person(BEA, 9))
			}
		}
		const url = await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox(String(open?.id)), {})
			yield* page.click(HtmlLocator.role("button", { name: "Done: Launch checklist" }))
			return at(yield* Effect.service(Router.Router))
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
		assert.strictEqual(url, "/inbox")
		assert.isFalse(board.notices.inbox(BEA).entries.some((entry) => entry.subject === "c2"))
	})
})
