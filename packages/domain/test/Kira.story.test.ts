import * as Domain from "@alchemy.run/domain"
import { Story } from "@alchemy.run/domain/Story"
import * as Layer from "effect/Layer"
import { expect, it } from "@effect/vitest"
import { Counter, TASKS, NumberTaken } from "@kira/core/Counter/Counter.aggregate"
import { Email } from "@kira/core/Email"
import { Directory } from "@kira/core/Person/Directory.view"
import {
	JoinWorkspace,
	NotYou,
	PersonJoined,
	PersonName,
} from "@kira/core/Person/JoinWorkspace.command"
import { NotActive } from "@kira/core/Person/NotActive.rejection"
import { Person } from "@kira/core/Person/Person.aggregate"
import { WORKSPACE } from "@kira/core/Workspace"
import { Archived, Changed, IdTaken, NotFound } from "@kira/kit/Refusal"
import { CurrentStamp, personOnScreen } from "@kira/kit/Stamp"
import { Task } from "@kira/tasks/Task.aggregate"
import { TaskId } from "@kira/tasks/Task.id"
import { TaskDescription, TaskTitle } from "@kira/tasks/Task.values"
import {
	TaskArchive,
	TaskArchived,
	TaskRestore,
	TaskRestored,
} from "@kira/tasks/TaskArchive.command"
import { TaskAssign, TaskAssigned } from "@kira/tasks/TaskAssign.command"
import { TaskSearch } from "@kira/tasks/TaskSearch.query"
import { TaskDescribe, TaskDescribed } from "@kira/tasks/TaskDescribe.command"
import { TaskDetail } from "@kira/tasks/TaskDetail.view"
import { TaskFile, TaskFiled } from "@kira/tasks/TaskFile.command"
import { TaskRename, TaskRenamed } from "@kira/tasks/TaskRename.command"
import { TaskPrioritySet, TaskSetPriority } from "@kira/tasks/TaskSetPriority.command"
import { TaskSetStatus, TaskStatusSet } from "@kira/tasks/TaskSetStatus.command"
import { Kira, KiraInMemory } from "../src/Kira.model.ts"

const story = Story.make(Kira, { layer: KiraInMemory.pipe(Layer.provideMerge(Domain.VaultTest)) })

const ada = Email.make("ada@example.com")
const grace = Email.make("grace@example.com")
const counter = Counter.ref(TASKS)
const first = Task.ref(TaskId.make("task-1"))
const second = Task.ref(TaskId.make("task-2"))

const typed = (text: string, taskId: TaskId = first.id) => TaskTitle.plain(taskId, text)
const titled = (text: string, taskId: TaskId = first.id) =>
	Domain.sealedInTest(TaskTitle, taskId, text)
const written = (text: string, taskId: TaskId = first.id) => TaskDescription.plain(taskId, text)
const described = (text: string, taskId: TaskId = first.id) =>
	Domain.sealedInTest(TaskDescription, taskId, text)

const named = (text: string, email: Email) => Domain.sealedInTest(PersonName, email, text)
const joined = (email: Email, name: string) =>
	new PersonJoined({ name: named(name, email), stamp: personOnScreen(email) })
const took = (number: number) =>
	new NumberTaken({ from: number - 1, to: number, stamp: personOnScreen(ada) })

const as = (email: Email) => Story.provide(CurrentStamp, personOnScreen(email))

const file = (taskId: TaskId, title: string, assignee: Email | null = null) =>
	new TaskFile({
		taskId,
		title: typed(title, taskId),
		description: written("", taskId),
		status: "backlog",
		priority: "none",
		assignee,
		project: null,
	})

const filed = (
	number: number,
	title: string,
	assignee: Email | null = null,
	taskId: TaskId = number === 2 ? second.id : first.id,
) =>
	new TaskFiled({
		counter: TASKS,
		number,
		title: titled(title, taskId),
		description: described("", taskId),
		status: "backlog",
		priority: "none",
		assignee,
		stamp: personOnScreen(ada),
	})

it.effect("someone joins as themselves, once", () =>
	story(
		as(ada),
		Story.when(new JoinWorkspace({ email: ada, name: PersonName.plain(ada, "Ada") })),
		Story.then(Person.ref(ada), joined(ada, "Ada")),
		Story.when(new JoinWorkspace({ email: ada, name: PersonName.plain(ada, "Ada") })),
		Story.then(Person.ref(ada)),
		Story.view(Directory, WORKSPACE, {
			people: { [ada]: { email: ada, name: named("Ada", ada) } },
		}),
	),
)

it.effect("nobody joins as someone else", () =>
	story(
		as(ada),
		Story.when(new JoinWorkspace({ email: grace, name: PersonName.plain(grace, "Grace") })),
		Story.rejected(new NotYou()),
	),
)

it.effect("each task a team files takes its next number", () =>
	story(
		as(ada),
		Story.when(file(first.id, "Add search")),
		Story.replied({ number: 1 }),
		Story.then(counter, took(1)),
		Story.then(first, filed(1, "Add search")),
		Story.when(file(second.id, "Fix the sidebar")),
		Story.replied({ number: 2 }),
		Story.then(counter, took(2)),
		Story.then(second, filed(2, "Fix the sidebar")),
		Story.query(TaskSearch, {}, (page) => {
			expect(page.entries.map((task) => task.number)).toEqual([2, 1])
			expect(page.entries.every((task) => !Object.hasOwn(task, "description"))).toBe(true)
		}),
	),
)

it.effect("a task is filed once", () =>
	story(
		Story.given(first, filed(1, "Add search")),
		Story.given(counter, took(1)),
		as(ada),
		Story.when(file(first.id, "Add search again")),
		Story.rejected(new IdTaken()),
	),
)

it.effect("a task is assigned only to an active person", () =>
	story(
		as(ada),
		Story.when(file(first.id, "Add search", grace)),
		Story.rejected(new NotActive({ email: grace })),
		Story.given(Person.ref(grace), joined(grace, "Grace")),
		Story.when(file(first.id, "Add search", grace)),
		Story.then(counter, took(1)),
		Story.then(first, filed(1, "Add search", grace)),
	),
)

it.effect("each edit records what changed and who changed it", () =>
	story(
		Story.given(counter, took(1)),
		Story.given(first, filed(1, "Add search")),
		Story.given(Person.ref(grace), joined(grace, "Grace")),
		as(ada),
		Story.when(
			new TaskRename({
				taskId: first.id,
				was: titled("Add search").box,
				title: typed("Add task search"),
			}),
		),
		Story.then(
			first,
			new TaskRenamed({
				from: titled("Add search"),
				to: titled("Add task search"),
				stamp: personOnScreen(ada),
			}),
		),
		Story.when(new TaskSetStatus({ taskId: first.id, was: "backlog", status: "in_progress" })),
		Story.then(
			first,
			new TaskStatusSet({ from: "backlog", to: "in_progress", stamp: personOnScreen(ada) }),
		),
		Story.when(new TaskSetPriority({ taskId: first.id, was: "none", priority: "high" })),
		Story.then(
			first,
			new TaskPrioritySet({ from: "none", to: "high", stamp: personOnScreen(ada) }),
		),
		Story.when(
			new TaskDescribe({
				taskId: first.id,
				was: described("").box,
				description: written("By title or key."),
			}),
		),
		Story.then(
			first,
			new TaskDescribed({
				from: described(""),
				to: described("By title or key."),
				stamp: personOnScreen(ada),
			}),
		),
		Story.when(new TaskAssign({ taskId: first.id, was: null, assignee: grace })),
		Story.then(first, new TaskAssigned({ from: null, to: grace, stamp: personOnScreen(ada) })),
		Story.when(new TaskAssign({ taskId: first.id, was: grace, assignee: null })),
		Story.then(first, new TaskAssigned({ from: grace, to: null, stamp: personOnScreen(ada) })),
		Story.view(
			TaskDetail,
			first,
			(detail) =>
				detail.task?.title.box === titled("Add task search").box &&
				detail.task.status === "in_progress" &&
				detail.task.priority === "high" &&
				detail.task.description.box === described("By title or key.").box &&
				detail.task.assignee === null &&
				detail.activity.map((line) => line.kind).join() ===
					"filed,title,status,priority,assignee,assignee",
		),
	),
)

it.effect("an edit that changes nothing records nothing", () =>
	story(
		Story.given(counter, took(1)),
		Story.given(first, filed(1, "Add search")),
		as(ada),
		Story.when(
			new TaskRename({
				taskId: first.id,
				was: titled("Add search").box,
				title: typed("Add search"),
			}),
		),
		Story.then(first),
		Story.when(new TaskSetStatus({ taskId: first.id, was: "backlog", status: "backlog" })),
		Story.then(first),
		Story.when(new TaskAssign({ taskId: first.id, was: null, assignee: null })),
		Story.then(first),
	),
)

it.effect("an edit made from a stale value is refused and changes nothing", () =>
	story(
		Story.given(counter, took(1)),
		Story.given(first, filed(1, "Add search")),
		Story.given(
			first,
			new TaskRenamed({
				from: titled("Add search"),
				to: titled("Add task search"),
				stamp: personOnScreen(grace),
			}),
		),
		as(ada),
		Story.when(
			new TaskRename({ taskId: first.id, was: titled("Add search").box, title: typed("Search") }),
		),
		Story.rejected(new Changed({ found: titled("Add task search").box })),
		Story.when(new TaskSetStatus({ taskId: first.id, was: "todo", status: "done" })),
		Story.rejected(new Changed({ found: "backlog" })),
		Story.when(new TaskAssign({ taskId: first.id, was: grace, assignee: null })),
		Story.rejected(new Changed({ found: null })),
		Story.then(first),
	),
)

it.effect("a task that was never filed can't be edited", () =>
	story(
		as(ada),
		Story.when(
			new TaskRename({
				taskId: first.id,
				was: titled("Add search").box,
				title: typed("Add search"),
			}),
		),
		Story.rejected(new NotFound()),
		Story.when(new TaskAssign({ taskId: first.id, was: null, assignee: null })),
		Story.rejected(new NotFound()),
	),
)

it.effect("a task already filed is assigned only to an active person", () =>
	story(
		Story.given(counter, took(1)),
		Story.given(first, filed(1, "Add search")),
		as(ada),
		Story.when(new TaskAssign({ taskId: first.id, was: null, assignee: grace })),
		Story.rejected(new NotActive({ email: grace })),
	),
)

it.effect("an archived task keeps its number and takes no edit until it is restored", () =>
	story(
		Story.given(counter, took(1)),
		Story.given(first, filed(1, "Add search")),
		as(ada),
		Story.when(new TaskArchive({ taskId: first.id })),
		Story.then(first, new TaskArchived({ stamp: personOnScreen(ada) })),
		Story.when(new TaskArchive({ taskId: first.id })),
		Story.then(first),
		Story.when(new TaskSetStatus({ taskId: first.id, was: "backlog", status: "done" })),
		Story.rejected(new Archived()),
		Story.when(new TaskAssign({ taskId: first.id, was: null, assignee: ada })),
		Story.rejected(new Archived()),
		Story.query(TaskSearch, { archived: true }, (page) => {
			expect(page.entries.find((task) => task.id === first.id)?.archived).toBe(true)
		}),
		Story.when(file(second.id, "Fix the sidebar")),
		Story.then(counter, took(2)),
		Story.then(second, filed(2, "Fix the sidebar")),
		Story.when(new TaskRestore({ taskId: first.id })),
		Story.then(first, new TaskRestored({ stamp: personOnScreen(ada) })),
		Story.when(new TaskSetStatus({ taskId: first.id, was: "backlog", status: "done" })),
		Story.then(
			first,
			new TaskStatusSet({ from: "backlog", to: "done", stamp: personOnScreen(ada) }),
		),
		Story.view(
			TaskDetail,
			first,
			(detail) =>
				detail.task?.archived === false &&
				detail.task.number === 1 &&
				detail.activity.map((line) => line.kind).join() === "filed,archived,restored,status",
		),
	),
)

it.effect("a task that was never filed can't be archived or restored", () =>
	story(
		as(ada),
		Story.when(new TaskArchive({ taskId: first.id })),
		Story.rejected(new NotFound()),
		Story.when(new TaskRestore({ taskId: first.id })),
		Story.rejected(new NotFound()),
	),
)

// The workspace's counter from before tasks were renamed is still stored, under "issue".
// History reads every record, so its id must still decode; filing never takes from it.
it.effect("the counter stored before the rename still reads, and filing does not use it", () =>
	story(
		Story.given(Counter.ref("issue"), took(207)),
		Story.state(Counter.ref("issue"), (old) => {
			expect(old.last).toBe(207)
		}),
		Story.state(counter, (current) => {
			expect(current.last).toBe(0)
		}),
	),
)
