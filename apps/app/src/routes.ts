import { ISSUE_ROUTE, PROJECT_ROUTE } from "@kira/core/Address"
import { Route } from "effect/ui"
import { Schema } from "effect"
import type { Issue } from "./Issue.ts"
import { issueKey } from "./Issue.ts"

export const AppRoute = Route.union({
	Issues: Route.make("/"),
	Issue: Route.make("/issue/:key/:slug", { params: { key: Schema.String, slug: Schema.String } }),
	IssueByKey: Route.make(ISSUE_ROUTE, { params: { key: Schema.String } }),
	Projects: Route.make("/projects"),
	Project: Route.make(PROJECT_ROUTE, { params: { id: Schema.String } }),
	ProjectIssues: Route.make("/project/:id/issues", { params: { id: Schema.String } }),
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

export const issueHref = (issue: Pick<Issue, "number" | "title">) =>
	AppRoute.print(
		AppRoute.Issue({ params: { key: issueKey(issue), slug: slugOf(issue.title) || "issue" } }),
	)

export const numberOfKey = (key: string) => {
	const digits = /^(?:[A-Za-z]+-)?(\d+)$/u.exec(key)?.[1]
	return digits === undefined ? undefined : Number(digits)
}

export const projectHref = (id: string) => AppRoute.print(AppRoute.Project({ params: { id } }))

export const projectIssuesHref = (id: string) =>
	AppRoute.print(AppRoute.ProjectIssues({ params: { id } }))

export const codeHref = () => AppRoute.print(AppRoute.Code())

export const codeSessionHref = (id: string) =>
	AppRoute.print(AppRoute.CodeSession({ params: { id } }))

export const codeInProjectHref = (project: string) =>
	AppRoute.print(AppRoute.CodeInProject({ params: { project } }))
