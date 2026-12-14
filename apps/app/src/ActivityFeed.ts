import { nameOf } from "./Kira.ts"
import { dayLabel } from "./Dates.ts"
import type { StreamLine } from "./StreamLines.ts"
import type { LinkShown } from "@kira/board/Links"
import type { ActivityLine, Actor } from "./Issue.ts"
import type { Property } from "./ui/uicontext/components/domain/Record.ts"

/**
 * A field's value as a sentence names it: its option's label ("In Progress",
 * "Launch", "Ada"), a day for a date, or the value itself. Null when it held nothing.
 */
const valueText = (
	field: Property | undefined,
	value: ActivityLine["now"],
	actors: ReadonlyArray<Actor>,
): string | null => {
	if (value === null || value === "" || value === "none") {
		return null
	}
	const plain = typeof value === "string" ? value : JSON.stringify(value)
	if (field?.kind === "person") {
		return field.options?.find((each) => each.value === plain)?.label ?? nameOf(actors, plain)
	}
	// a field with choices names a value only through them: one it no longer
	// offers (an archived project, an earlier parent) is left out of the sentence
	if (field?.options !== undefined) {
		return field.options.find((each) => each.value === plain)?.label ?? ""
	}
	if (field?.kind === "date" && typeof value === "number") {
		return dayLabel(value)
	}
	return plain
}

/**
 * What a line says, worded from the record's own field descriptions: the
 * same for an issue, a project or any record that describes its fields.
 */
export const saidOf = (
	line: ActivityLine,
	record: Described,
	actors: ReadonlyArray<Actor>,
): string => {
	const { what } = record
	switch (line.field) {
		case "created":
			// what an import brought in was made somewhere else, by whoever made it there: the
			// line is the importing person's, and its time is when it was filed there
			return line.door === "import" ? `brought in the ${what} as filed` : `created the ${what}`
		case "purged":
			return `erased the ${what}`
		case "archived":
			return line.now === true ? `archived the ${what}` : `restored the ${what}`
		case "title":
			return `renamed the ${what} to “${typeof line.now === "string" ? line.now : ""}”`
		case "description":
			return "changed the description"
	}
	const field = record.fields.find((each) => each.key === line.field)
	const label = (field?.label ?? line.field).toLowerCase()
	// a field of several (labels) says what went on and what came off, by name
	if (field?.kind === "multiSelect") {
		return severalSaid(field, label, line.was, line.now)
	}
	const from = valueText(field, line.was, actors)
	const to = valueText(field, line.now, actors)
	if (to === null) {
		if (label.endsWith(" of")) {
			return from === null || from === ""
				? `unmarked it as a ${label}`
				: `unmarked it as a ${label} ${from}`
		}
		return from === null || from === "" ? `removed the ${label}` : `removed ${from} as the ${label}`
	}
	if (field?.kind === "person") {
		return line.now === line.for ? `made themselves the ${label}` : `made ${to} the ${label}`
	}
	if (to === "") {
		return `changed the ${label}`
	}
	// a change made only because another was (a start taken to a target picked before it) is
	// that one's consequence, not a second thing the person did
	if (line.along !== null) {
		const by = record.fields.find((each) => each.key === line.along)
		return `moved the ${label} to ${to} to match the ${(by?.label ?? line.along).toLowerCase()}`
	}
	// a field named for what the record is of another ("Duplicate of") reads as that
	if (label.endsWith(" of")) {
		return from === null || from === ""
			? `made it a ${label} ${to}`
			: `made it a ${label} ${to} instead of ${from}`
	}
	return from === null || from === ""
		? `set the ${label} to ${to}`
		: `changed the ${label} from ${from} to ${to}`
}

/** A field of several's values in a line: a list, or the JSON text of one as an issue's labels are kept. */
const severalOf = (value: unknown): ReadonlyArray<string> => {
	if (Array.isArray(value)) {
		return value.filter((each): each is string => typeof each === "string")
	}
	if (typeof value === "string" && value.startsWith("[")) {
		try {
			return severalOf(JSON.parse(value))
		} catch {
			return []
		}
	}
	return []
}

const both = new Intl.ListFormat("en", { type: "conjunction" })

/** "added the label Perf", "removed the labels Bug and Old", "added Perf and removed Bug". */
const severalSaid = (field: Property, label: string, was: unknown, now: unknown) => {
	const before = severalOf(was)
	const after = severalOf(now)
	const name = (value: string) => field.options?.find((o) => o.value === value)?.label ?? value
	const added = after.filter((value) => !before.includes(value)).map(name)
	const removed = before.filter((value) => !after.includes(value)).map(name)
	const one = label.endsWith("s") ? label.slice(0, -1) : label
	const these = (names: ReadonlyArray<string>) =>
		`the ${names.length === 1 ? one : label} ${both.format(names)}`
	if (added.length > 0 && removed.length > 0) {
		return `added ${both.format(added)} and removed ${both.format(removed)}`
	}
	if (added.length > 0) {
		return `added ${these(added)}`
	}
	return removed.length > 0 ? `removed ${these(removed)}` : `changed the ${label}`
}

/** A record as its activity needs it: what to call it, and its fields. */
export interface Described {
	/** "issue", "project" */
	readonly what: string
	readonly fields: ReadonlyArray<Property>
}

/** What a link reads as from one of its ends: "blocks KIR-5", "blocked by KIR-3", "relates to Launch". */
export const linkPhrase = (link: LinkShown, prefix: string) => {
	const other = link.other.number === null ? link.other.title : `${prefix}-${link.other.number}`
	return link.kind === "refs"
		? `relates to ${other}`
		: link.direction === "out"
			? `blocks ${other}`
			: `blocked by ${other}`
}

/**
 * A link's line in an end's activity, worded from that end: "linked: blocks
 * KIR-5", "unlinked: …". The link names the other end; history lines don't.
 */
export const linkSaid = (
	line: ActivityLine,
	links: ReadonlyArray<LinkShown>,
	prefix: string,
): string => {
	const link = links.find((each) => each.id === line.record)
	const phrase = link === undefined ? "a link" : linkPhrase(link, prefix)
	return line.field === "archived" && line.now === true
		? `unlinked: ${phrase}`
		: `linked: ${phrase}`
}

/** The mark a line shows: the glyph of the option the field now holds, such as a status ring. */
const glyphOf = (line: ActivityLine, record: Described) =>
	record.fields
		.find((field) => field.key === line.field)
		?.options?.find((option) => option.value === line.now)?.glyph

/**
 * Who a line names: the person, or the bot when the page knows it (it
 * reads as the person via the bot). Someone else's bot shows as its person.
 */
const byOf = (event: ActivityLine, people: ReadonlyArray<Actor>) =>
	people.some((p) => p.email === event.by) ? event.by : (event.for ?? event.by)

interface Told {
	readonly activity: ReadonlyArray<ActivityLine>
	readonly actors: ReadonlyArray<Actor>
	readonly record: Described
	/** The links the record is an end of, which name the other end of a link's line. */
	readonly links?: ReadonlyArray<LinkShown> | undefined
	readonly prefix?: string | undefined
	/** each line can be put back */
	readonly undo: boolean
	/** the record can be set back to how it was just after a line: every line but the newest */
	readonly goBack: boolean
}

/** How close two changes of a description by one person come to read as one line, in milliseconds. */
export const DESCRIPTION_RUN = 10 * 60_000

/** Whether `line` goes on the run of description changes that `last` ends. */
const sameRun = (last: ActivityLine, line: ActivityLine) =>
	line.field === "description" &&
	last.field === "description" &&
	line.type === last.type &&
	line.record === last.record &&
	line.by === last.by &&
	line.for === last.for &&
	line.door === last.door &&
	line.outside === last.outside &&
	line.undoes === null &&
	last.undoes === null &&
	line.at - last.at <= DESCRIPTION_RUN

/**
 * A record's history, oldest first, with each run of description changes one person made
 * (each within ten minutes of the one before) read as one line. A description saves as it is
 * typed, at each pause, and the board keeps each save as a line of its own. The run's line is its
 * newest, from what the description was before the run began: Undo and Restore act from there.
 */
export const foldedDescriptions = (
	activity: ReadonlyArray<ActivityLine>,
): ReadonlyArray<ActivityLine> => {
	const lines: Array<ActivityLine> = []
	for (const line of activity) {
		const last = lines.at(-1)
		if (last !== undefined && sameRun(last, line)) {
			lines[lines.length - 1] = { ...line, was: last.was }
		} else {
			lines.push(line)
		}
	}
	return lines
}

/**
 * A record's history as lines, oldest first, for any record: its own changes
 * and its links'. Nothing in it is about one type: the record's field
 * descriptions word every line. A run of description saves is one line.
 */
export const activityLines = (options: Told): ReadonlyArray<StreamLine> => {
	const activity = foldedDescriptions(options.activity)
	return activity.map((line, index) => {
		const words =
			line.type === "link"
				? linkSaid(line, options.links ?? [], options.prefix ?? "")
				: saidOf(line, options.record, options.actors)
		const said = line.undoes === null ? words : `${words}, undoing an earlier change`
		const glyph = line.type === "link" ? undefined : glyphOf(line, options.record)
		const undoable = line.field !== "purged"
		return {
			id: String(line.seq),
			at: line.at,
			by: byOf(line, options.actors),
			...(line.for === null ? {} : { for: line.for }),
			said,
			...(glyph === undefined ? {} : { glyph }),
			...(line.outside === undefined ? {} : { outside: line.outside }),
			actions: [
				...(options.undo && undoable
					? [{ key: "undo", label: "Undo", name: `Undo: ${said}`, title: "Undo this change" }]
					: []),
				...(options.goBack && undoable && index < activity.length - 1
					? [
							{
								key: "go-back",
								label: "Restore",
								name: `Restore it as it was after this change: ${said}`,
								title: "Restore it as it was after this change",
							},
						]
					: []),
			],
		}
	})
}
