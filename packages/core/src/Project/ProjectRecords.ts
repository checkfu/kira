import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import type { PageRequest } from "../History/HistoryReader.ts"
import { timeCursor } from "../History/HistoryReader.ts"
import { matchesOwn } from "../Record/Record.ts"
import type {
	RecordFilter,
	RecordRow,
	RecordSort,
	RecordSource,
	StatusGroup,
} from "../Record/Record.ts"
import { Project } from "./Project.aggregate.ts"
import { ProjectId } from "./Project.id.ts"
import type { ProjectStatus } from "./Project.values.ts"
import type { ProjectListed } from "./ProjectCard.ts"
import { ProjectCardStore } from "./ProjectCards.projection.ts"

/** Each project status's group. */
export const PROJECT_STATUS_GROUPS: Readonly<Record<ProjectStatus, StatusGroup>> = {
	backlog: "backlog",
	planned: "unstarted",
	started: "started",
	paused: "started",
	completed: "completed",
	canceled: "canceled",
}

/** A project as any record: its lead is who it is assigned to; it is in no project. */
export const projectRow = (card: ProjectListed): RecordRow => ({
	id: card.id,
	type: "Project",
	title: card.titleText,
	stage: card.archived ? "archived" : "live",
	status: card.status,
	statusGroup: PROJECT_STATUS_GROUPS[card.status],
	assignee: card.lead,
	delegate: null,
	project: null,
	created: card.createdAt.epochMilliseconds,
	updated: card.updatedAt.epochMilliseconds,
	own: { priority: card.priority, lead: card.lead, start: card.start, target: card.target },
})

/** How many project cards are read at a time. A workspace has few projects, so a list reads them all. */
const PROJECT_PAGE = 200

const rowCursor = (row: RecordRow, sort: RecordSort) =>
	timeCursor(sort === "updated" ? row.updated : row.created, row.id)

const decodeProjectId = Schema.decodeOption(ProjectId)

/** Projects as records: their cards for lists, their state for the live card's body. */
export const ProjectRecords = Effect.gen(function* () {
	const store = yield* ProjectCardStore
	const projects = yield* Project
	/** Every project's row, archived too. */
	const all: Effect.Effect<ReadonlyArray<RecordRow>> = Effect.gen(function* () {
		const rows: Array<RecordRow> = []
		let after: string | undefined
		do {
			const page = yield* store.find({ archived: true }, { after, take: PROJECT_PAGE })
			rows.push(...page.entries.map(projectRow))
			after = page.cursor ?? undefined
		} while (after !== undefined)
		return rows
	})
	const found = (filter: RecordFilter) =>
		Effect.map(all, (rows) => rows.filter((row) => matchesOwn(row, filter)))
	const readMany = (ids: ReadonlyArray<string>) =>
		Effect.gen(function* () {
			const valid = ids.flatMap((id) => Option.toArray(decodeProjectId(id)))
			if (valid.length === 0) {
				return []
			}
			const page = yield* store.find(
				{ ids: valid, archived: true },
				{ after: undefined, take: valid.length },
			)
			return page.entries.map(projectRow)
		})
	return {
		type: "Project",
		sorts: ["newest", "updated"],
		read: (id) =>
			Effect.gen(function* () {
				const row = (yield* readMany([id]))[0]
				const stored = yield* store.read(ProjectId.make(id))
				if (row === undefined || Option.isNone(stored)) {
					return Option.none()
				}
				const state = yield* projects.get(ProjectId.make(id))
				return Option.some({
					row,
					version: stored.value.seq,
					body:
						state._tag === "Absent" || state._tag === "Purged"
							? null
							: { subject: id, box: state.description },
				})
			}),
		readMany,
		find: (filter: RecordFilter, sort: RecordSort, page: PageRequest) =>
			Effect.map(found(filter), (rows) => {
				const after = page.after
				const sorted = rows
					.filter((row) => after === undefined || rowCursor(row, sort) < after)
					.toSorted((a, b) => (rowCursor(a, sort) < rowCursor(b, sort) ? 1 : -1))
				const entries = sorted.slice(0, page.take)
				const last = entries.at(-1)
				return {
					entries,
					cursor: sorted.length > page.take && last !== undefined ? rowCursor(last, sort) : null,
				}
			}),
		count: (filter) => Effect.map(found(filter), (rows) => rows.length),
	} satisfies RecordSource
})
