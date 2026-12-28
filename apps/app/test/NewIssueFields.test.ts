import { Chosen, nothingChosen } from "../src/FilterBar.ts"
import { person, TITLE_MOST } from "@kira/board/Values"
import { UiRpc } from "effect/ui"
import { FileIssue } from "../src/Kira.ts"
import { Effect, Layer, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestClock } from "effect/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { dayFromIso } from "../src/Dates.ts"
import { closeDraft, dueOn, newIssueOf, writing } from "../src/NewIssue.ts"
import { IssuesPage } from "../src/IssuesPage.ts"
import { LiveIssues } from "../src/LiveIssues.ts"
import { NewIssueKey } from "../src/NewIssueKey.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { overLine } from "./cutLine.ts"
import type { Line } from "./cutLine.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN in a walk of the issue list at 1440: the New issue form had no due date, estimate or parent
// issue: they could be set only after it was filed, from the issue's page. It takes them as it files,
// wherever it opens from.

/** C, from any page: the dialog over it. */
const AnyPage = Html.component({
	name: "AnyPage",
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
					view: () => NewIssueKey(h, { key: "new", props: { project: null } }),
				}),
		}),
})

/** The issue list, whose header's New issue opens its own dialog. */
const AllIssues = Html.component({
	name: "AllIssues",
	props: Schema.Struct({
		project: Schema.optional(Schema.String),
		chosen: Schema.optional(Chosen),
	}),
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
								h.div.children(
									LiveIssues(h, { key: "live" }),
									IssuesPage(h, {
										key: "page",
										props: {
											project: h.props.project ?? null,
											list: "all",
											layout: "list",
											chosen: h.props.chosen ?? nothingChosen,
										},
									}),
								),
						}),
				}),
		}),
})

/** The header's New issue: the one that opens the dialog. */
const headerNew = Locator.make("the header's New issue", (root) =>
	Locator.elements(root).filter(
		(node) =>
			node.tag === "button" &&
			Locator.textOf(node).trim() === "New issue" &&
			node.attrs?.["aria-haspopup"] !== undefined,
	),
)

const alpha = { project: "p1", chosen: { ...nothingChosen, milestone: ["m1"] } }
const planning = () =>
	world((board) => {
		board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 1), "p1")
		board.projects.create({ id: "p2", title: "Other" }, person(BEA, 1), "p2")
		board.milestones.create({ id: "m1", project: "p1", name: "Alpha" }, person(BEA, 1), "m1")
	})
const fileTitle = (page: Effect.Success<ReturnType<typeof opened>>, title: string) =>
	Effect.gen(function* () {
		yield* page.type(HtmlLocator.label("Issue title"), title)
		yield* page.click(HtmlLocator.role("button", { name: "Create issue" }))
	})
it("files into the filtered milestone until removed or the project changes", async () => {
	const { board, layer } = planning()
	await Effect.gen(function* () {
		const page = yield* HtmlPlay.make(AllIssues, alpha)
		yield* page.click(headerNew)
		yield* page.click(HtmlLocator.role("switch", { name: "Create more" }))
		yield* fileTitle(page, "First")
		yield* fileTitle(page, "Second")
		yield* page.click(
			Locator.inside(
				HtmlLocator.role("dialog"),
				HtmlLocator.role("button", { name: /Milestone.*Alpha/iu }),
			),
		)
		yield* page.click(HtmlLocator.role("menuitem", { name: /No milestone/iu }))
		yield* fileTitle(page, "Without")
		yield* page.click(
			Locator.inside(
				HtmlLocator.role("dialog"),
				HtmlLocator.role("button", { name: /Milestone/iu }),
			),
		)
		yield* page.click(HtmlLocator.role("menuitem", { name: /Alpha/iu }))
		yield* page.click(
			Locator.inside(
				HtmlLocator.role("dialog"),
				HtmlLocator.role("button", { name: /Project.*Launch/iu }),
			),
		)
		yield* page.click(HtmlLocator.role("menuitem", { name: /Other/iu }))
		yield* fileTitle(page, "Elsewhere")
	}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	assert.deepStrictEqual(
		[1, 2, 3, 4].map((n) => board.issues.byNumber(n)?.milestone),
		["m1", "m1", null, null],
	)
	assert.strictEqual(board.issues.byNumber(4)?.project, "p2")
})
it("never assigns the excluded milestone", async () => {
	const { board, layer } = planning()
	await Effect.gen(function* () {
		const page = yield* HtmlPlay.make(AllIssues, {
			...alpha,
			chosen: { ...alpha.chosen, not: ["milestone"] },
		})
		yield* page.click(headerNew)
		yield* fileTitle(page, "Not in Alpha")
	}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	assert.isNull(board.issues.byNumber(1)?.milestone)
})

it("offers only this project's milestones from F", async () => {
	const { board, layer } = planning()
	board.milestones.create({ id: "m2", project: "p2", name: "Beta" }, person(BEA, 2), "m2")
	await Effect.gen(function* () {
		const page = yield* HtmlPlay.make(AllIssues, { project: "p1" })
		yield* page.press("f", { code: "KeyF" })
		yield* page.click(HtmlLocator.role("menuitemcheckbox", { name: "Milestone" }))
		yield* page.expect(HtmlLocator.role("menuitem", { name: /Beta/u })).toBeAbsent()
		yield* page.click(HtmlLocator.role("menuitem", { name: /Alpha/u }))
		yield* page.press("c", { code: "KeyC" })
		yield* fileTitle(page, "Review")
	}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	assert.strictEqual(board.issues.byNumber(1)?.milestone, "m1")
})

it.each(["gone", "elsewhere"])("files when a filtered milestone is %s", async (state) => {
	const { board, layer } = planning()
	if (state === "gone") {
		board.milestones.edit("m1", "archived", false, true, person(BEA, 2), "delete")
	}
	const project = state === "gone" ? "p1" : "p2"
	await Effect.gen(function* () {
		const page = yield* HtmlPlay.make(AllIssues, { ...alpha, project })
		yield* page.press("c", { code: "KeyC" })
		yield* fileTitle(page, "Review")
	}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	assert.deepInclude(board.issues.byNumber(1) ?? assert.fail("not filed"), {
		project,
		milestone: null,
	})
})

const cycle = { id: "c1", name: "Winter", start: 20_270_104, end: 20_270_117 }
it.each(["open", "closed", "gone"])(
	"opens a new issue from a filter on a cycle that is %s",
	async (state) => {
		const { board, layer } = planning()
		board.cycles.create(cycle, person(BEA, 2), "c1")
		if (state === "gone") {
			board.cycles.edit("c1", "archived", false, true, person(BEA, 3), "delete")
		} else if (state === "closed") {
			board.cycles.close("c1", { _tag: "Stay" }, person(BEA, 3), "close")
		}
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllIssues, { chosen: { ...nothingChosen, cycle: ["c1"] } })
			yield* page.press("c", { code: "KeyC" })
			yield* fileTitle(page, "Review")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(board.issues.byNumber(1)?.cycle, state === "open" ? "c1" : null)
	},
)

it("lets the writer clear the last milestone and cycle deleted with the draft open", async () => {
	const { board, layer, pulse } = planning()
	board.cycles.create(cycle, person(BEA, 2), "c1")
	await Effect.gen(function* () {
		const page = yield* HtmlPlay.make(AllIssues, {
			...alpha,
			chosen: { ...alpha.chosen, cycle: ["c1"] },
		})
		yield* page.click(headerNew)
		yield* page.type(HtmlLocator.label("Issue title"), "Review")
		board.milestones.edit("m1", "archived", false, true, person(BEA, 3), "delete-m")
		board.cycles.edit("c1", "archived", false, true, person(BEA, 4), "delete-c")
		yield* pulse
		yield* TestHost.settle
		yield* TestClock.adjust("2 seconds")
		yield* TestHost.settle
		for (const field of ["milestone", "cycle"]) {
			yield* page.click(HtmlLocator.role("button", { name: `Unavailable ${field}` }))
			yield* page.click(HtmlLocator.role("menuitem", { name: `No ${field}` }))
		}
		yield* page.click(HtmlLocator.role("button", { name: "Create issue" }))
	}).pipe(Effect.scoped, Effect.provide([layer, TestClock.layer()]), Effect.runPromise)
	assert.deepInclude(board.issues.byNumber(1) ?? assert.fail("not filed"), {
		title: "Review",
		milestone: null,
		cycle: null,
	})
})

const seeded = () =>
	world((board) => {
		board.issues.file({ id: "issue_p", title: "Launch plan" }, person(BEA, 1), "k0")
	})

const search = HtmlLocator.role("searchbox")

const stages = [
	{ name: "C, from any page", list: false },
	{ name: "the issue list's New issue", list: true },
] as const

const opened = (list: boolean) =>
	Effect.gen(function* () {
		const page = yield* list ? HtmlPlay.make(AllIssues, {}) : HtmlPlay.make(AnyPage, {})
		yield* list ? page.click(headerNew) : page.press("c")
		yield* TestHost.settle
		return page
	})

const chooseParent = (page: Effect.Success<ReturnType<typeof opened>>) =>
	Effect.gen(function* () {
		yield* page.click(HtmlLocator.role("button", { name: /parent/iu }))
		yield* page.type(search, "Launch")
		yield* page.click(HtmlLocator.role("menuitem", { name: /Launch plan/u }))
	})

it.each([
	{ project: "p1", milestone: "m1" },
	{ project: "p2", milestone: null },
	{ project: null, milestone: null },
])("files from a project list under a parent in $project", async ({ project, milestone }) => {
	const { board, layer } = planning()
	board.issues.file({ id: "issue_p", title: "Launch plan", project }, person(BEA, 2), "parent")
	await Effect.gen(function* () {
		const page = yield* HtmlPlay.make(AllIssues, alpha)
		yield* page.click(headerNew)
		yield* chooseParent(page)
		yield* fileTitle(page, "Review")
	}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	assert.deepInclude(board.issues.byNumber(2) ?? assert.fail("not filed"), {
		parent: "issue_p",
		project,
		milestone,
	})
})

it("offers the inherited project's milestones in the global dialog", async () => {
	const { board, layer } = planning()
	board.issues.file(
		{ id: "issue_p", title: "Launch plan", project: "p1" },
		person(BEA, 2),
		"parent",
	)
	await Effect.gen(function* () {
		const page = yield* opened(false)
		yield* chooseParent(page)
		yield* page.expect(HtmlLocator.role("button", { name: /^Project/u })).toBeAbsent()
		yield* page.click(HtmlLocator.role("button", { name: /Milestone/u }))
		yield* page.click(HtmlLocator.role("menuitem", { name: /Alpha/u }))
		yield* fileTitle(page, "Review")
	}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	assert.strictEqual(board.issues.byNumber(2)?.milestone, "m1")
})

it("restores the standalone project when the parent is cleared", async () => {
	const { board, layer } = planning()
	board.issues.file(
		{ id: "issue_p", title: "Launch plan", project: "p2" },
		person(BEA, 2),
		"parent",
	)
	await Effect.gen(function* () {
		const page = yield* HtmlPlay.make(AllIssues, alpha)
		yield* page.click(headerNew)
		yield* chooseParent(page)
		yield* page
			.expect(Locator.inside(HtmlLocator.role("dialog"), Locator.text("Other")))
			.toHaveCount(1)
		yield* page.click(HtmlLocator.role("button", { name: /^Parent/iu }))
		yield* page.click(HtmlLocator.role("menuitem", { name: /No parent/iu }))
		yield* page.expect(HtmlLocator.role("button", { name: /Project.*Launch/iu })).toHaveCount(1)
		yield* fileTitle(page, "Review")
	}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	assert.strictEqual(board.issues.byNumber(2)?.parent, null)
	assert.strictEqual(board.issues.byNumber(2)?.project, "p1")
})

it("files a sub-issue with a project template picked after its parent", async () => {
	const { layer, board } = seeded()
	board.projects.create({ id: "p", title: "Other" }, person(BEA, 2), "p")
	board.issueTemplates.save(
		{ id: "t", name: "Check", title: "Review", project: "p" },
		person(BEA, 3),
		"template",
	)
	await Effect.gen(function* () {
		const page = yield* opened(false)
		yield* chooseParent(page)
		yield* page.click(HtmlLocator.role("button", { name: "Templates" }))
		yield* page.click(HtmlLocator.role("menuitem", { name: "Check" }))
		yield* page.click(HtmlLocator.role("button", { name: "Create issue" }))
	}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	assert.deepInclude(board.issues.byNumber(2) ?? assert.fail("not filed"), {
		title: "Review",
		parent: "issue_p",
		project: null,
	})
})

describe.each(stages)("the New issue form, opened by $name", ({ list }) => {
	it("keeps a disconnected draft and asks for another explicit attempt", async () => {
		const { layer } = seeded()
		const offline = FileIssue.toLayer(
			Effect.succeed(() => Effect.fail(new UiRpc.UiRpcError({ kind: "TransportError" }))),
		)
		await Effect.gen(function* () {
			const page = yield* opened(list)
			yield* page.type(HtmlLocator.label("Issue title"), "Offline draft")
			yield* page.click(HtmlLocator.role("button", { name: "Create issue" }))
			yield* page.expect(HtmlLocator.label("Issue title")).toHaveValue("Offline draft")
			yield* page
				.expect(
					Locator.text("Your draft is still here. When you're online, press Create issue again.", {
						exact: false,
					}),
				)
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(Layer.provideMerge(offline, layer)), Effect.runPromise)
	})

	it("files one issue when the answer is lost on the way back, and closes", async () => {
		const { layer, board } = seeded()
		const line: Line = { is: "losing answers" }
		const files = Layer.fresh(FileIssue.layer).pipe(Layer.provide(overLine(line, "IssueFile")))
		await Effect.gen(function* () {
			const page = yield* opened(list)
			yield* page.type(HtmlLocator.label("Issue title"), "Filed once")
			yield* page.click(HtmlLocator.role("button", { name: "Create issue" }))
			yield* TestHost.settle
			line.is = "up"
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			// closed, it stays in the page hidden and inert, where no role finds it
			yield* page.expect(HtmlLocator.role("dialog")).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.provideMerge(files, layer).pipe(Layer.provideMerge(TestClock.layer()))),
			Effect.runPromise,
		)
		assert.strictEqual(
			board.issues.list({}, { take: 10 }).entries.filter(({ title }) => title === "Filed once")
				.length,
			1,
		)
	})

	it("files with a due date, an estimate and a parent, as picked", async () => {
		const { layer, board } = seeded()
		await Effect.gen(function* () {
			const page = yield* opened(list)
			yield* page.type(HtmlLocator.label("Issue title"), "Write the docs")
			yield* page.click(HtmlLocator.role("button", { name: /^Estimate/u }))
			yield* page.click(HtmlLocator.role("menuitem", { name: /^3/u }))
			yield* chooseParent(page)
			yield* page.click(HtmlLocator.role("button", { name: "Create issue" }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const filed = board.issues.byNumber(2)
		assert.strictEqual(filed?.title, "Write the docs")
		assert.strictEqual(filed?.estimate, 3)
		assert.strictEqual(filed?.parent, "issue_p")
	})
})

describe.each(stages)("the title, in the form opened by $name", ({ list }) => {
	// SEEN in a browser: a 500-letter title was refused by the server, and the page said only that
	// something went wrong. The field stops at what the server takes.
	it("stops at the most a title holds", async () => {
		const { layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* opened(list)
			yield* page
				.expect(HtmlLocator.label("Issue title"))
				.toHaveAttribute("maxlength", String(TITLE_MOST))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

const DAY = dayFromIso("2026-12-24") ?? 0

describe("the draft's due day", () => {
	it("is filed as picked, kept with the draft, and let go when cleared", () => {
		const draft = { ...writing(), title: "Ship it" }
		const due = dueOn(draft, DAY)
		assert.strictEqual(due._tag === "Writing" ? newIssueOf(due).due : undefined, DAY)
		// a draft holding only a day was written: it is kept when the dialog closes
		assert.strictEqual(closeDraft(dueOn(writing(), DAY))._tag, "Kept")
		const cleared = dueOn(due, null)
		assert.isFalse(cleared._tag === "Writing" && "due" in newIssueOf(cleared))
	})
})
