import { Effect, Schema } from "effect"
import type { Links } from "./Links.ts"
import type { Milestones } from "./Milestones.ts"
import type { Records } from "./Records.ts"
import type { Suggestions } from "./Suggestions.ts"
import { ChangeOffered } from "./Values.ts"
import type { Change } from "./Values.ts"

// What happened to an issue, a project or a doc, as its page lists it: its own lines of history and
// those of what hangs on it, in the order they were made. A history is kept for good, so a page reads
// it a page at a time, the newest first, and a line in a list leaves out most of a long text: a page
// costs the same however much was ever done.

/** How many lines of what happened one answer holds. */
export const LINES_A_PAGE = 50

/** The longest text a listed line holds of what a field was, or is. */
const TEXT_LISTED = 2000

/** A line of history as a list shows it. */
export const ChangeListed = Schema.Struct({
	...ChangeOffered.fields,
	/** a text in `was` or `now` was too long to list: what is there is its beginning */
	cut: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
	/** a milestone's line: what it was called then, which only its earlier lines say */
	called: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
})
export type ChangeListed = typeof ChangeListed.Type

/** One page of what happened: its lines, oldest first, and where the page before it ends. */
export interface ActivityPage {
	readonly history: ReadonlyArray<ChangeListed>
	/** the lines before this one are left to read; null when these are the first there are */
	readonly earlier: number | null
}

type Subject = "issue" | "project" | "doc"

const Named = Schema.Struct({ name: Schema.String })

const Texts = Schema.Array(Schema.Json)

/** A value with each text in it no longer than a list shows. */
const listed = (value: Schema.Json): Schema.Json => {
	if (typeof value === "string") {
		return value.slice(0, TEXT_LISTED)
	}
	if (Schema.is(Texts)(value)) {
		return value.map(listed)
	}
	return typeof value === "object" && value !== null
		? Object.fromEntries(Object.entries(value).map(([key, one]) => [key, listed(one)]))
		: value
}

/**
 * What an import brought in shows as one line: the first it wrote of the
 * record, and none of the rest. What anyone did after stays as it was.
 */
const collapseImports = <A extends { readonly door: string }>(lines: ReadonlyArray<A>) => {
	let imported = false
	return lines.filter((line) => {
		if (line.door !== "import") {
			return true
		}
		const first = !imported
		imported = true
		return first
	})
}

/** The name a milestone's line gives it: what it was made with, or renamed to. */
const nameGiven = (line: Pick<Change, "field" | "now">): string | null => {
	if (line.field === "name") {
		return typeof line.now === "string" ? line.now : null
	}
	return line.field === "created" && Schema.is(Named)(line.now) ? line.now.name : null
}

export const makeActivity = (
	records: Records,
	links: Links,
	suggestions: Suggestions,
	milestones: Milestones,
) => {
	/** The records whose lines are part of what happened to one. */
	const partsOf = (
		type: Subject,
		id: string,
		of: "itself" | "with milestones",
	): ReadonlyArray<{ readonly type: string; readonly record: string }> => [
		{ type, record: id },
		// links join issues and projects; a doc has none, and what was suggested for it is part of it
		...(type === "doc"
			? suggestions.forDoc(id).map((each) => ({ type: "suggestion", record: each.id }))
			: links.of(type, id).map((link) => ({ type: "link", record: link.id }))),
		...(type === "project" && of === "with milestones"
			? milestones.everOf(id).map((record) => ({ type: "milestone", record }))
			: []),
	]
	/** Each milestone's line with what it was called then. */
	const milestoneNames = () => {
		const names = new Map<string, string | null>()
		return (line: Change) => {
			if (line.type !== "milestone") {
				return null
			}
			let called = nameGiven(line) ?? names.get(line.record)
			if (called === undefined) {
				const earlier = records.lineBefore("milestone", line.record, ["name", "created"], line.seq)
				called = earlier === undefined ? null : nameGiven(earlier)
			}
			names.set(line.record, called)
			return called
		}
	}
	const withNames = (lines: ReadonlyArray<Change>): ReadonlyArray<ChangeListed> => {
		const called = milestoneNames()
		return records.withUndo(lines).map((line) => {
			const was = listed(line.was)
			const now = listed(line.now)
			const cut = JSON.stringify([was, now]).length < JSON.stringify([line.was, line.now]).length
			return { ...line, was, now, cut, called: called(line) }
		})
	}
	return {
		/** The line that says who made a record, if one was kept. */
		made: (type: Subject, id: string): ChangeListed | null => {
			const line = records.lineBefore(type, id, ["created"], Number.MAX_SAFE_INTEGER)
			return line === undefined ? null : (withNames([line])[0] ?? null)
		},
		/** All that happened to a record, whole. */
		whole: (type: Subject, id: string): ReadonlyArray<Change> =>
			collapseImports(
				partsOf(type, id, "itself")
					.flatMap((part) => records.history(part.type, part.record))
					.toSorted((a, b) => a.seq - b.seq),
			),
		/** A cursor read keeps the full words of the selected lines, without list or undo metadata. */
		since: (type: Subject, id: string, after: number | undefined, take: number) => {
			const page = records.historyPage(
				partsOf(type, id, "with milestones"),
				after === undefined ? { before: null } : { after },
				take,
			)
			const called = milestoneNames()
			return { ...page, lines: page.lines.map((line) => ({ ...line, called: called(line) })) }
		},
		/**
		 * The newest lines of what happened to a record, or the newest before a line. A project's page
		 * has its milestones' lines too, deleted ones' as well, so a delete is there to undo.
		 */
		page: (
			type: Subject,
			id: string,
			before: number | null,
			of: "itself" | "with milestones" = "itself",
			take: number = LINES_A_PAGE,
		): ActivityPage => {
			const { lines, more } = records.historyPage(partsOf(type, id, of), { before }, take)
			return { history: withNames(lines), earlier: more ? (lines[0]?.seq ?? null) : null }
		},
	}
}
export type Activity = ReturnType<typeof makeActivity>
