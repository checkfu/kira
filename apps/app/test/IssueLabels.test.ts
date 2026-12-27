import { person } from "@kira/board/Values"
import { Deferred, Effect, Layer, Schema } from "effect"
import { Router } from "effect/ui"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { IssuePage } from "../src/IssuePage.ts"
import { NowProvider } from "../src/Now.ts"
import { AppRoute } from "../src/routes.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { sampleFilePicker } from "../src/ui/uicontext/components/FilePicker.core.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// An issue's labels on its page, on a real board in memory: the Labels row opens the workspace's
// labels, a pick puts one on or takes it off, and a name typed that no label has is made and put on.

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
						ToastProvider(h, {
							props: {},
							view: () => IssuePage(h, { key: "page", props: { number: 1 } }),
						}),
				}),
		}),
})

const seed = (board: ReturnType<typeof world>["board"]) => {
	board.labels.create({ id: "l_bug", name: "Bug", color: "red" }, person(BEA, 1), "l1")
	board.labels.create({ id: "l_old", name: "Old" }, person(BEA, 1), "l2")
	board.labels.edit("l_old", "archived", false, true, person(BEA, 1), "l3")
	board.issues.file({ id: "issue_a", title: "Login breaks" }, person(BEA, 2), "k1")
}
const seeded = () => world(seed)

/** The workspace's labels read held back until `letGo`, once `state.on` is set. */
const holding = () => {
	const state = { on: false, release: Deferred.makeUnsafe<void>() }
	const wait = Effect.suspend(() => (state.on ? Deferred.await(state.release) : Effect.void))
	const letGo = Effect.suspend(() => {
		state.on = false
		return Deferred.succeed(state.release, undefined)
	})
	return { state, wait, letGo }
}

const opened = Effect.gen(function* () {
	const router = yield* Router.Router
	yield* router.push(AppRoute.Issue({ params: { key: "KIR-1", slug: "login-breaks" } }))
	const page = yield* HtmlPlay.make(TheIssue, {})
	yield* page.expect(HtmlLocator.role("button", { name: "Add label" })).toExist()
	return page
})

/** The row a name typed that no label has is offered on, whatever it is drawn as. */
const newLabelRow = Locator.text("New label")

describe("an issue's labels on its page", () => {
	it("distinguishes a reused archived name and removes only the old label", async () => {
		const { layer, board } = world((board) => {
			board.labels.create({ id: "old", name: "Bug", color: "red" }, person(BEA, 1), "l1")
			board.issues.file(
				{ id: "issue_a", title: "Login breaks", labels: ["old"] },
				person(BEA, 2),
				"k1",
			)
			board.labels.edit("old", "archived", false, true, person(BEA, 3), "l2")
			board.labels.create({ id: "live", name: "Bug", color: "red" }, person(BEA, 4), "l3")
		})
		await Effect.gen(function* () {
			const router = yield* Router.Router
			yield* router.push(AppRoute.Issue({ params: { key: "KIR-1", slug: "login-breaks" } }))
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* page.click(HtmlLocator.role("button", { name: /^Labels: Bug/u }))
			yield* page.expect(HtmlLocator.role("menuitemcheckbox", { name: "Bug" })).toExist()
			yield* page.click(HtmlLocator.role("menuitemcheckbox", { name: "Bug (archived)" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Add label" })).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(layer, sampleFilePicker())),
			Effect.runPromise,
		)
		assert.deepStrictEqual(board.issues.get("issue_a")?.labels, [])
	})

	it("are put on and taken off from the Labels row, which stays open for the next", async () => {
		const { layer, board } = seeded()
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.click(HtmlLocator.role("button", { name: "Add label" }))
			// an archived label is offered nowhere
			yield* page.expect(HtmlLocator.role("menuitemcheckbox", { name: "Old" })).toBeAbsent()
			yield* page.click(HtmlLocator.role("menuitemcheckbox", { name: "Bug" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Labels: Bug" })).toExist()
			yield* page
				.expect(HtmlLocator.role("menuitemcheckbox", { name: "Bug" }))
				.toHaveAttribute("aria-checked", "true")
			// its activity says which, by name
			yield* page.expect(Locator.text("added the label Bug", { exact: false })).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(layer, sampleFilePicker())),
			Effect.runPromise,
		)
		assert.deepStrictEqual(board.issues.get("issue_a")?.labels, ["l_bug"])
		const line = board.history("issue", "issue_a").at(-1)
		assert.deepStrictEqual([line?.field, line?.was, line?.now], ["labels", "[]", '["l_bug"]'])
	})

	it("a label archived since it was put on still shows by its name, and can be taken off", async () => {
		const { layer, board } = world((board) => {
			board.labels.create({ id: "l_old", name: "Old", color: "red" }, person(BEA, 1), "l1")
			board.issues.file({ id: "issue_a", title: "Login breaks" }, person(BEA, 2), "k1")
			board.issues.edit("issue_a", "labels", "[]", '["l_old"]', person(BEA, 3), "k2")
			board.labels.edit("l_old", "archived", false, true, person(BEA, 4), "l2")
		})
		await Effect.gen(function* () {
			const router = yield* Router.Router
			yield* router.push(AppRoute.Issue({ params: { key: "KIR-1", slug: "login-breaks" } }))
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* page.expect(HtmlLocator.role("button", { name: "Labels: Old" })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Labels: Old" }))
			yield* page.click(HtmlLocator.role("menuitemcheckbox", { name: "Old" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Add label" })).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(layer, sampleFilePicker())),
			Effect.runPromise,
		)
		assert.deepStrictEqual(board.issues.get("issue_a")?.labels, [])
	})

	it("a name no label has is made, in one step, and put on", async () => {
		const { layer, board } = seeded()
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.click(HtmlLocator.role("button", { name: "Add label" }))
			yield* page.type(HtmlLocator.role("searchbox"), "Perf")
			yield* page.expect(HtmlLocator.role("searchbox")).toHaveValue("Perf")
			yield* page.expect(HtmlLocator.role("menuitemcheckbox", { name: "Bug" })).toBeAbsent()
			yield* page.click(newLabelRow)
			yield* page.expect(HtmlLocator.role("button", { name: "Labels: Perf" })).toExist()
			// kept: the search is empty again, for the next
			yield* page.expect(HtmlLocator.role("searchbox")).toHaveValue("")
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(layer, sampleFilePicker())),
			Effect.runPromise,
		)
		const made = board.labels.named("Perf")
		// the colour the fewest labels have: Bug is red, Old gray
		assert.strictEqual(made?.color, "orange")
		assert.deepStrictEqual(board.issues.get("issue_a")?.labels, [made?.id ?? ""])
	})

	it("a name typed is the row the menu's Enter makes it from: the kit's own new-choice row", async () => {
		const { layer, board } = seeded()
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.click(HtmlLocator.role("button", { name: "Add label" }))
			yield* page.type(HtmlLocator.role("searchbox"), "Perf")
			// the search's Enter presses this row while no choice is highlighted, as it is when the
			// row is the only one: it is the menu's own item, marked as the row that makes a choice,
			// and it takes no digit
			const row = Locator.attr("data-new-choice")
			yield* page.expect(row).toHaveCount(1)
			yield* page.expect(HtmlLocator.role("menuitem", { name: /^New label\s*Perf$/u })).toExist()
			yield* page.click(row)
			yield* page.expect(HtmlLocator.role("button", { name: "Labels: Perf" })).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(layer, sampleFilePicker())),
			Effect.runPromise,
		)
		assert.deepStrictEqual(board.issues.get("issue_a")?.labels, [
			board.labels.named("Perf")?.id ?? "",
		])
	})

	// SEEN: after Enter on a new label the menu emptied and showed only the old labels for about 3
	// seconds, until the workspace's labels had been read again
	it("a new label shows checked at once, and stays while the labels are read again", async () => {
		const held = holding()
		const { layer, board } = world(seed, [], undefined, null, [], null, null, null, null, held.wait)
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.click(HtmlLocator.role("button", { name: "Add label" }))
			yield* page.type(HtmlLocator.role("searchbox"), "Perf")
			held.state.on = true
			yield* page.click(newLabelRow)
			// on its way: checked, on the issue's row, and the search empty for the next
			yield* page
				.expect(HtmlLocator.role("menuitemcheckbox", { name: "Perf" }))
				.toHaveAttribute("aria-checked", "true")
			yield* page.expect(HtmlLocator.role("button", { name: "Labels: Perf" })).toExist()
			yield* page.expect(HtmlLocator.role("searchbox")).toHaveValue("")
			yield* held.letGo
			yield* TestHost.settle
			// kept: the one the board made, once
			yield* page.expect(HtmlLocator.role("menuitemcheckbox", { name: "Perf" })).toHaveCount(1)
			yield* page
				.expect(HtmlLocator.role("menuitemcheckbox", { name: "Perf" }))
				.toHaveAttribute("aria-checked", "true")
			yield* page.expect(HtmlLocator.role("button", { name: "Labels: Perf" })).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(layer, sampleFilePicker())),
			Effect.runPromise,
		)
		assert.deepStrictEqual(board.issues.get("issue_a")?.labels, [
			board.labels.named("Perf")?.id ?? "",
		])
	})

	it("a new label the board does not keep leaves its name in the search, with why", async () => {
		const { layer, board } = seeded()
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.click(HtmlLocator.role("button", { name: "Add label" }))
			// someone else makes the name first, and this page has not heard
			board.labels.create({ id: "l_theirs", name: "Perf" }, person(BEA, 5), "l9")
			yield* page.type(HtmlLocator.role("searchbox"), "Perf")
			yield* page.click(newLabelRow)
			yield* page.expect(HtmlLocator.role("alert")).toExist()
			yield* page.expect(HtmlLocator.role("searchbox")).toHaveValue("Perf")
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(layer, sampleFilePicker())),
			Effect.runPromise,
		)
		assert.deepStrictEqual(board.issues.get("issue_a")?.labels, [])
	})

	it("with no labels in the workspace yet, the menu says how one is made", async () => {
		const { layer } = world((board) => {
			board.issues.file({ id: "issue_a", title: "Login breaks" }, person(BEA, 2), "k1")
		})
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.click(HtmlLocator.role("button", { name: "Add label" }))
			yield* page
				.expect(Locator.text("No labels yet. Type to make one.", { exact: true }))
				.toExist()
			// a name typed is the row that makes it: the words have done their work
			yield* page.type(HtmlLocator.role("searchbox"), "Perf")
			yield* page.expect(Locator.text("No labels yet. Type to make one.")).toBeAbsent()
			yield* page.expect(newLabelRow).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(layer, sampleFilePicker())),
			Effect.runPromise,
		)
	})
})
