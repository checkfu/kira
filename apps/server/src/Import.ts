import { Email } from "@kira/core/Email"
import { Session } from "@kira/core/Session.middleware"
import { Unauthorized } from "@kira/kit/Refusal"
import * as Id from "@kira/kit/Id"
import { ProjectId } from "@kira/core/Project/Project.id"
import { ProjectDescription, ProjectStatus, ProjectTitle } from "@kira/core/Project/Project.values"
import { Priority } from "@kira/core/Values"
import { WorkspaceApi } from "@kira/domain/WorkspaceApi.api"
import { CurrentStamp, importedBy } from "@kira/kit/Stamp"
import { TaskId } from "@kira/tasks/Task.id"
import { Status, TaskDescription, TaskTitle } from "@kira/tasks/Task.values"
import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import type * as Headers from "effect/http/Headers"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { actorOf, agentOf } from "./Session.ts"

/**
 * The import door (spec §5 Import, The gate): brings in another Kira's projects and tasks, as the
 * person who sends it, through the same commands as the screens, stamped with the import door.
 * Projects come with their ordinary create command and keep their ids; tasks come with TaskImport, oldest first, so they
 * keep their numbers, authors and times. Sent again, it adds nothing: every id comes from the
 * source.
 *
 *   POST /api/import/kira   { projects, tasks } → { projects, tasks, skipped, failed }
 *
 * Send it in pages: each task is a command, and a page of a few dozen answers in seconds.
 */

const Day = Schema.NullOr(Schema.String.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/u)))

const ProjectIn = Schema.Struct({
	id: Schema.String.check(Schema.isMinLength(1)),
	name: Schema.String,
	description: Schema.String,
	status: ProjectStatus,
	priority: Priority,
	lead: Schema.NullOr(Email),
	start: Day,
	target: Day,
	archived: Schema.Boolean,
})

const TaskIn = Schema.Struct({
	number: Schema.Int,
	title: Schema.String,
	description: Schema.String,
	status: Status,
	priority: Priority,
	assignee: Schema.NullOr(Email),
	project: Schema.NullOr(Schema.String),
	archived: Schema.Boolean,
	author: Email,
	filedAt: Schema.String,
})

const ImportRequest = Schema.Struct({
	projects: Schema.Array(ProjectIn),
	tasks: Schema.Array(TaskIn),
})

/** "2027-03-31" as the Day a project stores: 20270331. */
const dayOf = (day: string | null) => (day === null ? null : Number(day.replaceAll("-", "")))

/** An imported task's id, from its number in the source: the same task every time. */
const importedTaskId = (number: number) => TaskId.make(Id.imported("task", "kira", String(number)))

/** What one item came to: added, already there, or why it failed. */
type Outcome = "added" | "skipped" | { readonly failed: string }

const tagOf = (error: unknown) =>
	typeof error === "object" && error !== null && "_tag" in error && typeof error._tag === "string"
		? error._tag
		: "Failed"

/** An id already taken means the item came in before: it is skipped, not failed. */
const outcomeOf = <E>(effect: Effect.Effect<unknown, E>) =>
	effect.pipe(
		Effect.as<Outcome>("added"),
		Effect.catch((error) =>
			Effect.succeed<Outcome>(tagOf(error) === "IdTaken" ? "skipped" : { failed: tagOf(error) }),
		),
		Effect.catchDefect(() => Effect.succeed<Outcome>({ failed: "Defect" })),
	)

/** Who an import is by: the person the app worker signed in, never an agent. */
export const importStampOf = (headers: Headers.Headers) =>
	Option.isSome(agentOf(headers))
		? Effect.fail(new Unauthorized())
		: Option.match(actorOf(headers), {
				onNone: () => Effect.fail(new Unauthorized()),
				onSome: (person) => Effect.succeed(importedBy(person)),
			})

/** The gate for the import door: everything an import sends is stamped with the import door. */
const ImportSession = Layer.succeed(Session, (effect, { headers }) =>
	Effect.provideServiceEffect(effect, CurrentStamp, importStampOf(headers)),
)

export const makeImport = Effect.gen(function* () {
	const client = yield* WorkspaceApi.clientInProcess.pipe(Effect.provide(ImportSession))

	const project = (headers: Headers.Headers, given: typeof ProjectIn.Type) => {
		const projectId = ProjectId.make(given.id)
		return outcomeOf(
			Effect.gen(function* () {
				yield* client.ProjectCreate(
					{
						projectId,
						title: ProjectTitle.plain(projectId, given.name),
						description: ProjectDescription.plain(projectId, given.description),
						status: given.status,
						priority: given.priority,
						lead: given.lead,
						start: dayOf(given.start),
						target: dayOf(given.target),
					},
					{ headers },
				)
				if (given.archived) {
					yield* client.ProjectArchive({ projectId }, { headers })
				}
			}),
		)
	}

	const task = (headers: Headers.Headers, given: typeof TaskIn.Type) => {
		const taskId = importedTaskId(given.number)
		return outcomeOf(
			Effect.gen(function* () {
				const at = yield* Effect.fromOption(DateTime.make(given.filedAt))
				yield* client.TaskImport(
					{
						taskId,
						title: TaskTitle.plain(taskId, given.title),
						description: TaskDescription.plain(taskId, given.description),
						status: given.status,
						priority: given.priority,
						assignee: given.assignee,
						project: given.project === null ? null : ProjectId.make(given.project),
						source: "kira",
						author: given.author,
						at: DateTime.toUtc(at),
					},
					{ headers, consistency: "strong" },
				)
				if (given.archived) {
					yield* client.TaskArchive({ taskId }, { headers })
				}
			}),
		)
	}

	const run = Effect.gen(function* () {
		const request = yield* HttpServerRequest
		const body = yield* Effect.option(
			Effect.flatMap(request.json, Schema.decodeUnknownEffect(ImportRequest)),
		)
		if (Option.isNone(body)) {
			return HttpServerResponse.jsonUnsafe(
				{ error: "Send { projects, tasks } in Kira's export shape" },
				{ status: 400 },
			)
		}
		const { headers } = request
		const results: Array<{ readonly item: string; readonly outcome: Outcome }> = []
		for (const given of body.value.projects) {
			results.push({ item: `project ${given.name}`, outcome: yield* project(headers, given) })
		}
		// oldest first, so each task takes the number it had
		for (const given of body.value.tasks.toSorted((a, b) => a.number - b.number)) {
			results.push({ item: `task ${given.number}`, outcome: yield* task(headers, given) })
		}
		return HttpServerResponse.jsonUnsafe({
			added: results.filter((r) => r.outcome === "added").length,
			skipped: results.filter((r) => r.outcome === "skipped").length,
			failed: results.filter((r) => typeof r.outcome === "object"),
		})
	})

	/** Answers the import route, or None when the path is not it. */
	return (path: string, method: string) =>
		path === "/api/import/kira" && method === "POST" ? Option.some(run) : Option.none()
})
