import { Refused } from "@kira/board/Refused"
import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { activityLines, DESCRIPTION_RUN, foldedDescriptions } from "../src/ActivityFeed.ts"
import { saidText } from "../src/StreamLines.ts"
import { descriptionFailed } from "../src/DescriptionOn.ts"
import type { ActivityLine } from "../src/Issue.ts"
import { IssuePage } from "../src/IssuePage.ts"
import { EditIssue, EditProject } from "../src/Kira.ts"
import { NowProvider } from "../src/Now.ts"
import { ProjectPage } from "../src/ProjectPage.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A description whose save fails: the words typed are still in its field, with why under it,
// on a real board in memory whose one write is made to fail.

const WHY = "Not now."
const down = () => Effect.fail(new Refused({ tag: "Unavailable", message: WHY }))

/** The first issue's page as the shell draws it: under the words, the clock and the toasts. */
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

/** The project's page, the same way. */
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

/** A line of an issue's history: Bea's change of its description, unless told otherwise. */
const lineOf = (seq: number, at: number, change: Partial<ActivityLine> = {}): ActivityLine => ({
	seq,
	type: "issue",
	record: "issue_a",
	field: "description",
	cut: false,
	called: null,
	was: `words ${seq - 1}`,
	now: `words ${seq}`,
	by: BEA,
	kind: "person",
	for: null,
	door: "screen",
	at,
	undoes: null,
	outside: false,
	along: null,
	run: null,
	...change,
})

const field = Locator.tag("textarea").pipe(Locator.and(Locator.attr("aria-label", "Description")))
const read = Locator.attr("aria-description", "Edit description")

describe("a description whose save failed", () => {
	it("on an issue: the words typed are still in the field, with why, and nothing was kept", async () => {
		const { board, layer } = world((board) => {
			board.issues.file(
				{ id: "issue_a", title: "Ship it", description: "Old words" },
				person(BEA, 2),
				"k1",
			)
		})
		const services = Layer.merge(withOutside(layer), EditIssue.toLayer(Effect.succeed(down)))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* page.click(read)
			yield* page.type(field, "New words")
			yield* page.blur(field)
			yield* page
				.expect(HtmlLocator.role("alert"))
				.toHaveText(new RegExp(`^${descriptionFailed(WHY)}`, "u"))
			yield* page.expect(field).toHaveValue("New words")
			assert.strictEqual(board.issues.get("issue_a")?.description, "Old words")
		}).pipe(Effect.scoped, Effect.provide(services), Effect.runPromise)
	})

	it("on an issue whose save is kept: the words are read again, as before", async () => {
		const { board, layer } = world((board) => {
			board.issues.file(
				{ id: "issue_a", title: "Ship it", description: "Old words" },
				person(BEA, 2),
				"k1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* page.click(read)
			yield* page.type(field, "New words")
			yield* page.blur(field)
			yield* page.expect(field).toBeAbsent()
			yield* page.expect(read).toHaveText(/New words/u)
			yield* page.expect(HtmlLocator.role("alert")).toBeAbsent()
			assert.strictEqual(board.issues.get("issue_a")?.description, "New words")
			// and it opens again, over the words now kept
			yield* page.click(read)
			yield* page.expect(field).toHaveValue("New words")
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("on a project: the words typed are still in the field, with why, and nothing was kept", async () => {
		const { board, layer } = world((board) => {
			board.projects.create(
				{ id: "p1", title: "Launch", description: "Old words" },
				person(BEA, 2),
				"k1",
			)
		})
		const services = Layer.merge(withOutside(layer), EditProject.toLayer(Effect.succeed(down)))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProject, {})
			yield* page.click(read)
			yield* page.type(field, "New words")
			yield* page.blur(field)
			yield* page
				.expect(HtmlLocator.role("alert"))
				.toHaveText(new RegExp(`^${descriptionFailed(WHY)}`, "u"))
			yield* page.expect(field).toHaveValue("New words")
			assert.strictEqual(board.projects.get("p1")?.description, "Old words")
		}).pipe(Effect.scoped, Effect.provide(services), Effect.runPromise)
	})
})

describe("a description typed in and never left", () => {
	it("on an issue: once typing pauses, the board holds the words, and the field stays open", async () => {
		const { board, layer } = world((board) => {
			board.issues.file(
				{ id: "issue_a", title: "Ship it", description: "Old words" },
				person(BEA, 2),
				"k1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* page.click(read)
			yield* page.type(field, "New words")
			assert.strictEqual(board.issues.get("issue_a")?.description, "Old words")
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			assert.strictEqual(board.issues.get("issue_a")?.description, "New words")
			yield* page.expect(field).toHaveValue("New words")
			yield* page.expect(Locator.text("Saved")).toExist()
			// typing on saves again, after the next pause
			yield* page.type(field, "New words, and more")
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			assert.strictEqual(board.issues.get("issue_a")?.description, "New words, and more")
			yield* page.expect(field).toHaveValue("New words, and more")
		}).pipe(
			Effect.scoped,
			Effect.provide([withOutside(layer), TestClock.layer()]),
			Effect.runPromise,
		)
	})

	it("on a project: once typing pauses, the board holds the words", async () => {
		const { board, layer } = world((board) => {
			board.projects.create(
				{ id: "p1", title: "Launch", description: "Old words" },
				person(BEA, 2),
				"k1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProject, {})
			yield* page.click(read)
			yield* page.type(field, "New words")
			yield* TestClock.adjust("2 seconds")
			yield* TestHost.settle
			assert.strictEqual(board.projects.get("p1")?.description, "New words")
			yield* page.expect(field).toHaveValue("New words")
		}).pipe(
			Effect.scoped,
			Effect.provide([withOutside(layer), TestClock.layer()]),
			Effect.runPromise,
		)
	})
})

describe("a description's saves in its activity", () => {
	it("read as one line per run of one person's typing, from what it was before the run", () => {
		const minute = 60_000
		const folded = foldedDescriptions([
			lineOf(1, 0),
			lineOf(2, minute),
			lineOf(3, 2 * minute),
			// someone else's change ends the run
			lineOf(4, 3 * minute, { by: "sam@example.com" }),
			lineOf(5, 4 * minute),
			// a pause longer than a run ends it too
			lineOf(6, 4 * minute + DESCRIPTION_RUN + 1),
			// and a change of another field is a line of its own between them
			lineOf(7, 5 * minute + DESCRIPTION_RUN, { field: "title" }),
			lineOf(8, 6 * minute + DESCRIPTION_RUN),
		])
		assert.deepStrictEqual(
			folded.map((line) => [line.seq, line.was, line.now]),
			[
				[3, "words 0", "words 3"],
				[4, "words 3", "words 4"],
				[5, "words 4", "words 5"],
				[6, "words 5", "words 6"],
				[7, "words 6", "words 7"],
				[8, "words 7", "words 8"],
			],
		)
	})

	it("keeps an undo a line of its own", () => {
		const folded = foldedDescriptions([lineOf(1, 0), lineOf(2, 1000, { undoes: 1 })])
		assert.deepStrictEqual(
			folded.map((line) => line.seq),
			[1, 2],
		)
	})

	// SEEN (KIR-1168): a milestone's lines in a project's activity say which milestone, by the name it had then
	it("names a milestone in its own lines, as it was called when each was made", () => {
		const milestone = (seq: number, change: Partial<ActivityLine>) =>
			lineOf(seq, seq * 1000, { type: "milestone", record: "m1", ...change })
		const lines = activityLines({
			activity: [
				milestone(1, {
					field: "created",
					was: null,
					now: { name: "Beta", target: null, position: "a" },
					called: "Beta",
				}),
				milestone(2, { field: "name", was: "Beta", now: "Gamma", called: "Gamma" }),
				milestone(3, { field: "archived", was: false, now: true, called: "Gamma" }),
				milestone(4, { field: "archived", was: true, now: false, called: "Gamma" }),
			],
			actors: [],
			record: { what: "project", fields: [] },
			undo: true,
			goBack: true,
		})
		assert.deepStrictEqual(
			lines.map((line) => saidText(line.said)),
			[
				"made the milestone “Beta”",
				"renamed the milestone “Beta” to “Gamma”",
				"deleted the milestone “Gamma”",
				"brought back the milestone “Gamma”",
			],
		)
		// each can be undone; none sets the project back to how it was
		assert.deepStrictEqual(
			lines.map((line) => line.actions.map(({ key }) => key)),
			[["undo"], ["undo"], ["undo"], ["undo"]],
		)
	})

	it("keeps an automation's run apart, and links its line to the run", () => {
		const run = { id: "auto_1.12", number: 12, automation: "auto_1", title: "Triage urgent bugs" }
		const lines = activityLines({
			activity: [lineOf(1, 0), lineOf(2, 1000, { run })],
			actors: [],
			record: { what: "issue", fields: [] },
			undo: false,
			goBack: false,
		})
		assert.deepStrictEqual(
			lines.map((line) => line.run),
			[undefined, { words: "Triage urgent bugs, run 12", href: "/automation/auto_1/run/12" }],
		)
	})

	// SEEN on live: each status and priority a connected agent set said "from outside", a mark for
	// words someone outside the team wrote, where no words came in
	it("marks words from outside, not a choice, a person or an archive", () => {
		const outside = { outside: true }
		const marked = activityLines({
			activity: [
				lineOf(1, 0, outside),
				lineOf(2, 1000, { ...outside, field: "title", was: "One", now: "Two" }),
				lineOf(3, 2000, { ...outside, field: "status", was: "todo", now: "done" }),
				lineOf(4, 3000, { ...outside, field: "assignee", was: null, now: BEA }),
				lineOf(5, 4000, { ...outside, field: "archived", was: false, now: true }),
			],
			actors: [],
			record: {
				what: "issue",
				fields: [
					{
						key: "status",
						label: "Status",
						kind: "select",
						options: [{ value: "done", label: "Done" }],
					},
					{ key: "assignee", label: "Assignee", kind: "person" },
				],
			},
			undo: false,
			goBack: false,
		})
		assert.deepStrictEqual(
			marked.map((line) => line.outside),
			[true, true, undefined, undefined, undefined],
		)
	})

	// the mark says an agent that reads outside content wrote the words: only a line that brought
	// words in may wear it, never one that picked a status, a person, a project, a link, a parent
	it("is drawn on the lines that carry words and on no line that only picks", () => {
		const outside = { outside: true }
		const keys = [
			"status",
			"priority",
			"project",
			"assignee",
			"labels",
			"parent",
			"duplicate_of",
			"milestone",
			"estimate",
			"due",
			"archived",
		]
		const lines = activityLines({
			activity: [
				lineOf(1, 0, { ...outside, field: "created" }),
				lineOf(2, 1000, { ...outside, field: "title", was: "One", now: "Two" }),
				lineOf(3, 2000, { ...outside, field: "description", was: "A", now: "B" }),
				...keys.map((field, index) =>
					lineOf(10 + index, 10_000 + index * 1000, { ...outside, field, was: "x", now: "y" }),
				),
				lineOf(40, 60_000, { ...outside, type: "link", record: "link_a", field: "created" }),
			],
			actors: [],
			record: { what: "issue", fields: [] },
			undo: false,
			goBack: false,
		})
		assert.deepStrictEqual(
			lines.map((line) => line.outside),
			[true, true, true, ...keys.map(() => undefined), undefined],
		)
	})

	// SEEN 2026-12-18: "linked: relates to KIR-834" wore the mark too, a line of four marks in a row
	it("marks no link: a relation is no one's words", () => {
		const marked = activityLines({
			activity: [
				lineOf(1, 0, { type: "link", record: "link_a", field: "created", outside: true }),
				lineOf(2, 1000, {
					type: "link",
					record: "link_a",
					field: "archived",
					now: true,
					outside: true,
				}),
			],
			actors: [],
			record: { what: "issue", fields: [] },
			undo: false,
			goBack: false,
		})
		assert.deepStrictEqual(
			marked.map((line) => line.outside),
			[undefined, undefined],
		)
	})
})
