import { Effect, Schema } from "effect"
import { Component, Mount } from "effect/ui"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { editor } from "./ui/uicontext/components/editor.stylex.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"

/**
 * A doc or table just made waits for its name: its title takes the keyboard with the made-up name
 * selected, so the first thing typed names it, and Enter goes on to a doc's text. Only when the keyboard is nowhere else: a field someone is
 * already in keeps it.
 */
export const NameFirst = Mount.make(
	"Record.NameFirst",
	{ args: { unnamed: Schema.Boolean } },
	(node: HTMLTextAreaElement, args) =>
		Effect.sync(() => {
			const active = node.ownerDocument.activeElement
			const idle =
				active === null ||
				active === node.ownerDocument.body ||
				!active.isConnected ||
				active.tagName === "BUTTON"
			if (args.unnamed && idle) {
				node.focus({ preventScroll: true })
				node.select()
			}
			// Enter ends the name and goes on to the text: the name is kept as the field is left,
			// and a name has one line
			node.addEventListener("keydown", (event) => {
				if (event.key !== "Enter" || event.shiftKey || event.isComposing) {
					return
				}
				event.preventDefault()
				node.blur()
				node
					.closest("main")
					?.querySelector<HTMLElement>("[data-editor]")
					?.focus({ preventScroll: true })
			})
		}).pipe(Effect.as(Component.noop)),
)
import { text } from "./text.stylex.ts"

// A record's page, shared by every record that has one (an issue, a project): what it holds in
// a reading column, its properties in a panel beside it, and its actions in the page's bar. The
// page is a container named "page" (Page's `contained`); narrow, the properties go under the
// content.

/**
 * A record's title is the largest text on its page: headings written in its body (a doc's text, an
 * issue's description) step down from it. The editor's own scale is a document's with no title
 * above it, where its first heading would be larger than the title here.
 */
export const TITLE_PX = 24
export const BODY_HEADINGS = { h1: "1.375em", h2: "1.2em", h3: "1.075em" } as const
const underTitle = stylex.createTheme(editor, BODY_HEADINGS)

const NARROW_PAGE = "@container page (max-width: 759px)"

const styles = stylex.create({
	layout: {
		position: "relative",
		display: "grid",
		gridTemplateColumns: { default: "minmax(0, 1fr) 300px", [NARROW_PAGE]: "minmax(0, 1fr)" },
		flexGrow: 1,
		minHeight: 0,
		overflow: "auto",
	},
	// in the page's bar, at its end
	toolbar: { display: "flex", alignItems: "center", gap: 6 },
	onAccent: { color: color.accent },
	onWarning: { color: color.warning },
	filled: { display: "grid", fill: "currentColor" },
	iconButton: {
		display: "grid",
		placeItems: "center",
		width: 28,
		height: 28,
		padding: 0,
		borderRadius: 999,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		backgroundColor: { default: "transparent", ":hover": color.hover },
		color: { default: color.muted, ":hover": color.fg },
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	main: { paddingInline: { default: 56, [NARROW_PAGE]: 16 } },
	// an issue's title sits lower than a project's, under its key
	mainIssue: { paddingBlock: { default: "40px 64px", [NARROW_PAGE]: "24px 24px" } },
	mainProject: { paddingBlock: { default: "40px 64px", [NARROW_PAGE]: "24px 24px" } },
	column: { maxWidth: 720, display: "flex", flexDirection: "column", gap: 20 },
	side: { paddingInline: { default: "8px 24px", [NARROW_PAGE]: 8 } },
	sideIssue: { paddingBlock: { default: "44px 0", [NARROW_PAGE]: "0 32px" } },
	sideProject: { paddingBlock: { default: "40px 0", [NARROW_PAGE]: "0 32px" } },
})

/** The words a record's page is written in: its fields, title and notes. */
export const record = stylex.create({
	sideLabel: {
		margin: 0,
		marginBlockEnd: 8,
		paddingInline: 8,
		fontSize: text.base,
		fontWeight: 500,
		color: color.muted,
	},
	/** a field typed straight into the page: no box until it is the page's own text */
	field: {
		width: "100%",
		borderWidth: 0,
		outline: "none",
		backgroundColor: "transparent",
		color: color.fg,
		fontFamily: "inherit",
		padding: 0,
		resize: "none",
		fieldSizing: "content",
	},
	title: { fontSize: text.title, fontWeight: 600, lineHeight: 1.25, letterSpacing: "-0.01em" },
	muted: { color: color.muted, padding: 48 },
	error: { margin: 0, fontSize: text.base, color: color.danger },
	archived: { margin: 0, fontSize: text.base, color: color.muted },
})

/** A round button in a record's corner: copy its link, archive it. */
export const recordButton = <M>(
	h: Html.H<M>,
	icon: "link" | "copy" | "archive" | "download" | "chat",
	label: string,
	message: M,
) =>
	h.button
		.attrs({ type: "button", "aria-label": label, title: label, ...sx(styles.iconButton) })
		.on("click", message)
		.children(FrameIcon(h, icon, 15))

/**
 * A round button that is on or off, beside a record's other buttons: star, follow. On, its icon
 * takes the tone given, and is filled when asked.
 */
export const recordToggle = <M>(
	h: Html.H<M>,
	options: {
		readonly icon: "star" | "bell"
		readonly on: boolean
		/** what a press does now: "Star" off, "Unstar" on */
		readonly label: string
		/** the fuller sentence shown on hover */
		readonly title: string
		readonly tone: "accent" | "warning"
		readonly filled?: boolean
	},
	message: M,
) =>
	h.button
		.attrs({
			type: "button",
			"aria-label": options.label,
			"aria-pressed": options.on ? "true" : "false",
			title: options.title,
			...sx(
				styles.iconButton,
				options.on && (options.tone === "accent" ? styles.onAccent : styles.onWarning),
			),
		})
		.on("click", message)
		.children(
			h.span
				.attrs(sx(options.on && options.filled === true && styles.filled))
				.children(FrameIcon(h, options.icon, 15)),
		)

/** A record's actions, for the end of its page's bar: star, follow, copy its link, archive. */
export const recordActions = <M, const A extends ReadonlyArray<View.Input<M, unknown>>>(
	h: Html.H<M>,
	/** what the record is, named for the toolbar: "Issue" */
	what: string,
	actions: A,
) =>
	h.div.attrs({ role: "toolbar", "aria-label": what, ...sx(styles.toolbar) }).children(...actions)

/** A record's page under its bar: its content in a reading column, and its properties beside it. */
export const RecordLayout = <
	M,
	const Main extends ReadonlyArray<View.Input<M, unknown>>,
	const Side extends ReadonlyArray<View.Input<M, unknown>>,
>(
	h: Html.H<M>,
	options: {
		/** the record's id: another record's page is another element */
		readonly id: string
		readonly kind: "issue" | "project" | "doc"
		readonly main: Main
		/** under the side's heading: "Properties", or "Details" on a doc */
		readonly side: Side
	},
) =>
	h.div
		.key(options.id)
		.attrs(sx(styles.layout))
		.children(
			h.div
				.attrs(sx(styles.main, options.kind === "issue" ? styles.mainIssue : styles.mainProject))
				.children(h.div.attrs(sx(styles.column, underTitle)).children(...options.main)),
			h.aside
				.attrs({
					"aria-label": options.kind === "doc" ? "Details" : "Properties",
					...sx(styles.side, options.kind === "issue" ? styles.sideIssue : styles.sideProject),
				})
				.children(
					h.h2
						.attrs(sx(record.sideLabel))
						.children(options.kind === "doc" ? "Details" : "Properties"),
					...options.side,
				),
		)
