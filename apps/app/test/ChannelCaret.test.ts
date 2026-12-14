import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { NowProvider } from "../src/Now.ts"
import { ThreadPanel } from "../src/ThreadPanel.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, world } from "./world.ts"

// SEEN: a channel with messages opened without the cursor in its composer, so the first letters
// typed went to the page's keys (C starts a new issue). Opening a channel puts the cursor in its
// composer where the pointer is fine; a touch screen is left alone, and so is an open reply.
//
// The host records mounts instead of running them: the composer's field is asked to focus by its
// FocusDraft mount, `fine` when only a fine pointer should get it.

/** The page of the channel picked, as Chat draws it: one panel per channel. */
const Channels = Html.component({
	name: "Channels",
	model: Schema.Struct({ open: Schema.String }),
	message: Schema.Struct({ open: Schema.String }),
}).make({
	init: () => ({ open: "c1" }),
	update: ($, { open }) => $.evolve({ open }),
	view: (h, { open }) =>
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
									...["c2", "empty"].map((id) =>
										h.button
											.key(id)
											.attrs({ type: "button" })
											.on("click", { open: id })
											.children(`Open ${id}`),
									),
									ThreadPanel(h, {
										key: `channel:${open}`,
										props: { homeType: "channel", home: open, archived: false },
									}),
								),
						}),
				}),
		}),
})

const seeded = () =>
	world((board) => {
		const bea = person(BEA, 2)
		for (const id of ["c1", "c2", "empty"]) {
			board.channels.create({ id, title: id }, bea, id)
		}
		board.messages.post(
			{ id: "m1", homeType: "channel", home: "c1", body: "First words" },
			bea,
			"m1",
		)
		board.messages.post(
			{ id: "m2", homeType: "channel", home: "c2", body: "Other words" },
			bea,
			"m2",
		)
	})

/** What each composer on the page asks of its field, in the order drawn. */
const asks = Effect.gen(function* () {
	const { host } = yield* TestHost.TestHost
	return host
		.mounts()
		.filter((m) => m.mount.name === "Composer.FocusDraft")
		.map((m) => m.mount.args)
})

describe("a channel's composer, as the channel opens", () => {
	it("takes the cursor on a fine pointer in a channel with messages, and again in the next one", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Channels, {})
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.label("Message the channel")).toExist()
			assert.deepStrictEqual(yield* asks, [{ focus: true, fine: true }])
			yield* page.click(HtmlLocator.role("button", { name: "Open c2" }))
			yield* TestHost.settle
			// the next channel's composer is its own field, asked the same
			assert.deepStrictEqual(yield* asks, [{ focus: true, fine: true }])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("takes it on any pointer in a channel nobody has written in", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Channels, {})
			yield* page.click(HtmlLocator.role("button", { name: "Open empty" }))
			yield* TestHost.settle
			assert.deepStrictEqual(yield* asks, [{ focus: true }])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("leaves the cursor to a message being edited", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Channels, {})
			yield* TestHost.settle
			yield* page.click(HtmlLocator.role("button", { name: "Edit" }))
			yield* TestHost.settle
			assert.deepStrictEqual(yield* asks, [{ focus: false }])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("leaves the cursor to an open reply", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Channels, {})
			yield* TestHost.settle
			yield* page.click(HtmlLocator.role("button", { name: "Reply" }))
			yield* TestHost.settle
			// the channel's own composer stops asking; the reply's asks, on any pointer
			assert.deepStrictEqual(yield* asks, [{ focus: false }, { focus: true }])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
