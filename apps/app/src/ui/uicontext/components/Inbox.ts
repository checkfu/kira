import { Component, UiSchema } from "effect/ui"
import { Html, HtmlCommand, HtmlSubscription } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import * as Agent from "./agent/Agent.ts"
import { Avatar, GlyphView } from "./Glyph.ts"
import { buttonStyle } from "./Button.ts"
import { iconPaths } from "./icons/paths.ts"
import { inboxRow, inboxVars } from "./inbox.stylex.ts"
import { slot } from "./Slot.ts"
import { RecordKey } from "./RecordMarks.ts"
import { sx, liveRegion } from "./Sx.ts"
import { color, corner, density, font, motion, space, stroke, weight } from "./tokens.stylex.ts"
import { formatTime, relativeTime } from "./domain/Time.ts"
import {
	actionOf,
	canDone,
	InboxEvents,
	InboxLogic,
	InboxMessageFields,
	INBOX_LETTERS,
	inboxRows,
	shownRows,
	focusedRow,
	movedTo,
	walksTo,
	itemText,
	MOVE_KEYS,
	onwardFrom,
} from "./Inbox.core.ts"
import type { InboxItem, InboxModel, InboxProps } from "./Inbox.core.ts"

export {
	InboxAction,
	InboxEvents,
	InboxItem,
	InboxModel,
	InboxProps,
	inboxRows,
	shownRows,
} from "./Inbox.core.ts"
import { labels, localeOf, timeZoneOf } from "./Locale.ts"
import { keyFor, originalKey, ownPresses } from "./OwnKeys.ts"
import type { OwnKeys } from "./OwnKeys.ts"
import { pageKeys } from "./PageKeys.ts"
import { inboxLabels } from "./locale/en/inbox.ts"

const { t } = labels(inboxLabels)

// K-INBOX: the things that changed or wait on the person, each linking to its object. Rows are
// links (so opening one is a real navigation, middle-click included) in a list with one Tab stop:
// arrows or j/k move, Enter opens, e is Done, z undoes. Rows that need the person (an approval, a
// question, a paused agent) stand out, so an agent waiting is never missed; a row whose matter
// closed since says so and greys out; one that only its answer takes away has no Done, and e on it
// says so where the app can.
//
// A row that waits on the person can carry its answers (`actions`: Allow, Deny, Answer), shown as
// buttons on the row while it's open, so one list serves approvals across sessions: a click reports
// `RequestedAction { item, action }` and the row's link opens the full card. An agent answers through
// `ClickedItemAction`, consequential by default, naming the row it applies to.
//
// What each key asks for is ./Inbox.core.ts, shared with every host;
// this file draws it in the browser and moves focus.

/** The browser's own messages: focus results, and a page's main-list keys. */
const InboxBrowserMessage = /* @__PURE__ */ UiSchema.TaggedEnum({
	CompletedFocus: { found: Schema.Boolean },
	/** a move key, or e or z for done and undo, pressed outside the list, on a page whose main list it is (`pageKeys`) */
	PressedPageKey: { key: Schema.String },
})

/** Every message the browser's inbox takes: the core's and its own. */
export const InboxMessage = /* @__PURE__ */ UiSchema.TaggedEnum({
	...InboxMessageFields,
	CompletedFocus: { found: Schema.Boolean },
	PressedPageKey: { key: Schema.String },
})
export type InboxMessage = typeof InboxMessage.Type

const InboxAgent = Agent.contract({
	component: "Inbox",
	message: InboxMessage,
	id: (props: InboxProps) => props.agentId ?? `inbox:${props.label}`,
	label: (_model: InboxModel, props) => props.label,
	snapshot: {
		schema: Schema.Struct({
			unread: Schema.Finite,
			needsYou: Schema.Finite,
			rows: Schema.Array(
				Schema.Struct({
					id: Schema.String,
					text: Schema.String,
					read: Schema.Boolean,
					needsYou: Schema.Boolean,
					closed: Schema.NullOr(Schema.String),
					actions: Schema.Array(Schema.String),
				}),
			),
			more: Schema.Finite,
			undo: Schema.NullOr(Schema.String),
		}),
		from: (model, props) => {
			const rows = shownRows(props)
			const live = inboxRows(props.items)
			return {
				unread: live.filter((i) => !i.read).length,
				needsYou: live.filter((i) => i.needsYou === true && i.closed === undefined).length,
				rows: rows.slice(0, 15).map((i) => ({
					id: i.id,
					text: itemText(i),
					read: i.read,
					needsYou: i.needsYou === true,
					closed: i.closed ?? null,
					actions: i.closed === undefined ? (i.actions ?? []).map((a) => a.id) : [],
				})),
				more: Math.max(0, rows.length - 15),
				undo: props.undo?.text ?? null,
			}
		},
	},
	choices: (_model, props) => props.items.map((i) => ({ value: i.id, label: itemText(i) })),
	actions: {
		ClickedOpen: {
			description: "Open a row's object",
			check: (_model, props, message: { readonly item: string }) =>
				props.items.some((i) => i.id === message.item)
					? undefined
					: `There's no row ${message.item}.`,
		},
		ClickedDone: {
			description: "Mark a row done: it leaves the inbox",
			enabled: (_model, props) => canDone(props),
		},
		ClickedUndo: {
			description: "Take back the last change, as the notice that offered it says",
			enabled: (_model, props) => props.undo !== undefined && props.undo !== null,
		},
		ClickedItemAction: {
			description:
				"Answer a row with one of its actions (see its actions), by row id and action id. Target: { id, title, summary }",
			enabled: (_model, props) =>
				props.items.some((i) => i.closed === undefined && (i.actions ?? []).length > 0),
			consequential: (_model, props, m: { readonly item: string; readonly action: string }) =>
				actionOf(props, m.item, m.action)?.consequential !== false,
			targetOf: (_model, props, m: { readonly item: string }) => {
				const found = props.items.find((i) => i.id === m.item)
				return { id: m.item, title: found?.title ?? null, summary: found?.summary ?? null }
			},
			check: (_model, props, m: { readonly item: string; readonly action: string }) => {
				const found = props.items.find((i) => i.id === m.item)
				if (found === undefined) {
					return `There's no row ${m.item}.`
				}
				if (found.closed !== undefined) {
					return `That row is closed: ${found.closed}`
				}
				return actionOf(props, m.item, m.action) === undefined
					? `That row has no action ${m.action}.`
					: undefined
			},
		},
	},
})

const styles = stylex.create({
	root: {
		display: "flex",
		flexDirection: "column",
		minHeight: 0,
		isolation: "isolate",
		containerType: "inline-size",
		color: color.fg,
		fontSize: font.sm,
	},
	head: {
		display: "flex",
		alignItems: "center",
		gap: space.xs,
		paddingInline: space.md,
		paddingBlock: space.sm,
		borderBottomWidth: stroke.hairline,
		borderBottomStyle: "solid",
		borderBottomColor: color.line,
	},
	tab: {
		height: {
			default: `calc(${density.control} - 4px)`,
			"@media (pointer: coarse)": density.control,
		},
		minWidth: { default: null, "@media (pointer: coarse)": density.control },
		paddingInline: space.md,
		borderWidth: 0,
		borderRadius: corner.control,
		backgroundColor: {
			default: "transparent",
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.hover },
		},
		color: color.muted,
		fontFamily: "inherit",
		fontSize: font.sm,
		fontWeight: weight.medium,
		cursor: "pointer",
		transitionProperty: "background-color, color",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.ease,
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
	},
	// a side list's heading: on the line of the rail's first icon and the open page's title
	sideHead: {
		display: "flex",
		alignItems: "center",
		gap: space.xxs,
		flexShrink: 0,
		height: 44,
		marginBlockEnd: space.sm,
		paddingInlineStart: space.md,
	},
	sideName: {
		margin: 0,
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		fontSize: font.sm,
		fontWeight: weight.medium,
	},
	sideTools: {
		display: "flex",
		alignItems: "center",
		gap: space.xxs,
		marginInlineStart: "auto",
		flexShrink: 0,
	},
	// the icon button that is on: filled as an open row is
	sideOn: { backgroundColor: color.selected, color: color.fg },
	sideOff: { color: { default: color.muted, ":hover": color.fg } },
	toolMark: {
		width: 14,
		height: 14,
		verticalAlign: "middle",
		fill: "none",
		stroke: "currentColor",
		strokeWidth: 1.8,
		strokeLinecap: "round",
		strokeLinejoin: "round",
	},
	sideIcon: {
		width: 16,
		height: 16,
		fill: "none",
		stroke: "currentColor",
		strokeWidth: 1.65,
		strokeLinecap: "round",
		strokeLinejoin: "round",
	},
	headAction: { display: "flex", alignItems: "center", gap: space.xs, marginInlineStart: "auto" },
	list: {
		margin: 0,
		padding: space.xs,
		listStyle: "none",
		overflowY: "auto",
		overscrollBehavior: "contain",
		minHeight: 0,
	},
	listSide: { padding: 0 },
	row: {
		position: "relative",
		display: "grid",
		gridTemplateColumns: "8px 24px minmax(0, 1fr) auto",
		alignItems: "center",
		columnGap: space.sm,
		minHeight: `calc(${density.row} + 16px)`,
		paddingInline: space.sm,
		borderRadius: corner.control,
		backgroundColor: {
			default: "transparent",
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.hover },
		},
	},
	rowSide: {
		gridTemplateColumns: {
			default: "28px minmax(0, 1fr)",
			// a finger has no hover to bring the tools: they keep the column they take beside the words
			"@media (pointer: coarse)": "28px minmax(0, 1fr) auto",
		},
		columnGap: space.md,
		minHeight: 52,
		paddingInline: space.md,
	},
	// a finger has no hover to bring the tools: they take a column beside the words. Under a pointer
	// they float over the end of the row's last line, over its time, and take no room from the title
	rowSideTools: {
		gridTemplateColumns: {
			default: "28px minmax(0, 1fr)",
			"@media (pointer: coarse)": "28px minmax(0, 1fr) auto",
		},
	},
	rowCompact: { minHeight: `calc(${density.row} + 4px)` },
	rowCurrent: {
		backgroundColor: {
			default: stylex.firstThatWorks(inboxVars.current, color.selected),
			":hover": {
				default: null,
				"@media (hover: hover) and (pointer: fine)": stylex.firstThatWorks(
					inboxVars.current,
					color.selected,
				),
			},
		},
	},
	// "needs you" is carried by the chip; the row itself stays calm
	rowNeeds: {},
	rowClosed: { opacity: 0.55 },
	unread: {
		width: 6,
		height: 6,
		borderRadius: corner.pill,
		backgroundColor: stylex.firstThatWorks(inboxVars.unread, color.accent),
	},
	unreadSide: { flexShrink: 0 },
	who: { display: "grid", placeItems: "center", color: color.agent },
	link: {
		display: "flex",
		flexDirection: "column",
		gap: space.xxs,
		minWidth: 0,
		paddingBlock: space.sm,
		color: "inherit",
		textDecoration: "none",
		outline: { default: "none", ":focus": "2px solid transparent" },
		// the whole row is the link's target
		"::after": { content: '""', position: "absolute", inset: 0, borderRadius: corner.control },
		":focus-visible::after": {
			outline: `${stroke.focus} solid ${color.focusRing}`,
			outlineOffset: `calc(-1 * ${stroke.focusGap})`,
		},
	},
	linkCompact: { gap: 0, paddingBlock: space.xs },
	line: { display: "flex", alignItems: "center", gap: space.sm, minWidth: 0 },
	// a snoozed row's time ("Until tomorrow, 9:00 AM") is long and never cut: where it does not fit beside the
	// preview, it drops to a line of its own, and the preview keeps the width of the row
	lineWraps: { flexWrap: "wrap" },
	title: {
		fontWeight: weight.medium,
		overflow: "hidden",
		textOverflow: "ellipsis",
		// where a finger is the pointer the tools take a column beside the words, so the title has
		// less width: it gets a second line before it is cut
		display: { default: null, "@media (pointer: coarse)": "-webkit-box" },
		whiteSpace: { default: "nowrap", "@media (pointer: coarse)": "normal" },
		WebkitBoxOrient: { default: null, "@media (pointer: coarse)": "vertical" },
		WebkitLineClamp: { default: null, "@media (pointer: coarse)": 2 },
		overflowWrap: { default: null, "@media (pointer: coarse)": "anywhere" },
	},
	// what waits for an answer says all it asks: a second line before it is cut
	titleAsks: {
		display: "-webkit-box",
		whiteSpace: "normal",
		WebkitBoxOrient: "vertical",
		WebkitLineClamp: 2,
		overflowWrap: "anywhere",
	},
	titleUnread: { fontWeight: weight.semibold },
	summary: {
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		color: color.muted,
		fontSize: font.sm,
	},
	// the words said, quieter than who said them
	said: { color: color.faint },
	summaryTwoLines: {
		display: "-webkit-box",
		whiteSpace: "normal",
		WebkitBoxOrient: "vertical",
		WebkitLineClamp: 2,
	},
	// in a side list a row that needs you keeps its tag and time on one line and its words on two
	// below them: beside the tag, a narrow list cut them to a couple of letters
	summaryBelow: { flexBasis: "100%", order: 1 },
	needs: {
		flexShrink: 0,
		display: "inline-flex",
		alignItems: "center",
		height: 18,
		paddingInline: space.sm,
		borderRadius: corner.pill,
		backgroundColor: color.fg,
		color: color.panel,
		fontSize: font.meta,
		fontWeight: weight.medium,
	},
	side: {
		position: "relative",
		zIndex: 1,
		// on a touch screen there's no hover to reveal the tools: they sit in a row of their own
		gridColumn: { default: "4", "@media (pointer: coarse)": "3 / -1" },
		gridRow: { default: "1", "@media (pointer: coarse)": "3" },
		display: "flex",
		flexDirection: { default: "row", "@media (pointer: coarse)": "row-reverse" },
		justifyContent: { default: null, "@media (pointer: coarse)": "space-between" },
		alignItems: "center",
		gap: space.xxs,
		paddingBottom: { default: null, "@media (pointer: coarse)": space.sm },
		// that row is a quiet line close under the words: its tools keep a finger's height and
		// overflow it, so a notification reads as one unit and more fit a screen
		height: { default: null, "@media (pointer: coarse)": 28 },
		boxSizing: "content-box",
	},
	// a side row's tools: out of the way until they show, then over the end of its last line, where the
	// time is; a finger's tools sit beside the words
	sideOver: {
		position: { default: "absolute", "@media (pointer: coarse)": "relative" },
		insetInlineEnd: { default: space.sm, "@media (pointer: coarse)": "auto" },
		insetBlock: { default: 0, "@media (pointer: coarse)": "auto" },
		gridColumn: { default: "auto", "@media (pointer: coarse)": "3" },
		gridRow: { default: "auto", "@media (pointer: coarse)": "1" },
		flexDirection: "row",
		justifyContent: "flex-end",
		paddingBottom: 0,
		height: "auto",
	},
	toolsSide: {
		position: { default: "absolute", "@media (pointer: coarse)": "static" },
		// on the row's last line, not across its title
		top: { default: "auto", "@media (pointer: coarse)": null },
		bottom: { default: space.xs, "@media (pointer: coarse)": null },
		transform: "none",
	},
	answersSide: { gridColumnStart: "2" },
	answers: {
		position: "relative",
		zIndex: 1,
		gridColumnStart: "3",
		gridColumnEnd: "-1",
		gridRow: "2",
		display: "flex",
		alignItems: "center",
		gap: space.sm,
		marginTop: `calc(-1 * ${space.xxs})`,
		paddingBottom: space.md,
	},
	time: {
		color: color.muted,
		fontSize: font.meta,
		whiteSpace: "nowrap",
		paddingInline: space.xs,
		fontVariantNumeric: "tabular-nums",
		// the row's tools take its place while they show
		opacity: {
			default: 1,
			[stylex.when.ancestor(":hover", inboxRow)]: {
				default: null,
				"@media (hover: hover) and (pointer: fine)": 0,
			},
			[stylex.when.ancestor(":focus-within", inboxRow)]: 0,
			"@media (pointer: coarse)": 1,
		},
		// faded out, it is not there to press either: the tools in its place are
		pointerEvents: {
			default: "auto",
			[stylex.when.ancestor(":hover", inboxRow)]: {
				default: null,
				"@media (hover: hover) and (pointer: fine)": "none",
			},
			[stylex.when.ancestor(":focus-within", inboxRow)]: "none",
			"@media (pointer: coarse)": "auto",
		},
	},
	// at the end of a side row's second line
	// it fades while the tools cover it, and keeps its room so the words do not move
	// a snoozed row's "Until …" starts where the title and the preview do, on the line it drops to
	timeSnoozed: { marginInlineStart: 0 },
	timeSide: {
		marginInlineStart: "auto",
		flexShrink: 0,
		paddingInline: 0,
		display: "inline",
	},
	// over the time, not beside it: hidden tools would otherwise keep their width and squeeze the
	// title to nothing on a narrow screen
	tools: {
		position: { default: "absolute", "@media (pointer: coarse)": "static" },
		insetInlineEnd: 0,
		top: "50%",
		// above the time they cover: the time fades out by opacity, which makes it a layer of its own,
		// and it comes later in the row, so without this it lies over the tools and takes their clicks
		zIndex: 1,
		display: "flex",
		gap: space.xxs,
		// floating over the row on hover; on a touch screen plain buttons in the row
		padding: { default: space.xxs, "@media (pointer: coarse)": 0 },
		borderRadius: corner.control,
		backgroundColor: { default: color.panel, "@media (pointer: coarse)": "transparent" },
		boxShadow: {
			default: `inset 0 0 0 ${stroke.hairline} ${color.line}`,
			"@media (pointer: coarse)": "none",
		},
		transform: { default: "translateY(-50%)", "@media (pointer: coarse)": "none" },
		opacity: {
			default: 0,
			":focus-within": 1,
			[stylex.when.ancestor(":hover", inboxRow)]: {
				default: null,
				"@media (hover: hover) and (pointer: fine)": 1,
			},
			[stylex.when.ancestor(":focus-within", inboxRow)]: 1,
			"@media (pointer: coarse)": 1,
		},
		pointerEvents: {
			default: "none",
			":focus-within": "auto",
			[stylex.when.ancestor(":hover", inboxRow)]: {
				default: null,
				"@media (hover: hover) and (pointer: fine)": "auto",
			},
			[stylex.when.ancestor(":focus-within", inboxRow)]: "auto",
			"@media (pointer: coarse)": "auto",
		},
	},
	tool: {
		height: {
			default: `calc(${density.control} - 8px)`,
			"@media (pointer: coarse)": density.control,
		},
		minWidth: {
			default: `calc(${density.control} - 8px)`,
			"@media (pointer: coarse)": density.control,
		},
		paddingInline: space.sm,
		borderWidth: 0,
		borderRadius: corner.control,
		backgroundColor: {
			default: "transparent",
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.selected },
		},
		color: color.muted,
		fontFamily: "inherit",
		fontSize: font.xs,
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
	},
	choice: {
		display: "flex",
		justifyContent: "space-between",
		gap: space.lg,
		width: "100%",
		height: density.control,
		alignItems: "center",
		paddingInline: space.md,
		borderWidth: 0,
		borderRadius: `calc(${corner.control} - 2px)`,
		backgroundColor: {
			default: "transparent",
			":hover": { default: null, "@media (hover: hover) and (pointer: fine)": color.hover },
			":focus-visible": color.hover,
		},
		color: color.fg,
		fontFamily: "inherit",
		fontSize: font.sm,
		cursor: "pointer",
		outline: { default: "none", ":focus": "2px solid transparent" },
	},
	choiceWhen: { color: color.faint, fontSize: font.xs, fontVariantNumeric: "tabular-nums" },
	// a finger needs 40px: tabs, row tools, answers and Undo grow on touch screens
	touch: { minHeight: { default: null, "@media (pointer: coarse)": density.control } },
	empty: { padding: space.xxl, textAlign: "center", color: color.faint },
	skeleton: {
		height: 40,
		margin: space.xs,
		borderRadius: corner.control,
		backgroundColor: color.hover,
	},
})

const Row = /* @__PURE__ */ Html.ref("Inbox.row", "a")
const Empty = /* @__PURE__ */ Html.ref("Inbox.empty", "div")
const MARKS = { person: "", agent: "✦", routine: "↻", integration: "⇄", system: "⚙" } as const
const silent = () => Component.noop
/** Whether a row shows its "Needs you" tag: it waits on you and is not closed. */
const needs = (item: InboxItem) => item.needsYou === true && item.closed === undefined

/** After a row left the view: focus the neighbour the core moved to, or the empty state. */
const handOn = (model: InboxModel) =>
	model.focus === null
		? HtmlCommand.focus(Empty, silent)
		: HtmlCommand.focus(Row.at(model.focus), silent)

/** A row tool's mark, for a column too narrow for the tool's word; its button names it. */
const toolMark = <M>(h: Html.H<M>, path: string) =>
	h.svg
		.attrs({ viewBox: "0 0 24 24", "aria-hidden": "true", ...sx(styles.toolMark) })
		.children(h.path.attrs({ d: path }))

// The core decides what changes; these run after it, on the Model it returned, and move the browser's
// focus: to the row moved to, or to the neighbour of a row that left (or the empty state).
export const Inbox = /* @__PURE__ */ Html.component(InboxLogic, {
	message: InboxBrowserMessage,
}).make({
	subscriptions: ($) => [
		InboxAgent($),
		// pressed inside the list, its own keydown takes these and cancels them, so this never hears them
		// ⌘Z takes the last Done back, as z does, ahead of the workspace's own undo, which has no such
		// change to walk (a capture listener that keeps the press: the one after it ignores it)
		$.props.pageKeys === true &&
			$.props.undo !== undefined &&
			$.props.undo !== null &&
			HtmlSubscription.shortcuts(
				[{ key: "z", mod: true, shift: false, message: InboxMessage.PressedPageKey({ key: "z" }) }],
				{ capture: true },
			),
		$.props.pageKeys === true &&
			pageKeys(
				ownPresses(
					$.props.ownKeys,
					PAGE_KEYS.map((key) => ({
						id: INBOX_LETTERS.find((row) => row.key === key)?.id,
						key,
						shift: false,
						message: InboxMessage.PressedPageKey({ key }),
					})),
				),
			),
	],
	update: {
		PressedKey: ($, { key }) => {
			const { props, model } = $
			const rows = shownRows(props)
			if (key === "z" || rows.length === 0) {
				return model
			}
			if (MOVE_KEYS.has(key)) {
				return model.focus !== null && rows.some((r) => r.id === model.focus)
					? $.run(
							HtmlCommand.focus(Row.at(model.focus), ({ found }) =>
								InboxMessage.CompletedFocus({ found }),
							),
						)
					: model
			}
			if (key === "e" && canDone(props)) {
				return $.run(handOn($.model))
			}
			return model
		},
		ClickedDone: ($, { item }) =>
			$.props.items.some((i) => i.id === item) && canDone($.props)
				? $.run(handOn($.model))
				: $.model,
		CompletedFocus: ($) => $.model,
		// the reader comes into the list at its current row, as if they had tabbed to it; with a row open
		// beside the list, the key walks from that one: the next or the one before opens in its place
		PressedPageKey: ($, { key }) => {
			const rows = shownRows($.props)
			const open = rows.findIndex((r) => r.id === $.props.current)
			// from the open row's own page: done with it, or take the last one back, as in the list
			if (key === "z") {
				return $.props.undo === undefined || $.props.undo === null
					? $.model
					: $.emit(InboxEvents.RequestedUndo({ id: $.props.undo.id }))
			}
			if (key === "e") {
				const row = rows[open]
				if (row === undefined || !canDone($.props)) {
					return $.model
				}
				// a question has no Done: the app says so where it can
				if (row.fixed === true) {
					return $.emit(InboxEvents.RequestedExplain({ item: row.id }))
				}
				const onward = onwardFrom(rows, row.id)
				return $.evolve({ focus: onward[0] ?? null }).emit(
					InboxEvents.RequestedDone({ item: row.id, onward }),
				)
			}
			const to = open === -1 ? undefined : movedTo(rows, open, key)
			if (to !== undefined && walksTo($.props, to) === "follow") {
				return $.evolve({ focus: to })
					.emit(InboxEvents.RequestedFollow({ item: to }))
					.run(HtmlCommand.focus(Row.at(to), ({ found }) => InboxMessage.CompletedFocus({ found })))
			}
			const at = focusedRow(rows, $.model.focus)
			return at === null
				? $.model
				: $.evolve({ focus: at }).run(
						HtmlCommand.focus(Row.at(at), ({ found }) => InboxMessage.CompletedFocus({ found })),
					)
		},
	},
	view: (h, model) => {
		const props = h.props
		const rows = shownRows(props)
		const focusId = focusedRow(rows, model.focus)
		const compact = props.density === "compact"
		const side = props.placement === "side"
		const empty = props.loading !== true && rows.length === 0

		const rowView = (item: InboxItem) => {
			// said once, shortly, as chat and an activity line say it; the whole date on hover
			const time = h.time
				.attrs({
					datetime: item.at,
					title: formatTime(
						item.at,
						{ locale: localeOf(h, props.locale), timeZone: timeZoneOf(h, props.timeZone) },
						{ dateStyle: "medium", timeStyle: "short" },
					),
					...sx(styles.time, side && styles.timeSide),
				})
				.children(
					relativeTime(
						item.at,
						props.now,
						{ locale: localeOf(h, props.locale), timeZone: timeZoneOf(h, props.timeZone) },
						"narrow",
					),
				)
			return h.li
				.key(item.id)
				.attrs(
					sx(
						inboxRow,
						styles.row,
						side && styles.rowSide,
						side && item.fixed !== true && styles.rowSideTools,
						compact && styles.rowCompact,
						props.current === item.id && styles.rowCurrent,
						item.needsYou === true && item.closed === undefined && styles.rowNeeds,
						item.closed !== undefined && styles.rowClosed,
					),
				)
				.children(
					h.span
						.attrs({ "aria-hidden": "true", ...sx(styles.who) })
						.children(
							item.actor === undefined
								? item.glyph !== undefined && GlyphView(h, item.glyph)
								: item.actor.kind === "person"
									? Avatar(h, { id: item.actor.id, name: item.actor.name }, side ? 28 : 22)
									: MARKS[item.actor.kind],
						),
					h.a
						.ref(Row.at(item.id))
						.attrs({
							href: item.href,
							tabindex: item.id === focusId ? "0" : "-1",
							"aria-current": props.current === item.id ? "page" : undefined,
							// in the order it shows: the record, whether it needs you, then why it's here
							"aria-label": ((record: string) => {
								const head =
									item.needsYou === true && item.closed === undefined
										? t(h, "inbox.recordNeedsYou", { record })
										: record
								return t(h, "inbox.recordWhy", {
									record: head,
									why: item.closed ?? item.summary,
								})
							})(item.prefix === undefined ? item.title : `${item.prefix} ${item.title}`),
							...sx(styles.link, compact && styles.linkCompact),
						})
						.on("focusin", InboxMessage.FocusedItem({ item: item.id }))
						.on("click", InboxMessage.ClickedOpen({ item: item.id }))
						.children(
							h.span.attrs(sx(styles.line)).children(
								item.actor !== undefined &&
									item.glyph !== undefined &&
									GlyphView(h, item.glyph, 14),
								item.prefix !== undefined && RecordKey(h, item.prefix),
								// word breaks between the parts; the flex lines drop them
								" ",
								h.span
									.attrs({
										dir: "auto",
										...sx(styles.title, (item.fixed === true || side) && styles.titleAsks),
									})
									.children(item.title),
							),
							" ",
							h.span.attrs(sx(styles.line, side && needs(item) && styles.lineWraps)).children(
								needs(item) && h.span.attrs(sx(styles.needs)).children(t(h, "inbox.needsYou2")),
								" ",
								h.span
									.attrs(
										sx(
											styles.summary,
											props.preview === "two-lines" && !side && styles.summaryTwoLines,
											side && needs(item) && [styles.summaryTwoLines, styles.summaryBelow],
										),
									)
									.children(
										item.closed ?? item.summary,
										// what was said, after who said it: "Ada mentioned you: can you check…"
										item.closed === undefined &&
											item.detail !== undefined &&
											item.detail !== "" &&
											h.span.attrs(sx(styles.said)).children(`: ${item.detail}`),
									),
								side && " ",
								side && time,
							),
						),
					// answers sit under the text, so a row that asks for a decision keeps its full title
					item.closed === undefined &&
						(item.actions ?? []).length > 0 &&
						h.span
							.attrs({
								role: "group",
								"aria-label": t(h, "inbox.answerTitle", { title: item.title }),
								...sx(styles.answers, side && styles.answersSide),
							})
							// the innermost handler takes the key: Enter and Space press the button, not the row
							.on("keydown", () => undefined)
							.children(
								...(item.actions ?? []).map((a) =>
									h.button
										.key(a.id)
										.attrs({
											type: "button",
											...sx(
												...buttonStyle({
													size: "sm",
													tone:
														a.tone === "danger"
															? "danger"
															: a.tone === "accent"
																? "primary"
																: "neutral",
													emphasis: a.tone === "accent" ? "solid" : "outline",
												}),
												styles.touch,
											),
										})
										.on("click", InboxMessage.ClickedItemAction({ item: item.id, action: a.id }))
										.children(a.label),
								),
							),
					!(side && item.fixed === true) &&
						h.span.attrs(sx(styles.side, side && styles.sideOver)).children(
							h.span.attrs(sx(styles.tools, side && styles.toolsSide)).children(
								canDone(props) &&
									item.fixed !== true &&
									h.button
										.attrs({
											type: "button",
											tabindex: "-1",
											"aria-label": t(h, "inbox.doneTitle", { title: item.title }),
											title: t(h, "inbox.doneE", { key: keyFor(props.ownKeys, "inbox.done", "e") }),
											...sx(styles.tool),
										})
										.on("click", InboxMessage.ClickedDone({ item: item.id }))
										.children(side ? toolMark(h, iconPaths.check) : t(h, "inbox.done")),
							),
							!side && time,
						),
				)
		}

		const sideHead = () =>
			h.div
				.attrs(sx(styles.sideHead))
				.children(
					h.h2.attrs(sx(styles.sideName)).children(props.heading ?? props.label),
					h.div.attrs(sx(styles.sideTools)).children(h.slots.trailing),
				)

		return h.section.attrs({ "aria-label": props.label, ...sx(styles.root) }).children(
			side ? sideHead() : null,
			props.loading === true
				? h.div
						.attrs({ "aria-busy": "true" })
						.children(...[0, 1, 2, 3].map((i) => h.div.key(String(i)).attrs(sx(styles.skeleton))))
				: rows.length > 0 &&
						h.ul
							.attrs({ "aria-label": props.label, ...sx(styles.list, side && styles.listSide) })
							.on("keydown", onKey(props.ownKeys), { preventDefault: true })
							.children(...rows.map(rowView)),
			h.div
				.ref(Empty)
				// focus lands here when the last row leaves, so z still brings it back
				.attrs({ role: "status", tabindex: "-1", ...sx(liveRegion.quiet, styles.empty) })
				.on("keydown", onKey(props.ownKeys), { preventDefault: true })
				.children(
					empty
						? [
								// the caller's own empty state, when it passes `slots.empty`, replaces this one
								h.div.attrs(sx(slot.box)).children(h.slots.empty),
								h.p.attrs(sx(slot.fallback)).children(props.empty ?? t(h, "inbox.youReAllCaught")),
							]
						: null,
				),
		)
	},
})

/** the list keys a page's main inbox hears from outside it: those that bring the reader in */
const PAGE_KEYS = ["j", "k", "ArrowDown", "ArrowUp", "e", "z"] as const

const KEYS = new Set(["ArrowDown", "ArrowUp", "Home", "End", "j", "k", "e", "z"])
const onKey =
	(own: OwnKeys | undefined) =>
	({
		key,
		ctrl,
		meta,
		alt,
		editable,
	}: {
		key: string
		ctrl: boolean
		meta: boolean
		alt: boolean
		editable: boolean
	}) => {
		// the key the inbox's table gives the shortcut this person has here
		const named = originalKey(own, INBOX_LETTERS, key)
		return named !== null && !editable && !ctrl && !meta && !alt && KEYS.has(named)
			? InboxMessage.PressedKey({ key: named })
			: undefined
	}
