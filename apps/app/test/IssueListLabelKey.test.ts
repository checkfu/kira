import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { IssuesPage } from "../src/IssuesPage.ts"
import { IN_A_LIST, ON_A_BOARD } from "../src/KeysList.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A list took S, P, A and M on a row, and the labels only by the pointer; L did nothing there, as it
// did nothing on an issue's page until IssueLabelKey. L opens the labels picker on the focused or
// selected rows, and the keys sheet says so. The board keeps L for the column beside.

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
		board.labels.create({ id: "l_bug", name: "Bug", color: "red" }, person(BEA, 1), "l1")
		board.issues.file({ id: "issue_a", title: "Fix the login" }, person(BEA, 2), "k1")
		board.issues.file({ id: "issue_b", title: "Mend the logout" }, person(BEA, 3), "k2")
	})

const press = <E, R>(
	page: { readonly press: (key: string) => Effect.Effect<void, E, R> },
	key: string,
) => Effect.andThen(page.press(key), TestHost.settle)

describe("L on a row of the issue list", () => {
	it("opens the labels picker, and a label picked goes on the row", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheList, {})
			yield* page.expect(Locator.text("Fix the login")).toExist()
			yield* page.focus(HtmlLocator.role("link", { name: "Inbox" }))
			yield* press(page, "j")
			yield* press(page, "l")
			yield* page.click(HtmlLocator.role("menuitemcheckbox", { name: "Bug" }))
			// the newest is first: Mend the logout
			assert.deepStrictEqual(board.issues.get("issue_b")?.labels, ["l_bug"])
			assert.deepStrictEqual(board.issues.get("issue_a")?.labels, [])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is in the list's keys, and the board keeps L for its column", () => {
		assert.strictEqual(
			IN_A_LIST.find((entry) => entry.keys.includes("l"))?.does,
			"Change labels on the focused or selected issues",
		)
		assert.isFalse(ON_A_BOARD.some((entry) => entry.does.includes("labels")))
	})
})
