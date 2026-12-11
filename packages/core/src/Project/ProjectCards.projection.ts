import * as Domain from "@alchemy.run/domain"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { Project } from "./Project.aggregate.ts"
import { ProjectCreated } from "./ProjectCreate.command.ts"
import {
	ProjectArchived,
	ProjectDescribed,
	ProjectLeadSet,
	ProjectPrioritySet,
	ProjectPurged,
	ProjectRenamed,
	ProjectRestored,
	ProjectStartSet,
	ProjectStatusSet,
	ProjectTargetSet,
} from "./ProjectEdit.command.ts"
import type { ProjectId } from "./Project.id.ts"
import { sameName } from "./ProjectCard.ts"
import type { ProjectCard, ProjectFilter, ProjectListed } from "./ProjectCard.ts"
import { foldRow } from "../StoredRow.ts"
import type { StoredRow } from "../StoredRow.ts"
import { foldProjectCard } from "./ProjectCard.fold.ts"

/** The projection's version: see TASK_CARDS_VERSION. */
export const PROJECT_CARDS_VERSION = 0

/** A card as the store keeps it (see StoredRow). */
export type StoredProjectCard = StoredRow<ProjectCard>

/** A page of project cards, newest first. `cursor` is null on the last page. */
export interface ProjectCardPage {
	readonly entries: ReadonlyArray<ProjectListed>
	readonly cursor: string | null
}

/** Where project cards are kept for lists: D1 on Cloudflare, memory in stories. */
export class ProjectCardStore extends Context.Service<
	ProjectCardStore,
	{
		readonly read: (id: ProjectId) => Effect.Effect<Option.Option<StoredProjectCard>>
		readonly write: (row: StoredProjectCard) => Effect.Effect<void>
		/** Take a purged project's card out: nothing of it is listed again. */
		readonly remove: (id: ProjectId) => Effect.Effect<void>
		readonly find: (
			filter: ProjectFilter,
			page: { readonly after: string | undefined; readonly take: number },
		) => Effect.Effect<ProjectCardPage>
	}
>()("Tasks/ProjectCardStore") {}

/** Every project's card, kept in a store a query reads. */
export class ProjectCards extends Domain.Projection("ProjectCards", {
	from: [Project],
	key: Project,
	on: [
		ProjectCreated,
		ProjectRenamed,
		ProjectDescribed,
		ProjectStatusSet,
		ProjectPrioritySet,
		ProjectStartSet,
		ProjectTargetSet,
		ProjectLeadSet,
		ProjectArchived,
		ProjectRestored,
		ProjectPurged,
	],
}) {}

/** Folds each project's events into its card, as TaskCardsLive does for tasks. */
export const ProjectCardsLive = ProjectCards.toLayer(
	Effect.gen(function* () {
		const store = yield* ProjectCardStore
		return Effect.fn(function* (batch) {
			const first = batch[0]
			if (first === undefined) {
				return
			}
			const id = first.key.id
			const before = Option.getOrUndefined(yield* store.read(id))
			let row = before
			for (const { event, envelope } of batch) {
				if (event._tag === "ProjectPurged") {
					// Nothing follows a purge: the card goes, and nothing of the project is listed again.
					return yield* store.remove(id)
				}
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
	cards: Iterable<ProjectListed>,
	filter: ProjectFilter,
	page: { readonly after: string | undefined; readonly take: number },
): ProjectCardPage => {
	const { name, text, ids } = filter
	const words =
		text === undefined
			? []
			: sameName(text)
					.split(/\s+/u)
					.filter((word) => word !== "")
	const found = [...cards]
		.filter((card) => filter.archived === true || !card.archived)
		.filter(
			(card) =>
				name === undefined || card.id === name || sameName(card.titleText) === sameName(name),
		)
		.filter((card) => words.every((word) => card.titleText.toLowerCase().includes(word)))
		.filter((card) => ids === undefined || ids.includes(card.id))
		.filter((card) => page.after === undefined || projectCursorOf(card) < page.after)
		.toSorted((a, b) => (projectCursorOf(a) < projectCursorOf(b) ? 1 : -1))
	const entries = found.slice(0, page.take)
	const last = entries.at(-1)
	return {
		entries,
		cursor: found.length > page.take && last !== undefined ? projectCursorOf(last) : null,
	}
}

const AnyText = Domain.Sealed(Schema.String)

/**
 * The store in memory, for stories and local tools. Names are opened through
 * the vault the stories run with; without one they read as empty.
 */
export const ProjectCardStoreInMemory = Layer.effect(
	ProjectCardStore,
	Effect.gen(function* () {
		const vault = yield* Effect.serviceOption(Domain.Vault)
		const nameOf = (card: ProjectCard) =>
			Option.match(vault, {
				onNone: () => Effect.succeed(""),
				onSome: (open) =>
					open.open(AnyText, card.title).pipe(
						Effect.map(Option.getOrElse(() => "")),
						Effect.orElseSucceed(() => ""),
					),
			})
		const rows = new Map<ProjectId, StoredProjectCard>()
		const listed = Effect.suspend(() =>
			Effect.forEach([...rows.values()], ({ card }) =>
				nameOf(card).pipe(Effect.map((titleText) => ({ ...card, titleText }))),
			),
		)
		return {
			read: (id) => Effect.sync(() => Option.fromUndefinedOr(rows.get(id))),
			write: (row) =>
				Effect.sync(() => {
					rows.set(row.card.id, row)
				}),
			remove: (id) =>
				Effect.sync(() => {
					rows.delete(id)
				}),
			find: (filter, page) => Effect.map(listed, (found) => projectPageOf(found, filter, page)),
		}
	}),
)
