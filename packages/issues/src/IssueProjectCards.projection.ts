import * as Domain from "@alchemy.run/domain"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import { IssueProject } from "./IssueProject.aggregate.ts"
import { IssueProjectCreated } from "./IssueProjectCreate.command.ts"
import {
	IssueProjectArchived,
	IssueProjectDescribed,
	IssueProjectLeadSet,
	IssueProjectPrioritySet,
	IssueProjectRenamed,
	IssueProjectRestored,
	IssueProjectStartSet,
	IssueProjectStatusSet,
	IssueProjectTargetSet,
} from "./IssueProjectEdit.command.ts"
import type { ProjectId } from "./Project.id.ts"
import type { ProjectCard } from "./ProjectCard.ts"
import { foldRow } from "./StoredRow.ts"
import type { StoredRow } from "./StoredRow.ts"
import { foldProjectCard } from "./ProjectCard.fold.ts"

/** The projection's version: see ISSUE_CARDS_VERSION. */
export const PROJECT_CARDS_VERSION = 0

/** A card as the store keeps it (see StoredRow). */
export type StoredProjectCard = StoredRow<ProjectCard>

/** A page of project cards, newest first. `cursor` is null on the last page. */
export interface ProjectCardPage {
	readonly entries: ReadonlyArray<ProjectCard>
	readonly cursor: string | null
}

/** Where project cards are kept for lists: D1 on Cloudflare, memory in stories. */
export class IssueProjectCardStore extends Context.Service<
	IssueProjectCardStore,
	{
		readonly read: (id: ProjectId) => Effect.Effect<Option.Option<StoredProjectCard>>
		readonly write: (row: StoredProjectCard) => Effect.Effect<void>
		readonly find: (
			filter: { readonly archived?: boolean | undefined },
			page: { readonly after: string | undefined; readonly take: number },
		) => Effect.Effect<ProjectCardPage>
	}
>()("Issues/IssueProjectCardStore") {}

/** Every project's card, kept in a store a query reads. */
export class IssueProjectCards extends Domain.Projection("IssueProjectCards", {
	from: [IssueProject],
	key: IssueProject,
	on: [
		IssueProjectCreated,
		IssueProjectRenamed,
		IssueProjectDescribed,
		IssueProjectStatusSet,
		IssueProjectPrioritySet,
		IssueProjectStartSet,
		IssueProjectTargetSet,
		IssueProjectLeadSet,
		IssueProjectArchived,
		IssueProjectRestored,
	],
}) {}

/** Folds each project's events into its card, as IssueCardsLive does for issues. */
export const IssueProjectCardsLive = IssueProjectCards.toLayer(
	Effect.gen(function* () {
		const store = yield* IssueProjectCardStore
		return Effect.fn(function* (batch) {
			const first = batch[0]
			if (first === undefined) {
				return
			}
			const id = first.key.id
			const before = Option.getOrUndefined(yield* store.read(id))
			let row = before
			for (const { event, envelope } of batch) {
				row = foldRow(row, PROJECT_CARDS_VERSION, envelope.seq, (card) =>
					foldProjectCard(card, id, event, envelope.at),
				)
			}
			if (row !== undefined && row !== before) {
				yield* store.write(row)
			}
		})
	}),
	{ version: PROJECT_CARDS_VERSION },
)

/**
 * The cursor of a project card: its creation time and id, so pages are cut on
 * a key that never changes and never repeats.
 */
export const projectCursorOf = (card: ProjectCard) =>
	`${String(card.createdAt.epochMilliseconds).padStart(15, "0")}:${card.id}`

/** The project cards a filter wants, newest first, from any list of cards. */
export const projectPageOf = (
	cards: Iterable<ProjectCard>,
	filter: { readonly archived?: boolean | undefined },
	page: { readonly after: string | undefined; readonly take: number },
): ProjectCardPage => {
	const found = [...cards]
		.filter((card) => filter.archived === true || !card.archived)
		.filter((card) => page.after === undefined || projectCursorOf(card) < page.after)
		.toSorted((a, b) => (projectCursorOf(a) < projectCursorOf(b) ? 1 : -1))
	const entries = found.slice(0, page.take)
	const last = entries.at(-1)
	return {
		entries,
		cursor: found.length > page.take && last !== undefined ? projectCursorOf(last) : null,
	}
}

/** The store in memory, for stories and local tools. */
export const IssueProjectCardStoreInMemory = Layer.sync(IssueProjectCardStore, () => {
	const rows = new Map<ProjectId, StoredProjectCard>()
	return {
		read: (id) => Effect.sync(() => Option.fromUndefinedOr(rows.get(id))),
		write: (row) =>
			Effect.sync(() => {
				rows.set(row.card.id, row)
			}),
		find: (filter, page) =>
			Effect.sync(() =>
				projectPageOf(
					[...rows.values()].map((row) => row.card),
					filter,
					page,
				),
			),
	}
})
