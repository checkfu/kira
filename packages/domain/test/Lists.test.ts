import * as Domain from "@alchemy.run/domain"
import { Story } from "@alchemy.run/domain/Story"
import { describe, expect, it } from "@effect/vitest"
import * as Layer from "effect/Layer"
import { ISSUES } from "@kira/core/Counter/Counter.aggregate"
import { Email } from "@kira/core/Email"
import { PersonJoined, PersonName } from "@kira/core/Person/JoinWorkspace.command"
import { Person } from "@kira/core/Person/Person.aggregate"
import { CurrentStamp, personOnScreen } from "@kira/kit/Stamp"
import { Issue } from "@kira/issues/Issue.aggregate"
import { IssueId } from "@kira/issues/Issue.id"
import { IssueDescription, IssueTitle } from "@kira/issues/Issue.values"
import { IssueArchived } from "@kira/issues/IssueArchive.command"
import { IssueAssigned } from "@kira/issues/IssueAssign.command"
import { IssueFiled } from "@kira/issues/IssueFile.command"
import { IssueProject } from "@kira/issues/IssueProject.aggregate"
import { IssueProjectCreated } from "@kira/issues/IssueProjectCreate.command"
import { IssueProjectArchived } from "@kira/issues/IssueProjectEdit.command"
import { IssueProjectSearch } from "@kira/issues/IssueProjectSearch.query"
import { IssueCounts, IssueSearch } from "@kira/issues/IssueSearch.query"
import { IssueProjectSet } from "@kira/issues/IssueSetProject.command"
import { IssuePrioritySet } from "@kira/issues/IssueSetPriority.command"
import { IssueStatusSet } from "@kira/issues/IssueSetStatus.command"
import { ProjectId } from "@kira/issues/Project.id"
import { foldRow } from "@kira/issues/StoredRow"
import type { StoredRow } from "@kira/issues/StoredRow"
import { ProjectDescription, ProjectTitle } from "@kira/issues/Project.values"
import { Kira, KiraInMemory } from "../src/Kira.model.ts"

const story = Story.make(Kira, { layer: KiraInMemory.pipe(Layer.provideMerge(Domain.VaultTest)) })

const ada = Email.make("ada@example.com")
const grace = Email.make("grace@example.com")
const stamp = personOnScreen(ada)
const as = (email: Email) => Story.provide(CurrentStamp, personOnScreen(email))

const issue = (n: number) => Issue.ref(IssueId.make(`issue-${n}`))
const launch = IssueProject.ref(ProjectId.make("project-1"))
const later = IssueProject.ref(ProjectId.make("project-2"))

const filed = (n: number, assignee: Email | null = null) =>
	new IssueFiled({
		counter: ISSUES,
		number: n,
		title: Domain.sealedInTest(IssueTitle, issue(n).id, `Issue ${n}`),
		description: Domain.sealedInTest(IssueDescription, issue(n).id, ""),
		status: "backlog",
		priority: "none",
		assignee,
		stamp,
	})

const created = (project: typeof launch, name: string) =>
	new IssueProjectCreated({
		title: Domain.sealedInTest(ProjectTitle, project.id, name),
		description: Domain.sealedInTest(ProjectDescription, project.id, ""),
		status: "planned",
		priority: "high",
		lead: null,
		start: null,
		target: null,
		stamp,
	})

const joined = Story.given(
	Person.ref(ada),
	new PersonJoined({ name: Domain.sealedInTest(PersonName, ada, "Ada"), stamp }),
)

it.effect("issues are listed newest first, a page at a time", () =>
	story(
		joined,
		Story.given(issue(1), filed(1)),
		Story.given(issue(2), filed(2)),
		Story.given(issue(3), filed(3)),
		as(ada),
		Story.query(IssueSearch, {}, [{ number: 3 }, { number: 2 }], { take: 2 }),
		Story.query(
			IssueSearch,
			{},
			(page) => {
				expect(page.cursor).toBe("2")
			},
			{ take: 2 },
		),
		Story.query(IssueSearch, {}, [{ number: 1 }], { take: 2, after: "2" }),
		Story.query(
			IssueSearch,
			{},
			(page) => {
				expect(page.cursor).toBeNull()
			},
			{ take: 2, after: "2" },
		),
	),
)

it.effect(
	"a list filters by status, assignee, project and number, and leaves archived issues out",
	() =>
		story(
			joined,
			Story.given(
				issue(1),
				filed(1, ada),
				new IssueStatusSet({ from: "backlog", to: "todo", stamp }),
			),
			Story.given(issue(2), filed(2), new IssueStatusSet({ from: "backlog", to: "done", stamp })),
			Story.given(
				issue(3),
				filed(3, grace),
				new IssueProjectSet({ from: null, to: launch.id, stamp }),
			),
			Story.given(issue(4), filed(4), new IssueArchived({ stamp })),
			as(ada),
			Story.query(IssueSearch, { statuses: ["todo", "backlog"] }, [{ number: 3 }, { number: 1 }]),
			Story.query(IssueSearch, { assignee: ada }, [{ number: 1 }]),
			Story.query(IssueSearch, { assignee: null }, [{ number: 2 }]),
			Story.query(IssueSearch, { project: launch.id }, [{ number: 3, project: launch.id }]),
			Story.query(IssueSearch, { project: null }, [{ number: 2 }, { number: 1 }]),
			Story.query(IssueSearch, { number: 2 }, [{ number: 2, status: "done" }]),
			Story.query(IssueSearch, { number: 4 }, []),
			Story.query(IssueSearch, { number: 4, archived: true }, [{ number: 4, archived: true }]),
		),
)

it.effect("a list in board order goes by status, then priority, then newest, across pages", () =>
	story(
		joined,
		Story.given(issue(1), filed(1), new IssueStatusSet({ from: "backlog", to: "todo", stamp })),
		Story.given(issue(2), filed(2)),
		Story.given(issue(3), filed(3), new IssuePrioritySet({ from: "none", to: "urgent", stamp })),
		Story.given(issue(4), filed(4)),
		as(ada),
		Story.query(IssueSearch, { order: "board" }, [{ number: 3 }, { number: 4 }], { take: 2 }),
		Story.query(
			IssueSearch,
			{ order: "board" },
			(page) => {
				expect(page.cursor).toBe("0.4.4")
			},
			{ take: 2 },
		),
		Story.query(IssueSearch, { order: "board" }, [{ number: 2 }, { number: 1 }], {
			take: 2,
			after: "0.4.4",
		}),
	),
)

it.effect("a list comes with its titles opened, and finds issues by their words or key", () =>
	story(
		joined,
		Story.given(issue(1), filed(1)),
		Story.given(issue(12), filed(12)),
		as(ada),
		Story.query(IssueSearch, {}, [
			{ number: 12, titleText: "Issue 12" },
			{ number: 1, titleText: "Issue 1" },
		]),
		Story.query(IssueSearch, { text: "issue 12" }, [{ number: 12 }]),
		Story.query(IssueSearch, { text: "KIR-1" }, [{ number: 12 }, { number: 1 }]),
		Story.query(IssueSearch, { text: "nothing" }, []),
	),
)

it.effect("a list's counts say how many issues each status has", () =>
	story(
		joined,
		Story.given(issue(1), filed(1), new IssueStatusSet({ from: "backlog", to: "done", stamp })),
		Story.given(issue(2), filed(2)),
		Story.given(issue(3), filed(3), new IssueProjectSet({ from: null, to: launch.id, stamp })),
		Story.given(issue(4), filed(4), new IssueArchived({ stamp })),
		as(ada),
		Story.query(IssueCounts, {}, { byStatus: { backlog: 2, done: 1 } }),
		Story.query(IssueCounts, { project: launch.id }, { byStatus: { backlog: 1 } }),
		Story.query(IssueCounts, { statuses: ["done"] }, { byStatus: { done: 1 } }),
	),
)

it.effect("a list reads the card the board shows", () =>
	story(
		joined,
		Story.given(issue(1), filed(1), new IssueAssigned({ from: null, to: grace, stamp })),
		as(ada),
		Story.query(IssueSearch, {}, [
			{ number: 1, assignee: grace, status: "backlog", archived: false },
		]),
	),
)

it.effect("projects are listed with their progress, archived ones left out", () =>
	story(
		joined,
		Story.given(launch, created(launch, "Launch")),
		Story.given(later, created(later, "Later"), new IssueProjectArchived({ stamp })),
		Story.given(issue(1), filed(1), new IssueProjectSet({ from: null, to: launch.id, stamp })),
		Story.given(
			issue(2),
			filed(2),
			new IssueProjectSet({ from: null, to: launch.id, stamp }),
			new IssueStatusSet({ from: "backlog", to: "done", stamp }),
		),
		Story.given(
			issue(3),
			filed(3),
			new IssueProjectSet({ from: null, to: launch.id, stamp }),
			new IssueStatusSet({ from: "backlog", to: "canceled", stamp }),
		),
		as(ada),
		Story.query(IssueProjectSearch, {}, [{ id: launch.id, progress: { done: 1, total: 2 } }]),
		Story.query(IssueProjectSearch, { archived: true }, (page) => {
			expect(page.entries.map((project) => project.id).toSorted()).toEqual([launch.id, later.id])
		}),
	),
)

/** A fold over strings: each step appends itself, and "skip" makes no card. */
const fold = (step: string) => (card: string | undefined) =>
	step === "skip" ? undefined : `${card ?? ""}${step}`

/** A row after a run of deliveries, each a sequence number and a step. */
const replay = (
	row: StoredRow<string> | undefined,
	version: number,
	steps: ReadonlyArray<readonly [number, string]>,
) => steps.reduce((r, [seq, step]) => foldRow(r, version, seq, fold(step)), row)

describe("a projection row during a replay", () => {
	it("folds each event once, by its sequence number", () => {
		const row = replay(undefined, 0, [
			[1, "a"],
			[2, "b"],
			[2, "b"],
			[1, "a"],
			[3, "c"],
		])
		expect(row).toEqual({ card: "abc", seq: 3, version: 0, pending: undefined })
	})

	it("keeps answering with the earlier version's card until the replay catches up", () => {
		const old: StoredRow<string> = { card: "ABC", seq: 3, version: 0, pending: undefined }
		const halfway = replay(old, 1, [
			[1, "a"],
			[2, "b"],
		])
		expect(halfway).toEqual({ card: "ABC", seq: 3, version: 0, pending: { card: "ab", seq: 2 } })
		expect(replay(halfway, 1, [[2, "b"]])).toEqual(halfway)
		expect(replay(halfway, 1, [[3, "c"]])).toEqual({
			card: "abc",
			seq: 3,
			version: 1,
			pending: undefined,
		})
	})

	it("moves on past the earlier card once the replay reaches it", () => {
		const old: StoredRow<string> = { card: "A", seq: 1, version: 0, pending: undefined }
		expect(
			replay(old, 1, [
				[1, "a"],
				[2, "b"],
			]),
		).toEqual({ card: "ab", seq: 2, version: 1, pending: undefined })
	})

	it("changes nothing for an event that makes no card", () => {
		expect(replay(undefined, 0, [[1, "skip"]])).toBeUndefined()
	})
})
