import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Router } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { IssuePage } from "../src/IssuePage.ts"
import { NowProvider } from "../src/Now.ts"
import { ProjectPage } from "../src/ProjectPage.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A record's activity on a real board in memory: a line of its history is undone from the
// stream, and the record can be taken back to a line. An issue's page and a project's share it.

// Each page as the shell draws it: under the words, the clock and the toasts.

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
						Toaster(h, { children: [IssuePage(h, { key: "page", props: { number: 1 } })] }),
				}),
		}),
})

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
						Toaster(h, { children: [ProjectPage(h, { key: "page", props: { id: "p1" } })] }),
				}),
		}),
})

/**
 * A project date's type-a-date field, in the side column (the pills under the name have their
 * own). Opening its popover focuses a field, which a page on the
 * test host has no document for, so the field is typed into as it stands.
 */
const typedDay = (key: "start" | "target") =>
	Locator.make(`the ${key} date's type-a-date field`, (root) =>
		Locator.elements(root).filter(
			(node) =>
				node.tag === "input" &&
				node.attrs?.["aria-label"] === "Type a date" &&
				[key, "side"].every((part) => (node.attrs?.["aria-describedby"] ?? "").includes(part)),
		),
	)

describe("a record's activity", () => {
	// SEEN on live: a target picked before the start took the start along unsaid, and the
	// history read as if the person had moved the start themselves
	it("says when a picked date took the project's other date along, on the page and in its history", async () => {
		// of this year: a date of another is shown with its year
		const year = new Date().getFullYear()
		const { board, layer } = world((board) => {
			board.projects.create({ id: "p1", title: "Web" }, person(BEA, 2), "p1")
			board.projects.edit("p1", "start", null, year * 10_000 + 1215, person(BEA, 2), "p1s")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProject, {})
			yield* page.type(typedDay("target"), `${year}-12-11`)
			yield* page.keydown(typedDay("target"), "Enter")
			const project = board.projects.get("p1")
			assert.deepStrictEqual(
				[project?.start, project?.target],
				[year * 10_000 + 1211, year * 10_000 + 1211],
			)
			yield* page
				.expect(
					Locator.text("Start date moved to Dec 11 so the project doesn't end before it starts."),
				)
				.toExist()
			yield* page
				.expect(Locator.text("moved the start date to Dec 11 to match the target date"))
				.toExist()
			yield* page.expect(Locator.text("changed the start date from Dec 15 to Dec 11")).toBeAbsent()
			const undoStart = HtmlLocator.role("button", {
				name: /^Undo: moved the start date to Dec 11/,
			})
			yield* page.click(undoStart)
			yield* page
				.expect(
					Locator.text(
						"This would move the start past the target. Undo the target date change first.",
					),
				)
				.toExist()
			yield* page.expect(undoStart).toExist()
			// and the mirror: a start picked after the target takes the target along
			yield* page.type(typedDay("start"), `${year}-12-20`)
			yield* page.keydown(typedDay("start"), "Enter")
			const later = board.projects.get("p1")
			assert.deepStrictEqual(
				[later?.start, later?.target],
				[year * 10_000 + 1220, year * 10_000 + 1220],
			)
			yield* page
				.expect(
					Locator.text("Target date moved to Dec 20 so the project doesn't end before it starts."),
				)
				.toExist()
			yield* page
				.expect(Locator.text("moved the target date to Dec 20 to match the start date"))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("undoes a line of an issue's history from the stream, and says so", async () => {
		const { board, layer } = world((board) => {
			board.issues.file({ id: "issue_a", title: "Ship it" }, person(BEA, 2), "k1")
			board.issues.edit("issue_a", "title", "Ship it", "Ship it soon", person(BEA, 3), "k2")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* page.click(HtmlLocator.role("button", { name: /^Undo: .*Ship it soon/ }))
			assert.strictEqual(board.issues.get("issue_a")?.title, "Ship it")
			yield* page.expect(Locator.text("Undone")).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	// SEEN at 390: every line carried "Undo" and "Go back here" as bare words, a wall of buttons
	it("keeps a line's actions behind one button on a touch screen, each in a sheet it opens", async () => {
		const { board, layer } = world((board) => {
			board.issues.file({ id: "issue_a", title: "Ship it" }, person(BEA, 2), "k1")
			board.issues.edit("issue_a", "title", "Ship it", "Ship it soon", person(BEA, 3), "k2")
		})
		// the line's one button, and the sheet it names by id
		const more = Locator.make("the line's actions button", (root) =>
			Locator.elements(root).filter(
				(node) =>
					node.tag === "button" &&
					/^Actions for: .*Ship it soon/u.test(node.attrs?.["aria-label"] ?? "") &&
					Locator.elements(root).some(
						(sheet) =>
							sheet.attrs?.["popover"] === "auto" &&
							sheet.attrs["id"] === node.attrs?.["popovertarget"],
					),
			),
		)
		// the sheet's own Undo: it shuts the sheet as it is pressed
		const undo = Locator.make("the sheet's Undo", (root) =>
			Locator.elements(root).filter(
				(node) =>
					node.tag === "button" &&
					/^Undo: .*Ship it soon/u.test(node.attrs?.["aria-label"] ?? "") &&
					node.attrs?.["popovertargetaction"] === "hide",
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* page.expect(more).toExist()
			yield* page.click(undo)
			assert.strictEqual(board.issues.get("issue_a")?.title, "Ship it")
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("names GitHub for what a pull request moved, lists the pull request, and undoes the move", async () => {
		const { board, layer } = world((board) => {
			board.projects.create({ id: "p1", title: "Web" }, person(BEA, 2), "p1")
			board.projects.edit("p1", "repo", null, "https://github.com/acme/web", person(BEA, 2), "p1r")
			board.issues.file(
				{ id: "issue_a", title: "Ship it", project: "p1", status: "todo" },
				person(BEA, 3),
				"k1",
			)
			// moving is a rule a person sets: none moves an issue until they do
			board.rules.set("pr_opened", null, { _tag: "Move", to: "in_progress" }, person(BEA, 3), "r1")
			board.pullRequests.seen(
				{
					repo: "acme/web",
					number: 7,
					title: "Make login work",
					url: "https://github.com/acme/web/pull/7",
					state: "open",
					body: "Fixes KIR-1",
					branch: "feature",
				},
				4,
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* page.expect(HtmlLocator.role("heading", { name: "Pull requests" })).toExist()
			yield* page.expect(Locator.text("Make login work")).toExist()
			yield* page.expect(Locator.text("GitHub")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: /^Undo: .*In Progress/ }))
			assert.strictEqual(board.issues.get("issue_a")?.status, "todo")
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("undoes a line of a project's history the same way", async () => {
		const { board, layer } = world((board) => {
			board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 2), "k1")
			board.projects.edit("p1", "title", "Launch", "Launch in May", person(BEA, 3), "k2")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProject, {})
			yield* page.click(HtmlLocator.role("button", { name: /^Undo: .*Launch in May/ }))
			assert.strictEqual(board.projects.get("p1")?.title, "Launch")
			yield* page.expect(Locator.text("Undone")).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	// SEEN by a tester: a line's hover actions read "Undo" and "Restore", side by side, as two words
	// for one thing. The second sets the issue back to how it stood after the line: it says so.
	it("asks before taking an issue back to a line, and closes when told not to", async () => {
		const { board, layer } = world((board) => {
			board.issues.file({ id: "issue_a", title: "Ship it" }, person(BEA, 2), "k1")
			board.issues.edit("issue_a", "title", "Ship it", "Ship it soon", person(BEA, 3), "k2")
			board.issues.edit("issue_a", "title", "Ship it soon", "Ship it now", person(BEA, 4), "k3")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* page.expect(Locator.text("Go back to this")).toExist()
			yield* page.expect(Locator.text("Restore")).toBeAbsent()
			yield* page.click(
				HtmlLocator.role("button", {
					name: /^Go back to how it stood after this change: .*Ship it soon/,
				}),
			)
			yield* page.expect(HtmlLocator.role("button", { name: "Cancel" })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Cancel" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Cancel" })).toBeAbsent()
			assert.strictEqual(board.issues.get("issue_a")?.title, "Ship it now")
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("asks for a new confirmation when another field changes during review", async () => {
		const { board, layer } = world((board) => {
			board.issues.file({ id: "issue_a", title: "Ship it", priority: "low" }, person(BEA, 2), "k1")
			board.issues.edit("issue_a", "title", "Ship it", "Ship it soon", person(BEA, 3), "k2")
			board.issues.edit("issue_a", "title", "Ship it soon", "Ship it now", person(BEA, 4), "k3")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* page.click(
				HtmlLocator.role("button", {
					name: /^Go back to how it stood after this change: .*Ship it soon/,
				}),
			)
			const confirm = HtmlLocator.role("button", { name: "Set 1 back" })
			yield* page.expect(confirm).toExist()
			board.issues.edit("issue_a", "priority", "low", "high", person(BEA, 5), "priority")
			yield* page.click(confirm)
			const updated = HtmlLocator.role("button", { name: "Set 2 back" })
			yield* page.expect(updated).toExist()
			assert.strictEqual(board.issues.get("issue_a")?.priority, "high")
			yield* page.click(updated)
			yield* page.expect(updated).toBeAbsent()
			assert.strictEqual(board.issues.get("issue_a")?.priority, "low")
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
	// the sheet's other action: the same ask as the line's own Go back
	it("asks before going back from a line's sheet, as from the line", async () => {
		const { board, layer } = world((board) => {
			board.issues.file({ id: "issue_a", title: "Ship it" }, person(BEA, 2), "k1")
			board.issues.edit("issue_a", "title", "Ship it", "Ship it soon", person(BEA, 3), "k2")
			board.issues.edit("issue_a", "title", "Ship it soon", "Ship it now", person(BEA, 4), "k3")
		})
		const goBack = Locator.make("the sheet's Go back", (root) =>
			Locator.elements(root).filter(
				(node) =>
					node.tag === "button" &&
					/^Go back to how it stood after this change: .*Ship it soon/u.test(
						node.attrs?.["aria-label"] ?? "",
					) &&
					node.attrs?.["popovertargetaction"] === "hide",
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* page.click(goBack)
			yield* page.expect(HtmlLocator.role("button", { name: "Cancel" })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Cancel" }))
			assert.strictEqual(board.issues.get("issue_a")?.title, "Ship it now")
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	// SEEN at 390: the properties sat under the whole page, a screen of activity away from the title
	it("puts an issue's properties after its title and before the rest of the page", async () => {
		const { layer } = world((board) => {
			board.issues.file({ id: "issue_a", title: "Ship it" }, person(BEA, 2), "k1")
		})
		// the properties, only where they come after the title and before the activity under it
		const between = Locator.make("the properties, between the title and the activity", (root) => {
			const all = Locator.elements(root)
			const at = (label: string) => all.findIndex((node) => node.attrs?.["aria-label"] === label)
			const side = all.findIndex(
				(node) => node.tag === "aside" && node.attrs?.["aria-label"] === "Properties",
			)
			const rest = all.findIndex(
				(node) => /^h[23]$/u.test(node.tag ?? "") && Locator.textOf(node) === "Activity",
			)
			return at("Title") !== -1 && at("Title") < side && side < rest
				? all.slice(side, side + 1)
				: []
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* page.expect(HtmlLocator.role("button", { name: /^Status:/ })).toExist()
			yield* page.expect(between).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	// SEEN: Enter in an issue's title did nothing a person could use, and the next words went on
	// into the title
	it("Enter in an issue's title goes on to its description, and Shift+Enter does not", async () => {
		const { layer } = world((board) => {
			board.issues.file(
				{ id: "issue_a", title: "Ship it", description: "Words there already" },
				person(BEA, 2),
				"k1",
			)
		})
		const field = HtmlLocator.role("textbox", { name: "Description" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			const title = HtmlLocator.role("textbox", { name: "Title" })
			yield* page.expect(title).toExist()
			// read, not being changed: its field is not there yet
			yield* page.expect(field).toBeAbsent()
			yield* page.keydown(title, "Enter", { shift: true })
			yield* page.expectIgnored()
			yield* page.expect(field).toBeAbsent()
			yield* page.keydown(title, "Enter")
			yield* page.expect(field).toHaveValue("Words there already")
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("Enter in a project's name goes on to its description", async () => {
		const { layer } = world((board) => {
			board.projects.create(
				{ id: "p1", title: "Launch", description: "What it is for" },
				person(BEA, 2),
				"k1",
			)
		})
		const field = HtmlLocator.role("textbox", { name: "Description" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheProject, {})
			const name = HtmlLocator.role("textbox", { name: "Project name" })
			yield* page.expect(name).toExist()
			yield* page.expect(field).toBeAbsent()
			yield* page.keydown(name, "Enter")
			yield* page.expect(field).toHaveValue("What it is for")
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("starts at its newest lines and comments, and shows those before when asked", async () => {
		const { board, layer } = world((board) => {
			board.issues.file({ id: "issue_a", title: "T0" }, person(BEA, 2), "k")
			for (let at = 1; at <= 120; at += 1) {
				board.issues.edit(
					"issue_a",
					"title",
					`T${at - 1}`,
					`T${at}`,
					person(BEA, 10 + at),
					`t${at}`,
				)
				board.messages.post(
					{ id: `m${at}`, homeType: "issue", home: "issue_a", body: `Said ${at}.` },
					person(BEA, 10 + at),
					`m${at}`,
				)
			}
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			const undo = (at: number) =>
				HtmlLocator.role("button", { name: `Undo: renamed the issue to “T${at}”` })
			// a line further back has a later name over it, so its button is the one that goes back to it
			const line = (at: number) =>
				HtmlLocator.role("button", {
					name: `Go back to how it stood after this change: renamed the issue to “T${at}”`,
				})
			const earlier = (what: string) => HtmlLocator.role("button", { name: `Show earlier ${what}` })
			const said = (at: number) => Locator.text(`Said ${at}.`)
			yield* page.expect(undo(120)).toExist()
			yield* page.expect(undo(119)).toBeAbsent()
			yield* page.expect(line(71)).toExist()
			yield* page.expect(line(70)).toBeAbsent()
			yield* page.expect(said(71)).toExist()
			yield* page.expect(said(70)).toBeAbsent()
			yield* page.click(earlier("changes"))
			yield* page.expect(line(21)).toExist()
			yield* page.expect(line(20)).toBeAbsent()
			// a change made here meanwhile takes no line away from those read
			yield* page.click(undo(120))
			yield* page.expect(line(71)).toExist()
			yield* page.expect(line(70)).toExist()
			assert.strictEqual(board.issues.get("issue_a")?.title, "T119")
			yield* page.click(earlier("changes"))
			yield* page.expect(line(1)).toExist()
			yield* page.expect(earlier("changes")).toBeAbsent()
			yield* page.click(earlier("comments"))
			yield* page.expect(said(21)).toExist()
			yield* page.expect(said(20)).toBeAbsent()
			yield* page.click(earlier("comments"))
			yield* page.expect(said(1)).toExist()
			yield* page.expect(earlier("comments")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("has the comment a link names, however old, with what was said in reply", async () => {
		const { layer } = world((board) => {
			board.issues.file({ id: "issue_a", title: "Ship it" }, person(BEA, 2), "k")
			for (let at = 1; at <= 60; at += 1) {
				board.messages.post(
					{ id: `m${at}`, homeType: "issue", home: "issue_a", body: `Said ${at}.` },
					person(BEA, 10 + at),
					`m${at}`,
				)
			}
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheIssue, {})
			yield* page.expect(Locator.text("Said 11.")).toExist()
			yield* page.expect(Locator.text("Said 3.")).toBeAbsent()
			const router = yield* Router.Router
			yield* router.navigate("/issue/KIR-1#message-m3")
			yield* TestHost.settle
			yield* page.expect(Locator.text("Said 3.")).toExist()
			yield* page.expect(Locator.text("Said 4.")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})
