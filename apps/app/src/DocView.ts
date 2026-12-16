import type { IssueFilter } from "@kira/board/Issues"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Chosen, filterOf, keptBy } from "./FilterBar.ts"
import { issueFields } from "./fields.ts"
import { issueHref } from "./routes.ts"
import {
	GetMe,
	hasMoreIssues,
	Issues,
	loadedIssues,
	prefixShown,
	readFailed,
	ViewsOf,
} from "./Kira.ts"
import { readOf } from "./ListDisplay.ts"
import type { View as SavedView } from "@kira/board/Views"
import { viewsOf } from "./SavedViews.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { GlyphView } from "./ui/uicontext/components/Glyph.ts"
import { issueKey } from "./Issue.ts"
import { RecordKey } from "./ui/uicontext/components/RecordMarks.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, density, font } from "./ui/uicontext/components/tokens.stylex.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"

// A live list in a doc, drawn over its block: the issues a list's address asks for, or a saved
// view, as they are now and as the reader may see them. It reads one page, the size the list page
// reads, and shows the first rows of it, in the view's ordering; the heading and the last line
// open the list itself. A view the reader can't see (someone's own, not shared) says so.

/** How many rows a doc shows: the rest are a click away, on the list. */
export const ROWS_SHOWN = 10

const styles = stylex.create({
	root: {
		display: "flex",
		flexDirection: "column",
		paddingBlock: 6,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: 8,
		pointerEvents: "auto",
		backgroundColor: color.panel,
	},
	heading: {
		display: "flex",
		alignItems: "center",
		gap: 6,
		height: density.navRow,
		paddingInline: 12,
		color: color.fg,
		fontSize: font.base,
		fontWeight: 500,
		textDecoration: { default: "none", ":hover": "underline" },
	},
	list: { margin: 0, padding: 0, listStyle: "none" },
	row: {
		display: "flex",
		alignItems: "center",
		gap: 8,
		height: 30,
		paddingInline: 12,
		color: color.fg,
		fontSize: font.base,
		textDecoration: "none",
		backgroundColor: { default: "transparent", ":hover": color.hover },
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	key: { minWidth: 56 },
	title: {
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		fontSize: font.sm,
		fontWeight: 500,
	},
	note: { margin: 0, paddingInline: 12, paddingBlock: 6, color: color.muted, fontSize: font.base },
	// what could not be read, set in as the notes are
	unread: { paddingInline: 12, paddingBlock: 6 },
	more: {
		paddingInline: 12,
		paddingBlock: 6,
		color: color.muted,
		fontSize: font.base,
		textDecoration: { default: "none", ":hover": "underline" },
	},
})

const statusGlyph = (status: string) =>
	issueFields
		.find((field) => field.key === "status")
		?.options?.find((option) => option.value === status)?.glyph

/** The saved view a block names, once the views are read. */
const savedOf = (
	views: AsyncResult.AsyncResult<ReadonlyArray<SavedView>, unknown>,
	id: string,
): SavedView | undefined => viewsOf(views).find((each) => each.id === id)

/** What a saved view asks for, as a list's address would. */
const askedOf = (view: SavedView) => ({
	list: view.home === "mine" ? ("mine" as const) : ("all" as const),
	project: view.home === "all" || view.home === "mine" ? null : view.home,
	chosen: view.chosen,
})

/** The board's filter for what a list's address asks: the reader's own issues, for "mine". */
const askedFilter = (
	asked: {
		readonly list: "all" | "mine"
		readonly project: string | null
		readonly chosen: Chosen
	},
	me: string | undefined,
): IssueFilter | undefined => {
	const base = {
		...filterOf(asked.chosen),
		...(asked.project === null ? {} : { project: asked.project }),
	}
	return asked.list === "mine" ? (me === undefined ? undefined : { ...base, assignee: me }) : base
}

export const DocView = Html.component({
	name: "DocView",
	props: Schema.Struct({
		/** the block it is drawn over */
		block: Schema.String,
		/** the line's words: its heading */
		label: Schema.String,
		/** the list's own address */
		href: Schema.String,
		list: Schema.Literals(["all", "mine"]),
		project: Schema.NullOr(Schema.String),
		chosen: Chosen,
		/** a saved view's id, whose own filter and ordering it reads */
		saved: Schema.NullOr(Schema.String),
	}),
	model: Schema.Struct({}),
	message: Schema.Never,
	queries: {
		me: { query: GetMe, args: () => ({}) },
		views: {
			query: ViewsOf,
			args: ({ props }) => (props.saved === null ? undefined : {}),
		},
		issues: {
			query: Issues,
			args: ({ props, queries }) => {
				const me = AsyncResult.isSuccess(queries.me) ? queries.me.value.email : undefined
				if (props.saved === null) {
					const filter = askedFilter(props, me)
					return filter === undefined ? undefined : { filter, order: "board" as const }
				}
				const view = savedOf(queries.views, props.saved)
				const filter = view === undefined ? undefined : askedFilter(askedOf(view), me)
				return view === undefined || filter === undefined
					? undefined
					: { filter, ...readOf(view.grouping ?? null, view.ordering ?? null) }
			},
		},
	},
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const missing =
			h.props.saved !== null &&
			AsyncResult.isSuccess(h.queries.views) &&
			savedOf(h.queries.views, h.props.saved) === undefined
		const prefix = prefixShown(h.queries.me)
		// "Only archived" is narrowed here: the board answers archived ones too, or none
		const archived =
			h.props.saved === null
				? h.props.chosen.archived
				: (savedOf(h.queries.views, h.props.saved)?.chosen.archived ?? [])
		const issues = keptBy(archived, loadedIssues(h.queries.issues))
		const waiting =
			AsyncResult.isInitial(h.queries.issues) || AsyncResult.isWaiting(h.queries.issues)
		const shown = issues.slice(0, ROWS_SHOWN)
		const more = issues.length - shown.length
		return h.section
			.attrs({
				"data-database-for": h.props.block,
				"aria-label": h.props.label,
				...sx(styles.root),
			})
			.children(
				h.a
					.attrs({ href: h.props.href, ...sx(styles.heading) })
					.children(FrameIcon(h, "board", 14), h.props.label),
				missing
					? h.p.attrs(sx(styles.note)).children("This view is gone, or not shared with you.")
					: readFailed(h.queries.issues)
						? InlineNotice(h, {
								tone: "danger",
								style: styles.unread,
								text: "This list could not be read.",
							})
						: issues.length === 0
							? waiting
								? null
								: h.p.attrs(sx(styles.note)).children("No issues match this list.")
							: h.ul.attrs(sx(styles.list)).children(
									shown.map((issue) => {
										const glyph = statusGlyph(issue.status)
										return h.li
											.key(issue.id)
											.children(
												h.a
													.attrs({ href: issueHref(prefix, issue), ...sx(styles.row) })
													.children(
														glyph === undefined ? null : GlyphView(h, glyph, 14),
														RecordKey(h, issueKey(prefix, issue), styles.key),
														h.span.attrs(sx(styles.title)).children(issue.title),
													),
											)
									}),
								),
				more > 0 &&
					h.a
						.attrs({ href: h.props.href, ...sx(styles.more) })
						.children(`${more}${hasMoreIssues(h.queries.issues) ? "+" : ""} more`),
			)
	},
})
