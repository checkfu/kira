import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { IssuesPage } from "../src/IssuesPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN in a walk of the issue list at 1440: with three rows selected, ⌘K opened the shell's Search
// and its general commands, and the rows' own (assign, status, priority, labels, archive) were
// reached only by the Actions button in the bar. With rows selected ⌘K asks for those instead; with
// none selected it is Search's, as before.

const TheList = Html.component({
	name: "TheList",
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
									h.nav.children(h.a.attrs({ href: "/inbox" }).children("Inbox")),
									IssuesPage(h, {
										key: "page",
										props: { project: null, list: "all", layout: "list" },
									}),
								),
						}),
				}),
		}),
})

const seeded = () =>
	world((board) => {
		board.issues.file({ id: "issue_a", title: "Fix the login" }, person(BEA, 2), "k1")
		board.issues.file({ id: "issue_b", title: "Mend the logout" }, person(BEA, 3), "k2")
	})

const press = <E, R>(
	page: {
		readonly press: (
			key: string,
			options?: { readonly meta?: boolean },
		) => Effect.Effect<void, E, R>
	},
	key: string,
	options?: { readonly meta?: boolean },
) => Effect.andThen(page.press(key, options), TestHost.settle)

const STATUS = Locator.text("Change status…")

describe("⌘K on the issue list", () => {
	it("with rows selected opens the actions on them", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheList, {})
			yield* page.expect(Locator.text("Fix the login")).toExist()
			yield* page.focus(HtmlLocator.role("link", { name: "Inbox" }))
			yield* press(page, "j")
			yield* press(page, "x")
			yield* page.expect(STATUS).toBeAbsent()
			yield* press(page, "k", { meta: true })
			yield* page.expect(STATUS).toExist()
			yield* page.expect(Locator.text("Archive issue")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("returns ⌘K to Search after the last selected issue is archived", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheList, {})
			yield* page.click(HtmlLocator.role("checkbox", { name: /Fix the login/u }))
			const actions = HtmlLocator.role("button", { name: "Actions" })
			yield* page.click(actions)
			yield* page.click(HtmlLocator.role("option", { name: /Archive issue/u }))
			yield* TestHost.settle
			assert.isTrue(board.issues.get("issue_a")?.archived)
			yield* page.expect(Locator.text("Fix the login")).toBeAbsent()
			yield* page.expect(actions).toBeAbsent()
			yield* page.focus(HtmlLocator.role("link", { name: "Inbox" }))
			yield* page.press("k", { meta: true })
			yield* page.expectIgnored()
			yield* page.expect(STATUS).toBeAbsent()
			yield* page.press("Escape")
			yield* page.expectIgnored()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("with none selected leaves ⌘K to Search", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheList, {})
			yield* page.expect(Locator.text("Fix the login")).toExist()
			yield* page.focus(HtmlLocator.role("link", { name: "Inbox" }))
			yield* press(page, "j")
			yield* page.press("k", { meta: true })
			// nothing on this page answers it: Search, beside it in the shell, does
			yield* page.expectIgnored()
			yield* page.expect(STATUS).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
