import type { CanvasVersion } from "@kira/board/Designs"
import type { Pressed } from "./Keys.ts"
import { Effect, Schema, Stream } from "effect"
import { Component, Mount } from "effect/ui"
import { VirtualList, VirtualListScrollTarget } from "effect/ui/kit"
import type { View } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Checkbox } from "../ui/uicontext/components/Checkbox.ts"
import { FrameIcon } from "../ui/uicontext/components/AppFrame.ts"
import { Button, buttonStyle } from "../ui/uicontext/components/Button.ts"
import { Popover, PopoverTrigger } from "../ui/uicontext/components/Popover.ts"
import { Input } from "../ui/uicontext/components/FormControls.ts"
import { isAbsolute, laysOut } from "./Flow.ts"
import type { ContextMenuArea } from "../ui/uicontext/components/ContextMenu.ts"
import { SegmentedControl } from "../ui/uicontext/components/SegmentedControl.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, font } from "../ui/uicontext/components/tokens.stylex.ts"
import { labelOf } from "./LayerLabels.ts"
import { ShowPicked } from "./Folds.ts"
import { LayoutIcon, layoutOf } from "./LayoutIcon.ts"
import { treeDrag } from "./LayerTree.ts"
import type { TreeDrop } from "./LayerTree.ts"
import { shortWhen, side } from "./SideRows.ts"
import type { Layer } from "./StageTypes.ts"

// The design page's side: its pages, the layers of the page shown as a tree, and the versions
// kept. It draws what it is given and says what was asked of it; the page decides what happens.

const selectName = (node: HTMLInputElement) => {
	node.focus({ preventScroll: true })
	node.select()
}

export const FocusName = Mount.make("DesignPage.FocusName", {}, (node: HTMLInputElement) =>
	Effect.sync(() => selectName(node)).pipe(Effect.as(Component.noop)),
)

const LayerName = Html.ref("DesignPage.layerName", "input")
export const focusLayerName = () => [
	HtmlCommand.focus(LayerName, () => Component.noop),
	HtmlCommand.select(LayerName, () => Component.noop),
]

// A collapsing sidebar still has a width. Wait for the shell to reopen it before taking focus.
const RevealLayerName = Mount.make("DesignPage.RevealLayerName", {}, (node: HTMLInputElement) =>
	Effect.callback<void>((resume) => {
		const show = node
			.closest("[data-shell-frame]")
			?.querySelector<HTMLButtonElement>('[data-shell-sidebar][aria-expanded="false"]')
		if (show === undefined || show === null) {
			resume(Effect.void)
			return Effect.void
		}
		const opened = new MutationObserver(() => {
			opened.disconnect()
			resume(Effect.sync(() => selectName(node)))
		})
		opened.observe(show, { attributes: true, attributeFilter: ["aria-expanded"] })
		show.click()
		return Effect.sync(() => opened.disconnect())
	}).pipe(Effect.as(Component.noop)),
)

/** Focus on a row ↑ or ↓ went to, so the next key goes on from it. */
export const FocusRow = Mount.make(
	"DesignPage.FocusRow",
	{ args: { want: Schema.Boolean } },
	// the body runs once per row: each later step to it comes as a change of its args
	(node: HTMLButtonElement, _args, changes) =>
		Stream.runForEach(changes, ({ want }) =>
			Effect.sync(() => {
				if (want) {
					node.focus()
				}
			}),
		).pipe(Effect.as(Component.noop)),
)

/** A row of the layers list: a layer, how deep it is in the frames listed, and the frame it is in. */
interface Row {
	readonly layer: Layer
	readonly depth: number
	readonly parent: Layer | null
}

/** The rows of the layers list, top to bottom as they show: the front layer first in each. */
const shownRows = (
	tops: ReadonlyArray<Layer>,
	inside: (frame: string) => ReadonlyArray<Layer>,
	folded: ReadonlySet<string>,
): ReadonlyArray<Row> => {
	const rows: Array<Row> = []
	const walk = (layers: ReadonlyArray<Layer>, depth: number, parent: Layer | null) => {
		for (const layer of layers.toReversed()) {
			rows.push({ layer, depth, parent })
			if (layer.kind === "frame" && !folded.has(layer.id)) {
				walk(inside(layer.id), depth + 1, layer)
			}
		}
	}
	walk(tops, 0, null)
	return rows
}

export const matchesLayer = (layer: Layer, beside: ReadonlyArray<Layer>, words: string) =>
	labelOf(layer, beside).toLowerCase().includes(words) ||
	(layer.kind === "text" && layer.content.toLowerCase().includes(words))

/**
 * The layers of the page with `text` in their names or, of a text, in its words, as a list: the
 * front layer first in each frame, a frame before what is in it, folded frames searched too.
 * Nothing for no words.
 */
export const foundLayers = (
	tops: ReadonlyArray<Layer>,
	inside: (frame: string) => ReadonlyArray<Layer>,
	text: string,
): ReadonlyArray<Layer> => {
	const words = text.trim().toLowerCase()
	return words === ""
		? []
		: shownRows(tops, inside, new Set()).flatMap(({ layer }) =>
				matchesLayer(layer, layer.parent === null ? tops : inside(layer.parent), words)
					? [layer]
					: [],
			)
}

/** The icon of a kind of layer; a kind this page was not made to know is drawn as a plain box. */
const kindIcon = (kind: string) =>
	kind === "frame"
		? "panel"
		: kind === "text"
			? "type"
			: kind === "image"
				? "image"
				: kind === "vector"
					? "pencil"
					: kind === "shader"
						? "sparkle"
						: kind === "control"
							? "sliders"
							: "square"

/**
 * A layer's icon in the list. A rectangle and an ellipse are frames, but bare ones: nothing in
 * them and no layout, inside another frame. They carry a shape's icon, round when every corner is
 * rounded all the way. One straight on a page is a frame however bare: only a frame sits there.
 */
export const iconOf = (
	layer: Pick<Layer, "kind" | "styles" | "parent">,
	holds: boolean,
): "panel" | "type" | "image" | "pencil" | "sparkle" | "sliders" | "square" | "circle" =>
	layer.kind !== "frame" || layer.parent === null || holds || (layer.styles["display"] ?? "") !== ""
		? kindIcon(layer.kind)
		: layer.styles["border-top-left-radius"] === "50%"
			? "circle"
			: "square"

/** How many versions are ready in the list before it opens, so it opens full; open, it has them all. */
const READY_VERSIONS = 12

/** The versions' list's id, which its button opens. */
const VERSIONS = "design-versions"

/**
 * What makes a version, said on its button: the board keeps the design whole after each edit a
 * person makes, and after each turn of a bot's edits.
 */
const VERSIONS_SAY =
	"Each change a person makes saves the design as a version, and so does each turn of a bot's changes; bring any of them back from here."

/** The side's own styles; the page borrows a row's for its zoom label. */
/** Below this the page is a phone's: the canvas alone, its sides put away. */
const NARROW = "@media (max-width: 639px)"

export const panel = stylex.create({
	/** the words under a side's heading: what is found, or what is asked for */
	says: { padding: 8, fontSize: font.base, color: color.muted, lineHeight: 1.5 },
	find: { margin: 0, paddingInline: 8 },
	// a phone has no room for it beside the canvas: the canvas is what is shown there
	// as wide on every tab, as the inspector across from it: a token is a name and a value side by
	// side, and the canvas does not move when the tab does
	side: {
		width: 280,
		flexShrink: 0,
		display: { default: "flex", [NARROW]: "none" },
		flexDirection: "column",
		gap: 12,
		padding: 8,
		overflow: "auto",
		// what it hides off to the side scrolls and clips with it, as the inspector's does
		position: "relative",
		borderInlineEndWidth: 1,
		borderInlineEndStyle: "solid",
		borderInlineEndColor: color.line,
	},
	// the sidebar's column holds it: that is its width, edge and padding, and it fills the column
	// SEEN: a long list of layers squeezed the tabs and the file's name: it is as tall as what is in
	// it, and the column scrolls
	inColumn: {
		flexGrow: 1,
		flexShrink: 0,
		minWidth: 0,
		display: "flex",
		flexDirection: "column",
		gap: 12,
	},
	/** no taller than its room, however long what is in it: that scrolls by itself, under the tabs */
	within: { flexBasis: 0, flexShrink: 1, minHeight: 0, overflow: "hidden" },
	versions: { marginBlockStart: "auto" },
	versionsList: { minWidth: 240, maxWidth: 440 },
	versionsTop: { paddingInline: 8, paddingBlock: 4 },
	versionLabel: { color: color.fg },
	count: { marginInlineStart: 6, color: color.muted, fontVariantNumeric: "tabular-nums" },
	headed: { display: "flex", alignItems: "center", justifyContent: "space-between" },
	row: {
		display: "flex",
		alignItems: "center",
		gap: 6,
		width: "100%",
		minWidth: 0,
		minHeight: 28,
		paddingInline: 8,
		borderWidth: 0,
		borderRadius: 6,
		backgroundColor: { default: "transparent", ":hover": color.hover },
		color: color.fg,
		fontSize: font.base,
		textAlign: "start",
		cursor: "pointer",
	},
	current: { backgroundColor: color.selected },
	// pointed at on the canvas: as the row looks when it is pointed at itself
	hovered: { backgroundColor: color.hover },
	// a layer's line is picked and pointed at as a whole, its marks included: as wide as a page's
	// row above it, so the two lists select at one width
	rowLine: {
		position: "relative",
		display: "flex",
		alignItems: "center",
		borderRadius: 6,
		backgroundColor: { default: "transparent", ":hover": color.hover },
	},
	// the line draws the picked and the pointed-at ground: the button in it draws none
	inLine: { backgroundColor: "transparent" },
	faded: { opacity: 0.5 },
	// a layer that links somewhere when presented: a quiet mark after its name
	linked: { display: "inline-flex", flexShrink: 0, color: color.muted },
	talked: {
		color: color.muted,
		fontSize: font.base,
		marginInlineStart: "auto",
		paddingInlineEnd: 4,
	},
	rename: { flex: 1, minWidth: 0, height: 26, fontSize: font.base },
	flag: {
		display: "grid",
		placeItems: "center",
		flexShrink: 0,
		width: 22,
		height: 22,
		padding: 0,
		borderWidth: 0,
		borderRadius: 4,
		backgroundColor: { default: "transparent", ":hover": color.hover },
		color: color.muted,
		cursor: "pointer",
		opacity: {
			default: 0,
			":focus-visible": 1,
			[stylex.when.ancestor(":hover")]: {
				default: null,
				"@media (hover: hover) and (pointer: fine)": 1,
			},
			"@media (hover: none)": 1,
		},
	},
	// the chevron stands in the room before the row's icon, over the row's own button
	fold: {
		position: "absolute",
		insetInlineStart: 0,
		insetBlock: 0,
		display: "grid",
		placeItems: "center",
		width: 24,
		padding: 0,
		borderWidth: 0,
		backgroundColor: "transparent",
		color: { default: color.muted, ":hover": color.fg },
		cursor: "pointer",
	},
	foldShut: { transform: "rotate(-90deg)" },
	// every row of the tree leaves that room, so names line up whether or not there is a chevron
	treeRow: { paddingInlineStart: 24 },
	flagOn: { opacity: 1, color: color.fg },
	none: { margin: 0, paddingInline: 8, fontSize: font.base, color: color.muted, lineHeight: 1.5 },
})

/** A layer placed by itself in a frame that lays the others out: a cross through a box's corner. */
const AbsoluteMark = <M>(h: Html.H<M>) =>
	h.svg
		.attrs({
			width: "13",
			height: "13",
			viewBox: "0 0 24 24",
			fill: "none",
			stroke: "currentColor",
			"stroke-width": "1.65",
			"stroke-linecap": "round",
			"stroke-linejoin": "round",
			"aria-hidden": "true",
		})
		.children(h.path.attrs({ d: "M4 4h16v16H4zM9 4v5H4" }))

/** How tall a row is until it is measured, how far a row steps in from its frame's, and how many are drawn first. */
const ROW_HEIGHT = 28
const STEP_IN = 14
const FIRST_ROWS = 60

const MENU_ROW = "menu-row:"

/** The id a row's menu opens from, and the layer it is the row of; none for an id of another. */
const menuRowId = (layer: string) => `${MENU_ROW}${layer}`
export const layerOfMenuRow = (id: string | null): string | null =>
	id?.startsWith(MENU_ROW) === true ? id.slice(MENU_ROW.length) : null

/** What the side says was asked of it. */
interface SidePanelTo<M> {
	/** the other tab was picked */
	readonly tabbed: (tab: SideTab) => M
	readonly picked: (layer: string, shift: boolean) => M
	/** a layer's row is pointed at, or no longer (null) */
	readonly hovered: (layer: string | null) => M
	/** ↑ or ↓ on a row: the row above or below it */
	readonly stepped: (layer: string, shift: boolean) => M
	/** a row's name is to be typed over; null when that is given up */
	readonly renaming: (layer: string | null) => M
	readonly renamed: (layer: string, name: string) => M
	readonly flagged: (layer: string, slot: "hidden" | "locked") => M
	readonly dropped: (drop: TreeDrop) => M
	/** a frame's chevron: fold it, or open it */
	readonly folded: (frame: string) => M
	/** a layer was picked, here or on the canvas: its row is to be seen */
	readonly shown: (layer: string) => M
	readonly compare?: (mark: number, shown: number) => M
	readonly versionPicked: (mark: number) => M
	/** a label is asked for a version, over the one it has */
	readonly versionLabelled: (mark: number, was: string) => M
	/** only the versions with a label are listed, or all of them again */
	readonly labelledOnly: (on: boolean) => M
	/** the versions' list opened or closed (its button, Escape, a click outside) */
	readonly versionsToggled: (open: boolean) => M
	/** words typed in the box that finds a layer by its name */
	readonly found: (text: string) => M
	/** a key the rows don't answer */
	readonly idle: () => M
	/**
	 * a key pressed on a layer's row: the canvas's keys are heard there too, so a layer picked in
	 * the list is deleted, copied or grouped as on the canvas; undefined leaves the key the row's
	 */
	readonly pressed: (pressed: Pressed) => M | undefined
}

/** What the side can show, as its tabs name it. */
export const SIDE_TABS = ["design", "icons", "theme"] as const
type SideTab = (typeof SIDE_TABS)[number]

export const SidePanel = <M, R = never, T = never>(
	h: Html.H<M>,
	options: {
		readonly locked: boolean
		/** the sidebar's column holds it, not the page: it has no width, edge or padding of its own */
		readonly inColumn?: boolean
		/** what the side shows: the pages and layers, or the theme */
		readonly tab: SideTab
		/** the theme, while it is what is shown */
		readonly theme: ReadonlyArray<View.Content<M, T>>
		/** the icons, while they are what is shown */
		readonly icons: View.Content<M, T> | false
		/** the list of pages, over the layers */
		readonly pages: View.Content<M, R>
		/** the components, between them: nothing when there are none */
		readonly components: View.Content<M, R> | false
		/** the shown page's top frames, and what is inside a frame, back to front: a frame
		 * that is an instance holds the layers it draws, listed dimmed but for its slots */
		readonly tops: ReadonlyArray<Layer>
		readonly inside: (frame: string) => ReadonlyArray<Layer>
		/** the ids listed dimmed: parts of an instance, where its component does not say a slot */
		readonly dimmed: ReadonlySet<string>
		readonly selected: string | null
		/** the layers picked beside the selected one */
		readonly also: ReadonlySet<string>
		/** the frames whose layers are not listed: see Folds.ts */
		readonly folded: ReadonlySet<string>
		/** the layer pointed at on the canvas */
		readonly hovered: string | null
		/** the layer whose name is being typed over */
		readonly renaming: string | null
		readonly versions: ReadonlyArray<CanvasVersion>
		/** whether the versions' list is open */
		readonly versionsOpen: boolean
		/** whether it lists only those with a label */
		readonly labelledOnly: boolean
		/** the words typed to find a layer by its name, "" for none */
		readonly find: string
		/** the layer whose row is to be in sight, and how many were before it */
		readonly rowTo: { readonly layer: string; readonly count: number } | null
		/** the row ↑ or ↓ last went to: it takes focus as it shows */
		readonly stepped: string | null
		/** who made a version, by name */
		readonly byOf: (by: string) => string
		/** the frame a layer links to, while it is one on a page */
		readonly linkedTo: (layer: Layer) => Layer | undefined
		/** how many open comments are on a layer */
		readonly talkedOf: (layer: Layer) => number
		/** makes a layer's row open the right-click menu, the canvas's own, for that layer */
		readonly menuArea: ContextMenuArea
		/** what goes under the versions */
		readonly after: View.Content<M, R>
		readonly to: SidePanelTo<M>
	},
) => {
	const shown = options.versions.find((version) => version.shown)
	const { locked, tops, inside, versions, byOf, linkedTo, talkedOf, to } = options
	const labelled = versions.filter(({ label }) => label !== null)
	const listed = options.labelledOnly && labelled.length > 0 ? labelled : versions
	const also = options.also
	/** a row's name, numbered among the layers it is listed with */
	const label = (layer: Layer) =>
		labelOf(layer, layer.parent === null ? tops : inside(layer.parent))
	const finding = options.find.trim() !== ""
	// a row of what was found stands alone: its frame's layers are not listed under it
	const rows: ReadonlyArray<Row> =
		options.tab !== "design"
			? []
			: finding
				? foundLayers(tops, inside, options.find).map((layer) => ({
						layer,
						depth: 0,
						parent: null,
					}))
				: shownRows(tops, inside, options.folded)
	// ↑ and ↓ go along the rows as they show; the canvas's keys act on the layer picked
	const rowKey = (layer: Layer, pressed: Pressed) => {
		// a row gone to with Tab is not picked yet: Enter picks it, as on any button
		if (pressed.key === "Enter" && layer.id !== options.selected) {
			return to.picked(layer.id, pressed.shift)
		}
		const way =
			pressed.mod || pressed.alt
				? 0
				: pressed.key === "ArrowUp"
					? -1
					: pressed.key === "ArrowDown"
						? 1
						: 0
		if (way === 0) {
			return to.pressed(pressed)
		}
		const next = rows[rows.findIndex((row) => row.layer.id === layer.id) + way]
		return next === undefined ? to.idle() : to.stepped(next.layer.id, pressed.shift)
	}
	// a row's own switches: shown while it is pointed at, and always when they are on
	const flagButton = (layer: Layer, slot: "hidden" | "locked") =>
		h.button
			.attrs({
				type: "button",
				"aria-label": `${slot === "hidden" ? (layer.hidden ? "Show" : "Hide") : layer.locked ? "Unlock" : "Lock"} ${label(layer)}`,
				"aria-pressed": layer[slot] ? "true" : "false",
				disabled: locked ? "" : undefined,
				...sx(panel.flag, layer[slot] && panel.flagOn),
			})
			.on("click", to.flagged(layer.id, slot))
			.children(FrameIcon(h, slot === "hidden" ? (layer.hidden ? "eyeOff" : "eye") : "lock", 13))
	const layerIcon = (layer: Layer) => {
		const icon = layer.component
			? "component"
			: layer.master === null
				? iconOf(layer, inside(layer.id).length > 0)
				: "instance"
		return icon === "panel" ? LayoutIcon(h, layoutOf(layer.styles)) : FrameIcon(h, icon)
	}
	// over the start of the row, in the room before its icon: the button beside it is the row's own
	const foldButton = (layer: Layer) => {
		const folded = options.folded.has(layer.id)
		return h.button
			.attrs({
				type: "button",
				"aria-label": `${folded ? "Expand" : "Collapse"} ${label(layer)}`,
				"aria-expanded": folded ? "false" : "true",
				...sx(panel.fold, folded && panel.foldShut),
			})
			.on("click", to.folded(layer.id))
			.children(FrameIcon(h, "chevronDown", 12))
	}
	/** What a row shows, in the element the list gives it. */
	const drawnRow = (
		{ layer, parent }: Row,
		element: Html.Element<M, never, Html.Events, HTMLLIElement, "li">,
	) =>
		element.children(
			options
				.menuArea(h.div.attrs({ tabindex: "-1" }), menuRowId(layer.id))
				.attrs(
					sx(
						panel.rowLine,
						layer.id === options.hovered && panel.hovered,
						(layer.id === options.selected || also.has(layer.id)) && panel.current,
						stylex.defaultMarker(),
					),
				)
				.on("pointerenter", ({ pointerType }) =>
					pointerType === "touch" ? undefined : to.hovered(layer.id),
				)
				.on("pointerleave", to.hovered(null))
				.children(
					options.renaming === layer.id
						? Input(h, { style: panel.rename })
								.key(`rename:${layer.id}`)
								// the name it starts with, not its live value: each key typed draws the panel
								// again, and a live value would put the old name back over the typing
								.attrs({ "aria-label": "Layer name", maxlength: "200", value: layer.name })
								.ref(LayerName)
								.onMount(RevealLayerName())
								.on("change", ({ value }) => to.renamed(layer.id, value))
								.on("keydown", ({ key }) => (key === "Escape" ? to.renaming(null) : to.idle()))
						: h.button
								.attrs({
									type: "button",
									"aria-pressed": layer.id === options.selected ? "true" : "false",
									"data-row": layer.id,
									"data-kind": layer.kind,
									"data-instance": layer.master === null ? undefined : "",
									...sx(
										panel.row,
										panel.treeRow,
										panel.inLine,
										(layer.hidden || options.dimmed.has(layer.id)) && panel.faded,
									),
								})
								.on("click", ({ shift }) => to.picked(layer.id, shift))
								.on("dblclick", to.renaming(layer.id))
								// as a file is renamed: F2 on its row; the canvas's keys act on the layer picked
								.on(
									"keydown",
									({ key, code, meta, ctrl, shift, alt }) =>
										key === "F2"
											? to.renaming(layer.id)
											: rowKey(layer, { key, code, mod: meta || ctrl, shift, alt }),
									{ preventDefault: true },
								)
								.onMount(FocusRow({ want: layer.id === options.stepped }))
								.children(
									layerIcon(layer),
									h.span.attrs(sx(side.name)).children(label(layer)),
									// out of the flow of the frame it is in: its order there is not where it is
									parent !== null &&
										laysOut(parent.styles) &&
										isAbsolute(layer.styles) &&
										h.span
											.attrs({
												role: "img",
												"aria-label": "Absolute position",
												title: "Absolute position",
												...sx(panel.linked),
											})
											.children(AbsoluteMark(h)),
									linkedTo(layer) !== undefined &&
										h.span
											.attrs({
												role: "img",
												"aria-label": `Links to ${label(linkedTo(layer) ?? layer)}`,
												title: `Links to ${label(linkedTo(layer) ?? layer)}`,
												...sx(panel.linked),
											})
											.children(FrameIcon(h, "link", 13)),
									talkedOf(layer) > 0 &&
										h.span
											.attrs({
												"aria-label": `${talkedOf(layer)} open ${talkedOf(layer) === 1 ? "comment" : "comments"}`,
												...sx(panel.talked),
											})
											.children(String(talkedOf(layer))),
								),
					!finding && layer.kind === "frame" && inside(layer.id).length > 0 && foldButton(layer),
					flagButton(layer, "locked"),
					flagButton(layer, "hidden"),
				),
		)

	// only the rows near what the side shows are drawn: a design may have thousands of layers
	const list = VirtualList(h, {
		props: {
			keys: rows.map((row) => row.layer.id),
			itemSize: ROW_HEIGHT,
			initialCount: FIRST_ROWS,
			overscan: 8,
			scrollContainer: "nearest",
			...(options.rowTo === null
				? {}
				: {
						scrollTo: {
							target: VirtualListScrollTarget.Key({ key: options.rowTo.layer }),
							align: "nearest" as const,
							id: options.rowTo.count,
						},
					}),
		},
		view: (virtual) =>
			virtual.list(h.ul.attrs(sx(side.list))).children(
				virtual.items.flatMap((index) => {
					const row = rows[index]
					return row === undefined
						? []
						: [
								drawnRow(
									row,
									virtual.item({
										element: h.li
											.key(row.layer.id)
											.attrs({ "aria-level": String(row.depth + 1) })
											.style({ paddingInlineStart: `${row.depth * STEP_IN}px` }),
										index,
									}),
								),
							]
				}),
			),
	})

	const tabs = SegmentedControl(h, {
		label: "Beside the canvas",
		value: options.tab,
		// the column's own size: the kit's `sm` is a toolbar's 11px text, under the rows' below it
		size: "lg",
		fullWidth: true,
		options: [
			{ value: "design", label: "Design", title: "Pages and layers (⌥1)" },
			{ value: "icons", label: "Icons", title: "Icons to put in the design (⌥3)" },
			{ value: "theme", label: "Theme", title: "Tokens, text styles and fonts (⌥2)" },
		],
		onChange: (value) => to.tabbed(SIDE_TABS.find((each) => each === value) ?? "design"),
	})
	// one side with either in it, so the tab just pressed keeps the focus
	if (options.tab === "theme") {
		return h.aside
			.attrs({
				"aria-label": "Theme",
				...sx(options.inColumn === true ? panel.inColumn : panel.side),
			})
			.children(tabs, ...options.theme)
	}
	if (options.tab === "icons") {
		return h.aside
			.attrs({
				"aria-label": "Icons",
				...sx(options.inColumn === true ? panel.inColumn : panel.side, panel.within),
			})
			.children(tabs, options.icons)
	}
	return h.aside
		.attrs({
			"aria-label": "Pages and layers",
			...sx(options.inColumn === true ? panel.inColumn : panel.side),
		})
		.children(
			tabs,
			options.pages,
			options.components,
			h.section
				.attrs({ "aria-label": "Layers" })
				.onMount(ShowPicked({ layer: options.selected }).pipe(Mount.map(to.shown)))
				.children(
					h.h2.attrs(sx(side.heading)).children("Layers"),
					tops.length > 0 &&
						Input(h, { size: "sm" })
							.key("find-layer")
							.attrs({
								type: "search",
								"aria-label": "Find a layer",
								placeholder: "Find a layer…",
							})
							.value(options.find)
							.on("input", ({ value }) => to.found(value)),
					tops.length === 0
						? h.p.attrs(sx(panel.none)).children("No layers on this page.")
						: rows.length === 0
							? h.p.attrs(sx(panel.none)).children("No layer has that in its name or its words.")
							: h.div.key("rows").onMount(treeDrag(to.dropped)).children(list),
				),
			// out of the layers' way: a button at the foot of the side, and the list over it when pressed
			(versions.length > 1 || labelled.length > 0) &&
				h.div.attrs(sx(panel.versions)).children(
					PopoverTrigger(h, {
						target: VERSIONS,
						style: buttonStyle({ size: "sm", emphasis: "ghost" }),
					})
						.attrs({ "aria-label": `Versions ${versions.length}`, title: VERSIONS_SAY })
						.children("Versions", h.span.attrs(sx(panel.count)).children(String(versions.length))),
					Popover(h, {
						id: VERSIONS,
						open: options.versionsOpen,
						onToggle: to.versionsToggled,
						placement: "top-start",
						label: "Versions",
						style: panel.versionsList,
						children: [
							labelled.length > 0 &&
								h.div.attrs(sx(panel.versionsTop)).children(
									Checkbox(h, {
										checked: options.labelledOnly,
										label: "Labelled only",
										onToggle: to.labelledOnly,
									}),
								),
							h.ul.attrs(sx(side.list)).children(
								(options.versionsOpen ? listed : listed.slice(0, READY_VERSIONS)).map((version) =>
									h.li
										.key(String(version.mark))
										.attrs(sx(side.row))
										.children(
											// when, and under it who: each whole, however narrow the side
											h.span
												.attrs({
													title: `${byOf(version.by)} · ${new Date(version.at).toLocaleString()}`,
													...sx(side.rowText),
												})
												.children(
													h.span
														.attrs(sx(side.name, version.label !== null && panel.versionLabel))
														.children(version.label ?? shortWhen(version.at)),
													h.span
														.attrs(sx(side.name, side.rowBy))
														.children(
															version.label === null
																? byOf(version.by)
																: `${shortWhen(version.at)} · ${byOf(version.by)}`,
														),
												),
											!locked &&
												Button(h, { size: "sm", emphasis: "ghost", iconOnly: true })
													.attrs({
														"aria-label":
															version.label === null
																? `Label the version of ${shortWhen(version.at)}`
																: `Change the label ${version.label}`,
														title: "Label",
													})
													.on("click", to.versionLabelled(version.mark, version.label ?? ""))
													.children(FrameIcon(h, "pencil", 13)),
											!version.shown &&
												shown !== undefined &&
												to.compare !== undefined &&
												Button(h, { size: "sm", emphasis: "ghost" })
													.on("click", to.compare(version.mark, shown.mark))
													.children("Compare"),
											version.shown
												? h.span.attrs(sx(side.rowEnd)).children("Shown")
												: !locked &&
														Button(h, { size: "sm", emphasis: "ghost" })
															.attrs({
																"aria-label": `Bring back the version ${version.label ?? `of ${shortWhen(version.at)}`}`,
															})
															.on("click", to.versionPicked(version.mark))
															.children("Bring back"),
										),
								),
							),
						],
					}),
				),
			options.after,
		)
}
