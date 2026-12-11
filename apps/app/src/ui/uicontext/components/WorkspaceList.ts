import { UiSchema } from "effect/ui"
import { Html, HtmlSubscription } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import * as Agent from "./agent/Agent.ts"
import { Kbd } from "./Kbd.ts"
import { type Style, sx } from "./Sx.ts"
import { color, font, motion, space, corner, elevation } from "./tokens.stylex.ts"
import { DiffStat, diffStatText } from "./DiffStat.ts"
import { Spinner } from "./ToolCallGroup.ts"

// K-WORKSPACE-LIST: the sidebar of an app that runs many agents at once, each in its own workspace
// (a branch or a worktree), grouped by repository. A row says what the workspace is, where its agent
// is and how big its change is, so attention goes only where it's needed: a turning arc while the
// agent works, "Needs you" when it waits on an answer, "Checks failed", "Ready to merge", "Merged",
// a dot when there's something new to read, and the change as "+297 −2". Archive sits on the row
// and shows on hover or focus. Alt+Up and Alt+Down move to the workspace before or after from
// anywhere on the page. Everything is a request: the app owns the workspaces and where a row goes.
//
//   WorkspaceList(h, { props: { label: "Workspaces", groups, current: "ws-4" },
//     onEmit: { RequestedOpen: ..., RequestedArchive: ..., RequestedNew: ..., RequestedToggleGroup: ... } })

export const WorkspaceStatus = Schema.Literals(["setup", "running", "waiting", "checks", "failed", "conflicts", "ready", "merged", "idle", "stopped"])
export type WorkspaceStatus = typeof WorkspaceStatus.Type

export const WorkspaceRow = Schema.Struct({
	id: Schema.String,
	/** what the agent is working on: "Dark mode for settings" */
	title: Schema.String,
	branch: Schema.String,
	/** a printed route */
	href: Schema.String,
	status: WorkspaceStatus,
	/** the sub-line's words, in place of the status's own: "Editing client.ts", "Run the migration?" */
	activity: Schema.optional(Schema.String),
	/** the agent did something the person hasn't read yet */
	unread: Schema.optional(Schema.Boolean),
	additions: Schema.optional(Schema.Number),
	deletions: Schema.optional(Schema.Number),
	/** how long ago it last changed, already formatted: "13m" */
	age: Schema.optional(Schema.String),
})
export type WorkspaceRow = typeof WorkspaceRow.Type

export const WorkspaceGroup = Schema.Struct({
	id: Schema.String,
	/** "fieldwork/web" */
	name: Schema.String,
	workspaces: Schema.Array(WorkspaceRow),
	collapsed: Schema.optional(Schema.Boolean),
	/** the group can't start a workspace (an archive): no New row */
	readOnly: Schema.optional(Schema.Boolean),
})
export type WorkspaceGroup = typeof WorkspaceGroup.Type

export const WorkspaceListProps = Schema.Struct({
	label: Schema.String,
	groups: Schema.Array(WorkspaceGroup),
	/** the open workspace's id */
	current: Schema.optional(Schema.String),
	/** the keys the app listens for to start a workspace, shown on the first New row: "N" */
	newShortcut: Schema.optional(Schema.String),
	/** what a row is called, for the New row and an empty group: "workspace" by default, "session" */
	noun: Schema.optional(Schema.String),
	/** rows can be archived */
	archivable: Schema.optional(Schema.Boolean),
	agentId: Schema.optional(Schema.String),
})
export type WorkspaceListProps = typeof WorkspaceListProps.Type

const WorkspaceListMessage = UiSchema.TaggedEnum({
	ClickedGroup: { group: Schema.String },
	ClickedNew: { group: Schema.String },
	ClickedArchive: { workspace: Schema.String },
	PressedJumpKey: { key: Schema.String },
})

export const WorkspaceListEvents = UiSchema.TaggedEnum({
	/** open a workspace: Alt+Up or Alt+Down asked for the one before or after */
	RequestedOpen: { workspace: Schema.String, href: Schema.String },
	RequestedArchive: { workspace: Schema.String },
	/** start a workspace in a repository */
	RequestedNew: { group: Schema.String },
	RequestedToggleGroup: { group: Schema.String, collapsed: Schema.Boolean },
})

/** What a status says, and whether it asks for the person. */
export const statusWords: Record<WorkspaceStatus, string> = {
	setup: "Setting up",
	running: "Working",
	waiting: "Needs you",
	checks: "Checks running",
	failed: "Checks failed",
	conflicts: "Conflicts",
	ready: "Ready to merge",
	merged: "Merged",
	idle: "",
	stopped: "Stopped",
}

/** The rows a group shows: all, or folded, only the open one and those that need the person. */
const shownRows = (group: WorkspaceGroup, current: string | undefined) =>
	group.collapsed === true ? group.workspaces.filter((w) => w.id === current || w.status === "waiting" || w.unread === true) : group.workspaces

const findRow = (props: WorkspaceListProps, id: string) => props.groups.flatMap((g) => g.workspaces).find((w) => w.id === id)

const WorkspaceListAgent = Agent.contract({
	component: "WorkspaceList",
	message: WorkspaceListMessage,
	id: (props: WorkspaceListProps) => props.agentId ?? `workspaces:${props.label}`,
	label: (_model: Record<string, never>, props) => props.label,
	snapshot: {
		schema: Schema.Struct({
			current: Schema.NullOr(Schema.String),
			groups: Schema.Array(Schema.Struct({
				id: Schema.String,
				name: Schema.String,
				workspaces: Schema.Array(Schema.Struct({ id: Schema.String, title: Schema.String, branch: Schema.String, status: Schema.String, unread: Schema.Boolean })),
			})),
		}),
		from: (_model, props) => ({
			current: props.current ?? null,
			groups: props.groups.map((g) => ({
				id: g.id,
				name: g.name,
				workspaces: g.workspaces.map((w) => ({ id: w.id, title: w.title, branch: w.branch, status: w.status, unread: w.unread === true })),
			})),
		}),
	},
	actions: {
		ClickedGroup: { description: "Fold or unfold a repository's workspaces, by the group id", consequential: false },
		ClickedNew: { description: "Start a workspace in a repository, by the group id", consequential: false },
		ClickedArchive: {
			description: "Archive a workspace, by its id",
			consequential: true,
			enabled: (_m, props) => props.archivable === true,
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
		minBlockSize: { default: 28, "@media (pointer: coarse)": 40 },
		paddingInline: space.sm,
		borderWidth: 0,
		borderRadius: corner.control,
		backgroundColor: { default: "transparent", "@media (hover: hover)": { default: "transparent", ":hover": color.hover } },
		color: color.muted,
		fontFamily: "inherit",
		fontSize: font.xs,
		fontWeight: 600,
		textAlign: "start",
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
		outlineOffset: -2,
	},
	groupName: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
	groupCount: { marginInlineStart: "auto", color: color.faint, fontWeight: 400, fontVariantNumeric: "tabular-nums" },
	chevron: { flexShrink: 0, color: color.faint, transitionProperty: "transform", transitionDuration: motion.fast, transitionTimingFunction: motion.easeOut },
	chevronClosed: { transform: "rotate(-90deg)" },
	list: { display: "flex", flexDirection: "column", gap: 1, margin: 0, padding: 0, listStyle: "none" },
	item: { position: "relative", minWidth: 0 },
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
		backgroundColor: { default: "transparent", "@media (hover: hover)": { default: "transparent", ":hover": color.hover } },
		textDecoration: "none",
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
		outlineOffset: -2,
		WebkitTapHighlightColor: "transparent",
	},
	rowCurrent: { backgroundColor: { default: color.selected, "@media (hover: hover)": { default: color.selected, ":hover": color.selected } } },
	glyph: { display: "grid", placeItems: "center", gridRow: "1", color: color.faint },
	title: { gridRow: "1", gridColumn: "2", minWidth: 0, fontSize: font.sm, fontWeight: 500, color: color.fg, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
	titleUnread: { fontWeight: 650 },
	stat: { gridRow: "1", gridColumn: "3", display: "flex", alignItems: "center", gap: space.xs },
	sub: { gridRow: "2", gridColumn: "2", display: "flex", alignItems: "center", gap: space.xs, minWidth: 0, fontSize: font.xs, color: color.faint, whiteSpace: "nowrap" },
	subText: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" },
	branch: { flexShrink: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", fontFamily: font.mono },
	age: { gridRow: "2", gridColumn: "3", justifySelf: "end", fontSize: font.xs, color: color.faint, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" },
	needs: { color: color.warning, fontWeight: 500 },
	bad: { color: color.danger, fontWeight: 500 },
	good: { color: color.success, fontWeight: 500 },
	done: { color: color.done },
	unread: { flexShrink: 0, inlineSize: 7, blockSize: 7, borderRadius: corner.pill, backgroundColor: color.info },
	archive: {
		position: "absolute",
		insetInlineEnd: space.xs,
		insetBlockEnd: space.xs,
		display: "grid",
		placeItems: "center",
		inlineSize: { default: 24, "@media (pointer: coarse)": 36 },
		blockSize: { default: 24, "@media (pointer: coarse)": 36 },
		padding: 0,
		borderWidth: 0,
		borderRadius: corner.tag,
		backgroundColor: { default: color.selected, ":hover": color.lineStrong },
		color: { default: color.muted, ":hover": color.fg },
		cursor: "pointer",
		opacity: {
			default: 0,
			[stylex.when.ancestor(":hover")]: 1,
			[stylex.when.ancestor(":focus-within")]: 1,
			":focus-visible": 1,
			"@media (hover: none)": 0,
		},
		pointerEvents: { default: "none", [stylex.when.ancestor(":hover")]: "auto", [stylex.when.ancestor(":focus-within")]: "auto" },
		transitionProperty: "opacity",
		transitionDuration: motion.fast,
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	newRow: {
		display: "flex",
		alignItems: "center",
		gap: space.md,
		inlineSize: "100%",
		minBlockSize: { default: 30, "@media (pointer: coarse)": 44 },
		paddingInline: space.md,
		borderWidth: 0,
		borderRadius: corner.control,
		backgroundColor: { default: "transparent", "@media (hover: hover)": { default: "transparent", ":hover": color.hover } },
		color: { default: color.muted, ":hover": color.fg },
		fontFamily: "inherit",
		fontSize: font.sm,
		textAlign: "start",
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
		outlineOffset: -2,
		transform: { default: "none", ":active": `scale(${motion.press})` },
		transitionProperty: "transform, background-color, color",
		transitionDuration: motion.fast,
	},
	newLabel: { flexGrow: 1 },
	kbd: { display: { default: "inline-flex", "@media (pointer: coarse)": "none" } },
	empty: { margin: 0, paddingInline: space.md, paddingBlock: space.sm, fontSize: font.xs, color: color.faint },
})

const paths = {
	branch: "M5 3v10M5 3a1.5 1.5 0 1 0 0 .01M11 5.5a1.5 1.5 0 1 0 0-.01M11 7v.5A2.5 2.5 0 0 1 8.5 10H5M5 13a1.5 1.5 0 1 0 0-.01",
	waiting: "M8 4.5v4M8 11h.01M8 1.5l6.5 12h-13z",
	failed: "m5 5 6 6M11 5l-6 6",
	ready: "m4 8.5 2.5 2.5L12 5",
	merged: "M5 3v10M11 13V9A4 4 0 0 0 7 5H5M5 3a1.5 1.5 0 1 0 0 .01M5 13a1.5 1.5 0 1 0 0 .01M11 13a1.5 1.5 0 1 0 0 .01",
	conflicts: "M3.5 3.5 8 8m0 0 4.5 4.5M8 8l4.5-4.5M8 8l-4.5 4.5",
	stopped: "M5 5h6v6H5z",
	chevron: "m4 6 4 4 4-4",
	plus: "M8 3v10M3 8h10",
	archive: "M2.5 3.5h11v3h-11zM3.5 6.5v6h9v-6M6.5 9h3",
}

const Glyph = <M>(h: Html.H<M>, d: string, ...style: ReadonlyArray<Style>) =>
	h.svg.attrs({ width: "14", height: "14", viewBox: "0 0 16 16", fill: "none", "aria-hidden": "true", ...sx(...style) })
		.children(h.path.attrs({ d, stroke: "currentColor", "stroke-width": "1.5", "stroke-linecap": "round", "stroke-linejoin": "round" }))

/** The mark at a row's start: what the agent is doing, at a glance. */
export const WorkspaceGlyph = <M>(h: Html.H<M>, status: WorkspaceStatus) => {
	switch (status) {
		case "setup":
		case "running":
		case "checks":
			return Spinner(h, statusWords[status])
		case "waiting": return Glyph(h, paths.waiting, styles.needs)
		case "failed": return Glyph(h, paths.failed, styles.bad)
		case "conflicts": return Glyph(h, paths.conflicts, styles.needs)
		case "ready": return Glyph(h, paths.ready, styles.good)
		case "merged": return Glyph(h, paths.merged, styles.done)
		case "stopped": return Glyph(h, paths.stopped)
		case "idle": return Glyph(h, paths.branch)
	}
}

const toneOf = (status: WorkspaceStatus) =>
	status === "waiting" || status === "conflicts" ? styles.needs : status === "failed" ? styles.bad : status === "ready" ? styles.good : status === "merged" ? styles.done : null

/** "Dark mode for settings, needs you, unread, 297 lines added, 2 removed": what a row says aloud. */
const spoken = (row: WorkspaceRow) => [
	row.title,
	statusWords[row.status] === "" ? null : statusWords[row.status].toLowerCase(),
	row.activity ?? null,
	row.unread === true ? "unread" : null,
	row.additions !== undefined || row.deletions !== undefined ? diffStatText(row.additions ?? 0, row.deletions ?? 0) : null,
	row.age === undefined ? null : `${row.age} ago`,
].filter((p) => p !== null).join(", ")

export const WorkspaceList = Html.component({
	name: "WorkspaceList",
	props: WorkspaceListProps,
	model: Schema.Struct({}),
	message: WorkspaceListMessage,
	events: WorkspaceListEvents,
}).make({
	init: () => ({}),
	subscriptions: ($) => [
		WorkspaceListAgent($),
		HtmlSubscription.onDocument("keydown", ({ key, alt, ctrl, meta, shift, defaultPrevented, composing }) =>
			alt && !ctrl && !meta && !shift && !defaultPrevented && !composing && (key === "ArrowUp" || key === "ArrowDown")
				? WorkspaceListMessage.PressedJumpKey({ key })
				: undefined, { preventDefault: true }),
	],
	update: {
		ClickedGroup: ($, { group }) => {
			const found = $.props.groups.find((g) => g.id === group)
			return found === undefined ? $.model : $.emit(WorkspaceListEvents.RequestedToggleGroup({ group, collapsed: found.collapsed !== true }))
		},
		ClickedNew: ($, { group }) => ($.props.groups.some((g) => g.id === group && g.readOnly !== true) ? $.emit(WorkspaceListEvents.RequestedNew({ group })) : $.model),
		ClickedArchive: ($, { workspace }) => ($.props.archivable === true && findRow($.props, workspace) !== undefined ? $.emit(WorkspaceListEvents.RequestedArchive({ workspace })) : $.model),
		PressedJumpKey: ($, { key }) => {
			const rows = $.props.groups.flatMap((g) => shownRows(g, $.props.current))
			if (rows.length === 0) return $.model
			const at = rows.findIndex((r) => r.id === $.props.current)
			const next = at < 0 ? rows[key === "ArrowUp" ? rows.length - 1 : 0]! : rows[(at + (key === "ArrowUp" ? -1 : 1) + rows.length) % rows.length]!
			return next.id === $.props.current ? $.model : $.emit(WorkspaceListEvents.RequestedOpen({ workspace: next.id, href: next.href }))
		},
	},
	view: (h) => {
		const props = h.props
		const firstOpen = props.groups.findIndex((g) => g.readOnly !== true)
		return h.nav.attrs({ "aria-label": props.label, ...sx(styles.root) }).children(
			props.groups.map((group, index) => {
				const rows = shownRows(group, props.current)
				const collapsed = group.collapsed === true
				const listId = h.id(`group-${group.id}`)
				return h.section.key(group.id).attrs(sx(styles.group)).children(
					h.div.attrs(sx(styles.groupHead)).children(
						h.h3.attrs(sx(styles.heading)).children(
							h.button.attrs({ type: "button", "aria-expanded": `${!collapsed}`, "aria-controls": listId, ...sx(styles.groupButton) })
								.on("click", WorkspaceListMessage.ClickedGroup({ group: group.id }))
								.children(
									Glyph(h, paths.chevron, styles.chevron, collapsed && styles.chevronClosed),
									h.span.attrs(sx(styles.groupName)).children(group.name),
									collapsed && h.span.attrs(sx(styles.groupCount)).children(String(group.workspaces.length)),
								),
						),
					),
					h.ul.attrs({ id: listId, "aria-label": group.name, ...sx(styles.list) }).children(
						rows.map((row) => {
							const current = row.id === props.current
							const words = row.activity ?? statusWords[row.status]
							const hasStat = row.additions !== undefined || row.deletions !== undefined
							return h.li.key(row.id).attrs(sx(styles.item, stylex.defaultMarker())).children(
								h.a.attrs({ href: row.href, "aria-label": spoken(row), "aria-current": current ? "page" : undefined, ...sx(styles.row, current && styles.rowCurrent) }).children(
									h.span.attrs(sx(styles.glyph)).children(WorkspaceGlyph(h, row.status)),
									h.span.attrs(sx(styles.title, row.unread === true && styles.titleUnread)).children(row.title),
									h.span.attrs(sx(styles.stat)).children(
										row.unread === true && h.span.attrs({ "aria-hidden": "true", ...sx(styles.unread) }),
										hasStat && DiffStat(h, { additions: row.additions ?? 0, deletions: row.deletions ?? 0, boxed: true }),
									),
									h.span.attrs(sx(styles.sub)).children(
										words !== ""
											? h.span.attrs(sx(styles.subText, toneOf(row.status))).children(words)
											: h.span.attrs(sx(styles.branch)).children(row.branch),
									),
									row.age !== undefined && h.span.attrs(sx(styles.age)).children(row.age),
								),
								props.archivable === true && h.button.attrs({ type: "button", "aria-label": `Archive ${row.title}`, title: "Archive", ...sx(styles.archive) })
									.on("click", WorkspaceListMessage.ClickedArchive({ workspace: row.id }))
									.children(Glyph(h, paths.archive)),
							)
						}),
					),
					!collapsed && group.workspaces.length === 0 && h.p.attrs(sx(styles.empty)).children(`No ${h.props.noun ?? "workspace"}s yet.`),
					!collapsed && group.readOnly !== true && h.button.attrs({ type: "button", ...sx(styles.newRow) })
						.on("click", WorkspaceListMessage.ClickedNew({ group: group.id }))
						.children(
							Glyph(h, paths.plus),
							h.span.attrs(sx(styles.newLabel)).children(`New ${h.props.noun ?? "workspace"}`),
							index === firstOpen && props.newShortcut !== undefined && h.span.attrs({ "aria-hidden": "true", ...sx(styles.kbd) }).children(Kbd(h, props.newShortcut, { size: "sm" })),
						),
				)
			}),
		)
	},
})
