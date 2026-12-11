import * as Domain from "@alchemy.run/domain"
import { Story } from "@alchemy.run/domain/Story"
import { describe, expect, it } from "@effect/vitest"
import * as Layer from "effect/Layer"
import { TASKS } from "@kira/core/Counter/Counter.aggregate"
import { Email } from "@kira/core/Email"
import { PersonJoined, PersonName } from "@kira/core/Person/JoinWorkspace.command"
import { Person } from "@kira/core/Person/Person.aggregate"
import { CurrentStamp, personOnScreen } from "@kira/kit/Stamp"
import { Task } from "@kira/tasks/Task.aggregate"
import { TaskId } from "@kira/tasks/Task.id"
import { TaskDescription, TaskTitle } from "@kira/tasks/Task.values"
import { TaskArchived } from "@kira/tasks/TaskArchive.command"
import { TaskAssigned } from "@kira/tasks/TaskAssign.command"
import { TaskFiled } from "@kira/tasks/TaskFile.command"
import { Project } from "@kira/core/Project/Project.aggregate"
import { ProjectCreated } from "@kira/core/Project/ProjectCreate.command"
import { ProjectArchived } from "@kira/core/Project/ProjectEdit.command"
import { TaskProjectSearch } from "@kira/tasks/TaskProjectSearch.query"
import { TaskCounts, TaskSearch } from "@kira/tasks/TaskSearch.query"
import { TaskProjectSet } from "@kira/tasks/TaskSetProject.command"
import { TaskPrioritySet } from "@kira/tasks/TaskSetPriority.command"
import { TaskStatusSet } from "@kira/tasks/TaskSetStatus.command"
import { ProjectId } from "@kira/core/Project/Project.id"
import { foldRow } from "@kira/core/StoredRow"
import type { StoredRow } from "@kira/core/StoredRow"
import { ProjectDescription, ProjectTitle } from "@kira/core/Project/Project.values"
import { Kira, KiraInMemory } from "../src/Kira.model.ts"

const story = Story.make(Kira, { layer: KiraInMemory.pipe(Layer.provideMerge(Domain.VaultTest)) })

const ada = Email.make("ada@example.com")
const grace = Email.make("grace@example.com")
const stamp = personOnScreen(ada)
const as = (email: Email) => Story.provide(CurrentStamp, personOnScreen(email))

const task = (n: number) => Task.ref(TaskId.make(`task-${n}`))
const launch = Project.ref(ProjectId.make("project-1"))
const later = Project.ref(ProjectId.make("project-2"))

const filed = (n: number, assignee: Email | null = null) =>
	new TaskFiled({
		counter: TASKS,
		number: n,
		title: Domain.sealedInTest(TaskTitle, task(n).id, `Task ${n}`),
		description: Domain.sealedInTest(TaskDescription, task(n).id, ""),
		status: "backlog",
		priority: "none",
		assignee,
		stamp,
	})

const created = (project: typeof launch, name: string) =>
	new ProjectCreated({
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

it.effect("tasks are listed newest first, a page at a time", () =>
	story(
		joined,
		Story.given(task(1), filed(1)),
		Story.given(task(2), filed(2)),
		Story.given(task(3), filed(3)),
		as(ada),
		Story.query(TaskSearch, {}, [{ number: 3 }, { number: 2 }], { take: 2 }),
		Story.query(
			TaskSearch,
			{},
			(page) => {
				expect(page.cursor).toBe("2")
			},
			{ take: 2 },
		),
		Story.query(TaskSearch, {}, [{ number: 1 }], { take: 2, after: "2" }),
		Story.query(
			TaskSearch,
			{},
			(page) => {
				expect(page.cursor).toBeNull()
			},
			{ take: 2, after: "2" },
		),
	),
)

it.effect(
	"a list filters by status, assignee, project and number, and leaves archived tasks out",
	() =>
		story(
			joined,
			Story.given(
				task(1),
				filed(1, ada),
				new TaskStatusSet({ from: "backlog", to: "todo", stamp }),
			),
			Story.given(task(2), filed(2), new TaskStatusSet({ from: "backlog", to: "done", stamp })),
			Story.given(
				task(3),
				filed(3, grace),
				new TaskProjectSet({ from: null, to: launch.id, stamp }),
			),
			Story.given(task(4), filed(4), new TaskArchived({ stamp })),
			as(ada),
			Story.query(TaskSearch, { statuses: ["todo", "backlog"] }, [{ number: 3 }, { number: 1 }]),
			Story.query(TaskSearch, { assignee: ada }, [{ number: 1 }]),
			Story.query(TaskSearch, { assignee: null }, [{ number: 2 }]),
			Story.query(TaskSearch, { project: launch.id }, [{ number: 3, project: launch.id }]),
			Story.query(TaskSearch, { project: null }, [{ number: 2 }, { number: 1 }]),
			Story.query(TaskSearch, { number: 2 }, [{ number: 2, status: "done" }]),
			Story.query(TaskSearch, { number: 4 }, []),
			Story.query(TaskSearch, { number: 4, archived: true }, [{ number: 4, archived: true }]),
		),
)

it.effect("a list in board order goes by status, then priority, then newest, across pages", () =>
	story(
		joined,
		Story.given(task(1), filed(1), new TaskStatusSet({ from: "backlog", to: "todo", stamp })),
		Story.given(task(2), filed(2)),
		Story.given(task(3), filed(3), new TaskPrioritySet({ from: "none", to: "urgent", stamp })),
		Story.given(task(4), filed(4)),
		as(ada),
		Story.query(TaskSearch, { order: "board" }, [{ number: 3 }, { number: 4 }], { take: 2 }),
		Story.query(
			TaskSearch,
			{ order: "board" },
			(page) => {
				expect(page.cursor).toBe("0.4.4")
			},
			{ take: 2 },
		),
		Story.query(TaskSearch, { order: "board" }, [{ number: 2 }, { number: 1 }], {
			take: 2,
			after: "0.4.4",
		}),
	),
)

it.effect("a list comes with its titles opened, and finds tasks by their words or key", () =>
	story(
		joined,
		Story.given(task(1), filed(1)),
		Story.given(task(12), filed(12)),
		as(ada),
		Story.query(TaskSearch, {}, [
			{ number: 12, titleText: "Task 12" },
			{ number: 1, titleText: "Task 1" },
		]),
		Story.query(TaskSearch, { text: "task 12" }, [{ number: 12 }]),
		Story.query(TaskSearch, { text: "KIR-1" }, [{ number: 12 }, { number: 1 }]),
		// a key finds its task by the number after the dash, whatever the prefix
		Story.query(TaskSearch, { text: "ABC-12" }, [{ number: 12 }]),
		Story.query(TaskSearch, { text: "nothing" }, []),
	),
)

it.effect("a list's counts say how many tasks each status has", () =>
	story(
		joined,
		Story.given(task(1), filed(1), new TaskStatusSet({ from: "backlog", to: "done", stamp })),
		Story.given(task(2), filed(2)),
		Story.given(task(3), filed(3), new TaskProjectSet({ from: null, to: launch.id, stamp })),
		Story.given(task(4), filed(4), new TaskArchived({ stamp })),
		as(ada),
		Story.query(TaskCounts, {}, { byStatus: { backlog: 2, done: 1 } }),
		Story.query(TaskCounts, { project: launch.id }, { byStatus: { backlog: 1 } }),
		Story.query(TaskCounts, { statuses: ["done"] }, { byStatus: { done: 1 } }),
	),
)

it.effect("a list reads the card the board shows", () =>
	story(
		joined,
		Story.given(task(1), filed(1), new TaskAssigned({ from: null, to: grace, stamp })),
		as(ada),
		Story.query(TaskSearch, {}, [
			{ number: 1, assignee: grace, status: "backlog", archived: false },
		]),
	),
)

it.effect("projects are listed with their progress, archived ones left out", () =>
	story(
		joined,
		Story.given(launch, created(launch, "Launch")),
		Story.given(later, created(later, "Later"), new ProjectArchived({ stamp })),
		Story.given(task(1), filed(1), new TaskProjectSet({ from: null, to: launch.id, stamp })),
		Story.given(
			task(2),
			filed(2),
			new TaskProjectSet({ from: null, to: launch.id, stamp }),
			new TaskStatusSet({ from: "backlog", to: "done", stamp }),
		),
		Story.given(
			task(3),
			filed(3),
			new TaskProjectSet({ from: null, to: launch.id, stamp }),
			new TaskStatusSet({ from: "backlog", to: "canceled", stamp }),
		),
		as(ada),
		Story.query(TaskProjectSearch, {}, [{ id: launch.id, progress: { done: 1, total: 2 } }]),
		Story.query(TaskProjectSearch, { archived: true }, (page) => {
			expect(page.entries.map((project) => project.id).toSorted()).toEqual([launch.id, later.id])
		}),
	),
)

it.effect("a project is found by its name in any case, by its words, or by its id", () =>
	story(
		joined,
		Story.given(launch, created(launch, "Spring Launch")),
		Story.given(later, created(later, "Later"), new ProjectArchived({ stamp })),
		as(ada),
		Story.query(TaskProjectSearch, { name: " spring launch " }, [
			{ id: launch.id, titleText: "Spring Launch" },
		]),
		Story.query(TaskProjectSearch, { name: "Spring" }, []),
		Story.query(TaskProjectSearch, { name: launch.id }, [{ id: launch.id }]),
		Story.query(TaskProjectSearch, { text: "launch spr" }, [{ id: launch.id }]),
		Story.query(TaskProjectSearch, { text: "later" }, []),
		Story.query(TaskProjectSearch, { name: "later", archived: true }, [{ id: later.id }]),
		Story.query(TaskProjectSearch, { ids: [later.id, launch.id], archived: true }, (page) => {
			expect(page.entries.map((project) => project.titleText).toSorted()).toEqual([
				"Later",
				"Spring Launch",
			])
		}),
	),
)

it.effect("a task in a list says its project's name", () =>
	story(
		joined,
		Story.given(launch, created(launch, "Launch")),
		Story.given(task(1), filed(1), new TaskProjectSet({ from: null, to: launch.id, stamp })),
		Story.given(task(2), filed(2)),
		as(ada),
		Story.query(TaskSearch, {}, [
			{ number: 2, projectTitle: null },
			{ number: 1, projectTitle: "Launch" },
		]),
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
