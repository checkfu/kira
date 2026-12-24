import { DARK, DEFAULT_MODE, modesOf, tokensInMode } from "@kira/board/TokenKinds"
import type { Tokened } from "@kira/board/TokenKinds"
import { DRAWN_STYLE } from "@kira/board/Alone"
import { drawingSrc } from "@kira/board/CanvasHtml"
import { drawnStyles } from "@kira/board/ColourText"
import { piecesOf } from "@kira/board/Runs"
import type { Rich } from "@kira/board/Runs"
import { runAttrs } from "./TextDom.ts"
import { labelOf } from "./LayerLabels.ts"
import { Mount } from "effect/ui"
import type { View } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { fontSources } from "@kira/board/FontFile"
import { controlIn, standing } from "@kira/board/Control"
import { stillOf } from "@kira/board/Shader"
import { ControlPicture } from "./ControlPicture.ts"
import { CarryFonts } from "./Fonts.ts"
import { Shade } from "./Shades.ts"
import { unclamped } from "./Clamp.ts"
import { PenTrack } from "./Pen.ts"
import type { PenShown } from "./Pen.ts"
import { Icon } from "../ui/uicontext/components/whiteboard/icons.ts"
import { touch } from "../ui/uicontext/components/Touch.ts"
import type { Camera } from "../ui/uicontext/components/canvas/Camera.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { KINDS } from "@kira/board/Canvas"
import { color, font } from "../ui/uicontext/components/tokens.stylex.ts"
import { BotFace } from "../bots/Face.ts"
import { facing } from "./AtWork.ts"
import type { AtWork } from "./AtWork.ts"
import type { Shape } from "./Mode.ts"
import { WordsHeard } from "./CursorChat.ts"
import { PointTrack } from "./PathEdit.ts"
import type { PointsShown } from "./PathEdit.ts"
import type { Measure } from "./Measure.ts"
import type { Guide } from "./Snap.ts"
import { StageMessage } from "./StageTypes.ts"
import type { Box, Layer } from "./StageTypes.ts"
import { TypeWords } from "./TypeWords.ts"
import { shown, EDGES } from "./StageReads.ts"
import { Track } from "./StageTrack.ts"
import { DragHandle, DragTurn } from "./DragHandle.ts"

/**
 * The canvas, for the page to give the caret back to: it hears its keys (Enter, Backspace, the
 * arrows) only while it has it, and a sheet over it that ends takes the caret with it.
 */
export const CanvasRef = Html.ref("DesignStage.Canvas", "div")

/** Where the camera starts: the first frame a little in from the corner. */
export const FIRST_VIEW: Camera = { x: -64, y: -56, zoom: 1 }

/** Where on the canvas a frame was put, as its left and top say: nothing for one never moved. */
const onCanvas = (styles: Readonly<Record<string, string>>): Record<string, string> => {
	const { left, top } = styles
	return left === undefined || top === undefined || left === "" || top === ""
		? {}
		: { position: "absolute", left, top }
}

/** A frame on the canvas as it is drawn on its board: without the left and top the board took. */
const unplaced = <L extends { readonly styles: Readonly<Record<string, string>> }>(layer: L): L => {
	const { left: _left, top: _top, ...styles } = layer.styles
	return { ...layer, styles }
}

/** The address of a stored file: the only thing an image fetches. */
const STORED = /^\/api\/files\/[\w-]{1,80}$/u

const styles = stylex.create({
	handles: { position: "absolute", pointerEvents: "none" },
	// a speech mark at a layer's corner, the count of what is open on it
	/** a pin whose layer is gone: hollow, so it reads as about what is no longer there */
	strayPin: {
		backgroundColor: color.panel,
		color: color.accent,
		outlineWidth: 1.5,
		outlineStyle: "solid",
		outlineColor: color.accent,
		outlineOffset: -1.5,
	},
	pin: {
		position: "absolute",
		transform: "translate(-50%, -50%)",
		minWidth: 20,
		height: 20,
		paddingInline: 6,
		borderRadius: "10px 10px 10px 2px",
		borderWidth: 0,
		backgroundColor: color.accent,
		color: "white",
		fontSize: 11,
		fontWeight: 600,
		lineHeight: "20px",
		cursor: "pointer",
		boxShadow: "0 1px 3px rgb(0 0 0 / 0.35)",
	},
	// where a dragged layer would go: a line between layers, or a frame's whole box
	// the pen's sheet: over the whole canvas, taking every press while a path is drawn
	points: { position: "absolute", inset: 0, outline: "none", touchAction: "none" },
	pen: {
		position: "absolute",
		inset: 0,
		cursor: "crosshair",
		outline: "none",
		touchAction: "none",
	},
	penLines: { position: "absolute", inset: 0, width: "100%", height: "100%", overflow: "visible" },
	measures: {
		position: "absolute",
		inset: 0,
		width: "100%",
		height: "100%",
		pointerEvents: "none",
		overflow: "visible",
		stroke: "#f43f5e",
		strokeWidth: 1,
	},
	measureLabel: { fill: "#f43f5e", stroke: "none", fontSize: 11, fontWeight: 500 },
	guides: {
		position: "absolute",
		inset: 0,
		width: "100%",
		height: "100%",
		pointerEvents: "none",
		overflow: "visible",
		stroke: "#f43f5e",
		strokeWidth: 1,
	},
	marquee: {
		position: "absolute",
		pointerEvents: "none",
		backgroundColor: "color-mix(in srgb, var(--stage_sweep) 12%, transparent)",
		outlineStyle: "solid",
		outlineWidth: 1,
		outlineColor: color.accent,
		"--stage_sweep": color.accent,
	},
	drop: {
		position: "absolute",
		pointerEvents: "none",
		backgroundColor: "color-mix(in srgb, var(--stage_drop) 25%, transparent)",
		outlineStyle: "solid",
		outlineWidth: 1,
		outlineColor: color.accent,
		"--stage_drop": color.accent,
	},
	// someone else's pointer: its tip is the place, its flag says whose
	pointer: {
		position: "absolute",
		pointerEvents: "none",
		display: "flex",
		alignItems: "flex-start",
		transitionProperty: "left, top",
		transitionDuration: "80ms",
		transitionTimingFunction: "linear",
	},
	arrow: { width: 12, height: 16, clipPath: "polygon(0 0, 0 100%, 32% 74%, 100% 74%)" },
	flag: {
		marginBlockStart: 12,
		paddingInline: 4,
		borderRadius: 3,
		fontSize: 10,
		lineHeight: "14px",
		color: "#fff",
		whiteSpace: "nowrap",
	},
	handle: {
		position: "absolute",
		pointerEvents: "auto",
		touchAction: "none",
		backgroundColor: "transparent",
	},
	// the sides are lines to catch, not drawn, and outside the edge only: a thin one is not
	// offered at all, and a press on it is carried
	left: { insetBlock: 0, left: -6, width: 7, cursor: "ew-resize" },
	right: { insetBlock: 0, right: -6, width: 7, cursor: "ew-resize" },
	top: { insetInline: 0, top: -6, height: 7, cursor: "ns-resize" },
	bottom: { insetInline: 0, bottom: -6, height: 7, cursor: "ns-resize" },
	"top-left": { top: -4, left: -4, cursor: "nwse-resize" },
	"top-right": { top: -4, right: -4, cursor: "nesw-resize" },
	"bottom-left": { bottom: -4, left: -4, cursor: "nesw-resize" },
	"bottom-right": { bottom: -4, right: -4, cursor: "nwse-resize" },
	size: {
		position: "absolute",
		transform: "translate(-50%, 10px)",
		margin: 0,
		paddingInline: 5,
		borderRadius: 4,
		backgroundColor: color.accent,
		color: "#ffffff",
		fontSize: 11,
		fontWeight: 500,
		lineHeight: "16px",
		fontVariantNumeric: "tabular-nums",
		whiteSpace: "nowrap",
		pointerEvents: "none",
	},
	turn: {
		left: "calc(50% - 5px)",
		// TURN_REACH above the layer, less half its own size: StyleX reads only literals here
		top: -25,
		width: 10,
		height: 10,
		borderRadius: "50%",
		cursor: "grab",
		// white in every theme: a handle sits on the design, which has no theme, and in the dark
		// one the panel's colour made it a dark dot on a white frame
		backgroundColor: "#ffffff",
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.accent,
		// a finger's width around it reaches up, not down: its area ends where the handle does, so
		// it never lies over the layer it turns. SEEN: pressed in the middle of a 2px line, the
		// area under the handle caught the press, and a drag turned the line
		"::after": { insetBlockEnd: 0 },
	},
	corner: {
		width: 8,
		height: 8,
		backgroundColor: "#ffffff",
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.accent,
		borderRadius: 2,
	},
	// a text painted by its background has a clear color, which its caret would take
	typing: { userSelect: "text", cursor: "text", outlineStyle: "none", caretColor: color.accent },
	stage: {
		position: "relative",
		flex: 1,
		minWidth: 0,
		overflow: "hidden",
		backgroundColor: color.app,
		outlineStyle: "none",
		touchAction: "none",
		userSelect: "none",
		cursor: "default",
	},
	hand: { cursor: "grab" },
	commenting: { cursor: "crosshair" },
	// the marquee: a drag from here sweeps a box, in the frame under the pointer
	sweep: { cursor: "crosshair" },
	plane: {
		position: "absolute",
		insetBlockStart: 0,
		insetInlineStart: 0,
		display: "flex",
		alignItems: "flex-start",
		gap: 80,
		transformOrigin: "0 0",
	},
	// what waits while a frame is played, dimmed: the stage's own ground over it
	aside: { position: "absolute", zIndex: 1, backgroundColor: color.app, opacity: 0.72 },
	// the frame played is seen in its page alone; its name stays
	played: { zIndex: 2, visibility: "hidden" },
	play: {
		position: "relative",
		display: "inline-grid",
		placeItems: "center",
		marginInlineStart: 4,
		padding: 2,
		borderWidth: 0,
		borderRadius: 4,
		color: "inherit",
		backgroundColor: { default: "transparent", ":hover": color.hover },
		cursor: "pointer",
		verticalAlign: "middle",
	},
	artboard: { position: "relative", flexShrink: 0 },
	label: {
		position: "absolute",
		insetBlockEnd: "100%",
		insetInlineStart: 0,
		margin: 0,
		paddingBlockEnd: 6,
		fontSize: font.base,
		color: color.muted,
		visibility: "visible",
		whiteSpace: "nowrap",
		transformOrigin: "0 100%",
		scale: "calc(1 / var(--stage_zoom))",
	},
	labelPicked: { color: color.accent },
	atWork: { display: "inline-flex", marginInlineStart: 6, verticalAlign: "middle" },
	// drawn at the same weight on screen whatever the zoom
	// a picture is as large as its styles say, as in a page of its own: the app's own rule that
	// keeps pictures inside what holds them is not the design's
	picture: { maxWidth: "none" },
	// with nothing in it, a frame that fits has the size it kept (FixedSize.ts): CSS reads that only
	// for a box whose size is contained
	frame: { contain: { default: null, ":empty": "size" } },
	picked: {
		outlineStyle: "solid",
		outlineColor: color.accent,
		outlineWidth: "calc(2px / var(--stage_zoom))",
		outlineOffset: "calc(-1px / var(--stage_zoom))",
	},
	emptySlot: {
		border: "1px dashed currentColor",
		borderRadius: 4,
		display: "grid",
		placeItems: "center",
		minHeight: 40,
		minWidth: 40,
		width: "100%",
		height: "100%",
		color: "inherit",
		opacity: 0.6,
		pointerEvents: "none",
		fontSize: 12,
	},
	placeholder: {
		backgroundColor: color.raised,
		borderWidth: 1,
		borderStyle: "dashed",
		borderColor: color.lineStrong,
		minWidth: 24,
		minHeight: 24,
	},
	// a layer of a kind this page was not made to know: a box that says so, until it is reloaded
	unknown: {
		display: "grid",
		placeItems: "center",
		padding: 8,
		minWidth: 120,
		minHeight: 48,
		boxSizing: "border-box",
		color: color.muted,
		fontSize: font.sm,
		textAlign: "center",
	},
})

/** The kinds of layer this page draws; any other word is a kind a newer writer made. */
/** Styles with what would move left out: the canvas is still, so what is changed on it is there at once. */
const held = (styles: Readonly<Record<string, string>>): Readonly<Record<string, string>> =>
	Object.keys(styles).some((prop) => MOVES.test(prop))
		? Object.fromEntries(Object.entries(styles).filter(([prop]) => !MOVES.test(prop)))
		: styles
const MOVES = /^(?:transition|animation)-/u

const KNOWN: ReadonlySet<string> = new Set(KINDS)

/** How wide a side must be on screen to offer its band: four presses (HIT, 6 screen px, each). */
const SIDE_LEAST = 24

/**
 * The edges of a box this size on screen that offer a band to resize by: a side narrower than
 * four presses is carried by a press on it, not resized. The corners keep their spots.
 */
const sideBandsOf = (width: number, height: number): ReadonlyArray<(typeof EDGES)[number]> =>
	EDGES.filter((edge) =>
		edge.includes("-")
			? true
			: (edge === "left" || edge === "right" ? width : height) >= SIDE_LEAST,
	)

/**
 * Whether the pointer over this layer would, pressed and dragged, sweep a box in it: a frame on
 * the page that is not picked, holding layers of its own to sweep. The marquee cursor says so.
 */
const sweepUnder = (
	hovered: string | null | undefined,
	picked: { readonly selected: string | null; readonly also: ReadonlySet<string> },
	tops: ReadonlyArray<{ readonly id: string }>,
	inside: (frame: string) => ReadonlyArray<unknown>,
): boolean =>
	hovered !== null &&
	hovered !== undefined &&
	hovered !== picked.selected &&
	!picked.also.has(hovered) &&
	tops.some((each) => each.id === hovered) &&
	inside(hovered).length > 0

/** What a layer of a kind this page does not know says, in its place. */
export const UNKNOWN_KIND = "Reload to see this layer"

const byPlace = (one: Layer, other: Layer) =>
	one.place < other.place ? -1 : one.place > other.place ? 1 : one.id < other.id ? -1 : 1

/** The layers of a page in the order they are drawn: top frames, and what is in each frame. */
export const arranged = (layers: ReadonlyArray<Layer>, page: string | undefined) => {
	const inside = new Map<string, Array<Layer>>()
	const tops: Array<Layer> = []
	for (const layer of layers) {
		if (layer.parent === null) {
			if (layer.page === page) {
				tops.push(layer)
			}
		} else {
			const held = inside.get(layer.parent) ?? []
			held.push(layer)
			inside.set(layer.parent, held)
		}
	}
	tops.sort(byPlace)
	for (const held of inside.values()) {
		held.sort(byPlace)
	}
	return { tops, inside: (frame: string): ReadonlyArray<Layer> => inside.get(frame) ?? [] }
}

/**
 * The page's only frame, when it has just one: what saving the page as a picture is, with nothing
 * picked (KIR-252). With none or several there is no one frame the page is.
 */
export const loneFrame = (
	layers: ReadonlyArray<Layer>,
	page: string | undefined,
): Layer | undefined => {
	const frames = arranged(layers, page).tops.filter(
		(each) => each.kind === "frame" && !each.deleted,
	)
	return frames.length === 1 ? frames[0] : undefined
}

/** Someone else's pointer over the stage. */
/**
 * Loads the fonts the design carries into the page's document, so its layers are drawn in them;
 * a font it stops carrying is taken out again. Only what the board let through is loaded: a
 * family it allows, from a file of the design's.
 */
export interface Pointer {
	readonly key: string
	/** what is being said there: see CursorChat.ts */
	readonly words?: string | undefined
	readonly name: string
	readonly color: string
	readonly x: number
	readonly y: number
}

/** A layer's own styles, with the outline of whoever else has it selected. */
const outlined = (held: Layer["styles"], ring: string): Layer["styles"] => ({
	...held,
	outline: `calc(2px / var(--stage_zoom)) solid ${ring}`,
	"outline-offset": "calc(-1px / var(--stage_zoom))",
})

/** A thin line around a layer: the one a press would pick, or a text in the frame picked. */
const lined = (held: Layer["styles"], line: "solid" | "dotted"): Layer["styles"] => ({
	...held,
	outline: `calc(1px / var(--stage_zoom)) ${line} ${String(color.accent)}`,
	"outline-offset": "calc(-1px / var(--stage_zoom))",
})

/** A layer with its styles as the board reads them. */
const layered = (layer: Layer) => ({ ...layer, styles: new Map(Object.entries(layer.styles)) })

export const Stage = <M, const C extends ReadonlyArray<View.Input<M, unknown>>>(
	h: Html.H<M>,
	options: {
		readonly camera: Camera
		readonly tops: ReadonlyArray<Layer>
		readonly inside: (frame: string) => ReadonlyArray<Layer>
		readonly selected: string | null
		/** the other layers selected with it, picked with shift */
		readonly also: ReadonlySet<string>
		/** the layer pointed at, here or in the list: a press would pick it */
		readonly hovered?: string | null
		/** a press picks the deepest layer, always */
		readonly deep?: boolean
		/** the comment tool is in hand: a press says where a comment goes */
		readonly commenting?: boolean
		/** the hand is the tool picked: a drag carries the view */
		readonly panning?: boolean
		/** the page's own color behind its layers, a CSS color or a token; none leaves the stage's */
		readonly background?: string | undefined
		/** the page's only frame while nothing is picked: measured where it is drawn */
		readonly lone?: string | null
		/** the frame whose layout guides are shown: measured where it is drawn */
		readonly guided?: string | null
		/** the frame a followed bot is in: measured where it is drawn */
		readonly led?: string | null
		/** the page's ruler guides, where they stand on the stage: what is carried or sized meets them */
		readonly snapGuides?: { readonly xs: ReadonlyArray<number>; readonly ys: ReadonlyArray<number> }
		/** the layout guides are hidden: no frame offers them to what is carried */
		readonly guidesHidden?: boolean
		/** the design is archived: it is looked at, and no text of it opens */
		readonly archived?: boolean
		/** the text whose words are being typed in place */
		readonly typing: string | null
		/** how many clicks and double clicks for a text came to none: it gives the keys back (WordsAhead) */
		readonly refused?: number | undefined
		/** where that text was double-clicked, on the screen: its caret goes there */
		readonly caretAt?: { readonly x: number; readonly y: number } | null
		/**
		 * the words that text goes on drawing once some typed in it were kept, whatever the board
		 * holds since: drawn anew, its words and caret would be put back to them
		 */
		readonly shows?: Rich | undefined
		/** where a layer being dragged would go, in the stage's own pixels */
		readonly drop: Box | null
		/** the selected layer as HTML, for a copy or a cut; null when nothing is selected */
		readonly html: string | null
		/** the others' pointers on this page, in the stage's own pixels */
		readonly pointers: ReadonlyArray<Pointer>
		/** the bots at work in each top frame: each stands on the frame's label */
		readonly atWork?: ReadonlyMap<string, ReadonlyArray<AtWork>>
		/** bots at work stand still, for who asked for less motion */
		readonly calm?: boolean
		/** the layers the others have selected, each with that person's color */
		readonly theirs: ReadonlyMap<string, string>
		/** where the selected layer is, when it can be resized: its handles are drawn there */
		readonly handles: (Box & { readonly turn: number }) | null
		/** whether the handle that turns it is there too: several picked together are not turned as one */
		readonly turns?: boolean
		/** what is picked measures so much, said under the middle of its foot */
		readonly size?: { readonly x: number; readonly y: number; readonly words: string } | null
		/** the layers with open comments: how many, the first one, and what the layer is called */
		readonly talked: ReadonlyArray<{
			readonly layer: string
			readonly comment: string
			readonly count: number
			readonly label: string
		}>
		/** comments pinned to a point of the page, or whose layer is gone (`gone`): the stage's pixels */
		readonly strays?: ReadonlyArray<{
			readonly comment: string
			readonly label: string
			readonly gone: boolean
			readonly x: number
			readonly y: number
		}>
		/** the file's tokens: custom properties every layer may name */
		readonly tokens: ReadonlyArray<Tokened>
		/** the fonts the design carries, loaded for its layers to be drawn in */
		readonly fonts: Parameters<typeof fontSources>[0]
		/** where those layers were last measured to be */
		readonly pins: ReadonlyArray<{ readonly layer: string; readonly x: number; readonly y: number }>
		/** the box being drawn around frames to pick them; null when none is */
		readonly marquee: Box | null
		/** whether a shape's tool is in hand: a press then starts its box, and picks nothing */
		readonly armed: Shape | null
		/** where the layer being carried snapped, in the stage's pixels */
		readonly guides: ReadonlyArray<Guide>
		/** the distances shown while alt is held over a layer, in the stage's pixels */
		readonly measures: ReadonlyArray<Measure>
		/** the drawing whose points are being moved; null when none is */
		readonly points: PointsShown | null
		/** the path the pen is drawing; null when the pen is put away */
		readonly pen: PenShown | null
		/** the frame being played in place, and the page it is played in; null when none is */
		readonly playing: { readonly frame: string; readonly page: View.Content<M, never> } | null
		/** the frame whose name tag offers to play it, and what a press on that says */
		readonly play: { readonly frame: string; readonly pressed: M } | null
		readonly to: (message: StageMessage) => M
	},
	...overlay: C
) => {
	const { camera, selected } = options
	// a drag from where the pointer is would sweep a box in the frame under it: the marquee
	// cursor says so before the press
	const sweeping = sweepUnder(
		options.hovered,
		{ selected, also: options.also },
		options.tops,
		options.inside,
	)
	/** A layer's styles with the ring it is drawn in: picked, theirs, hovered or a text in a picked frame. */
	const ringed = (layer: Layer) => {
		const ring = options.also.has(layer.id) ? String(color.accent) : options.theirs.get(layer.id)
		return layer.id === selected
			? layer.styles
			: ring !== undefined
				? outlined(layer.styles, ring)
				: layer.id === options.hovered
					? lined(layer.styles, "solid")
					: layer.kind === "text" && layer.parent !== null && layer.parent === selected
						? lined(layer.styles, "dotted")
						: layer.styles
	}
	/** A layer as the element it is: what its styles hold that is no color is not drawn. */
	const styled = (layer: Layer) => held(drawnStyles(ringed(layer)))
	/** A text's words, each part drawn differently in a span of its own. */
	const wordsDrawn = (rich: Rich): View.Children<M, never> =>
		piecesOf(rich).map(({ text, styles: own }) =>
			own.size === 0
				? text
				: h.span.attrs(runAttrs(own)).style(Object.fromEntries(own)).children(text),
		)
	const modes = new Set([DEFAULT_MODE, ...modesOf(options.tokens)])
	/** The mode a frame is drawn in when it is not its frame's, as the engine reads it (ownMode, frameMode). */
	const ownModeOf = (layer: Layer): string | undefined => {
		const mode = layer.styles["mode"]
		return mode !== undefined && modes.has(mode)
			? mode
			: layer.parent === null && layer.styles["color-scheme"] === DARK
				? DARK
				: undefined
	}
	/** A layer as it is drawn where it is: with its frame's tokens, and the color words have there. */
	const draw = (
		layer: Layer,
		tokens: ReadonlyArray<Tokened>,
		around?: string,
	): View.Content<M, never> => {
		const color = layer.styles["color"] ?? around
		const element = h.div.key(layer.id).attrs({
			"data-layer": layer.id,
			"data-kind": layer.kind,
			// what the layer is called, for the gesture suite and whoever reads the page
			"data-name": layer.name,
			"data-locked": layer.locked ? "" : undefined,
			// a frame's layout guides, for what is carried in it to meet
			"data-guides":
				layer.kind === "frame" && options.guidesHidden !== true
					? (layer.guides ?? undefined)
					: undefined,
			...sx(
				(layer.kind === "image" || layer.kind === "vector" || !KNOWN.has(layer.kind)) &&
					styles.placeholder,
				!KNOWN.has(layer.kind) && styles.unknown,
				layer.kind === "frame" && styles.frame,
				layer.id === selected && styles.picked,
			),
		})
		switch (layer.kind) {
			case "frame": {
				const mode = ownModeOf(layer)
				const within = mode === undefined ? tokens : tokensInMode(options.tokens, mode)
				const defined =
					mode === undefined
						? {}
						: Object.fromEntries(within.map((token) => [`--${token.name}`, token.value]))
				// an empty slot says so on the stage: a dashed well with the slot's name, editor only
				return element.style({ ...defined, ...styled(layer) }).children(
					layer.opening === true && options.inside(layer.id).length === 0
						? [
								h.div
									.key(`${layer.id}:empty-slot`)
									.attrs({
										"data-empty-slot": "",
										"aria-label": `Empty slot ${layer.name === "" ? layer.id : layer.name}`,
										...sx(styles.emptySlot),
									})
									.children(layer.name === "" ? "Slot" : layer.name),
							]
						: shown(options.inside(layer.id)).map((each) => draw(each, within, color)),
				)
			}
			case "text":
				return layer.id === options.typing
					? // an element of its own while it is typed in, so the caret is given on its making
						h.div
							.key(`${layer.id}:typing`)
							.attrs({
								"data-layer": layer.id,
								"data-kind": layer.kind,
								contenteditable: "plaintext-only",
								...sx(styles.picked, styles.typing),
							})
							.onMount(
								TypeWords({
									layer: layer.id,
									at: options.caretAt ?? null,
								}).pipe(Mount.map(options.to)),
							)
							.style(unclamped(styled(layer)))
							.children(...wordsDrawn(options.shows ?? layer))
					: element.style(styled(layer)).children(...wordsDrawn(layer))
			case "image":
				// only a stored file is fetched: any other address is the empty box
				return STORED.test(layer.content)
					? h.img
							.key(layer.id)
							.attrs({
								"data-layer": layer.id,
								"data-kind": layer.kind,
								"data-name": layer.name,
								"data-locked": layer.locked ? "" : undefined,
								src: layer.content,
								alt: layer.name,
								draggable: "false",
								...sx(styles.picture, layer.id === selected && styles.picked),
							})
							.style(styled(layer))
					: element.attrs({ role: "img", "aria-label": layer.name }).style(styled(layer)).children()
			case "shader":
				// its own canvas, painted by Shade; until it is, and where it can't be, its colors
				return h.canvas
					.key(layer.id)
					.attrs({
						"data-layer": layer.id,
						"data-kind": layer.kind,
						"data-locked": layer.locked ? "" : undefined,
						"data-name": layer.name,
						"aria-label": layer.name,
						role: "img",
						...sx(styles.picture, layer.id === selected && styles.picked),
					})
					.onMount(Shade({ content: layer.content }))
					.style(
						Object.fromEntries([
							["background-image", stillOf(layer.content) ?? ""],
							...Object.entries(styled(layer)),
						]),
					)
			case "control": {
				const control = controlIn(layer.content)
				return control === undefined
					? element.style(styled(layer)).children(UNKNOWN_KIND)
					: element
							.attrs({ role: "img", "aria-label": layer.name })
							.style({
								display: "inline-block",
								verticalAlign: "top",
								...styled({ ...layer, styles: Object.fromEntries(standing(layered(layer))) }),
							})
							.children(ControlPicture(h, control, layered(layer).styles))
			}
			case "vector":
				// A drawing is shown as a picture of its markup, never as markup in the page: a
				// picture runs no script and fetches nothing, whatever the drawing holds.
				return layer.content.trimStart().startsWith("<svg")
					? h.img
							.key(layer.id)
							.attrs({
								"data-layer": layer.id,
								"data-kind": layer.kind,
								"data-name": layer.name,
								src: drawingSrc(layer.content, tokens, color),
								alt: layer.name,
								draggable: "false",
								...sx(styles.picture, layer.id === selected && styles.picked),
							})
							.style(styled(layer))
					: element.attrs({ role: "img", "aria-label": layer.name }).style(styled(layer)).children()
			default:
				// SEEN as a risk: a page from before a deploy could not read a design that held a new
				// kind. The layer is kept as it is, drawn as a box that says so, and written back unchanged
				return element.style(styled(layer)).children(UNKNOWN_KIND)
		}
	}
	return (
		h.div
			.ref(CanvasRef)
			.attrs({
				"data-armed": options.armed ?? undefined,
				"data-writing": options.typing ?? undefined,
				"data-refused": options.refused === undefined ? undefined : String(options.refused),
				"data-archived": options.archived === true ? "" : undefined,
				"data-deep": options.deep === true ? "" : undefined,
				"data-commenting": options.commenting === true ? "" : undefined,
				"data-playing": options.playing === null ? undefined : "",
				"data-panning": options.panning === true ? "" : undefined,
				// a drag from where the pointer is would sweep a box: the marquee cursor says so
				"data-sweep": sweeping ? "" : undefined,
				role: "application",
				"aria-label": "Canvas",
				tabindex: "0",
				"data-selected": selected ?? undefined,
				"data-also": [...options.also].join(" ") || undefined,
				"data-lone": options.lone ?? undefined,
				"data-guided": options.guided ?? undefined,
				"data-led": options.led ?? undefined,
				"data-zoom": String(camera.zoom),
				"data-snap-guides":
					options.snapGuides === undefined ? undefined : JSON.stringify(options.snapGuides),
				"data-background": options.background ?? "",
				"data-html": options.html ?? undefined,
				"data-talked": options.talked.map((each) => each.layer).join(" ") || undefined,
				...sx(
					styles.stage,
					options.panning === true && styles.hand,
					options.commenting === true && styles.commenting,
					sweeping && styles.sweep,
				),
			})
			.onMount(Track().pipe(Mount.map(options.to)))
			// a token the color names is defined here too: the stage is above the plane that holds them
			.style(
				options.background === undefined || options.background === ""
					? {}
					: {
							...Object.fromEntries(
								options.tokens.map((token) => [`--${token.name}`, token.value]),
							),
							backgroundColor: options.background,
						},
			)
			// Enter and Tab are told of by Track, which knows whether a button over the canvas has them
			.on("keydown", ({ key, code, meta, ctrl, shift, alt }) =>
				key === "Enter" || key === "Tab"
					? undefined
					: options.to(StageMessage.PressedStageKey({ key, code, mod: meta || ctrl, shift, alt })),
			)
			.children(
				h.div
					.attrs({ "data-plane": "", ...sx(styles.plane) })
					// each file with the weights and the slant it draws. SEEN: given its family alone, every
					// weight of a font was drawn as its regular one, here and nowhere else
					.onMount(CarryFonts({ fonts: [...fontSources(options.fonts)] }))
					.style({
						...DRAWN_STYLE,
						// the stage's own properties have an underscore, which no token's name has
						...Object.fromEntries(options.tokens.map((token) => [`--${token.name}`, token.value])),
						"--stage_zoom": String(camera.zoom),
						transform: `translate(${-camera.x * camera.zoom}px, ${-camera.y * camera.zoom}px) scale(${camera.zoom})`,
					})
					.children(
						// over everything on the page but the frame being played
						options.playing !== null &&
							h.div
								.key("aside")
								.attrs(sx(styles.aside))
								.style({
									left: `${camera.x}px`,
									top: `${camera.y}px`,
									width: `${100 / camera.zoom}vw`,
									height: `${100 / camera.zoom}vh`,
								}),
						shown(options.tops).map((layer) =>
							h.div
								.key(layer.id)
								.attrs(sx(styles.artboard, options.playing?.frame === layer.id && styles.played))
								// a frame that has been put somewhere is there; one never moved waits in the row
								.style(onCanvas(layer.styles))
								.children(
									h.p
										.attrs({
											"data-layer": layer.id,
											...sx(styles.label, layer.id === selected && styles.labelPicked),
										})
										.children(
											labelOf(layer, options.tops),
											options.play?.frame === layer.id &&
												h.button
													.key("play")
													.attrs({
														type: "button",
														"aria-label": `Play ${labelOf(layer, options.tops)}`,
														title: "Play this frame in place",
														...sx(touch.target, styles.play),
													})
													.on("click", options.play.pressed)
													.children(Icon(h, "play", 12)),
											(options.atWork?.get(layer.id) ?? []).map((each) =>
												h.span
													.key(`at-work:${each.bot}`)
													.attrs({
														role: "img",
														"aria-label": `${each.name} is working here`,
														title: `${each.name} is working here`,
														...sx(styles.atWork),
													})
													.children(
														BotFace(h, {
															bot: facing(each),
															size: "xs",
															state: options.calm === true ? "idle" : "working",
														}),
													),
											),
										),
									options.playing?.frame === layer.id && options.playing.page,
									// its left and top are its board's: on the frame too they would move it twice
									// once it is made the origin of what is placed in it
									draw(unplaced(layer), options.tokens),
								),
						),
					),
				// the selected layer's handles, over where it is drawn and turned as it is: its sides and
				// its corners, and above it the one that turns it
				options.handles !== null &&
					h.div
						.key("handles")
						.attrs(sx(styles.handles))
						.style({
							left: `${options.handles.x}px`,
							top: `${options.handles.y}px`,
							width: `${options.handles.width}px`,
							height: `${options.handles.height}px`,
							rotate: `${options.handles.turn}deg`,
						})
						.children(
							...sideBandsOf(options.handles.width, options.handles.height).map((edge) =>
								h.div
									.key(edge)
									.attrs({
										"data-handle": edge,
										...sx(
											// The corners and the turn handle are drawn a few pixels wide, which a
											// pointer can hit and a finger cannot: a touch beside the corner carried
											// the layer, or picked the frame behind it. Where the pointer is a finger
											// the turn handle and this one corner answer from a finger's width around
											// their middle, drawn the same; all four would cover a small layer
											edge === "bottom-right" && touch.target,
											styles.handle,
											edge.includes("-") && styles.corner,
											styles[edge],
										),
									})
									.onMount(DragHandle({ edge }).pipe(Mount.map(options.to))),
							),
							options.turns !== false &&
								h.div
									.key("turn")
									.attrs({
										"data-handle": "turn",
										title: "Rotate, or with shift by 15°",
										...sx(touch.target, styles.handle, styles.turn),
									})
									.onMount(DragTurn().pipe(Mount.map(options.to))),
						),
				options.size !== undefined &&
					options.size !== null &&
					h.p
						.key("size")
						.attrs({ "aria-hidden": "true", "data-size": "", ...sx(styles.size) })
						.style({ left: `${options.size.x}px`, top: `${options.size.y}px` })
						.children(options.size.words),
				options.measures.length > 0 &&
					h.svg
						.key("measures")
						.attrs({ "aria-hidden": "true", ...sx(styles.measures) })
						.children(
							options.measures.flatMap((line, at) => [
								h.line.key(`line${at}`).attrs({
									x1: String(line.x1),
									y1: String(line.y1),
									x2: String(line.x2),
									y2: String(line.y2),
								}),
								h.svgText
									.key(`label${at}`)
									.attrs({
										x: String((line.x1 + line.x2) / 2 + (line.x1 === line.x2 ? 4 : 0)),
										y: String((line.y1 + line.y2) / 2 - (line.y1 === line.y2 ? 4 : 0)),
										...sx(styles.measureLabel),
									})
									.children(line.label),
							]),
						),
				options.guides.length > 0 &&
					h.svg
						.key("guides")
						.attrs({ "aria-hidden": "true", ...sx(styles.guides) })
						.children(
							options.guides.map((line, at) =>
								h.line.key(String(at)).attrs({
									x1: String(line.x1),
									y1: String(line.y1),
									x2: String(line.x2),
									y2: String(line.y2),
								}),
							),
						),
				options.marquee !== null &&
					h.div
						.key("marquee")
						.attrs({ "data-marquee": "", ...sx(styles.marquee) })
						.style({
							left: `${options.marquee.x}px`,
							top: `${options.marquee.y}px`,
							width: `${options.marquee.width}px`,
							height: `${options.marquee.height}px`,
						}),
				options.drop !== null &&
					h.div
						.key("drop")
						.attrs({ "data-drop-mark": "", ...sx(styles.drop) })
						.style({
							left: `${options.drop.x}px`,
							top: `${options.drop.y}px`,
							width: `${options.drop.width}px`,
							height: `${options.drop.height}px`,
						}),
				// a pin on each layer talked about, at its top right corner: it opens what was said
				options.talked.map((talk) => {
					const pin = options.pins.find((each) => each.layer === talk.layer)
					return (
						pin !== undefined &&
						h.button
							.key(`pin:${talk.layer}`)
							.attrs({
								type: "button",
								"aria-label": `${talk.count} open comment${talk.count === 1 ? "" : "s"} on ${talk.label}`,
								...sx(styles.pin),
							})
							.style({ left: `${pin.x}px`, top: `${pin.y}px` })
							.on("click", options.to(StageMessage.ClickedPin({ comment: talk.comment })))
							.children(String(talk.count))
					)
				}),
				// a pin at a point of the page, or left where a layer since deleted was: it opens what was said
				(options.strays ?? []).map((stray) =>
					h.button
						.key(`stray:${stray.comment}`)
						.attrs({
							type: "button",
							"aria-label": stray.gone
								? `Open comment on ${stray.label}, a layer since deleted`
								: `Open comment at a point on ${stray.label}`,
							...sx(styles.pin, stray.gone && styles.strayPin),
						})
						.style({ left: `${stray.x}px`, top: `${stray.y}px` })
						.on("click", options.to(StageMessage.ClickedPin({ comment: stray.comment })))
						.children("1"),
				),
				options.pointers.map((pointer) =>
					h.div
						.key(`pointer:${pointer.key}`)
						.attrs({
							role: "img",
							"aria-label": `${pointer.name}'s pointer`,
							...sx(styles.pointer),
						})
						.style({ left: `${pointer.x}px`, top: `${pointer.y}px` })
						.children(
							h.span.attrs(sx(styles.arrow)).style({ backgroundColor: pointer.color }),
							h.span
								.attrs(sx(styles.flag))
								.style({ backgroundColor: pointer.color })
								.children(pointer.name),
							pointer.words !== undefined && WordsHeard(h, pointer.words, pointer.color),
						),
				),
				options.pen !== null &&
					h.div
						.key("pen")
						.attrs({ role: "application", "aria-label": "Pen", tabindex: "0", ...sx(styles.pen) })
						.onMount(PenTrack().pipe(Mount.map(options.to)))
						.children(penLines(h, options.pen)),
				options.points !== null &&
					h.div
						.key("points")
						.attrs({
							role: "application",
							"aria-label": "Points",
							tabindex: "0",
							...sx(styles.points),
						})
						.onMount(PointTrack().pipe(Mount.map(options.to)))
						.children(pointLines(h, options.points)),
				...overlay,
			)
	)
}

/** The lines and the dots of the handles shown, over the path and under its points. */
const handleLines = <M>(h: Html.H<M>, { handles, points, current }: PointsShown) => {
	const from = current === null ? undefined : points[current]
	const accent = String(color.accent)
	return from === undefined
		? []
		: handles.flatMap(({ side, x, y }) => [
				h.path.key(`${side}:line`).attrs({
					d: `M${from.x} ${from.y}L${x} ${y}`,
					stroke: accent,
					"stroke-width": "1",
				}),
				h.circle.key(side).attrs({
					"data-side": side,
					cx: String(x),
					cy: String(y),
					r: "4",
					fill: "#ffffff",
					stroke: accent,
					"stroke-width": "1.5",
					"pointer-events": "all",
				}),
			])
}

/** A drawing's path being reshaped, and its points, each a handle to carry. */
const pointLines = <M>(h: Html.H<M>, shown: PointsShown) => {
	const accent = String(color.accent)
	return h.svg.attrs({ "aria-hidden": "true", ...sx(styles.penLines) }).children(
		h.path.attrs({ d: shown.path, fill: "none", stroke: accent, "stroke-width": "1.5" }),
		// the path itself, wide enough to press: a press on it puts a point there
		h.path.attrs({
			"data-path": "",
			d: shown.path,
			fill: "none",
			stroke: "transparent",
			"stroke-width": "10",
			"pointer-events": "stroke",
		}),
		// the handles of the point last pressed: each a line from it, and a dot to pull
		...handleLines(h, shown),
		...shown.points.map((point, index) =>
			h.rect.key(String(index)).attrs({
				"data-point": String(index),
				x: String(point.x - 4),
				y: String(point.y - 4),
				width: "8",
				height: "8",
				"data-current": index === shown.current ? "" : undefined,
				fill: index === shown.current ? accent : "#ffffff",
				stroke: accent,
				"stroke-width": "1.5",
				"pointer-events": "all",
			}),
		),
	)
}

/** The path so far, its points, and the handles being pulled out. */
const penLines = <M>(h: Html.H<M>, pen: PenShown) => {
	const accent = String(color.accent)
	return h.svg.attrs({ "aria-hidden": "true", ...sx(styles.penLines) }).children(
		h.path.attrs({ d: pen.path, fill: "none", stroke: accent, "stroke-width": "1.5" }),
		pen.handle !== null &&
			h.path.attrs({
				d: `M${pen.handle.x1} ${pen.handle.y1}L${pen.handle.x2} ${pen.handle.y2}`,
				stroke: accent,
				"stroke-width": "1",
			}),
		...pen.points.map((point, index) =>
			h.rect.attrs({
				x: String(point.x - 3.5),
				y: String(point.y - 3.5),
				width: "7",
				height: "7",
				fill: index === 0 && pen.closing ? accent : "#ffffff",
				stroke: accent,
				"stroke-width": "1.5",
			}),
		),
	)
}
