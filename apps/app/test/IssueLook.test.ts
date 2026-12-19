import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { IssuesPage } from "../src/IssuesPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { recordKeyWidth } from "../src/ui/uicontext/components/RecordMarks.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN: an issue's key was in one font in the list and another on the board, its time left a size
// apart, and its project a status ring in one and a cube in the other. One part draws each now, so
// the two can't come to differ again.

const issuesAs = (layout: "list" | "board") =>
	Html.component({ name: "TheIssues", model: Schema.Struct({}), message: StageMessage }).make({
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
									IssuesPage(h, { key: "page", props: { project: null, list: "all", layout } }),
							}),
					}),
			}),
	})

const classesOf = (node: Locator.Node | undefined) =>
	String(node?.attrs?.["class"] ?? "")
		.split(" ")
		.filter((name) => name !== "")

/** How the key, the time left and the project of the one issue are drawn: each part's classes. */
const lookOf = async (layout: "list" | "board") => {
	const { layer } = world((board) => {
		board.slas.keep(
			{ id: "s1", project: null, conditions: [], to: "done", hours: 4 },
			person(BEA, Date.now() - 2),
			"s",
		)
		board.projects.create(
			{ id: "p1", title: "Launch", status: "started" },
			person(BEA, Date.now() - 1),
			"p",
		)
		board.issues.file({ id: "i1", title: "Ship it", project: "p1" }, person(BEA, Date.now()), "i")
	})
	const found = { key: [""], time: [""], project: [""] }
	await Effect.gen(function* () {
		const page = yield* HtmlPlay.make(issuesAs(layout), {})
		yield* page
			.expect(
				Locator.make("the project's chip, its status said on hover", (root) => {
					const all = Locator.elements(root)
					const chips = all.filter((node) => node.attrs?.["title"] === "Launch, In Progress")
					found.project = classesOf(chips.at(0))
					found.key = classesOf(all.findLast((node) => Locator.textOf(node) === "KIR-1"))
					// the innermost part that holds the clock and the words
					found.time = classesOf(
						all.findLast(
							(node) =>
								Locator.textOf(node) === "4h left" &&
								Locator.elements(node).some((each) => each.tag === "svg"),
						),
					)
					return chips
				}),
			)
			.toHaveCount(1)
	}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	return found
}

describe("an issue in the list and on the board", () => {
	it("draws its key and the time left the same way, and its project calmly in the list", async () => {
		const board = await lookOf("board")
		const list = await lookOf("list")
		for (const part of ["key", "time", "project"] as const) {
			assert.isNotEmpty(board[part], part)
		}
		// the list also places the key in its own column, which adds to its look and changes none of it
		assert.includeMembers(list.key, board.key)
		assert.deepStrictEqual(list.time, board.time)
		// the board keeps the project's chip; the list shows it as plain muted words (KIR-972), so a
		// row's title is what stands out
		assert.notDeepEqual(list.project, board.project)
	})

	it("gives the keys' column room for the widest, whatever its letters", () => {
		assert.strictEqual(recordKeyWidth([]), "0ch")
		assert.strictEqual(recordKeyWidth(["KIR-7", "KIR-71"]), recordKeyWidth(["KIR-71"]))
		assert.isAbove(
			Number.parseInt(recordKeyWidth(["WWWWW-1"]), 10),
			Number.parseInt(recordKeyWidth(["IIIII-1"]), 10),
		)
	})
})
