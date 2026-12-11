/**
 * Fills a local stage with issues and projects, to measure lists at size.
 *
 *   bun apps/server/bench/seed.ts http://localhost:1338 5000 20
 *
 * Run it from the repo root, so .env is read: local dev signs every request
 * in as KIRA_OWNER_EMAIL. It refuses any address that is not local, because
 * it files real issues.
 */
import { Email } from "@kira/core/Email"
import { PersonName } from "@kira/core/Person/JoinWorkspace.command"
import { WorkspaceApi } from "@kira/domain/WorkspaceApi.api"
import { IssueId } from "@kira/issues/Issue.id"
import { IssueDescription, IssueTitle } from "@kira/issues/Issue.values"
import { ProjectId } from "@kira/issues/Project.id"
import { ProjectDescription, ProjectTitle } from "@kira/issues/Project.values"
import { Clock, Effect } from "effect"
import { FetchHttpClient } from "effect/http"
import { args, isLocal, owner } from "./local.ts"

const STATUSES = ["backlog", "todo", "in_progress", "in_review", "done", "canceled"] as const
const PRIORITIES = ["urgent", "high", "medium", "low", "none"] as const
const id = () => crypto.randomUUID().replaceAll("-", "")

const seed = Effect.gen(function* () {
	const [origin = "", count = "1000", projects = "20"] = args
	if (!isLocal(origin)) {
		return yield* Effect.die("Give a local address, such as http://localhost:1338")
	}
	if (owner === undefined) {
		return yield* Effect.die("Set KIRA_OWNER_EMAIL, as in .env")
	}
	const api = yield* WorkspaceApi.clientHttp(`${origin}/api`)
	const email = Email.make(owner)
	yield* api.JoinWorkspace({ email, name: PersonName.plain(email, "Bench") }).pipe(Effect.ignore)
	const projectIds = Array.from({ length: Number(projects) }, () =>
		ProjectId.make(`project_${id()}`),
	)
	yield* Effect.forEach(
		projectIds,
		(projectId, i) =>
			api.IssueProjectCreate({
				projectId,
				title: ProjectTitle.plain(projectId, `Bench project ${i + 1}`),
				description: ProjectDescription.plain(projectId, ""),
				status: "planned",
				priority: "none",
				lead: null,
				start: null,
				target: null,
			}),
		{ concurrency: 4, discard: true },
	)
	const started = yield* Clock.currentTimeMillis
	yield* Effect.forEach(
		Array.from({ length: Number(count) }, (_, i) => i),
		Effect.fn(function* (i) {
			const issueId = IssueId.make(`issue_${id()}`)
			yield* api.IssueFile({
				issueId,
				title: IssueTitle.plain(issueId, `Bench issue ${i + 1}: ${id().slice(0, 12)}`),
				description: IssueDescription.plain(issueId, `Filed by the bench, number ${i + 1}.`),
				status: STATUSES[i % STATUSES.length] ?? "backlog",
				priority: PRIORITIES[i % PRIORITIES.length] ?? "none",
				assignee: null,
				project: projectIds[i % (projectIds.length + 1)] ?? null,
			})
			if ((i + 1) % 100 === 0) {
				const each = Math.round(((yield* Clock.currentTimeMillis) - started) / (i + 1))
				yield* Effect.log(`${i + 1} filed, ${each} ms each`)
			}
		}),
		{ concurrency: 8, discard: true },
	)
	yield* Effect.log("done")
})

await seed.pipe(Effect.scoped, Effect.provide(FetchHttpClient.layer), Effect.runPromise)
