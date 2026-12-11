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
import { taskFields } from "./fields.ts"
import type { Task } from "./Task.ts"
import { taskKey } from "./Task.ts"
import { Kira, loadedTasks, NOT_LOADED, prefixShown, readFailed } from "./Kira.ts"
import { WORKSPACE } from "@kira/core/Workspace"
import { AppRoute, taskHref, taskRoute, numberOfKey } from "./routes.ts"
import { text } from "./text.stylex.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"

export const SearchMessage = UiSchema.TaggedEnum({
	ChangedOpen: { open: Schema.Boolean },
	Typed: { query: Schema.String },
	Submitted: {},
	Navigated: {},
})

const LIMIT = 8

/** The task number a query names outright: "KIR-12" or "12". */
export const numberIn = (query: string) => numberOfKey(query.trim())

/**
 * The first few of the tasks the server found, with the one whose key or
 * number the query names ahead of the rest.
 */
export const searchTasks = (
	exact: ReadonlyArray<Task>,
	tasks: ReadonlyArray<Task>,
	query: string,
): ReadonlyArray<Task> => {
	const number = numberIn(query)
	const byKey = [...exact, ...tasks].filter((task) => task.number === number).slice(0, 1)
	return [...byKey, ...tasks.filter((task) => task.number !== number)].slice(0, LIMIT)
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

const statusGlyph = (task: Task) =>
	taskFields.find((f) => f.key === "status")?.options?.find((o) => o.value === task.status)?.glyph

export const Search = Html.component({
	name: "Search",
	// the pieces' words: Kira's, from the shell
	reads: { locale: localeSource },
	model: Schema.Struct({ open: Schema.Boolean, query: Schema.String }),
	message: SearchMessage,
	queries: {
		workspace: { query: Kira.WorkspaceProfile, args: () => ({ key: WORKSPACE }) },
		// Asked of the server as the person types, and only while the dialog is open.
		found: {
			query: Kira.TaskSearch,
			args: ({ model }) => {
				const text = model.query.trim()
				return model.open ? { input: text === "" ? {} : { text } } : undefined
			},
			// One read when the typing pauses, not one a letter.
			debounce: "150 millis",
		},
		// The task a key or number names, however many newer ones match the same text.
		exact: {
			query: Kira.TaskSearch,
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
				const first = searchTasks(
					loadedTasks($.queries.exact),
					loadedTasks($.queries.found),
					$.model.query,
				)[0]
				if (first === undefined) {
					return $.model
				}
				return $.evolve({ open: false, query: "" }).run(
					Router.push(AppRoute, taskRoute(prefixShown($.queries.workspace), first)).pipe(
						Command.as(SearchMessage.Navigated()),
					),
				)
			},
			Navigated: () => $.model,
		}),
	view: (h, model) => {
		const prefix = prefixShown(h.queries.workspace)
		const found = searchTasks(
			loadedTasks(h.queries.exact),
			loadedTasks(h.queries.found),
			model.query,
		)
		return Dialog(h, {
			key: "search",
			open: model.open,
			onOpenChange: (open) => SearchMessage.ChangedOpen({ open }),
			title: "Search tasks",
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
						placeholder: "Search tasks…",
						"aria-label": "Search tasks",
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
								readFailed(h.queries.found)
									? NOT_LOADED
									: AsyncResult.isInitial(h.queries.found)
										? "Searching…"
										: model.query.trim() === ""
											? "No tasks yet."
											: "No tasks match.",
							)
					: h.ul.attrs({ "aria-label": "Results", ...sx(styles.results) }).children(
							found.map((task, index) => {
								const glyph = statusGlyph(task)
								return h.li.key(task.id).children(
									h.a
										.attrs({
											href: taskHref(prefix, task),
											...sx(styles.result, index === 0 && styles.first),
										})
										.on("click", SearchMessage.ChangedOpen({ open: false }))
										.children(
											h.span.attrs(sx(styles.key)).children(taskKey(prefix, task)),
											glyph === undefined ? null : GlyphView(h, glyph, 14),
											h.span.attrs(sx(styles.title)).children(task.title),
										),
								)
							}),
						),
			],
		})
	},
})
