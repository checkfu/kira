import * as Domain from "@alchemy.run/domain"
import { Story } from "@alchemy.run/domain/Story"
import * as Layer from "effect/Layer"
import { expect, it } from "@effect/vitest"
import { Counter, TASKS, NumberTaken } from "@kira/core/Counter/Counter.aggregate"
import { Email } from "@kira/core/Email"
import { PersonJoined, PersonName } from "@kira/core/Person/JoinWorkspace.command"
import { NotActive } from "@kira/core/Person/NotActive.rejection"
import { Person } from "@kira/core/Person/Person.aggregate"
import { WORKSPACE } from "@kira/core/Workspace"
import { Archived, Changed, IdTaken, NotAllowedHere, NotFound } from "@kira/kit/Refusal"
import { CurrentStamp, personOnScreen } from "@kira/kit/Stamp"
import { Task } from "@kira/tasks/Task.aggregate"
import { TaskId } from "@kira/tasks/Task.id"
import { TaskDescription, TaskTitle } from "@kira/tasks/Task.values"
import { TaskSearch } from "@kira/tasks/TaskSearch.query"
import { TaskDetail } from "@kira/tasks/TaskDetail.view"
import { TaskFile, TaskFiled } from "@kira/tasks/TaskFile.command"
import { TaskProjectSet, TaskSetProject } from "@kira/tasks/TaskSetProject.command"
import { Project } from "@kira/core/Project/Project.aggregate"
import { ProjectCreate, ProjectCreated } from "@kira/core/Project/ProjectCreate.command"
import {
	ProjectArchive,
	ProjectArchived,
	ProjectLeadSet,
	ProjectPurge,
	ProjectPurged,
	ProjectRestore,
	ProjectSetLead,
	ProjectSetStart,
	ProjectSetStatus,
	ProjectSetTarget,
	ProjectStartSet,
	ProjectStatusSet,
	ProjectTargetSet,
} from "@kira/core/Project/ProjectEdit.command"
import { ProjectDetail } from "@kira/core/Project/ProjectDetail.view"
import { TargetBeforeStart } from "@kira/core/Project/ProjectRejections"
import { Projects } from "@kira/core/Project/Projects.view"
import { ProjectId } from "@kira/core/Project/Project.id"
import { ProjectDescription, ProjectTitle } from "@kira/core/Project/Project.values"
import type { Day } from "@kira/core/Project/Project.values"
import { Kira, KiraInMemory } from "../src/Kira.model.ts"

const story = Story.make(Kira, { layer: KiraInMemory.pipe(Layer.provideMerge(Domain.VaultTest)) })

const ada = Email.make("ada@example.com")
const grace = Email.make("grace@example.com")
const counter = Counter.ref(TASKS)
const launch = Project.ref(ProjectId.make("project-1"))
const first = Task.ref(TaskId.make("task-1"))

const as = (email: Email) => Story.provide(CurrentStamp, personOnScreen(email))
const joined = (email: Email, name: string) =>
	new PersonJoined({
		name: Domain.sealedInTest(PersonName, email, name),
		stamp: personOnScreen(email),
	})

const create = (
	options: {
		readonly lead?: Email | null
		readonly start?: Day | null
		readonly target?: Day | null
	} = {},
) =>
	new ProjectCreate({
		projectId: launch.id,
		title: ProjectTitle.plain(launch.id, "Launch"),
		description: ProjectDescription.plain(launch.id, ""),
		status: "planned",
		priority: "high",
		lead: options.lead ?? null,
		start: options.start ?? null,
		target: options.target ?? null,
	})

const created = (
	options: {
		readonly lead?: Email | null
		readonly start?: Day | null
		readonly target?: Day | null
	} = {},
) =>
	new ProjectCreated({
		title: Domain.sealedInTest(ProjectTitle, launch.id, "Launch"),
		description: Domain.sealedInTest(ProjectDescription, launch.id, ""),
		status: "planned",
		priority: "high",
		lead: options.lead ?? null,
		start: options.start ?? null,
		target: options.target ?? null,
		stamp: personOnScreen(ada),
	})

const file = (project: ProjectId | null) =>
	new TaskFile({
		taskId: first.id,
		title: TaskTitle.plain(first.id, "Write the launch post"),
		description: TaskDescription.plain(first.id, ""),
		status: "backlog",
		priority: "none",
		assignee: null,
		project,
	})

const filed = new TaskFiled({
	counter: TASKS,
	number: 1,
	title: Domain.sealedInTest(TaskTitle, first.id, "Write the launch post"),
	description: Domain.sealedInTest(TaskDescription, first.id, ""),
	status: "backlog",
	priority: "none",
	assignee: null,
	stamp: personOnScreen(ada),
})

const took = new NumberTaken({ from: 0, to: 1, stamp: personOnScreen(ada) })

it.effect("a project is created once, and lists show it", () =>
	story(
		as(ada),
		Story.when(create()),
		Story.then(launch, created()),
		Story.when(create()),
		Story.rejected(new IdTaken()),
		Story.view(
			Projects,
			WORKSPACE,
			(list) =>
				list.projects[launch.id]?.status === "planned" &&
				list.projects[launch.id]?.archived === false,
		),
	),
)

it.effect("a project's lead is a person who has joined", () =>
	story(
		as(ada),
		Story.when(create({ lead: grace })),
		Story.rejected(new NotActive({ email: grace })),
		Story.given(Person.ref(grace), joined(grace, "Grace")),
		Story.when(create({ lead: grace })),
		Story.then(launch, created({ lead: grace })),
		Story.when(new ProjectSetLead({ projectId: launch.id, was: grace, lead: null })),
		Story.then(launch, new ProjectLeadSet({ from: grace, to: null, stamp: personOnScreen(ada) })),
		Story.when(new ProjectSetLead({ projectId: launch.id, was: grace, lead: null })),
		Story.rejected(new Changed({ found: null })),
	),
)

it.effect("a project never ends before it starts", () =>
	story(
		as(ada),
		Story.when(create({ start: 20_270_301, target: 20_270_201 })),
		Story.rejected(new TargetBeforeStart()),
		Story.when(create({ start: 20_270_101, target: 20_270_201 })),
		Story.then(launch, created({ start: 20_270_101, target: 20_270_201 })),
		Story.when(new ProjectSetStart({ projectId: launch.id, was: 20_270_101, start: 20_270_315 })),
		Story.then(
			launch,
			Story.inOrder(
				new ProjectStartSet({ from: 20_270_101, to: 20_270_315, stamp: personOnScreen(ada) }),
				new ProjectTargetSet({ from: 20_270_201, to: 20_270_315, stamp: personOnScreen(ada) }),
			),
		),
		Story.when(new ProjectSetTarget({ projectId: launch.id, was: 20_270_315, target: 20_270_310 })),
		Story.then(
			launch,
			Story.inOrder(
				new ProjectTargetSet({ from: 20_270_315, to: 20_270_310, stamp: personOnScreen(ada) }),
				new ProjectStartSet({ from: 20_270_315, to: 20_270_310, stamp: personOnScreen(ada) }),
			),
		),
	),
)

it.effect("completing a project archives nothing", () =>
	story(
		Story.given(launch, created()),
		as(ada),
		Story.when(new ProjectSetStatus({ projectId: launch.id, was: "planned", status: "completed" })),
		Story.then(
			launch,
			new ProjectStatusSet({ from: "planned", to: "completed", stamp: personOnScreen(ada) }),
		),
		Story.view(
			ProjectDetail,
			launch,
			(detail) =>
				detail.project?.status === "completed" &&
				detail.project.archived === false &&
				detail.activity.map((line) => line.kind).join() === "created,status",
		),
	),
)

it.effect("a task is filed into a project, and moves out of it", () =>
	story(
		as(ada),
		Story.when(file(launch.id)),
		Story.rejected(new NotFound()),
		Story.given(launch, created()),
		Story.when(file(launch.id)),
		Story.replied({ number: 1 }),
		Story.then(counter, took),
		Story.then(
			first,
			Story.inOrder(
				filed,
				new TaskProjectSet({ from: null, to: launch.id, stamp: personOnScreen(ada) }),
			),
		),
		Story.when(new TaskSetProject({ taskId: first.id, was: launch.id, project: null })),
		Story.then(
			first,
			new TaskProjectSet({ from: launch.id, to: null, stamp: personOnScreen(ada) }),
		),
		Story.query(TaskSearch, {}, (page) => {
			expect(page.entries.find((task) => task.id === first.id)?.project).toBeNull()
		}),
		Story.view(
			TaskDetail,
			first,
			(detail) => detail.activity.map((line) => line.kind).join() === "filed,project,project",
		),
	),
)

it.effect("a task only joins a project that exists and isn't archived", () =>
	story(
		Story.given(counter, took),
		Story.given(first, filed),
		as(ada),
		Story.when(new TaskSetProject({ taskId: first.id, was: null, project: launch.id })),
		Story.rejected(new NotFound()),
		Story.given(launch, created(), new ProjectArchived({ stamp: personOnScreen(ada) })),
		Story.when(new TaskSetProject({ taskId: first.id, was: null, project: launch.id })),
		Story.rejected(new Archived()),
	),
)

it.effect("an archived project takes no edits until it is restored", () =>
	story(
		Story.given(launch, created(), new ProjectArchived({ stamp: personOnScreen(ada) })),
		as(ada),
		Story.when(new ProjectSetStatus({ projectId: launch.id, was: "planned", status: "started" })),
		Story.rejected(new Archived()),
		Story.when(new ProjectArchive({ projectId: launch.id })),
		Story.then(launch),
	),
)

it.effect("a project is purged only once it is archived, and then nothing brings it back", () =>
	story(
		Story.given(launch, created()),
		as(ada),
		Story.when(new ProjectPurge({ projectId: launch.id })),
		Story.rejected(new NotAllowedHere()),
		Story.when(new ProjectArchive({ projectId: launch.id })),
		Story.then(launch, new ProjectArchived({ stamp: personOnScreen(ada) })),
		Story.when(new ProjectPurge({ projectId: launch.id })),
		Story.then(launch, new ProjectPurged({ stamp: personOnScreen(ada) })),
		Story.when(new ProjectRestore({ projectId: launch.id })),
		Story.rejected(new Archived()),
		Story.when(new ProjectPurge({ projectId: launch.id })),
		Story.then(launch),
		Story.view(Projects, WORKSPACE, (list) => list.projects[launch.id] === undefined),
		Story.view(
			ProjectDetail,
			launch,
			(detail) => detail.project === null && detail.activity.length === 0,
		),
	),
)

it.effect("archiving unless changed since a version refuses a project changed after it", () =>
	story(
		Story.given(
			launch,
			created(),
			new ProjectStatusSet({ from: "planned", to: "started", stamp: personOnScreen(ada) }),
		),
		as(ada),
		Story.when(new ProjectArchive({ projectId: launch.id, unlessChangedSince: 1 })),
		Story.rejected(new Changed({ found: null })),
		Story.when(new ProjectArchive({ projectId: launch.id, unlessChangedSince: 2 })),
		Story.then(launch, new ProjectArchived({ stamp: personOnScreen(ada) })),
		Story.when(new ProjectRestore({ projectId: launch.id, unlessChangedSince: 2 })),
		Story.rejected(new Changed({ found: null })),
	),
)
