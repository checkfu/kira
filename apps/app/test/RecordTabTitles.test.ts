import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import type { View } from "effect/ui"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { ChatPage } from "../src/ChatPage.ts"
import { docTabTitle } from "../src/DocPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A record's browser tab names that record: a channel by its "#" name, a direct conversation by
// who else is in it, not "Chat" for every one; a doc with no title as Untitled, never blank.

const SAM = "sam@example.com"
const OURS = `channel_${"a".repeat(32)}`

const seeded = () =>
	world((board) => {
		board.people.invite(SAM, person(BEA, 1))
		board.people.join(SAM, "Sam", person(SAM, 1))
		board.channels.create({ id: "c1", title: "launch" }, person(BEA, 2), "c1")
		board.channels.create({ id: "p1", title: "hiring" }, person(BEA, 2), "p1", "private")
		board.channels.start({ id: OURS, with: [BEA] }, person(SAM, 3), "d1")
	})

/** A screen in the providers the shell gives it. */
const staged = <R>(
	name: string,
	screen: (h: Html.H<typeof StageMessage.Type>) => View.Content<typeof StageMessage.Type, R>,
) =>
	Html.component({
		name,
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
						view: () => ToastProvider(h, { props: {}, view: () => screen(h) }),
					}),
			}),
	})

describe("a record's tab title", () => {
	it("names a channel by its # name", async () => {
		const { layer } = seeded()
		const TheChannel = staged("TheChannel", (h) =>
			ChatPage(h, { key: "page", props: { id: "c1" } }),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheChannel, {})
			yield* page.expect(Locator.text("This is the start of # launch")).toExist()
			assert.strictEqual(page.root.head().title, "# launch")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN: a private channel's tab read "# hiring", where its sidebar row and header show the lock
	it("names a private channel by its name alone, with no #", async () => {
		const { layer } = seeded()
		const Hiring = staged("Hiring", (h) => ChatPage(h, { key: "page", props: { id: "p1" } }))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Hiring, {})
			yield* page.expect(Locator.text("hiring")).toExist()
			assert.strictEqual(page.root.head().title, "hiring")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("names a direct conversation by who else is in it", async () => {
		const { layer } = seeded()
		const Ours = staged("Ours", (h) => ChatPage(h, { key: "page", props: { id: OURS } }))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Ours, {})
			yield* page.expect(Locator.text("This is the start of your conversation with Sam")).toExist()
			assert.strictEqual(page.root.head().title, "Sam")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says Chat on Chat's own page", async () => {
		const { layer } = seeded()
		const Home = staged("Home", (h) => ChatPage(h, { key: "page", props: { id: null } }))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Home, {})
			yield* page.expect(Locator.text("launch")).toExist()
			assert.strictEqual(page.root.head().title, "Chat")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("names a doc by its title, Untitled while it has none, Doc until it is read", () => {
		assert.strictEqual(docTabTitle({ title: "Launch plan" }), "Launch plan")
		assert.strictEqual(docTabTitle({ title: "" }), "Untitled")
		assert.strictEqual(docTabTitle({ title: "  " }), "Untitled")
		assert.strictEqual(docTabTitle(undefined), "Doc")
	})
})
