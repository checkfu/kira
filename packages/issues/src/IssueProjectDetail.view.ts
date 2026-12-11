import * as Domain from "@alchemy.run/domain"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { Session } from "@kira/core/Session.middleware"
import { IssueProject } from "./IssueProject.aggregate.ts"
import { ProjectDetails } from "./ProjectCard.ts"
import { Day, ProjectTitle } from "./Project.values.ts"

export const IssueProjectActivityKind = Schema.Literals([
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
export type IssueProjectActivityKind = typeof IssueProjectActivityKind.Type

export const IssueProjectActivityEntry = Schema.Struct({
	seq: Schema.Int,
	kind: IssueProjectActivityKind,
	by: Schema.String,
	/** A status, priority or lead as a string, a start or target day as a number, or a sealed title. */
	from: Schema.NullOr(Schema.Union([Schema.String, Day, ProjectTitle])),
	to: Schema.NullOr(Schema.Union([Schema.String, Day, ProjectTitle])),
	at: Schema.DateTimeUtc,
})
export type IssueProjectActivityEntry = typeof IssueProjectActivityEntry.Type

const DetailState = Schema.Struct({
	project: Schema.NullOr(ProjectDetails),
	activity: Schema.Array(IssueProjectActivityEntry),
})
type DetailState = typeof DetailState.Type

const line = (
	detail: DetailState,
	entry: Omit<IssueProjectActivityEntry, "seq" | "at">,
	envelope: { readonly seq: number },
	at: IssueProjectActivityEntry["at"],
	change: Partial<ProjectDetails>,
): DetailState =>
	detail.project === null
		? detail
		: {
				project: { ...detail.project, ...change, updatedAt: at },
				activity: [...detail.activity, { ...entry, seq: envelope.seq, at }],
			}

/** One project with its description and what happened to it. */
export class IssueProjectDetail extends Domain.View("IssueProjectDetail", {
	from: [IssueProject],
	key: IssueProject,
	middleware: [Session],
	state: DetailState,
	initial: { project: null, activity: [] },
	evolve: {
		IssueProjectCreated: (_, event, { source, envelope, at }) => ({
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
		IssueProjectRenamed: (detail, event, { envelope, at }) =>
			line(
				detail,
				{ kind: "title", by: event.stamp.by, from: event.from, to: event.to },
				envelope,
				at,
				{ title: event.to },
			),
		IssueProjectDescribed: (detail, event, { at }) =>
			detail.project === null
				? detail
				: { ...detail, project: { ...detail.project, description: event.to, updatedAt: at } },
		IssueProjectStatusSet: (detail, event, { envelope, at }) =>
			line(
				detail,
				{ kind: "status", by: event.stamp.by, from: event.from, to: event.to },
				envelope,
				at,
				{ status: event.to },
			),
		IssueProjectPrioritySet: (detail, event, { envelope, at }) =>
			line(
				detail,
				{ kind: "priority", by: event.stamp.by, from: event.from, to: event.to },
				envelope,
				at,
				{ priority: event.to },
			),
		IssueProjectLeadSet: (detail, event, { envelope, at }) =>
			line(
				detail,
				{ kind: "lead", by: event.stamp.by, from: event.from, to: event.to },
				envelope,
				at,
				{ lead: event.to },
			),
		IssueProjectStartSet: (detail, event, { envelope, at }) =>
			line(
				detail,
				{ kind: "start", by: event.stamp.by, from: event.from, to: event.to },
				envelope,
				at,
				{ start: event.to },
			),
		IssueProjectTargetSet: (detail, event, { envelope, at }) =>
			line(
				detail,
				{ kind: "target", by: event.stamp.by, from: event.from, to: event.to },
				envelope,
				at,
				{ target: event.to },
			),
		IssueProjectArchived: (detail, event, { envelope, at }) =>
			line(detail, { kind: "archived", by: event.stamp.by, from: null, to: null }, envelope, at, {
				archived: true,
			}),
		IssueProjectRestored: (detail, event, { envelope, at }) =>
			line(detail, { kind: "restored", by: event.stamp.by, from: null, to: null }, envelope, at, {
				archived: false,
			}),
	},
}) {}

export const IssueProjectDetailLive = IssueProjectDetail.toLayer(
	Effect.succeed(Effect.fn(function* () {})),
)
