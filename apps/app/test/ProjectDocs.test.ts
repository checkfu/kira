import { Refused } from "@kira/board/Refused"
import { ProjectGet } from "../src/Kira.ts"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { factsOf } from "../src/doc/Entries.ts"
import { projectTree, ProjectDocs } from "../src/ProjectDocs.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A project's Docs tab, on a real board in memory.

const stage = Html.component({
	name: "TheProjectDocs",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	// under the toasts, as the shell draws it: the project's bar says what its actions did there
	view: (h) =>
		ToastProvider(h, {
			props: {},
			view: () => ProjectDocs(h, { key: "docs", props: { id: "p1" } }),
		}),
})

const seeded = () =>
	world((board) => {
		board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 1), "k1")
		board.projects.create({ id: "p2", title: "Elsewhere" }, person(BEA, 1), "k2")
		const doc = (id: string, title: string, at: Record<string, string>) =>
			board.docs.create({ id, title, ...at }, person(BEA, 2), `make:${id}`)
		doc("doc_plan", "Plan", { project: "p1" })
		doc("doc_steps", "Steps", { home: "doc:doc_plan" })
		doc("doc_notes", "Notes", { project: "p1" })
		doc("doc_other", "Other project's", { project: "p2" })
		board.tables.create({ id: "t1", title: "Launch tasks", project: "p1" }, person(BEA, 3), "k-t1")
		board.tables.create({ id: "t2", title: "Other tasks", project: "p2" }, person(BEA, 3), "k-t2")
	})

/** A listed doc of project p1, sitting at `home`. */
const listed = (id: string, home: string | null) => ({
	id,
	kind: "doc" as const,
	title: id,
	home,
	project: "p1",
	icon: null,
	cover: null,
	createdBy: BEA,
	archived: false,
	createdAt: 1,
	updatedAt: 1,
})

describe("a project's docs", () => {
	it("lists the project's docs as a tree, the docs inside each under it, and nobody else's", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage, {})
			const list = HtmlLocator.role("list", { name: "Docs" })
			yield* page
				.expect(Locator.inside(list, HtmlLocator.role("link", { name: "Plan" })))
				.toHaveAttribute("href", "/doc/doc_plan")
			yield* page
				.expect(Locator.inside(list, HtmlLocator.role("link", { name: "Steps" })))
				.toExist()
			yield* page
				.expect(Locator.inside(list, HtmlLocator.role("link", { name: "Notes" })))
				.toExist()
			yield* page.expect(HtmlLocator.role("link", { name: "Other project's" })).toBeAbsent()
			yield* page
				.expect(HtmlLocator.role("link", { name: "Docs" }))
				.toHaveAttribute("aria-current", "page")
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("lists the tables that name the project among its docs, and starts one in it", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage, {})
			const tables = HtmlLocator.role("list", { name: "Docs" })
			yield* page
				.expect(Locator.inside(tables, HtmlLocator.role("link", { name: "Launch tasks" })))
				.toHaveAttribute("href", "/table/t1")
			yield* page.expect(HtmlLocator.role("link", { name: "Other tasks" })).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "New table or import" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Table" }))
			const made = board.tables.list("p1").find((table) => table.id !== "t1")
			assert.strictEqual(made?.title, "Untitled table")
			// it starts with a Name field, the title column of its page
			assert.deepStrictEqual(
				made?.fields.map((field) => [field.name, field.kind]),
				[["Name", "text"]],
			)
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("draws each doc after the one it sits in, a level further in", () => {
		assert.deepStrictEqual(
			projectTree([
				listed("a", null),
				listed("b", null),
				listed("a1", "doc:a"),
				listed("a11", "doc:a1"),
			]).map(({ entry, level }) => `${factsOf(entry).id}:${level}`),
			["a:0", "a1:1", "a11:2", "b:0"],
		)
	})

	it("says so when the project has no docs yet", async () => {
		const { layer } = world((board) => {
			board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 1), "k1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage, {})
			yield* page.expect(Locator.text("No docs in this project yet")).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "New doc" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})

it("offers a way back instead of creation in a missing project", async () => {
	await Effect.gen(function* () {
		const page = yield* HtmlPlay.make(stage, {})
		yield* page.expect(Locator.text("There's no such project")).toExist()
		yield* page
			.expect(HtmlLocator.role("link", { name: "Go to Projects" }))
			.toHaveAttribute("href", "/projects")
		yield* page.expect(HtmlLocator.role("button", { name: /^New (issue|doc|table)/u })).toBeAbsent()
	}).pipe(Effect.scoped, Effect.provide(world().layer), Effect.runPromise)
})

it("retries a failed project read before offering an empty docs tab", async () => {
	const { board, layer } = world((b) => {
		b.projects.create({ id: "p1", title: "Launch" }, person(BEA, 1), "k1")
	})
	const project = board.projects.get("p1")
	assert.isDefined(project)
	let offline = true
	const detail = ProjectGet.toLayer(
		Effect.succeed(() =>
			offline
				? Effect.fail(new Refused({ tag: "Unavailable", message: "Offline" }))
				: Effect.succeed({ project, history: [], earlier: null, outside: [], links: [], left: [] }),
		),
	)
	await Effect.gen(function* () {
		const page = yield* HtmlPlay.make(stage, {})
		yield* page.expect(Locator.text("No docs in this project yet")).toBeAbsent()
		yield* page.expect(Locator.text("There's no such project")).toBeAbsent()
		offline = false
		yield* page.click(HtmlLocator.role("button", { name: "Try again" }))
		yield* page.expect(Locator.text("No docs in this project yet")).toExist()
	}).pipe(Effect.scoped, Effect.provide([layer, detail]), Effect.runPromise)
})
