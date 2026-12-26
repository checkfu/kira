import { UiSchema } from "effect/ui"
import { Html, HtmlSubscription } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import * as Agent from "./agent/Agent.ts"
import { Kbd } from "./Kbd.ts"
import { Menu } from "./Menu.ts"
import { only } from "./Emit.ts"
import { sx } from "./Sx.ts"
import type { Style } from "./Sx.ts"
import { workspaceRow } from "./workspaceList.stylex.ts"
import {
	color,
	corner,
	density,
	font,
	motion,
	space,
	weight,
	family,
	stroke,
} from "./tokens.stylex.ts"
import { tint } from "./tints.stylex.ts"
import { DiffStat, diffStatText } from "./DiffStat.ts"
import { Spinner } from "./ToolCallGroup.ts"
import { Spoken } from "./Spoken.ts"
import { iconStroke } from "./IconStroke.ts"
import { labels, localeSource } from "./Locale.ts"
import { workspaceListLabels } from "./locale/en/workspaceList.ts"
import {
	actionsOf,
	displayEntries as entriesOf,
	displayPicked as pickedOf,
	foldWorking,
	statusTone,
	statusWords,
	WorkspaceGroup,
	WorkspaceListEvents,
	WorkspaceListProps,
	WorkspaceRow,
	WorkspaceStatus,
} from "./WorkspaceList.core.ts"
import type {
	DisplaySection,
	GroupingOffers,
	StatusTone,
	WorkspaceAction,
	WorkspaceDisplay,
	WorkspaceFact,
} from "./WorkspaceList.core.ts"
import { countLabel } from "./locale/labels.ts"

const { t } = labels(workspaceListLabels)

// Workspace List: the sidebar of an app that runs many agents at once, each in its own workspace
// (a branch or a worktree), grouped by repository. A row says what the workspace is, where its agent
// is and how big its change is, so attention goes only where it's needed: a turning arc while the
// agent works, "Needs you" when it waits on an answer, "Checks failed", "Ready to merge", "Merged",
// a dot when there's something new to read, and the change as "+297 −2". Archive sits on the row
// and shows on hover or focus. Alt+Up and Alt+Down move to the workspace before or after from
// anywhere on the page. Everything is a request: the app owns the workspaces and where a row goes.
//
//   WorkspaceList(h, { props: { label: "Workspaces", groups, current: "ws-4" },
//     onEmit: { RequestedOpen: ..., RequestedArchive: ..., RequestedNew: ..., RequestedToggleGroup: ... } })

export {
	statusTone,
	statusWords,
	type StatusTone,
	WorkspaceGroup,
	WorkspaceListEvents,
	WorkspaceListProps,
	WorkspaceRow,
	WorkspaceStatus,
}
export {
	arrangeWorkspaces,
	defaultWorkspaceDisplay,
	DISPLAY_SECTIONS,
	type DisplaySection,
	displayEntries,
	displayPicked,
	dueToArchive,
	foldWorking,
	isWorking,
	statusGroupName,
	WorkspaceAction,
	WorkspaceDisplay,
} from "./WorkspaceList.core.ts"

const WorkspaceListMessage = /* @__PURE__ */ UiSchema.TaggedEnum({
	ClickedGroup: { group: Schema.String },
	ClickedNew: { group: Schema.String },
	ClickedArchive: { workspace: Schema.String },
	ClickedDone: { workspace: Schema.String },
	ClickedPin: { workspace: Schema.String },
	ClickedPick: { workspace: Schema.String },
	ClickedWorking: { group: Schema.String },
	PressedJumpKey: { key: Schema.String },
})

/** The rows a group shows: all, or folded, only the open one and those that need the person. */
const shownRows = (group: WorkspaceGroup, current: string | undefined) =>
	group.collapsed === true
		? group.workspaces.filter(
				(w) => w.id === current || w.status === "waiting" || w.unread === true,
			)
		: group.workspaces

/** A group's rows as drawn: folded or not, and its working agents folded unless the person opened them. */
const visibleRows = (
	group: WorkspaceGroup,
	props: WorkspaceListProps,
	unfolded: ReadonlyArray<string>,
) => {
	const rows = shownRows(group, props.current)
	return props.display?.foldWorking === true && !unfolded.includes(group.id)
		? foldWorking(rows, props.current)
		: { rows, folded: 0 }
}

const findRow = (props: WorkspaceListProps, id: string) =>
	props.groups.flatMap((g) => g.workspaces).find((w) => w.id === id)

const WorkspaceListAgent = Agent.contract({
	component: "WorkspaceList",
	message: WorkspaceListMessage,
	id: (props: WorkspaceListProps) => props.agentId ?? `workspaces:${props.label}`,
	label: (_model: { readonly unfolded: ReadonlyArray<string> }, props) => props.label,
	snapshot: {
		schema: Schema.Struct({
			current: Schema.NullOr(Schema.String),
			groups: Schema.Array(
				Schema.Struct({
					id: Schema.String,
					name: Schema.String,
					workspaces: Schema.Array(
						Schema.Struct({
							id: Schema.String,
							title: Schema.String,
							branch: Schema.String,
							status: Schema.String,
							unread: Schema.Boolean,
						}),
					),
				}),
			),
		}),
		from: (_model, props) => ({
			current: props.current ?? null,
			groups: props.groups.map((g) => ({
				id: g.id,
				name: g.name,
				workspaces: g.workspaces.map((w) => ({
					id: w.id,
					title: w.title,
					branch: w.branch,
					status: w.status,
					unread: w.unread === true,
				})),
			})),
		}),
	},
	actions: {
		ClickedGroup: {
			description: "Fold or unfold a repository's workspaces, by the group id",
			consequential: false,
		},
		ClickedNew: {
			description: "Start a workspace in a repository, by the group id",
			consequential: false,
		},
		ClickedDone: {
			description: "Mark a workspace done, by its id",
			consequential: false,
			enabled: (_m, props) => actionsOf(props).includes("done"),
			targetOf: (_m, props, m: { readonly workspace: string }) => {
				const row = findRow(props, m.workspace)
				return row === undefined ? null : { workspace: row.id, title: row.title }
			},
		},
		ClickedPin: {
			description: "Pin a workspace to the top of the list, or let it go, by its id",
			consequential: false,
			enabled: (_m, props) => actionsOf(props).includes("pin"),
			targetOf: (_m, props, m: { readonly workspace: string }) => {
				const row = findRow(props, m.workspace)
				return row === undefined ? null : { workspace: row.id, title: row.title }
			},
		},
		ClickedPick: {
			description: "Pick or unpick a workspace while picking several, by its id",
			consequential: false,
			enabled: (_m, props) => props.selected !== undefined,
			targetOf: (_m, props, m: { readonly workspace: string }) => {
				const row = findRow(props, m.workspace)
				return row === undefined ? null : { workspace: row.id, title: row.title }
			},
		},
		ClickedArchive: {
			description: "Archive a workspace, by its id",
			consequential: true,
			enabled: (_m, props) => actionsOf(props).includes("archive"),
			targetOf: (_m, props, m: { readonly workspace: string }) => {
				const row = findRow(props, m.workspace)
				return row === undefined ? null : { workspace: row.id, title: row.title }
			},
		},
	},
})

const styles = stylex.create({
	root: { display: "flex", flexDirection: "column", gap: space.lg, minWidth: 0 },
	group: { display: "flex", flexDirection: "column", gap: 1, margin: 0, padding: 0 },
	groupHead: { display: "flex", alignItems: "center", gap: space.xxs, minWidth: 0 },
	heading: { margin: 0, flexGrow: 1, minWidth: 0, fontSize: "inherit", fontWeight: "inherit" },
	groupButton: {
		display: "flex",
		alignItems: "center",
		gap: space.xs,
		inlineSize: "100%",
		minWidth: 0,
		minBlockSize: {
			default: `calc(${density.control} - 4px)`,
			"@media (pointer: coarse)": density.control,
		},
		paddingInline: space.sm,
		borderWidth: 0,
		borderRadius: corner.control,
		backgroundColor: {
			default: "transparent",
			"@media (hover: hover) and (pointer: fine)": {
				default: "transparent",
				":hover": color.hover,
			},
		},
		color: color.muted,
		fontFamily: "inherit",
		fontSize: font.xs,
		fontWeight: weight.semibold,
		textAlign: "start",
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: `calc(-1 * ${stroke.focusGap})`,
	},
	// 24px to press, in the room a chevron takes
	foldOnly: {
		display: "flex",
		alignItems: "center",
		justifyContent: "center",
		flexShrink: 0,
		width: 24,
		height: 24,
		marginInlineStart: -6,
		marginInlineEnd: `calc(-1 * ${space.xs})`,
		padding: 0,
		borderWidth: 0,
		backgroundColor: "transparent",
		color: "inherit",
		cursor: "pointer",
	},
	groupName: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
	groupLink: { minWidth: 24, lineHeight: "24px" },
	groupCount: {
		marginInlineStart: "auto",
		color: color.faint,
		fontWeight: weight.regular,
		fontVariantNumeric: "tabular-nums",
	},
	chevron: {
		flexShrink: 0,
		color: color.faint,
		transitionProperty: "transform",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.easeOut,
	},
	chevronClosed: { transform: "rotate(-90deg)" },
	list: {
		display: "flex",
		flexDirection: "column",
		gap: 1,
		margin: 0,
		padding: 0,
		listStyle: "none",
	},
	item: { position: "relative", minWidth: 0 },
	itemUnder: { marginInlineStart: space.lg },
	row: {
		display: "grid",
		gridTemplateColumns: "16px minmax(0, 1fr) auto",
		columnGap: space.md,
		rowGap: 1,
		alignItems: "center",
		minWidth: 0,
		paddingInline: space.md,
		paddingBlock: { default: space.sm, "@media (pointer: coarse)": space.md },
		borderRadius: corner.control,
		color: color.muted,
		backgroundColor: {
			default: "transparent",
			"@media (hover: hover) and (pointer: fine)": {
				default: "transparent",
				":hover": color.hover,
			},
		},
		textDecoration: "none",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: `calc(-1 * ${stroke.focusGap})`,
		WebkitTapHighlightColor: "transparent",
	},
	// a row while picking: a button that looks like the link it was
	rowPick: {
		inlineSize: "100%",
		borderWidth: 0,
		fontFamily: "inherit",
		textAlign: "start",
		cursor: "pointer",
	},
	rowPicked: {
		backgroundColor: {
			default: tint.accentWash,
			"@media (hover: hover) and (pointer: fine)": {
				default: tint.accentWash,
				":hover": tint.accentSoft,
			},
		},
	},
	box: {
		display: "grid",
		placeItems: "center",
		inlineSize: 14,
		blockSize: 14,
		borderRadius: corner.tag,
		borderWidth: stroke.control,
		borderStyle: "solid",
		borderColor: color.lineStrong,
		color: color.accentFg,
	},
	boxOn: { borderColor: color.accent, backgroundColor: color.accent },
	boxCheck: { inlineSize: 10, blockSize: 10 },
	rowCurrent: {
		backgroundColor: {
			default: color.selected,
			"@media (hover: hover) and (pointer: fine)": {
				default: color.selected,
				":hover": color.selected,
			},
		},
	},
	glyph: { display: "grid", placeItems: "center", gridRow: "1", color: color.faint },
	// regular, as every sidebar's rows are: an unread row is told by its dot, and aloud by "unread"
	title: {
		gridRow: "1",
		gridColumn: "2",
		minWidth: 0,
		fontSize: font.sm,
		fontWeight: weight.regular,
		color: color.fg,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	// at the row's end, as the time under it is: the column is as wide as the wider of the two,
	// so a dot at its start stood further left beside "13m" than beside "2h"
	stat: {
		gridRow: "1",
		gridColumn: "3",
		display: "flex",
		alignItems: "center",
		justifyContent: "flex-end",
		gap: space.xs,
	},
	sub: {
		gridRow: "2",
		gridColumn: "2",
		display: "flex",
		alignItems: "center",
		gap: space.xs,
		minWidth: 0,
		fontSize: font.xs,
		color: color.faint,
		whiteSpace: "nowrap",
	},
	owner: {
		flexShrink: 0,
		maxWidth: "50%",
		overflow: "hidden",
		textOverflow: "ellipsis",
		color: color.muted,
	},
	subText: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" },
	branch: {
		flexShrink: 1,
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		fontFamily: family.mono,
	},
	age: {
		gridRow: "2",
		gridColumn: "3",
		justifySelf: "end",
		fontSize: font.xs,
		color: color.faint,
		fontVariantNumeric: "tabular-nums",
		whiteSpace: "nowrap",
	},
	// Archive takes the age's place while it shows, rather than covering half of it
	ageGives: {
		opacity: {
			default: 1,
			[stylex.when.ancestor(":hover", workspaceRow)]: {
				default: null,
				"@media (hover: hover) and (pointer: fine)": 0,
			},
			[stylex.when.ancestor(":has(:focus-visible)", workspaceRow)]: 0,
		},
		transitionProperty: "opacity",
		transitionDuration: motion.fast,
	},
	needs: { color: color.warning, fontWeight: weight.medium },
	bad: { color: color.danger, fontWeight: weight.medium },
	good: { color: color.success, fontWeight: weight.medium },
	done: { color: color.done },
	// what is the person's to read: the unread dot's color
	news: { color: color.info, fontWeight: weight.medium },
	unread: {
		flexShrink: 0,
		inlineSize: 7,
		blockSize: 7,
		borderRadius: corner.pill,
		backgroundColor: color.info,
	},
	// done and archive take the age's place on hover or keyboard focus
	actions: {
		position: "absolute",
		insetInlineEnd: space.xs,
		insetBlockEnd: space.xs,
		display: "flex",
		gap: space.xxs,
		opacity: {
			default: 0,
			[stylex.when.ancestor(":hover", workspaceRow)]: {
				default: null,
				"@media (hover: hover) and (pointer: fine)": 1,
			},
			// a keyboard's focus shows them; a click that leaves the row focused doesn't keep them up
			[stylex.when.ancestor(":has(:focus-visible)", workspaceRow)]: 1,
			"@media (hover: none)": 0,
		},
		pointerEvents: {
			default: "none",
			[stylex.when.ancestor(":hover", workspaceRow)]: {
				default: null,
				"@media (hover: hover) and (pointer: fine)": "auto",
			},
			[stylex.when.ancestor(":has(:focus-visible)", workspaceRow)]: "auto",
		},
		transitionProperty: "opacity",
		transitionDuration: motion.fast,
	},
	action: {
		display: "grid",
		placeItems: "center",
		inlineSize: { default: density.chip, "@media (pointer: coarse)": density.row },
		blockSize: { default: density.chip, "@media (pointer: coarse)": density.row },
		padding: 0,
		borderWidth: 0,
		borderRadius: corner.tag,
		backgroundColor: {
			default: color.selected,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.lineStrong },
		},
		color: {
			default: color.muted,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.fg },
		},
		cursor: "pointer",
		transform: { default: "none", ":active": `scale(${motion.press})` },
		transitionProperty: "transform, background-color, color",
		transitionDuration: motion.fast,
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
	},
	working: { color: color.faint },
	newRow: {
		display: "flex",
		alignItems: "center",
		gap: space.md,
		inlineSize: "100%",
		minBlockSize: { default: `calc(${density.row} - 6px)`, "@media (pointer: coarse)": 44 },
		paddingInline: space.md,
		borderWidth: 0,
		borderRadius: corner.control,
		backgroundColor: {
			default: "transparent",
			"@media (hover: hover) and (pointer: fine)": {
				default: "transparent",
				":hover": color.hover,
			},
		},
		color: {
			default: color.muted,
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.fg },
		},
		fontFamily: "inherit",
		fontSize: font.sm,
		textAlign: "start",
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: `calc(-1 * ${stroke.focusGap})`,
		transform: { default: "none", ":active": `scale(${motion.press})` },
		transitionProperty: "transform, background-color, color",
		transitionDuration: motion.fast,
	},
	newLabel: { flexGrow: 1 },
	kbd: { display: { default: "inline-flex", "@media (pointer: coarse)": "none" } },
	// an empty group sits in the sidebar: it keeps the rows' inset, not a region's
	empty: {
		margin: 0,
		paddingBlock: space.xs,
		paddingInline: space.md,
		color: color.faint,
		fontSize: font.xs,
	},
})

const paths = {
	branch:
		"M5 3v10M5 3a1.5 1.5 0 1 0 0 .01M11 5.5a1.5 1.5 0 1 0 0-.01M11 7v.5A2.5 2.5 0 0 1 8.5 10H5M5 13a1.5 1.5 0 1 0 0-.01",
	waiting: "M8 4.5v4M8 11h.01M8 1.5l6.5 12h-13z",
	failed: "m5 5 6 6M11 5l-6 6",
	ready: "m4 8.5 2.5 2.5L12 5",
	merged:
		"M5 3v10M11 13V9A4 4 0 0 0 7 5H5M5 3a1.5 1.5 0 1 0 0 .01M5 13a1.5 1.5 0 1 0 0 .01M11 13a1.5 1.5 0 1 0 0 .01",
	conflicts: "M3.5 3.5 8 8m0 0 4.5 4.5M8 8l4.5-4.5M8 8l-4.5 4.5",
	stopped: "M5 5h6v6H5z",
	queued: "M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM8 5v3l2 1.5",
	rested: "M2.5 3.5h11v7.5H7.5L4.5 13.5V11h-2z",
	done: "M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM5.5 8.2l1.7 1.7 3.3-3.6",
	chevron: "m4 6 4 4 4-4",
	plus: "M8 3v10M3 8h10",
	archive: "M2.5 3.5h11v3h-11zM3.5 6.5v6h9v-6M6.5 9h3",
	pin: "M6 2.5h4M7 2.5v4L4.5 9h7L9 6.5v-4M8 9v4.5",
}

const Glyph = <M>(h: Html.H<M>, d: string, ...style: ReadonlyArray<Style>) =>
	h.svg
		.attrs({
			width: "14",
			height: "14",
			viewBox: "0 0 16 16",
			fill: "none",
			"aria-hidden": "true",
			...sx(...style),
		})
		.children(
			h.path.attrs({
				d,
				stroke: "currentColor",
				"stroke-width": "1.5",
				"stroke-linecap": "round",
				"stroke-linejoin": "round",
				...sx(iconStroke.w150),
			}),
		)

/** The mark at a row's start: what the agent is doing, at a glance. */
export const WorkspaceGlyph = <M>(h: Html.H<M>, status: WorkspaceStatus) => {
	switch (status) {
		case "setup":
		case "running":
		case "checks":
			return Spinner(h, statusWords[status])
		case "waiting":
			return Glyph(h, paths.waiting, styles.needs)
		case "failed":
			return Glyph(h, paths.failed, styles.bad)
		case "conflicts":
			return Glyph(h, paths.conflicts, styles.needs)
		case "ready":
			return Glyph(h, paths.ready, styles.good)
		case "merged":
			return Glyph(h, paths.merged, styles.done)
		case "stopped":
			return Glyph(h, paths.stopped)
		case "idle":
			return Glyph(h, paths.branch)
		case "queued":
			return Glyph(h, paths.queued)
		case "rested":
			return Glyph(h, paths.rested, styles.news)
		case "done":
			return Glyph(h, paths.done)
	}
}

const TONES: Record<StatusTone, Style | null> = {
	plain: null,
	needs: styles.needs,
	bad: styles.bad,
	good: styles.good,
	done: styles.done,
	news: styles.news,
}
const toneOf = (status: WorkspaceStatus) => TONES[statusTone[status]]

/** "Dark mode for settings, needs you, unread, 297 lines added, 2 removed": what a row says aloud. */
const spoken = (row: WorkspaceRow) =>
	[
		row.title,
		row.owner ?? null,
		// what the row shows beside its mark: its own words when it has them, else the status's
		row.activity ?? (statusWords[row.status] === "" ? null : statusWords[row.status].toLowerCase()),
		row.unread === true ? "unread" : null,
		row.additions !== undefined || row.deletions !== undefined
			? diffStatText(row.additions ?? 0, row.deletions ?? 0)
			: null,
		// "now" stands by itself: it is not an age that is "ago"
		row.age === undefined || row.age === "" ? null : row.age === "now" ? "now" : `${row.age} ago`,
	]
		.filter((p) => p !== null)
		.join(", ")

export const WorkspaceList = /* @__PURE__ */ Html.component({
	name: "WorkspaceList",
	props: WorkspaceListProps,
	/** the groups whose folded working agents the person opened */
	model: Schema.Struct({ unfolded: Schema.Array(Schema.String) }),
	message: WorkspaceListMessage,
	events: WorkspaceListEvents,
	reads: { locale: localeSource },
}).make({
	init: () => ({ unfolded: [] }),
	subscriptions: ($) => [
		WorkspaceListAgent($),
		HtmlSubscription.onDocument(
			"keydown",
			({ key, alt, ctrl, meta, shift, defaultPrevented, composing }) =>
				alt &&
				!ctrl &&
				!meta &&
				!shift &&
				!defaultPrevented &&
				!composing &&
				(key === "ArrowUp" || key === "ArrowDown")
					? WorkspaceListMessage.PressedJumpKey({ key })
					: undefined,
			{ preventDefault: true },
		),
	],
	update: {
		ClickedGroup: ($, { group }) => {
			const found = $.props.groups.find((g) => g.id === group)
			return found === undefined
				? $.model
				: $.emit(
						WorkspaceListEvents.RequestedToggleGroup({
							group,
							collapsed: found.collapsed !== true,
						}),
					)
		},
		ClickedNew: ($, { group }) =>
			$.props.groups.some((g) => g.id === group && g.readOnly !== true)
				? $.emit(WorkspaceListEvents.RequestedNew({ group }))
				: $.model,
		ClickedArchive: ($, { workspace }) =>
			actionsOf($.props).includes("archive") && findRow($.props, workspace) !== undefined
				? $.emit(WorkspaceListEvents.RequestedArchive({ workspace }))
				: $.model,
		ClickedPin: ($, { workspace }) => {
			const row = actionsOf($.props).includes("pin") ? findRow($.props, workspace) : undefined
			return row === undefined || row.pinned === undefined
				? $.model
				: $.emit(WorkspaceListEvents.RequestedPin({ workspace, pinned: row.pinned !== true }))
		},
		ClickedDone: ($, { workspace }) =>
			actionsOf($.props).includes("done") && findRow($.props, workspace) !== undefined
				? $.emit(WorkspaceListEvents.RequestedDone({ workspace }))
				: $.model,
		ClickedPick: ($, { workspace }) =>
			$.props.selected !== undefined && findRow($.props, workspace) !== undefined
				? $.emit(
						WorkspaceListEvents.RequestedPick({
							workspace,
							picked: !$.props.selected.includes(workspace),
						}),
					)
				: $.model,
		ClickedWorking: ($, { group }) =>
			$.evolve({ unfolded: (u) => (u.includes(group) ? u : [...u, group]) }),
		PressedJumpKey: ($, { key }) => {
			const rows = $.props.groups.flatMap((g) => visibleRows(g, $.props, $.model.unfolded).rows)
			if (rows.length === 0) {
				return $.model
			}
			const at = rows.findIndex((r) => r.id === $.props.current)
			const next =
				at < 0
					? rows[key === "ArrowUp" ? rows.length - 1 : 0]
					: rows[(at + (key === "ArrowUp" ? -1 : 1) + rows.length) % rows.length]
			return next === undefined || next.id === $.props.current
				? $.model
				: $.emit(WorkspaceListEvents.RequestedOpen({ workspace: next.id, href: next.href }))
		},
	},
	view: (h, model) => {
		const props = h.props
		const firstOpen = props.groups.findIndex((g) => g.readOnly !== true)
		const picking = props.selected !== undefined
		// while picking, a row only picks: no hover actions
		const actions: ReadonlyArray<WorkspaceAction> = picking
			? []
			: actionsOf(props).filter((a) => a !== "select")
		const facts: ReadonlyArray<WorkspaceFact> = props.display?.facts ?? [
			"activity",
			"branch",
			"change",
			"age",
			"owner",
		]
		const shows = (fact: WorkspaceFact) => facts.includes(fact)
		return h.nav.attrs({ "aria-label": props.label, ...sx(styles.root) }).children(
			props.groups.map((group, index) => {
				const { rows, folded } = visibleRows(group, props, model.unfolded)
				const collapsed = group.collapsed === true
				const listId = h.id(`group-${group.id}`)
				return h.section
					.key(group.id)
					.attrs(sx(styles.group))
					.children(
						h.div.attrs(sx(styles.groupHead)).children(
							h.h3.attrs(sx(styles.heading)).children(
								group.href !== undefined
									? // the name is a link to the group's page, so the fold is its own button beside it
										h.div.attrs(sx(styles.groupButton)).children(
											h.button
												.attrs({
													type: "button",
													"aria-label": group.name,
													"aria-expanded": `${!collapsed}`,
													"aria-controls": listId,
													...sx(styles.foldOnly),
												})
												.on("click", WorkspaceListMessage.ClickedGroup({ group: group.id }))
												.children(
													Glyph(
														h,
														paths.chevron,
														styles.chevron,
														collapsed && styles.chevronClosed,
													),
												),
											h.a
												.attrs({ href: group.href, ...sx(styles.groupName, styles.groupLink) })
												.children(group.name),
											collapsed &&
												h.span
													.attrs(sx(styles.groupCount))
													.children(String(group.workspaces.length)),
										)
									: h.button
											.attrs({
												type: "button",
												"aria-expanded": `${!collapsed}`,
												"aria-controls": listId,
												...sx(styles.groupButton),
											})
											.on("click", WorkspaceListMessage.ClickedGroup({ group: group.id }))
											.children(
												Glyph(h, paths.chevron, styles.chevron, collapsed && styles.chevronClosed),
												h.span.attrs(sx(styles.groupName)).children(group.name),
												collapsed &&
													h.span
														.attrs(sx(styles.groupCount))
														.children(String(group.workspaces.length)),
											),
							),
						),
						h.ul.attrs({ id: listId, "aria-label": group.name, ...sx(styles.list) }).children(
							rows.map((row) => {
								const current = row.id === props.current
								const words = shows("activity") ? (row.activity ?? statusWords[row.status]) : ""
								const hasStat =
									shows("change") && (row.additions !== undefined || row.deletions !== undefined)
								const owner = shows("owner") ? row.owner : undefined
								const on = props.selected?.includes(row.id) === true
								const inside = Spoken(
									h,
									spoken(row),
									h.span
										.attrs(sx(styles.glyph))
										.children(
											picking
												? h.span
														.attrs(sx(styles.box, on && styles.boxOn))
														.children(on && Glyph(h, paths.ready, styles.boxCheck))
												: WorkspaceGlyph(h, row.status),
										),
									h.span.attrs(sx(styles.title)).children(row.title),
									h.span.attrs(sx(styles.stat)).children(
										row.unread === true &&
											h.span.attrs({ "aria-hidden": "true", ...sx(styles.unread) }),
										hasStat &&
											DiffStat(h, {
												additions: row.additions ?? 0,
												deletions: row.deletions ?? 0,
												boxed: true,
											}),
									),
									(owner !== undefined || words !== "" || shows("branch")) &&
										h.span
											.attrs(sx(styles.sub))
											.children(
												owner !== undefined && [
													h.span.attrs({ title: owner, ...sx(styles.owner) }).children(owner),
													(words !== "" || shows("branch")) &&
														h.span.attrs({ "aria-hidden": "true" }).children("·"),
												],
												words !== ""
													? h.span.attrs(sx(styles.subText, toneOf(row.status))).children(words)
													: shows("branch") && h.span.attrs(sx(styles.branch)).children(row.branch),
											),
									shows("age") &&
										row.age !== undefined &&
										h.span
											.attrs(sx(styles.age, actions.length > 0 && styles.ageGives))
											.children(row.age),
								)
								return h.li
									.key(row.id)
									.attrs(sx(styles.item, row.under === true && styles.itemUnder, workspaceRow))
									.children(
										picking
											? h.button
													.attrs({
														type: "button",
														role: "checkbox",
														"aria-checked": `${on}`,
														...sx(styles.row, styles.rowPick, on && styles.rowPicked),
													})
													.on("click", WorkspaceListMessage.ClickedPick({ workspace: row.id }))
													.children(...inside)
											: h.a
													.attrs({
														href: row.href,
														"aria-current": current ? "page" : undefined,
														...sx(styles.row, current && styles.rowCurrent),
													})
													.children(...inside),
										actions.length > 0 &&
											h.span.attrs(sx(styles.actions)).children(
												actions.includes("done") &&
													h.button
														.attrs({
															type: "button",
															"aria-label": t(h, "workspaceList.doneTitle", { title: row.title }),
															title: t(h, "workspaceList.done"),
															...sx(styles.action),
														})
														.on("click", WorkspaceListMessage.ClickedDone({ workspace: row.id }))
														.children(Glyph(h, paths.ready)),
												actions.includes("pin") &&
													row.pinned !== undefined &&
													h.button
														.attrs({
															type: "button",
															"aria-pressed": `${row.pinned === true}`,
															"aria-label": t(
																h,
																row.pinned === true
																	? "workspaceList.unpinTitle"
																	: "workspaceList.pinTitle",
																{ title: row.title },
															),
															title: t(
																h,
																row.pinned === true ? "workspaceList.unpin" : "workspaceList.pin",
															),
															...sx(styles.action),
														})
														.on("click", WorkspaceListMessage.ClickedPin({ workspace: row.id }))
														.children(Glyph(h, paths.pin)),
												actions.includes("archive") &&
													h.button
														.attrs({
															type: "button",
															"aria-label": t(h, "workspaceList.archiveTitle", {
																title: row.title,
															}),
															title: t(h, "workspaceList.archive"),
															...sx(styles.action),
														})
														.on("click", WorkspaceListMessage.ClickedArchive({ workspace: row.id }))
														.children(Glyph(h, paths.archive)),
											),
									)
							}),
							folded > 0 &&
								h.li
									.key("working")
									.attrs(sx(styles.item))
									.children(
										h.button
											.attrs({
												type: "button",
												"aria-label": t(h, "workspaceList.showWorking", {
													agents: countLabel(h, folded, "agent"),
												}),
												...sx(styles.newRow, styles.working),
											})
											.on("click", WorkspaceListMessage.ClickedWorking({ group: group.id }))
											.children(
												Spinner(h, ""),
												h.span.attrs(sx(styles.newLabel)).children(
													t(h, "workspaceList.working", {
														agents: countLabel(h, folded, "agent"),
													}),
												),
											),
									),
						),
						!collapsed &&
							group.workspaces.length === 0 &&
							h.p.attrs(sx(styles.empty)).children(t(h, "workspaceList.noWorkspacesYet")),
						!collapsed &&
							group.readOnly !== true &&
							h.button
								.attrs({ type: "button", ...sx(styles.newRow) })
								.on("click", WorkspaceListMessage.ClickedNew({ group: group.id }))
								.children(
									Glyph(h, paths.plus),
									h.span
										.attrs(sx(styles.newLabel))
										.children(props.newRowLabel ?? t(h, "workspaceList.newWorkspace")),
									index === firstOpen &&
										props.newShortcut !== undefined &&
										h.span
											.attrs({ "aria-hidden": "true", ...sx(styles.kbd) })
											.children(Kbd(h, props.newShortcut, { size: "sm" })),
								),
					)
			}),
		)
	},
})

export interface WorkspaceDisplayMenuOptions<M> {
	readonly key?: string
	readonly display: WorkspaceDisplay
	readonly onChange: (display: WorkspaceDisplay) => M
	/** the parts the menu offers: every part by default; a list leaves out what it doesn't honor */
	readonly sections?: ReadonlyArray<DisplaySection>
	/** "worded": a quiet "Display" row, for a list whose menu stands among its rows rather than on a heading's line */
	readonly look?: "icon" | "worded"
	/** the ways Grouping offers, when not all: and what grouping by repository is called there */
	readonly grouping?: GroupingOffers
}

/** The Display menu for a Workspace List: grouping, order, folding working agents, archiving finished ones, the facts rows show. */
export const WorkspaceDisplayMenu = <M>(h: Html.H<M>, o: WorkspaceDisplayMenuOptions<M>) => {
	const changed = (next: WorkspaceDisplay | undefined) =>
		next === undefined ? undefined : o.onChange(next)
	return Menu(h, {
		...(o.key === undefined ? {} : { key: o.key }),
		props: {
			label: t(h, "workspaceList.display"),
			emphasis: "ghost",
			size: "sm",
			...(o.look === "worded"
				? { quiet: true, align: "start" as const }
				: { iconOnly: true, icon: "sliders", align: "end" as const }),
			entries: entriesOf(o.display, (key, vars) => t(h, key, vars), o.sections, o.grouping),
		},
		onEmit: only({
			RequestedPickRadio: ({ group, value }) =>
				changed(pickedOf(o.display, { _tag: "RequestedPickRadio", group, value })),
			RequestedToggle: ({ value, checked }) =>
				changed(pickedOf(o.display, { _tag: "RequestedToggle", value, checked })),
		}),
	})
}
