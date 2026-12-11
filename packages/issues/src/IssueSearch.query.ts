import * as Domain from "@alchemy.run/domain"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { Email } from "@kira/core/Email"
import { Membership } from "@kira/core/Person/Membership.middleware"
import { Session } from "@kira/core/Session.middleware"
import { Status } from "./Issue.values.ts"
import { IssueListed } from "./IssueCard.ts"
import { IssueCards, IssueCardStore } from "./IssueCards.projection.ts"
import { ProjectId } from "./Project.id.ts"

const Filter = {
	/** Any of these statuses. Leave it out for every status. */
	statuses: Schema.optional(Schema.Array(Status)),
	/** In this project, or null for issues in none. */
	project: Schema.optional(Schema.NullOr(ProjectId)),
	/** Assigned to this person, or null for issues nobody is assigned. */
	assignee: Schema.optional(Schema.NullOr(Email)),
	/** Include archived issues. */
	archived: Schema.optional(Schema.Boolean),
	/** The issue with this number. */
	number: Schema.optional(Schema.Int),
	/** These words, in any order, somewhere in the title or the key. */
	text: Schema.optional(Schema.String.check(Schema.isMaxLength(200))),
}

/**
 * Issues by their fields, a page at a time, each with its title opened. Every issue
 * is visible to every active person today; the check that the caller may see
 * each one comes with audiences (private teams).
 */
export class IssueSearch extends Domain.Query("IssueSearch", {
	input: {
		...Filter,
		/** `newest` (the default): by number, newest first. `board`: by status, then priority, then newest. */
		order: Schema.optional(Schema.Literals(["newest", "board"])),
	},
	success: IssueListed,
	paged: true,
	waitsFor: [IssueCards],
	middleware: [Session, Membership],
}) {}

export const IssueSearchLive = IssueSearch.toLayer(
	Effect.gen(function* () {
		const store = yield* IssueCardStore
		return Effect.fn(function* (filter, page) {
			return yield* store.find(filter, page)
		})
	}),
	{ take: { default: 50, max: 200 } },
)

/**
 * How many issues a filter finds, by status: what a list's group headers say
 * while only its first pages are loaded.
 */
export class IssueCounts extends Domain.Query("IssueCounts", {
	input: Filter,
	success: Schema.Struct({ byStatus: Schema.Record(Status, Schema.optional(Schema.Int)) }),
	waitsFor: [IssueCards],
	middleware: [Session, Membership],
}) {}

export const IssueCountsLive = IssueCounts.toLayer(
	Effect.gen(function* () {
		const store = yield* IssueCardStore
		return Effect.fn(function* (filter) {
			return { byStatus: yield* store.counts(filter) }
		})
	}),
)
