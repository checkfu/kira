import * as Domain from "@alchemy.run/domain"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { Session } from "../Session.middleware.ts"
import { Project } from "./Project.aggregate.ts"
import { ProjectDetails } from "./ProjectCard.ts"
import { Day, ProjectTitle } from "./Project.values.ts"

export const ProjectActivityKind = Schema.Literals([
	"created",
	"title",
	"status",
	"priority",
	"lead",
	"start",
	"target",
	"archived",
	"restored",
])
export type ProjectActivityKind = typeof ProjectActivityKind.Type

export const ProjectActivityEntry = Schema.Struct({
	seq: Schema.Int,
	kind: ProjectActivityKind,
	by: Schema.String,
	/** A status, priority or lead as a string, a start or target day as a number, or a sealed title. */
	from: Schema.NullOr(Schema.Union([Schema.String, Day, ProjectTitle])),
	to: Schema.NullOr(Schema.Union([Schema.String, Day, ProjectTitle])),
	at: Schema.DateTimeUtc,
})
export type ProjectActivityEntry = typeof ProjectActivityEntry.Type

const DetailState = Schema.Struct({
	project: Schema.NullOr(ProjectDetails),
	activity: Schema.Array(ProjectActivityEntry),
})
type DetailState = typeof DetailState.Type

const line = (
	detail: DetailState,
	entry: Omit<ProjectActivityEntry, "seq" | "at">,
	envelope: { readonly seq: number },
	at: ProjectActivityEntry["at"],
	change: Partial<ProjectDetails>,
): DetailState =>
	detail.project === null
		? detail
		: {
				project: { ...detail.project, ...change, updatedAt: at },
				activity: [...detail.activity, { ...entry, seq: envelope.seq, at }],
			}

/** One project with its description and what happened to it. */
export class ProjectDetail extends Domain.View("ProjectDetail", {
	from: [Project],
	key: Project,
	middleware: [Session],
	state: DetailState,
	initial: { project: null, activity: [] },
	evolve: {
		ProjectCreated: (_, event, { source, envelope, at }) => ({
			project: {
				id: source.id,
				title: event.title,
				description: event.description,
				status: event.status,
				priority: event.priority,
				lead: event.lead,
				start: event.start,
				target: event.target,
				archived: false,
				createdAt: at,
				updatedAt: at,
			},
			activity: [
				{
					seq: envelope.seq,
					kind: "created" as const,
					by: event.stamp.by,
					from: null,
					to: null,
					at,
				},
			],
		}),
		ProjectRenamed: (detail, event, { envelope, at }) =>
			line(
				detail,
				{ kind: "title", by: event.stamp.by, from: event.from, to: event.to },
				envelope,
				at,
				{ title: event.to },
			),
		ProjectDescribed: (detail, event, { at }) =>
			detail.project === null
				? detail
				: { ...detail, project: { ...detail.project, description: event.to, updatedAt: at } },
		ProjectStatusSet: (detail, event, { envelope, at }) =>
			line(
				detail,
				{ kind: "status", by: event.stamp.by, from: event.from, to: event.to },
				envelope,
				at,
				{ status: event.to },
			),
		ProjectPrioritySet: (detail, event, { envelope, at }) =>
			line(
				detail,
				{ kind: "priority", by: event.stamp.by, from: event.from, to: event.to },
				envelope,
				at,
				{ priority: event.to },
			),
		ProjectLeadSet: (detail, event, { envelope, at }) =>
			line(
				detail,
				{ kind: "lead", by: event.stamp.by, from: event.from, to: event.to },
				envelope,
				at,
				{ lead: event.to },
			),
		ProjectStartSet: (detail, event, { envelope, at }) =>
			line(
				detail,
				{ kind: "start", by: event.stamp.by, from: event.from, to: event.to },
				envelope,
				at,
				{ start: event.to },
			),
		ProjectTargetSet: (detail, event, { envelope, at }) =>
			line(
				detail,
				{ kind: "target", by: event.stamp.by, from: event.from, to: event.to },
				envelope,
				at,
				{ target: event.to },
			),
		ProjectArchived: (detail, event, { envelope, at }) =>
			line(detail, { kind: "archived", by: event.stamp.by, from: null, to: null }, envelope, at, {
				archived: true,
			}),
		ProjectRestored: (detail, event, { envelope, at }) =>
			line(detail, { kind: "restored", by: event.stamp.by, from: null, to: null }, envelope, at, {
				archived: false,
			}),
		// A purged project is erased: nothing of it, or of what happened to it, is shown again.
		ProjectPurged: () => ({ project: null, activity: [] }),
	},
}) {}

export const ProjectDetailLive = ProjectDetail.toLayer(Effect.succeed(Effect.fn(function* () {})))
