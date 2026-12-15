import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { ISSUE_PAGE_KEYS } from "../src/issue/Keys.ts"
import { IssuePage } from "../src/IssuePage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN by a tester: on an archived issue S still opened the status picker, and a click on a
// property opened its picker too; a pick did nothing and the menu stayed open. An archived
// issue's page takes no change, by a key or a click: only the keys that read or move work.
// SEEN again: its properties were still buttons (a hover, a pointer, a press that did nothing).
// They are drawn as they read, and no control at all, until Restore.

const TheIssue = Html.component({
	name: "TheIssue",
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
						Toaster(h, { children: [IssuePage(h, { key: "page", props: { number: 1 } })] }),
				}),
		}),
})

const issue = (archived: boolean) =>
	world((board) => {
		board.issues.file({ id: "issue_a", title: "Ship it" }, person(BEA, 2), "k1")
		if (archived) {
			board.issues.edit("issue_a", "archived", false, true, person(BEA, 3), "k2")
		}
	})

const statusPicker = HtmlLocator.label("Change status…")
const statusButton = HtmlLocator.role("button", { name: "Status: Backlog" })
const statusRead = Locator.attr("title", "Status: Backlog")
const priorityButton = HtmlLocator.role("button", { name: "Priority: No priority" })

describe("an archived issue's keys and properties", () => {
	it("S opens no picker, and its properties read with no control to press", async () => {
		const { board, layer } = issue(true)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* page.expect(statusRead).toExist()
			yield* page.expect(statusButton).toBeAbsent()
			yield* page.expect(priorityButton).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "Add a property" })).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "Due date: No due date" })).toBeAbsent()
			yield* page.press("s")
			yield* page.expectIgnored()
			yield* TestHost.settle
			yield* page.expect(statusPicker).toBeAbsent()
			assert.strictEqual(board.issues.get("issue_a")?.status, "backlog")
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("binds only the keys that read or move, by the keys table", () => {
		const kept = ISSUE_PAGE_KEYS.filter((row) => !row.edits).map((row) => row.key)
		assert.deepStrictEqual(kept, ["j", "k", "Escape"])
	})

	it("on an issue not archived, S still opens the status picker", async () => {
		const { layer } = issue(false)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* page.expect(statusButton).toExist()
			yield* page.press("s")
			yield* TestHost.settle
			yield* page.expect(statusPicker).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})
