import { Refused } from "@kira/board/Refused"
import { person } from "@kira/board/Values"
import type { Board } from "@kira/board/Board"
import { Deferred, Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { CHANNEL_ARCHIVED, ChatPage } from "../src/ChatPage.ts"
import { DocPage } from "../src/DocPage.ts"
import { TABLE_ARCHIVED, TablePage } from "../src/TablePage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN: for 3 to 8 seconds after Archive on a channel, a doc or a table, nothing on the page
// changed, so a person pressed it twice. Now the page says it is archived at once, a second press
// sends nothing while the first is on its way, and a refusal puts the page back and says why. The
// board's answer is held back here until the test lets it go.

const WHY = "Not now."
const more = HtmlLocator.role("button", { name: "More" })
const banner = HtmlLocator.role("status")
const restore = Locator.inside(banner, HtmlLocator.role("button", { name: "Restore" }))

/** The board's answer to an archive or restore, held back by the test; and how many were sent. */
const heldBack = () => {
	const asked = { times: 0 }
	const answer = Deferred.makeUnsafe<void, Refused>()
	const hold = Effect.suspend(() => {
		asked.times += 1
		return Deferred.await(answer)
	})
	const refuse = Deferred.fail(answer, new Refused({ tag: "Unavailable", message: WHY }))
	return { asked, hold, refuse }
}

/** A world whose archives and restores wait for `hold`. */
const holding = (seed: (board: Board) => void, hold: Effect.Effect<void, Refused>) =>
	world(seed, [], { environments: [], vaults: [] }, null, [], null, null, null, hold)

const TheChannel = Html.component({
	name: "TheChannel",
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
							view: () => ChatPage(h, { key: "page", props: { id: "c1" } }),
						}),
				}),
		}),
})

/** A doc's page as the shell draws it. */
const TheDoc = Html.component({
	name: "TheDoc",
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
								DocPage(h, { key: "page", props: { id: "doc_a", site: "https://kira.test" } }),
						}),
				}),
		}),
})

/** Table t1's page as the shell draws it. */
const TheTable = Html.component({
	name: "TheTable",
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
								TablePage(h, {
									key: "page",
									props: { id: "t1", layout: null, site: "https://kira.test" },
								}),
						}),
				}),
		}),
})

describe("archiving a channel from its page", () => {
	it("says it is archived at once, sends it once, and goes back with why when refused", async () => {
		const held = heldBack()
		const { board, layer } = holding((made) => {
			made.channels.create({ id: "c1", title: "general" }, person(BEA, 3), "c1")
		}, held.hold)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheChannel, {})
			yield* TestHost.settle
			yield* page.click(more)
			yield* page.click(HtmlLocator.role("menuitem", { name: "Archive" }))
			yield* TestHost.settle
			// the board has not answered: the page says it is archived all the same
			yield* page.expect(Locator.text(CHANNEL_ARCHIVED)).toExist()
			assert.strictEqual(held.asked.times, 1)
			// pressed again, from the words or from More, while the first is on its way: nothing more is sent
			yield* page.click(restore)
			yield* page.click(more)
			yield* page.click(HtmlLocator.role("menuitem", { name: "Restore" }))
			yield* TestHost.settle
			assert.strictEqual(held.asked.times, 1)
			yield* page.expect(Locator.text(CHANNEL_ARCHIVED)).toExist()
			// refused: the page goes back, and says why
			yield* held.refuse
			yield* TestHost.settle
			yield* page.expect(Locator.text(CHANNEL_ARCHIVED)).toBeAbsent()
			yield* page.expect(Locator.text(WHY)).toExist()
			assert.isFalse(board.channels.get("c1")?.archived)
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})

describe("archiving a doc from its page", () => {
	const DOC_ARCHIVED = "This doc is archived."

	it("says it is archived at once, sends it once, and goes back with why when refused", async () => {
		const held = heldBack()
		const { board, layer } = holding((made) => {
			made.docs.create({ id: "doc_a", title: "Plan", text: "Words.\n" }, person(BEA, 2), "k1")
		}, held.hold)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* TestHost.settle
			yield* page.click(more)
			yield* page.click(HtmlLocator.role("menuitem", { name: "Archive doc" }))
			yield* TestHost.settle
			// the board has not answered: the page says it is archived, with Restore, all the same
			yield* page.expect(Locator.text(DOC_ARCHIVED)).toExist()
			assert.strictEqual(held.asked.times, 1)
			// Restore pressed while the archive is on its way: nothing more is sent
			yield* page.click(restore)
			yield* TestHost.settle
			assert.strictEqual(held.asked.times, 1)
			yield* page.expect(Locator.text(DOC_ARCHIVED)).toExist()
			// refused: the page goes back, and says why
			yield* held.refuse
			yield* TestHost.settle
			yield* page.expect(Locator.text(DOC_ARCHIVED)).toBeAbsent()
			yield* page.expect(Locator.text(WHY)).toExist()
			assert.isFalse(board.docs.get("doc_a")?.archived)
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})

describe("archiving a table from its page", () => {
	const archivedWords = Locator.text(TABLE_ARCHIVED.trim())

	it("says it is archived at once, sends it once, and goes back with why when refused", async () => {
		const held = heldBack()
		const { board, layer } = holding((made) => {
			made.tables.create({ id: "t1", title: "Launch tasks" }, person(BEA, 2), "k-t1")
		}, held.hold)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* TestHost.settle
			yield* page.click(more)
			yield* page.click(HtmlLocator.role("menuitem", { name: "Archive table" }))
			yield* TestHost.settle
			// the board has not answered: the page says it is archived, with Restore, all the same
			yield* page.expect(archivedWords).toExist()
			assert.strictEqual(held.asked.times, 1)
			// Restore pressed while the archive is on its way: nothing more is sent
			yield* page.click(restore)
			yield* TestHost.settle
			assert.strictEqual(held.asked.times, 1)
			yield* page.expect(archivedWords).toExist()
			// refused: the page goes back, and says why
			yield* held.refuse
			yield* TestHost.settle
			yield* page.expect(archivedWords).toBeAbsent()
			yield* page.expect(Locator.text(WHY)).toExist()
			assert.isFalse(board.tables.get("t1")?.archived)
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})
