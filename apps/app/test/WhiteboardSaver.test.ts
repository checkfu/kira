import { person } from "@kira/board/Values"
import type { WhiteboardChange } from "@kira/board/Whiteboards"
import { Deferred, Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { HttpClientError } from "effect/http"
import { RpcClientError } from "effect/rpc"
import { UiRpc, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { ChangeWhiteboard } from "../src/Kira.ts"
import { untilAnswered } from "../src/kira/Client.ts"
import { savingWords } from "../src/whiteboard/PageState.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import {
	anyOut,
	SaverKey,
	SaverMessage,
	saverSource,
	savesAtRest,
	savingOf,
	WhiteboardSaver,
} from "../src/whiteboard/Saver.ts"
import { BEA, world } from "./world.ts"

// The layout's saver under a page that comes and goes: a stand-in for a whiteboard's page that
// hands the saver a step at each press and says what the saver holds for its board.

const box = (id: string): WhiteboardChange => ({
	_tag: "Create",
	shapes: [{ id, kind: "rect", name: id, x: 0, y: 0, w: 120, h: 80 }],
})

const PenMessage = UiSchema.TaggedEnum({ Drew: { id: Schema.String } })

const Pen = Html.component({
	name: "Pen",
	reads: { saves: saverSource },
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: PenMessage,
}).make({
	init: () => ({}),
	update: ($, { id }) =>
		$.set($.model).send(
			SaverKey,
			SaverMessage.Stepped({ id: "w", title: "Launch sketch", changes: [box(id)] }),
		),
	view: (h) =>
		h.div.children(
			h.button.on("click", PenMessage.Drew({ id: "a" })).children("Draw a"),
			h.button.on("click", PenMessage.Drew({ id: "b" })).children("Draw b"),
			h.p.children(savingWords(savingOf(h.reads.saves, "w")) || "Saved"),
		),
})

const StageMessage = UiSchema.TaggedEnum({ Left: {}, Back: {} })

const Layout = Html.component({
	name: "Layout",
	model: Schema.Struct({ open: Schema.Boolean }),
	message: StageMessage,
}).make({
	init: () => ({ open: true }),
	update: ($, message) => $.evolve({ open: message._tag === "Back" }),
	view: (h, model) =>
		Toaster(h, {
			children: [
				h.div.children(
					h.button.on("click", StageMessage.Left()).children("Leave"),
					h.button.on("click", StageMessage.Back()).children("Come back"),
					WhiteboardSaver(h, {
						key: "saver",
						open: model.open ? "w" : null,
						children: model.open && Pen(h, { key: "pen", props: {} }),
					}),
				),
			],
		}),
})

/** A board's answer to a change, held until the test lets it go. */
const holding = () => {
	const state = { on: true, release: Deferred.makeUnsafe<void>() }
	const wait = Effect.suspend(() => (state.on ? Deferred.await(state.release) : Effect.void))
	const letGo = Effect.suspend(() => {
		state.on = false
		return Deferred.succeed(state.release, undefined)
	})
	return { wait, letGo }
}

const seeded = (wait: Effect.Effect<void>) =>
	world(
		(board) => {
			board.docs.create(
				{ id: "w", kind: "whiteboard", title: "Launch sketch" },
				person(BEA, 2),
				"k1",
			)
		},
		undefined,
		undefined,
		undefined,
		undefined,
		undefined,
		undefined,
		wait,
	)

const drawn = (board: ReturnType<typeof world>["board"]) =>
	board.whiteboards.read("w").shapes.map((shape) => shape.id)

/** The way to the board, as a test sets it, and how often it was tried. */
interface Line {
	tries: number
	is: "cut" | "losing answers" | "up"
}

describe("the layout's saver of whiteboards", () => {
	// SEEN in a browser: a box drawn and the board left by its crumb 200 ms later, with the
	// board's answer 1.5 s away, was gone after a reload. The call was the page's and ended with it.
	it("sends the step that is out and the one behind it though the page has gone", async () => {
		const { wait, letGo } = holding()
		const { board, layer } = seeded(wait)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Layout, {})
			yield* page.click(HtmlLocator.role("button", { name: "Draw a" }))
			yield* page.click(HtmlLocator.role("button", { name: "Draw b" }))
			yield* page.expect(Locator.text("Saving…")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Leave" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Draw a" })).toBeAbsent()
			yield* letGo
			yield* TestHost.settle
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.sameMembers(drawn(board), ["a", "b"])
	})

	it("says which whiteboard a step was refused on when its page has gone", async () => {
		const { wait, letGo } = holding()
		const { board, layer } = seeded(wait)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Layout, {})
			yield* page.click(HtmlLocator.role("button", { name: "Draw a" }))
			yield* page.click(HtmlLocator.role("button", { name: "Leave" }))
			// someone archives the whiteboard meanwhile: the board takes no change to it
			board.docs.edit("w", "archived", false, true, person(BEA, 20), "gone")
			yield* letGo
			yield* TestHost.settle
			yield* page
				.expect(Locator.text('"Launch sketch" could not save a change.', { exact: false }))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(drawn(board), [])
	})

	// a lost connection was taken for the board's no: the step went, and every one after it
	it("holds every step while the board can't be reached, and sends each once when it can", async () => {
		const { board, layer } = seeded(Effect.void)
		const line: Line = { tries: 0, is: "cut" }
		const lost = new RpcClientError.RpcClientError({
			reason: new HttpClientError.HttpClientErrorSchema({ kind: "TransportError" }),
		})
		// a call as the app sends it, one key for all its tries, over a line the test cuts: before the
		// board, or once the board has the step
		const overLine = ChangeWhiteboard.toLayer(
			Effect.succeed(({ id, changes }) => {
				const key = `call:${JSON.stringify(changes)}`
				return untilAnswered(
					UiRpc.wrap(
						Effect.suspend(() => {
							line.tries += 1
							if (line.is === "cut") {
								return Effect.fail(lost)
							}
							const answer = board.whiteboards.change(id, changes, person(BEA, 10), key)
							return line.is === "up" ? Effect.succeed(answer) : Effect.fail(lost)
						}),
					),
				)
			}),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Layout, {})
			yield* page.click(HtmlLocator.role("button", { name: "Draw a" }))
			yield* page.click(HtmlLocator.role("button", { name: "Draw b" }))
			yield* page.expect(Locator.text("Saving…")).toExist()
			yield* TestClock.adjust("20 seconds")
			yield* page.expect(Locator.text("Not saved yet")).toExist()
			assert.isAbove(line.tries, 3)
			assert.isBelow(line.tries, 10)
			assert.deepStrictEqual(drawn(board), [])
			line.is = "losing answers"
			yield* TestClock.adjust("10 seconds")
			assert.deepStrictEqual(drawn(board), ["a"])
			yield* page.expect(Locator.text("Not saved yet")).toExist()
			line.is = "up"
			yield* TestClock.adjust("10 seconds")
			yield* page.expect(Locator.text("Saved")).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide(
				Layer.provideMerge(overLine, layer).pipe(Layer.provideMerge(TestClock.layer())),
			),
			Effect.runPromise,
		)
		// sent twice under one key, "a" is there once, and nothing was refused
		assert.sameMembers(drawn(board), ["a", "b"])
	})

	it("is still saving for a page that comes back, and sends each step once", async () => {
		const { wait, letGo } = holding()
		const { board, layer } = seeded(wait)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Layout, {})
			yield* page.click(HtmlLocator.role("button", { name: "Draw a" }))
			yield* page.click(HtmlLocator.role("button", { name: "Leave" }))
			yield* page.click(HtmlLocator.role("button", { name: "Come back" }))
			yield* page.expect(Locator.text("Saving…")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Draw b" }))
			yield* letGo
			yield* TestHost.settle
			yield* page.expect(Locator.text("Saved")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		// a step sent twice would be refused the second time: both are there, once
		assert.sameMembers(drawn(board), ["a", "b"])
	})

	// its Model is kept in history: brought back as it was, it would say "Saving…" for good
	it("comes back from history with nothing on its way", () => {
		const held = { id: "w", title: "Launch sketch", error: null, refused: 1 }
		assert.deepStrictEqual(
			savesAtRest([
				{ ...held, saving: { _tag: "Sending", queued: [box("b")], taken: 3, late: false } },
			]),
			[{ ...held, saving: { _tag: "Saved", taken: 3 } }],
		)
	})

	it("asks the browser to stay only while a step is out", () => {
		const held = { id: "w", title: "Launch sketch", error: null, refused: 0 }
		assert.strictEqual(anyOut([]), false)
		assert.strictEqual(anyOut([{ ...held, saving: { _tag: "Saved", taken: 3 } }]), false)
		assert.strictEqual(
			anyOut([{ ...held, saving: { _tag: "Sending", queued: [], taken: 3, late: false } }]),
			true,
		)
	})
})
