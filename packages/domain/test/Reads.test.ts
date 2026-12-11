import * as Domain from "@alchemy.run/domain"
import { Story } from "@alchemy.run/domain/Story"
import { describe, expect, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { Counter, TASKS, NumberTaken } from "@kira/core/Counter/Counter.aggregate"
import { Email } from "@kira/core/Email"
import { Events } from "@kira/core/History/Events.query"
import { HistoryInMemory } from "@kira/core/History/HistoryStore"
import { Pulse } from "@kira/core/History/Pulse.query"
import { Trace } from "@kira/core/History/Trace.query"
import { PersonJoined, PersonName } from "@kira/core/Person/JoinWorkspace.command"
import { Person } from "@kira/core/Person/Person.aggregate"
import { Project } from "@kira/core/Project/Project.aggregate"
import { ProjectId } from "@kira/core/Project/Project.id"
import { ProjectCardStoreInMemory } from "@kira/core/Project/ProjectCards.projection"
import { ProjectCreated } from "@kira/core/Project/ProjectCreate.command"
import { ProjectArchived } from "@kira/core/Project/ProjectEdit.command"
import { ProjectDescription, ProjectTitle } from "@kira/core/Project/Project.values"
import { RecordCard } from "@kira/core/Record/RecordCard.query"
import { RecordCount, Records } from "@kira/core/Record/Records.query"
import { CurrentStamp, personOnScreen, reactionStamp } from "@kira/kit/Stamp"
import { Task } from "@kira/tasks/Task.aggregate"
import { TaskId } from "@kira/tasks/Task.id"
import { TaskDescription, TaskTitle } from "@kira/tasks/Task.values"
import { TaskArchived } from "@kira/tasks/TaskArchive.command"
import { TaskAssigned } from "@kira/tasks/TaskAssign.command"
import { TaskCardStore, TaskCardStoreInMemory } from "@kira/tasks/TaskCards.projection"
import { TaskFiled } from "@kira/tasks/TaskFile.command"
import { TaskRenamed } from "@kira/tasks/TaskRename.command"
import { TaskProjectSet } from "@kira/tasks/TaskSetProject.command"
import { TaskStatusSet } from "@kira/tasks/TaskSetStatus.command"
import { Kira, KiraHandlers, KiraInMemory } from "../src/Kira.model.ts"

const story = Story.make(Kira, { layer: KiraInMemory.pipe(Layer.provideMerge(Domain.VaultTest)) })

const ada = Email.make("ada@example.com")
const grace = Email.make("grace@example.com")
const stamp = personOnScreen(ada)

const task = (n: number) => Task.ref(TaskId.make(`task-${n}`))
const launch = Project.ref(ProjectId.make("project-1"))
const later = Project.ref(ProjectId.make("project-2"))

const title = (n: number, text: string) => Domain.sealedInTest(TaskTitle, task(n).id, text)

const filed = (n: number, assignee: Email | null = null) =>
	new TaskFiled({
		counter: TASKS,
		number: n,
		title: title(n, `Task ${n}`),
		description: Domain.sealedInTest(
			TaskDescription,
			task(n).id,
			`What task ${n} is for.\n\nMore about it.`,
		),
		status: "backlog",
		priority: "none",
		assignee,
		stamp,
	})

const created = (project: typeof launch, name: string) =>
	new ProjectCreated({
		title: Domain.sealedInTest(ProjectTitle, project.id, name),
		description: Domain.sealedInTest(ProjectDescription, project.id, "The plan."),
		status: "planned",
		priority: "high",
		lead: grace,
		start: null,
		target: null,
		stamp,
	})

const joined = Story.given(
	Person.ref(ada),
	new PersonJoined({ name: Domain.sealedInTest(PersonName, ada, "Ada"), stamp }),
)

const asAda = Story.provide(CurrentStamp, stamp)

/** A small workspace: three tasks, two projects, a status undone, and a chain of cause. */
const workspace = [
	joined,
	Story.given(Counter.ref(TASKS), new NumberTaken({ from: 0, to: 3, stamp })),
	Story.given(launch, created(launch, "Launch")),
	Story.given(later, created(later, "Later"), new ProjectArchived({ stamp })),
	// task-1: filed; assigned by a reaction to its filing; put in a project by a reaction to that.
	Story.given(
		task(1),
		filed(1),
		new TaskAssigned({ from: null, to: ada, stamp: reactionStamp(stamp, "Task/task-1:1") }),
		new TaskProjectSet({
			from: null,
			to: launch.id,
			stamp: reactionStamp(stamp, "Task/task-1:2"),
		}),
	),
	// task-2: done, then undone; renamed.
	Story.given(
		task(2),
		filed(2, grace),
		new TaskStatusSet({ from: "backlog", to: "done", stamp }),
		new TaskStatusSet({
			from: "done",
			to: "backlog",
			stamp: { ...stamp, undoes: "Task/task-2:2" },
		}),
		new TaskRenamed({ from: title(2, "Task 2"), to: title(2, "Second task"), stamp }),
	),
	Story.given(task(3), filed(3), new TaskArchived({ stamp })),
	asAda,
] as const

describe("RecordCard", () => {
	it.effect("reads one record live: common and own parts, stage, version, body's head", () =>
		story(
			...workspace,
			Story.query(RecordCard, { id: "task-2" }, (card) => {
				expect(card).toMatchObject({
					id: "task-2",
					type: "Task",
					title: "Second task",
					stage: "live",
					status: "backlog",
					statusGroup: "backlog",
					assignee: grace,
					project: null,
					version: 4,
					event: "TaskRenamed",
					body: { head: "What task 2 is for.", more: true },
					thread: { count: 0, last: null },
					own: { key: "KIR-2", number: 2, priority: "none" },
				})
			}),
			Story.query(RecordCard, { id: "project-2" }, (card) => {
				expect(card).toMatchObject({
					type: "Project",
					title: "Later",
					stage: "archived",
					statusGroup: "unstarted",
					assignee: grace,
					body: { head: "The plan.", more: false },
				})
			}),
			Story.query(RecordCard, { id: "nobody-knows" }, (card) => {
				expect(card).toBeNull()
			}),
			// A record no app answers for: its common part from History alone.
			Story.query(RecordCard, { id: ada }, (card) => {
				expect(card).toMatchObject({ type: "Person", title: null, stage: "live", version: 1 })
			}),
		),
	)

	it.effect("a record History knows and its app no longer does shows as purged", () => {
		// Task cards that are never kept: every task reads as gone from its app.
		const forgetful = Layer.effect(
			TaskCardStore,
			Effect.map(Effect.service(TaskCardStore), (store) => ({
				...store,
				write: () => Effect.void,
			})),
		).pipe(Layer.provide(TaskCardStoreInMemory))
		const purging = Story.make(Kira, {
			layer: KiraHandlers.pipe(
				Layer.provide(Layer.mergeAll(forgetful, ProjectCardStoreInMemory, HistoryInMemory)),
				Layer.provideMerge(Domain.VaultTest),
			),
		})
		return purging(
			joined,
			Story.given(task(1), filed(1)),
			asAda,
			Story.query(RecordCard, { id: "task-1" }, (card) => {
				expect(card).toMatchObject({ id: "task-1", stage: "purged", title: null, version: 1 })
			}),
			Story.query(Records, { type: "Task", sort: "updated", stages: ["purged"] }, [
				{ id: "task-1", stage: "purged" },
			]),
		)
	})
})

describe("Records", () => {
	it.effect("lists tasks by project, assignee, status group and stage, or counts them", () =>
		story(
			...workspace,
			Story.query(Records, { type: "Task" }, [{ id: "task-2" }, { id: "task-1" }]),
			Story.query(Records, { type: "Task", project: launch.id }, [
				{ id: "task-1", project: launch.id, assignee: ada },
			]),
			Story.query(Records, { type: "Task", assignee: grace }, [
				{ id: "task-2", title: "Second task" },
			]),
			Story.query(Records, { type: "Task", statusGroups: ["completed"] }, []),
			Story.query(Records, { type: "Task", stages: ["archived"] }, [
				{ id: "task-3", stage: "archived" },
			]),
			Story.query(Records, { type: "Task", stages: ["live", "archived"] }, [
				{ id: "task-3" },
				{ id: "task-2" },
				{ id: "task-1" },
			]),
			Story.query(Records, { type: "Task", delegate: "agent-1" }, []),
			Story.query(Records, { type: "Task" }, [{ id: "task-2" }], { take: 1 }),
			Story.query(RecordCount, { type: "Task" }, { count: 2 }),
			Story.query(RecordCount, { type: "Task", stages: ["archived"] }, { count: 1 }),
			Story.query(RecordCount, { type: "Task", assignee: ada }, { count: 1 }),
		),
	)

	it.effect("lists projects, and records no app answers for, through History", () =>
		story(
			...workspace,
			Story.query(Records, { type: "Project" }, [{ id: "project-1", title: "Launch" }]),
			Story.query(
				Records,
				{ type: "Project", stages: ["live", "archived"], sort: "updated" },
				(page) => {
					expect(page.entries.map((row) => row.id).toSorted()).toEqual(["project-1", "project-2"])
				},
			),
			Story.query(Records, { type: "Project", assignee: grace, statusGroups: ["unstarted"] }, [
				{ id: "project-1" },
			]),
			Story.query(Records, { type: "Person" }, [{ id: ada, type: "Person" }]),
			Story.query(RecordCount, { type: "Person" }, { count: 1 }),
			// History answers a filter by outside: nothing here came from outside.
			Story.query(Records, { type: "Task", outside: true }, []),
			Story.query(Records, { type: "Task", outside: false, sort: "updated" }, (page) => {
				expect(page.entries.map((row) => row.id).toSorted()).toEqual(["task-1", "task-2"])
			}),
			Story.query(RecordCount, { type: "Task", outside: false, project: launch.id }, { count: 1 }),
			// Every record is its own top until homes land: nothing is under another.
			Story.query(Records, { type: "Task", home: launch.id }, []),
		),
	)
})

describe("Events", () => {
	it.effect("each row has its opposite or why it has none, and what undid it", () =>
		story(
			...workspace,
			Story.query(Events, { record: "task-2" }, [
				{ id: "Task/task-2:4", name: "TaskRenamed", opposite: "TaskRename", undoneBy: null },
				{ id: "Task/task-2:3", opposite: "TaskSetStatus", undoneBy: null },
				{ id: "Task/task-2:2", opposite: "TaskSetStatus", undoneBy: "Task/task-2:3" },
				{ id: "Task/task-2:1", name: "TaskFiled", opposite: "TaskArchive" },
			]),
			Story.query(Events, { record: TASKS }, [
				{
					name: "NumberTaken",
					opposite: null,
					cannot: "A number taken stays taken: it is never reused, even after archive",
				},
			]),
			Story.query(Events, { undoes: "Task/task-2:2" }, [{ id: "Task/task-2:3" }]),
			Story.query(Events, { undo: true }, [{ id: "Task/task-2:3" }]),
			Story.query(
				Events,
				{ record: "task-2" },
				[{ id: "Task/task-2:4" }, { id: "Task/task-2:3" }],
				{
					take: 2,
				},
			),
			Story.query(
				Events,
				{ record: "task-2" },
				(page) => {
					expect(page.cursor).not.toBeNull()
				},
				{ take: 2 },
			),
			Story.query(Events, { member: grace }, []),
			Story.query(Events, { member: ada, to: 0 }, []),
		),
	)
})

describe("Trace", () => {
	it.effect("follows cause backward from an event, nearest first", () =>
		story(
			...workspace,
			Story.query(Trace, { event: "Task/task-1:3", direction: "back" }, (page) => {
				expect(page.entries.map((step) => [step.depth, step.event.id])).toEqual([
					[1, "Task/task-1:2"],
					[2, "Task/task-1:1"],
				])
			}),
			Story.query(Trace, { event: "Task/task-1:1", direction: "back" }, []),
		),
	)

	it.effect("follows cause forward from an event, a level at a time", () =>
		story(
			...workspace,
			Story.query(Trace, { event: "Task/task-1:1", direction: "forward" }, (page) => {
				expect(page.entries.map((step) => [step.depth, step.event.id])).toEqual([
					[1, "Task/task-1:2"],
					[2, "Task/task-1:3"],
				])
			}),
			Story.query(
				Trace,
				{ event: "Task/task-1:1", direction: "forward" },
				(page) => {
					expect(page.entries.map((step) => step.event.id)).toEqual(["Task/task-1:2"])
					expect(page.cursor).not.toBeNull()
				},
				{ take: 1 },
			),
			Story.query(Trace, { event: "Task/task-2:1", direction: "forward" }, []),
		),
	)
})

describe("Pulse", () => {
	it.effect("says how far History has come, and nothing else yet", () =>
		story(
			...workspace,
			Story.query(Pulse, {}, (pulse) => {
				// Every event of the workspace was taken: 1 + 1 + 1 + 2 + 3 + 4 + 2.
				expect(pulse).toEqual({ history: 14, notices: 0, approvals: 0, sessions: 0, unread: 0 })
			}),
		),
	)
})
