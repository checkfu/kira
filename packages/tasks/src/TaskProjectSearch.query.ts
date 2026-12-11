import * as Domain from "@alchemy.run/domain"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { Membership } from "@kira/core/Person/Membership.middleware"
import { Session } from "@kira/core/Session.middleware"
import { TaskCards, TaskCardStore } from "./TaskCards.projection.ts"
import { ProjectCards, ProjectCardStore } from "@kira/core/Project/ProjectCards.projection"
import { ProjectCard } from "@kira/core/Project/ProjectCard"

/** A project as a list shows it, with how far along it is. */
export const ProjectWithProgress = Schema.Struct({
	...ProjectCard.fields,
	progress: Schema.Struct({ done: Schema.Int, total: Schema.Int }),
})
export type ProjectWithProgress = typeof ProjectWithProgress.Type

/**
 * Projects, newest first, a page at a time, each with its progress worked out
 * from the tasks that point at it.
 */
export class TaskProjectSearch extends Domain.Query("TaskProjectSearch", {
	input: {
		/** Include archived projects. */
		archived: Schema.optional(Schema.Boolean),
	},
	success: ProjectWithProgress,
	paged: true,
	waitsFor: [ProjectCards, TaskCards],
	middleware: [Session, Membership],
}) {}

export const TaskProjectSearchLive = TaskProjectSearch.toLayer(
	Effect.gen(function* () {
		const projects = yield* ProjectCardStore
		const tasks = yield* TaskCardStore
		return Effect.fn(function* (filter, page) {
			const found = yield* projects.find(filter, page)
			const progress = yield* tasks.progress(found.entries.map((card) => card.id))
			return {
				entries: found.entries.map((card) => ({
					...card,
					progress: progress.get(card.id) ?? { done: 0, total: 0 },
				})),
				cursor: found.cursor,
			}
		})
	}),
	{ take: { default: 50, max: 200 } },
)
