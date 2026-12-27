import { BotId } from "@kira/board/Bots"
import { EDITS_AT_ONCE } from "@kira/board/Api"
import type { Undone, UndoInside } from "@kira/board/Api"
import type { IssueField, IssueListed } from "@kira/board/Issues"
import type { Value } from "@kira/board/Sql"
import { Schema } from "effect"
import { Command } from "effect/ui"
import type { IssueChange } from "../Issue.ts"
import type { Project as ShownProject, ProjectChange } from "../Project.ts"
import type { Failure } from "./Client.ts"
import { EditIssue, EditIssues, EditProject } from "./Issues.ts"
import { SetIssueLabels } from "./Labels.ts"
import type { LabelColor } from "@kira/board/Labels"
import { UndoChange, UndoLastChange } from "./Undo.ts"
import { failureText } from "./Selectors.ts"

export const EditSettled = Schema.TaggedStruct("EditSettled", {
	request: Schema.String,
	reason: Schema.NullOr(Schema.String),
})

/** An issue archived, or refused: the page that archived it offers Undo, which needs the issue. */
export const ArchiveSettled = Schema.TaggedStruct("ArchiveSettled", {
	request: Schema.String,
	reason: Schema.NullOr(Schema.String),
	id: Schema.String,
	number: Schema.Int,
})

export const settled = (request: string) =>
	Command.match({
		onSuccess: () => EditSettled.make({ request, reason: null }),
		onFailure: (failure: typeof Failure.Type) =>
			EditSettled.make({ request, reason: failureText(failure) }),
	})

export const UndoSettled = Schema.TaggedStruct("UndoSettled", {
	reason: Schema.NullOr(Schema.String),
	/** a doc's blocks the undo left as they are, changed by someone since */
	left: Schema.optional(Schema.Int),
	/** the line the undo wrote, when the board named it: undoing it is the redo */
	line: Schema.optional(Schema.Int),
	/** what the undo put back, in words, when the board said */
	what: Schema.optional(Schema.String),
	/** the record the undo put back */
	record: Schema.optional(Schema.String),
})

const undone = Command.match({
	onSuccess: ({ left, line, record, what }: typeof Undone.Type) =>
		UndoSettled.make({
			reason: null,
			record,
			...(what === undefined ? {} : { what }),
			...(left === undefined ? {} : { left }),
			...(line === undefined ? {} : { line }),
		}),
	onFailure: (failure: typeof Failure.Type) => UndoSettled.make({ reason: failureText(failure) }),
})

/** Puts back one change from a record's activity; the page says how it went in a toast. */
export const undoChange = (seq: number) => UndoChange.make({ seq }).pipe(undone)

/** Ctrl+Z: puts back your own latest change; the page says how it went in a toast. */
export const undoLast = () => UndoLastChange.make({}).pipe(undone)

/** ⌘Z inside one thing, as a design: puts back your own latest change to it, never one made elsewhere. */
export const undoLastIn = (inside: typeof UndoInside.Type) =>
	UndoLastChange.make({ inside }).pipe(undone)

/** What an undo of a doc's line left alone, in words; nothing when it put everything back. */
export const leftWords = (left: number | undefined, part = "block") => {
	if (left === undefined || left === 0) {
		return null
	}
	return left === 1
		? `1 ${part} was changed since, and was left as it is.`
		: `${left} ${part}s were changed since, and were left as they are.`
}

/** What a done undo says: what it put back, then what it left alone; nothing when neither is known. */
const doneWords = (left?: number, part?: string, what?: string): string | null => {
	const words = [what === undefined ? null : `Put back ${what}.`, leftWords(left, part)].filter(
		(w): w is string => w !== null,
	)
	return words.length === 0 ? null : words.join(" ")
}

/** The toast after an undo: done (what it put back and left alone), or the board's reason it couldn't be. */
export const undoToast = (reason: string | null, left?: number, part?: string, what?: string) => {
	const description = reason ?? doneWords(left, part, what)
	return {
		id: "undo",
		title: reason === null ? "Undone" : "Couldn't undo",
		...(description === null ? {} : { description }),
		variant: reason === null ? ("success" as const) : ("danger" as const),
	}
}

/** The toast after a redo, as after an undo: done (and what it left alone), or why it couldn't be. */
export const redoToast = (reason: string | null, left?: number, part?: string, what?: string) => ({
	...undoToast(reason, left, part, what),
	title: reason === null ? "Redone" : "Couldn't redo",
})

/** ⌘⇧Z with nothing undone on this page to put back. */
export const NOTHING_TO_REDO = {
	id: "undo",
	title: "Nothing to redo",
	description: "Redo puts back what Undo took back on this page.",
	variant: "neutral" as const,
}

export const archiveIssue = (
	request: string,
	shown: { readonly id: string; readonly number: number },
) =>
	EditIssue.make({
		id: shown.id,
		number: shown.number,
		field: "archived",
		was: false,
		to: true,
	}).pipe(
		Command.match({
			onSuccess: () =>
				ArchiveSettled.make({ request, reason: null, id: shown.id, number: shown.number }),
			onFailure: (failure: typeof Failure.Type) =>
				ArchiveSettled.make({
					request,
					reason: failureText(failure),
					id: shown.id,
					number: shown.number,
				}),
		}),
	)

export const restoreIssue = (
	request: string,
	shown: { readonly id: string; readonly number: number },
) =>
	EditIssue.make({
		id: shown.id,
		number: shown.number,
		field: "archived",
		was: true,
		to: false,
	}).pipe(settled(request))

const ISSUE_FIELDS = [
	"title",
	"status",
	"priority",
	"project",
	"original",
	"parent",
	"assignee",
	"delegate",
	"due",
	"estimate",
	"milestone",
	"cycle",
] as const

const PROJECT_FIELDS = [
	"title",
	"status",
	"priority",
	"start",
	"target",
	"repo",
	"environment",
	"vaults",
	"session_hours",
	"merge_method",
	"lead",
	"members",
] as const

/**
 * The labels an issue carries, from the list the screen showed to the one the person chose; with a
 * name, a label of that name is made and put on with them.
 */
export const setIssueLabels = (
	request: string,
	shown: { readonly id: string; readonly number: number; readonly labels: ReadonlyArray<string> },
	to: ReadonlyArray<string>,
	make?: { readonly name: string; readonly color: LabelColor },
) =>
	SetIssueLabels.make({
		id: shown.id,
		number: shown.number,
		was: shown.labels,
		to,
		...(make === undefined ? {} : { make }),
	}).pipe(settled(request))

/** How each issue of a change to many at once ended, by its request; `archived` for an archive. */
export const manySettledFields = {
	settled: Schema.Array(
		Schema.Struct({ request: Schema.String, reason: Schema.NullOr(Schema.String) }),
	),
	archived: Schema.Boolean,
}
const ManySettled = Schema.TaggedStruct("ManySettled", manySettledFields)

/** One issue's part in a change to many at once: its request, and its field from what was shown. */
export interface ManyEdit {
	readonly request: string
	readonly id: string
	readonly number: number
	readonly field: typeof IssueField.Type
	readonly was: Value
	readonly to: Value
}

/** The same kind of change to many issues, as one ask: `archived` when it archives them. */
const editIssues = (edits: ReadonlyArray<ManyEdit>, archived: boolean) =>
	EditIssues.make({
		edits: edits.map(({ id, number, field, was, to }) => ({ id, number, field, was, to })),
	}).pipe(
		Command.match({
			onSuccess: (answers) =>
				ManySettled.make({
					settled: edits.map(({ request }, at) => ({
						request,
						reason: answers[at]?.reason ?? null,
					})),
					archived,
				}),
			onFailure: (failure: typeof Failure.Type) =>
				ManySettled.make({
					settled: edits.map(({ request }) => ({ request, reason: failureText(failure) })),
					archived,
				}),
		}),
	)

/** A change to many issues, as few asks as the board takes them in. */
export const together = (edits: ReadonlyArray<ManyEdit>, archived: boolean) =>
	Array.from({ length: Math.ceil(edits.length / EDITS_AT_ONCE) }, (_, at) => {
		const some = edits.slice(at * EDITS_AT_ONCE, (at + 1) * EDITS_AT_ONCE)
		return { requests: some.map(({ request }) => request), run: editIssues(some, archived) }
	})

/** The field a change to an issue names first, and what it sets it to. */
export const fieldOf = (change: Omit<IssueChange, "description">) => {
	// One field at a time: the first the change names. Clearing the assignee names none.
	const field = ISSUE_FIELDS.find((name) => change[name] !== undefined) ?? "assignee"
	return { field, to: change[field] ?? null }
}

/** One field of an issue, from what the screen showed to what the person chose. */
export const editIssue = (
	request: string,
	shown: Omit<IssueListed, "projectTitle" | "subIssues" | "subIssuesDone">,
	change: Omit<IssueChange, "description">,
) => {
	const { field, to } = fieldOf(change)
	return EditIssue.make({ id: shown.id, number: shown.number, field, was: shown[field], to }).pipe(
		settled(request),
	)
}

export const archiveProject = (request: string, id: string) =>
	EditProject.make({ id, field: "archived", was: false, to: true }).pipe(settled(request))

export const restoreProject = (request: string, id: string) =>
	EditProject.make({ id, field: "archived", was: true, to: false }).pipe(settled(request))

export const editProjectDay = (
	{ id, start, target }: Pick<ShownProject, "id" | "start" | "target">,
	field: "start" | "target",
	to: ShownProject["start"],
) => EditProject.make({ id, field, was: { start, target }, to })

/** One field of a project, from what the screen showed to what the person chose. */
export const editProject = (
	request: string,
	shown: Omit<ShownProject, "issues" | "done">,
	change: Omit<ProjectChange, "description">,
) => {
	const field = PROJECT_FIELDS.find((name) => change[name] !== undefined) ?? "lead"
	if (field === "start" || field === "target") {
		return editProjectDay(shown, field, change[field] ?? null).pipe(settled(request))
	}
	const to = change[field] ?? null
	// one an older server does not send is not set
	return EditProject.make({ id: shown.id, field, was: shown[field] ?? null, to }).pipe(
		settled(request),
	)
}

export { BotId }
/**
 * Ends a command as one message that carries why it failed, in the board's
 * own words, or null when it didn't: `.pipe(settledAs((reason) => Saved({ reason })))`.
 */
export const settledAs = <M>(to: (reason: string | null) => M) =>
	Command.match({
		onSuccess: () => to(null),
		onFailure: (failure: typeof Failure.Type) => to(failureText(failure)),
	})

/**
 * The name of an edit made on a page of one record. A list names each edit
 * so its answer marks the right row; a record's own page has no row to mark,
 * so its edits share this one.
 */
export const ON_ITS_PAGE = "page"
