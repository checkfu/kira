import { Schema } from "effect"
import type { Board } from "./Board.ts"
import { isRefused } from "./Refused.ts"
import type { Status } from "./Issues.ts"
import { LABEL_NAME_MOST, LABELS_ON_AN_ISSUE } from "./Labels.ts"
import type { LabelColor } from "./Labels.ts"
import { MILESTONE_NAME_MOST } from "./Milestones.ts"
import { Day, person } from "./Values.ts"
import type { Actor, Priority } from "./Values.ts"
import { Cells, NewField } from "./DataTables.ts"
import type { LeftBehind } from "./Imports.ts"

// What an import from another tracker brings, once its source has read it: people, teams,
// projects, issues, comments, relations and documents, each in the plain shape below. The
// source (on the server) reads pages; this writes each page through the import door.
// Every id here is made from the source's own, so a page sent twice, or a second import of
// the same source, adds nothing.

/** Someone in the source. */
export const TrackerPerson = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	email: Schema.NullOr(Schema.String),
})
export type TrackerPerson = typeof TrackerPerson.Type

/** A team in the source: a private one comes in only if ticked in. */
export const TrackerTeam = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	private: Schema.Boolean,
	/** Who is in it, by name, when the source says: shown beside the tick. */
	members: Schema.NullOr(Schema.Array(Schema.String)),
})
export type TrackerTeam = typeof TrackerTeam.Type

const TrackerProject = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	description: Schema.String,
	createdAt: Schema.Int,
	/** Who made it there: what they wrote is outside unless they are matched to a member. */
	creatorId: Schema.NullOr(Schema.String),
	leadId: Schema.NullOr(Schema.String),
	teamIds: Schema.optionalKey(Schema.Array(Schema.String)),
	/** The initiatives it was part of there: their names go at the end of its description. */
	initiatives: Schema.optionalKey(Schema.Array(Schema.String)),
})
type TrackerProject = typeof TrackerProject.Type

/** Where an issue stands, by its status's group in the source. */
const TrackerGroup = Schema.Literals([
	"triage",
	"backlog",
	"unstarted",
	"started",
	"completed",
	"canceled",
])

/** A record of the source named by an issue. */
const Named = Schema.Struct({ id: Schema.String, name: Schema.String })
type Named = typeof Named.Type

/** A label there, with its colour as six hex digits. */
export const TrackerLabel = Schema.Struct({
	...Named.fields,
	color: Schema.String,
	teamId: Schema.String,
})
export type TrackerLabel = typeof TrackerLabel.Type

/** A milestone there: it comes into the project the import was started into. */
export const TrackerMilestone = Schema.Struct({
	...Named.fields,
	due: Schema.NullOr(Day),
	createdAt: Schema.Int,
	teamId: Schema.String,
})
export type TrackerMilestone = typeof TrackerMilestone.Type

export const TrackerIssue = Schema.Struct({
	id: Schema.String,
	/** Its key there, such as ENG-12: still found by it here. */
	key: Schema.String,
	title: Schema.String,
	description: Schema.String,
	createdAt: Schema.Int,
	/** Who filed it there: its words are outside unless they are matched to a member. */
	creatorId: Schema.NullOr(Schema.String),
	group: TrackerGroup,
	/** 0 none, 1 urgent, 2 high, 3 medium, 4 low. */
	priority: Schema.Int,
	assigneeId: Schema.NullOr(Schema.String),
	projectId: Schema.NullOr(Schema.String),
	projectTeamIds: Schema.optionalKey(Schema.Array(Schema.String)),
	parentId: Schema.NullOr(Schema.String),
	parentTeamId: Schema.optionalKey(Schema.String),
	teamId: Schema.String,
	/** The labels it carries there: found here by id, or by name when one here had the name already. */
	labels: Schema.optionalKey(Schema.Array(Named)),
	/** The milestone it is in there, found here the same way in the issue's project. */
	milestone: Schema.optionalKey(Schema.NullOr(Named)),
	/** Who else was assigned there, by name: an issue here has one assignee, so these are written out. */
	alsoAssigned: Schema.optionalKey(Schema.Array(Schema.String)),
})
export type TrackerIssue = typeof TrackerIssue.Type

export const TrackerComment = Schema.Struct({
	id: Schema.String,
	issueId: Schema.String,
	teamId: Schema.optionalKey(Schema.String),
	body: Schema.String,
	authorId: Schema.NullOr(Schema.String),
	/** The writer's name there, for a writer the source did not list among its people. */
	authorName: Schema.optional(Schema.String),
	createdAt: Schema.Int,
	parentId: Schema.NullOr(Schema.String),
})
export type TrackerComment = typeof TrackerComment.Type

const TrackerRelation = Schema.Struct({
	id: Schema.String,
	kind: Schema.Literals(["blocks", "duplicate"]),
	/** The issue that blocks, or the duplicate. */
	from: Schema.String,
	fromTeamId: Schema.optionalKey(Schema.String),
	/** The issue it blocks, or the original. */
	to: Schema.String,
	toTeamId: Schema.optionalKey(Schema.String),
})
type TrackerRelation = typeof TrackerRelation.Type

/** A file the source holds the bytes of: already uploaded under this id, for the record it is on. */
const TrackerFile = Schema.Struct({ id: Schema.String, name: Schema.String })
type TrackerFile = typeof TrackerFile.Type

/** A page of writing in the source: a project's, an issue's, or nobody's. */
export const TrackerDocument = Schema.Struct({
	id: Schema.String,
	title: Schema.String,
	/** Its text, as markdown. */
	content: Schema.String,
	createdAt: Schema.Int,
	/** Who started it there: its words are outside unless they are matched to a member. */
	creatorId: Schema.NullOr(Schema.String),
	projectId: Schema.NullOr(Schema.String),
	projectTeamIds: Schema.optionalKey(Schema.Array(Schema.String)),
	issueId: Schema.NullOr(Schema.String),
	issueTeamId: Schema.optionalKey(Schema.String),
	/** The team it belongs to there, when it names one: a private team's stays out unless ticked in. */
	teamId: Schema.NullOr(Schema.String),
	/** The document it sits under there: it comes in under that one, which comes first. */
	parentId: Schema.optional(Schema.NullOr(Schema.String)),
	/**
	 * For a row's own page, the rows of a table there that it may be: more than one when they read
	 * the same. It comes in on the first of them with no page yet.
	 */
	rowIds: Schema.optionalKey(Schema.Array(Schema.String)),
	/** Whether the row is known for certain: then it goes on it beside the docs there already. */
	rowSure: Schema.optionalKey(Schema.Boolean),
	/** The pictures and files its text shows. */
	files: Schema.optionalKey(Schema.Array(TrackerFile)),
})
export type TrackerDocument = typeof TrackerDocument.Type

/** A table of rows there, at the top or in a document, which comes first. */
export const TrackerTable = Schema.TaggedStruct("Table", {
	id: Schema.String,
	title: Schema.String,
	documentId: Schema.NullOr(Schema.String),
	fields: Schema.Array(NewField),
	createdAt: Schema.Int,
})
export type TrackerTable = typeof TrackerTable.Type

/** A row of such a table. */
export const TrackerRow = Schema.TaggedStruct("Row", {
	id: Schema.String,
	tableId: Schema.String,
	/** what it is called there, to name it if it stays behind */
	name: Schema.String,
	cells: Cells,
	createdAt: Schema.Int,
})
export type TrackerRow = typeof TrackerRow.Type

/** What a source's documents come as: pages, and the tables among them with their rows. */
export const TrackerWritten = Schema.Union([TrackerTable, TrackerRow, TrackerDocument])
export type TrackerWritten = typeof TrackerWritten.Type

/** A conversation there, as a channel: a private one names itself as its team, to be ticked in. */
export const TrackerChannel = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	description: Schema.String,
	createdAt: Schema.Int,
	creatorId: Schema.NullOr(Schema.String),
	teamId: Schema.NullOr(Schema.String),
})
export type TrackerChannel = typeof TrackerChannel.Type

/** A message in a conversation there, and the emoji people put on it. */
export const TrackerChatMessage = Schema.Struct({
	id: Schema.String,
	channelId: Schema.String,
	/** the first message of its thread, for a reply */
	parentId: Schema.NullOr(Schema.String),
	/** Its words, as markdown. */
	body: Schema.String,
	authorId: Schema.NullOr(Schema.String),
	/** The writer's name there, for a writer the source did not list among its people. */
	authorName: Schema.optional(Schema.String),
	createdAt: Schema.Int,
	reactions: Schema.Array(
		Schema.Struct({ emoji: Schema.String, personIds: Schema.Array(Schema.String) }),
	),
	files: Schema.optionalKey(Schema.Array(TrackerFile)),
})
export type TrackerChatMessage = typeof TrackerChatMessage.Type

/**
 * The kinds a source reads in pages, in the order the import runs them. Documents come last:
 * each sits on a project or an issue that the pages before it brought in.
 */
export const PAGED = [
	"projects",
	// before the issues that name them
	"labels",
	"milestones",
	"issues",
	"comments",
	"relations",
	"documents",
	// a chat export's: appended, so a job kept from before goes on to read them
	"channels",
	"messages",
] as const
export type Paged = (typeof PAGED)[number]

const STATUS_OF: ReadonlyMap<typeof TrackerGroup.Type, Status> = new Map([
	["triage", "triage"],
	["backlog", "backlog"],
	["unstarted", "todo"],
	["started", "in_progress"],
	["completed", "done"],
	["canceled", "canceled"],
])
const PRIORITY_OF: ReadonlyMap<number, Priority> = new Map([
	[1, "urgent"],
	[2, "high"],
	[3, "medium"],
	[4, "low"],
])

/** A title as kira takes it: trimmed, never empty, at most 256 characters. */
const titleOf = (text: string) => text.trim().slice(0, 256) || "Untitled"

/** What one page did: how many records of each kind came in, and those the board refused, by why. */
interface PageDone {
	readonly counts: Readonly<Record<string, number>>
	readonly left: ReadonlyArray<LeftBehind>
}

/** A label's or a milestone's name as kira takes it: trimmed, and cut at the most it holds. */
const nameWithin = (name: string, most: number) => name.trim().slice(0, most).trim()

/** The label colour nearest to six hex digits, by hue; one with hardly any colour is gray. */
export const nearestColor = (hex: string): LabelColor => {
	const [r = 0, g = 0, b = 0] = [0, 2, 4].map((at) => Number.parseInt(hex.slice(at, at + 2), 16))
	const most = Math.max(r, g, b)
	const span = most - Math.min(r, g, b)
	if (!(span > 24)) {
		return "gray"
	}
	const turned =
		most === r ? ((g - b) / span + 6) % 6 : most === g ? (b - r) / span + 2 : (r - g) / span + 4
	const hue = turned * 60
	const [, color] = HUES.find(([until]) => hue < until) ?? [360, "red" as const]
	return color
}
/** Where each colour's hues end, in degrees; red begins again past the last. */
const HUES: ReadonlyArray<readonly [number, LabelColor]> = [
	[15, "red"],
	[42, "orange"],
	[70, "yellow"],
	[180, "green"],
	[225, "blue"],
	[255, "indigo"],
	[330, "purple"],
]

/** An issue's description with who else was assigned to it there named at its end. */
const withAssignees = (description: string, others: ReadonlyArray<string>) => {
	const line = others.length === 0 ? "" : `Also assigned there: ${others.join(", ")}`
	const words = description.slice(0, 100_000 - line.length - 2)
	return line === "" ? words : words.trim() === "" ? line : `${words.trimEnd()}\n\n${line}`
}

/** A description with the initiatives it was part of named at its end. */
const withInitiatives = (description: string, initiatives: ReadonlyArray<string>) =>
	initiatives.length === 0
		? description
		: `${description.trimEnd()}${description.trim() === "" ? "" : "\n\n"}Initiative: ${initiatives.join(", ")}`

/** Writes each item on its own; a refusal leaves that one only behind, by its name there. */
const each = <A>(
	kind: string,
	items: ReadonlyArray<A>,
	/** what names one: its title, its name or its words */
	named: { [K in keyof A]-?: A[K] extends string ? K : never }[keyof A],
	write: (item: A) => boolean,
): PageDone => {
	let added = 0
	const left: Array<LeftBehind> = []
	for (const item of items) {
		try {
			if (write(item)) {
				added += 1
			}
		} catch (error) {
			if (!isRefused(error)) {
				throw error
			}
			left.push({
				what: String(item[named]).trim().slice(0, 200) || "Untitled",
				why: error.message,
			})
		}
	}
	return { counts: { [kind]: added }, left }
}

/** What several pages did, as one. */
const together = (pages: ReadonlyArray<PageDone>): PageDone => {
	const counts: Record<string, number> = {}
	for (const [kind, added] of pages.flatMap((page) => Object.entries(page.counts))) {
		counts[kind] = (counts[kind] ?? 0) + added
	}
	return { counts, left: pages.flatMap((page) => page.left) }
}

/**
 * Writes an import's pages to the board. Each record is written on its own:
 * one the board refuses is left behind and named, and the rest go on.
 */
export const makeTrackerImport = (board: Board, importId: string, now: number) => {
	const running = board.imports.existing(importId)
	const source = running.source
	const idOf = (id: string) => `${source}:${id}`
	const keyOf = (kind: string, id: string) => `import:${importId}:${kind}:${id}`
	/**
	 * The importing person, through the import door, at the time a record was
	 * made there. What someone who isn't a member here wrote, or what has no
	 * known writer (null), is outside; a relation is no one's words (undefined).
	 */
	const actorAt = (at: number, writer?: string | null): Actor => ({
		...person(running.by, at),
		door: "import",
		...(writer !== undefined && memberOf(writer) === null ? { outside: true } : {}),
	})
	const offeredPeople = new Map(running.offered.people.map((person) => [person.id, person]))
	/** The teams that stay out: private there, and not ticked in. */
	const left = new Set(
		running.offered.private.map((part) => part.id).filter((id) => !running.ticked.includes(id)),
	)
	// A previous import may have brought in the same issues and projects with other teams ticked.
	const excluded = (team: string | undefined) => team !== undefined && left.has(team)
	const excludedProject = (teams: ReadonlyArray<string> | undefined) =>
		teams !== undefined && teams.length > 0 && teams.every(excluded)

	/** A member's address for someone matched to one; null for anyone else. */
	const memberOf = (personId: string | null) =>
		personId === null ? null : (running.people[personId] ?? null)

	/** Who wrote something: a member, or a contact made for them (outside). */
	const authorOf = (personId: string | null, at: number, named?: string): string => {
		const member = memberOf(personId)
		if (member !== null) {
			return member
		}
		const seen = personId === null ? undefined : offeredPeople.get(personId)
		return board.contacts.mirror(
			{
				source,
				sourceId: personId ?? "someone",
				name: seen?.name.trim() || named?.trim() || "Someone",
			},
			actorAt(at, personId),
			keyOf("contact", personId ?? "someone"),
		).id
	}

	/**
	 * A record here already is left as it is: it may have been edited here since. One an undo put
	 * away (an earlier import taken back) is brought back as it was left, and counted. One a person
	 * archived or deleted stays so.
	 */
	const restored = (
		type:
			| "project"
			| "issue"
			| "message"
			| "doc"
			| "channel"
			| "label"
			| "milestone"
			| "table"
			| "row"
			| "file",
		records: {
			readonly edit: (
				id: string,
				field: "archived",
				was: boolean,
				to: boolean,
				actor: Actor,
				key: string,
			) => void
		},
		here: { readonly id: string; readonly archived: boolean },
		actor: Actor,
	) => {
		if (!here.archived) {
			return false
		}
		const last = board.history(type, here.id).findLast((line) => line.field === "archived")
		if (last === undefined || last.undoes === null) {
			return false
		}
		records.edit(here.id, "archived", true, false, actor, keyOf(`${type}-back`, here.id))
		return true
	}

	const projects = (items: ReadonlyArray<TrackerProject>) =>
		each("projects", items, "name", (project) => {
			if (excludedProject(project.teamIds)) {
				return false
			}
			const here = board.projects.get(idOf(project.id))
			if (here !== undefined) {
				return restored(
					"project",
					board.projects,
					here,
					actorAt(project.createdAt, project.creatorId),
				)
			}
			board.projects.create(
				{
					id: idOf(project.id),
					title: titleOf(project.name),
					description: withInitiatives(project.description, project.initiatives ?? []).slice(
						0,
						100_000,
					),
					lead: memberOf(project.leadId),
				},
				actorAt(project.createdAt, project.creatorId),
				keyOf("project", project.id),
			)
			return true
		})

	/** The live project the import was started into, if one was named and still stands. */
	const into = (() => {
		const project = running.target === null ? undefined : board.projects.get(running.target)
		return project === undefined || project.archived ? null : project.id
	})()

	/** A label the source has: one here with its name serves, else it is made in the nearest colour. */
	const labels = (items: ReadonlyArray<TrackerLabel>) =>
		each("labels", items, "name", (label) => {
			if (left.has(label.teamId)) {
				return false
			}
			const actor = actorAt(running.startedAt, null)
			const here = board.labels.get(idOf(label.id))
			if (here !== undefined) {
				return restored("label", board.labels, here, actor)
			}
			const name = nameWithin(label.name, LABEL_NAME_MOST)
			if (board.labels.named(name) !== undefined) {
				return false
			}
			board.labels.create(
				{ id: idOf(label.id), name, color: nearestColor(label.color) },
				actor,
				keyOf("label", label.id),
			)
			return true
		})

	/** A milestone the source has, in the project imported into; with none, they stay behind. */
	const milestones = (items: ReadonlyArray<TrackerMilestone>) =>
		each("milestones", items, "name", (milestone) => {
			if (into === null || left.has(milestone.teamId)) {
				return false
			}
			const actor = actorAt(milestone.createdAt, null)
			const here = board.milestones.get(idOf(milestone.id))
			if (here !== undefined) {
				return restored("milestone", board.milestones, here, actor)
			}
			const name = nameWithin(milestone.name, MILESTONE_NAME_MOST)
			if (board.milestones.named(into, name) !== undefined) {
				return false
			}
			board.milestones.create(
				{ id: idOf(milestone.id), project: into, name, target: milestone.due },
				actor,
				keyOf("milestone", milestone.id),
			)
			return true
		})

	/** The live label here for one an issue carries there. */
	const labelHere = ({ id, name }: Named): string | undefined => {
		const mine = board.labels.get(idOf(id))
		return mine?.archived === false
			? mine.id
			: board.labels.named(nameWithin(name, LABEL_NAME_MOST))?.id
	}
	/** The live milestone here, in the project imported into, for the one an issue is in there. */
	const milestoneHere = ({ id, name }: Named): string | undefined => {
		const mine = board.milestones.get(idOf(id))
		return into === null
			? undefined
			: mine?.archived === false && mine.project === into
				? mine.id
				: board.milestones.named(into, nameWithin(name, MILESTONE_NAME_MOST))?.id
	}

	/** An issue that came in above where it was: linked to the parent it had there. */
	const movedUp = (issue: TrackerIssue, parent: string) => {
		board.links.link(
			{
				sourceType: "issue",
				source: idOf(issue.id),
				kind: "refs",
				targetType: "issue",
				target: parent,
			},
			actorAt(issue.createdAt),
			keyOf("moved", issue.id),
		)
	}

	const issues = (items: ReadonlyArray<TrackerIssue>) =>
		each("issues", items, "title", (issue) => {
			if (left.has(issue.teamId)) {
				return false
			}
			const here = board.issues.get(idOf(issue.id))
			if (here !== undefined) {
				return restored("issue", board.issues, here, actorAt(issue.createdAt, issue.creatorId))
			}
			const parent =
				issue.parentId !== null &&
				!excluded(issue.parentTeamId) &&
				board.issues.get(idOf(issue.parentId)) !== undefined
					? idOf(issue.parentId)
					: null
			const project =
				issue.projectId !== null &&
				!excludedProject(issue.projectTeamIds) &&
				board.projects.get(idOf(issue.projectId)) !== undefined
					? idOf(issue.projectId)
					: into
			const labelled = [
				...new Set((issue.labels ?? []).flatMap((label) => labelHere(label) ?? [])),
			].slice(0, LABELS_ON_AN_ISSUE)
			const brought = {
				id: idOf(issue.id),
				title: titleOf(issue.title),
				description: withAssignees(issue.description, issue.alsoAssigned ?? []),
				status: STATUS_OF.get(issue.group) ?? "backlog",
				priority: PRIORITY_OF.get(issue.priority) ?? "none",
				assignee: memberOf(issue.assigneeId),
				oldKey: issue.key,
				filedAt: issue.createdAt,
				...(labelled.length === 0 ? {} : { labels: labelled }),
			}
			const filed = (under: string | null) =>
				board.issues.import(
					under === null ? { ...brought, project } : { ...brought, parent: under },
					actorAt(issue.createdAt, issue.creatorId),
					keyOf("issue", issue.id),
				).added
			if (parent === null) {
				const added = filed(null)
				const milestone =
					issue.milestone === undefined || issue.milestone === null || project !== into
						? undefined
						: milestoneHere(issue.milestone)
				if (added && milestone !== undefined) {
					board.issues.edit(
						brought.id,
						"milestone",
						null,
						milestone,
						actorAt(issue.createdAt, issue.creatorId),
						keyOf("issue-milestone", issue.id),
					)
				}
				return added
			}
			// nested deeper than kira allows: it goes under its nearest ancestor that takes it, or
			// at the top, with a link to the parent it had there
			for (let under: string | null = parent; under !== null;) {
				try {
					const added = filed(under)
					if (under !== parent && added) {
						movedUp(issue, parent)
					}
					return added
				} catch (error) {
					if (!isRefused(error)) {
						throw error
					}
					under = board.issues.get(under)?.parent ?? null
				}
			}
			const added = filed(null)
			if (added) {
				movedUp(issue, parent)
			}
			return added
		})

	const comments = (items: ReadonlyArray<TrackerComment>) =>
		each("comments", items, "body", (comment) => {
			if (excluded(comment.teamId)) {
				return false
			}
			const home = idOf(comment.issueId)
			const body = comment.body.trim()
			if (board.issues.get(home) === undefined || body === "") {
				return false
			}
			const here = board.messages.get(idOf(comment.id))
			if (here !== undefined) {
				return restored(
					"message",
					board.messages,
					here,
					actorAt(comment.createdAt, comment.authorId),
				)
			}
			const parent = comment.parentId === null ? null : idOf(comment.parentId)
			return board.messages.import(
				{
					id: idOf(comment.id),
					homeType: "issue",
					home,
					parent,
					body,
					author: authorOf(comment.authorId, comment.createdAt, comment.authorName),
					postedAt: comment.createdAt,
				},
				actorAt(comment.createdAt, comment.authorId),
				keyOf("comment", comment.id),
			).added
		})

	const relations = (items: ReadonlyArray<TrackerRelation>) =>
		each("relations", items, "id", (relation) => {
			if (excluded(relation.fromTeamId) || excluded(relation.toTeamId)) {
				return false
			}
			const from = board.issues.get(idOf(relation.from))
			const to = board.issues.get(idOf(relation.to))
			if (from === undefined || to === undefined) {
				return false
			}
			if (relation.kind === "duplicate") {
				if (from.original !== null) {
					return false
				}
				board.issues.edit(
					from.id,
					"original",
					null,
					to.id,
					actorAt(from.createdAt),
					keyOf("relation", relation.id),
				)
				return true
			}
			const before = board.lastLine()
			board.links.link(
				{
					sourceType: "issue",
					source: from.id,
					kind: "blocks",
					targetType: "issue",
					target: to.id,
				},
				actorAt(Math.max(from.createdAt, to.createdAt)),
				keyOf("relation", relation.id),
			)
			return board.lastLine() !== before
		})

	/**
	 * A project's document becomes a doc at the top that names the project; an issue's sits
	 * under its issue; one under another document sits under that doc; any other goes to the top
	 * with no project. One whose project or issue did
	 * not come in (a private team not ticked in) stays out with it, and so does one that names
	 * such a team itself.
	 */
	const written = (document: TrackerDocument, extra: Array<PageDone>): boolean => {
		if (document.teamId !== null && left.has(document.teamId)) {
			return false
		}
		if (excluded(document.issueTeamId) || excludedProject(document.projectTeamIds)) {
			return false
		}
		const id = idOf(document.id)
		const here = board.docs.get(id)
		if (here !== undefined) {
			const back = restored(
				"doc",
				board.docs,
				here,
				actorAt(document.createdAt, document.creatorId),
			)
			if (back) {
				extra.push(attached("doc", id, document.files, document))
			}
			return back
		}
		const row = document.rowIds
			?.map(idOf)
			.find(
				(each) =>
					board.tables.row(each)?.archived === false &&
					(document.rowSure === true ||
						board.docs.list({ row: each, archived: true }).length === 0),
			)
		const parent = document.parentId ?? null
		const above = parent === null ? undefined : board.docs.get(idOf(parent))
		const missing = parent !== null && above === undefined
		// Workspace ZIPs have no private parts. Another source may have left a private parent out.
		if (missing && source !== "workspace") {
			return false
		}
		const issue = document.issueId === null ? null : idOf(document.issueId)
		const project = document.projectId === null ? null : idOf(document.projectId)
		if (issue !== null && board.issues.get(issue) === undefined) {
			return false
		}
		if (issue === null && project !== null && board.projects.get(project) === undefined) {
			return false
		}
		board.docs.create(
			{
				id,
				title: titleOf(document.title),
				text: document.content,
				...(row !== undefined
					? { home: `row:${row}` }
					: above !== undefined
						? { home: `doc:${above.id}` }
						: issue !== null
							? { home: `issue:${issue}` }
							: project !== null
								? { project }
								: {}),
			},
			actorAt(document.createdAt, document.creatorId),
			keyOf("document", document.id),
		)
		if (missing && row === undefined) {
			extra.push({
				counts: {},
				left: [
					{
						what: titleOf(document.title),
						why: "Imported at the top level because its parent could not be imported.",
					},
				],
			})
		}
		extra.push(attached("doc", id, document.files, document))
		return true
	}

	/** A table there becomes a table, in its document's doc or at the top, with its columns. */
	const table = (made: TrackerTable): boolean => {
		const id = idOf(made.id)
		const actor = actorAt(made.createdAt, null)
		const here = board.tables.get(id)
		if (here !== undefined) {
			return restored("table", board.tables, here, actor)
		}
		const doc = made.documentId === null ? undefined : board.docs.get(idOf(made.documentId))
		board.tables.create(
			{
				id,
				title: titleOf(made.title),
				...(doc === undefined || doc.archived || doc.hidden ? {} : { doc: doc.id }),
			},
			actor,
			keyOf("table", made.id),
			made.fields,
		)
		return true
	}

	const row = (made: TrackerRow): boolean => {
		const id = idOf(made.id)
		const actor = actorAt(made.createdAt, null)
		const here = board.tables.row(id)
		if (here !== undefined) {
			return restored("row", { edit: board.tables.editRow }, here, actor)
		}
		board.tables.addRow(
			{ id, table: idOf(made.tableId), cells: made.cells },
			actor,
			keyOf("row", made.id),
		)
		return true
	}

	/**
	 * The files a record of the source's shows, put on it here once it is here. One an undo of an
	 * earlier import put away comes back with it.
	 */
	const attached = (
		homeType: "doc" | "message",
		home: string,
		files: ReadonlyArray<TrackerFile> | undefined,
		on: { readonly createdAt: number; readonly creatorId: string | null },
	): PageDone =>
		each("files", files ?? [], "name", (file) => {
			const here = board.files.get(file.id)
			if (here === undefined || here.home === null) {
				// put there just now, by the person importing: when it was said there is not when it came
				board.files.attach(
					file.id,
					homeType,
					home,
					actorAt(now, on.creatorId),
					keyOf("file", file.id),
				)
				return true
			}
			return restored(
				"file",
				{ edit: (id, _field, was, to, actor, key) => board.files.edit(id, was, to, actor, key) },
				here,
				actorAt(on.createdAt, on.creatorId),
			)
		})

	const documents = (items: ReadonlyArray<TrackerWritten>) => {
		const extra: Array<PageDone> = []
		const pages = items.map((item) => {
			if (!("_tag" in item)) {
				return each("documents", [item], "title", (document) => written(document, extra))
			}
			return item._tag === "Table"
				? each("tables", [item], "title", table)
				: each("rows", [item], "name", row)
		})
		return together([{ counts: { documents: 0 }, left: [] }, ...pages, ...extra])
	}

	/**
	 * A conversation becomes a channel; a private one not ticked in stays out. A name a live
	 * channel here already has gets " (imported)": the import never pours into a channel of
	 * someone's own.
	 */
	const channels = (items: ReadonlyArray<TrackerChannel>) =>
		each("channels", items, "name", (channel) => {
			if (channel.teamId !== null && left.has(channel.teamId)) {
				return false
			}
			const id = idOf(channel.id)
			const here = board.channels.get(id)
			if (here !== undefined) {
				return restored(
					"channel",
					board.channels,
					here,
					actorAt(channel.createdAt, channel.creatorId),
				)
			}
			const name = titleOf(channel.name).slice(0, 80).trim() || "Untitled"
			const free = (title: string) => board.channels.named(`#${title}`) === undefined
			const imported = `${name.slice(0, 69).trim()} (imported)`
			const title = free(name)
				? name
				: free(imported)
					? imported
					: `${name.slice(0, 50).trim()} (imported ${channel.id.slice(-12)})`
			board.channels.create(
				{ id, title, description: channel.description.slice(0, 100_000) },
				actorAt(channel.createdAt, channel.creatorId),
				keyOf("channel", channel.id),
			)
			return true
		})

	/**
	 * A message comes into its channel, a reply under its thread's first message (on its own if
	 * that one stayed behind). Its words stay outside unless its writer is matched to a member, so
	 * a mention in them wakes nobody. The emoji members put on it come too; others' stay behind,
	 * as only a member's emoji is kept.
	 */
	const chatMessages = (items: ReadonlyArray<TrackerChatMessage>) => {
		const files: Array<PageDone> = []
		const said = each("messages", items, "body", (message) => {
			if (left.has(message.channelId)) {
				return false
			}
			const home = idOf(message.channelId)
			const body = message.body.trim()
			if (board.channels.get(home) === undefined || body === "") {
				return false
			}
			const here = board.messages.get(idOf(message.id))
			const on = { createdAt: message.createdAt, creatorId: message.authorId }
			if (here !== undefined) {
				const back = restored(
					"message",
					board.messages,
					here,
					actorAt(message.createdAt, message.authorId),
				)
				if (back) {
					files.push(attached("message", here.id, message.files, on))
				}
				return back
			}
			const above = message.parentId === null ? null : idOf(message.parentId)
			const parent = above !== null && board.messages.get(above)?.parent === null ? above : null
			const id = idOf(message.id)
			const added = board.messages.import(
				{
					id,
					homeType: "channel",
					home,
					parent,
					body,
					author: authorOf(message.authorId, message.createdAt, message.authorName),
					postedAt: message.createdAt,
				},
				actorAt(message.createdAt, message.authorId),
				keyOf("message", message.id),
			).added
			if (added) {
				files.push(attached("message", id, message.files, on))
				for (const reaction of message.reactions) {
					for (const personId of reaction.personIds) {
						const member = memberOf(personId)
						if (member !== null) {
							try {
								board.emoji.set(id, reaction.emoji, true, person(member, message.createdAt))
							} catch (error) {
								// an emoji refused (too many kinds on it) leaves the message as it came
								if (!isRefused(error)) {
									throw error
								}
							}
						}
					}
				}
			}
			return added
		})
		return together([said, ...files])
	}

	return {
		/** Offers the source's people and its private teams for the importing person's say. */
		offer: (people: ReadonlyArray<TrackerPerson>, teams: ReadonlyArray<TrackerTeam>) =>
			board.imports.offer(importId, {
				people: people.map(({ id, name, email }) => ({ id, name, email })),
				private: teams.flatMap((team) =>
					team.private ? [{ id: team.id, name: team.name, seenBy: team.members }] : [],
				),
			}),
		/** Writes one page of a kind. */
		page: (kind: Paged, items: ReadonlyArray<unknown>): PageDone => {
			switch (kind) {
				case "labels":
					return labels(Schema.decodeUnknownSync(Schema.Array(TrackerLabel))(items))
				case "milestones":
					return milestones(Schema.decodeUnknownSync(Schema.Array(TrackerMilestone))(items))
				case "projects":
					return projects(Schema.decodeUnknownSync(Schema.Array(TrackerProject))(items))
				case "issues":
					return issues(Schema.decodeUnknownSync(Schema.Array(TrackerIssue))(items))
				case "comments":
					return comments(Schema.decodeUnknownSync(Schema.Array(TrackerComment))(items))
				case "relations":
					return relations(Schema.decodeUnknownSync(Schema.Array(TrackerRelation))(items))
				case "documents":
					return documents(Schema.decodeUnknownSync(Schema.Array(TrackerWritten))(items))
				case "channels":
					return channels(Schema.decodeUnknownSync(Schema.Array(TrackerChannel))(items))
				case "messages":
					return chatMessages(Schema.decodeUnknownSync(Schema.Array(TrackerChatMessage))(items))
			}
		},
	}
}
