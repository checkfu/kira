import { Effect, Schema } from "effect"
import { Component, Mount } from "effect/ui"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { AHEAD } from "./doc/TypedAhead.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import type { OwnPageKey } from "./ui/uicontext/components/OwnKeys.ts"
import { editor } from "./ui/uicontext/components/editor.stylex.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { choice, color, font } from "./ui/uicontext/components/tokens.stylex.ts"
import { touchArea } from "./ui/uicontext/components/touch.stylex.ts"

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
				active.tagName === "BUTTON" ||
				// what holds the caret while the record is on its way (doc/TypedAhead.ts), nothing typed in
				// it yet; with words in it, the page takes them and the caret follows
				(active.matches(AHEAD) && "value" in active && active.value === "")
			if (args.unnamed && idle) {
				node.focus({ preventScroll: true })
				node.select()
			}
			// Enter ends the name and goes on to the text: the name is kept as the field is left,
			// and a name has one line. A title whose editor knows it (its `pageTitle`) leaves the key to
			// that editor, which begins a line there
			node.addEventListener("keydown", (event) => {
				if (
					node.dataset["pageTitle"] !== undefined ||
					event.key !== "Enter" ||
					event.shiftKey ||
					event.isComposing
				) {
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

// A record's page, shared by every record that has one (an issue, a project, a doc): what it
// holds in a reading column, its properties in a column beside it, and its actions in the page's
// bar. Wide, the two columns read as one sheet: a set gap apart, the pair in the middle of the
// panel. The page is a container named "page" (Page's `contained`); narrow, the properties go
// under the content.

/**
 * A record's title is the largest text on its page: headings written in its body (a doc's text, an
 * issue's description) step down from it. The editor's own scale is a document's with no title
 * above it, where its first heading would be larger than the title here.
 */
const BODY_HEADINGS = { h1: "1.375em", h2: "1.2em", h3: "1.075em" } as const
const underTitle = stylex.createTheme(editor, BODY_HEADINGS)
/** a doc set to Small text: its body a size down, the headings stepping from it */
const smallUnderTitle = stylex.createTheme(editor, { ...BODY_HEADINGS, body: "14px" })

const NARROW_PAGE = "@container page (max-width: 759px)"

const styles = stylex.create({
	// an archived record's properties: the browser's own disabled group, drawn as no box at all
	readOnly: {
		display: "contents",
		margin: 0,
		padding: 0,
		borderWidth: 0,
		minInlineSize: 0,
	},
	layout: {
		position: "relative",
		display: "grid",
		// the reading column grows to its widest (720) and no more, the properties take 240, 60
		// apart; the pair sits in the middle
		gridTemplateColumns: { default: "minmax(0, 720px) 240px", [NARROW_PAGE]: "minmax(0, 1fr)" },
		columnGap: { default: 60, [NARROW_PAGE]: 0 },
		justifyContent: { default: "center", [NARROW_PAGE]: "stretch" },
		paddingInline: { default: 56, [NARROW_PAGE]: 0 },
		flexGrow: 1,
		minHeight: 0,
		overflow: "auto",
	},
	// no properties beside it: the reading column alone, in the middle of the page
	centred: {
		gridTemplateColumns: { default: "minmax(0, 720px)", [NARROW_PAGE]: "minmax(0, 1fr)" },
	},
	// a doc set to Full width: the reading column takes what the properties leave
	wide: {
		gridTemplateColumns: { default: "minmax(0, 1fr) 240px", [NARROW_PAGE]: "minmax(0, 1fr)" },
		justifyContent: "stretch",
	},
	wideCentred: { gridTemplateColumns: "minmax(0, 1fr)" },
	// a picture across the top: the whole page's width, over whatever columns there are
	covered: { gridTemplateRows: { default: "auto 1fr", [NARROW_PAGE]: "auto auto 1fr" } },
	cover: { gridColumn: "1 / -1", marginInline: { default: -56, [NARROW_PAGE]: 0 } },
	// the properties stay in view beside a long text, where they are opened and closed from the bar
	sideStays: {
		position: { default: "sticky", [NARROW_PAGE]: "static" },
		insetBlockStart: 0,
		alignSelf: "start",
	},
	// in the page's bar, at its end
	// where a finger is the pointer the round buttons are 44px apart (28px and the touch area's reach
	// of 8px each side), so no two take each other's taps
	toolbar: {
		display: "flex",
		alignItems: "center",
		gap: { default: 6, "@media (pointer: coarse)": 16 },
	},
	onAccent: { color: color.accent },
	// a starred record's star is yellow, filled
	onWarning: { color: choice.yellow },
	filled: { display: "grid", fill: "currentColor" },
	iconButton: {
		display: "grid",
		placeItems: "center",
		width: 28,
		height: 28,
		padding: 0,
		borderRadius: 999,
		// ghost, as the bar's other buttons: no ring at rest, the focus ring only on keyboard focus
		borderWidth: 0,
		backgroundColor: { default: "transparent", ":hover": color.hover },
		color: { default: color.muted, ":hover": color.fg },
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
		// drawn 28px; a finger gets 44px around its middle
		position: "relative",
		"::after": {
			content: touchArea.content,
			position: "absolute",
			insetInline: touchArea.reach,
			insetBlock: touchArea.reach,
		},
	},
	main: { paddingInline: { default: 0, [NARROW_PAGE]: 16 } },
	// an issue's title sits lower than a project's, under its key
	mainIssue: { paddingBlock: { default: "40px 64px", [NARROW_PAGE]: "24px 24px" } },
	mainProject: { paddingBlock: { default: "40px 64px", [NARROW_PAGE]: "24px 24px" } },
	column: { maxWidth: 720, display: "flex", flexDirection: "column", gap: 20 },
	// a doc set to the page's whole width
	columnWide: { maxWidth: "none" },
	side: { paddingInline: { default: 0, [NARROW_PAGE]: 8 } },
	sideIssue: { paddingBlock: { default: "44px 0", [NARROW_PAGE]: "0 32px" } },
	sideProject: { paddingBlock: { default: "40px 0", [NARROW_PAGE]: "0 32px" } },
	// a narrow page with settings: the properties still sit under the head, and the settings come last
	splitSetup: {
		gridTemplateAreas: {
			default: '"head side" "main side"',
			[NARROW_PAGE]: '"head" "side" "main" "setup"',
		},
		gridTemplateRows: { default: "auto 1fr", [NARROW_PAGE]: "auto auto auto 1fr" },
	},
	// the side's box gives its parts to the page's grid on a narrow page, so each takes its own place
	sideApart: { display: { default: null, [NARROW_PAGE]: "contents" } },
	propsApart: {
		gridArea: { default: null, [NARROW_PAGE]: "side" },
		paddingInline: { default: null, [NARROW_PAGE]: 16 },
		paddingBlock: { default: null, [NARROW_PAGE]: "12px 0" },
	},
	setupApart: {
		gridArea: { default: null, [NARROW_PAGE]: "setup" },
		paddingInline: { default: null, [NARROW_PAGE]: 16 },
		paddingBlock: { default: "16px 0", [NARROW_PAGE]: "0 32px" },
	},
	// a page with a head: on a narrow page the properties sit between it and the rest
	split: {
		gridTemplateAreas: {
			default: '"head side" "main side"',
			[NARROW_PAGE]: '"head" "side" "main"',
		},
		gridTemplateRows: { default: "auto 1fr", [NARROW_PAGE]: "auto auto 1fr" },
	},
	// a page with a head and its side put away: the head over the rest, in one column
	splitAlone: {
		gridTemplateAreas: '"head" "main"',
		gridTemplateRows: "auto 1fr",
	},
	head: { gridArea: "head", paddingBlock: { default: "40px 0", [NARROW_PAGE]: "24px 0" } },
	underHead: {
		gridArea: "main",
		paddingBlock: { default: "20px 64px", [NARROW_PAGE]: "20px 24px" },
	},
	sideSplit: {
		gridArea: "side",
		paddingInline: { default: 0, [NARROW_PAGE]: 16 },
		paddingBlock: { default: "44px 0", [NARROW_PAGE]: "12px 0" },
	},
	// the chips need no heading over them
	labelSplit: { display: { default: "block", [NARROW_PAGE]: "none" } },
})

/** The words a record's page is written in: its fields, title and notes. */
export const record = stylex.create({
	// SEEN across the apps: a record with no properties beside it (a row, a new automation) sat
	// centred on its own, so its title started 100 further in than an issue's, and jumped sideways
	// from one record to the next. It takes the layout's whole width (720 + 60 + 240) and leaves
	// the properties' place empty: every record's title starts where an issue's does
	alone: {
		boxSizing: "border-box",
		width: { default: "min(1020px, 100% - 112px)", [NARROW_PAGE]: "auto" },
		maxWidth: "none",
		marginInline: { default: "auto", [NARROW_PAGE]: 0 },
		paddingInline: { default: "0 300px", [NARROW_PAGE]: 16 },
	},
	sideLabel: {
		margin: 0,
		marginBlockEnd: 8,
		paddingInline: 8,
		fontSize: font.base,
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
	title: {
		fontSize: font.xxl,
		fontWeight: 600,
		lineHeight: 1.25,
		letterSpacing: "-0.01em",
		// above a grid that fills the page, a field would give way until nothing of it showed
		flexShrink: 0,
	},
	archived: { margin: 0, fontSize: font.base, color: color.muted },
})

/** A round button in a record's corner: copy its link, archive it. */
export const recordButton = <M>(
	h: Html.H<M>,
	icon: "link" | "copy" | "branch" | "archive" | "download" | "chat",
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
		readonly icon: "star" | "bell" | "panel"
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
			h.span.attrs(sx(options.on && options.filled === true && styles.filled)).children(
				// the icon's own fill attribute is what a filled star is drawn by: a style on the span
				// above it does not reach an svg that sets its own
				FrameIcon(
					h,
					options.icon,
					15,
					options.on && options.filled === true ? "currentColor" : "none",
				),
			),
		)

/** Whether a record page's side (its Properties) shows: ⌘. shows it or puts it away. */
export const Side = Schema.Literals(["shown", "hidden"])
export type Side = typeof Side.Type
/** A side shown, then put away, or the other way round. */
export const otherSide = (side: Side): Side => (side === "shown" ? "hidden" : "shown")
/** The model field a record page keeps its side in: shown, in a page from before too. */
export const SideField = Side.pipe(Schema.withDecodingDefaultKey(Effect.succeed("shown" as const)))

/** The button for a record page's side, beside ⌘.: it says what a press does, and is pressed while the side shows. */
export const sideToggle = <M>(h: Html.H<M>, side: Side, message: M) =>
	recordToggle(
		h,
		{
			icon: "panel",
			on: side === "shown",
			label: side === "shown" ? "Hide properties" : "Show properties",
			title: side === "shown" ? "Hide properties" : "Show properties",
			tone: "accent",
		},
		message,
	)

/** The key that, with ⌘ or Ctrl, shows or hides a record page's side. */
export const SIDE_KEY = "."

/** ⌘. ("Show or hide the side panel", in the keys sheet's Anywhere), as a record page answers it. */
export const sideKey = <M>(message: M): OwnPageKey<M> => ({
	id: "app.panel",
	key: SIDE_KEY,
	mod: true,
	shift: false,
	whileTyping: true,
	message,
})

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
	// left out, no side: nothing it draws asks for anything
	const Side extends ReadonlyArray<View.Input<M, unknown>> = [],
	const Head extends ReadonlyArray<View.Input<M, unknown>> = [],
	const Setup extends ReadonlyArray<View.Input<M, unknown>> = [],
	const Banner extends View.Input<M, unknown> = false,
	const Cover extends View.Input<M, unknown> = false,
>(
	h: Html.H<M>,
	options: {
		/** the record's id: another record's page is another element */
		readonly id: string
		readonly kind: "issue" | "project" | "doc"
		/**
		 * The top of the page, through its title. Given, a narrow page puts the properties under it
		 * and over the rest, where they read as chips; without it they come after everything.
		 */
		readonly head?: Head
		/**
		 * What an archived record says first, above its title: the `ArchivedBanner`, or a part that
		 * draws it. Every record's page puts it in this one place.
		 */
		readonly banner?: Banner
		/** A picture across the whole page, over everything else in it: a doc's cover. */
		readonly cover?: Cover | null
		readonly main: Main
		/**
		 * Under the side's heading: "Properties", or "Details" on a doc. Left out,
		 * the side's place stays empty, so the content sits where it does on the record's other pages.
		 */
		readonly side?: Side
		/**
		 * What is set once and seldom looked at (where a project's code runs, its keys), kept under
		 * the properties beside the page. Given with a head, a narrow page puts it after everything
		 * else instead, so the first screen is the record and not its settings.
		 */
		readonly setup?: Setup
		/**
		 * The side is there when asked for (a doc's Details): closed, the text is in the middle of
		 * the page; open, the side stays in view beside it. Left out, the side is always there.
		 */
		readonly asked?: "open" | "closed"
		/**
		 * The side put away by ⌘. on a page that has it from the start (an issue's Properties): the
		 * content alone in the middle of the page, as a doc's with its Details closed.
		 */
		readonly hidden?: boolean
		/** The text across the page's whole width, not a column's: a doc set to Full width. */
		readonly wide?: boolean
		/** Its text a size smaller: a doc set to Small text. */
		readonly small?: boolean
		/**
		 * An archived record: its properties are drawn as they are and take no change, in a
		 * disabled fieldset, so every picker in it reads and none opens.
		 */
		readonly readOnly?: boolean
	},
) => {
	const split = options.head !== undefined
	// put away, or not asked for: the content alone in the middle of the page
	const alone = options.hidden === true || options.asked === "closed"
	const covered = options.cover !== undefined && options.cover !== null
	const issue = options.kind === "issue"
	const name = options.kind === "doc" ? "Details" : "Properties"
	const mainView = h.div
		.attrs(
			sx(styles.main, split ? styles.underHead : issue ? styles.mainIssue : styles.mainProject),
		)
		.children(
			h.div
				.attrs(
					sx(
						styles.column,
						options.wide === true && styles.columnWide,
						options.small === true ? smallUnderTitle : underTitle,
					),
				)
				.children(
					...(split || options.banner === undefined ? [] : [options.banner]),
					...options.main,
				),
		)
	const apart = split && options.setup !== undefined
	const sideStyle = sx(
		styles.side,
		split ? styles.sideSplit : issue ? styles.sideIssue : styles.sideProject,
		options.asked === "open" && styles.sideStays,
		apart && styles.sideApart,
	)
	// with settings, the properties and the settings are two boxes of the side, each a place of the page
	const sideParts = apart
		? [
				h.div
					.key("properties")
					.attrs(sx(styles.propsApart))
					.children(...(options.side ?? [])),
				h.div
					.key("setup")
					.attrs({ role: "group", "aria-label": "Settings", ...sx(styles.setupApart) })
					.children(
						h.h2.attrs(sx(record.sideLabel)).children("Settings"),
						...(options.setup ?? []),
					),
			]
		: (options.side ?? [])
	const sideView =
		options.side === undefined
			? h.div.attrs({ "aria-hidden": "true", ...sideStyle })
			: h.aside.attrs({ "aria-label": name, ...sideStyle }).children(
					h.h2.attrs(sx(record.sideLabel, split && styles.labelSplit)).children(name),
					...(options.readOnly === true
						? [
								h.fieldset
									.attrs({ "aria-label": name, ...sx(styles.readOnly) })
									.disabled(true)
									.children(...sideParts),
							]
						: sideParts),
				)
	return h.div
		.key(options.id)
		.attrs(
			sx(
				styles.layout,
				split && (alone ? styles.splitAlone : apart ? styles.splitSetup : styles.split),
				alone && styles.centred,
				options.wide === true && styles.wide,
				options.wide === true && alone && styles.wideCentred,
				covered && styles.covered,
			),
		)
		.children(
			covered && h.div.attrs(sx(styles.cover)).children(options.cover ?? false),
			options.head !== undefined &&
				h.div
					.attrs(sx(styles.main, styles.head))
					.children(
						h.div
							.attrs(sx(styles.column, options.wide === true && styles.columnWide))
							.children(options.banner ?? false, ...options.head),
					),
			// with a head, the properties come before the rest in reading order too: a narrow page
			// shows them there, and a reader or the Tab key meets them where they are seen
			...(alone ? [mainView] : split ? [sideView, mainView] : [mainView, sideView]),
		)
}
