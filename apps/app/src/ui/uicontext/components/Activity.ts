import { Component } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import * as Agent from "./agent/Agent.ts"
import { buttonStyle } from "./Button.ts"
import { Avatar, GlyphView } from "./Glyph.ts"
import { sx } from "./Sx.ts"
import { EmptyState } from "./EmptyState.ts"
import {
	color,
	corner,
	density,
	font,
	leading,
	space,
	stroke,
	tracking,
	weight,
} from "./tokens.stylex.ts"
import { touchArea } from "./touch.stylex.ts"
import type { Actor } from "./domain/Actor.ts"
import type { ActivityEntry, ActivityValue } from "./domain/Activity.ts"
import {
	ActivityEvents,
	ActivityMessage,
	ActivityModel,
	ActivityProps,
	ACTOR_MARKS,
	byDay,
	canRestore,
	dayLabel,
	entryText,
	FOLD,
	FOLDED_SHOWN,
	groupEntries,
	newestWindow,
	pageSize,
	timeText,
} from "./Activity.core.ts"
import { mirrorInRtl } from "./Direction.ts"
import { countLabel, labels, localeOf, localeSource, timeZoneOf } from "./Locale.ts"
import { activityLabels } from "./locale/en/activity.ts"

const { t, tParts } = labels(activityLabels)

// The timeline shows an object's history oldest first by default, under a heading per day, and
// groups nearby entries by actor; a long run of one actor's changes folds after three. A long
// history shows its newest page and reveals earlier ones a page at a time, so thousands of entries
// stay fast. Entries can identify who an agent acted for, where a change came from, and its before
// and after values. Restorable versions have a Restore button and require the agent to name the entry.

export {
	ActivityEntry,
	ActivityEvents,
	ActivityMessage,
	ActivityModel,
	ActivityProps,
	ActivityValue,
	byDay,
	dayLabel,
	dayOf,
	entryText,
	groupEntries,
	timeText,
} from "./Activity.core.ts"

/** An entry, so the first one a "Show more changes" button reveals can take focus from it. */
const EntryRef = /* @__PURE__ */ Html.ref("Activity.entry", "div")

const ActivityAgent = Agent.contract({
	component: "Activity",
	message: ActivityMessage,
	id: (props: ActivityProps) => props.agentId ?? `activity:${props.label}`,
	label: (_model: ActivityModel, props) => props.label,
	snapshot: {
		schema: Schema.Struct({
			total: Schema.Finite,
			latest: Schema.Array(
				Schema.Struct({
					id: Schema.String,
					text: Schema.String,
					at: Schema.String,
					agent: Schema.Boolean,
					restorable: Schema.Boolean,
				}),
			),
		}),
		from: (_model, props) => ({
			total: props.entries.length,
			latest: newestWindow(props, 15).map((e) => ({
				id: e.id,
				text: entryText(e),
				at: e.at,
				agent: e.actor.kind !== "person",
				restorable: e.restore !== undefined,
			})),
		}),
	},
	actions: {
		ClickedRestore: {
			description: "Restore the object to this entry's version; it replaces the current one",
			consequential: true,
			enabled: (_model, props) =>
				props.restoreDisabled === undefined && props.entries.some((e) => e.restore !== undefined),
			check: (_model, props, message: { readonly entry: string }) =>
				props.entries.some((e) => e.id === message.entry && e.restore !== undefined)
					? undefined
					: `${message.entry} can't be restored.`,
			targetOf: (_model, _props, message: { readonly entry: string }) => ({ entry: message.entry }),
		},
		ClickedShowEarlier: {
			description: "Show the earlier entries",
			enabled: (model, props) => props.entries.length > pageSize(props) * (model.more + 1),
		},
	},
})

const styles = stylex.create({
	root: {
		display: "flex",
		flexDirection: "column",
		isolation: "isolate",
		color: color.fg,
		fontSize: font.sm,
	},
	list: { position: "relative", margin: 0, padding: 0, listStyle: "none" },
	rail: {
		position: "absolute",
		top: 8,
		bottom: 8,
		insetInlineStart: 9,
		width: 1,
		backgroundColor: color.line,
	},
	group: { position: "relative", display: "flex", gap: space.md, paddingBlock: space.sm },
	compactGroup: {
		paddingBlock: space.sm,
		borderBottomWidth: { default: 0, ":not(:last-child)": 1 },
		borderBottomStyle: "solid",
		borderBottomColor: color.line,
	},
	mark: {
		position: "relative",
		zIndex: 1,
		display: "grid",
		placeItems: "center",
		flexShrink: 0,
		width: 19,
		height: 19,
		borderRadius: corner.pill,
		backgroundColor: color.panel,
		boxShadow: `0 0 0 3px ${color.panel}`,
		color: color.agent,
		fontSize: font.xs,
	},
	body: {
		display: "flex",
		flexDirection: "column",
		gap: space.xs,
		minWidth: 0,
		flexGrow: 1,
		paddingTop: 1,
	},
	entry: {
		borderRadius: `calc(${corner.control} - 2px)`,
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: stroke.focusGap,
	},
	line: {
		margin: 0,
		display: "flex",
		flexWrap: "wrap",
		alignItems: "center",
		columnGap: space.xs,
		rowGap: space.xxs,
		color: color.muted,
		lineHeight: leading.body,
	},
	name: {
		color: color.fg,
		fontWeight: weight.medium,
		textDecoration: {
			default: "none",
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": "underline" },
		},
	},
	agentName: { color: color.agent },
	value: {
		display: "inline-flex",
		alignItems: "center",
		gap: space.xs,
		color: color.fg,
		fontWeight: weight.medium,
	},
	// a box of its own, so it can turn around in right-to-left text
	arrow: { display: "inline-block", color: color.faint },
	time: { color: color.faint, whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" },
	dot: { color: color.faint },
	detail: {
		margin: 0,
		paddingInlineStart: space.md,
		borderInlineStartWidth: stroke.hairline,
		borderInlineStartStyle: "solid",
		borderInlineStartColor: color.line,
		color: color.muted,
		lineHeight: leading.body,
		overflowWrap: "anywhere",
	},
	link: {
		color: color.muted,
		textUnderlineOffset: 2,
		// a finger gets 44px around it
		position: { default: null, "@media (pointer: coarse)": "relative" },
		"::after": {
			content: touchArea.content,
			position: "absolute",
			insetInline: touchArea.reach,
			insetBlock: touchArea.reach,
		},
	},
	earlier: {
		alignSelf: "flex-start",
		minHeight: { default: 24, "@media (pointer: coarse)": density.control },
		marginInlineStart: 28,
		marginBottom: space.xs,
		padding: 0,
		borderWidth: 0,
		backgroundColor: "transparent",
		color: color.faint,
		fontFamily: "inherit",
		fontSize: font.sm,
		cursor: "pointer",
		textDecoration: {
			default: "none",
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": "underline" },
		},
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
	},
	skeleton: {
		height: 12,
		marginBlock: space.md,
		borderRadius: corner.tag,
		backgroundColor: color.hover,
	},
	restoreNote: { margin: 0, fontSize: font.xs, color: color.muted },
	day: {
		display: "flex",
		flexDirection: "column",
		marginTop: { default: 0, ":not(:first-of-type)": space.md },
	},
	dayLabel: {
		margin: 0,
		paddingBlock: space.xs,
		color: color.faint,
		fontSize: font.xs,
		fontWeight: weight.semibold,
		letterSpacing: tracking.label,
		textTransform: "uppercase",
	},
	more: {
		alignSelf: "flex-start",
		minHeight: {
			default: `calc(${density.control} - 8px)`,
			"@media (pointer: coarse)": density.control,
		},
		padding: 0,
		borderWidth: 0,
		backgroundColor: "transparent",
		color: {
			default: color.muted,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.fg },
		},
		fontFamily: "inherit",
		fontSize: font.sm,
		cursor: "pointer",
		textDecoration: {
			default: "none",
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": "underline" },
		},
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
	},
	// a fingertip gets 40px to press without the entry's line growing to 40px
	restore: {
		minHeight: { default: null, "@media (pointer: coarse)": density.control },
		marginBlock: { default: null, "@media (pointer: coarse)": -9 },
	},
})

export const Activity = /* @__PURE__ */ Html.component({
	name: "Activity",
	props: ActivityProps,
	model: ActivityModel,
	message: ActivityMessage,
	events: ActivityEvents,
	reads: { locale: localeSource },
}).make({
	init: () => ({ more: 0, open: [] }),
	subscriptions: ($) => [ActivityAgent($)],
	update: {
		ClickedShowEarlier: ($) => $.evolve({ more: (n) => n + 1 }),
		ClickedShowGroup: ($, { group, reveal }) =>
			$.evolve({ open: (open) => (open.includes(group) ? open : [...open, group]) }).run(
				HtmlCommand.focus(EntryRef.at(reveal), () => Component.noop),
			),
		ClickedRestore: ($, { entry }) =>
			canRestore($.props, entry) ? $.emit(ActivityEvents.RequestedRestore({ entry })) : $.model,
	},
	view: (h, model) => {
		const props = h.props
		if (props.loading === true) {
			return h.div
				.attrs({
					role: "status",
					"aria-busy": "true",
					"aria-label": props.label,
					...sx(styles.root),
				})
				.children(...[0, 1, 2].map((i) => h.div.key(String(i)).attrs(sx(styles.skeleton))))
		}
		const compact = props.presentation === "compact"
		const newestFirst = props.order === "newest-first"
		const size = pageSize(props)
		const visible = newestWindow(props, size * (model.more + 1))
		const hidden = props.entries.length - visible.length
		const name = (actor: Actor) => {
			const style = sx(styles.name, actor.kind !== "person" && styles.agentName)
			return actor.href === undefined
				? h.span.attrs(style).children(actor.name)
				: h.a.attrs({ href: actor.href, ...style }).children(actor.name)
		}
		const valueView = (value: ActivityValue | null | undefined) =>
			value === undefined || value === null
				? null
				: h.span
						.attrs(sx(styles.value))
						.children(value.glyph !== undefined && GlyphView(h, value.glyph, 14), value.label)
		const dot = () => h.span.attrs({ "aria-hidden": "true", ...sx(styles.dot) }).children("·")

		const earlier =
			hidden > 0 &&
			h.button
				.key("earlier")
				.attrs({ type: "button", ...sx(styles.earlier) })
				.on("click", ActivityMessage.ClickedShowEarlier())
				.children(
					hidden > size
						? t(h, "activity.showSizeEarlierTolocalestring", {
								size,
								toLocaleString: hidden.toLocaleString(localeOf(h, props.locale)),
							})
						: t(h, "activity.showHiddenEarlier", { hidden }),
				)
		// why Restore is off, said once in view and named by each Restore button: a title never showed on
		// touch, and a disabled button takes no focus
		const restoreNoteId = h.id("restore-why")
		const restoreOff =
			props.restoreDisabled !== undefined && props.entries.some((e) => e.restore !== undefined)

		const entryView = (entry: ActivityEntry, first: boolean) =>
			h.div
				.key(entry.id)
				.ref(EntryRef.at(entry.id))
				.attrs({ tabindex: "-1", ...sx(styles.body, styles.entry) })
				.children(
					h.p.attrs(sx(styles.line)).children(
						// "Scout for Ada": one sentence, so a language can order its words; the line's gap spaces them
						...(!first
							? []
							: entry.onBehalfOf === undefined
								? [name(entry.actor)]
								: tParts(h, "activity.actorFor", {
										actor: name(entry.actor),
										onBehalfOf: name(entry.onBehalfOf),
									}).map((part) =>
										typeof part !== "string"
											? part
											: part.trim() === ""
												? null
												: h.span.children(part.trim()),
									)),
						first &&
							entry.via !== undefined &&
							h.span.children(t(h, "activity.viaVia", { via: entry.via })),
						h.span.children(entry.action),
						entry.from !== undefined && entry.from !== null && valueView(entry.from),
						entry.from !== undefined &&
							entry.from !== null &&
							entry.to !== undefined &&
							h.span
								.attrs({
									role: "img",
									"aria-label": t(h, "activity.to"),
									...sx(styles.arrow, mirrorInRtl),
								})
								.children("→"),
						entry.to !== undefined && entry.to !== null && valueView(entry.to),
						dot(),
						h.time
							.attrs({
								datetime: entry.at,
								title: timeText(
									entry.at,
									undefined,
									localeOf(h, props.locale),
									timeZoneOf(h, props.timeZone),
								),
								...sx(styles.time),
							})
							.children(
								timeText(
									entry.at,
									props.now,
									localeOf(h, props.locale),
									timeZoneOf(h, props.timeZone),
								),
							),
						entry.href !== undefined && dot(),
						entry.href !== undefined &&
							h.a.attrs({ href: entry.href, ...sx(styles.link) }).children(t(h, "activity.open")),
						entry.restore !== undefined &&
							h.button
								.attrs({
									type: "button",
									disabled: props.restoreDisabled === undefined ? undefined : "",
									"aria-describedby": restoreOff ? restoreNoteId : undefined,
									...sx(...buttonStyle({ size: "sm", emphasis: "ghost" }), styles.restore),
								})
								.on("click", ActivityMessage.ClickedRestore({ entry: entry.id }))
								.children(entry.restore),
					),
					entry.detail !== undefined && h.p.attrs(sx(styles.detail)).children(entry.detail),
				)

		const groupView = (group: ReadonlyArray<ActivityEntry>) => {
			const first = group[0]
			if (first === undefined) {
				return null
			}
			const actor = first.actor
			// a group stays open when earlier entries join it and its first entry changes
			const folded = group.length > FOLD && !group.some((e) => model.open.includes(e.id))
			const shown = folded ? group.slice(0, FOLDED_SHOWN) : group
			return h.li
				.key(first.id)
				.attrs(sx(styles.group, compact && styles.compactGroup))
				.children(
					h.span
						.attrs({ "aria-hidden": "true", ...sx(styles.mark) })
						.children(
							actor.kind === "person"
								? Avatar(h, { id: actor.id, name: actor.name }, 18)
								: ACTOR_MARKS[actor.kind],
						),
					h.div.attrs(sx(styles.body)).children(
						...shown.map((entry, i) => entryView(entry, i === 0)),
						folded &&
							h.button
								.attrs({ type: "button", "aria-expanded": "false", ...sx(styles.more) })
								.on(
									"click",
									ActivityMessage.ClickedShowGroup({
										group: first.id,
										reveal: group[FOLDED_SHOWN]?.id ?? first.id,
									}),
								)
								.children(
									t(h, "activity.showFormatcountByName", {
										formatCount: countLabel(h, group.length - FOLDED_SHOWN, "moreChange"),
										name: actor.name,
									}),
								),
					),
				)
		}

		const listView = (entries: ReadonlyArray<ActivityEntry>, key: string) =>
			h.ol
				.key(key)
				.attrs(sx(styles.list))
				.children(
					!compact &&
						h.li.attrs({ "aria-hidden": "true", role: "presentation", ...sx(styles.rail) }),
					...(compact ? entries.map((entry) => [entry]) : groupEntries(entries)).map(groupView),
				)

		return h.section.attrs({ "aria-label": props.label, ...sx(styles.root) }).children(
			restoreOff &&
				h.p
					.key("restore-why")
					.attrs({ id: restoreNoteId, ...sx(styles.restoreNote) })
					.children(props.restoreDisabled ?? ""),
			!newestFirst && earlier,
			props.entries.length === 0 &&
				EmptyState(h, {
					title: t(h, "activity.nothingHasHappenedHere"),
					hint: t(h, "activity.nothingHasHappenedHereHint"),
					density: "compact",
				}),
			// a revision list reads as one list; a timeline reads by day
			...(compact
				? [listView(visible, "all")]
				: byDay(visible, timeZoneOf(h, props.timeZone)).map(({ day, at, entries }) =>
						h.section
							.key(day)
							.attrs({
								"aria-label": dayLabel(
									at,
									props.now,
									localeOf(h, props.locale),
									timeZoneOf(h, props.timeZone),
								),
								...sx(styles.day),
							})
							.children(
								h.h3
									.attrs(sx(styles.dayLabel))
									.children(
										dayLabel(
											at,
											props.now,
											localeOf(h, props.locale),
											timeZoneOf(h, props.timeZone),
										),
									),
								listView(entries, "list"),
							),
					)),
			newestFirst && earlier,
		)
	},
})
