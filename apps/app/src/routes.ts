import { Route } from "effect/ui"
import { Schema } from "effect"
import type { Task } from "./Task.ts"
import { taskKey } from "./Task.ts"

export const AppRoute = Route.union({
	Tasks: Route.make("/"),
	MyTasks: Route.make("/my-tasks"),
	Inbox: Route.make("/inbox"),
	InboxNotice: Route.make("/inbox/:notice", { params: { notice: Schema.String } }),
	Triage: Route.make("/triage"),
	Task: Route.make("/task/:key/:slug", { params: { key: Schema.String, slug: Schema.String } }),
	TaskByKey: Route.make("/task/:key", { params: { key: Schema.String } }),
	// links from before tasks had their name, with and without the title after the key
	OldTask: Route.make("/issue/:key/:slug", { params: { key: Schema.String, slug: Schema.String } }),
	OldTaskByKey: Route.make("/issue/:key", { params: { key: Schema.String } }),
	Projects: Route.make("/projects"),
	Project: Route.make("/project/:id", { params: { id: Schema.String } }),
	ProjectTasks: Route.make("/project/:id/tasks", { params: { id: Schema.String } }),
	ProjectUpdates: Route.make("/project/:id/updates", { params: { id: Schema.String } }),
	Code: Route.make("/code"),
	CodeInProject: Route.make("/code/project/:project", { params: { project: Schema.String } }),
	CodeSession: Route.make("/code/:id", { params: { id: Schema.String } }),
	NotFound: Route.make("/*"),
})

const slugOf = (title: string) =>
	title
		.toLowerCase()
		.replaceAll(/[^\p{L}\p{N}]+/gu, "-")
		.replaceAll(/^-+|-+$/gu, "")
		.slice(0, 60)
		.replace(/-+$/u, "")

/** Where a task opens: its key, then its title, so a link reads as what it names. */
export const taskRoute = (prefix: string, task: Pick<Task, "number" | "title">) =>
	AppRoute.Task({ params: { key: taskKey(prefix, task), slug: slugOf(task.title) || "task" } })

export const taskHref = (prefix: string, task: Pick<Task, "number" | "title">) =>
	AppRoute.print(taskRoute(prefix, task))

export { numberOfKey } from "./Task.ts"

export const projectHref = (id: string) => AppRoute.print(AppRoute.Project({ params: { id } }))

export const projectTasksHref = (id: string) =>
	AppRoute.print(AppRoute.ProjectTasks({ params: { id } }))

export const projectUpdatesHref = (id: string) =>
	AppRoute.print(AppRoute.ProjectUpdates({ params: { id } }))

export const codeHref = () => AppRoute.print(AppRoute.Code())

export const codeSessionHref = (id: string) =>
	AppRoute.print(AppRoute.CodeSession({ params: { id } }))

export const codeInProjectHref = (project: string) =>
	AppRoute.print(AppRoute.CodeInProject({ params: { project } }))
