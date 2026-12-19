import { UiSchema } from "effect/ui"
import { Schema } from "effect"
import { ActivityEntry } from "./domain/Activity.ts"
import { formatTime, relativeTime } from "./domain/Time.ts"

// An object's history, with no view: the browser draws it in src/Activity.ts and a phone in
// src/native/Activity.ts. Entries group by actor and by day, long runs fold, and Restore is asked for
// the same way on both.

export { ActivityEntry, ActivityValue } from "./domain/Activity.ts"

export const ActivityProps = /* @__PURE__ */ Schema.Struct({
	/** the feed's accessible name: "Activity" */
	label: Schema.String,
	/** this feed's id for agents, unique on the page; `activity:<label>` by default */
	agentId: Schema.optional(Schema.String),
	/** what happened, each with its actor, verb, target and time */
	entries: Schema.Array(ActivityEntry),
	/** now, as an ISO timestamp, for "2 hours ago"; absolute dates when absent */
	now: Schema.optional(Schema.String),
	/** how many of the newest entries show, and how many more each "Show earlier" adds; 20 by default */
	shown: Schema.optional(Schema.Finite),
	/** The order the application already supplied. Oldest first by default. */
	order: Schema.optional(Schema.Literals(["oldest-first", "newest-first"])),
	/** Compact gives every entry its own row. Timeline groups nearby entries by actor. */
	presentation: Schema.optional(Schema.Literals(["timeline", "compact"])),
	/** why restoring isn't possible now: "A generation is in progress" */
	restoreDisabled: Schema.optional(Schema.String),
	/** shows placeholder rows while the entries load */
	loading: Schema.optional(Schema.Boolean),
	/** the locale dates and times are formatted in; the browser's by default */
	locale: Schema.optional(Schema.String),
	/** the time zone times are shown in; the reader's when left out */
	timeZone: Schema.optional(Schema.String),
})
export type ActivityProps = typeof ActivityProps.Type

export const ActivityModel = /* @__PURE__ */ Schema.Struct({
	/** how many pages of earlier entries the reader revealed */
	more: Schema.Finite,
	/** folded groups the reader opened, by their first entry's id */
	open: Schema.Array(Schema.String),
})
export type ActivityModel = typeof ActivityModel.Type

export const ActivityMessage = /* @__PURE__ */ UiSchema.TaggedEnum({
	ClickedShowEarlier: {},
	/** `reveal`: the first entry the button showed, which takes focus as the button goes */
	ClickedShowGroup: { group: Schema.String, reveal: Schema.String },
	ClickedRestore: { entry: Schema.String },
})
export type ActivityMessage = typeof ActivityMessage.Type

export const ActivityEvents = /* @__PURE__ */ UiSchema.TaggedEnum({
	/** bring back the version this entry recorded */
	RequestedRestore: { entry: Schema.String },
})
export type ActivityEvents = typeof ActivityEvents.Type

const GROUP_MS = 5 * 60 * 1000

/** Entries by the same actor (for the same person, the same way) a few minutes apart, together. */
export const groupEntries = (entries: ReadonlyArray<ActivityEntry>) => {
	const groups: Array<Array<ActivityEntry>> = []
	for (const entry of entries) {
		const last = groups.at(-1)
		const prev = last?.at(-1)
		if (
			last !== undefined &&
			prev !== undefined &&
			prev.actor.id === entry.actor.id &&
			prev.onBehalfOf?.id === entry.onBehalfOf?.id &&
			prev.via === entry.via &&
			prev.restore === undefined &&
			entry.restore === undefined &&
			Math.abs(new Date(entry.at).getTime() - new Date(prev.at).getTime()) <= GROUP_MS
		) {
			last.push(entry)
		} else {
			groups.push([entry])
		}
	}
	return groups
}

/** "2 hours ago" from `now`, a date from a week away, or the date and time when there's no `now`. */
export const timeText = (
	at: string,
	now: string | undefined,
	locale: string | undefined,
	timeZone?: string,
) => relativeTime(at, now, { locale, timeZone })

/** An entry as one sentence, for agents and screen readers. */
export const entryText = (entry: ActivityEntry) =>
	[
		entry.actor.name,
		entry.onBehalfOf !== undefined && `for ${entry.onBehalfOf.name}`,
		entry.via !== undefined && `via ${entry.via}`,
		entry.action,
		entry.from !== undefined && entry.from !== null && `from ${entry.from.label}`,
		entry.to !== undefined && entry.to !== null && `to ${entry.to.label}`,
	]
		.filter((part) => part !== false)
		.join(" ")

export const newestWindow = (props: ActivityProps, limit: number) =>
	props.order === "newest-first" ? props.entries.slice(0, limit) : props.entries.slice(-limit)

export const pageSize = (props: ActivityProps) => Math.max(1, props.shown ?? 20)

/** A group longer than this shows its first entries and folds the rest. */
export const FOLD = 5
export const FOLDED_SHOWN = 3

/** The calendar day of an ISO time, in the reader's time zone: "2026-11-29". */
export const dayOf = (at: string, timeZone?: string) => {
	const date = new Date(at)
	if (Number.isNaN(date.getTime())) {
		return ""
	}
	const parts = new Intl.DateTimeFormat("en-CA", {
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
		...(timeZone === undefined ? {} : { timeZone }),
	}).formatToParts(date)
	const part = (type: string) => parts.find((p) => p.type === type)?.value ?? ""
	return `${part("year")}-${part("month")}-${part("day")}`
}

/** A day's heading: "Today", "Yesterday", "Friday, Nov 27", with the year when it isn't this one. */
export const dayLabel = (
	at: string,
	now: string | undefined,
	locale: string | undefined,
	timeZone?: string,
) => {
	const day = dayOf(at, timeZone)
	if (now !== undefined) {
		const today = dayOf(now, timeZone)
		if (day === today) {
			return "Today"
		}
		const yesterday = dayOf(
			new Date(new Date(now).getTime() - 24 * 3600 * 1000).toISOString(),
			timeZone,
		)
		if (day === yesterday) {
			return "Yesterday"
		}
	}
	const sameYear = now !== undefined && day.slice(0, 4) === dayOf(now, timeZone).slice(0, 4)
	return formatTime(
		at,
		{ locale, timeZone },
		{
			weekday: "long",
			month: "short",
			day: "numeric",
			...(sameYear ? {} : { year: "numeric" }),
		},
	)
}

/** Entries split by day, in the order given. */
export const byDay = (entries: ReadonlyArray<ActivityEntry>, timeZone?: string) => {
	const days: Array<{ day: string; at: ActivityEntry["at"]; entries: Array<ActivityEntry> }> = []
	for (const entry of entries) {
		const day = dayOf(entry.at, timeZone)
		const last = days.at(-1)
		if (last !== undefined && last.day === day) {
			last.entries.push(entry)
		} else {
			days.push({ day, at: entry.at, entries: [entry] })
		}
	}
	return days
}

/** Whether Restore on `entry` asks the app for it: the feed allows it, and the entry has a version. */
export const canRestore = (props: ActivityProps, entry: string) =>
	props.restoreDisabled === undefined &&
	props.entries.some((e) => e.id === entry && e.restore !== undefined)

/** The marks for who acted, when it wasn't a person. */
export const ACTOR_MARKS = {
	person: "",
	agent: "✦",
	routine: "↻",
	integration: "⇄",
	system: "⚙",
} as const
