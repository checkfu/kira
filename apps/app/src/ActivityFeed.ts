import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Button } from "./ui/uicontext/components/Button.ts"
import { Avatar, GlyphView } from "./ui/uicontext/components/Glyph.ts"
import type { Glyph } from "./ui/uicontext/components/domain/Glyph.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"
import type { LinkShown } from "@kira/board/Links"
import type { ActivityLine, Actor } from "./Task.ts"
import { Priority, priorityLabel, Status, statusLabel } from "./Task.ts"
import { Option, Schema } from "effect"
import { taskFields } from "./fields.ts"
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

/** An agent by its app's name: "Claude". Another person's agent isn't listed, so it is "an agent". */
const agentOf = (actors: ReadonlyArray<Actor>, id: string | null) =>
	actors.find((actor) => actor.email === id)?.via ?? "an agent"

const decodeStatus = Schema.decodeUnknownOption(Status)
const decodePriority = Schema.decodeUnknownOption(Priority)
/** A history line's value as text: what a field held. */
const textOf = (value: ActivityLine["now"]): string | null =>
	value === null ? null : typeof value === "string" ? value : JSON.stringify(value)

const statusOf = (value: string | null) =>
	Option.match(decodeStatus(value), { onNone: () => value ?? "", onSome: (s) => statusLabel[s] })
const priorityOf = (value: string | null) =>
	Option.match(decodePriority(value), {
		onNone: () => value ?? "",
		onSome: (p) => priorityLabel[p],
	})

/** A project as activity names it. */
export interface Named {
	readonly id: string
	readonly title: string
}

const projectName = (projects: ReadonlyArray<Named>, id: string | null) =>
	projects.find((project) => project.id === id)?.title ?? "a project"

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

const said = (
	event: ActivityLine,
	people: ReadonlyArray<Actor>,
	projects: ReadonlyArray<Named>,
	what: string,
) => {
	const from = textOf(event.was)
	const to = textOf(event.now)
	switch (event.field) {
		case "created":
			return `created the ${what}`
		case "purged":
			return `erased the ${what}`
		case "title":
			return `changed the title to “${to ?? ""}”`
		case "description":
			return "changed the description"
		case "status":
			return `moved from ${statusOf(from)} to ${statusOf(to)}`
		case "priority":
			return to === "none" ? "removed the priority" : `set the priority to ${priorityOf(to)}`
		case "assignee":
			return to === null
				? `unassigned ${nameOf(people, from)}`
				: to === event.for
					? `self-assigned the ${what}`
					: `assigned the ${what} to ${nameOf(people, to)}`
		case "delegate":
			return to === null
				? `took ${agentOf(people, from)} off the ${what}`
				: `delegated the ${what} to ${agentOf(people, to)}`
		case "lead":
			return to === null ? "removed the lead" : `made ${nameOf(people, to)} the lead`
		case "project":
			return to === null
				? `removed the ${what} from ${projectName(projects, from)}`
				: `moved the ${what} to ${projectName(projects, to)}`
		case "parent":
			return to === null
				? `moved the ${what} to the top, keeping the project it showed`
				: `made the ${what} a subtask, showing its top task's project`
		case "original":
			return to === null ? `unmarked the ${what} as a duplicate` : `marked the ${what} a duplicate`
		case "archived":
			return event.now === true ? `archived the ${what}` : `restored the ${what}`
		default:
			return `changed the ${event.field}`
	}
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
}

const statusGlyph = (value: string | null) =>
	taskFields.find((f) => f.key === "status")?.options?.find((o) => o.value === value)?.glyph

/**
 * Who a line names: the person, or the agent when the page knows it (it
 * reads as the person via the agent). Someone else's agent shows as its person.
 */
const byOf = (event: ActivityLine, people: ReadonlyArray<Actor>) =>
	people.some((p) => p.email === event.by) ? event.by : (event.for ?? event.by)

/** A record's history, in words: "task" or "project" names it. */
export const ActivityFeed = <M>(
	h: Html.H<M>,
	activity: ReadonlyArray<ActivityLine>,
	people: ReadonlyArray<Actor>,
	projects: ReadonlyArray<Named> = [],
	what = "task",
	undo?: (seq: number) => M,
	linked: { readonly links: ReadonlyArray<LinkShown>; readonly prefix: string } = {
		links: [],
		prefix: "",
	},
) =>
	Feed(
		h,
		activity.map((event) => {
			const text =
				event.type === "link"
					? linkSaid(event, linked.links, linked.prefix)
					: said(event, people, projects, what)
			return {
				seq: event.seq,
				undoable: event.field !== "purged",
				by: byOf(event, people),
				at: event.at,
				said: event.undoes === null ? text : `${text}, undoing an earlier change`,
				glyph: event.field === "status" ? statusGlyph(textOf(event.now)) : undefined,
			}
		}),
		people,
		undo,
	)

/** A list of what happened to a record, oldest first. With `undo`, each line can be put back. */
export const Feed = <M>(
	h: Html.H<M>,
	activity: ReadonlyArray<Happened>,
	people: ReadonlyArray<Actor>,
	undo?: (seq: number) => M,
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
						),
						undo !== undefined &&
							event.undoable === true &&
							Button(h, { size: "sm", emphasis: "ghost", style: styles.undo })
								.attrs({ "aria-label": `Undo: ${event.said}`, title: "Undo this change" })
								.on("click", undo(event.seq))
								.children("Undo"),
					),
			),
		),
	)
