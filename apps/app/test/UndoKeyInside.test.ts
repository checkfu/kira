import { refusal } from "@kira/board/Refused"
import { person } from "@kira/board/Values"
import { Clock, Deferred, Effect, Layer, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlPlay } from "effect/ui/html/testing"
import { Locator, Story, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { redoToast, UndoChange, UndoLastChange, undoToast } from "../src/Kira.ts"
import { UndoKey, undoInside } from "../src/UndoKey.ts"
import { AppRoute } from "../src/routes.ts"
import { showToast, Toaster, ToastProvider } from "../src/ui/uicontext/components/Toast.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, world } from "./world.ts"

// KIR-532: ⌘Z on a doc's page, outside its text, took back whatever the person changed last
// anywhere, as in another tab. Inside a doc it keeps to that doc.

const Page = Html.component({
	name: "UndoKeyInside",
	props: UndoKey.definition.props,
	model: Schema.Struct({}),
	message: Schema.TaggedStruct("Idle", {}),
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () =>
				// the app's toaster, so a toast's words are on the page
				Toaster(h, {
					children: [UndoKey(h, { key: "undo-key", props: { inside: h.props.inside } })],
				}),
		}),
})

describe("the workspace's undo key on a doc's page", () => {
	const seeded = () =>
		world((board) => {
			board.docs.create({ id: "d", title: "Launch plan" }, person(BEA, 2), "k1")
			board.issues.file({ id: "a", title: "Ship it" }, person(BEA, 3), "k2")
		})
	const changed = Effect.fn(function* (board: ReturnType<typeof world>["board"]) {
		const now = yield* Clock.currentTimeMillis
		board.docs.edit("d", "title", "Launch plan", "Launch notes", person(BEA, now), "k-doc")
		board.issues.edit("a", "title", "Ship it", "Ship it now", person(BEA, now), "k-issue")
	})

	it("takes back the doc's own change, leaves the later one elsewhere, then says nothing is left", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, { inside: { type: "doc", id: "d" } })
			yield* changed(board)
			yield* page.press("z", { code: "KeyZ", meta: true })
			yield* page.expect(Locator.text("Undone")).toExist()
			assert.strictEqual(board.docs.get("d")?.title, "Launch plan")
			yield* page.press("z", { code: "KeyZ", meta: true })
			yield* page.expect(Locator.text("Nothing of yours to undo here.")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(board.issues.get("a")?.title, "Ship it now")
		assert.strictEqual(board.docs.get("d")?.archived, false)
	})

	it("takes back the latest change of all on any other page, and names what it put back (KIR-1208)", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, { inside: null })
			yield* changed(board)
			yield* page.press("z", { code: "KeyZ", meta: true })
			yield* page.expect(Locator.text("Undone")).toExist()
			const key = `KIR-${board.issues.get("a")?.number}`
			yield* page
				.expect(Locator.text(`Put back your title change on ${key}.`, { exact: false }))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(board.issues.get("a")?.title, "Ship it")
		assert.strictEqual(board.docs.get("d")?.title, "Launch notes")
	})

	// SEEN: ⌘⇧Z on an issue took back one more change instead of redoing
	it("puts back what it took with ⌘⇧Z, one by one, and then says nothing is left to redo", async () => {
		const { board, layer } = seeded()
		const title = () => [board.issues.get("a")?.title, board.docs.get("d")?.title]
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, { inside: null })
			const undo = page.press("z", { code: "KeyZ", meta: true })
			const redo = page.press("z", { code: "KeyZ", meta: true, shift: true })
			yield* changed(board)
			yield* redo
			yield* page.expect(Locator.text("Nothing to redo")).toExist()
			assert.deepStrictEqual(title(), ["Ship it now", "Launch notes"])
			yield* undo
			yield* undo
			assert.deepStrictEqual(title(), ["Ship it", "Launch plan"])
			yield* redo
			assert.deepStrictEqual(title(), ["Ship it", "Launch notes"])
			yield* redo
			yield* page.expect(Locator.text("Redone")).toExist()
			assert.deepStrictEqual(title(), ["Ship it now", "Launch notes"])
			yield* undo
			assert.deepStrictEqual(title(), ["Ship it", "Launch notes"])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	const doc = (id: string) => ({ inside: { type: "doc" as const, id } })
	const heldFirstUndo = () => {
		const { board, layer } = seeded()
		board.docs.create({ id: "other", title: "Notes" }, person(BEA, 4), "other")
		board.docs.edit("d", "title", "Launch plan", "Launch notes", person(BEA, 5), "edit-d")
		board.docs.edit("other", "title", "Notes", "Minutes", person(BEA, 6), "edit-other")
		const held = Deferred.makeUnsafe<void>()
		let calls = 0
		const delayed = UndoLastChange.toLayer(({ inside }) =>
			Effect.gen(function* () {
				calls += 1
				const answer = board.undoLast(person(BEA, 6 + calls), 5, `undo-${calls}`, inside)
				if (calls === 1) {
					yield* Deferred.await(held)
				}
				return answer
			}),
		)
		return { board, held, layer: Layer.merge(layer, delayed) }
	}

	it.each(["same doc", "another doc", "back to the first doc"])(
		"keeps a delayed Undo in its original visit (%s)",
		async (where) => {
			const { board, held, layer } = heldFirstUndo()
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Page, doc("d"))
				yield* page.press("z", { code: "KeyZ", meta: true })
				assert.strictEqual(board.docs.get("d")?.title, "Launch plan")
				page.root.setProps(doc(where === "same doc" ? "d" : "other"))
				yield* TestHost.settle
				if (where === "back to the first doc") {
					page.root.setProps(doc("d"))
					yield* TestHost.settle
				}
				yield* page.press("z", { code: "KeyZ", meta: true, shift: true })
				yield* Deferred.succeed(held, undefined)
				yield* TestHost.settle
				assert.strictEqual(
					board.docs.get("d")?.title,
					where === "same doc" ? "Launch notes" : "Launch plan",
				)
				assert.strictEqual(board.docs.get("other")?.title, "Minutes")
				yield* page
					.expect(Locator.text(where === "same doc" ? "Redone" : "Nothing to redo"))
					.toExist()
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		},
	)

	it("drops queued presses on leaving and takes Undo and Redo on the next doc independently", async () => {
		const { board, held, layer } = heldFirstUndo()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, doc("d"))
			const undo = page.press("z", { code: "KeyZ", meta: true })
			const redo = page.press("z", { code: "KeyZ", meta: true, shift: true })
			yield* undo
			yield* redo
			page.root.setProps(doc("other"))
			yield* TestHost.settle
			yield* undo
			assert.strictEqual(board.docs.get("other")?.title, "Notes")
			yield* Deferred.succeed(held, undefined)
			yield* TestHost.settle
			yield* redo
			assert.strictEqual(board.docs.get("other")?.title, "Minutes")
			yield* redo
			yield* page.expect(Locator.text("Nothing to redo")).toExist()
			assert.strictEqual(board.docs.get("d")?.title, "Launch plan")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN: ⌘Z pressed twice quickly took back one change: the second press was dropped
	it("takes presses in turn while one is on its way, and drops them once one is refused", () => {
		const inside = { type: "doc", id: "d" } as const
		const answered = (line: number) => ({ type: "doc", record: "d", line, left: 0 })
		Effect.runSync(
			Effect.scoped(
				Effect.map(Story.make(UndoKey, { inside }), (story) =>
					story
						.send({ _tag: "PressedUndo" })
						.keepPending(UndoLastChange)
						.send({ _tag: "PressedUndo" })
						.send({ _tag: "PressedRedo" })
						.expectExact(UndoLastChange)
						.resolve(UndoLastChange, answered(7))
						.sent(ToastProvider, showToast(undoToast(null, 0)))
						.expectExact(UndoLastChange)
						.resolve(UndoLastChange, answered(8))
						.sent(ToastProvider, showToast(undoToast(null, 0)))
						// the redo goes by the line the second undo wrote
						.expectExact(UndoChange)
						.resolve(UndoChange, answered(9))
						.sent(ToastProvider, showToast(redoToast(null, 0)))
						.expectNone()
						.send({ _tag: "PressedUndo" })
						.keepPending(UndoLastChange)
						.send({ _tag: "PressedUndo" })
						.fail(UndoLastChange, refusal("NotFound"))
						.sent(ToastProvider, showToast(undoToast(refusal("NotFound").message, undefined)))
						.expectNone(),
				),
			),
		)
	})

	it("keeps to the doc, table or row the address names, and to nothing on a list", () => {
		const params = { id: "x" }
		assert.deepStrictEqual(undoInside(AppRoute.Table({ params })), {
			type: "table",
			id: "x",
		})
		assert.deepStrictEqual(undoInside(AppRoute.Row({ params })), { type: "row", id: "x" })
		assert.deepStrictEqual(undoInside(AppRoute.Doc({ params: { id: "d" } })), {
			type: "doc",
			id: "d",
		})
		assert.isNull(undoInside(AppRoute.Docs()))
	})
})
