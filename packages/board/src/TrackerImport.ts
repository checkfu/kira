import { Schema } from "effect"
import type { Board } from "./Board.ts"
import { isRefused } from "./Refused.ts"
import type { Status } from "./Issues.ts"
import { person } from "./Values.ts"
import type { Actor, Priority } from "./Values.ts"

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
	parentId: Schema.NullOr(Schema.String),
	teamId: Schema.String,
})
export type TrackerIssue = typeof TrackerIssue.Type

export const TrackerComment = Schema.Struct({
	id: Schema.String,
	issueId: Schema.String,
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
	/** The issue it blocks, or the original. */
	to: Schema.String,
})
type TrackerRelation = typeof TrackerRelation.Type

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
	issueId: Schema.NullOr(Schema.String),
	/** The team it belongs to there, when it names one: a private team's stays out unless ticked in. */
	teamId: Schema.NullOr(Schema.String),
	/** The document it sits under there: it comes in under that one, which comes first. */
	parentId: Schema.optional(Schema.NullOr(Schema.String)),
})
export type TrackerDocument = typeof TrackerDocument.Type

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
})
export type TrackerChatMessage = typeof TrackerChatMessage.Type

/** The most text a doc holds: a longer document comes in cut off there. */
const DOC_TEXT = 512_000

/**
 * The kinds a source reads in pages, in the order the import runs them. Documents come last:
 * each sits on a project or an issue that the pages before it brought in.
 */
export const PAGED = [
	"projects",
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

/** What one page did: how many records came in, and how many were left out, by why. */
interface PageDone {
	readonly added: number
	readonly skipped: number
}

/** Writes each item on its own; a refusal skips that one only. */
/** A description with the initiatives it was part of named at its end. */
const withInitiatives = (description: string, initiatives: ReadonlyArray<string>) =>
	initiatives.length === 0
		? description
		: `${description.trimEnd()}${description.trim() === "" ? "" : "\n\n"}Initiative: ${initiatives.join(", ")}`

const each = <A>(items: ReadonlyArray<A>, write: (item: A) => boolean): PageDone => {
	let added = 0
	let skipped = 0
	for (const item of items) {
		try {
			if (write(item)) {
				added += 1
			}
		} catch (error) {
			if (!isRefused(error)) {
				throw error
			}
			skipped += 1
		}
	}
	return { added, skipped }
}

/**
 * Writes an import's pages to the board. Each record is written on its own:
 * one the board refuses is skipped and counted, and the rest go on.
 */
export const makeTrackerImport = (board: Board, importId: string) => {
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
		type: "project" | "issue" | "message" | "doc" | "channel",
		records: {
			readonly edit: (
				id: string,
				field: "archived",
				was: boolean,
				to: boolean,
				actor: Actor,
				key: string,
			) => unknown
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
		each(items, (project) => {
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
		each(items, (issue) => {
			if (left.has(issue.teamId)) {
				return false
			}
			const here = board.issues.get(idOf(issue.id))
			if (here !== undefined) {
				return restored("issue", board.issues, here, actorAt(issue.createdAt, issue.creatorId))
			}
			const parent =
				issue.parentId !== null && board.issues.get(idOf(issue.parentId)) !== undefined
					? idOf(issue.parentId)
					: null
			const project =
				issue.projectId !== null && board.projects.get(idOf(issue.projectId)) !== undefined
					? idOf(issue.projectId)
					: null
			const brought = {
				id: idOf(issue.id),
				title: titleOf(issue.title),
				description: issue.description.slice(0, 100_000),
				status: STATUS_OF.get(issue.group) ?? "backlog",
				priority: PRIORITY_OF.get(issue.priority) ?? "none",
				assignee: memberOf(issue.assigneeId),
				oldKey: issue.key,
				filedAt: issue.createdAt,
			}
			const filed = (under: string | null) =>
				board.issues.import(
					under === null ? { ...brought, project } : { ...brought, parent: under },
					actorAt(issue.createdAt, issue.creatorId),
					keyOf("issue", issue.id),
				).added
			if (parent === null) {
				return filed(null)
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
		each(items, (comment) => {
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
		each(items, (relation) => {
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
			return true
		})

	/**
	 * A project's document becomes a doc at the top that names the project; an issue's sits
	 * under its issue; one under another document sits under that doc; any other goes to the top
	 * with no project. One whose project or issue did
	 * not come in (a private team not ticked in) stays out with it, and so does one that names
	 * such a team itself.
	 */
	const documents = (items: ReadonlyArray<TrackerDocument>) =>
		each(items, (document) => {
			if (document.teamId !== null && left.has(document.teamId)) {
				return false
			}
			const id = idOf(document.id)
			const here = board.docs.get(id)
			if (here !== undefined) {
				return restored("doc", board.docs, here, actorAt(document.createdAt, document.creatorId))
			}
			const above =
				document.parentId === undefined || document.parentId === null
					? null
					: idOf(document.parentId)
			if (above !== null && board.docs.get(above) === undefined) {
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
					text: document.content.slice(0, DOC_TEXT),
					...(above !== null
						? { home: `doc:${above}` }
						: issue !== null
							? { home: `issue:${issue}` }
							: project !== null
								? { project }
								: {}),
				},
				actorAt(document.createdAt, document.creatorId),
				keyOf("document", document.id),
			)
			return true
		})

	/**
	 * A conversation becomes a channel; a private one not ticked in stays out. A name a live
	 * channel here already has gets " (imported)": the import never pours into a channel of
	 * someone's own.
	 */
	const channels = (items: ReadonlyArray<TrackerChannel>) =>
		each(items, (channel) => {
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
			const free = (title: string) => board.channels.named(title) === undefined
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
	const chatMessages = (items: ReadonlyArray<TrackerChatMessage>) =>
		each(items, (message) => {
			if (left.has(message.channelId)) {
				return false
			}
			const home = idOf(message.channelId)
			const body = message.body.trim()
			if (board.channels.get(home) === undefined || body === "") {
				return false
			}
			const here = board.messages.get(idOf(message.id))
			if (here !== undefined) {
				return restored(
					"message",
					board.messages,
					here,
					actorAt(message.createdAt, message.authorId),
				)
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
				case "projects":
					return projects(Schema.decodeUnknownSync(Schema.Array(TrackerProject))(items))
				case "issues":
					return issues(Schema.decodeUnknownSync(Schema.Array(TrackerIssue))(items))
				case "comments":
					return comments(Schema.decodeUnknownSync(Schema.Array(TrackerComment))(items))
				case "relations":
					return relations(Schema.decodeUnknownSync(Schema.Array(TrackerRelation))(items))
				case "documents":
					return documents(Schema.decodeUnknownSync(Schema.Array(TrackerDocument))(items))
				case "channels":
					return channels(Schema.decodeUnknownSync(Schema.Array(TrackerChannel))(items))
				case "messages":
					return chatMessages(Schema.decodeUnknownSync(Schema.Array(TrackerChatMessage))(items))
			}
		},
	}
}
