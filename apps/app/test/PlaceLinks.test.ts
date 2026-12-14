import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestClock } from "effect/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { InboxSubject } from "../src/InboxSubject.ts"
import { NowProvider } from "../src/Now.ts"
import { atMessage } from "../src/routes.ts"
import { Search } from "../src/Search.ts"
import { StarredLinks } from "../src/Stars.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"
import type { Board } from "@kira/board/Board"

// Search, an inbox notice and a star each link a record to its own page through the one
// record → address mapping (routes.ts placeRoute): a row, a design and a whiteboard included.

const ADA = "ada@example.com"

/** A row, a design and a whiteboard, each named "Launch …", and a person to tell Bea of them. */
const launch = (board: Board) => {
	board.people.invite(ADA, person(BEA, 1))
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.tables.create({ id: "t1", title: "Launch tasks" }, person(BEA, 2), "k-t1")
	board.tables.addField("t1", { id: "f_name", name: "Name", kind: "text" }, person(BEA, 3), "k-f")
	board.tables.addRow(
		{ id: "r1", table: "t1", cells: { f_name: "Launch post" } },
		person(BEA, 4),
		"k-r1",
	)
	board.docs.create({ id: "f1", kind: "design", title: "Launch screen" }, person(BEA, 5), "k-f1")
	board.docs.create(
		{ id: "w1", kind: "whiteboard", title: "Launch sketch" },
		person(BEA, 6),
		"k-w1",
	)
}

const ThePalette = Html.component({
	name: "ThePalette",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () =>
				ToastProvider(h, { props: {}, view: () => Search(h, { key: "search", props: {} }) }),
		}),
})

/** The panel beside the inbox, as the shell draws it, for one notice. */
const subject = (notice: string) =>
	Html.component({
		name: "TheSubject",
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
									InboxSubject(h, {
										key: "subject",
										props: { notice, shows: "all", site: "https://kira.test" },
									}),
							}),
					}),
			}),
	})

describe("a record links to its own page", () => {
	it("in search: a row, a design and a whiteboard", async () => {
		const { layer } = world(launch)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ThePalette, {})
			yield* page.press("k", { meta: true })
			yield* page.type(HtmlLocator.role("searchbox", { name: "Search" }), "launch")
			yield* TestClock.adjust("200 millis")
			yield* TestHost.settle
			yield* page
				.expect(HtmlLocator.role("option", { name: /^Launch post/u }))
				.toHaveAttribute("href", "/row/r1")
			yield* page
				.expect(HtmlLocator.role("option", { name: /^Launch screen/u }))
				.toHaveAttribute("href", "/design/f1")
			yield* page
				.expect(HtmlLocator.role("option", { name: /^Launch sketch/u }))
				.toHaveAttribute("href", "/whiteboard/w1")
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})

	it("from an inbox notice: a row, a design and a whiteboard, at the message", async () => {
		const { board, layer } = world((board) => {
			launch(board)
			for (const [id, home] of [
				["m-row", "r1"],
				["m-design", "f1"],
				["m-board", "w1"],
			] as const) {
				board.messages.post(
					{ id, homeType: home === "r1" ? "row" : "doc", home, body: `@${BEA} can you look?` },
					person(ADA, 7),
					id,
				)
			}
		})
		const notices = board.notices.inbox(BEA).entries
		for (const [home, href] of [
			["r1", `/row/r1${atMessage("m-row")}`],
			["f1", `/design/f1${atMessage("m-design")}`],
			["w1", `/whiteboard/w1${atMessage("m-board")}`],
		] as const) {
			const notice = notices.find((each) => each.subject === home)
			assert.isDefined(notice, `a notice about ${home}`)
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(subject(String(notice?.id)), {})
				yield* page
					.expect(HtmlLocator.role("link", { name: "Open on its own" }))
					.toHaveAttribute("href", href)
			}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
		}
	})

	it("from a star: an issue, a project and a doc; a row, a design or a whiteboard takes none", async () => {
		const { board, layer } = world((board) => {
			launch(board)
			board.issues.file({ id: "i", title: "Fix login" }, person(BEA, 7), "k-i")
			board.projects.create({ id: "p", title: "Launch" }, person(BEA, 7), "k-p")
			board.docs.create({ id: "doc_a", title: "Plan", text: "" }, person(BEA, 7), "k-d")
			for (const [type, id] of [
				["issue", "i"],
				["project", "p"],
				["doc", "doc_a"],
			] as const) {
				board.stars.star(type, id, person(BEA, 8))
			}
		})
		// the board takes a doc's star only for a doc: no star to link for a design or a whiteboard
		assert.throws(() => board.stars.star("doc", "f1", person(BEA, 9)))
		assert.throws(() => board.stars.star("doc", "w1", person(BEA, 9)))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(StarredLinks, { current: null })
			const favorites = HtmlLocator.role("region", { name: "Favorites" })
			yield* page
				.expect(Locator.inside(favorites, HtmlLocator.role("link", { name: "Plan" })))
				.toHaveAttribute("href", "/doc/doc_a")
			yield* page
				.expect(Locator.inside(favorites, HtmlLocator.role("link", { name: /Fix login/u })))
				.toHaveAttribute("href", "/issue/KIR-1/fix-login")
			yield* page
				.expect(
					Locator.inside(
						HtmlLocator.role("region", { name: "Projects" }),
						HtmlLocator.role("link", { name: /Launch/u }),
					),
				)
				.toHaveAttribute("href", "/project/p")
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})
