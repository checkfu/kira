import { Api } from "@kira/board/Api"
import { NewProject, Project, ProjectField, ProjectListed } from "@kira/board/Projects"
import { Refused } from "@kira/board/Refused"
import { NewLink } from "@kira/board/Links"
import { StarType } from "@kira/board/Stars"
import { SubjectType } from "@kira/board/Notices"
import { NewUpdate, Update } from "@kira/board/Updates"
import { Value } from "@kira/board/Sql"
import { NewTask, Task, TaskField, TaskFilter, TaskListed } from "@kira/board/Tasks"
import { Id } from "@kira/board/Values"
import { Effect, pipe, Option, Schema } from "effect"
import { Command, Query, UiRpc } from "effect/ui"
import {
	KiraClient,
	withClient,
	TASKS_A_PAGE,
	ALL_A_PAGE,
	Failure,
	allPages,
	changeOf,
	and,
	held,
	refreshed,
} from "./Client.ts"

export class TaskCounts extends UiRpc.QueryService<TaskCounts>()("kira/TaskCounts", {
	group: Api,
	client: KiraClient,
	tag: "TaskCounts",
	staleTime: "30 seconds",
}) {}

export class TaskGet extends UiRpc.QueryService<TaskGet>()("kira/TaskGet", {
	group: Api,
	client: KiraClient,
	tag: "TaskGet",
	staleTime: "30 seconds",
}) {}

export class ProjectGet extends UiRpc.QueryService<ProjectGet>()("kira/ProjectGet", {
	group: Api,
	client: KiraClient,
	tag: "ProjectGet",
	staleTime: "30 seconds",
}) {}

export const TaskPage = Schema.Struct({
	entries: Schema.Array(TaskListed),
	cursor: Schema.NullOr(Schema.String),
})

/** A list of tasks, a page at a time: more as the reader scrolls. */
export class Tasks extends Query.InfiniteService<Tasks>()("kira/Tasks", {
	args: {
		filter: TaskFilter,
		order: Schema.optional(Schema.Literals(["newest", "oldest", "board"])),
	},
	page: TaskPage,
	items: (page) => page.entries,
	key: (task) => task.id,
	error: Schema.Union([Refused, UiRpc.UiRpcError]),
	cursor: Schema.String,
	next: (page) => Option.fromNullishOr(page.cursor),
	staleTime: "30 seconds",
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) =>
				({ filter, order }, cursor) =>
					UiRpc.wrap(
						client.TaskList({
							filter,
							take: TASKS_A_PAGE,
							...(order === undefined ? {} : { order }),
							...Option.match(cursor, { onNone: () => ({}), onSome: (after) => ({ after }) }),
						}),
					),
		),
	)
}

/** Every project, archived ones too, newest first. Lists leave archived ones out themselves. */
export class Projects extends Query.Service<Projects>()("kira/Projects", {
	success: Schema.Array(ProjectListed),
	error: Schema.Union([Refused, UiRpc.UiRpcError]),
	staleTime: "1 minute",
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) => () =>
				allPages((after) =>
					client.ProjectList({
						filter: { archived: true },
						take: ALL_A_PAGE,
						...(after === undefined ? {} : { after }),
					}),
				),
		),
	)
}

export class FileTask extends Command.Service<FileTask>()("kira/FileTask", {
	args: { task: NewTask.mapFields(({ id: _, ...fields }) => fields) },
	success: Task,
	error: Failure,
	// a subtask shows on its parent's page
	invalidates: () => [Tasks, TaskCounts, Projects, TaskGet],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed, newId) =>
				({ task }) =>
					Effect.flatMap(newId("task"), (id) =>
						UiRpc.wrap(keyed((key) => client.TaskFile({ task: { ...task, id }, key }))),
					),
		),
	)
}

/** A task's or project's thread, oldest first. */
/** One search over tasks, projects and messages. */
export class Everything extends UiRpc.QueryService<Everything>()("kira/Search", {
	group: Api,
	client: KiraClient,
	tag: "Search",
	staleTime: "30 seconds",
}) {}

/** A project's updates, newest first. */
export class UpdatesOf extends UiRpc.QueryService<UpdatesOf>()("kira/Updates", {
	group: Api,
	client: KiraClient,
	tag: "Updates",
	staleTime: "30 seconds",
}) {}

/** Posts an update on a project; the project's health in lists follows it. */
export class PostUpdate extends Command.Service<PostUpdate>()("kira/PostUpdate", {
	args: { update: NewUpdate.mapFields(({ id: _, ...fields }) => fields) },
	success: Update,
	error: Failure,
	invalidates: ({ update }) => [UpdatesOf.entry({ project: update.project }), Projects],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed, newId) =>
				({ update }) =>
					Effect.flatMap(newId("update"), (id) =>
						UiRpc.wrap(keyed((key) => client.UpdatePost({ update: { ...update, id }, key }))),
					),
		),
	)
}

/** Archives an update or restores it: the one change an update takes. */
export class ArchiveUpdate extends Command.Service<ArchiveUpdate>()("kira/ArchiveUpdate", {
	args: { id: Id, project: Id, archived: Schema.Boolean },
	success: Update,
	error: Failure,
	invalidates: ({ project }) => [UpdatesOf.entry({ project }), Projects],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, archived }) =>
					UiRpc.wrap(
						keyed((key) =>
							client.UpdateEdit({ id, field: "archived", was: !archived, to: archived, key }),
						),
					),
		),
	)
}

export class EditTask extends Command.Service<EditTask>()("kira/EditTask", {
	args: { id: Id, number: Schema.Int, field: TaskField, was: Value, to: Value },
	success: Task,
	error: Failure,
	optimistic: ({ id, number, field, to }) => [
		Tasks.patchAll((page) => changeOf(page, id, { [field]: to })),
		TaskGet.patch({ number }, (detail) => ({ ...detail, task: { ...detail.task, [field]: to } })),
	],
	invalidates: ({ number }) => [Tasks, TaskCounts, Projects, TaskGet.entry({ number })],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, field, was, to }) =>
					UiRpc.wrap(keyed((key) => client.TaskEdit({ id, field, was, to, key }))),
		),
	)
}

/** Erases an archived task for good: a person's choice, on the task's page. It can't be undone. */
export class PurgeTask extends Command.Service<PurgeTask>()("kira/PurgeTask", {
	args: { id: Id, number: Schema.Int },
	success: Schema.Void,
	error: Failure,
	invalidates: ({ number }) => [Tasks, TaskCounts, Projects, TaskGet.entry({ number })],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id }) =>
					UiRpc.wrap(keyed((key) => client.TaskPurge({ id, key }))),
		),
	)
}

/** What the signed-in person starred. */
export class StarsOf extends UiRpc.QueryService<StarsOf>()("kira/Stars", {
	group: Api,
	client: KiraClient,
	tag: "Stars",
	staleTime: "1 minute",
}) {}

/** Stars a record for the signed-in person, or takes the star off: their own, not history. */
export class SetStar extends Command.Service<SetStar>()("kira/SetStar", {
	args: { type: StarType, id: Id, on: Schema.Boolean },
	success: Schema.Void,
	error: Failure,
	// no pulse moves for a star: this read is the one that shows it
	invalidates: () => [StarsOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) =>
				({ type, id, on }) =>
					UiRpc.wrap(client.StarSet({ type, id, on })),
		),
	)
}

/** Whether the signed-in person follows a task's or project's thread. */
export class FollowingOf extends UiRpc.QueryService<FollowingOf>()("kira/Following", {
	group: Api,
	client: KiraClient,
	tag: "Following",
	staleTime: "1 minute",
}) {}

/** Follows a thread for the signed-in person, or stops. */
export class SetFollow extends Command.Service<SetFollow>()("kira/SetFollow", {
	args: { type: SubjectType, id: Id, on: Schema.Boolean },
	success: Schema.Void,
	error: Failure,
	invalidates: () => [FollowingOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) =>
				({ type, id, on }) =>
					UiRpc.wrap(client.FollowSet({ type, id, on })),
		),
	)
}

/** Turns a link between two records on or off. */
export class SetLink extends Command.Service<SetLink>()("kira/SetLink", {
	args: { link: NewLink, on: Schema.Boolean },
	success: Schema.Void,
	error: Failure,
	// both ends show it, and either may be a project
	invalidates: () => [TaskGet, ProjectGet],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ link, on }) =>
					UiRpc.wrap(
						keyed((key) => (on ? client.LinkSet({ link, key }) : client.Unlink({ link, key }))),
					),
		),
	)
}

export class CreateProject extends Command.Service<CreateProject>()("kira/CreateProject", {
	args: { project: NewProject.mapFields(({ id: _, ...fields }) => fields) },
	success: Project,
	error: Failure,
	invalidates: () => [Projects],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed, newId) =>
				({ project }) =>
					Effect.flatMap(newId("project"), (id) =>
						UiRpc.wrap(keyed((key) => client.ProjectCreate({ project: { ...project, id }, key }))),
					),
		),
	)
}

export class EditProject extends Command.Service<EditProject>()("kira/EditProject", {
	args: { id: Id, field: ProjectField, was: Value, to: Value },
	success: Project,
	error: Failure,
	optimistic: ({ id, field, to }) => [
		Projects.patchAll((list) =>
			list.map((project) => (project.id === id ? { ...project, [field]: to } : project)),
		),
		ProjectGet.patch({ id }, (detail) => ({
			...detail,
			project: { ...detail.project, [field]: to },
		})),
	],
	invalidates: ({ id }) => [Projects, ProjectGet.entry({ id })],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, field, was, to }) =>
					UiRpc.wrap(keyed((key) => client.ProjectEdit({ id, field, was, to, key }))),
		),
	)
}

/** This file's services, tasks and projects, and what hangs on them: updates, stars, follows, links. */
export const TasksData = pipe(
	// read again by a refresh
	refreshed(TaskCounts),
	and(refreshed(TaskGet)),
	and(refreshed(ProjectGet)),
	and(refreshed(Tasks)),
	and(refreshed(Projects)),
	and(refreshed(Everything)),
	and(refreshed(UpdatesOf)),
	and(refreshed(StarsOf)),
	and(refreshed(FollowingOf)),
	// the rest: commands
	and(held(FileTask)),
	and(held(PostUpdate)),
	and(held(ArchiveUpdate)),
	and(held(EditTask)),
	and(held(PurgeTask)),
	and(held(SetStar)),
	and(held(SetFollow)),
	and(held(SetLink)),
	and(held(CreateProject)),
	and(held(EditProject)),
)
