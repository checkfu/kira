import { repoFrom } from "@kira/board/Projects"
import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { afterEach, assert, describe, it, vi } from "vitest"
import { CreateProject } from "../src/Kira.ts"
import { NewCodeProject, TakesCaret } from "../src/NewCodeProject.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// New project: a repository address pasted in makes a Code project. A wrong
// address is refused with what to do; an address another project already has
// opens that project instead of making a second.

const repoFromCase = (typed: string): string | undefined => repoFrom(typed)

describe("a new project from a repository address", () => {
	it("reads addresses with a trailing slash or a .git ending, and shorthand is not an address", () => {
		assert.strictEqual(repoFromCase("https://github.com/acme/web/"), "https://github.com/acme/web")
		assert.strictEqual(
			repoFromCase("https://github.com/acme/web.git"),
			"https://github.com/acme/web",
		)
		assert.strictEqual(repoFromCase("https://github.com/acme/web"), "https://github.com/acme/web")
		assert.strictEqual(repoFromCase("acme/web"), undefined)
		assert.strictEqual(repoFromCase("https://gitlab.com/acme/web"), undefined)
	})

	it("refuses a wrong address, and says what to paste instead", async () => {
		const { layer } = world()
		const Stage = Html.component({
			name: "Stage",
			model: Schema.Struct({}),
			message: StageMessage,
		}).make({
			init: () => ({}),
			update: ($) => $.model,
			view: (h) =>
				LocaleProvider(h, {
					props: { locale: "en", labels: KIRA_WORDS },
					view: () => NewCodeProject(h, { key: "page", props: {} }),
				}),
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			const box = HtmlLocator.role("textbox", { name: "Repository address" })
			yield* page.type(box, "acme/web")
			yield* page
				.expect(
					Locator.text("Paste a GitHub repository address, like https://github.com/owner/repo."),
				)
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("opens with the caret in its field, and Enter there says what to paste, not nothing", async () => {
		const { layer } = world()
		const Stage = Html.component({
			name: "Stage",
			model: Schema.Struct({}),
			message: StageMessage,
		}).make({
			init: () => ({}),
			update: ($) => $.model,
			view: (h) =>
				LocaleProvider(h, {
					props: { locale: "en", labels: KIRA_WORDS },
					view: () => NewCodeProject(h, { key: "page", props: {} }),
				}),
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			// the caret is in its one field as the page opens
			yield* page.expectMount(
				HtmlLocator.role("textbox", { name: "Repository address" }),
				TakesCaret(),
			)
			yield* page.submit(HtmlLocator.role("form", { name: "New project" }))
			yield* page.expect(Locator.text("Paste the repository's address first.")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("a project that has the address is opened, not made twice", async () => {
		const { layer, board } = world((made) => {
			made.people.join(BEA, "Bea", person(BEA, 1))
			made.projects.create({ id: "p1", title: "Web", code: true }, person(BEA, 2), "k1")
			made.projects.edit("p1", "repo", null, "https://github.com/acme/web", person(BEA, 2), "k1r")
		})
		const Stage = Html.component({
			name: "StageTaken",
			model: Schema.Struct({}),
			message: StageMessage,
		}).make({
			init: () => ({}),
			update: ($) => $.model,
			view: (h) =>
				LocaleProvider(h, {
					props: { locale: "en", labels: KIRA_WORDS },
					view: () => NewCodeProject(h, { key: "page", props: {} }),
				}),
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			const box = HtmlLocator.role("textbox", { name: "Repository address" })
			yield* page.type(box, "https://github.com/acme/web")
			yield* page.expect(Locator.text("Web already exists.")).toExist()
			const open = HtmlLocator.role("button", { name: "Open it" })
			yield* page.expect(open).toExist()
			// the create button is off: nothing is made twice
			yield* page.expect(HtmlLocator.role("button", { name: "Create" })).toBeDisabled()
			assert.strictEqual(board.projects.get("p1")?.title, "Web")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	/** The page, in a kira with nothing yet. */
	const Making = () =>
		Html.component({
			name: "StageCreate",
			model: Schema.Struct({}),
			message: StageMessage,
		}).make({
			init: () => ({}),
			update: ($) => $.model,
			view: (h) =>
				LocaleProvider(h, {
					props: { locale: "en", labels: KIRA_WORDS },
					view: () => NewCodeProject(h, { key: "page", props: {} }),
				}),
		})

	/** What GitHub's API answers for the repository, as the page asks it. */
	const githubAnswers = (status: number | "down") => {
		const asked: Array<string> = []
		vi.stubGlobal("fetch", (given: string | URL | Request) => {
			asked.push(typeof given === "string" ? given : "url" in given ? given.url : given.href)
			return status === "down"
				? Promise.reject(new Error("offline"))
				: Promise.resolve(new Response("{}", { status }))
		})
		return asked
	}
	const made = (board: ReturnType<typeof world>["board"]) =>
		board.projects
			.list({ code: true, archived: true }, { take: 20 })
			.entries.map((each) => [each.title, each.repo, each.code])

	afterEach(() => vi.unstubAllGlobals())

	it("makes a project on the repository of a project that has issues", async () => {
		const repo = "https://github.com/acme/web"
		const { board, layer } = world((made) => {
			made.projects.create({ id: "p1", title: "Web", repo }, person(BEA, 2), "k1")
		})
		githubAnswers(200)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Making(), {})
			yield* page.type(HtmlLocator.role("textbox", { name: "Repository address" }), repo)
			yield* page.expect(Locator.text("Web already exists.")).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Create" }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(made(board), [["acme/web", repo, true]])
	})

	it("keeps the submitted address until project creation finishes", async () => {
		const { layer } = world()
		githubAnswers(200)
		const pending = CreateProject.toLayer(Effect.succeed(() => Effect.never))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Making(), {})
			const box = HtmlLocator.role("textbox", { name: "Repository address" })
			yield* page.type(box, "https://github.com/acme/web")
			yield* page.click(HtmlLocator.role("button", { name: "Create" }))
			yield* page.expect(box).toBeDisabled()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, pending)), Effect.runPromise)
	})

	it("creates a Code project named after the repository, once GitHub shows it", async () => {
		const { board, layer } = world((made) => {
			made.people.join(BEA, "Bea", person(BEA, 1))
		})
		const asked = githubAnswers(200)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Making(), {})
			const box = HtmlLocator.role("textbox", { name: "Repository address" })
			yield* page.type(box, "https://github.com/acme/web")
			yield* page.click(HtmlLocator.role("button", { name: "Create" }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(asked, ["https://api.github.com/repos/acme/web"])
		assert.deepStrictEqual(made(board), [["acme/web", "https://github.com/acme/web", true]])
	})

	it("says a repository GitHub does not show, makes nothing, and makes it only when asked to anyway", async () => {
		const { board, layer } = world((made) => {
			made.people.join(BEA, "Bea", person(BEA, 1))
		})
		githubAnswers(404)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Making(), {})
			const box = HtmlLocator.role("textbox", { name: "Repository address" })
			yield* page.type(box, "https://github.com/acme/web")
			yield* page.click(HtmlLocator.role("button", { name: "Create" }))
			yield* page
				.expect(Locator.text("kira can't see https://github.com/acme/web", { exact: false }))
				.toExist()
			assert.deepStrictEqual(made(board), [])
			yield* page.click(HtmlLocator.role("button", { name: "Make the project anyway" }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(made(board), [["acme/web", "https://github.com/acme/web", true]])
	})

	it("makes the project where GitHub cannot be asked, as it did before", async () => {
		const { board, layer } = world((made) => {
			made.people.join(BEA, "Bea", person(BEA, 1))
		})
		githubAnswers("down")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Making(), {})
			const box = HtmlLocator.role("textbox", { name: "Repository address" })
			yield* page.type(box, "https://github.com/acme/web")
			yield* page.click(HtmlLocator.role("button", { name: "Create" }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(made(board), [["acme/web", "https://github.com/acme/web", true]])
	})
})
