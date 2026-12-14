import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Router } from "effect/ui"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { NowProvider } from "../src/Now.ts"
import { AppRoute } from "../src/routes.ts"
import { ThreadPanel } from "../src/ThreadPanel.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN on live: a posted picture's thumbnail opened the raw file in a new tab, with no way back
// but closing it. It opens in a viewer over the page now: the picture, its name, the original a
// link away, and the message's other pictures by the arrows.

/** A channel's page, as Chat draws it. */
const Channel = Html.component({
	name: "Channel",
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
									key: "channel:c1",
									props: { homeType: "channel", home: "c1", archived: false },
								}),
						}),
				}),
		}),
})

const seeded = () =>
	world((board) => {
		const bea = person(BEA, 2)
		board.channels.create({ id: "c1", title: "general" }, bea, "c1")
		for (const [id, name] of [
			["f1", "sunset.png"],
			["f2", "harbour.jpg"],
		] as const) {
			board.files.begin(
				{
					id,
					name,
					kind: name.endsWith(".png") ? "image/png" : "image/jpeg",
					size: 10,
					digest: "a".repeat(64),
				},
				`blob-${id}`,
				bea,
			)
		}
		board.postMessage(
			{ id: "m1", homeType: "channel", home: "c1", body: "From the trip", files: ["f1", "f2"] },
			person(BEA, 3),
			"m1",
		)
	})

describe("a posted picture", () => {
	it("opens in a viewer with its name, not a new tab; the arrows go through the message's pictures; Close closes it", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Channel, {})
			yield* TestHost.settle
			const before = yield* Router.currentRoute(AppRoute)
			// a thumbnail is a button that opens the viewer, not a link to the file
			yield* page.click(HtmlLocator.role("button", { name: "View sunset.png" }))
			yield* TestHost.settle
			const viewer = HtmlLocator.role("dialog", { name: "sunset.png" })
			yield* page.expect(viewer).toExist()
			yield* page
				.expect(HtmlLocator.role("link", { name: "Open original" }))
				.toHaveAttribute("href", "/api/files/f1")
			yield* page.expect(Locator.text("1 of 2")).toExist()
			assert.deepStrictEqual(yield* Router.currentRoute(AppRoute), before)
			// the next picture of the same message, and round again
			// the keys are heard wherever the focus is in the viewer
			const original = HtmlLocator.role("link", { name: "Open original" })
			yield* page.keydown(original, "ArrowRight")
			yield* page.expect(HtmlLocator.role("dialog", { name: "harbour.jpg" })).toExist()
			yield* page.keydown(original, "ArrowLeft")
			yield* page.expect(viewer).toExist()
			// Escape and a press outside are the kit dialog's own, and ask the same close; this host has
			// no document to press them on, so the viewer's Close stands for them
			yield* page.click(HtmlLocator.role("button", { name: "Close" }))
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.role("dialog")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
