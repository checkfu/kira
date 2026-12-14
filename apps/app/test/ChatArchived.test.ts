import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { CHANNEL_ARCHIVED, ChatPage } from "../src/ChatPage.ts"
import { ChatSidebar } from "../src/ChatSidebar.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// The channels someone archived, found again: at the foot of Chat's sidebar, folded away, then the
// archived channel's page, which offers Restore. Never a direct conversation, and never a private
// channel the reader is not in. On a real board in memory.

const SAM = "sam@example.com"
/** Bea and Sam's private channel, archived; Sam's own that Bea is not in, archived too. */
const OURS = `channel_${"a".repeat(32)}`
const THEIRS = `channel_${"b".repeat(32)}`
const DIRECT = `channel_${"d".repeat(32)}`

/** Chat's sidebar beside an archived channel's page, as the shell draws them. */
const Shelf = Html.component({
	name: "ChatShelf",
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
								h.div.children(
									ChatSidebar(h, { key: "sidebar", props: { current: "c2", onThreads: false } }),
									ChatPage(h, { key: "page", props: { id: "c2" } }),
								),
						}),
				}),
		}),
})

/** One live channel, one archived; an archived private channel of Bea's and one of Sam's alone; an archived direct one. */
const seeded = () =>
	world((board) => {
		board.people.invite(SAM, person(BEA, 1))
		board.people.join(SAM, "Sam", person(SAM, 1))
		board.channels.create({ id: "c1", title: "general" }, person(BEA, 2), "c1")
		board.channels.create({ id: "c2", title: "old-plans" }, person(BEA, 2), "c2")
		board.channels.edit("c2", "archived", false, true, person(BEA, 3), "c2-away")
		board.channels.create({ id: OURS, title: "hiring" }, person(BEA, 2), "p1", "private")
		board.channels.addMember(OURS, SAM, person(BEA, 2), "add-sam")
		board.channels.edit(OURS, "archived", false, true, person(BEA, 3), "p1-away")
		board.channels.create({ id: THEIRS, title: "surprise-party" }, person(SAM, 2), "p2", "private")
		board.channels.edit(THEIRS, "archived", false, true, person(SAM, 3), "p2-away")
		board.channels.start({ id: DIRECT, with: [BEA] }, person(SAM, 2), "d1")
		board.channels.edit(DIRECT, "archived", false, true, person(BEA, 3), "d1-away")
	})

const shelf = HtmlLocator.role("region", { name: "Archived" })
const toggle = Locator.inside(shelf, HtmlLocator.role("button", { name: "Archived" }))
const shelved = Locator.inside(shelf, HtmlLocator.role("link"))
const listed = (name: RegExp) =>
	Locator.inside(
		HtmlLocator.role("navigation", { name: "Channels" }),
		HtmlLocator.role("link", { name }),
	)

describe("archived channels in Chat's sidebar", () => {
	it("are folded away at the foot; open, they are the reader's own archived channels and no more", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Shelf, {})
			yield* TestHost.settle
			// folded away at first: only its name shows
			yield* page.expect(toggle).toHaveAttribute("aria-expanded", "false")
			yield* page.expect(shelved).toHaveCount(0)
			yield* page.expect(listed(/general/u)).toExist()
			yield* page.expect(listed(/old-plans/u)).toBeAbsent()
			yield* page.click(toggle)
			yield* page.expect(toggle).toHaveAttribute("aria-expanded", "true")
			// an archived channel, and Bea's own private one with its lock; not Sam's, not the direct one
			yield* page.expect(shelved).toHaveCount(2)
			yield* page
				.expect(Locator.inside(shelf, HtmlLocator.role("link", { name: /old-plans/u })))
				.toHaveAttribute("href", "/chat/c2")
			yield* page
				.expect(Locator.inside(shelf, HtmlLocator.role("link", { name: /^Private\s*hiring/u })))
				.toHaveAttribute("href", `/chat/${OURS}`)
			yield* page.expect(Locator.text("surprise-party")).toBeAbsent()
			yield* page
				.expect(Locator.inside(shelf, HtmlLocator.role("link", { name: /Sam/u })))
				.toBeAbsent()
			// the live one stays in the list above, not here
			yield* page
				.expect(Locator.inside(shelf, HtmlLocator.role("link", { name: /general/u })))
				.toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("an archived channel's page offers Restore, which brings it back to the list above", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Shelf, {})
			yield* TestHost.settle
			yield* page.click(toggle)
			yield* page
				.expect(Locator.inside(shelf, HtmlLocator.role("link", { name: /old-plans/u })))
				.toHaveAttribute("aria-current", "page")
			yield* page.expect(Locator.text(CHANNEL_ARCHIVED)).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Restore" }))
			yield* TestHost.settle
			assert.isFalse(board.channels.get("c2")?.archived)
			yield* page.expect(listed(/old-plans/u)).toExist()
			yield* page
				.expect(Locator.inside(shelf, HtmlLocator.role("link", { name: /old-plans/u })))
				.toBeAbsent()
			yield* page.expect(shelved).toHaveCount(1)
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("is not there while nothing the reader may read is archived", async () => {
		const { layer } = world((board) => {
			board.people.invite(SAM, person(BEA, 1))
			board.people.join(SAM, "Sam", person(SAM, 1))
			board.channels.create({ id: "c1", title: "general" }, person(BEA, 2), "c1")
			board.channels.create(
				{ id: THEIRS, title: "surprise-party" },
				person(SAM, 2),
				"p2",
				"private",
			)
			board.channels.edit(THEIRS, "archived", false, true, person(SAM, 3), "p2-away")
			board.channels.start({ id: DIRECT, with: [BEA] }, person(SAM, 2), "d1")
			board.channels.edit(DIRECT, "archived", false, true, person(BEA, 3), "d1-away")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ChatSidebar, { current: null, onThreads: false })
			yield* TestHost.settle
			yield* page.expect(listed(/general/u)).toExist()
			yield* page.expect(shelf).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})
