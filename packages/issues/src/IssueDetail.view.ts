import * as Domain from "@alchemy.run/domain"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { Session } from "@kira/core/Session.middleware"
import { Issue } from "./Issue.aggregate.ts"
import { IssueDetails } from "./IssueCard.ts"
import { IssueTitle } from "./Issue.values.ts"

export const ActivityKind = Schema.Literals([
	"filed",
	"title",
	"status",
	"priority",
	"assignee",
	"project",
	"archived",
	"restored",
])
export type ActivityKind = typeof ActivityKind.Type

export const ActivityEntry = Schema.Struct({
	seq: Schema.Int,
	kind: ActivityKind,
	by: Schema.String,
	from: Schema.NullOr(Schema.Union([Schema.String, IssueTitle])),
	to: Schema.NullOr(Schema.Union([Schema.String, IssueTitle])),
	at: Schema.DateTimeUtc,
})
export type ActivityEntry = typeof ActivityEntry.Type

const DetailState = Schema.Struct({
	issue: Schema.NullOr(IssueDetails),
	activity: Schema.Array(ActivityEntry),
})
type DetailState = typeof DetailState.Type

const line = (
	detail: DetailState,
	entry: Omit<ActivityEntry, "seq" | "at">,
	envelope: { readonly seq: number },
	at: ActivityEntry["at"],
	change: Partial<IssueDetails>,
): DetailState =>
	detail.issue === null
		? detail
		: {
				issue: { ...detail.issue, ...change, updatedAt: at },
				activity: [...detail.activity, { ...entry, seq: envelope.seq, at }],
			}

export class IssueDetail extends Domain.View("IssueDetail", {
	from: [Issue],
	// 1: the issue carries its project, and its activity says when it moved between projects.
	version: 1,
	key: Issue,
	middleware: [Session],
	state: DetailState,
	initial: { issue: null, activity: [] },
	evolve: {
		IssueFiled: (_, event, { source, envelope, at }) => ({
			issue: {
				id: source.id,
				counter: event.counter,
				number: event.number,
				title: event.title,
				description: event.description,
				status: event.status,
				priority: event.priority,
				assignee: event.assignee,
				project: null,
				archived: false,
				filedAt: at,
				updatedAt: at,
			},
			activity: [
				{ seq: envelope.seq, kind: "filed" as const, by: event.stamp.by, from: null, to: null, at },
			],
		}),
		IssueRenamed: (detail, event, { envelope, at }) =>
			line(
				detail,
				{ kind: "title", by: event.stamp.by, from: event.from, to: event.to },
				envelope,
				at,
				{
					title: event.to,
				},
			),
		IssueDescribed: (detail, event, { at }) =>
			detail.issue === null
				? detail
				: { ...detail, issue: { ...detail.issue, description: event.to, updatedAt: at } },
		IssueStatusSet: (detail, event, { envelope, at }) =>
			line(
				detail,
				{ kind: "status", by: event.stamp.by, from: event.from, to: event.to },
				envelope,
				at,
				{
					status: event.to,
				},
			),
		IssuePrioritySet: (detail, event, { envelope, at }) =>
			line(
				detail,
				{ kind: "priority", by: event.stamp.by, from: event.from, to: event.to },
				envelope,
				at,
				{ priority: event.to },
			),
		IssueAssigned: (detail, event, { envelope, at }) =>
			line(
				detail,
				{ kind: "assignee", by: event.stamp.by, from: event.from, to: event.to },
				envelope,
				at,
				{ assignee: event.to },
			),
		IssueProjectSet: (detail, event, { envelope, at }) =>
			line(
				detail,
				{ kind: "project", by: event.stamp.by, from: event.from, to: event.to },
				envelope,
				at,
				{ project: event.to },
			),
		IssueArchived: (detail, event, { envelope, at }) =>
			line(detail, { kind: "archived", by: event.stamp.by, from: null, to: null }, envelope, at, {
				archived: true,
			}),
		IssueRestored: (detail, event, { envelope, at }) =>
			line(detail, { kind: "restored", by: event.stamp.by, from: null, to: null }, envelope, at, {
				archived: false,
			}),
	},
}) {}

export const IssueDetailLive = IssueDetail.toLayer(Effect.succeed(Effect.fn(function* () {})))
