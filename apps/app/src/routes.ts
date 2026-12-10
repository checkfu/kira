import { Route } from "effect/ui"
import { Schema } from "effect"
import type { Issue } from "./Issue.ts"
import { issueKey } from "./Issue.ts"

export const AppRoute = Route.union({
	Issues: Route.make("/"),
	Issue: Route.make("/issue/:key/:slug", { params: { key: Schema.String, slug: Schema.String } }),
	IssueByKey: Route.make("/issue/:key", { params: { key: Schema.String } }),
	NotFound: Route.make("/*"),
})

const slugOf = (title: string) =>
	title
		.toLowerCase()
		.replaceAll(/[^\p{L}\p{N}]+/gu, "-")
		.replaceAll(/^-+|-+$/gu, "")
		.slice(0, 60)
		.replace(/-+$/u, "")

export const issueHref = (issue: Pick<Issue, "team" | "number" | "title">) =>
	AppRoute.print(
		AppRoute.Issue({ params: { key: issueKey(issue), slug: slugOf(issue.title) || "issue" } }),
	)

export const numberOfKey = (key: string) => {
	const digits = /^(?:[A-Za-z]+-)?(\d+)$/u.exec(key)?.[1]
	return digits === undefined ? undefined : Number(digits)
}
