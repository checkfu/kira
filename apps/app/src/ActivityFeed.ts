import { OutsideMark } from "./Outside.ts"
import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Button } from "./ui/uicontext/components/Button.ts"
import { Avatar, GlyphView } from "./ui/uicontext/components/Glyph.ts"
import type { Glyph } from "./ui/uicontext/components/domain/Glyph.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"
import type { LinkShown } from "@kira/board/Links"
import type { ActivityLine, Actor } from "./Task.ts"
import type { Property } from "./ui/uicontext/components/domain/Record.ts"
import { dayLabel } from "./Project.ts"
import { text } from "./text.stylex.ts"

export const ago = (at: number, now = Date.now()) => {
	const seconds = Math.max(0, (now - at) / 1000)
	const steps: ReadonlyArray<[number, string]> = [
		[60 * 60 * 24 * 365, "y"],
		[60 * 60 * 24 * 30, "mo"],
		[60 * 60 * 24, "d"],
		[60 * 60, "h"],
		[60, "m"],
	]
	for (const [size, unit] of steps) {
		if (seconds >= size) {
			return `${Math.floor(seconds / size)}${unit} ago`
		}
	}
	return "just now"
}

/** The agent someone did a thing through, if they used one, once both names are open. */
const viaOf = (people: ReadonlyArray<Actor>, email: string) => {
	const actor = people.find((p) => p.email === email)
	return actor?.via === undefined || actor.via === "" || actor.name === "" ? undefined : actor.via
}

export const nameOf = (people: ReadonlyArray<Actor>, email: string | null) =>
	email === null
		? "no one"
		: (people.find((p) => p.email === email)?.name ?? email.split("@")[0] ?? email)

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
 * same for a task, a project or any record that describes its fields.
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
	/** "task", "project" */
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
	item: {
		position: "relative",
		display: "flex",
		alignItems: "center",
		gap: 12,
		minHeight: 32,
		paddingInlineStart: 8,
		color: color.muted,
		fontSize: text.base,
	},
	thread: {
		position: "absolute",
		insetInlineStart: 15,
		insetBlockStart: 24,
		height: 16,
		width: 1,
		backgroundColor: color.line,
	},
	mark: { display: "grid", placeItems: "center", width: 16, height: 16, flexShrink: 0 },
	undo: { marginInlineStart: "auto", flexShrink: 0, color: color.muted },
	actor: { color: color.fg, fontWeight: 500 },
	via: { color: color.muted },
})

/** One thing that happened, in words: who did it, what they did, and a mark that shows it. */
export interface Happened {
	readonly seq: number
	/** whether Undo can put it back: a field's change, a creation or an archive */
	readonly undoable?: boolean
	readonly by: string
	readonly at: number
	readonly said: string
	readonly glyph?: Glyph | undefined
	/** an agent that isn't trusted wrote it */
	readonly outside?: boolean | undefined
}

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

/**
 * A record's history in words, for any record: its own changes and its
 * links', each with Undo. Nothing in it is about one type: the record's
 * field descriptions word every line.
 */
export const ActivityFeed = <M>(
	h: Html.H<M>,
	options: {
		readonly activity: ReadonlyArray<ActivityLine>
		readonly actors: ReadonlyArray<Actor>
		readonly record: Described
		/** The links the record is an end of, which name the other end of a link's line. */
		readonly links?: ReadonlyArray<LinkShown> | undefined
		readonly prefix?: string | undefined
		readonly undo?: ((seq: number) => M) | undefined
		/** Sets the record back to how it was just after a line; offered on every line but the newest. */
		readonly goBack?: ((seq: number) => M) | undefined
	},
) =>
	Feed(
		h,
		options.activity.map((line) => {
			const said =
				line.type === "link"
					? linkSaid(line, options.links ?? [], options.prefix ?? "")
					: saidOf(line, options.record, options.actors)
			return {
				seq: line.seq,
				undoable: line.field !== "purged",
				by: byOf(line, options.actors),
				at: line.at,
				said: line.undoes === null ? said : `${said}, undoing an earlier change`,
				glyph: line.type === "link" ? undefined : glyphOf(line, options.record),
				outside: line.outside,
			}
		}),
		options.actors,
		options.undo,
		options.goBack,
	)

/** A list of what happened to a record, oldest first. With `undo`, each line can be put back. */
export const Feed = <M>(
	h: Html.H<M>,
	activity: ReadonlyArray<Happened>,
	people: ReadonlyArray<Actor>,
	undo?: (seq: number) => M,
	goBack?: (seq: number) => M,
) =>
	h.section.attrs({ "aria-labelledby": "activity-heading", ...sx(styles.section) }).children(
		h.h2.attrs({ id: "activity-heading", ...sx(styles.heading) }).children("Activity"),
		h.ol.attrs(sx(styles.list)).children(
			activity.map((event, index) =>
				h.li
					.key(String(event.seq))
					.attrs(sx(styles.item))
					.children(
						index < activity.length - 1 &&
							h.span.attrs({ "aria-hidden": "true", ...sx(styles.thread) }),
						h.span
							.attrs(sx(styles.mark))
							.children(
								event.glyph === undefined
									? Avatar(h, { id: event.by, name: nameOf(people, event.by) }, 16)
									: GlyphView(h, event.glyph, 14),
							),
						h.span.children(
							h.span.attrs(sx(styles.actor)).children(nameOf(people, event.by)),
							viaOf(people, event.by) !== undefined &&
								h.span.attrs(sx(styles.via)).children(` via ${viaOf(people, event.by)}`),
							` ${event.said} · `,
							h.time
								.attrs({
									datetime: new Date(event.at).toISOString(),
									title: new Date(event.at).toLocaleString(),
								})
								.children(ago(event.at)),
							event.outside === true && " ",
							event.outside === true && OutsideMark(h),
						),
						undo !== undefined &&
							event.undoable === true &&
							Button(h, { size: "sm", emphasis: "ghost", style: styles.undo })
								.attrs({ "aria-label": `Undo: ${event.said}`, title: "Undo this change" })
								.on("click", undo(event.seq))
								.children("Undo"),
						goBack !== undefined &&
							index < activity.length - 1 &&
							event.undoable === true &&
							Button(h, { size: "sm", emphasis: "ghost" })
								.attrs({
									"aria-label": `Go back to just after: ${event.said}`,
									title: "Set it back to how it was just after this change",
								})
								.on("click", goBack(event.seq))
								.children("Go back here"),
					),
			),
		),
	)
