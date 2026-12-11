import { Command, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { Dialog } from "./ui/uicontext/components/Dialog.ts"
import { GlyphView } from "./ui/uicontext/components/Glyph.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"
import { issueFields } from "./fields.ts"
import type { Issue } from "./Issue.ts"
import { issueKey } from "./Issue.ts"
import { Kira, loadedIssues } from "./Kira.ts"
import { AppRoute, issueHref, numberOfKey } from "./routes.ts"
import { text } from "./text.stylex.ts"

export const SearchMessage = UiSchema.TaggedEnum({
	ChangedOpen: { open: Schema.Boolean },
	Typed: { query: Schema.String },
	Submitted: {},
	Navigated: {},
})

const LIMIT = 8

/** The issue number a query names outright: "KIR-12" or "12". */
export const numberIn = (query: string) => numberOfKey(query.trim())

/**
 * The first few of the issues the server found, with the one whose key or
 * number the query names ahead of the rest.
 */
export const searchIssues = (
	exact: ReadonlyArray<Issue>,
	issues: ReadonlyArray<Issue>,
	query: string,
): ReadonlyArray<Issue> => {
	const number = numberIn(query)
	const byKey = [...exact, ...issues].filter((issue) => issue.number === number).slice(0, 1)
	return [...byKey, ...issues.filter((issue) => issue.number !== number)].slice(0, LIMIT)
}

const styles = stylex.create({
	railButton: {
		display: "grid",
		placeItems: "center",
		width: 32,
		height: 32,
		padding: 0,
		borderRadius: 8,
		borderWidth: 0,
		color: { default: color.muted, ":hover": color.fg },
		backgroundColor: { default: "transparent", ":hover": color.hover },
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
		cursor: "pointer",
	},
	dialog: { alignSelf: "start", marginBlockStart: "14vh" },
	input: {
		width: "100%",
		boxSizing: "border-box",
		height: 48,
		paddingInline: 16,
		borderWidth: 0,
		borderBlockEndWidth: 1,
		borderBlockEndStyle: "solid",
		borderBlockEndColor: color.line,
		outline: "none",
		backgroundColor: "transparent",
		color: color.fg,
		fontFamily: "inherit",
		fontSize: text.body,
	},
	results: { listStyle: "none", margin: 0, padding: 6, display: "flex", flexDirection: "column" },
	result: {
		display: "flex",
		alignItems: "center",
		gap: 10,
		height: 36,
		paddingInline: 10,
		borderRadius: 6,
		color: color.fg,
		textDecoration: "none",
		fontSize: text.base,
		fontWeight: 500,
		backgroundColor: {
			default: "transparent",
			":hover": color.hover,
			":focus-visible": color.hover,
		},
		outline: "none",
	},
	first: { backgroundColor: color.hover },
	key: { color: color.muted, minWidth: 48, fontVariantNumeric: "tabular-nums" },
	title: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
	note: { margin: 0, paddingBlock: 14, paddingInline: 16, color: color.muted, fontSize: text.base },
})

const statusGlyph = (issue: Issue) =>
	issueFields.find((f) => f.key === "status")?.options?.find((o) => o.value === issue.status)?.glyph

export const Search = Html.component({
	name: "Search",
	model: Schema.Struct({ open: Schema.Boolean, query: Schema.String }),
	message: SearchMessage,
	queries: {
		// Asked of the server as the person types, and only while the dialog is open.
		found: {
			query: Kira.IssueSearch,
			args: ({ model }) => {
				const text = model.query.trim()
				return model.open ? { input: text === "" ? {} : { text } } : undefined
			},
		},
		// The issue a key or number names, however many newer ones match the same text.
		exact: {
			query: Kira.IssueSearch,
			args: ({ model }) => {
				const number = numberIn(model.query)
				return model.open && number !== undefined ? { input: { number } } : undefined
			},
		},
	},
}).make({
	init: () => ({ open: false, query: "" }),
	update: ($, message) =>
		SearchMessage.match(message, {
			ChangedOpen: ({ open }) => $.evolve({ open, query: "" }),
			Typed: ({ query }) => $.evolve({ query }),
			Submitted: () => {
				const first = searchIssues(
					loadedIssues($.queries.exact),
					loadedIssues($.queries.found),
					$.model.query,
				)[0]
				if (first === undefined) {
					return $.model
				}
				return $.evolve({ open: false, query: "" }).run(
					Router.push(
						AppRoute,
						AppRoute.Issue({
							params: { key: issueKey(first), slug: issueHref(first).split("/").at(-1) ?? "" },
						}),
					).pipe(Command.as(SearchMessage.Navigated())),
				)
			},
			Navigated: () => $.model,
		}),
	view: (h, model) => {
		const found = searchIssues(
			loadedIssues(h.queries.exact),
			loadedIssues(h.queries.found),
			model.query,
		)
		return Dialog(h, {
			key: "search",
			open: model.open,
			onOpenChange: (open) => SearchMessage.ChangedOpen({ open }),
			title: "Search issues",
			hideTitle: true,
			size: "md",
			style: styles.dialog,
			trigger: (dialog) =>
				dialog
					.trigger(
						h.button.attrs({
							type: "button",
							"aria-label": "Search",
							title: "Search",
							...sx(styles.railButton),
						}),
					)
					.children(FrameIcon(h, "search", 16)),
			onSubmit: SearchMessage.Submitted(),
			children: [
				h.input
					.attrs({
						type: "search",
						name: "query",
						placeholder: "Search issues…",
						"aria-label": "Search issues",
						autocomplete: "off",
						autofocus: "",
						...sx(styles.input),
					})
					.value(model.query)
					.on("input", ({ value }) => SearchMessage.Typed({ query: value })),
				found.length === 0
					? h.p
							.attrs(sx(styles.note))
							.children(
								AsyncResult.isInitial(h.queries.found)
									? "Searching…"
									: model.query.trim() === ""
										? "No issues yet."
										: "No issues match.",
							)
					: h.ul.attrs({ "aria-label": "Results", ...sx(styles.results) }).children(
							found.map((issue, index) => {
								const glyph = statusGlyph(issue)
								return h.li.key(issue.id).children(
									h.a
										.attrs({
											href: issueHref(issue),
											...sx(styles.result, index === 0 && styles.first),
										})
										.on("click", SearchMessage.ChangedOpen({ open: false }))
										.children(
											h.span.attrs(sx(styles.key)).children(issueKey(issue)),
											glyph === undefined ? null : GlyphView(h, glyph, 14),
											h.span.attrs(sx(styles.title)).children(issue.title),
										),
								)
							}),
						),
			],
		})
	},
})
