import { TOLD_WORDS } from "@kira/board/CodeTold"
import { person } from "@kira/board/Values"
import { Effect, Option, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { InboxNotices } from "../src/InboxNotices.ts"
import { NowProvider } from "../src/Now.ts"
import { AppRoute, codeSessionHref } from "../src/routes.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A coding session tells its person when it rests, needs them or is over: a row in their inbox
// that says which session and what happened, and opens the session.

const TheInbox = Html.component({
	name: "TheInbox",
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
							view: () => InboxNotices(h, { key: "inbox", props: { open: null } }),
						}),
				}),
		}),
})

describe("a coding session's notice in the inbox", () => {
	it("says the session and what happened, and opens the session", async () => {
		const bea = person(BEA, 3)
		const { board, layer } = world((made) => {
			made.code.host({ id: "code_h1", title: "Fix the login page", prompt: "Fix it" }, bea, "k1")
			made.code.attach("code_h1", "run_1", bea, "k2")
			made.code.stood("code_h1", "working", 4)
			made.code.stood("code_h1", "waiting", 5)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox, {})
			yield* page.expect(Locator.text(TOLD_WORDS.needs_you)).toExist()
			const row = HtmlLocator.role("link", { name: /Fix the login page/u })
			yield* page.expect(row).toHaveAttribute("href", codeSessionHref("code_h1"))
			// where it opens is the session's own page
			const opens = Option.getOrUndefined(AppRoute.parse(codeSessionHref("code_h1")))
			assert.deepStrictEqual([opens?._tag, opens?.params], ["CodeSession", { id: "code_h1" }])
			assert.strictEqual(board.notices.inbox(BEA).unread.all, 1)
			// it finished since: nothing on it waits on them any more, and the row is gone
			board.code.stood("code_h1", "working", 6)
			board.code.finished("code_h1", 7, "finished")
			assert.deepStrictEqual(board.notices.inbox(BEA).entries, [])
			assert.strictEqual(board.notices.inbox(BEA).unread.all, 0)
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})

describe("the workspace's own notice in the inbox", () => {
	it("says why there was no backup, and opens Settings where the last one is said", async () => {
		const { layer } = world((made) => {
			made.notices.fromBackup({ person: BEA, since: 3 }, 48 * 1024 ** 2, 4)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheInbox, {})
			yield* page.expect(Locator.text("The database is 48 MB", { exact: false })).toExist()
			const row = HtmlLocator.role("link", { name: /Backup/u })
			yield* page.expect(row).toHaveAttribute("href", "/settings/backup")
			assert.isTrue(Option.isSome(AppRoute.parse("/settings/backup")))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
