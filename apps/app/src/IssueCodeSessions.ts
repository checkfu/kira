import type { CodeSessionListed } from "@kira/board/CodeSessions"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { lifeWords } from "./CodeRows.ts"
import { CodeModels } from "./CodeRun.ts"
import { CodeListed } from "./Kira.ts"
import { quiet } from "./QuietRow.ts"
import { codeFromIssueHref, codeSessionHref } from "./routes.ts"
import { text } from "./text.stylex.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"

// The coding sessions that work on an issue, each a link to its page, and a way
// to start one where the agents' host is set up. It asks on its own, so the
// issue does not wait for it; with no host and no session it is not there.

/** The most sessions an issue lists: the newest. */
const SHOWN = 20

const styles = stylex.create({
	root: { display: "flex", flexDirection: "column", gap: 2 },
	heading: { margin: 0, marginBlockEnd: 4, fontSize: text.base, fontWeight: 500, color: color.fg },
	list: {
		display: "flex",
		flexDirection: "column",
		gap: 2,
		margin: 0,
		padding: 0,
		listStyle: "none",
	},
	row: {
		display: "flex",
		alignItems: "center",
		gap: 8,
		height: 28,
		marginInline: -8,
		paddingInline: 8,
		borderRadius: 6,
		color: color.fg,
		fontSize: text.base,
		textDecoration: "none",
		backgroundColor: { default: "transparent", ":hover": color.hover },
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	title: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
	state: { marginInlineStart: "auto", flexShrink: 0, color: color.muted },
	start: { color: color.muted },
})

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
			args: ({ props }) => ({ filter: { everyone: true, issue: props.issue }, take: SHOWN }),
		},
		models: { query: CodeModels, args: () => ({}) },
	},
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const sessions = Option.match(AsyncResult.value(h.queries.sessions), {
			onNone: (): ReadonlyArray<CodeSessionListed> => [],
			onSome: (page) => page.entries,
		})
		const host = Option.getOrElse(AsyncResult.value(h.queries.models), () => []).length > 0
		const mayStart = host && !h.props.archived
		const start = (label: string) =>
			h.a
				.attrs({
					href: codeFromIssueHref(h.props.issueKey),
					"aria-label": label,
					title: label,
					...sx(styles.row, styles.start),
				})
				.children(FrameIcon(h, "terminal"), sessions.length === 0 ? undefined : label)
		if (sessions.length === 0) {
			// nothing yet: its one small control, where a session can be started
			return mayStart
				? h.span.attrs(sx(quiet.small)).children(start("Start a coding session"))
				: h.span.attrs({ hidden: "" })
		}
		return h.section
			.attrs({ "aria-label": "Coding sessions", ...sx(styles.root, quiet.full) })
			.children(
				h.h3.attrs(sx(styles.heading)).children("Coding sessions"),
				h.ul.attrs(sx(styles.list)).children(
					sessions.map((session) =>
						h.li
							.key(session.id)
							.children(
								h.a
									.attrs({ href: codeSessionHref(session.id), ...sx(styles.row) })
									.children(
										FrameIcon(h, "terminal"),
										h.span.attrs(sx(styles.title)).children(session.title || "Session"),
										h.span.attrs(sx(styles.state)).children(lifeWords(session.life) ?? ""),
									),
							),
					),
					mayStart && h.li.key(":start").children(start("Start another coding session")),
				),
			)
	},
})
