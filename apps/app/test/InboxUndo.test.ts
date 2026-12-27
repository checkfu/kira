import { person } from "@kira/board/Values"
import { Deferred, Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Router, UiRpc } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { InboxNotices } from "../src/InboxNotices.ts"
import { InboxOf, MarkNotice } from "../src/Kira.ts"
import { UNREACHED } from "../src/kira/Client.ts"
import { NowProvider } from "../src/Now.ts"
import { UndoKey } from "../src/UndoKey.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN on a phone: Done on every row. One tap took a notice out of the list, and nothing offered
// it back: no bar, and nothing lists a done notice.
// SEEN by the owner: the offer, a bar at the foot of the list, stayed there and took its own strip of
// space. It is the kit's toast now, six seconds, held while the pointer or focus is on it; z still
// takes the last Done back after it has gone.

const TheInbox = Html.component({
	name: "TheInbox",
	props: Schema.Struct({ open: Schema.optional(Schema.String) }),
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
						Toaster(h, {
							children: [InboxNotices(h, { key: "inbox", props: { open: h.props.open ?? null } })],
						}),
				}),
		}),
})

const ADA = "ada@example.com"

/** Bea's inbox with a mention on each of two issues: "Sign-in page" first made, "Launch checklist" after. */
const twoNotices = () =>
	world((board) => {
		const bea = person(BEA, 2)
		board.people.invite(ADA, bea)
		board.people.join(ADA, "Ada", person(ADA, 2))
		board.issues.file({ id: "t1", title: "Sign-in page" }, bea, "k-t1")
		board.issues.file({ id: "t2", title: "Launch checklist" }, bea, "k-t2")
		board.messages.post(
			{ id: "m1", homeType: "issue", home: "t1", body: `@${BEA} one` },
			person(ADA, 3),
			"m1",
		)
		board.messages.post(
			{ id: "m2", homeType: "issue", home: "t2", body: `@${BEA} two` },
			person(ADA, 4),
			"m2",
		)
	})

type Board = ReturnType<typeof twoNotices>["board"]
/** Each of Bea's notices that is not done, by its subject's title: what her list shows. */
const listed = (board: Board) =>
	Object.fromEntries(board.notices.inbox(BEA).entries.map((entry) => [entry.title, entry.state]))

const offline = new UiRpc.UiRpcError({ kind: "TransportError" })
const interruptMark = (
	board: Board,
	at: number,
	wait: Effect.Effect<void, UiRpc.UiRpcError> = Effect.fail(offline),
) => {
	let calls = 0
	return MarkNotice.toLayer(
		Effect.succeed(({ id, state }) =>
			Effect.gen(function* () {
				calls += 1
				if (calls === at) {
					yield* wait
				}
				board.notices.mark(id, state, person(BEA, 5))
				yield* InboxOf.invalidate()
			}),
		),
	)
}

/** The Done button of a row, named for its row. */
const doneOn = (title: string) => HtmlLocator.role("button", { name: `Done: ${title}` })
const undo = HtmlLocator.role("button", { name: "Undo" })
/** A toast on its way out: the kit marks it as it closes, and takes it from the page when it has faded. */
const leaving = Locator.make("a notice on its way out", (root) =>
	Locator.elements(root).filter((node) => node.attrs?.["data-ending-style"] !== undefined),
)

describe("a notice marked done", () => {
	it("is offered back by a notice that names it, and Undo brings it back unread as it was", async () => {
		const { board, layer } = twoNotices()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox, {})
			yield* page.expect(undo).toBeAbsent()
			yield* page.click(doneOn("Sign-in page"))
			assert.deepStrictEqual(listed(board), { "Launch checklist": "unread" })
			yield* page.expect(Locator.text("Done: Sign-in page")).toExist()
			yield* page.click(undo)
			assert.deepStrictEqual(listed(board), {
				"Sign-in page": "unread",
				"Launch checklist": "unread",
			})
			// taken back, its notice goes with it
			yield* page.expect(leaving).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it.each([1, 2])("offers Undo only for successful dismissals when Done %i fails", async (at) => {
		const { board, layer } = twoNotices()
		const open = String(board.notices.inbox(BEA).entries.find((row) => row.subject === "t2")?.id)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox, { open })
			const router = yield* Effect.service(Router.Router)
			const before = router.location().url
			if (at === 2) {
				yield* page.click(doneOn("Sign-in page"))
			}
			yield* page.click(doneOn("Launch checklist"))
			yield* page.expect(Locator.text(UNREACHED)).toExist()
			assert.strictEqual(router.location().url, before)
			yield* page.expect(doneOn("Launch checklist")).toExist()
			yield* page.expect(Locator.text("Done: Launch checklist")).toBeAbsent()
			if (at === 1) {
				yield* page.expect(undo).toBeAbsent()
			} else {
				yield* page.click(undo)
			}
			assert.deepStrictEqual(listed(board), {
				"Sign-in page": "unread",
				"Launch checklist": "unread",
			})
		}).pipe(
			Effect.scoped,
			Effect.provide([withOutside(layer), interruptMark(board, at)]),
			Effect.runPromise,
		)
	})

	it.each(["succeeds", "fails"])(
		"keeps the newer Done if the first one %s late",
		async (outcome) => {
			const { board, layer } = twoNotices()
			const held = Deferred.makeUnsafe<void, UiRpc.UiRpcError>()
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheInbox, {})
				yield* page.click(doneOn("Sign-in page"))
				yield* page.expect(undo).toBeAbsent()
				yield* page.click(doneOn("Launch checklist"))
				if (outcome === "succeeds") {
					yield* Deferred.succeed(held, undefined)
				} else {
					yield* Deferred.fail(held, offline)
				}
				yield* TestHost.settle
				assert.notProperty(listed(board), "Launch checklist")
				yield* page.click(undo)
				assert.strictEqual(listed(board)["Launch checklist"], "unread")
				assert.strictEqual(
					listed(board)["Sign-in page"],
					outcome === "succeeds" ? undefined : "unread",
				)
			}).pipe(
				Effect.scoped,
				Effect.provide([layer, interruptMark(board, 1, Deferred.await(held))]),
				Effect.runPromise,
			)
		},
	)

	it.each(["button", "key"])(
		"can be restored with the %s after Undo lost its connection",
		async (by) => {
			const { board, layer } = twoNotices()
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheInbox, {})
				yield* page.click(doneOn("Sign-in page"))
				yield* page.click(undo)
				yield* page.expect(Locator.text(UNREACHED)).toExist()
				assert.deepStrictEqual(listed(board), { "Launch checklist": "unread" })
				if (by === "button") {
					yield* page.click(undo)
				} else {
					yield* page.keydown(HtmlLocator.role("list", { name: "Inbox" }), "z")
				}
				assert.deepStrictEqual(listed(board), {
					"Sign-in page": "unread",
					"Launch checklist": "unread",
				})
			}).pipe(
				Effect.scoped,
				Effect.provide([withOutside(layer), interruptMark(board, 2)]),
				Effect.runPromise,
			)
		},
	)

	it.each(["before", "after"])("ignores an earlier failure %s a newer Undo", async (when) => {
		const { board, layer } = twoNotices()
		const held = Deferred.makeUnsafe<void, UiRpc.UiRpcError>()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox, {})
			yield* page.click(doneOn("Sign-in page"))
			yield* page.click(undo)
			yield* page.click(doneOn("Launch checklist"))
			if (when === "after") {
				yield* page.click(undo)
			}
			yield* Deferred.fail(held, offline)
			yield* TestHost.settle
			yield* page.expect(Locator.text(UNREACHED)).toExist()
			if (when === "before") {
				yield* page.click(undo)
			} else {
				yield* page.keydown(HtmlLocator.role("list", { name: "Inbox" }), "z")
			}
			assert.deepStrictEqual(listed(board), { "Launch checklist": "unread" })
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, interruptMark(board, 2, Deferred.await(held))]),
			Effect.runPromise,
		)
	})

	it("comes back read when it had been read", async () => {
		const { board, layer } = twoNotices()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox, {})
			// opened, the notice is read; done and taken back, it comes back as it was
			yield* page.click(HtmlLocator.role("link", { name: /Sign-in page/u }))
			yield* page.click(doneOn("Sign-in page"))
			yield* page.click(undo)
			assert.deepStrictEqual(listed(board), {
				"Sign-in page": "read",
				"Launch checklist": "unread",
			})
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("offers back the last one only: a second Done replaces the first", async () => {
		const { board, layer } = twoNotices()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox, {})
			yield* page.click(doneOn("Sign-in page"))
			yield* page.click(doneOn("Launch checklist"))
			assert.deepStrictEqual(listed(board), {})
			yield* page.expect(Locator.text("Done: Launch checklist")).toExist()
			yield* page.expect(Locator.text("Done: Sign-in page")).toBeAbsent()
			yield* page.click(undo)
			assert.deepStrictEqual(listed(board), { "Launch checklist": "unread" })
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	// SEEN (KIR-1200): after e, ⌘Z said "Couldn't undo. Nothing of yours to undo here." beside the toast's Undo
	it("comes back by ⌘Z too, and the workspace's undo says nothing", async () => {
		const { board, layer } = twoNotices()
		const WithUndo = Html.component({
			name: "WithUndo",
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
								Toaster(h, {
									children: [
										InboxNotices(h, { key: "inbox", props: { open: null } }),
										UndoKey(h, { key: "undo", props: { inside: null } }),
									],
								}),
						}),
				}),
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(WithUndo, {})
			yield* page.click(doneOn("Sign-in page"))
			yield* page.press("z", { meta: true })
			assert.deepStrictEqual(listed(board), {
				"Sign-in page": "unread",
				"Launch checklist": "unread",
			})
			yield* page.expect(Locator.text("Couldn't undo", { exact: false })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("comes back by the Z key too", async () => {
		const { board, layer } = twoNotices()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox, {})
			yield* page.click(doneOn("Sign-in page"))
			yield* page.keydown(HtmlLocator.role("list", { name: "Inbox" }), "z")
			assert.deepStrictEqual(listed(board), {
				"Sign-in page": "unread",
				"Launch checklist": "unread",
			})
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("leaves after six seconds, the list never giving up space for it, and z still takes it back", async () => {
		const { board, layer } = twoNotices()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox, {})
			yield* page.click(doneOn("Sign-in page"))
			yield* page.expect(Locator.text("Done: Sign-in page")).toExist()
			yield* TestClock.adjust("3 seconds")
			yield* TestHost.settle
			yield* page.expect(leaving).toBeAbsent()
			yield* TestClock.adjust("4 seconds")
			yield* TestHost.settle
			yield* page.expect(leaving).toExist()
			// gone from the screen, not from reach
			yield* page.keydown(HtmlLocator.role("list", { name: "Inbox" }), "z")
			assert.deepStrictEqual(listed(board), {
				"Sign-in page": "unread",
				"Launch checklist": "unread",
			})
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), TestClock.layer())),
			Effect.runPromise,
		)
	})

	it("starts the time again with each Done, and a taken-back one leaves with it", async () => {
		const { layer } = twoNotices()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox, {})
			yield* page.click(doneOn("Sign-in page"))
			yield* TestHost.settle
			yield* TestClock.adjust("4 seconds")
			yield* page.click(doneOn("Launch checklist"))
			yield* TestHost.settle
			yield* TestClock.adjust("4 seconds")
			yield* TestHost.settle
			// eight seconds after the first, four after the second: the second's words are still up
			yield* page.expect(Locator.text("Done: Launch checklist")).toExist()
			yield* page.expect(Locator.text("Done: Sign-in page")).toBeAbsent()
			yield* page.expect(leaving).toBeAbsent()
			yield* page.click(undo)
			yield* page.expect(leaving).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(withOutside(layer), TestClock.layer())),
			Effect.runPromise,
		)
	})
})
