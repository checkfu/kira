import * as Domain from "@alchemy.run/domain"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { Session } from "@kira/core/Session.middleware"
import { Task } from "./Task.aggregate.ts"
import { TaskDetails } from "./TaskCard.ts"
import { TaskTitle } from "./Task.values.ts"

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
	from: Schema.NullOr(Schema.Union([Schema.String, TaskTitle])),
	to: Schema.NullOr(Schema.Union([Schema.String, TaskTitle])),
	at: Schema.DateTimeUtc,
})
export type ActivityEntry = typeof ActivityEntry.Type

const DetailState = Schema.Struct({
	task: Schema.NullOr(TaskDetails),
	activity: Schema.Array(ActivityEntry),
})
type DetailState = typeof DetailState.Type

const line = (
	detail: DetailState,
	entry: Omit<ActivityEntry, "seq" | "at">,
	envelope: { readonly seq: number },
	at: ActivityEntry["at"],
	change: Partial<TaskDetails>,
): DetailState =>
	detail.task === null
		? detail
		: {
				task: { ...detail.task, ...change, updatedAt: at },
				activity: [...detail.activity, { ...entry, seq: envelope.seq, at }],
			}

export class TaskDetail extends Domain.View("TaskDetail", {
	from: [Task],
	// 1: the task carries its project, and its activity says when it moved between projects.
	version: 1,
	key: Task,
	middleware: [Session],
	state: DetailState,
	initial: { task: null, activity: [] },
	evolve: {
		TaskFiled: (_, event, { source, envelope, at }) => ({
			task: {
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
		TaskImported: (_, event, { source, envelope, at }) => ({
			task: {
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
				filedAt: event.at,
				updatedAt: at,
			},
			activity: [
				// filed by its original author, when they filed it
				{
					seq: envelope.seq,
					kind: "filed" as const,
					by: event.author,
					from: null,
					to: null,
					at: event.at,
				},
			],
		}),
		TaskRenamed: (detail, event, { envelope, at }) =>
			line(
				detail,
				{ kind: "title", by: event.stamp.by, from: event.from, to: event.to },
				envelope,
				at,
				{
					title: event.to,
				},
			),
		TaskDescribed: (detail, event, { at }) =>
			detail.task === null
				? detail
				: { ...detail, task: { ...detail.task, description: event.to, updatedAt: at } },
		TaskStatusSet: (detail, event, { envelope, at }) =>
			line(
				detail,
				{ kind: "status", by: event.stamp.by, from: event.from, to: event.to },
				envelope,
				at,
				{
					status: event.to,
				},
			),
		TaskPrioritySet: (detail, event, { envelope, at }) =>
			line(
				detail,
				{ kind: "priority", by: event.stamp.by, from: event.from, to: event.to },
				envelope,
				at,
				{ priority: event.to },
			),
		TaskAssigned: (detail, event, { envelope, at }) =>
			line(
				detail,
				{ kind: "assignee", by: event.stamp.by, from: event.from, to: event.to },
				envelope,
				at,
				{ assignee: event.to },
			),
		TaskProjectSet: (detail, event, { envelope, at }) =>
			line(
				detail,
				{ kind: "project", by: event.stamp.by, from: event.from, to: event.to },
				envelope,
				at,
				{ project: event.to },
			),
		TaskArchived: (detail, event, { envelope, at }) =>
			line(detail, { kind: "archived", by: event.stamp.by, from: null, to: null }, envelope, at, {
				archived: true,
			}),
		TaskRestored: (detail, event, { envelope, at }) =>
			line(detail, { kind: "restored", by: event.stamp.by, from: null, to: null }, envelope, at, {
				archived: false,
			}),
	},
}) {}

export const TaskDetailLive = TaskDetail.toLayer(Effect.succeed(Effect.fn(function* () {})))
