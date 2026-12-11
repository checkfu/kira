import * as Domain from "@alchemy.run/domain"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { Email } from "@kira/core/Email"
import { Membership } from "@kira/core/Person/Membership.middleware"
import { Session } from "@kira/core/Session.middleware"
import { Status } from "./Task.values.ts"
import { TaskFound } from "./TaskCard.ts"
import { TaskCards, TaskCardStore } from "./TaskCards.projection.ts"
import { ProjectId } from "@kira/core/Project/Project.id"
import { ProjectCards, ProjectCardStore } from "@kira/core/Project/ProjectCards.projection"

const Filter = {
	/** Any of these statuses. Leave it out for every status. */
	statuses: Schema.optional(Schema.Array(Status)),
	/** In this project, or null for tasks in none. */
	project: Schema.optional(Schema.NullOr(ProjectId)),
	/** Assigned to this person, or null for tasks nobody is assigned. */
	assignee: Schema.optional(Schema.NullOr(Email)),
	/** Include archived tasks. */
	archived: Schema.optional(Schema.Boolean),
	/** The task with this number. */
	number: Schema.optional(Schema.Int),
	/** These words, in any order, somewhere in the title or the key. */
	text: Schema.optional(Schema.String.check(Schema.isMaxLength(200))),
}

/**
 * Tasks by their fields, a page at a time, each with its title and its
 * project's name opened, so a list needs nothing else to draw a row. Every task
 * is visible to every active person today; the check that the caller may see
 * each one comes with audiences (private teams).
 */
export class TaskSearch extends Domain.Query("TaskSearch", {
	input: {
		...Filter,
		/** `newest` (the default): by number, newest first. `board`: by status, then priority, then newest. */
		order: Schema.optional(Schema.Literals(["newest", "board"])),
	},
	success: TaskFound,
	paged: true,
	waitsFor: [TaskCards, ProjectCards],
	middleware: [Session, Membership],
}) {}

export const TaskSearchLive = TaskSearch.toLayer(
	Effect.gen(function* () {
		const store = yield* TaskCardStore
		const projects = yield* ProjectCardStore
		return Effect.fn(function* (filter, page) {
			const found = yield* store.find(filter, page)
			const ids = [...new Set(found.entries.flatMap(({ project }) => project ?? []))]
			// The page's projects, in one read.
			const named =
				ids.length === 0
					? []
					: (yield* projects.find({ ids, archived: true }, { after: undefined, take: ids.length }))
							.entries
			const names = new Map(named.map((project) => [project.id, project.titleText]))
			return {
				entries: found.entries.map((card) => ({
					...card,
					projectTitle: card.project === null ? null : (names.get(card.project) ?? ""),
				})),
				cursor: found.cursor,
			}
		})
	}),
	{ take: { default: 50, max: 200 } },
)

/**
 * How many tasks a filter finds, by status: what a list's group headers say
 * while only its first pages are loaded.
 */
export class TaskCounts extends Domain.Query("TaskCounts", {
	input: Filter,
	success: Schema.Struct({ byStatus: Schema.Record(Status, Schema.optional(Schema.Int)) }),
	waitsFor: [TaskCards],
	middleware: [Session, Membership],
}) {}

export const TaskCountsLive = TaskCounts.toLayer(
	Effect.gen(function* () {
		const store = yield* TaskCardStore
		return Effect.fn(function* (filter) {
			return { byStatus: yield* store.counts(filter) }
		})
	}),
)
