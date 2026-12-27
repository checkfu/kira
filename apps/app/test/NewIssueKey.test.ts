import { Refused } from "@kira/board/Refused"
import { person } from "@kira/board/Values"
import { Deferred, Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { UploadPasted } from "../src/Kira.ts"
import { NewIssueKey } from "../src/NewIssueKey.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// C, pressed on any page, starts a new issue over it; inside a project the issue goes there.

const stage = (project: string | null) =>
	Html.component({
		name: "Stage",
		model: Schema.Struct({}),
		message: StageMessage,
	}).make({
		init: () => ({}),
		update: ($) => $.model,
		view: (h) =>
			LocaleProvider(h, {
				props: { locale: "en", labels: KIRA_WORDS },
				view: () =>
					ToastProvider(h, {
						props: {},
						view: () => NewIssueKey(h, { key: "new", props: { project } }),
					}),
			}),
	})

/**
 * A box on the page that holds nothing and is not hidden: on a phone the shell's bottom bar lays
 * out every box it holds, so an empty one takes a place and pushes the bar's buttons aside.
 */
const emptyBox = Locator.make("an empty box that is not hidden", (root) =>
	Locator.elements(root).filter(
		(node) =>
			node.attrs?.["hidden"] === undefined &&
			(node.children ?? []).length === 0 &&
			Locator.textOf(node) === "" &&
			(node.tag === "div" || node.tag === "span"),
	),
)

describe("C, from any page", () => {
	// SEEN at 390 wide: the bottom bar's buttons sat off-centre on every page but Issues, leaving a
	// gap at its end: C's closed dialog was an empty box in the bar, and took a place there
	it("at rest draws nothing that takes a place beside the shell's buttons", async () => {
		const { layer } = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage(null), {})
			yield* page.expect(emptyBox).toHaveCount(0)
			// and C still opens it
			yield* page.press("c")
			yield* page.expect(HtmlLocator.label("Issue title")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("opens a new issue, and what is written there is filed", async () => {
		const { layer, board } = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage(null), {})
			yield* page.expect(HtmlLocator.label("Issue title")).toBeAbsent()
			yield* page.press("c")
			yield* page.type(HtmlLocator.label("Issue title"), "Fix the login")
			yield* page.click(HtmlLocator.role("button", { name: "Create issue" }))
			yield* page.expect(HtmlLocator.label("Issue title")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(
			[board.issues.byNumber(1)].map((issue) => [issue?.title, issue?.project]),
			[["Fix the login", null]],
		)
	})

	// SEEN on live: Discard closed the dialog, and the same title came back the next time C opened it
	it("Discard lets what was written go, so the next C opens an empty one", async () => {
		const { layer, board } = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage(null), {})
			const title = HtmlLocator.label("Issue title")
			yield* page.press("c")
			yield* page.type(title, "Fix the login")
			yield* page.click(HtmlLocator.role("button", { name: "Discard" }))
			yield* page.expect(title).toBeAbsent()
			yield* TestHost.settle
			yield* page.press("c")
			yield* page.expect(title).toHaveValue("")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.isUndefined(board.issues.byNumber(1))
	})

	// SEEN: Enter in the title filed the issue at once, with no description, and the description
	// typed next went to the list behind as shortcut keys. One rule with an issue's own page
	it("Enter in the title goes on to the description, and Cmd+Enter files from there", async () => {
		const { layer, board } = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage(null), {})
			yield* page.press("c")
			const title = HtmlLocator.label("Issue title")
			const description = HtmlLocator.label("Description")
			yield* page.type(title, "Fix the login")
			// the button that files says which key files, and is still named by its words alone
			yield* page
				.expect(
					HtmlLocator.role("button", { name: "Create issue" }).pipe(
						Locator.and(Locator.attr("aria-keyshortcuts", /^(Meta|Control)\+Enter$/u)),
					),
				)
				.toExist()
			yield* page.keydown(title, "Enter")
			// nothing is filed yet, and the caret is in the description
			assert.isUndefined(board.issues.byNumber(1))
			yield* page.expect(description).toBeFocused()
			yield* page.type(description, "It fails on a slow line")
			yield* page.keydown(description, "Enter", { meta: true })
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(
			[board.issues.byNumber(1)?.title, board.issues.byNumber(1)?.description],
			["Fix the login", "It fails on a slow line"],
		)
		// one issue, not two
		assert.isUndefined(board.issues.byNumber(2))
	})

	// SEEN: Cmd+Enter in the title did nothing. The title's own key handler was given the key and
	// answered only plain Enter, so the form's shortcut never heard it
	it("Cmd+Enter and Ctrl+Enter file from the title too", async () => {
		const { layer, board } = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage(null), {})
			const title = HtmlLocator.label("Issue title")
			yield* page.press("c")
			yield* page.type(title, "From the title")
			yield* page.keydown(title, "Enter", { meta: true })
			assert.strictEqual(board.issues.byNumber(1)?.title, "From the title")
			yield* page.press("c")
			yield* page.type(title, "With control")
			yield* page.keydown(title, "Enter", { ctrl: true })
			assert.strictEqual(board.issues.byNumber(2)?.title, "With control")
			// an empty title files nothing, as the button would not
			yield* page.press("c")
			yield* page.keydown(title, "Enter", { meta: true })
			assert.isUndefined(board.issues.byNumber(3))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("files it in the project that is open", async () => {
		const { layer, board } = world((made) => {
			made.projects.create({ id: "p1", title: "Launch" }, person(BEA, 2), "k1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage("p1"), {})
			yield* page.press("c")
			yield* page.type(HtmlLocator.label("Issue title"), "Ship it")
			yield* page.click(HtmlLocator.role("button", { name: "Create issue" }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(
			[board.issues.byNumber(1)].map((issue) => [issue?.title, issue?.project]),
			[["Ship it", "p1"]],
		)
	})

	it("with Create more on, stays open for the next, empty but for what was picked", async () => {
		const { layer, board } = world((made) => {
			made.projects.create({ id: "p1", title: "Launch" }, person(BEA, 2), "k1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage("p1"), {})
			yield* page.press("c")
			yield* page.click(HtmlLocator.role("switch", { name: "Create more" }))
			yield* page.type(HtmlLocator.label("Issue title"), "First")
			yield* page.click(HtmlLocator.role("button", { name: "Create issue" }))
			// open again, emptied, still in its project and still creating more
			yield* page.expect(HtmlLocator.label("Issue title")).toHaveValue("")
			// SEEN 2026-12-19 (KIR-1163): with the caret, so the next title typed goes in
			yield* page.expect(HtmlLocator.label("Issue title")).toBeFocused()
			yield* page
				.expect(HtmlLocator.role("switch", { name: "Create more" }))
				.toHaveAttribute("aria-checked", "true")
			yield* page.type(HtmlLocator.label("Issue title"), "Second")
			yield* page.click(HtmlLocator.role("button", { name: "Create issue" }))
			yield* page.click(HtmlLocator.role("switch", { name: "Create more" }))
			yield* page.type(HtmlLocator.label("Issue title"), "Third")
			yield* page.click(HtmlLocator.role("button", { name: "Create issue" }))
			yield* page.expect(HtmlLocator.label("Issue title")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(
			[1, 2, 3].map((n) => [board.issues.byNumber(n)?.title, board.issues.byNumber(n)?.project]),
			[
				["First", "p1"],
				["Second", "p1"],
				["Third", "p1"],
			],
		)
	})

	it("files it with the labels picked, in the one change, and Create more keeps them", async () => {
		const { layer, board } = world((made) => {
			made.labels.create({ id: "l_bug", name: "Bug", color: "red" }, person(BEA, 1), "l1")
			made.labels.create({ id: "l_ui", name: "Design" }, person(BEA, 1), "l2")
			made.labels.create({ id: "l_old", name: "Old" }, person(BEA, 1), "l3")
			made.labels.edit("l_old", "archived", false, true, person(BEA, 1), "l4")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage(null), {})
			yield* page.press("c")
			yield* page.click(HtmlLocator.role("button", { name: "Add label" }))
			// an archived label is offered nowhere
			yield* page.expect(HtmlLocator.role("menuitemcheckbox", { name: "Old" })).toBeAbsent()
			yield* page.click(HtmlLocator.role("menuitemcheckbox", { name: "Bug" }))
			// the list stays open for the next
			yield* page.click(HtmlLocator.role("menuitemcheckbox", { name: "Design" }))
			yield* page
				.expect(HtmlLocator.role("menuitemcheckbox", { name: "Bug" }))
				.toHaveAttribute("aria-checked", "true")
			// the menu is closed before the form goes on: a press outside it only closes it
			yield* page.keydown(HtmlLocator.role("searchbox"), "Escape")
			yield* page.click(HtmlLocator.role("switch", { name: "Create more" }))
			yield* page.type(HtmlLocator.label("Issue title"), "Crash on save")
			yield* page.click(HtmlLocator.role("button", { name: "Create issue" }))
			// open again for the next, its labels kept
			yield* page.expect(HtmlLocator.label("Issue title")).toHaveValue("")
			yield* page.expect(HtmlLocator.role("button", { name: /^Labels: Bug/ })).toExist()
			yield* page.type(HtmlLocator.label("Issue title"), "Crash on open")
			yield* page.click(HtmlLocator.role("button", { name: "Create issue" }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(
			[1, 2].map((n) => [board.issues.byNumber(n)?.title, board.issues.byNumber(n)?.labels]),
			[
				["Crash on save", ["l_bug", "l_ui"]],
				["Crash on open", ["l_bug", "l_ui"]],
			],
		)
		// filed with them: one change, not a second for its labels
		const first = board.issues.byNumber(1)?.id ?? ""
		assert.deepStrictEqual(
			board.history("issue", first).map((line) => line.field),
			["created"],
		)
	})

	// under deploy skew a board from before labels-on-filing takes the issue and drops its labels
	it("puts the labels picked on an issue a board filed without them", async () => {
		const { layer, board } = world((made) => {
			made.labels.create({ id: "l_bug", name: "Bug", color: "red" }, person(BEA, 1), "l1")
			// the board as it was before: it files the issue and says nothing of labels
			const file = made.issues.file
			Object.assign(made.issues, {
				file: (
					issue: Parameters<typeof file>[0],
					actor: Parameters<typeof file>[1],
					key: string,
				) => {
					const { labels: _, ...without } = issue
					return file(without, actor, key)
				},
			})
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage(null), {})
			yield* page.press("c")
			yield* page.click(HtmlLocator.role("button", { name: "Add label" }))
			yield* page.click(HtmlLocator.role("menuitemcheckbox", { name: "Bug" }))
			yield* page.keydown(HtmlLocator.role("searchbox"), "Escape")
			yield* page.type(HtmlLocator.label("Issue title"), "Crash on save")
			yield* page.click(HtmlLocator.role("button", { name: "Create issue" }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const filed = board.issues.byNumber(1)
		assert.deepStrictEqual(filed?.labels, ["l_bug"])
		// filed, then its labels: a second change, sent by the page
		assert.deepStrictEqual(
			board.history("issue", filed?.id ?? "").map((line) => line.field),
			["created", "labels"],
		)
	})
})

// SEEN on live: an @ typed in the new issue dialog's description offered nobody, as one in an issue's
// own description does. The people an "@name" at its end names are offered, Enter or Tab takes the
// first, and a press takes the one pressed; the name stays in the text the issue is filed with.
describe("an @ in the new issue dialog's description", () => {
	it("offers the people, and Enter puts the first one's name in the filed description", async () => {
		const { layer, board } = world((made) => {
			made.people.invite("ben@example.com", person(BEA, 3))
			made.people.join("ben@example.com", "Ben", person("ben@example.com", 4))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage(null), {})
			yield* page.press("c")
			yield* page.type(HtmlLocator.label("Issue title"), "Fix the login")
			const description = HtmlLocator.label("Description")
			const people = HtmlLocator.role("listbox", { name: "Mention" })
			yield* page.type(description, "Over to @Ben")
			yield* page.expect(people).toExist()
			yield* page.expect(HtmlLocator.role("option", { name: "Ben" })).toExist()
			// no name matches, or no @ at the end: nothing is offered
			yield* page.type(description, "Over to @Zz")
			yield* page.expect(people).toBeAbsent()
			yield* page.type(description, "Over to @Ben")
			yield* page.focus(description)
			yield* page.press("Enter")
			yield* page.expect(description).toHaveValue("Over to @Ben ")
			yield* page.expect(people).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Create issue" }))
			assert.strictEqual(board.issues.byNumber(1)?.description, "Over to @Ben ")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

/** Two issues an "@" can find, by their words and by their keys. */
const withIssues = () =>
	world((made) => {
		made.issues.file({ id: "i1", title: "Merging two docs drops a line" }, person(BEA, 3), "k1")
		made.issues.file({ id: "i2", title: "Search is slow" }, person(BEA, 4), "k2")
	})

// SEEN by the tester: @Merging or @KIR-17 in the new issue dialog closed the list and showed
// nothing; an @ in a doc finds issues, by key and by words. The dialog offers the issues beside the
// people, and what is taken is the link to the issue, as a doc keeps it.
describe("an @ in the new issue dialog's description finds issues", () => {
	/** Longer than the search waits after typing stops. */
	const searched = Effect.andThen(TestClock.adjust("400 millis"), TestHost.settle)

	it("by words and by key, and takes one as its link", async () => {
		const { layer, board } = withIssues()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage(null), {})
			yield* page.press("c")
			yield* page.type(HtmlLocator.label("Issue title"), "Follow up")
			const description = HtmlLocator.label("Description")
			// by words
			yield* page.type(description, "See @merging")
			yield* searched
			yield* page
				.expect(HtmlLocator.role("option", { name: /KIR-1 Merging two docs drops a line/u }))
				.toExist()
			yield* page.expect(HtmlLocator.role("option", { name: /Search is slow/u })).toBeAbsent()
			// by key
			yield* page.type(description, "See @KIR-2")
			yield* searched
			yield* page.expect(HtmlLocator.role("option", { name: /KIR-2 Search is slow/u })).toExist()
			// a press takes it: its link is in the words the issue is filed with
			yield* page.click(HtmlLocator.role("option", { name: /KIR-2 Search is slow/u }))
			yield* page.expect(description).toHaveValue("See [KIR-2](/issue/KIR-2) ")
			yield* page.click(HtmlLocator.role("button", { name: "Create issue" }))
			assert.strictEqual(board.issues.byNumber(3)?.description, "See [KIR-2](/issue/KIR-2) ")
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})
	it("with # too, a doc or a project as well; Down moves and Enter takes the one lit", async () => {
		const { layer } = world((made) => {
			made.issues.file({ id: "i1", title: "Launch checklist" }, person(BEA, 3), "k1")
			made.docs.create({ id: "doc_a", title: "Launch plan", text: "" }, person(BEA, 4), "k2")
			made.projects.create({ id: "p1", title: "Launch" }, person(BEA, 5), "k3")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage(null), {})
			yield* page.press("c")
			const description = HtmlLocator.label("Description")
			yield* page.type(description, "See #laun")
			yield* searched
			yield* page.expect(HtmlLocator.role("option")).toHaveCount(3)
			yield* page.focus(description)
			yield* page.press("ArrowDown")
			yield* page.press("Enter")
			yield* page.expect(description).toHaveValue("See [Launch plan](/doc/doc_a) ")
			// Escape puts the list away and leaves the dialog open
			yield* page.type(description, "See @laun")
			yield* searched
			yield* page.focus(description)
			yield* page.press("Escape")
			yield* page.expect(HtmlLocator.role("option")).toBeAbsent()
			yield* page.expect(description).toHaveValue("See @laun")
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
	})
})

describe("pictures pasted into a new issue's description", () => {
	it("say they are uploading at once, then are the picture or say they weren't sent; filed once all are", async () => {
		const { layer, board } = world()
		const stored = `file_${"a".repeat(32)}`
		await Effect.gen(function* () {
			// the first goes up when let, the second is refused
			const let_ = yield* Deferred.make<void>()
			const uploads = UploadPasted.toLayer(
				Effect.succeed(({ file }) =>
					file.name === "two.png"
						? Effect.fail(new Refused({ tag: "BadInput", message: "no" }))
						: Effect.as(Deferred.await(let_), stored),
				),
			)
			yield* Effect.gen(function* () {
				const page = yield* HtmlPlay.make(stage(null), {})
				const description = HtmlLocator.label("Description")
				const create = HtmlLocator.role("button", { name: /^Create issue/u })
				yield* page.press("c")
				yield* page.type(HtmlLocator.label("Issue title"), "The button is cut off")
				yield* page.type(description, "Look:")
				yield* page.fire(description, "paste", {
					text: "",
					files: [
						new File(["1"], "one.png", { type: "image/png" }),
						new File(["2"], "two.png", { type: "image/png" }),
					],
				})
				yield* TestHost.settle
				yield* page
					.expect(description)
					.toHaveValue(
						"Look:\n\n![Uploading one.png…](uploading:paste1.0)\n\nCouldn't send two.png.\n",
					)
				// filed now, its text would hold a line that never becomes a picture
				yield* page.expect(create).toHaveAttribute("disabled", "")
				yield* Deferred.succeed(let_, undefined)
				yield* TestHost.settle
				yield* page
					.expect(description)
					.toHaveValue(`Look:\n\n![one.png](/api/files/${stored})\n\nCouldn't send two.png.\n`)
				yield* page.click(create)
			}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, uploads)))
		}).pipe(Effect.runPromise)
		assert.strictEqual(
			board.issues.byNumber(1)?.description,
			`Look:\n\n![one.png](/api/files/${stored})\n\nCouldn't send two.png.\n`,
		)
	})

	it("leave pasted words to the browser", async () => {
		const { layer } = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage(null), {})
			yield* page.press("c")
			yield* page.fire(HtmlLocator.label("Description"), "paste", { text: "words", files: [] })
			yield* page.expectIgnored()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
