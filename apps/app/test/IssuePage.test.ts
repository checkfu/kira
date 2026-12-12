import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { Effect } from "effect"
import { describe, it } from "vitest"
import { IssuePage } from "../src/IssuePage.ts"
import { EnterAddsChoice } from "../src/ui/uicontext/components/ChoicePicker.ts"
import { DialogFrame } from "../src/ui/uicontext/components/Dialog.ts"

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
	parent: null,
	original: null,
	archived: false,
	createdAt: 1,
	updatedAt: 1,
}
const detail = {
	issue,
	history: [],
	outside: [],
	original: null,
	duplicates: [],
	parent: null,
	subIssues: [],
	links: [],
}

const me = { email: "ada@example.com", name: "Ada", prefix: "KIR" }
type Detail = Omit<typeof detail, "subIssues"> & {
	readonly subIssues: ReadonlyArray<{ id: string; number: number; title: string; status: "done" }>
}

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

/** The page with an issue loaded and everything else it reads answered with nothing. */
const start = (loaded: Detail) =>
	Effect.map(HtmlScene.make(IssuePage, { number: 9 }), (s) =>
		s
			.loaded("me", me)
			.loaded("detail", loaded)
			.loaded("projects", [])
			.loaded("people", [])
			.loaded("agents", [])
			.loaded("named", [])
			.loaded("thread", [])
			// on the page from the start, closed: the delete confirmation and the two pickers' menus
			.expectMount(DialogFrame({}))
			.expectMount(searchOf(false), EnterAddsChoice({}))
			.expectMount(searchOf(true), EnterAddsChoice({})),
	)
const scene = (loaded: Detail, work: (s: Effect.Success<ReturnType<typeof start>>) => void) =>
	Effect.runSync(Effect.scoped(Effect.map(start(loaded), work)))

const heading = (name: string) => HtmlLocator.role("heading", { name })

describe("the issue page, under the description", () => {
	it("shows one row of small controls and no empty headings", () => {
		scene(detail, (s) => {
			s.expect(HtmlLocator.role("button", { name: "Add sub-issues" }))
				.toExist()
				.expect(heading("Sub-issues"))
				.toBeAbsent()
				.expect(Locator.text("No files yet"))
				.toBeAbsent()
		})
	})

	it("opens the sub-issue field when asked", () => {
		scene(detail, (s) => {
			s.click(HtmlLocator.role("button", { name: "Add sub-issues" }))
				.expect(HtmlLocator.label("New sub-issue"))
				.toExist()
		})
	})

	it("shows the section once there is a sub-issue", () => {
		const withPart = {
			...detail,
			subIssues: [{ id: "issue_2", number: 10, title: "A part", status: "done" as const }],
		}
		scene(withPart, (s) => {
			s.expect(heading("Sub-issues")).toExist().expect(Locator.text("1 of 1 done")).toExist()
		})
	})
})
