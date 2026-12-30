import { asking, refusal } from "@kira/board/Refused"
import type { Refused } from "@kira/board/Refused"
import { person } from "@kira/board/Values"
import { Deferred, Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { EditProject } from "../src/Kira.ts"
import { LiveIssues } from "../src/LiveIssues.ts"
import { NowProvider } from "../src/Now.ts"
import { NOT_SAVED, ProjectPage, typedOver, wasOf } from "../src/ProjectPage.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { sampleFilePicker } from "../src/ui/uicontext/components/FilePicker.core.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A project's name two people write: the first to save is kept. The second's save says the name
// was what their page showed as they began typing, not what the page re-read meanwhile, so the
// board refuses it, their words stay in the field, and the page says so. The same for its
// repository.

const SAM = "sam@example.com"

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
						Toaster(h, {
							children: [
								h.div.children(
									// what listens to the workspace's pulse, as in the app
									LiveIssues(h, { key: "live" }),
									ProjectPage(h, { key: "page", props: { id: "p1" } }),
								),
							],
						}),
				}),
		}),
})

const made = () =>
	world((board) => {
		board.people.invite(SAM, person(BEA, 1))
		board.people.join(SAM, "Sam", person(SAM, 1))
		board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 2), "k1")
	})

const name = HtmlLocator.role("textbox", { name: "Project name" })

const slowFirstEdit = () => {
	const { board, layer } = made()
	const first = Deferred.makeUnsafe<void, Refused>()
	let count = 0
	const edits = EditProject.toLayer(
		Effect.succeed(({ id, field, was, to }) => {
			const n = ++count
			const edit = asking(() => {
				if (typeof was === "object" && was !== null) {
					throw new Error("Unexpected date edit")
				}
				return board.projects.edit(id, field, was, to, person(BEA, 30 + n), `edit-${n}`)
			})
			return n === 1 ? Effect.andThen(Deferred.await(first), edit) : edit
		}),
	)
	return {
		board,
		first,
		layers: Layer.mergeAll(layer, sampleFilePicker(), TestClock.layer(), edits),
	}
}

describe("a project edit that comes back late", () => {
	it("saves the newer name after the board refuses a duplicate", async () => {
		const { board, first, layers } = slowFirstEdit()
		board.projects.create({ id: "p2", title: "Existing" }, person(BEA, 3), "k2")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProject, {})
			yield* page.type(name, "Existing")
			yield* page.change(name, "Existing")
			yield* page.type(name, "Later typing")
			yield* Deferred.succeed(first, undefined)
			yield* TestHost.settle
			yield* page.expect(Locator.text("You wrote: “Existing”")).toExist()
			yield* page.expect(name).toHaveValue("Later typing")
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			assert.strictEqual(board.projects.get("p1")?.title, "Later typing")
		}).pipe(Effect.scoped, Effect.provide(layers), Effect.runPromise)
	})

	it.each(["setting", "clearing"])(
		"saves the new address after %s a repository fails",
		async (action) => {
			const { board, first, layers } = slowFirstEdit()
			const repo = HtmlLocator.role("textbox", { name: "Repository" })
			const open = HtmlLocator.role("button", { name: /^Repository/u })
			const before = action === "setting" ? "https://github.com/acme/first" : ""
			const after = "https://github.com/acme/second"
			if (action === "clearing") {
				board.projects.edit(
					"p1",
					"repo",
					null,
					"https://github.com/acme/original",
					person(BEA, 3),
					"k2",
				)
			}
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheProject, {})
				yield* page.click(open)
				yield* page.type(repo, before)
				yield* page.change(repo, before)
				yield* page.click(open)
				yield* page.type(repo, after)
				yield* Deferred.fail(first, refusal("Unavailable"))
				yield* TestHost.settle
				if (action === "setting") {
					yield* page.expect(Locator.text(`You wrote: “${before}”`)).toExist()
				}
				yield* page.expect(repo).toHaveValue(after)
				yield* page.change(repo, after)
				assert.strictEqual(board.projects.get("p1")?.repo, after)
			}).pipe(Effect.scoped, Effect.provide(layers), Effect.runPromise)
		},
	)

	it("offers the name to copy if a paused save fails after leaving the field", async () => {
		const { first, layers } = slowFirstEdit()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProject, {})
			yield* page.type(name, "New name")
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			yield* page.change(name, "New name")
			yield* Deferred.fail(first, refusal("Unavailable"))
			yield* TestHost.settle
			yield* page.expect(Locator.text("You wrote: “New name”")).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Copy" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layers), Effect.runPromise)
	})

	it("can retry a refused autosave by leaving the field", async () => {
		const { board, first, layers } = slowFirstEdit()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProject, {})
			yield* page.type(name, "New name")
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			yield* Deferred.fail(first, refusal("Unavailable"))
			yield* TestHost.settle
			yield* page.expect(name).toHaveValue("New name")
			yield* page.change(name, "New name")
			assert.strictEqual(board.projects.get("p1")?.title, "New name")
		}).pipe(Effect.scoped, Effect.provide(layers), Effect.runPromise)
	})

	it("offers both names to copy if the project was archived", async () => {
		const { board, first, layers } = slowFirstEdit()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProject, {})
			yield* page.type(name, "First draft")
			yield* page.change(name, "First draft")
			yield* page.type(name, "Later typing")
			board.projects.edit("p1", "archived", false, true, person(SAM, 5), "archive")
			yield* Deferred.succeed(first, undefined)
			yield* TestHost.settle
			yield* page.expect(Locator.text("You wrote: “First draft”")).toExist()
			yield* page.expect(Locator.text("You wrote: “Later typing”")).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Copy" })).toHaveCount(2)
			yield* page.expect(name).toHaveValue("Launch")
		}).pipe(Effect.scoped, Effect.provide(layers), Effect.runPromise)
	})
})

/** The page hears that the board moved, and reads again. */
const heard = (pulse: Effect.Effect<unknown>) =>
	Effect.gen(function* () {
		yield* pulse
		yield* TestHost.settle
		yield* TestClock.adjust("2 seconds")
		yield* TestHost.settle
	})

describe("a project's name two people write", () => {
	it.each([
		["base_branch", "Set base branch", "Base branch", "main", "dev"],
		[
			"more_repos",
			"Add other repositories",
			"Other repositories",
			"https://github.com/acme/docs",
			"https://github.com/acme/api",
		],
		["setup_script", "Set up session folders", "Setup script", "echo first", "echo second"],
	] as const)(
		"holds a draft of %s if another editor saved first",
		async (field, opener, label, remote, local) => {
			const { board, layer, pulse } = world((made) => {
				made.projects.create(
					{ id: "p1", title: "Launch", repo: "https://github.com/acme/ui", code: true },
					person(BEA, 2),
					"k1",
				)
			})
			const button = (name: string) => HtmlLocator.role("button", { name })
			const box = HtmlLocator.role("textbox", { name: label })
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheProject, {})
				yield* page.click(button("Coding sessions"))
				yield* page.click(button(opener))
				yield* page.type(box, local)
				board.projects.edit("p1", field, null, remote, person(BEA, 4), "k3")
				yield* heard(pulse)
				yield* page.click(button("Save"))
				assert.strictEqual(board.projects.get("p1")?.[field], remote)
				yield* page.expect(box).toHaveValue(local)
			}).pipe(
				Effect.scoped,
				Effect.provide([layer, sampleFilePicker(), TestClock.layer()]),
				Effect.runPromise,
			)
		},
		30_000,
	)

	it("keeps a new spending limit when only effort was edited", async () => {
		const { board, layer, pulse } = world((made) => {
			made.projects.create({ id: "p1", title: "Launch", code: true }, person(BEA, 2), "k1")
		})
		const button = (name: string) => HtmlLocator.role("button", { name })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProject, {})
			yield* page.click(button("Coding sessions"))
			yield* page.click(button("Limit what each session may spend"))
			yield* page.change(HtmlLocator.label("Effort"), "high")
			board.projects.edit("p1", "spend_limit", null, 5_000_000, person(BEA, 4), "k3")
			yield* heard(pulse)
			yield* page.click(button("Save"))
			assert.strictEqual(board.projects.get("p1")?.effort, "high")
			assert.strictEqual(board.projects.get("p1")?.spend_limit, 5_000_000)
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, sampleFilePicker(), TestClock.layer()]),
			Effect.runPromise,
		)
	}, 30_000)
	it("keeps both the live prompt and the local draft after a teammate edits it", async () => {
		const { board, layer, pulse } = world((made) => {
			made.projects.create({ id: "p1", title: "Launch", code: true }, person(BEA, 2), "k1")
		})
		const original = JSON.stringify([{ name: "Check", text: "Check the code." }])
		const incoming = JSON.stringify([{ name: "Check", text: "Check the docs." }])
		board.projects.edit("p1", "prompts", null, original, person(BEA, 3), "k2")
		const button = (name: string) => HtmlLocator.role("button", { name })
		const text = HtmlLocator.label("Prompt's text")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProject, {})
			yield* page.click(button("Coding sessions"))
			yield* page.click(button("Edit Check"))
			yield* page.type(text, "Check the diff.")
			board.projects.edit("p1", "prompts", original, incoming, person(BEA, 4), "k3")
			yield* heard(pulse)
			yield* page.expect(Locator.text("Check the docs.")).toExist()
			yield* page.click(button("Save"))
			assert.strictEqual(board.projects.get("p1")?.prompts, incoming)
			yield* page.expect(text).toHaveValue("Check the diff.")
			yield* page
				.expect(Locator.text("This saved prompt changed or was removed.", { exact: false }))
				.toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, sampleFilePicker(), TestClock.layer()]),
			Effect.runPromise,
		)
	}, 30_000)
	it("keeps their name when a refused autosave is followed by blur without edits", async () => {
		const { board, layer, pulse } = made()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProject, {})
			yield* heard(pulse)
			yield* page.type(name, "Launch week")
			board.projects.edit("p1", "title", "Launch", "Spring launch", person(SAM, 30), "k-other")
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			yield* heard(pulse)
			yield* page.expect(Locator.text(NOT_SAVED.title)).toExist()
			yield* page.change(name, "Launch week")
			assert.strictEqual(board.projects.get("p1")?.title, "Spring launch")
			yield* page.expect(name).toHaveValue("Launch week")
			yield* page.expect(Locator.text(NOT_SAVED.title)).toExist()
			yield* page.type(name, "Launch week one")
			yield* page.change(name, "Launch week one")
			assert.strictEqual(board.projects.get("p1")?.title, "Launch week one")
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, sampleFilePicker(), TestClock.layer()]),
			Effect.runPromise,
		)
	})

	it("keeps the first one's when the second leaves the field after the page re-read it", async () => {
		const { board, layer, pulse } = made()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProject, {})
			yield* page.expect(name).toHaveValue("Launch")
			yield* page.type(name, "Launch week")
			// someone else names it while this one is still typing, and the page hears of it
			board.projects.edit("p1", "title", "Launch", "Spring launch", person(SAM, 30), "k-other")
			yield* heard(pulse)
			yield* page.type(name, "Launch week one")
			yield* page.change(name, "Launch week one")
			yield* heard(pulse)
			// theirs is kept, and was never replaced
			assert.strictEqual(board.projects.get("p1")?.title, "Spring launch")
			// this person is told, and their words are still in the field
			yield* page.expect(Locator.text(NOT_SAVED.title)).toExist()
			yield* page.expect(name).toHaveValue("Launch week one")
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, sampleFilePicker(), TestClock.layer()]),
			Effect.runPromise,
		)
	})

	it("saves a name nobody else touched, as before", async () => {
		const { board, layer } = made()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProject, {})
			yield* page.expect(name).toHaveValue("Launch")
			yield* page.type(name, "Launch week")
			yield* page.change(name, "Launch week")
			assert.strictEqual(board.projects.get("p1")?.title, "Launch week")
			yield* page.expect(HtmlLocator.role("alert")).toHaveCount(0)
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, sampleFilePicker(), TestClock.layer()]),
			Effect.runPromise,
		)
	})

	it("says a save was over what was shown as the typing began, a repository's nothing too", () => {
		assert.deepStrictEqual(typedOver(undefined, "a", null), {
			_tag: "Typing",
			words: "a",
			saw: null,
		})
		assert.strictEqual(
			wasOf(typedOver(typedOver(undefined, "a", "Old"), "ab", "Theirs"), "Theirs"),
			"Old",
		)
		assert.strictEqual(wasOf(typedOver(undefined, "a", null), "https://github.com/a/b"), null)
		// told once, the next save goes against what is held then
		assert.strictEqual(wasOf({ _tag: "NotSaved", words: "x", atWarning: "x" }, "Theirs"), "Theirs")
		assert.strictEqual(wasOf(undefined, "Held"), "Held")
	})
})
