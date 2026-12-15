import { readFileSync } from "node:fs"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { ToastProvider } from "effect/ui/kit"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { ChatPage } from "../src/ChatPage.ts"
import { messageAnchor } from "../src/routes.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN on the live app: a message's bar of actions floated up over the message above it once that
// one had a row of reactions, so Retract and Start a session sat beside the wrong words. The bar
// is its own message's, at that message's own top end; and Start a session, one slip from spending
// model time, waits behind the bar's More.

const source = readFileSync(new URL("../src/thread/MessageView.ts", import.meta.url), "utf8")
/** The style `name` in the file's `stylex.create`, as written over lines of its own. */
const style = (name: string) =>
	new RegExp(`^\\t${name}: \\{\\n([\\s\\S]*?)^\\t\\},?$`, "mu").exec(source)?.[1] ?? ""

const OPEN = "c1"

const Stage = Html.component({
	name: "Stage",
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
							view: () => ChatPage(h, { key: "page", props: { id: OPEN } }),
						}),
				}),
		}),
})

/** A message, by its id, as a link to it lands on it. */
const message = (id: string) =>
	Locator.make(`the message ${id}`, (root) =>
		Locator.elements(root).filter((node) => node.attrs?.["id"] === messageAnchor(id)),
	)
const barOf = (id: string) =>
	Locator.inside(message(id), HtmlLocator.role("toolbar", { name: "Message actions" }))

describe("a message's bar of actions", () => {
	it("sits at its own message's top end, never above its box", () => {
		const floating = style("floating")
		assert.notEqual(floating, "")
		assert.match(floating, /insetBlockStart: 0,/u)
	})

	it("takes no pointer while hidden, so an unseen bar never hovers its message", () => {
		assert.match(
			style("floating"),
			/pointerEvents: \{\n\t\t\tdefault: "auto",\n\t\t\t\[FLOAT\]: "none",/u,
		)
	})

	// SEEN at 390: the row of actions under every message took a third of the screen. The bar is not
	// left out for a finger: a press focuses the message, and the focus shows its bar
	it("waits to be wanted under a finger too, and a press on the message shows it", async () => {
		assert.notMatch(style("floating"), /\((?:hover|pointer): /u)
		assert.match(
			style("floating"),
			/opacity: \{[\s\S]*ancestor\(":focus-within"\)\]: \{ default: null, \[FLOAT\]: 1 \}/u,
		)
		const { layer } = world((board) => {
			board.channels.create({ id: OPEN, title: "general" }, person(BEA, 2), "c1")
			board.messages.post(
				{ id: "m1", homeType: "channel", home: OPEN, body: "The refund" },
				person(BEA, 3),
				"m1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(message("m1")).toHaveAttribute("tabindex", "-1")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is inside its own message, under one with reactions; Start a session is behind More", async () => {
		const { layer } = world((board) => {
			board.channels.create({ id: OPEN, title: "general" }, person(BEA, 2), "c1")
			board.messages.post(
				{ id: "m1", homeType: "channel", home: OPEN, body: "The refund" },
				person(BEA, 3),
				"m1",
			)
			board.emoji.set("m1", "👍", true, person(BEA, 4))
			board.messages.post(
				{ id: "m2", homeType: "channel", home: OPEN, body: "Sent today" },
				person(BEA, 5),
				"m2",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(Locator.text("Sent today")).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: /👍/u })).toExist()
			yield* page.expect(barOf("m2")).toHaveCount(1)
			yield* page
				.expect(Locator.inside(barOf("m2"), HtmlLocator.role("button", { name: "Retract" })))
				.toBeAbsent()
			yield* page
				.expect(Locator.inside(barOf("m2"), HtmlLocator.role("link", { name: "Start a session" })))
				.toBeAbsent()
			yield* page.click(
				Locator.inside(barOf("m2"), HtmlLocator.role("button", { name: "More actions" })),
			)
			yield* page.expect(HtmlLocator.role("menuitem", { name: /^Start a session/u })).toHaveCount(1)
			yield* page.expect(HtmlLocator.role("menuitem", { name: /^Retract/u })).toHaveCount(1)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
