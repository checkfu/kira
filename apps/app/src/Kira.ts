import * as DomainEffectUI from "@alchemy.run/domain/EffectUI"
import { Email } from "@kira/core/Email"
import type { TaskId } from "@kira/tasks/Task.id"
import type { TaskCard, TaskDetails, TaskListed } from "@kira/tasks/TaskCard"
import { WORKSPACE } from "@kira/core/Workspace"
import { wordsFor } from "@kira/domain/Refusals"
import type { TaskPrefix } from "@kira/core/Workspace"
import { prefixOf } from "@kira/core/Workspace/WorkspaceProfile.view"
import type { WorkspaceProfileState } from "@kira/core/Workspace/WorkspaceProfile.view"
import { WorkspaceApi } from "@kira/domain/WorkspaceApi.api"
import { Command, Query } from "effect/ui"
import { DateTime, Effect, Option, Schema } from "effect"
import { HttpClient, HttpClientResponse } from "effect/http"
import { AsyncResult } from "effect/reactivity"
import type { ActivityLine, Actor, DetailedTask, Task, TaskChange, Person } from "./Task.ts"
import type { ActivityEntry } from "@kira/tasks/TaskDetail.view"
import { TaskDescription, TaskTitle } from "@kira/tasks/Task.values"
import type { AgentEntry } from "@kira/core/Agent/Agents.view"
import type { DirectoryEntry } from "@kira/core/Person/Directory.view"
import { PersonName } from "@kira/core/Person/JoinWorkspace.command"
import type { ProjectId } from "@kira/core/Project/Project.id"
import type { ProjectCard, ProjectDetails } from "@kira/core/Project/ProjectCard"
import { ProjectDescription, ProjectTitle } from "@kira/core/Project/Project.values"
import type { DetailedProject, Project, ProjectChange } from "./Project.ts"

type Queries = Parameters<
	NonNullable<
		NonNullable<
			NonNullable<DomainEffectUI.MakeOptions<typeof WorkspaceApi>["commands"]>["TaskRename"]
		>["optimistic"]
	>
>[1]

/** How many tasks a list asks for at a time. */
export const TASKS_A_PAGE = 100

const showing = (queries: Queries, taskId: TaskId, change: Partial<TaskDetails>) => {
	const { description: _, ...onTheList } = change
	const listed =
		onTheList.title === undefined
			? onTheList
			: { ...onTheList, titleText: textOf({}, onTheList.title) }
	return [
		queries.TaskSearch.patchAll((page) => ({
			...page,
			entries: page.entries.map((entry) => (entry.id === taskId ? { ...entry, ...listed } : entry)),
		})),
		queries.TaskDetail.patch({ key: taskId }, (snapshot) => ({
			...snapshot,
			state: Option.map(snapshot.state, (detail) =>
				detail.task === null ? detail : { ...detail, task: { ...detail.task, ...change } },
			),
		})),
	]
}

const showingProject = (
	queries: Queries,
	projectId: ProjectId,
	change: Partial<ProjectDetails>,
) => {
	const { description: _, ...onTheList } = change
	return [
		queries.Projects.patch({ key: WORKSPACE }, (snapshot) => ({
			...snapshot,
			state: Option.map(snapshot.state, (list) => {
				const card = list.projects[projectId]
				return card === undefined
					? list
					: { projects: { ...list.projects, [projectId]: { ...card, ...onTheList } } }
			}),
		})),
		queries.ProjectDetail.patch({ key: projectId }, (snapshot) => ({
			...snapshot,
			state: Option.map(snapshot.state, (detail) =>
				detail.project === null ? detail : { ...detail, project: { ...detail.project, ...change } },
			),
		})),
	]
}

export const Kira = DomainEffectUI.make(WorkspaceApi, {
	queries: {
		TaskSearch: { key: (task) => task.id, take: TASKS_A_PAGE },
		TaskProjectSearch: { key: (project) => project.id, take: 200 },
	},
	commands: {
		TaskSetProject: {
			optimistic: ({ input }, queries) =>
				showing(queries, input.taskId, { project: input.project }),
		},
		ProjectRename: {
			optimistic: ({ input }, queries) =>
				showingProject(queries, input.projectId, { title: input.title }),
		},
		ProjectDescribe: {
			optimistic: ({ input }, queries) =>
				showingProject(queries, input.projectId, { description: input.description }),
		},
		ProjectSetStatus: {
			optimistic: ({ input }, queries) =>
				showingProject(queries, input.projectId, { status: input.status }),
		},
		ProjectSetPriority: {
			optimistic: ({ input }, queries) =>
				showingProject(queries, input.projectId, { priority: input.priority }),
		},
		ProjectSetLead: {
			optimistic: ({ input }, queries) =>
				showingProject(queries, input.projectId, { lead: input.lead }),
		},
		TaskRename: {
			optimistic: ({ input }, queries) => showing(queries, input.taskId, { title: input.title }),
		},
		TaskDescribe: {
			optimistic: ({ input }, queries) =>
				showing(queries, input.taskId, { description: input.description }),
		},
		TaskSetStatus: {
			optimistic: ({ input }, queries) => showing(queries, input.taskId, { status: input.status }),
		},
		TaskSetPriority: {
			optimistic: ({ input }, queries) =>
				showing(queries, input.taskId, { priority: input.priority }),
		},
		TaskAssign: {
			optimistic: ({ input }, queries) =>
				showing(queries, input.taskId, { assignee: input.assignee }),
		},
	},
})

interface Sealed {
	readonly subject: string
	readonly box: string
}

export type Texts = Readonly<Record<string, string>>

const PLAIN = "plain."
const decodePlain = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.String))

export const textOf = (texts: Texts, sealed: Sealed): string =>
	sealed.box.startsWith(PLAIN)
		? Option.getOrElse(decodePlain(sealed.box.slice(PLAIN.length)), () => "")
		: (texts[sealed.box] ?? "")

export const textsToOpen = (sealed: ReadonlyArray<Sealed>) => {
	const texts = sealed.filter((text) => !text.box.startsWith(PLAIN))
	return texts.length === 0
		? undefined
		: { input: { texts: texts.map(({ subject, box }) => ({ subject, box })) } }
}

export const textsOf = (opened: AsyncResult.AsyncResult<Texts, unknown>): Texts =>
	Option.getOrElse(AsyncResult.value(opened), () => ({}))

export const shownTask = (texts: Texts, card: TaskCard): Task => ({
	...card,
	title: textOf(texts, card.title),
	card,
})

export const detailedTask = (texts: Texts, details: TaskDetails): DetailedTask => {
	const { description, ...card } = details
	return {
		...shownTask(texts, card),
		description: textOf(texts, description),
		described: description,
	}
}

export const shownActivity = (
	texts: Texts,
	activity: ReadonlyArray<ActivityEntry>,
): ReadonlyArray<ActivityLine> =>
	activity.map((entry) => ({
		...entry,
		from:
			entry.from === null || typeof entry.from === "string"
				? entry.from
				: textOf(texts, entry.from),
		to: entry.to === null || typeof entry.to === "string" ? entry.to : textOf(texts, entry.to),
	}))

/** A task as a list shows it, from a page of the list: its title comes opened. */
export const listedTask = (listed: TaskListed): Task => {
	const { titleText, ...card } = listed
	return { ...card, title: titleText, card }
}

type TaskPages = AsyncResult.AsyncResult<
	{ readonly items: ReadonlyArray<TaskListed>; readonly more: { readonly _tag: string } },
	unknown
>

/** The tasks a list has loaded so far, in the order the list asked for. */
export const loadedTasks = (pages: TaskPages): ReadonlyArray<Task> =>
	Option.match(AsyncResult.value(pages), {
		onNone: () => [],
		onSome: ({ items }) => items.map(listedTask),
	})

/** Whether a list has more pages to ask for, and isn't asking already. */
export const hasMoreTasks = (pages: TaskPages): boolean =>
	Option.match(AsyncResult.value(pages), {
		onNone: () => false,
		onSome: ({ more }) => more._tag === "Available",
	})

type Counts = AsyncResult.AsyncResult<
	{ readonly byStatus: Readonly<Partial<Record<string, number | undefined>>> },
	unknown
>

/** How many tasks a list has in all, by status; undefined until the counts arrive. */
export const countsOf = (counts: Counts): Readonly<Record<string, number>> | undefined =>
	Option.match(AsyncResult.value(counts), {
		onNone: () => undefined,
		onSome: ({ byStatus }) =>
			Object.fromEntries(
				Object.entries(byStatus).flatMap(([status, count]) =>
					count === undefined ? [] : [[status, count] as const],
				),
			),
	})

type ProjectPages = AsyncResult.AsyncResult<
	{
		readonly items: ReadonlyArray<{
			readonly id: ProjectId
			readonly progress: { readonly done: number; readonly total: number }
		}>
	},
	unknown
>

/** Each listed project's progress, by its id. */
export const progressByProject = (pages: ProjectPages) =>
	new Map(
		Option.match(AsyncResult.value(pages), {
			onNone: () => [],
			onSome: ({ items }) => items.map((project) => [project.id, project.progress] as const),
		}),
	)

/** Every task a filter finds, from its counts. */
export const totalOf = (counts: Counts): number | undefined => {
	const byStatus = countsOf(counts)
	return byStatus === undefined
		? undefined
		: Object.values(byStatus).reduce((sum, count) => sum + count, 0)
}

type ProjectsResult = AsyncResult.AsyncResult<
	DomainEffectUI.Snapshot<{ readonly projects: Readonly<Record<string, ProjectCard>> }>,
	unknown
>

export const projectCardsOf = (projects: ProjectsResult): ReadonlyArray<ProjectCard> =>
	Option.match(AsyncResult.value(projects), {
		onNone: () => [],
		onSome: ({ state }) =>
			Option.match(state, {
				onNone: () => [],
				onSome: ({ projects }) =>
					Object.values(projects).toSorted(
						(a, b) => DateTime.toEpochMillis(b.createdAt) - DateTime.toEpochMillis(a.createdAt),
					),
			}),
	})

export const shownProject = (texts: Texts, card: ProjectCard): Project => ({
	...card,
	title: textOf(texts, card.title),
	card,
})

export const detailedProject = (texts: Texts, details: ProjectDetails): DetailedProject => {
	const { description, ...card } = details
	return {
		...shownProject(texts, card),
		description: textOf(texts, description),
		described: description,
	}
}

/** Every project, archived ones too, with names opened. Lists leave archived ones out themselves. */
export const projectsOf = (projects: ProjectsResult, texts: Texts): ReadonlyArray<Project> =>
	projectCardsOf(projects).map((card) => shownProject(texts, card))

/** The projects a task can join: the ones that aren't archived. */
export const liveProjectsOf = (projects: ProjectsResult, texts: Texts): ReadonlyArray<Project> =>
	projectsOf(projects, texts).filter((project) => !project.archived)

type DirectoryResult = AsyncResult.AsyncResult<
	DomainEffectUI.Snapshot<{ readonly people: Readonly<Record<string, DirectoryEntry>> }>,
	unknown
>

type AgentsResult = AsyncResult.AsyncResult<
	DomainEffectUI.Snapshot<{ readonly agents: Readonly<Record<string, AgentEntry>> }>,
	unknown
>

type ProfileResult = AsyncResult.AsyncResult<
	DomainEffectUI.Snapshot<WorkspaceProfileState>,
	unknown
>

/** The prefix before every task's number: the first prefix until the workspace's profile has loaded. */
export const prefixShown = (profile: ProfileResult): TaskPrefix =>
	prefixOf(Option.getOrUndefined(Option.flatMap(AsyncResult.value(profile), ({ state }) => state)))

const agentsOf = (agents: AgentsResult): ReadonlyArray<readonly [string, AgentEntry]> =>
	Option.match(AsyncResult.value(agents), {
		onNone: () => [],
		onSome: ({ state }) =>
			Option.match(state, { onNone: () => [], onSome: ({ agents }) => Object.entries(agents) }),
	})

const entriesOf = (directory: DirectoryResult): ReadonlyArray<DirectoryEntry> =>
	Option.match(AsyncResult.value(directory), {
		onNone: () => [],
		onSome: ({ state }) =>
			Option.match(state, { onNone: () => [], onSome: ({ people }) => Object.values(people) }),
	})

/** The sealed names in the directory, to open with the page's other texts. */
export const namesOf = (directory: DirectoryResult, agents?: AgentsResult) => [
	...entriesOf(directory).map((entry) => entry.name),
	...(agents === undefined ? [] : agentsOf(agents).map(([, agent]) => agent.client)),
]

/**
 * Everyone who can appear in a task's activity: people, and the agents
 * they connected, as the person they act for via the agent.
 */
export const actorsOf = (
	directory: DirectoryResult,
	agents: AgentsResult,
	texts: Texts,
): ReadonlyArray<Actor> => {
	const people = peopleOf(directory, texts)
	const nameOf = (email: string) => people.find((p) => p.email === email)?.name ?? email
	return [
		...people,
		...agentsOf(agents).map(([id, agent]) => ({
			email: id,
			name: nameOf(agent.owner),
			via: textOf(texts, agent.client),
		})),
	]
}

export const peopleOf = (directory: DirectoryResult, texts: Texts): ReadonlyArray<Person> =>
	entriesOf(directory)
		.map((entry) => ({ email: entry.email, name: textOf(texts, entry.name) }))
		.toSorted((a, b) => a.name.localeCompare(b.name))

/** Why an edit failed, in the same words the door gives an agent for the same refusal. */
/** What a screen says in place of what it could not read. */
export const NOT_LOADED = "This couldn't be loaded. Check your connection, then reload the page."

/**
 * Whether a read failed. A screen asks before it says "nothing here" or
 * "loading": a read that failed is neither, and saying either leaves a
 * person waiting for, or believing in, something that is not so.
 */
export const readFailed = (result: AsyncResult.AsyncResult<unknown, unknown>) =>
	AsyncResult.isFailure(result)

export const failureText = (failure: {
	readonly _tag: string
	readonly rejection?: { readonly _tag: string }
}) => {
	switch (failure._tag) {
		case "Denied":
			return wordsFor("Unauthorized")
		case "Rejected":
			return wordsFor(failure.rejection?._tag ?? "Failed")
		default:
			return "This change couldn't be saved. Check your connection and try again."
	}
}

export const EditSettled = Schema.TaggedStruct("EditSettled", {
	request: Schema.String,
	reason: Schema.NullOr(Schema.String),
})

const settled = (request: string) =>
	Command.match({
		onSuccess: () => EditSettled.make({ request, reason: null }),
		onFailure: (failure: Parameters<typeof failureText>[0]) =>
			EditSettled.make({ request, reason: failureText(failure) }),
	})

export const describeTask = (request: string, shown: DetailedTask, description: string) =>
	Kira.TaskDescribe.make({
		input: {
			taskId: shown.id,
			was: shown.described.box,
			description: TaskDescription.plain(shown.id, description),
		},
	}).pipe(settled(request))

export const archiveTask = (request: string, taskId: TaskId) =>
	Kira.TaskArchive.make({ input: { taskId } }).pipe(settled(request))

export const restoreTask = (request: string, taskId: TaskId) =>
	Kira.TaskRestore.make({ input: { taskId } }).pipe(settled(request))

export const editTask = (request: string, shown: Task, change: Omit<TaskChange, "description">) => {
	const taskId = shown.id
	if (change.title !== undefined) {
		return Kira.TaskRename.make({
			input: { taskId, was: shown.card.title.box, title: TaskTitle.plain(taskId, change.title) },
		}).pipe(settled(request))
	}
	if (change.status !== undefined) {
		return Kira.TaskSetStatus.make({
			input: { taskId, was: shown.status, status: change.status },
		}).pipe(settled(request))
	}
	if (change.priority !== undefined) {
		return Kira.TaskSetPriority.make({
			input: { taskId, was: shown.priority, priority: change.priority },
		}).pipe(settled(request))
	}
	if (change.project !== undefined) {
		return Kira.TaskSetProject.make({
			input: { taskId, was: shown.project, project: change.project },
		}).pipe(settled(request))
	}
	return Kira.TaskAssign.make({
		input: { taskId, was: shown.assignee, assignee: change.assignee ?? null },
	}).pipe(settled(request))
}

export const describeProject = (request: string, shown: DetailedProject, description: string) =>
	Kira.ProjectDescribe.make({
		input: {
			projectId: shown.id,
			was: shown.described.box,
			description: ProjectDescription.plain(shown.id, description),
		},
	}).pipe(settled(request))

export const archiveProject = (request: string, projectId: ProjectId) =>
	Kira.ProjectArchive.make({ input: { projectId } }).pipe(settled(request))

export const restoreProject = (request: string, projectId: ProjectId) =>
	Kira.ProjectRestore.make({ input: { projectId } }).pipe(settled(request))

export const editProject = (
	request: string,
	shown: Project,
	change: Omit<ProjectChange, "description">,
) => {
	const projectId = shown.id
	if (change.title !== undefined) {
		return Kira.ProjectRename.make({
			input: {
				projectId,
				was: shown.card.title.box,
				title: ProjectTitle.plain(projectId, change.title),
			},
		}).pipe(settled(request))
	}
	if (change.status !== undefined) {
		return Kira.ProjectSetStatus.make({
			input: { projectId, was: shown.status, status: change.status },
		}).pipe(settled(request))
	}
	if (change.priority !== undefined) {
		return Kira.ProjectSetPriority.make({
			input: { projectId, was: shown.priority, priority: change.priority },
		}).pipe(settled(request))
	}
	if (change.start !== undefined) {
		return Kira.ProjectSetStart.make({
			input: { projectId, was: shown.start, start: change.start },
		}).pipe(settled(request))
	}
	if (change.target !== undefined) {
		return Kira.ProjectSetTarget.make({
			input: { projectId, was: shown.target, target: change.target },
		}).pipe(settled(request))
	}
	return Kira.ProjectSetLead.make({
		input: { projectId, was: shown.lead, lead: change.lead ?? null },
	}).pipe(settled(request))
}

export class SignedOut extends Schema.TaggedError<SignedOut, { readonly brand: unique symbol }>()(
	"SignedOut",
	{},
) {}

export class GetMe extends Query.Service<GetMe>()("kira/GetMe", {
	success: Schema.Struct({ email: Email, name: Schema.String }),
	error: SignedOut,
	staleTime: "1 hour",
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const http = (yield* HttpClient.HttpClient).pipe(HttpClient.filterStatusOk)
			const api = yield* WorkspaceApi.Client
			return () =>
				Effect.gen(function* () {
					const { email } = yield* http
						.get("/api/me")
						.pipe(
							Effect.flatMap(HttpClientResponse.schemaBodyJson(Schema.Struct({ email: Email }))),
						)
					const name = email.split("@")[0] ?? email
					yield* api.JoinWorkspace({ email, name: PersonName.plain(email, name) })
					return { email, name }
				}).pipe(Effect.mapError(() => new SignedOut()))
		}),
	)
}

/**
 * Reads every list of tasks again: the pages a screen holds, the counts and
 * the projects' progress. Run when the pulse says someone changed a task.
 */
export class RefreshTasks extends Command.Service<RefreshTasks>()("kira/RefreshTasks", {
	args: {},
	success: Schema.Void,
}) {
	static readonly layer = this.toLayer(
		Effect.succeed(() =>
			Effect.all(
				[
					Kira.TaskSearch.invalidate(),
					Kira.TaskCounts.invalidate(),
					Kira.TaskProjectSearch.invalidate(),
				],
				{ discard: true },
			),
		),
	)
}
