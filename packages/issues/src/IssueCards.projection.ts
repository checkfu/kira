import * as Domain from "@alchemy.run/domain"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import type { Email } from "@kira/core/Email"
import { IssueArchived, IssueRestored } from "./IssueArchive.command.ts"
import { IssueAssigned } from "./IssueAssign.command.ts"
import { Issue } from "./Issue.aggregate.ts"
import type { IssueId } from "./Issue.id.ts"
import type { Status } from "./Issue.values.ts"
import type { IssueCard } from "./IssueCard.ts"
import { foldRow } from "./StoredRow.ts"
import type { StoredRow } from "./StoredRow.ts"
import { foldCard } from "./IssueCard.fold.ts"
import { IssueDescribed } from "./IssueDescribe.command.ts"
import { IssueFiled } from "./IssueFile.command.ts"
import { IssueRenamed } from "./IssueRename.command.ts"
import { IssueProjectSet } from "./IssueSetProject.command.ts"
import { IssuePrioritySet } from "./IssueSetPriority.command.ts"
import { IssueStatusSet } from "./IssueSetStatus.command.ts"
import type { ProjectId } from "./Project.id.ts"

/**
 * The projection's version. Bump it (and the projection's `version`) when the
 * fold or the row changes: the replay then writes over every row, and the old
 * rows keep answering until it does.
 */
export const ISSUE_CARDS_VERSION = 0

/** A card as the store keeps it (see StoredRow). */
export type StoredCard = StoredRow<IssueCard>

/** Which cards a list wants. Leaving a field out means any. */
export interface IssueCardFilter {
	readonly statuses?: ReadonlyArray<Status> | undefined
	/** A project, or null for issues in none. */
	readonly project?: ProjectId | null | undefined
	/** A person, or null for issues nobody is assigned. */
	readonly assignee?: Email | null | undefined
	/** Include archived issues. */
	readonly archived?: boolean | undefined
	readonly number?: number | undefined
}

/** A page of cards, newest number first. `cursor` is null on the last page. */
export interface CardPage {
	readonly entries: ReadonlyArray<IssueCard>
	readonly cursor: string | null
}

/** How far a project is: done issues out of those that count. */
export interface Progress {
	readonly done: number
	readonly total: number
}

/** Issues that never count toward a project's progress. */
export const LEFT_OUT_OF_PROGRESS: ReadonlyArray<Status> = ["canceled", "duplicate"]
/** Issues that count as done. */
export const DONE: ReadonlyArray<Status> = ["done"]

/** Where issue cards are kept for lists: D1 on Cloudflare, memory in stories. */
export class IssueCardStore extends Context.Service<
	IssueCardStore,
	{
		readonly read: (id: IssueId) => Effect.Effect<Option.Option<StoredCard>>
		readonly write: (row: StoredCard) => Effect.Effect<void>
		readonly find: (
			filter: IssueCardFilter,
			page: { readonly after: string | undefined; readonly take: number },
		) => Effect.Effect<CardPage>
		readonly progress: (
			projects: ReadonlyArray<ProjectId>,
		) => Effect.Effect<ReadonlyMap<ProjectId, Progress>>
	}
>()("Issues/IssueCardStore") {}

/** Every issue's card, kept in a store a query reads. */
export class IssueCards extends Domain.Projection("IssueCards", {
	from: [Issue],
	key: Issue,
	on: [
		IssueFiled,
		IssueRenamed,
		IssueDescribed,
		IssueStatusSet,
		IssuePrioritySet,
		IssueAssigned,
		IssueProjectSet,
		IssueArchived,
		IssueRestored,
	],
}) {}

/** Folds each issue's events into its card, through foldRow. */
export const IssueCardsLive = IssueCards.toLayer(
	Effect.gen(function* () {
		const store = yield* IssueCardStore
		return Effect.fn(function* (batch) {
			const first = batch[0]
			if (first === undefined) {
				return
			}
			const id = first.key.id
			const before = Option.getOrUndefined(yield* store.read(id))
			let row = before
			for (const { event, envelope } of batch) {
				row = foldRow(row, ISSUE_CARDS_VERSION, envelope.seq, (card) =>
					foldCard(card, id, event, envelope.at),
				)
			}
			if (row !== undefined && row !== before) {
				yield* store.write(row)
			}
		})
	}),
	{ version: ISSUE_CARDS_VERSION },
)

const matches = (card: IssueCard, filter: IssueCardFilter) =>
	(filter.archived === true || !card.archived) &&
	(filter.statuses === undefined || filter.statuses.includes(card.status)) &&
	(filter.project === undefined || card.project === filter.project) &&
	(filter.assignee === undefined || card.assignee === filter.assignee) &&
	(filter.number === undefined || card.number === filter.number)

/** The cards a filter wants, newest number first, from any list of cards. */
export const pageOf = (
	cards: Iterable<IssueCard>,
	filter: IssueCardFilter,
	page: { readonly after: string | undefined; readonly take: number },
): CardPage => {
	const below = page.after === undefined ? Number.POSITIVE_INFINITY : Number(page.after)
	const found = [...cards]
		.filter((card) => card.number < below && matches(card, filter))
		.toSorted((a, b) => b.number - a.number)
	const entries = found.slice(0, page.take)
	const last = entries.at(-1)
	return {
		entries,
		cursor: found.length > page.take && last !== undefined ? String(last.number) : null,
	}
}

/** How far each project is, from any list of cards. */
export const progressOf = (
	cards: Iterable<IssueCard>,
	projects: ReadonlyArray<ProjectId>,
): ReadonlyMap<ProjectId, Progress> => {
	const counts = new Map<ProjectId, { done: number; total: number }>(
		projects.map((project) => [project, { done: 0, total: 0 }]),
	)
	for (const card of cards) {
		const count = card.project === null ? undefined : counts.get(card.project)
		if (count === undefined || card.archived || LEFT_OUT_OF_PROGRESS.includes(card.status)) {
			continue
		}
		count.total += 1
		if (DONE.includes(card.status)) {
			count.done += 1
		}
	}
	return counts
}

/** The store in memory, for stories and local tools. */
export const IssueCardStoreInMemory = Layer.sync(IssueCardStore, () => {
	const rows = new Map<IssueId, StoredCard>()
	const cards = () => [...rows.values()].map((row) => row.card)
	return {
		read: (id) => Effect.sync(() => Option.fromUndefinedOr(rows.get(id))),
		write: (row) =>
			Effect.sync(() => {
				rows.set(row.card.id, row)
			}),
		find: (filter, page) => Effect.sync(() => pageOf(cards(), filter, page)),
		progress: (projects) => Effect.sync(() => progressOf(cards(), projects)),
	}
})
