import * as Domain from "@alchemy.run/domain"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { Membership } from "@kira/core/Person/Membership.middleware"
import { Session } from "@kira/core/Session.middleware"
import { IssueCards, IssueCardStore } from "./IssueCards.projection.ts"
import { IssueProjectCards, IssueProjectCardStore } from "./IssueProjectCards.projection.ts"
import { ProjectCard } from "./ProjectCard.ts"

/** A project as a list shows it, with how far along it is. */
export const ProjectWithProgress = Schema.Struct({
	...ProjectCard.fields,
	progress: Schema.Struct({ done: Schema.Int, total: Schema.Int }),
})
export type ProjectWithProgress = typeof ProjectWithProgress.Type

/**
 * Projects, newest first, a page at a time, each with its progress worked out
 * from the issues that point at it.
 */
export class IssueProjectSearch extends Domain.Query("IssueProjectSearch", {
	input: {
		/** Include archived projects. */
		archived: Schema.optional(Schema.Boolean),
	},
	success: ProjectWithProgress,
	paged: true,
	waitsFor: [IssueProjectCards, IssueCards],
	middleware: [Session, Membership],
}) {}

export const IssueProjectSearchLive = IssueProjectSearch.toLayer(
	Effect.gen(function* () {
		const projects = yield* IssueProjectCardStore
		const issues = yield* IssueCardStore
		return Effect.fn(function* (filter, page) {
			const found = yield* projects.find(filter, page)
			const progress = yield* issues.progress(found.entries.map((card) => card.id))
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
