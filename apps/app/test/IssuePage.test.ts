import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { Effect } from "effect"
import { describe, it } from "vitest"
import { IssuePage } from "../src/IssuePage.ts"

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

const start = () => HtmlScene.make(IssuePage, { number: 9 })
const scene = (work: (s: Effect.Success<ReturnType<typeof start>>) => void) =>
	Effect.runSync(Effect.scoped(Effect.map(start(), work)))

const heading = (name: string) => HtmlLocator.role("heading", { name })

describe("the issue page, under the description", () => {
	it("shows one row of small controls and no empty headings", () => {
		scene((s) => {
			s.loaded("me", { email: "ada@example.com", name: "Ada", prefix: "KIR" })
				.loaded("detail", detail)
				.expect(HtmlLocator.role("button", { name: "Add sub-issues" }))
				.toExist()
				.expect(heading("Sub-issues"))
				.toBeAbsent()
				.expect(Locator.text("No files yet"))
				.toBeAbsent()
		})
	})

	it("opens the sub-issue field when asked", () => {
		scene((s) => {
			s.loaded("me", { email: "ada@example.com", name: "Ada", prefix: "KIR" })
				.loaded("detail", detail)
				.click(HtmlLocator.role("button", { name: "Add sub-issues" }))
				.expect(HtmlLocator.label("New sub-issue"))
				.toExist()
		})
	})

	it("shows the section once there is a sub-issue", () => {
		scene((s) => {
			s.loaded("me", { email: "ada@example.com", name: "Ada", prefix: "KIR" })
				.loaded("detail", {
					...detail,
					subIssues: [{ id: "issue_2", number: 10, title: "A part", status: "done" as const }],
				})
				.expect(heading("Sub-issues"))
				.toExist()
				.expect(Locator.text("1 of 1 done"))
				.toExist()
		})
	})
})
