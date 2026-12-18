import { ATTACHED_MOST, boundedItems, nameOf, namedIn } from "./Attached.ts"
import type { AttachedItem, Named, Reading } from "./Attached.ts"
import type { Board } from "./Board.ts"
import { makeDoor } from "./Door.ts"
import type { DocInFull, IssueInFull } from "./DoorSchemasReads.ts"

import { isRefused, refusal } from "./Refused.ts"
import { person } from "./Values.ts"

type IssueFull = typeof IssueInFull.Type

// Reads what a message names, as its sender may: through the door, which is how an agent reads the
// board and which answers a person the same. A thing kira cannot read (missing, or put away) is
// said by its name, so the message is not sent without it.

/** What a message names that was read, and what could not be: the words say which and why. */
export type AttachedRead =
	| { readonly _tag: "Nothing" }
	| { readonly _tag: "Read"; readonly items: ReadonlyArray<AttachedItem> }
	| { readonly _tag: "Refused"; readonly why: string }

const day = (at: string) => at.slice(0, 10)

/** The thread's newest words that fit, oldest first, each with who said it and when. */
const threadLines = (
	thread: ReadonlyArray<{
		readonly by: string
		readonly body: string | null
		readonly at: string
		readonly outside?: boolean | undefined
	}>,
): string => {
	const lines = thread.flatMap((message) =>
		message.body === null
			? []
			: [
					`${message.by} (${day(message.at)})${message.outside === true ? " [written by an agent kira does not trust]" : ""}: ${message.body}`,
				],
	)
	return lines.length === 0 ? "" : `\n\nThread:\n${lines.join("\n")}`
}

const outsideNote = (outside: ReadonlyArray<string> | undefined): string =>
	outside === undefined || outside.length === 0
		? ""
		: `\nWritten by an agent kira does not trust: ${outside.join(", ")}.`

/** An issue as the agent reads it: what the issue says, then what was said about it. */
const issueText = (issue: IssueFull): AttachedItem => {
	const facts = [
		`Status: ${issue.status}`,
		`Priority: ${issue.priority}`,
		...(issue.assignee === null ? [] : [`Assignee: ${issue.assignee}`]),
		...(issue.project === null ? [] : [`Project: ${issue.project}`]),
		...(issue.labels.length === 0 ? [] : [`Labels: ${issue.labels.join(", ")}`]),
	].join(". ")
	return {
		name: issue.key,
		title: issue.title,
		text: `${issue.key}: ${issue.title}\n${facts}.${outsideNote(issue.outside)}\n\n${issue.description}${threadLines(issue.thread)}`,
	}
}

/** A doc, a design or a whiteboard as the agent reads it: its words, or a design's outline of layers. */
export const docText = (doc: DocInFull): AttachedItem => {
	const body =
		doc.kind === "design"
			? (doc.pages ?? []).map((page) => `Page ${page.name}:\n${page.outline ?? ""}`).join("\n\n")
			: doc.kind === "whiteboard"
				? `A whiteboard of ${(doc.shapes ?? []).length + (doc.moreShapes ?? 0)} shapes.`
				: doc.markdown
	return {
		name: doc.id,
		title: doc.title,
		text: `${doc.kind === "doc" ? "Doc" : doc.kind === "design" ? "Design" : "Whiteboard"} ${doc.id}: ${doc.title}${outsideNote(doc.outside)}\n\n${body}${threadLines(doc.thread)}`,
	}
}

/**
 * What the words of a message name, read for the person who sent it. Left alone where they name
 * nothing; refused, in words that say which, where one is missing or put away or too many are named.
 */
export const attachedFor = (
	board: Board,
	email: string,
	at: number,
	text: string,
	hosts: ReadonlyArray<string>,
): AttachedRead => {
	const reading: Reading = { isPrefix: (letters) => board.prefixes.has(letters), hosts }
	const named = namedIn(text, reading)
	if (named.length === 0) {
		return { _tag: "Nothing" }
	}
	if (named.length > ATTACHED_MOST) {
		return {
			_tag: "Refused",
			why: `A message can bring ${ATTACHED_MOST} things from kira with it, and this one names ${named.length}. Send it in parts.`,
		}
	}
	const door = makeDoor(board)
	const call = {
		actor: person(email, at, "screen"),
		link: (path: string) => path,
		newId: () => "attached",
	}
	const items: Array<AttachedItem> = []
	for (const one of named) {
		const read = readOne(door, call, one)
		if (typeof read === "string") {
			return { _tag: "Refused", why: read }
		}
		items.push(read)
	}
	return { _tag: "Read", items: boundedItems(items) }
}

/** One thing, or the words for why it could not be read. */
const readOne = (
	door: ReturnType<typeof makeDoor>,
	call: Parameters<ReturnType<typeof makeDoor>["get"]>[1],
	named: Named,
): AttachedItem | string => {
	try {
		if (named.kind === "issue") {
			const { issue } = door.get({ issue: named.key }, call)
			if (issue === undefined) {
				return `${nameOf(named)} isn't here, so kira can't attach it. Nothing was sent.`
			}
			return issue.archived
				? `${nameOf(named)} is archived, so kira can't attach it. Restore it, or leave it out. Nothing was sent.`
				: issueText(issue)
		}
		const { doc } = door.get({ doc: named.id }, call)
		if (doc === undefined) {
			return `${nameOf(named)} isn't here, so kira can't attach it. Nothing was sent.`
		}
		return doc.archived
			? `${doc.title} is archived, so kira can't attach it. Restore it, or leave it out. Nothing was sent.`
			: docText(doc)
	} catch (error) {
		if (isRefused(error)) {
			return `${nameOf(named)} isn't here, so kira can't attach it. Check the name, or leave it out. Nothing was sent.`
		}
		throw error
	}
}

/** What the words of a start name, read for its person; a refusal in the words that say what could not be, or no items. */
export const attachedOrRefuse = (
	board: Board,
	email: string,
	at: number,
	text: string,
	hosts: ReadonlyArray<string>,
): ReadonlyArray<AttachedItem> => {
	const read = attachedFor(board, email, at, text, hosts)
	if (read._tag === "Refused") {
		throw refusal("BadInput", read.why)
	}
	return read._tag === "Read" ? read.items : []
}
