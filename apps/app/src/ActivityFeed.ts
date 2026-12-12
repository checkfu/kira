import { nameOf } from "./Kira.ts"
import { dayLabel } from "./Dates.ts"
import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { streamLine } from "./StreamLines.ts"
import type { StreamLine } from "./StreamLines.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"
import type { LinkShown } from "@kira/board/Links"
import type { ActivityLine, Actor } from "./Issue.ts"
import type { Property } from "./ui/uicontext/components/domain/Record.ts"
import { text } from "./text.stylex.ts"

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
			return `created the ${what}`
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

const styles = stylex.create({
	section: {
		display: "flex",
		flexDirection: "column",
		gap: 16,
		marginBlockStart: 24,
		paddingBlockStart: 32,
		borderBlockStartWidth: 1,
		borderBlockStartStyle: "solid",
		borderBlockStartColor: color.line,
	},
	heading: { margin: 0, fontSize: text.body, fontWeight: 600, color: color.fg },
	list: { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column" },
})

/** The mark a line shows: the glyph of the option the field now holds, such as a status ring. */
const glyphOf = (line: ActivityLine, record: Described) =>
	record.fields
		.find((field) => field.key === line.field)
		?.options?.find((option) => option.value === line.now)?.glyph

/**
 * Who a line names: the person, or the agent when the page knows it (it
 * reads as the person via the agent). Someone else's agent shows as its person.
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

/**
 * A record's history as lines, oldest first, for any record: its own changes
 * and its links'. Nothing in it is about one type: the record's field
 * descriptions word every line.
 */
export const activityLines = (options: Told): ReadonlyArray<StreamLine> =>
	options.activity.map((line, index) => {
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
			said,
			...(glyph === undefined ? {} : { glyph }),
			...(line.outside === undefined ? {} : { outside: line.outside }),
			actions: [
				...(options.undo && undoable
					? [{ key: "undo", label: "Undo", name: `Undo: ${said}`, title: "Undo this change" }]
					: []),
				...(options.goBack && undoable && index < options.activity.length - 1
					? [
							{
								key: "go-back",
								label: "Go back here",
								name: `Go back to just after: ${said}`,
								title: "Set it back to how it was just after this change",
							},
						]
					: []),
			],
		}
	})

/** What a line's action asks of the page: Undo, or going back to just after it. */
const pressOf = <M>(
	seq: number,
	undo: ((seq: number) => M) | undefined,
	goBack: ((seq: number) => M) | undefined,
) => {
	const first = undo ?? goBack
	return first === undefined
		? undefined
		: (action: string) => ((action === "undo" ? undo : goBack) ?? first)(seq)
}

/** A record's history under its own heading, oldest first. With `undo`, each line can be put back. */
export const ActivityFeed = <M>(
	h: Html.H<M>,
	options: Omit<Told, "undo" | "goBack"> & {
		readonly undo?: ((seq: number) => M) | undefined
		/** Sets the record back to how it was just after a line; offered on every line but the newest. */
		readonly goBack?: ((seq: number) => M) | undefined
		/** the shell's shared time, which the lines' "5m ago" count from */
		readonly now: number | null
	},
) => {
	const { undo, goBack } = options
	const lines = activityLines({
		...options,
		undo: undo !== undefined,
		goBack: goBack !== undefined,
	})
	return h.section.attrs({ "aria-labelledby": "activity-heading", ...sx(styles.section) }).children(
		h.h2.attrs({ id: "activity-heading", ...sx(styles.heading) }).children("Activity"),
		h.ol.attrs(sx(styles.list)).children(
			lines.map((line, index) =>
				streamLine(h, {
					line,
					actors: options.actors,
					now: options.now,
					joined: index < lines.length - 1,
					press: pressOf(Number(line.id), undo, goBack),
				}),
			),
		),
	)
}
