import { repoFrom } from "@kira/board/Projects"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { NewWorkspace } from "../src/NewWorkspace.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// New workspace: a repository address pasted in makes a Code workspace. A wrong
// address is refused with what to do; an address another project already has
// opens that project instead of making a second.

const repoFromCase = (typed: string): string | undefined => repoFrom(typed)

describe("a new workspace from a repository address", () => {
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
					view: () => NewWorkspace(h, { key: "page", props: {} }),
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

	it("Enter on an empty field says what to paste, not nothing", async () => {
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
					view: () => NewWorkspace(h, { key: "page", props: {} }),
				}),
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.submit(HtmlLocator.role("form", { name: "New workspace" }))
			yield* page.expect(Locator.text("Paste the repository's address first.")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("a project that has the address is opened, not made twice", async () => {
		const { layer, board } = world((made) => {
			made.people.join(BEA, "Bea", person(BEA, 1))
			made.projects.create({ id: "p1", title: "Web" }, person(BEA, 2), "k1")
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
					view: () => NewWorkspace(h, { key: "page", props: {} }),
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

	it("creates a Code workspace named after the repository", async () => {
		const { board, layer } = world((made) => {
			made.people.join(BEA, "Bea", person(BEA, 1))
		})
		const Stage = Html.component({
			name: "StageCreate",
			model: Schema.Struct({}),
			message: StageMessage,
		}).make({
			init: () => ({}),
			update: ($) => $.model,
			view: (h) =>
				LocaleProvider(h, {
					props: { locale: "en", labels: KIRA_WORDS },
					view: () => NewWorkspace(h, { key: "page", props: {} }),
				}),
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			const box = HtmlLocator.role("textbox", { name: "Repository address" })
			yield* page.type(box, "https://github.com/acme/web")
			yield* page.click(HtmlLocator.role("button", { name: "Create" }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const created = board.projects.list({ code: true, archived: true }, { take: 20 })
		assert.deepStrictEqual(
			created.entries.map((each) => [each.title, each.repo, each.code]),
			[["acme/web", "https://github.com/acme/web", true]],
		)
	})
})
