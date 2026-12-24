import { IssueFilter } from "@kira/board/Issues"
import type { IssueListed } from "@kira/board/Issues"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { issueKey, isClosed } from "./Issue.ts"
import { GetMe, hasMoreIssues, Issues, loadedIssues, prefixShown } from "./Kira.ts"
import { issueHref } from "./routes.ts"
import { dayOf } from "@kira/board/ChosenFilter"
import { Button } from "./ui/uicontext/components/Button.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, corner, font, space, weight } from "./ui/uicontext/components/tokens.stylex.ts"

// The issues as a month by due day: a cell for each day, the issues due that day in it, each a link
// to the issue. The month is read as the list is, filtered as the list is, held to the days it
// shows; the earlier and later months, and Today, are a press away. An issue with no due day is
// not on it, and one closed is drawn quiet. Weeks run Monday to Sunday.

const IssueCalendarMessage = UiSchema.TaggedEnum({
	/** another month: this many months on, or back */
	Moved: { by: Schema.Int },
	/** this month again */
	Today: {},
	RequestedMore: {},
})

/** A month as 202612, and the day it starts and ends on, as the board keeps days. */
const monthOf = (at: Date): number => at.getFullYear() * 100 + at.getMonth() + 1
const shifted = (month: number, by: number): number => {
	const at = new Date(Math.floor(month / 100), (month % 100) - 1 + by, 1)
	return monthOf(at)
}
const firstOf = (month: number) => new Date(Math.floor(month / 100), (month % 100) - 1, 1)
const spanOf = (month: number) => ({
	from: dayOf(firstOf(month)),
	to: dayOf(new Date(Math.floor(month / 100), month % 100, 0)),
})

/** The weeks that cover a month, each seven days from a Monday: the days as dates. */
export const weeksOf = (month: number): ReadonlyArray<ReadonlyArray<Date>> => {
	const first = firstOf(month)
	const start = new Date(first.getFullYear(), first.getMonth(), 1 - ((first.getDay() + 6) % 7))
	const last = new Date(first.getFullYear(), first.getMonth() + 1, 0)
	const weeks: Array<ReadonlyArray<Date>> = []
	for (
		let from = start;
		from <= last;
		from = new Date(from.getFullYear(), from.getMonth(), from.getDate() + 7)
	) {
		weeks.push(
			Array.from(
				{ length: 7 },
				(_, at) => new Date(from.getFullYear(), from.getMonth(), from.getDate() + at),
			),
		)
	}
	return weeks
}

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const

const styles = stylex.create({
	calendar: { display: "flex", flexDirection: "column", flexGrow: 1, minHeight: 0, minWidth: 0 },
	bar: {
		display: "flex",
		alignItems: "center",
		gap: space.sm,
		paddingBlock: space.sm,
		paddingInline: space.lg,
	},
	month: {
		margin: 0,
		flexGrow: 1,
		fontSize: font.base,
		fontWeight: weight.medium,
		color: color.fg,
	},
	scroller: { overflow: "auto", flexGrow: 1, minHeight: 0 },
	// the seven days need 52rem: on a phone Fri to Sun are off the screen, and this says so
	swipe: {
		display: { default: "none", "@container shell (max-width: 639px)": "block" },
		margin: 0,
		paddingBlockEnd: space.xs,
		paddingInline: space.lg,
		fontSize: font.xs,
		color: color.muted,
	},
	grid: {
		display: "grid",
		gridTemplateColumns: "repeat(7, minmax(7.5rem, 1fr))",
		minWidth: "52rem",
	},
	head: {
		paddingBlock: space.xs,
		paddingInline: space.sm,
		fontSize: font.xs,
		color: color.muted,
		borderBlockEndWidth: 1,
		borderBlockEndStyle: "solid",
		borderBlockEndColor: color.line,
	},
	cell: {
		display: "flex",
		flexDirection: "column",
		gap: 2,
		minHeight: "6.5rem",
		padding: space.xs,
		borderInlineEndWidth: 1,
		borderInlineEndStyle: "solid",
		borderInlineEndColor: color.line,
		borderBlockEndWidth: 1,
		borderBlockEndStyle: "solid",
		borderBlockEndColor: color.line,
	},
	outside: { color: color.faint },
	number: { fontSize: font.xs, color: color.muted, paddingInline: space.xs },
	today: { color: color.fg, fontWeight: weight.medium },
	issue: {
		display: "block",
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		paddingInline: space.xs,
		paddingBlock: 2,
		borderRadius: corner.control,
		fontSize: font.xs,
		color: color.fg,
		textDecoration: "none",
		backgroundColor: { default: "transparent", ":hover": color.hover },
	},
	closed: { color: color.muted, textDecorationLine: "line-through" },
	more: { alignSelf: "center", margin: space.md },
})

const IssueCalendarShown = Html.component({
	name: "IssueCalendar",
	props: Schema.Struct({
		filter: IssueFilter,
	}),
	/** the month shown as 202612; null is this month */
	model: Schema.Struct({ month: Schema.NullOr(Schema.Int) }),
	message: IssueCalendarMessage,
	queries: {
		issues: {
			query: Issues,
			args: ({ props, model }) => ({
				order: "due" as const,
				filter: {
					...props.filter,
					dueWithin: spanOf(model.month ?? monthOf(new Date())),
				},
			}),
		},
		me: { query: GetMe, args: () => ({}) },
	},
}).make({
	init: () => ({ month: null }),
	update: ($, message) =>
		IssueCalendarMessage.match(message, {
			Moved: ({ by }) => $.evolve({ month: shifted($.model.month ?? monthOf(new Date()), by) }),
			Today: () => $.evolve({ month: null }),
			RequestedMore: () =>
				hasMoreIssues($.queries.issues) ? $.set($.model).loadMore("issues") : $.model,
		}),
	view: (h, model) => {
		const now = new Date()
		const month = model.month ?? monthOf(now)
		const due = h.props.filter.due
		const prefix = prefixShown(h.queries.me)
		const issues = loadedIssues(h.queries.issues)
		const on = new Map<number, Array<IssueListed>>()
		for (const issue of issues) {
			if (issue.due !== null) {
				on.set(issue.due, [...(on.get(issue.due) ?? []), issue])
			}
		}
		const today = dayOf(now)
		const title = firstOf(month).toLocaleDateString(undefined, { month: "long", year: "numeric" })
		return h.div.attrs(sx(styles.calendar)).children(
			h.div.attrs(sx(styles.bar)).children(
				h.h2.attrs({ "aria-live": "polite", ...sx(styles.month) }).children(title),
				Button(h, { size: "sm", emphasis: "outline", iconOnly: true })
					.attrs({ "aria-label": "Earlier month", title: "Earlier month" })
					.on("click", IssueCalendarMessage.Moved({ by: -1 }))
					.children(FrameIcon(h, "back", 14)),
				Button(h, { size: "sm", emphasis: "outline" })
					.on("click", IssueCalendarMessage.Today())
					.children("Today"),
				Button(h, { size: "sm", emphasis: "outline", iconOnly: true })
					.attrs({ "aria-label": "Later month", title: "Later month" })
					.on("click", IssueCalendarMessage.Moved({ by: 1 }))
					.children(FrameIcon(h, "forward", 14)),
			),
			due?.none === true &&
				due.not !== true &&
				h.p.children(
					"Issues without a due date can’t appear on a calendar. Choose Display → List to see them.",
				),
			h.p.attrs(sx(styles.swipe)).children("Swipe sideways for the rest of the week."),
			h.div.attrs(sx(styles.scroller)).children(
				h.div
					.attrs({ role: "grid", "aria-label": `Issues by due day, ${title}`, ...sx(styles.grid) })
					.children(
						...DAYS.map((day) =>
							h.div
								.key(day)
								.attrs({ role: "columnheader", ...sx(styles.head) })
								.children(day),
						),
						...weeksOf(month).flatMap((week) =>
							week.map((date) => {
								const day = dayOf(date)
								const here = on.get(day) ?? []
								const inMonth = monthOf(date) === month
								return h.div
									.key(String(day))
									.attrs({
										role: "gridcell",
										"aria-label": `${date.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}: ${here.length} due`,
										...sx(styles.cell, !inMonth && styles.outside),
									})
									.children(
										h.span
											.attrs(sx(styles.number, day === today && styles.today))
											.children(
												date.getDate() === 1
													? date.toLocaleDateString(undefined, { month: "short", day: "numeric" })
													: String(date.getDate()),
											),
										...here.map((issue) =>
											h.a
												.key(issue.id)
												.attrs({
													href: issueHref(prefix, issue),
													title: `${issueKey(prefix, issue)} ${issue.title}`,
													...sx(styles.issue, isClosed(issue.status) && styles.closed),
												})
												.children(`${issueKey(prefix, issue)} ${issue.title}`),
										),
									)
							}),
						),
					),
				hasMoreIssues(h.queries.issues) &&
					Button(h, { size: "sm", emphasis: "outline", style: styles.more })
						.on("click", IssueCalendarMessage.RequestedMore())
						.children("Load more issues this month"),
			),
		)
	},
})

export const IssueCalendar = IssueCalendarShown
