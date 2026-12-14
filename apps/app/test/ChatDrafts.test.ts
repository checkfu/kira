import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import type { View } from "effect/ui"
import { TestHost } from "effect/ui/testing"
import { afterEach, assert, beforeEach, describe, it, vi } from "vitest"
import { NowProvider } from "../src/Now.ts"
import { ProjectUpdates } from "../src/ProjectUpdates.ts"
import { ThreadPanel } from "../src/ThreadPanel.ts"
import { closed } from "../src/ui/uicontext/components/app/closed.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, world } from "./world.ts"

// SEEN on live: half a message was gone after a reload, and on leaving its page and coming back: a
// channel's (to Threads and back), a project update's (to Overview and back), an issue comment's. The words are kept in this
// tab's session storage for that channel and that person, come back when the channel's composer
// is drawn again, and are let go of once the message is sent.

/** A channel's page, as Chat draws it: the channel open, and buttons to open the others. */
const Channel = Html.component({
	name: "Channel",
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
									...["c1", "c2"].map((id) =>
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

/** This tab's session storage, as a browser keeps it: what a reload leaves in place. */
const kept = new Map<string, string>()
const sessionStorageHere = {
	getItem: (key: string) => kept.get(key) ?? null,
	setItem: (key: string, value: string) => {
		kept.set(key, value)
	},
	removeItem: (key: string) => {
		kept.delete(key)
	},
	clear: () => {
		kept.clear()
	},
	key: (index: number) => [...kept.keys()][index] ?? null,
	get length() {
		return kept.size
	},
}

beforeEach(() => {
	kept.clear()
	vi.stubGlobal("sessionStorage", sessionStorageHere)
})
afterEach(() => {
	vi.unstubAllGlobals()
})

/** A page with one place to write, and a way to leave it for another page and come back. */
const pageOf = <R>(
	draw: (h: Html.H<{ readonly here: boolean }>) => View.Content<{ readonly here: boolean }, R>,
) =>
	Html.component({
		name: "Page",
		model: Schema.Struct({ here: Schema.Boolean }),
		message: Schema.Struct({ here: Schema.Boolean }),
	}).make({
		init: () => ({ here: true }),
		update: ($, { here }) => $.evolve({ here }),
		view: (h, { here }) =>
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
										h.button
											.attrs({ type: "button" })
											.on("click", { here: !here })
											.children(here ? "Leave" : "Come back"),
										here ? draw(h) : h.p.children("Another page"),
									),
							}),
					}),
			}),
	})

/**
 * Words typed in the box come back when its page is left and come back to, and when the page is
 * drawn again from nothing, as a reload draws it; a send lets them go.
 */
const comesBack = async <R>(
	layer: ReturnType<typeof world>["layer"],
	draw: (h: Html.H<{ readonly here: boolean }>) => View.Content<{ readonly here: boolean }, R>,
	field: ReturnType<typeof HtmlLocator.role>,
) => {
	const Page = pageOf(draw)
	const leave = HtmlLocator.role("button", { name: "Leave" })
	const back = HtmlLocator.role("button", { name: "Come back" })
	const scene = <A, E, R>(body: Effect.Effect<A, E, R>) =>
		Effect.runPromise(
			closed(body.pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())))),
		)
	await scene(
		Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* TestHost.settle
			yield* page.type(field, "half a thought")
			yield* TestClock.adjust("1 second")
			yield* page.click(leave)
			yield* TestHost.settle
			yield* page.expect(field).toBeAbsent()
			yield* page.click(back)
			yield* TestHost.settle
			yield* page.expect(field).toHaveValue("half a thought")
		}),
	)
	await scene(
		Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* TestHost.settle
			yield* page.expect(field).toHaveValue("half a thought")
		}),
	)
}

const box = HtmlLocator.role("combobox", { name: "Message the channel" })

describe("a half-written chat message", () => {
	it("is there again after a reload, is gone once sent, and each channel keeps its own", async () => {
		const { layer, board } = world((made) => {
			const bea = person(BEA, 2)
			made.channels.create({ id: "c1", title: "general" }, bea, "c1")
			made.channels.create({ id: "c2", title: "random" }, bea, "c2")
		})
		const run = Effect.runPromise
		const scene = <A, E, R>(body: Effect.Effect<A, E, R>) =>
			closed(body.pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer()))))
		// typed in two channels, then the page is left
		await run(
			scene(
				Effect.gen(function* () {
					const page = yield* HtmlPlay.make(Channel, {})
					yield* TestHost.settle
					yield* page.type(box, "half a thought")
					yield* TestClock.adjust("1 second")
					yield* page.click(HtmlLocator.role("button", { name: "Open c2" }))
					yield* TestHost.settle
					yield* page.expect(box).toHaveValue("")
					yield* page.type(box, "something else")
					yield* TestClock.adjust("1 second")
					yield* TestHost.settle
				}),
			),
		)
		// kept for the person who typed it
		assert.isTrue([...kept.keys()].every((key) => key.includes(BEA)))
		// the page again, as a reload draws it: each channel's words are back in its box
		await run(
			scene(
				Effect.gen(function* () {
					const page = yield* HtmlPlay.make(Channel, {})
					yield* TestHost.settle
					yield* page.expect(box).toHaveValue("half a thought")
					yield* page.click(HtmlLocator.role("button", { name: "Open c2" }))
					yield* TestHost.settle
					yield* page.expect(box).toHaveValue("something else")
					// sent: the box empties, and nothing is kept of it
					yield* page.keydown(box, "Enter")
					yield* TestHost.settle
					yield* TestClock.adjust("1 second")
					yield* TestHost.settle
				}),
			),
		)
		assert.deepStrictEqual(
			board.messages.thread("channel", "c2").map((message) => message.body),
			["something else"],
		)
		await run(
			scene(
				Effect.gen(function* () {
					const page = yield* HtmlPlay.make(Channel, {})
					yield* TestHost.settle
					yield* page.expect(box).toHaveValue("half a thought")
					yield* page.click(HtmlLocator.role("button", { name: "Open c2" }))
					yield* TestHost.settle
					yield* page.expect(box).toHaveValue("")
				}),
			),
		)
	})
	it("a channel's comes back after Threads and back, and after a reload", async () => {
		const { layer } = world((made) => {
			made.channels.create({ id: "c1", title: "general" }, person(BEA, 2), "c1")
		})
		await comesBack(
			layer,
			(h) =>
				ThreadPanel(h, {
					key: "channel:c1",
					props: { homeType: "channel", home: "c1", archived: false },
				}),
			HtmlLocator.role("combobox", { name: "Message the channel" }),
		)
	})

	it("a project update's comes back after Overview and back, and after a reload", async () => {
		const { layer } = world((made) => {
			made.projects.create({ id: "p1", title: "Launch" }, person(BEA, 2), "p1")
		})
		await comesBack(
			withOutside(layer),
			(h) => ProjectUpdates(h, { key: "project-updates:p1", props: { id: "p1" } }),
			HtmlLocator.role("textbox", { name: "Write an update" }),
		)
	})

	it("an issue comment's comes back after a reload", async () => {
		const { layer } = world((made) => {
			made.issues.file({ id: "i1", title: "Login fails" }, person(BEA, 2), "k1")
		})
		await comesBack(
			layer,
			(h) =>
				ThreadPanel(h, {
					key: "thread:i1",
					props: { homeType: "issue", home: "i1", archived: false },
				}),
			HtmlLocator.role("combobox", { name: "Write in the thread" }),
		)
	})
})
