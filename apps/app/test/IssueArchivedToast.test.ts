import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { EditIssues } from "../src/Kira.ts"
import { UndoArchive } from "../src/ArchivedToast.ts"
import { IssuesPage } from "../src/IssuesPage.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, world } from "./world.ts"

// SEEN in a walk of the issue list at 1440: archiving an issue took it off the list and said
// nothing: the way back was ⌘Z, or the archived view. The notice says it, with Undo, that brings
// them back: as the notice of a filed issue says it with Open.

const Navigation = UiSchema.TaggedEnum({ Leave: {} })
const TheList = Html.component({
	name: "TheList",
	model: Schema.Struct({ left: Schema.Boolean }),
	message: Navigation,
}).make({
	init: () => ({ left: false }),
	update: ($) => $.evolve({ left: true }),
	view: (h, model) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () =>
				NowProvider(h, {
					key: "now",
					view: () =>
						Toaster(h, {
							children: [
								UndoArchive(h, { key: "undo-archive" }),
								h.div.children(
									h.nav.children(h.a.attrs({ href: "/inbox" }).children("Inbox")),
									h.button.on("click", Navigation.Leave()).children("Projects"),
									model.left
										? h.h1.children("Projects page")
										: IssuesPage(h, {
												key: "page",
												props: { project: null, list: "all", layout: "list" },
											}),
								),
							],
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
	page: { readonly press: (key: string) => Effect.Effect<void, E, R> },
	key: string,
) => Effect.andThen(page.press(key), TestHost.settle)

describe("archiving from the issue list", () => {
	const archiveAndUndo = (leave = false) =>
		Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheList, {})
			yield* page.expect(Locator.text("Fix the login")).toExist()
			yield* page.focus(HtmlLocator.role("link", { name: "Inbox" }))
			yield* press(page, "j")
			yield* press(page, "x")
			yield* press(page, "j")
			yield* press(page, "x")
			yield* page.click(HtmlLocator.role("button", { name: "Actions" }))
			yield* TestHost.settle
			yield* page.click(Locator.text("Archive 2 issues"))
			yield* TestHost.settle
			yield* page.expect(Locator.text("Fix the login")).toBeAbsent()
			yield* page.expect(Locator.text("Archived 2 issues")).toExist()
			if (leave) {
				yield* page.click(Locator.text("Projects"))
				yield* TestHost.settle
				yield* page.expect(Locator.text("Projects page")).toExist()
			}
			yield* page.click(HtmlLocator.role("button", { name: "Undo" }))
			yield* TestHost.settle
			return page
		})
	it("says so with Undo, and Undo brings the issues back", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* archiveAndUndo()
			yield* page.expect(Locator.text("Fix the login")).toExist()
			yield* page.expect(Locator.text("Mend the logout")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("restores both issues after leaving the list", async () => {
		const { board, layer } = seeded()
		await archiveAndUndo(true).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		for (const id of ["issue_a", "issue_b"]) {
			assert.strictEqual(board.issues.get(id)?.archived, false)
		}
	})
	it.each(["issue_a", "issue_b"])(
		"counts both replies when undoing the archive fails for %s",
		async (failed) => {
			const { board, layer } = seeded()
			const mixed = EditIssues.toLayer(
				Effect.succeed(({ edits }) =>
					Effect.sync(() =>
						edits.map(({ id, field, was, to }) => {
							if (to === false && id === failed) {
								return { id, reason: "Not now." }
							}
							board.issues.edit(
								id,
								field,
								was,
								to,
								person(BEA, to === true ? 4 : 5),
								`edit-${id}-${to === true ? "archive" : "undo"}`,
							)
							return { id, reason: null }
						}),
					),
				),
			)
			await Effect.gen(function* () {
				const page = yield* archiveAndUndo()
				yield* page
					.expect(HtmlLocator.role("dialog", { name: "1 of 2 issues were not changed. Not now." }))
					.toExist()
				for (const id of ["issue_a", "issue_b"]) {
					assert.strictEqual(board.issues.get(id)?.archived, id === failed)
				}
			}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, mixed)), Effect.runPromise)
		},
	)
})
