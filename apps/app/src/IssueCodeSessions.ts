import { Option, Schema } from "effect"
import { Html } from "effect/ui/html"
import { SHOWN, standingOf } from "./CodeRows.ts"
import { START_SESSION } from "./Issue.ts"
import { CodeListed, GetMe } from "./Kira.ts"
import { quiet, quietList } from "./QuietRow.ts"
import { codeFromIssueHref, codeSessionHref } from "./routes.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { stillOpen } from "./StillOpen.ts"

// Under an issue's description: the coding sessions that work on it, everyone's, each with how it
// stands; and the way to start one. It asks on its own, so the issue does not wait for it.

/** The most sessions an issue lists: the newest. */
const LISTED = 20

export const IssueCodeSessions = Html.component({
	name: "IssueCodeSessions",
	props: Schema.Struct({
		issue: Schema.String,
		/** KIR-12: where a start goes */
		issueKey: Schema.String,
		/** an archived issue is not worked on: no start is offered */
		archived: Schema.Boolean,
	}),
	model: Schema.Struct({}),
	message: Schema.Never,
	queries: {
		sessions: {
			query: CodeListed,
			args: ({ props }) => ({ filter: { everyone: true, issue: props.issue }, take: LISTED }),
		},
		// one of the reader's own says what it needs of them
		me: { query: GetMe, args: () => ({}) },
	},
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const sessions = Option.match(stillOpen(h.queries.sessions), {
			onNone: () => [],
			onSome: (page) => page.entries,
		})
		const me = Option.getOrUndefined(stillOpen(h.queries.me))?.email
		const start = h.a.attrs({
			href: codeFromIssueHref(h.props.issueKey),
			"aria-label": START_SESSION.label,
			title: START_SESSION.label,
			...sx(quietList.row, quiet.control, sessions.length === 0 && quietList.alone),
		})
		if (sessions.length === 0) {
			return h.props.archived
				? h.span.attrs({ hidden: "" })
				: h.span.attrs(sx(quiet.small)).children(start.children(FrameIcon(h, "terminal")))
		}
		return h.section
			.attrs({ "aria-label": "Coding sessions", ...sx(quietList.root, quiet.full) })
			.children(
				h.h3.attrs(sx(quietList.heading)).children("Coding sessions"),
				h.ul.attrs(sx(quietList.list)).children(
					sessions.map((session) =>
						h.li
							.key(session.id)
							.children(
								h.a
									.attrs({ href: codeSessionHref(session.id), ...sx(quietList.row) })
									.children(
										FrameIcon(h, "terminal"),
										h.span.attrs(sx(quietList.title)).children(session.title || "Session"),
										h.span
											.attrs(sx(quietList.state))
											.children(SHOWN[standingOf(session, session.owner !== me)].word),
									),
							),
					),
					!h.props.archived &&
						h.li.key(":start").children(start.children(FrameIcon(h, "plus"), START_SESSION.label)),
				),
			)
	},
})
