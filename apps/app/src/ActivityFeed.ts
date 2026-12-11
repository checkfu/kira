import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Avatar, GlyphView } from "./ui/uicontext/components/Glyph.ts"
import type { Glyph } from "./ui/uicontext/components/domain/Glyph.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"
import type { ActivityLine, Actor } from "./Issue.ts"
import { Priority, priorityLabel, Status, statusLabel } from "./Issue.ts"
import { DateTime, Option, Schema } from "effect"
import { issueFields } from "./fields.ts"
import { text } from "./text.stylex.ts"

export const ago = (at: DateTime.Utc, now = Date.now()) => {
	const seconds = Math.max(0, (now - DateTime.toEpochMillis(at)) / 1000)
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

const decodeStatus = Schema.decodeUnknownOption(Status)
const decodePriority = Schema.decodeUnknownOption(Priority)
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

const said = (
	event: ActivityLine,
	people: ReadonlyArray<Actor>,
	projects: ReadonlyArray<Named>,
) => {
	switch (event.kind) {
		case "filed":
			return "created the issue"
		case "title":
			return `changed the title to “${event.to ?? ""}”`
		case "status":
			return `moved from ${statusOf(event.from)} to ${statusOf(event.to)}`
		case "priority":
			return event.to === "none"
				? "removed the priority"
				: `set the priority to ${priorityOf(event.to)}`
		case "assignee":
			return event.to === null
				? `unassigned ${nameOf(people, event.from)}`
				: event.to === event.by
					? "self-assigned the issue"
					: `assigned the issue to ${nameOf(people, event.to)}`
		case "project":
			return event.to === null
				? `removed the issue from ${projectName(projects, event.from)}`
				: `moved the issue to ${projectName(projects, event.to)}`
		case "archived":
			return "archived the issue"
		case "restored":
			return "restored the issue"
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
	actor: { color: color.fg, fontWeight: 500 },
	via: { color: color.muted },
})

/** One thing that happened, in words: who did it, what they did, and a mark that shows it. */
export interface Happened {
	readonly seq: number
	readonly by: string
	readonly at: DateTime.Utc
	readonly said: string
	readonly glyph?: Glyph | undefined
}

const statusGlyph = (value: string | null) =>
	issueFields.find((f) => f.key === "status")?.options?.find((o) => o.value === value)?.glyph

/** An issue's activity, in words. */
export const ActivityFeed = <M>(
	h: Html.H<M>,
	activity: ReadonlyArray<ActivityLine>,
	people: ReadonlyArray<Actor>,
	projects: ReadonlyArray<Named> = [],
) =>
	Feed(
		h,
		activity.map((event) => ({
			seq: event.seq,
			by: event.by,
			at: event.at,
			said: said(event, people, projects),
			glyph: event.kind === "status" ? statusGlyph(event.to) : undefined,
		})),
		people,
	)

/** A list of what happened to a record, oldest first. */
export const Feed = <M>(
	h: Html.H<M>,
	activity: ReadonlyArray<Happened>,
	people: ReadonlyArray<Actor>,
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
									datetime: DateTime.formatIso(event.at),
									title: DateTime.toDateUtc(event.at).toLocaleString(),
								})
								.children(ago(event.at)),
						),
					),
			),
		),
	)
