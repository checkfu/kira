import { Command } from "effect/ui"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { Effect } from "effect"
import { assert, describe, it } from "vitest"
import type { PullRequest } from "@kira/board/PullRequests"
import { CopySettled, CopyText } from "../src/Clipboard.ts"
import { RecordMore, RecordMoreEvents } from "../src/RecordMore.ts"
import { IssuePage } from "../src/IssuePage.ts"
import { noWalk, ReadWalk } from "../src/issue/Walk.ts"
import { dueStanding } from "../src/Issue.ts"
import { editIssue, ON_ITS_PAGE } from "../src/kira/Edits.ts"
import { CopyIssue, EditIssue } from "../src/kira/Issues.ts"
import { copiedToast } from "../src/NewIssue.ts"
import {
	EnterAddsChoice,
	LastTriggerTakesFocusBack,
} from "../src/ui/uicontext/components/ChoicePicker.ts"
import { DatePicker, DatePickerEvents } from "../src/ui/uicontext/components/DatePicker.ts"
import { showToast, ToastProvider } from "../src/ui/uicontext/components/Toast.ts"

// The issue page under its description: nothing on the issue is one row of small controls,
// and a part gets its heading only once it holds something.

const issue = {
	id: "issue_1",
	number: 9,
	title: "Ship it",
	description: "",
	status: "todo" as const,
	priority: "none" as const,
	assignee: null,
	delegate: null,
	project: null,
	milestone: null,
	cycle: null,
	parent: null,
	original: null,
	labels: [],
	due: null as number | null,
	estimate: null,
	archived: false,
	createdAt: 1,
	updatedAt: 1,
}
const detail = {
	issue,
	history: [],
	earlier: null,
	outside: [],
	original: null,
	duplicates: [],
	parent: null,
	subIssues: [],
	links: [],
	pullRequests: [] as ReadonlyArray<PullRequest>,
	repeats: null,
	named: [],
}

const me = { email: "ada@example.com", name: "Ada", prefix: "KIR" }
type Detail = typeof detail
/** A command a scene expects: what is compared is the command itself, not what its answer becomes. */
const asked = Command.match({ onSuccess: () => null, onFailure: () => null })

/** A picker's search box: the one that finds an issue to link, or the properties' own. */
const searchOf = (linking: boolean) =>
	Locator.make(linking ? "the link search" : "the property search", (root) =>
		Locator.elements(root).filter(
			(node) =>
				node.tag === "div" &&
				(node.children ?? []).some(
					(child) =>
						child.tag === "input" && (child.attrs?.["aria-label"] === "Find an issue…") === linking,
				),
		),
	)

/** A picker menu's list of choices: the element after its search, in the same popup. */
const listOf = (linking: boolean) =>
	Locator.make(`the ${linking ? "link" : "property"} picker's list`, (root) => {
		const all = Locator.elements(root)
		const lists = new Set(
			all.flatMap((node) => {
				const kids = node.children ?? []
				const at = kids.findIndex(
					(child) =>
						child.tag === "div" &&
						(child.children ?? []).some(
							(input) =>
								input.tag === "input" &&
								(input.attrs?.["aria-label"] === "Find an issue…") === linking,
						),
				)
				const list = at === -1 ? undefined : kids[at + 1]
				return list === undefined ? [] : [list]
			}),
		)
		// found among the root's own elements, so each is of the root's node type
		return all.filter((each) => lists.has(each))
	})

/** The page with an issue loaded and everything else it reads answered with nothing. */
const answered = (loaded: Detail, props: PageProps) =>
	Effect.map(HtmlScene.make(IssuePage, props), (s) =>
		s
			// opened on its own, from no list
			.resolve(ReadWalk, noWalk)
			.loaded("me", me)
			.loaded("preferences", { keys: {} })
			// the workspace is KIR, and was ACME before
			.loaded("prefixes", { prefix: "KIR", next: 10, former: ["ACME"] })
			.loaded("detail", loaded)
			.loaded("place", { place: null, of: 0, near: [] })
			.loaded("projects", [])
			.loaded("people", [])
			.loaded("bots", [])
			.loaded("hosted", [])
			.loaded("labels", [])
			.loaded("named", [])
			.loaded("contacts", [])
			.loaded("cycles", []),
	)
type PageProps = { readonly number: number; readonly prefix?: string }
const start = (loaded: Detail, props: PageProps = { number: 9 }) =>
	Effect.map(answered(loaded, props), (s) =>
		// on the page from the start, closed: the two pickers' menus
		s
			.expectMount(searchOf(false), EnterAddsChoice({}))
			.expectMount(searchOf(true), EnterAddsChoice({}))
			.expectMount(listOf(false), LastTriggerTakesFocusBack({}))
			.expectMount(listOf(true), LastTriggerTakesFocusBack({})),
	)
const scene = (
	loaded: Detail,
	work: (s: Effect.Success<ReturnType<typeof start>>) => void,
	props?: PageProps,
) => Effect.runSync(Effect.scoped(Effect.map(start(loaded, props), work)))

const heading = (name: string) => HtmlLocator.role("heading", { name })

describe("the issue page, opened by a key", () => {
	// the key's letters are the workspace's now, or were before: one issue under any of them
	it.each(["KIR", "ACME"])("opens the issue by its key under %s", (prefix) => {
		scene(
			detail,
			(s) => {
				s.expect(HtmlLocator.label("Title")).toHaveValue("Ship it")
			},
			{ number: 9, prefix },
		)
	})

	it("follows remote prefix changes while open under a former key", () => {
		scene(
			detail,
			(s) => {
				s.loaded("prefixes", { prefix: "ENG", next: 10, former: ["ACME", "KIR"] })
					.childEmit(RecordMore, "more:issue_1", RecordMoreEvents.Picked({ value: "key" }))
					.expectExact(CopyText.make({ text: "ENG-9", title: "Copied ENG-9" }))
					.resolve(CopyText, CopySettled.make({ title: "Copied ENG-9", copied: true }))
					.sent(
						ToastProvider,
						showToast({ id: "copy:Copied ENG-9", title: "Copied ENG-9", variant: "success" }),
					)
					.expect(HtmlLocator.label("Title"))
					.toHaveValue("Ship it")
					.loaded("prefixes", { prefix: "OPS", next: 10, former: ["ACME", "KIR", "ENG"] })
					.childEmit(RecordMore, "more:issue_1", RecordMoreEvents.Picked({ value: "copy" }))
					.expectExact(CopyIssue.make({ from: "issue_1" }).pipe(asked))
					.resolve(CopyIssue, { ...issue, id: "issue_2", number: 10 })
					.sent(ToastProvider, copiedToast("issue_2", "OPS-10", issue.title))
			},
			{ number: 9, prefix: "KIR" },
		)
	})

	it("is the not-found page under a prefix the workspace never had", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(answered(detail, { number: 9, prefix: "NOPE" }), (s) => {
					// the not-found page stands in its place (a component of its own: the scene draws
					// none of it), and nothing of the issue is shown
					s.expect(HtmlLocator.label("Title")).toBeAbsent()
				}),
			),
		)
	})
})

describe("the issue page, under the description", () => {
	it("shows no empty headings", () => {
		scene(detail, (s) => {
			s.expect(heading("Sub-issues")).toBeAbsent().expect(Locator.text("No files yet")).toBeAbsent()
			s.expect(heading("Pull requests")).toBeAbsent()
		})
	})

	it("lists the pull requests that say they fix it, each a link out with how it stands", () => {
		const pull: PullRequest = {
			id: "acme/web#7",
			repo: "acme/web",
			number: 7,
			title: "Make login work",
			url: "https://github.com/acme/web/pull/7",
			state: "merged",
			session: null,
			checks: { state: "passing", runs: [{ name: "test", state: "passed", url: null }] },
			outside: true,
		}
		scene({ ...detail, pullRequests: [pull] }, (s) => {
			s.expect(heading("Pull requests"))
				.toHaveCount(1)
				.expect(Locator.text("Make login work"))
				.toHaveCount(1)
				.expect(Locator.text("#7"))
				.toHaveCount(1)
				.expect(Locator.text("merged, checks passing"))
				.toHaveCount(1)
		})
	})

	it("copies a git branch name made from the issue's key and title, from More, and says so", () => {
		const title = "Copied the branch name for KIR-9"
		scene({ ...detail, issue: { ...issue, title: "Fix the login page!" } }, (s) => {
			s.childEmit(RecordMore, "more:issue_1", RecordMoreEvents.Picked({ value: "branch" }))
				.expectExact(CopyText.make({ text: "kir-9-fix-the-login-page", title }))
				.resolve(CopyText, CopySettled.make({ title, copied: true }))
				.sent(ToastProvider, showToast({ id: `copy:${title}`, title, variant: "success" }))
		})
	})
})

describe("the issue's Make a copy", () => {
	it("files a copy from More, and says what it was filed as, with a way to open it", () => {
		scene(detail, (s) => {
			s.childEmit(RecordMore, "more:issue_1", RecordMoreEvents.Picked({ value: "copy" }))
				.expectExact(CopyIssue.make({ from: "issue_1" }).pipe(asked))
				.resolve(CopyIssue, { ...issue, id: "issue_2", number: 10 })
				.sent(ToastProvider, copiedToast("issue_2", "KIR-10", issue.title))
		})
	})
})

describe("the issue's due date", () => {
	it("is a property beside the others: none at first, and a day picked is saved as the issue's", () => {
		scene(detail, (s) => {
			s.expect(HtmlLocator.role("button", { name: "Due date: No due date" }))
				.toHaveCount(1)
				.childEmit(DatePicker, "due", DatePickerEvents.Picked({ value: "2027-03-31" }))
				.expectExact(editIssue(ON_ITS_PAGE, issue, { due: 20_270_331 }))
				.resolve(EditIssue, { ...issue, due: 20_270_331 })
		})
	})

	it("shows the day it holds, and clearing it saves none", () => {
		const due = { ...issue, due: 20_200_115 }
		scene({ ...detail, issue: due }, (s) => {
			s.expect(HtmlLocator.role("button", { name: "Due date: Jan 15, 2020" }))
				.toHaveCount(1)
				.childEmit(DatePicker, "due", DatePickerEvents.Picked({ value: null }))
				.expectExact(editIssue(ON_ITS_PAGE, due, { due: null }))
				.resolve(EditIssue, { ...due, due: null })
		})
	})

	it("is overdue only while the issue is still owed", () => {
		const today = 20_261_214
		assert.strictEqual(dueStanding({ status: "todo", due: null }, today), "none")
		assert.strictEqual(dueStanding({ status: "todo", due: 20_261_214 }, today), "ahead")
		assert.strictEqual(dueStanding({ status: "in_progress", due: 20_261_213 }, today), "overdue")
		assert.strictEqual(dueStanding({ status: "done", due: 20_261_213 }, today), "closed")
		assert.strictEqual(dueStanding({ status: "canceled", due: 20_261_213 }, today), "closed")
	})
})
