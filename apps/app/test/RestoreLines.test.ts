import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { saidOf } from "../src/ActivityFeed.ts"
import { otherSaid } from "../src/bots/Changes.ts"
import { ProjectPage } from "../src/ProjectPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN on a stage: a project's Activity said "Ben archived the project" and never "restored the
// project", before or after a reload. Every record that can be archived and restored says both,
// where its activity is drawn: an issue's and a project's on their pages, the rest among the
// changes a person or a bot made.

const BEN = "ben@example.com"

const TheProject = Html.component({
	name: "TheProject",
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
							view: () => ProjectPage(h, { key: "page", props: { id: "p1" } }),
						}),
				}),
		}),
})

const ARCHIVED = Locator.text("archived the project", { exact: false })
const RESTORED = Locator.text("restored the project", { exact: false })

describe("a project's Activity", () => {
	it("says who archived it and who restored it, and still does after a reload", async () => {
		const { layer } = world((board) => {
			board.people.invite(BEN, person(BEA, 1))
			board.people.join(BEN, "Ben", person(BEN, 1))
			board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 2), "k1")
			board.projects.edit("p1", "archived", false, true, person(BEN, 3), "k2")
		})
		const services = withOutside(layer)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProject, {})
			yield* page.expect(ARCHIVED).toExist()
			yield* page.expect(RESTORED).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Restore" }))
			yield* page.expect(ARCHIVED).toExist()
			yield* page.expect(RESTORED).toExist()
		}).pipe(Effect.scoped, Effect.provide(services), Effect.runPromise)
		// a reload: the page drawn again, from what the board keeps
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProject, {})
			yield* page.expect(ARCHIVED).toExist()
			yield* page.expect(RESTORED).toExist()
		}).pipe(Effect.scoped, Effect.provide(services), Effect.runPromise)
		// two pages drawn in turn
	}, 20_000)
})

describe("a project archived and restored on its page", () => {
	it("says both in its Activity as they happen: the header's Archive, then the banner's Restore", async () => {
		const { board, layer } = world((board) => {
			board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 2), "k1")
		})
		const header = HtmlLocator.role("toolbar", { name: "Project" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProject, {})
			yield* page.click(Locator.inside(header, HtmlLocator.role("button", { name: "More" })))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Archive project" }))
			yield* page.expect(ARCHIVED).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Restore" }))
			assert.isFalse(board.projects.get("p1")?.archived)
			yield* page.expect(RESTORED).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})

/** A record archived at 10 and restored at 20, through `set`, with idempotency keys from `key`. */
const both = (key: string, set: (was: boolean, to: boolean, at: number, key: string) => void) => {
	set(false, true, 10, `${key}-archive`)
	set(true, false, 20, `${key}-restore`)
}
const by = (at: number) => person(BEA, at)

describe("an archive and a restore, in words, for every kind", () => {
	it("reads 'archived the …' and 'restored the …' for each record a person archives", () => {
		const { board } = world((board) => {
			board.issues.file({ id: "i1", title: "Fix the login" }, person(BEA, 2), "c-issue")
			board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 2), "c-project")
			board.docs.create({ id: "d1", title: "Plan" }, person(BEA, 2), "c-doc")
			board.docs.create({ id: "g1", kind: "design", title: "Home" }, person(BEA, 2), "c-design")
			board.docs.create({ id: "w1", kind: "whiteboard", title: "Sketch" }, person(BEA, 2), "c-wb")
			board.tables.create({ id: "t1", title: "Hires" }, person(BEA, 2), "c-table")
			board.tables.addRow({ id: "r1", table: "t1", cells: {} }, person(BEA, 2), "c-row")
			board.channels.create({ id: "ch1", title: "launch" }, person(BEA, 2), "c-channel")
			board.automations.create({ id: "a1", title: "Weekly notes" }, person(BEA, 2), "c-auto")
		})
		both("issue", (was, to, at, key) => board.issues.edit("i1", "archived", was, to, by(at), key))
		both("project", (was, to, at, key) =>
			board.projects.edit("p1", "archived", was, to, by(at), key),
		)
		for (const id of ["d1", "g1", "w1"]) {
			both(id, (was, to, at, key) => board.docs.edit(id, "archived", was, to, by(at), key))
		}
		both("table", (was, to, at, key) => board.tables.edit("t1", "archived", was, to, by(at), key))
		both("row", (was, to, at, key) => board.tables.editRow("r1", "archived", was, to, by(at), key))
		both("channel", (was, to, at, key) =>
			board.channels.edit("ch1", "archived", was, to, by(at), key),
		)
		both("automation", (was, to, at, key) =>
			board.automations.edit("a1", "archived", was, to, by(at), key),
		)
		const said = board.undoGroups
			.changes({ by: BEA, from: 10, until: 30 }, by(40))
			.flatMap((line) =>
				line.field !== "archived"
					? []
					: [
							line.type === "issue" || line.type === "project"
								? saidOf(line, { what: line.type, fields: [] }, [])
								: otherSaid(line),
						],
			)
		for (const what of [
			"issue",
			"project",
			"doc",
			"design",
			"whiteboard",
			"table",
			"row",
			"channel",
			"automation",
		]) {
			assert.include(said, `archived the ${what}`)
			assert.include(said, `restored the ${what}`)
		}
	})
})

it("says what a doc and a design were renamed to", () => {
	const { board } = world((board) => {
		board.docs.create({ id: "d1", title: "Plan" }, person(BEA, 2), "c-doc")
		board.docs.create({ id: "g1", kind: "design", title: "Home" }, person(BEA, 2), "c-design")
	})
	board.docs.edit("d1", "title", "Plan", "The plan", by(10), "name")
	board.docs.edit("g1", "title", "Home", "Front page", by(11), "name-design")
	const said = board.undoGroups.changes({ by: BEA, from: 10, until: 30 }, by(40)).map(otherSaid)
	assert.sameMembers(said, ["renamed a doc to “The plan”", "renamed a design to “Front page”"])
})
