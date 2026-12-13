import { placeBetween } from "@kira/board/Body"
import { ownerOf } from "@kira/board/Instances"
import { detached, drawn, instanced, keptPart, textsOf, worded } from "./Components.ts"
import { Present, presentKey, stepped } from "./Present.ts"
import { actionOf } from "./Keys.ts"
import { TextStyleValue } from "@kira/board/Designs"
import type { CanvasChange, CanvasEdited, CanvasVersion } from "@kira/board/Designs"
import type { Doc } from "@kira/board/Docs"
import { Command, Component, Head, Mount, Subscription, UiSchema } from "effect/ui"
import type { View } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Effect, Option, Schema, Stream } from "effect"
import { AsyncResult } from "effect/reactivity"
import {
	AddLayer,
	AddPage,
	AttachFiles,
	Bots,
	Canvas,
	CanvasVersions,
	ExportLayer,
	GetMe,
	GroupLayers,
	meOf,
	PasteCanvas,
	People,
	peopleOf,
	RestoreCanvas,
	DocGet,
	EditCanvas,
	Thread,
	failureText,
} from "../Kira.ts"
import { AgentEdits } from "./AgentEdits.ts"
import { personColor } from "../PersonColor.ts"
import { fontFaces } from "@kira/board/CanvasHtml"
import { SAID_LIMIT } from "@kira/board/LiveLine"
import type { Gesture } from "./Layers.ts"
import { PointAt, Presence } from "../PulseLine.ts"
import { designsHref } from "../routes.ts"
import { text } from "../text.stylex.ts"
import { FrameIcon, Page } from "../ui/uicontext/components/AppFrame.ts"
import type { FrameIconName } from "../ui/uicontext/components/AppFrame.ts"
import { Button, buttonStyle } from "../ui/uicontext/components/Button.ts"
import { CopyButton } from "../ui/uicontext/components/CopyButton.ts"
import { Input } from "../ui/uicontext/components/FormControls.ts"
import { Avatar } from "../ui/uicontext/components/Glyph.ts"
import {
	Camera,
	fitBounds,
	stepZoom,
	zoomAt,
	zoomLabel,
} from "../ui/uicontext/components/canvas/Camera.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { localeSource } from "../ui/uicontext/components/Locale.ts"
import { sx, visuallyHidden } from "../ui/uicontext/components/Sx.ts"
import { color } from "../ui/uicontext/components/tokens.stylex.ts"
import { ThreadPanel } from "../ThreadPanel.ts"
import { familyOf, fontKindOf, fontsOf } from "./Fonts.ts"
import { Inspector, shared } from "./Inspector.ts"
import { treeDrag } from "./LayerTree.ts"
import { shortWhen, side } from "./SideRows.ts"
import { only } from "../ui/uicontext/components/Emit.ts"
import { Menu } from "../ui/uicontext/components/Menu.ts"
import { pageKeys } from "../ui/uicontext/components/PageKeys.ts"
import { CLOSE_REACH, drawingOf, pathOf, PenPoint } from "./Pen.ts"
import { aligned, ALIGNMENTS, spread, SPREADS } from "./Align.ts"
import { viewBoxOf, withStrokeWidth } from "./Drawing.ts"
import { pathIn, reshaped } from "./PathEdit.ts"
import { TURN_REACH, turned, turnOf } from "./Turn.ts"
import { arranged, Box, FIRST_VIEW, GuideLine, scrolled, Stage, stageMessages } from "./Stage.ts"
import type { Layer, PenShown, PointsShown } from "./Stage.ts"
import {
	byPlace,
	colorsIn,
	dropped,
	engineCanvas,
	framesFor,
	grouped,
	labelOf,
	layerHtml,
	nextToken,
	pageOf,
	sizedBy,
	gesturedBy,
	topOf,
	ungrouped,
	widened,
} from "./Layers.ts"

// A design file's page: its pages and layers at the left, the canvas, and the selected
// layer's styles at the right. Every change is sent to the board as ops; the canvas shown is
// what the board answers.

type Change = typeof CanvasChange.Type

const styles = stylex.create({
	root: { display: "flex", minHeight: 0, flex: 1, height: "100%" },
	side: {
		width: 232,
		flexShrink: 0,
		display: "flex",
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
	picker: { cursor: "pointer" },
	// the tools sit together, apart from the actions after them
	tools: { display: "flex", alignItems: "center", gap: 2, paddingInlineEnd: 8 },
	here: { display: "flex", alignItems: "center", gap: 4, marginInlineEnd: 8 },
	versions: { marginBlockStart: "auto" },
	headed: { display: "flex", alignItems: "center", justifyContent: "space-between" },
	row: {
		display: "flex",
		alignItems: "center",
		gap: 6,
		width: "100%",
		minHeight: 28,
		paddingInline: 8,
		borderWidth: 0,
		borderRadius: 6,
		backgroundColor: { default: "transparent", ":hover": color.hover },
		color: color.fg,
		fontSize: text.base,
		textAlign: "start",
		cursor: "pointer",
	},
	current: { backgroundColor: color.selected },
	rowLine: { position: "relative", display: "flex", alignItems: "center" },
	faded: { opacity: 0.5 },
	// a layer that links somewhere when presented: a quiet mark after its name
	linked: { display: "inline-flex", flexShrink: 0, color: color.muted },
	talked: {
		color: color.muted,
		fontSize: text.base,
		marginInlineStart: "auto",
		paddingInlineEnd: 4,
	},
	comments: {
		width: 280,
		flexShrink: 0,
		overflow: "auto",
		position: "relative",
		padding: 12,
		borderInlineStartWidth: 1,
		borderInlineStartStyle: "solid",
		borderInlineStartColor: color.line,
	},
	rename: { flex: 1, minWidth: 0, height: 26, fontSize: text.base },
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
	flagOn: { opacity: 1, color: color.fg },
	inner: { paddingInlineStart: 14 },
	none: { margin: 0, paddingInline: 8, fontSize: text.base, color: color.muted, lineHeight: 1.5 },
	notice: { position: "absolute", insetBlockStart: 12, insetInlineStart: 12, insetInlineEnd: 12 },
	empty: {
		position: "absolute",
		inset: 0,
		display: "flex",
		flexDirection: "column",
		alignItems: "center",
		justifyContent: "center",
		gap: 12,
		color: color.muted,
		fontSize: text.base,
	},
	zoom: {
		position: "absolute",
		insetBlockEnd: 12,
		insetInlineEnd: 12,
		display: "flex",
		alignItems: "center",
		gap: 2,
		padding: 2,
		borderRadius: 8,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		backgroundColor: color.panel,
		fontSize: text.base,
		color: color.muted,
	},
	zoomLabel: { minWidth: 48, textAlign: "center", fontVariantNumeric: "tabular-nums" },
})

const Kind = Schema.Literals(["frame", "text", "box", "ellipse"])

/** What a person drags a layer to, for now: see `Gesture`. */
const GestureSchema = Schema.Struct({
	layer: Schema.String,
	styles: Schema.Record(Schema.String, Schema.String),
})
/**
 * Where a page points on a canvas: a place on one of its pages (none while the pointer is off
 * the stage), the layer selected there, and what it is dragging that layer to, if anything.
 */
const CanvasPoint = Schema.Struct({
	page: Schema.String,
	x: Schema.NullOr(Schema.Finite),
	y: Schema.NullOr(Schema.Finite),
	layer: Schema.NullOr(Schema.String),
	gesture: Schema.optionalKey(Schema.NullOr(GestureSchema)),
})
const TabPoint = Schema.Struct({ from: Schema.String, tab: Schema.Finite, ...CanvasPoint.fields })

const DesignPageMessage = UiSchema.TaggedEnum({
	...stageMessages,
	PickedPage: { page: Schema.String },
	PickedLayer: { layer: Schema.String, shift: Schema.Boolean },
	ClickedZoom: { direction: Schema.Literals([1, -1, 0]) },
	/** add a layer of this kind where the selection says */
	ClickedAdd: { kind: Kind },
	/** a drawing's stroke width set in the inspector */
	Stroked: { width: Schema.String },
	/** the picked layers lined up on the outermost of them */
	Aligned: { how: Schema.Literals([...ALIGNMENTS, ...SPREADS]) },
	/** the pen taken up, or put away */
	ToggledPen: {},
	/** a tool's letter, pressed with focus anywhere but in a field */
	PressedTool: { kind: Kind },
	Added: { layer: Schema.NullOr(Schema.String), reason: Schema.NullOr(Schema.String) },
	/** a picture was chosen to put in the selected frame */
	PickedImage: { name: Schema.String, type: Schema.String, uri: Schema.String },
	StoredImage: {
		name: Schema.String,
		file: Schema.NullOr(Schema.String),
		reason: Schema.NullOr(Schema.String),
	},
	Here: { people: Schema.Array(Schema.String) },
	/** it was said; nothing follows */
	Pointed: {},
	/** where someone else on this design points now; `at` is whatever their page sent */
	PointedBy: { from: Schema.String, tab: Schema.Finite, at: Schema.Unknown },
	ClickedAddPage: {},
	/** save the selected layer as a picture file */
	ClickedExport: { as: Schema.Literals(["png", "svg", "html"]) },
	Exported: { saved: Schema.Boolean },
	/** a copy of the selected layer, beside it */
	ClickedDuplicate: {},
	MovedInto: { frame: Schema.String },
	NamedPage: { name: Schema.String },
	ClickedPresent: {},
	SteppedPresent: { by: Schema.Int },
	ClosedPresent: {},
	PressedPresentKey: { key: Schema.String },
	FollowedLink: { frame: Schema.String },
	Linked: { frame: Schema.String },
	SetToken: { name: Schema.String, value: Schema.NullOr(Schema.String) },
	AddedToken: {},
	UsedTextStyle: { style: Schema.String },
	SetTextStyle: { name: Schema.String, value: Schema.NullOr(TextStyleValue) },
	AddedTextStyle: {},
	MadeTextStyle: {},
	/** the comments column was opened or closed */
	ClickedComments: {},
	/** a comment's layer was pressed in the comments: show and select it */
	OpenedComment: { id: Schema.String },
	/** the person no longer wants to comment on the selected layer */
	CanceledComment: {},
	/** a layer's row was opened to rename it, or closed (null) */
	RenamingLayer: { layer: Schema.NullOr(Schema.String) },
	/** a layer was given a name in its row */
	RenamedLayer: { layer: Schema.String, name: Schema.String },
	/** a layer is shown or hidden, locked or unlocked: as it is now, turned over */
	ToggledFlag: { layer: Schema.String, slot: Schema.Literals(["hidden", "locked"]) },
	/** bring the selected layer, or everything on the page, to fill the stage */
	ClickedFit: {},
	Screened: { width: Schema.String, height: Schema.String },
	/** delete the page shown, with what is on it */
	RemovedPage: {},
	/** show an earlier version of the canvas again */
	ClickedVersion: { mark: Schema.Int },
	AddedPage: { page: Schema.NullOr(Schema.String), reason: Schema.NullOr(Schema.String) },
	/** move the selected layer among the layers beside it: -1 back, 1 forward */
	ClickedOrder: { direction: Schema.Literals([1, -1]) },
	Named: { name: Schema.String },
	Wrote: { content: Schema.String },
	Styled: { props: Schema.Array(Schema.String), value: Schema.String },
	Restyled: { styles: Schema.Array(Schema.Tuple([Schema.String, Schema.String])) },
	ToggledComponent: {},
	AddedInstance: {},
	WentToComponent: {},
	Detached: {},
	Worded: { text: Schema.String, words: Schema.String },
	/** a font file was picked, to be stored and carried */
	PickedFont: { name: Schema.String, type: Schema.String, uri: Schema.String },
	/** the font file was stored, or why not */
	StoredFont: {
		family: Schema.String,
		file: Schema.NullOr(Schema.String),
		reason: Schema.NullOr(Schema.String),
	},
	RemovedFont: { family: Schema.String },
	/** a picture was picked to fill the selected layer, to be stored first */
	PickedFill: { name: Schema.String, type: Schema.String, uri: Schema.String },
	/** the picture was stored, or why not */
	StoredFill: {
		layer: Schema.String,
		file: Schema.NullOr(Schema.String),
		reason: Schema.NullOr(Schema.String),
	},
	TogglePicker: { prop: Schema.NullOr(Schema.String) },
	Tinted: { props: Schema.Array(Schema.String), value: Schema.String, live: Schema.Boolean },
	Edited: { reason: Schema.NullOr(Schema.String) },
})
type Message = typeof DesignPageMessage.Type

/** A new top frame: a phone's screen, laid out as a column, so what is put in it stacks. */
const SCREEN = {
	width: "390px",
	"min-height": "844px",
	display: "flex",
	"flex-direction": "column",
	"background-color": "#ffffff",
	color: "#111111",
	"font-family": "Inter, system-ui, sans-serif",
	"box-sizing": "border-box",
	"overflow-x": "hidden",
	"overflow-y": "hidden",
}

/** What each kind starts as inside a frame. */
const STARTS = {
	frame: {
		kind: "frame",
		name: "Frame",
		content: "",
		styles: {
			display: "flex",
			"flex-direction": "column",
			"row-gap": "8px",
			"column-gap": "8px",
			"padding-top": "16px",
			"padding-right": "16px",
			"padding-bottom": "16px",
			"padding-left": "16px",
			"min-height": "64px",
			"box-sizing": "border-box",
			"background-color": "#f4f4f5",
		},
	},
	text: {
		kind: "text",
		name: "",
		content: "Text",
		styles: { "font-size": "16px", "line-height": "1.4", "white-space": "pre-wrap" },
	},
	box: {
		kind: "frame",
		name: "Rectangle",
		content: "",
		styles: {
			width: "120px",
			height: "120px",
			"flex-shrink": "0",
			"box-sizing": "border-box",
			"background-color": "#d4d4d8",
		},
	},
	// a rectangle with every corner rounded all the way: an ellipse in whatever size it is given
	ellipse: {
		kind: "frame",
		name: "Ellipse",
		content: "",
		styles: {
			width: "120px",
			height: "120px",
			"flex-shrink": "0",
			"box-sizing": "border-box",
			"background-color": "#d4d4d8",
			"border-top-left-radius": "50%",
			"border-top-right-radius": "50%",
			"border-bottom-right-radius": "50%",
			"border-bottom-left-radius": "50%",
		},
	},
} as const

/** The other layers picked with the selected one: none once another is selected. */
/** A length written in pixels, as a number; undefined for any other. */
const pixels = (value: string | undefined) => {
	const read = /^(-?\d+(?:\.\d+)?)px$/u.exec(value ?? "")
	return read === null ? undefined : Number(read[1])
}
/** Kept to a hundredth of a pixel, so growing and shrinking back comes back to the same. */
const round = (value: number) => Math.round(value * 100) / 100

const alsoOf = (model: {
	readonly selected: string | null
	readonly also: { readonly with: string | null; readonly layers: ReadonlyArray<string> }
}): ReadonlyArray<string> => (model.also.with === model.selected ? model.also.layers : [])

/** A field that appears to be typed in takes the caret, with what it holds selected. */
const FocusName = Mount.make("DesignPage.FocusName", {}, (node: HTMLInputElement) =>
	Effect.sync(() => {
		node.focus({ preventScroll: true })
		node.select()
	}).pipe(Effect.as(Component.noop)),
)

const ICON_OF = { frame: "panel", text: "type", image: "image", vector: "pencil" } as const

/** How many versions the side lists: the newest. */
const SHOWN_VERSIONS = 12

/** The file's text styles, by name, without the deleted. */
const textStylesOf = (canvas: CanvasEdited | undefined) =>
	(canvas?.textStyles ?? [])
		.filter((style) => !style.deleted)
		.toSorted((one, other) => (one.name < other.name ? -1 : 1))

/** The type a new text style starts with: what a text shows with nothing set. */
const PLAIN_TYPE: typeof TextStyleValue.Type = {
	fontFamily: "system-ui, sans-serif",
	fontSize: "16px",
	fontWeight: "400",
	lineHeight: "1.5",
	letterSpacing: "0",
}

/** A text's type as a style: each part it sets, and the plain one for each it leaves alone. */
const typeOf = (styles: Readonly<Record<string, string>>): typeof TextStyleValue.Type => ({
	fontFamily: styles["font-family"] ?? PLAIN_TYPE.fontFamily,
	fontSize: styles["font-size"] ?? PLAIN_TYPE.fontSize,
	fontWeight: styles["font-weight"] ?? PLAIN_TYPE.fontWeight,
	lineHeight: styles["line-height"] ?? PLAIN_TYPE.lineHeight,
	letterSpacing: styles["letter-spacing"] ?? PLAIN_TYPE.letterSpacing,
})

/** The frames a link may go to, page by page, named with their page when there are more pages. */
const linkTargets = (
	pages: ReadonlyArray<{ readonly id: string; readonly name: string }>,
	layers: ReadonlyArray<Layer>,
) =>
	pages.flatMap((page) =>
		arranged(layers, page.id).tops.map((frame) => ({
			id: frame.id,
			name: pages.length > 1 ? `${page.name} / ${labelOf(frame)}` : labelOf(frame),
		})),
	)

/** A frame a link may go to: one that is there, straight on a page. */
const linkTarget = (layers: ReadonlyArray<Layer>, id: string) =>
	layers.find(
		(layer) => layer.id === id && !layer.deleted && layer.kind === "frame" && layer.parent === null,
	)

/** The file's tokens, by name, without the deleted. */
const tokensOf = (canvas: CanvasEdited | undefined) =>
	(canvas?.tokens ?? [])
		.filter((token) => !token.deleted)
		.toSorted((one, other) => (one.name < other.name ? -1 : 1))

/**
 * Stores a picked file as one of the design's files, then tells which file it became, or
 * why it could not be stored.
 */
const storedAs = <A>(
	design: string,
	file: { readonly name: string; readonly type: string; readonly uri: string },
	told: (file: string | null, reason: string | null) => A,
) =>
	AttachFiles.make({ homeType: "doc", home: design, files: [file] }).pipe(
		Command.match({
			onSuccess: (stored) => told(stored[0]?.id ?? null, null),
			onFailure: (failure) => told(null, failureText(failure)),
		}),
	)

/** The tools' letters, as the shortcuts list names them (Keys.ts). */
const TOOL_KEYS = [
	{ key: "f", kind: "frame" },
	{ key: "t", kind: "text" },
	{ key: "r", kind: "box" },
	{ key: "o", kind: "ellipse" },
] as const

/**
 * The frames of these layers that place nothing by offsets yet, made to: each a SetStyle that
 * makes it the origin of the left and top of what is in it.
 */
export const anchors = (
	layers: ReadonlyArray<{
		readonly id: string
		readonly parent: string | null
		readonly styles: Readonly<Record<string, string>>
	}>,
	picked: ReadonlyArray<string>,
): ReadonlyArray<Change> => {
	const byId = new Map(layers.map((each) => [each.id, each]))
	const frames = new Set(picked.flatMap((id) => byId.get(id)?.parent ?? []))
	return [...frames].flatMap((frame) => {
		const position = byId.get(frame)?.styles.position ?? "static"
		return position === "static"
			? [{ _tag: "SetStyle" as const, layer: frame, prop: "position", value: "relative" }]
			: []
	})
}

/** A drawing's points as their sheet shows them: in the stage's pixels, where it is drawn. */
const pointsShown = (
	model: {
		readonly pathPoints: {
			readonly layer: string
			readonly closed: boolean
			readonly points: ReadonlyArray<PenPoint>
		} | null
		readonly selected: string | null
		readonly box: {
			readonly x: number
			readonly y: number
			readonly width: number
			readonly height: number
		} | null
	},
	layers: ReadonlyArray<Layer>,
): PointsShown | null => {
	const editing = model.pathPoints
	const layer = layers.find((each) => each.id === editing?.layer)
	const read = layer === undefined ? undefined : pathIn(layer.content)
	const box = model.box
	if (editing === null || editing.layer !== model.selected || read === undefined || box === null) {
		return null
	}
	const across = box.width / read.box.width
	const down = box.height / read.box.height
	const onStage = editing.points.map((point) => ({
		x: box.x + (point.x - read.box.x) * across,
		y: box.y + (point.y - read.box.y) * down,
		hx: point.hx * across,
		hy: point.hy * down,
	}))
	return { path: pathOf(onStage, editing.closed), points: onStage.map(({ x, y }) => ({ x, y })) }
}

/** The pen's path as its sheet shows it: in the stage's pixels, with a line on to the pointer. */
const penShown = (
	pen: {
		readonly points: ReadonlyArray<PenPoint>
		readonly at: { readonly x: number; readonly y: number } | null
		readonly held: boolean
	},
	camera: { readonly x: number; readonly y: number; readonly zoom: number },
): PenShown => {
	const onStage = (point: PenPoint): PenPoint => ({
		x: (point.x - camera.x) * camera.zoom,
		y: (point.y - camera.y) * camera.zoom,
		hx: point.hx * camera.zoom,
		hy: point.hy * camera.zoom,
	})
	const points = pen.points.map(onStage)
	const [first] = points
	const last = points.at(-1)
	const at = pen.held ? null : pen.at
	const closing =
		first !== undefined &&
		at !== null &&
		points.length > 2 &&
		Math.hypot(first.x - at.x, first.y - at.y) <= CLOSE_REACH
	return {
		path: pathOf(at === null ? points : [...points, { ...at, hx: 0, hy: 0 }], false),
		points,
		handle:
			last === undefined || (last.hx === 0 && last.hy === 0)
				? null
				: {
						x1: last.x - last.hx,
						y1: last.y - last.hy,
						x2: last.x + last.hx,
						y2: last.y + last.hy,
					},
		closing,
	}
}

/**
 * The left and top of each layer placed by offsets, moved by so many pixels. A layer in its
 * frame's flow, or one whose offset isn't in pixels, is left where it is.
 */
export const nudged = (
	layers: ReadonlyArray<{
		readonly id: string
		readonly locked: boolean
		readonly styles: Readonly<Record<string, string>>
	}>,
	by: { readonly x: number; readonly y: number },
): ReadonlyArray<Change> =>
	layers.flatMap((layer) => {
		const placed = layer.styles.position === "absolute" || layer.styles.position === "fixed"
		if (!placed || layer.locked) {
			return []
		}
		return (
			[
				["left", by.x],
				["top", by.y],
			] as const
		).flatMap(([prop, step]) => {
			// one still at its place in the flow (no offset yet) has nothing to move from
			const px = /^(-?\d+(?:\.\d+)?)px$/u.exec(layer.styles[prop] ?? "")
			return step === 0 || px === null
				? []
				: [{ _tag: "SetStyle" as const, layer: layer.id, prop, value: `${Number(px[1]) + step}px` }]
		})
	})

/** What a refused change says. */
const REFUSED = new Map([
	["BadImage", "That file isn't attached to this design."],
	["BadStyle", "That value can't be used there."],
	["BadValue", "That value can't be used there."],
	["NotThere", "That layer is gone."],
	["Changed", "Someone changed that first. Try again."],
])

const readFile = (queries: {
	readonly file: AsyncResult.AsyncResult<{ readonly doc: Doc }, unknown>
}) => Option.getOrUndefined(AsyncResult.value(queries.file))?.doc

const readCanvas = (queries: { readonly canvas: AsyncResult.AsyncResult<CanvasEdited, unknown> }) =>
	Option.getOrUndefined(AsyncResult.value(queries.canvas))

export const DesignPage = Html.component({
	name: "DesignPage",
	reads: { locale: localeSource },
	props: Schema.Struct({ id: Schema.String }),
	model: Schema.Struct({
		/** the page shown; null until one is picked: the first */
		page: Schema.NullOr(Schema.String),
		selected: Schema.NullOr(Schema.String),
		/** the other layers picked with shift, while `with` is the one selected */
		also: Schema.Struct({
			with: Schema.NullOr(Schema.String),
			layers: Schema.Array(Schema.String),
		}),
		/** the text whose words are being typed on the canvas */
		typing: Schema.NullOr(Schema.String),
		/** the color property of the selected layer whose picker is open */
		picking: Schema.NullOr(Schema.String),
		/**
		 * A color being dragged in the picker: shown on the canvas without being kept, for as
		 * long as the layer still holds `was`. The release keeps it as one change.
		 */
		tint: Schema.NullOr(
			Schema.Struct({
				layer: Schema.String,
				props: Schema.Array(Schema.String),
				value: Schema.String,
				was: Schema.String,
			}),
		),
		/** where the selected layer is drawn on the stage, as the stage measured it */
		box: Schema.NullOr(Box),
		/** what the selected layer is drawn with, for the properties the inspector shows */
		computed: Schema.Record(Schema.String, Schema.String),
		/** where the layers picked beside the selected one are drawn, in the stage's pixels */
		alsoBoxes: Schema.Array(Schema.Struct({ layer: Schema.String, box: Box })),
		/**
		 * A size being dragged by a handle: drawn without being kept, for as long as the layer
		 * still holds `was`. `from` is its size when the drag began, in the canvas's pixels.
		 */
		sizing: Schema.NullOr(
			Schema.Struct({
				layer: Schema.String,
				width: Schema.NullOr(Schema.Finite),
				height: Schema.NullOr(Schema.Finite),
				from: Schema.Struct({ width: Schema.Finite, height: Schema.Finite }),
				was: Schema.Struct({ width: Schema.String, height: Schema.String }),
			}),
		),
		camera: Camera,
		/** who has this design open, this person among them */
		here: Schema.Array(Schema.String),
		/** whether the comments are shown in place of the inspector */
		commenting: Schema.Boolean,
		/** the comment whose layer was last opened from the comments */
		comment: Schema.NullOr(Schema.String),
		/** the frame of the page shown being presented, by its place among them; null when not */
		presenting: Schema.NullOr(Schema.Int),
		/** the frames links went to while presenting, the one shown last: Escape goes back one */
		trail: Schema.Array(Schema.String),
		/** where the layers with open comments were last measured on the stage */
		pins: Schema.Array(Schema.Struct({ layer: Schema.String, x: Schema.Finite, y: Schema.Finite })),
		/** a layer's styles, copied to be put on others */
		copiedStyles: Schema.NullOr(Schema.Record(Schema.String, Schema.String)),
		/** the layer whose row is open to rename it */
		renaming: Schema.NullOr(Schema.String),
		/** how large the stage is and where everything drawn is, as the stage measured it */
		view: Schema.NullOr(
			Schema.Struct({ width: Schema.Finite, height: Schema.Finite, all: Schema.NullOr(Box) }),
		),
		/** where a layer being dragged would go, as the stage marked it */
		drop: Schema.NullOr(Box),
		/** where each of the others' tabs points on this design */
		points: Schema.Array(TabPoint),
		/** where this page last said it points on the canvas, to say it again with a gesture */
		aim: Schema.NullOr(Schema.Struct({ x: Schema.Finite, y: Schema.Finite })),
		/** what this page last told the others it is dragging a layer to; null when nothing */
		gesture: Schema.NullOr(GestureSchema),
		/** the box being drawn on the empty canvas to pick frames, in the stage's pixels */
		marquee: Schema.NullOr(Box),
		/** where the layer being carried snapped, in the stage's pixels */
		guides: Schema.Array(GuideLine),
		/** the layers carried along with the one dragged, as they are drawn until let go */
		carried: Schema.Array(GestureSchema),
		/** the selected layer being turned by its handle: its turn when pressed, and how far above its middle */
		turning: Schema.NullOr(Schema.Struct({ from: Schema.Finite, reach: Schema.Finite })),
		/** the distances shown while alt is held over a layer, in the stage's pixels */
		measures: Schema.Array(Schema.Struct({ ...GuideLine.fields, label: Schema.String })),
		/** the drawing whose points are being moved, in its own units; null when none is */
		pathPoints: Schema.NullOr(
			Schema.Struct({
				layer: Schema.String,
				closed: Schema.Boolean,
				points: Schema.Array(PenPoint),
				/** the point being carried, and where it was when pressed */
				held: Schema.NullOr(Schema.Struct({ index: Schema.Int, from: PenPoint })),
			}),
		),
		/** the path the pen is drawing, in the canvas's pixels; null when the pen is put away */
		pen: Schema.NullOr(
			Schema.Struct({
				points: Schema.Array(PenPoint),
				/** the frame its first point was put in, and where that frame's inside starts */
				frame: Schema.NullOr(
					Schema.Struct({ id: Schema.String, x: Schema.Finite, y: Schema.Finite }),
				),
				/** where the pointer is, with its button up; null off the stage */
				at: Schema.NullOr(Schema.Struct({ x: Schema.Finite, y: Schema.Finite })),
				held: Schema.Boolean,
			}),
		),
		error: Schema.NullOr(Schema.String),
	}),
	message: DesignPageMessage,
	queries: {
		file: { query: DocGet, args: ({ props }) => ({ id: props.id }) },
		canvas: { query: Canvas, args: ({ props }) => ({ id: props.id }) },
		versions: { query: CanvasVersions, args: ({ props }) => ({ id: props.id }) },
		me: { query: GetMe, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		bots: { query: Bots, args: () => ({}) },
		thread: { query: Thread, args: ({ props }) => ({ homeType: "doc" as const, home: props.id }) },
	},
}).make({
	// this page is on the design for as long as it shows it, and hears who else is
	subscriptions: ($) => [
		// the tools by their letters, as the page's keys: a field typed in keeps them
		pageKeys([
			...TOOL_KEYS.map(({ key, kind }) => ({
				key,
				message: DesignPageMessage.PressedTool({ kind }),
			})),
			{ key: "p", message: DesignPageMessage.ToggledPen() },
		]),
		Subscription.make("points", $.props.id, () =>
			Stream.unwrap(
				Effect.map(Effect.service(Presence), (presence) => presence.points($.props.id)),
			).pipe(Stream.map((point) => DesignPageMessage.PointedBy(point))),
		),
		Subscription.make("here", $.props.id, () =>
			Stream.unwrap(
				Effect.map(Effect.service(Presence), (presence) => presence.on($.props.id)),
			).pipe(Stream.map((people) => DesignPageMessage.Here({ people }))),
		),
	],
	init: () => ({
		page: null,
		selected: null,
		also: { with: null, layers: [] },
		typing: null,
		picking: null,
		tint: null,
		box: null,
		computed: {},
		alsoBoxes: [],
		sizing: null,
		here: [],
		pins: [],
		presenting: null,
		trail: [],
		renaming: null,
		copiedStyles: null,
		commenting: false,
		comment: null,
		view: null,
		drop: null,
		points: [],
		aim: null,
		gesture: null,
		pen: null,
		marquee: null,
		pathPoints: null,
		guides: [],
		carried: [],
		turning: null,
		measures: [],
		camera: FIRST_VIEW,
		error: null,
	}),
	update: ($, message) => {
		const canvas = readCanvas($.queries)
		const layers = canvas?.layers ?? []
		const selected = layers.find((layer) => layer.id === $.model.selected)
		/**
		 * Tells the others where this page points and what it is dragging a layer to. Off the stage
		 * and dragging nothing, it points nowhere. A gesture too long for the room goes unsaid; the
		 * point still goes.
		 */
		const tell = (
			gesture: Gesture | null,
			aim: { readonly x: number; readonly y: number } | null,
		) => {
			const page = shownPage()
			const point =
				page === undefined || (aim === null && gesture === null)
					? null
					: {
							page: page.id,
							x: aim?.x ?? null,
							y: aim?.y ?? null,
							layer: $.model.selected,
							gesture,
						}
			return PointAt.make({
				id: $.props.id,
				at:
					point !== null && JSON.stringify({ at: point }).length > SAID_LIMIT
						? { ...point, gesture: null }
						: point,
			}).pipe(Command.as(DesignPageMessage.Pointed()))
		}
		/** Tells the others a gesture ended, when one was told: the layer goes back to what it holds. */
		const untold = () => ($.model.gesture === null ? [] : [tell(null, $.model.aim)])
		/** a frame, a text or a rectangle: into the selected frame, or beside the selected layer */
		const addLayer = (kind: typeof Kind.Type) => {
			const pages = [...(canvas?.pages ?? [])].sort(byPlace)
			const page = pages.find((each) => each.id === $.model.page) ?? pages[0]
			if (page === undefined) {
				return $.model
			}
			const { tops, inside } = arranged(layers, page.id)
			// into the selected frame, or beside the selected layer; with none selected, onto the page
			const frame = frameOf()
			if (frame === undefined) {
				// only a frame sits straight on a page
				return added({
					id: $.props.id,
					kind: "frame",
					home: { page: page.id },
					place: placeBetween(tops.at(-1)?.place ?? "", null),
					name: `Frame ${tops.length + 1}`,
					styles: SCREEN,
				})
			}
			const start = STARTS[kind]
			return added({
				id: $.props.id,
				kind: start.kind,
				home: { parent: frame },
				place: placeBetween(inside(frame).at(-1)?.place ?? "", null),
				name: start.name,
				content: start.content,
				styles: start.styles,
			})
		}
		const edit = (changes: ReadonlyArray<Change>) =>
			$.evolve({ error: null }).run(
				EditCanvas.make({ id: $.props.id, changes }).pipe(
					Command.match({
						onSuccess: (outcomes) => {
							const refused = outcomes.find(
								(outcome) => outcome !== "applied" && outcome !== "nothing",
							)
							return DesignPageMessage.Edited({
								reason:
									refused === undefined
										? null
										: (REFUSED.get(refused) ?? "That could not be done."),
							})
						},
						onFailure: (failure) => DesignPageMessage.Edited({ reason: failureText(failure) }),
					}),
				),
			)
		// the selected layer one step back or forward among the layers beside it
		// a press picks one layer; with shift it adds to the layers picked, or takes one away
		// a drawing the pen could have drawn shows its points, to be carried
		const openPoints = (id: string) => {
			const layer = layers.find((each) => each.id === id)
			const read =
				layer === undefined || layer.kind !== "vector" || layer.locked
					? undefined
					: pathIn(layer.content)
			return read === undefined || readFile($.queries)?.archived === true
				? $.model
				: $.evolve({
						selected: id,
						also: { with: id, layers: [] },
						pathPoints: { layer: id, closed: read.closed, points: [...read.points], held: null },
					})
		}
		const pick = (layer: string | null, shift: boolean) => {
			const picked =
				shift && layer !== null
					? widened($.model.selected, alsoOf($.model), layer)
					: { selected: layer, also: [] }
			return $.evolve({
				selected: picked.selected,
				also: { with: picked.selected, layers: [...picked.also] },
				pathPoints: null,
				picking: null,
				tint: null,
				sizing: null,
			})
		}
		const order = (direction: 1 | -1) => {
			if (selected === undefined) {
				return $.model
			}
			const { tops, inside } = arranged(layers, selected.page ?? undefined)
			const beside = selected.parent === null ? tops : inside(selected.parent)
			const at = beside.findIndex((each) => each.id === selected.id)
			const over = beside[at + direction]
			if (at === -1 || over === undefined) {
				return $.model
			}
			const place =
				direction === 1
					? placeBetween(over.place, beside[at + 2]?.place ?? null)
					: placeBetween(beside[at - 2]?.place ?? "", over.place)
			const home =
				selected.parent === null ? { page: selected.page ?? "" } : { parent: selected.parent }
			return edit([{ _tag: "MoveLayer", layer: selected.id, home, place }])
		}
		// the frame a new layer goes in: the selected frame, or the one the selected layer is in
		const frameOf = () =>
			selected === undefined
				? undefined
				: selected.kind === "frame"
					? selected.id
					: (selected.parent ?? undefined)
		const added = (layer: Parameters<typeof AddLayer.make>[0]) =>
			$.evolve({ error: null }).run(
				AddLayer.make(layer).pipe(
					Command.match({
						onSuccess: (done) =>
							DesignPageMessage.Added(
								done.outcome === "applied"
									? { layer: done.layer, reason: null }
									: { layer: null, reason: "The layer could not be added." },
							),
						onFailure: (failure) =>
							DesignPageMessage.Added({ layer: null, reason: failureText(failure) }),
					}),
				),
			)
		// HTML drawn at the end of a frame or of the page shown; what it draws is then selected
		const paste = (home: { readonly parent: string } | { readonly page: string }, html: string) =>
			$.evolve({ error: null }).run(pasting(home, html))
		const pasting = (home: { readonly parent: string } | { readonly page: string }, html: string) =>
			PasteCanvas.make({ id: $.props.id, home, html }).pipe(
				Command.match({
					onSuccess: (done) =>
						DesignPageMessage.Added({ layer: done.layers[0] ?? null, reason: null }),
					onFailure: (failure) =>
						DesignPageMessage.Added({ layer: null, reason: failureText(failure) }),
				}),
			)
		// the path drawn, as a drawing in the frame its first point was put in; the pen is put away
		const endPen = (closed: boolean) => {
			const pen = $.model.pen
			if (pen === null || pen.frame === null || pen.points.length < 2) {
				return $.evolve({ pen: null })
			}
			const frame = layers.find((each) => each.id === pen.frame?.id)
			const drawn = pasting({ parent: pen.frame.id }, drawingOf(pen.points, closed, pen.frame))
			// what is placed by offsets in a frame is placed from its corner
			return (
				frame !== undefined && (frame.styles.position ?? "static") === "static"
					? edit([{ _tag: "SetStyle", layer: frame.id, prop: "position", value: "relative" }]).run(
							drawn,
						)
					: $.evolve({ error: null }).run(drawn)
			).evolve({ pen: null })
		}
		const shownPage = () => {
			const pages = [...(canvas?.pages ?? [])].sort(byPlace)
			return pages.find((each) => each.id === $.model.page) ?? pages[0]
		}
		// The selected layer, or everything on the page, brought to fill the stage.
		const fit = (whole: boolean) => {
			const { view, camera, box } = $.model
			const fitted = whole || selected === undefined ? view?.all : box
			if (view === null || fitted === null || fitted === undefined) {
				return $.model
			}
			return $.evolve({
				camera: fitBounds(
					{
						x: fitted.x / camera.zoom + camera.x,
						y: fitted.y / camera.zoom + camera.y,
						w: fitted.width / camera.zoom,
						h: fitted.height / camera.zoom,
					},
					{ w: view.width, h: view.height },
					{ padding: 48, maxZoom: whole ? 1 : 2 },
				),
			})
		}
		// one step in or out about the corner, or back to the first view
		const zoom = (direction: 1 | -1 | 0) =>
			$.evolve({
				camera:
					direction === 0
						? FIRST_VIEW
						: zoomAt($.model.camera, { x: 0, y: 0 }, stepZoom($.model.camera.zoom, direction)),
			})
		// a copy of the selected layer beside it, with what is in it
		// the layers picked beside the selected one, in their order, drawn again after them
		const duplicate = () => {
			if (selected === undefined) {
				return $.model
			}
			const picked = new Set([selected.id, ...alsoOf($.model)])
			// an instance duplicated is another instance, with its own look and words
			if (picked.size === 1 && selected.master !== null) {
				const fresh = `${selected.id}-i${canvas?.seq ?? 0}`
				return edit(instanced(layers, selected, fresh)).evolve({ selected: fresh })
			}
			const engine = engineCanvas(canvas)
			const beside = layers
				.filter(
					(each) =>
						picked.has(each.id) &&
						!each.deleted &&
						each.parent === selected.parent &&
						each.page === selected.page,
				)
				.toSorted(byPlace)
			return paste(
				selected.parent === null ? { page: selected.page ?? "" } : { parent: selected.parent },
				beside.map((each) => layerHtml(engine, each.id)).join(""),
			)
		}
		// the layers picked, put in a new frame where the first of them stood
		const group = () => {
			const grouping =
				selected === undefined ? undefined : grouped(layers, [selected.id, ...alsoOf($.model)])
			return grouping === undefined || readFile($.queries)?.archived === true
				? $.model
				: $.evolve({ error: null }).run(
						GroupLayers.make({
							id: $.props.id,
							home: grouping.home,
							place: grouping.place,
							members: grouping.members,
							styles: {
								display: "flex",
								"flex-direction": grouping.direction,
								"row-gap": "8px",
								"column-gap": "8px",
								"box-sizing": "border-box",
							},
						}).pipe(
							Command.match({
								onSuccess: (done) =>
									DesignPageMessage.Added(
										done.outcome === "applied"
											? { layer: done.layer, reason: null }
											: {
													layer: null,
													reason: REFUSED.get(done.outcome) ?? "Those layers could not be grouped.",
												},
									),
								onFailure: (failure) =>
									DesignPageMessage.Added({ layer: null, reason: failureText(failure) }),
							}),
						),
					)
		}
		// a text the canvas draws may be typed in: one kept, or one of the texts an instance gives words
		const typable = (id: string) => {
			const instance = layers.find((each) => each.id === ownerOf(id))
			return (
				id === ownerOf(id) ||
				textsOf(layers, instance?.master ?? "").some((text) => text.id === keptPart(id))
			)
		}
		// the copied look on every layer picked, as one edit: what it did not have goes
		const pasteStyles = () => {
			const copied = $.model.copiedStyles
			if (selected === undefined || copied === null) {
				return $.model
			}
			const picked = [selected.id, ...alsoOf($.model)].flatMap((id) => {
				const layer = layers.find((each) => each.id === id)
				return layer === undefined || layer.locked ? [] : [layer]
			})
			const ops = picked.flatMap((layer) => [
				...Object.keys(layer.styles)
					.filter((prop) => !(prop in copied))
					.map((prop) => ({ _tag: "SetStyle" as const, layer: layer.id, prop, value: null })),
				...Object.entries(copied)
					.filter(([prop, value]) => layer.styles[prop] !== value)
					.map(([prop, value]) => ({ _tag: "SetStyle" as const, layer: layer.id, prop, value })),
			])
			return ops.length === 0 ? $.model : edit(ops)
		}
		// every layer picked goes in one edit, but not a locked one
		const removePicked = () => {
			const gone =
				selected === undefined
					? []
					: [selected.id, ...alsoOf($.model)].filter(
							(id) => layers.find((each) => each.id === id)?.locked === false,
						)
			return gone.length === 0
				? $.model
				: edit(
						gone.map((id) => ({
							_tag: "SetLayer" as const,
							layer: id,
							slot: "deleted" as const,
							value: "1",
						})),
					).evolve({ selected: null })
		}
		// a comment opened: its layer selected and its page shown; opened again, it is let go
		const opened = (id: string) => {
			const thread = Option.getOrElse(AsyncResult.value($.queries.thread), () => [])
			const item = thread.find((message) => message.id === id)?.spot?.item
			const layer = layers.find((each) => each.id === item && !each.deleted)
			return layer === undefined || $.model.comment === id
				? $.evolve({ comment: null })
				: $.evolve({
						comment: id,
						selected: layer.id,
						page: pageOf(layers, layer) ?? $.model.page,
						picking: null,
						tint: null,
						sizing: null,
					})
		}
		return DesignPageMessage.match(message, {
			Pasted: ({ html }) => {
				const frame = frameOf()
				const page = shownPage()
				return readFile($.queries)?.archived === true || (frame === undefined && page === undefined)
					? $.model
					: paste(frame === undefined ? { page: page?.id ?? "" } : { parent: frame }, html)
			},
			// at the size it is drawn at, whatever the zoom
			ClickedExport: ({ as }) => {
				const { box, camera } = $.model
				return selected === undefined || box === null
					? $.model
					: $.evolve({ error: null }).run(
							ExportLayer.make({
								name: selected.name === "" ? "layer" : selected.name,
								html: layerHtml(engineCanvas(canvas), selected.id, true),
								width: box.width / camera.zoom,
								height: box.height / camera.zoom,
								as,
								fonts: fontsOf(canvas).map(({ family, file }) => ({ family, file })),
							}).pipe(Command.map((saved) => DesignPageMessage.Exported({ saved }))),
						)
			},
			Exported: ({ saved }) =>
				saved ? $.model : $.evolve({ error: "That layer could not be saved." }),
			Viewed: (view) => $.evolve({ view }),
			Pinned: ({ pins }) => $.evolve({ pins: [...pins] }),
			// The selected layer, or with none everything on the page, brought to fill the stage.
			ClickedFit: () => fit(selected === undefined),
			// "Custom" changes nothing: the sizes stay as they are, to be typed over
			Screened: ({ width, height }) =>
				selected === undefined || width === ""
					? $.model
					: edit([
							{ _tag: "SetStyle", layer: selected.id, prop: "width", value: width },
							{ _tag: "SetStyle", layer: selected.id, prop: "min-height", value: height },
						]),
			ClickedComments: () => $.evolve({ commenting: (open) => !open, comment: null }),
			OpenedComment: ({ id }) => opened(id),
			// a pin opens its comment with the comments shown
			ClickedPin: ({ comment }) => opened(comment).evolve({ commenting: true }),
			CanceledComment: () => $.evolve({ selected: null, comment: null }),
			RenamingLayer: ({ layer }) =>
				readFile($.queries)?.archived === true ? $.model : $.evolve({ renaming: layer }),
			RenamedLayer: ({ layer, name }) => {
				const held = layers.find((each) => each.id === layer)
				const named = name.trim()
				return held === undefined || named === held.name
					? $.evolve({ renaming: null })
					: edit([{ _tag: "SetLayer", layer, slot: "name", value: named }]).evolve({
							renaming: null,
						})
			},
			ToggledFlag: ({ layer, slot }) => {
				const held = layers.find((each) => each.id === layer)
				return held === undefined || readFile($.queries)?.archived === true
					? $.model
					: edit([{ _tag: "SetLayer", layer, slot, value: held[slot] ? "" : "1" }])
			},
			DraggedOver: ({ mark }) => $.evolve({ drop: mark }),
			DroppedLayer: (drop) => {
				const layer = ownerOf(drop.layer)
				const move = dropped(layers, layer, ownerOf(drop.over), drop.where)
				// a locked layer stays where it is
				return move === undefined ||
					layers.find((each) => each.id === layer)?.locked === true ||
					readFile($.queries)?.archived === true
					? $.model
					: edit([{ _tag: "MoveLayer", layer, ...move }])
			},
			PressedDuplicate: duplicate,
			// every layer picked goes, as with delete, but not a locked one
			CutLayer: () => {
				if (selected === undefined || readFile($.queries)?.archived === true) {
					return $.model
				}
				const gone = [selected.id, ...alsoOf($.model)].filter(
					(id) => layers.find((each) => each.id === id)?.locked === false,
				)
				return gone.length === 0
					? $.model
					: edit(
							gone.map((id) => ({
								_tag: "SetLayer" as const,
								layer: id,
								slot: "deleted" as const,
								value: "1",
							})),
						).evolve({ selected: null })
			},
			ClickedDuplicate: duplicate,
			PickedImage: ({ name, type, uri }) =>
				type.startsWith("image/")
					? $.evolve({ error: null }).run(
							storedAs($.props.id, { name, type, uri }, (file, reason) =>
								DesignPageMessage.StoredImage({ name, file, reason }),
							),
						)
					: $.evolve({ error: "Only a picture can be put on a canvas." }),
			StoredImage: ({ name, file, reason }) => {
				const frame = frameOf()
				if (file === null || frame === undefined) {
					return $.evolve({ error: reason ?? "Select a frame to put the picture in." })
				}
				const { inside } = arranged(layers, selected?.page ?? undefined)
				return added({
					id: $.props.id,
					kind: "image",
					home: { parent: frame },
					place: placeBetween(inside(frame).at(-1)?.place ?? "", null),
					name: name.slice(0, 80),
					content: `/api/files/${file}`,
					styles: { "max-width": "100%" },
				})
			},
			PickedPage: ({ page }) => $.evolve({ page, selected: null, camera: FIRST_VIEW }),
			PickedLayer: ({ layer, shift }) => pick(layer, shift),
			// a press on a part drawn inside an instance picks the instance
			// a press on one of the layers picked together keeps them all, to be carried together
			PressedLayer: ({ layer, shift }) => {
				const owner = layer === null ? null : ownerOf(layer)
				const group = [$.model.selected, ...alsoOf($.model)]
				return !shift && owner !== null && group.length > 1 && group.includes(owner)
					? $.evolve({
							selected: owner,
							also: {
								with: owner,
								layers: group.flatMap((each) => (each === null || each === owner ? [] : [each])),
							},
						})
					: pick(owner, shift)
			},
			TappedLayer: ({ layer }) => {
				const owner = ownerOf(layer)
				return alsoOf($.model).length > 0 && $.model.selected === owner
					? pick(owner, false)
					: $.model
			},
			Marquee: ({ box }) => $.evolve({ marquee: box }),
			Guided: ({ lines }) => $.evolve({ guides: [...lines] }),
			Measuring: ({ lines }) => $.evolve({ measures: [...lines] }),
			// the frames swept: the first selected, the rest picked beside it
			Marqueed: ({ layers: swept }) => {
				const [first, ...rest] = swept
				return first === undefined
					? $.model
					: $.evolve({
							selected: first,
							also: { with: first, layers: rest },
							picking: null,
							tint: null,
							sizing: null,
						})
			},
			Measured: ({ box }) => $.evolve({ box }),
			Computed: ({ values }) => $.evolve({ computed: { ...values } }),
			MeasuredAlso: ({ boxes }) => $.evolve({ alsoBoxes: [...boxes] }),
			Aligned: ({ how }) => {
				const box = $.model.box
				if (selected === undefined || box === null || readFile($.queries)?.archived === true) {
					return $.model
				}
				const drawnAt = new Map([
					[selected.id, box],
					...$.model.alsoBoxes.map(({ layer, box: at }) => [layer, at] as const),
				])
				const picked = [selected.id, ...alsoOf($.model)].flatMap((id) => {
					const layer = layers.find((each) => each.id === id)
					const at = drawnAt.get(id)
					return layer === undefined || at === undefined
						? []
						: [{ id, box: at, styles: layer.styles, locked: layer.locked }]
				})
				const zoom = $.model.camera.zoom
				const changes =
					how === "across" || how === "down"
						? spread(picked, how, zoom)
						: aligned(picked, how, zoom)
				return changes.length === 0 ? $.model : edit(changes)
			},
			// someone who left takes their pointers with them
			Here: ({ people }) =>
				$.evolve({
					here: people,
					points: (points) => points.filter((point) => people.includes(point.from)),
				}),
			// Said in the canvas's own measure, so it lands on the same spot whatever each one's view.
			MovedPointer: ({ at }) => {
				const { camera } = $.model
				const aim =
					at === null
						? null
						: {
								x: Math.round(at.x / camera.zoom + camera.x),
								y: Math.round(at.y / camera.zoom + camera.y),
							}
				return $.evolve({ aim }).run(tell($.model.gesture, aim))
			},
			Pointed: () => $.model,
			PointedBy: ({ from, tab, at }) => {
				const read = Schema.decodeUnknownOption(CanvasPoint)(at)
				return $.evolve({
					points: (points) => [
						...points.filter((point) => !(point.from === from && point.tab === tab)),
						...(Option.isSome(read) ? [{ from, tab, ...read.value }] : []),
					],
				})
			},
			// turned about its middle: the handle starts TURN_REACH above where it is drawn
			Turned: ({ phase, dx, dy, shift }) => {
				const box = $.model.box
				if (selected === undefined || box === null || selected.locked) {
					return $.model
				}
				const began = phase === "start" || $.model.turning === null ? null : $.model.turning
				const turning = began ?? {
					from: turnOf(selected.styles.rotate),
					reach: box.height / 2 + TURN_REACH,
				}
				const degrees = turned(turning.from, turning.reach, dx, dy, shift)
				if (phase !== "end") {
					const gesture = { layer: selected.id, styles: { rotate: `${degrees}deg` } }
					return $.evolve({ turning, gesture }).run(tell(gesture, $.model.aim))
				}
				const value = degrees === 0 ? null : `${degrees}deg`
				const moved = Math.abs(dx) >= 1 || Math.abs(dy) >= 1
				return (
					!moved || value === (selected.styles.rotate ?? null)
						? $.evolve({})
						: edit([{ _tag: "SetStyle", layer: selected.id, prop: "rotate", value }])
				)
					.evolve({ turning: null, gesture: null })
					.run(...untold())
			},
			DraggedHandle: ({ edge, phase, dx, dy }) => {
				const box = $.model.box
				if (selected === undefined || box === null) {
					return $.model
				}
				const zoom = $.model.camera.zoom
				const began = $.model.sizing?.layer === selected.id ? $.model.sizing : null
				const from =
					phase === "start" || began === null
						? { width: box.width / zoom, height: box.height / zoom }
						: began.from
				const was =
					phase === "start" || began === null
						? { width: selected.styles.width ?? "", height: selected.styles.height ?? "" }
						: began.was
				const width = edge === "bottom" ? null : Math.max(1, Math.round(from.width + dx / zoom))
				const height = edge === "right" ? null : Math.max(1, Math.round(from.height + dy / zoom))
				const sizing = { layer: selected.id, width, height, from, was }
				if (phase !== "end") {
					const gesture = {
						layer: selected.id,
						styles: {
							...(width === null ? {} : { width: `${width}px` }),
							...(height === null ? {} : { height: `${height}px` }),
						},
					}
					return $.evolve({ sizing, gesture }).run(tell(gesture, $.model.aim))
				}
				const sized = [
					...(width === null || `${width}px` === was.width ? [] : [["width", width] as const]),
					...(height === null || `${height}px` === was.height ? [] : [["height", height] as const]),
				]
				// a press that moved nothing changes nothing
				return (
					sized.length === 0 || (Math.abs(dx) < 1 && Math.abs(dy) < 1)
						? $.evolve({ sizing: null })
						: edit(
								sized.map(([prop, value]) => ({
									_tag: "SetStyle" as const,
									layer: selected.id,
									prop,
									value: `${value}px`,
								})),
							).evolve({ sizing })
				)
					.evolve({ gesture: null })
					.run(...untold())
			},
			TogglePicker: ({ prop }) =>
				$.evolve({ picking: prop, tint: null, gesture: null }).run(...untold()),
			Tinted: ({ props, value, live }) => {
				if (selected === undefined) {
					return $.model
				}
				const was = shared(selected, props)
				const tint = { layer: selected.id, props, value, was }
				if (live && value !== was) {
					const gesture = {
						layer: selected.id,
						styles: Object.fromEntries(props.map((prop) => [prop, value])),
					}
					return $.evolve({ tint, gesture }).run(tell(gesture, $.model.aim))
				}
				return (
					value === was
						? $.evolve({ tint })
						: edit(
								props.map((prop) => ({
									_tag: "SetStyle" as const,
									layer: selected.id,
									prop,
									value,
								})),
							).evolve({ tint })
				)
					.evolve({ gesture: null })
					.run(...untold())
			},
			// a text drawn straight in an instance's component is typed as the instance's own words
			OpenedPath: ({ layer }) => openPoints(layer),
			PointPressed: ({ index }) => {
				const editing = $.model.pathPoints
				const from = editing?.points[index]
				return editing === null || from === undefined
					? $.model
					: $.evolve({ pathPoints: { ...editing, held: { index, from } } })
			},
			// carried in the drawing's own units: the stage's pixels over how big it is drawn
			PointDragged: ({ dx, dy }) => {
				const editing = $.model.pathPoints
				const layer = layers.find((each) => each.id === editing?.layer)
				const read = layer === undefined ? undefined : pathIn(layer.content)
				const box = $.model.box
				if (
					editing === null ||
					editing.held === null ||
					read === undefined ||
					box === null ||
					box.width === 0 ||
					box.height === 0
				) {
					return $.model
				}
				const { index, from } = editing.held
				const point = {
					...from,
					x: from.x + (dx * read.box.width) / box.width,
					y: from.y + (dy * read.box.height) / box.height,
				}
				return $.evolve({
					pathPoints: {
						...editing,
						points: editing.points.map((each, at) => (at === index ? point : each)),
					},
				})
			},
			// written once, when let go: the path, and the drawing fit around it in the same place
			PointReleased: () => {
				const editing = $.model.pathPoints
				const layer = layers.find((each) => each.id === editing?.layer)
				const read = layer === undefined ? undefined : pathIn(layer.content)
				if (editing === null || layer === undefined || read === undefined) {
					return $.model
				}
				const shaped = reshaped(layer.content, editing.points, editing.closed)
				const width = pixels(layer.styles.width)
				const height = pixels(layer.styles.height)
				const left = pixels(layer.styles.left)
				const top = pixels(layer.styles.top)
				const placed = layer.styles.position === "absolute" || layer.styles.position === "fixed"
				const across = width === undefined ? undefined : width / read.box.width
				const down = height === undefined ? undefined : height / read.box.height
				const style = (prop: string, value: number | undefined) =>
					value === undefined
						? []
						: [{ _tag: "SetStyle" as const, layer: layer.id, prop, value: `${round(value)}px` }]
				const after = pathIn(shaped.content)
				return edit([
					{ _tag: "SetLayer", layer: layer.id, slot: "content", value: shaped.content },
					...style("width", across === undefined ? undefined : shaped.box.width * across),
					...style("height", down === undefined ? undefined : shaped.box.height * down),
					...style(
						"left",
						placed && left !== undefined && across !== undefined
							? left + shaped.box.x * across
							: undefined,
					),
					...style(
						"top",
						placed && top !== undefined && down !== undefined
							? top + shaped.box.y * down
							: undefined,
					),
				]).evolve({
					pathPoints:
						after === undefined ? null : { ...editing, points: [...after.points], held: null },
				})
			},
			PointsDone: () => $.evolve({ pathPoints: null }),
			OpenedText: ({ layer }) =>
				readFile($.queries)?.archived === true || !typable(layer)
					? $.evolve({ selected: ownerOf(layer) })
					: $.evolve({ selected: ownerOf(layer), typing: layer }),
			ClosedText: ({ layer, content }) => {
				if (layer !== ownerOf(layer)) {
					const instance = layers.find((each) => each.id === ownerOf(layer))
					const text = layers.find((each) => each.id === keptPart(layer))
					return content === null || instance === undefined || text === undefined
						? $.evolve({ typing: null })
						: edit(worded(instance, text, content)).evolve({ typing: null })
				}
				const text = layers.find((each) => each.id === layer)
				return content === null || text === undefined || content === text.content
					? $.evolve({ typing: null })
					: edit([{ _tag: "SetLayer", layer, slot: "content", value: content }]).evolve({
							typing: null,
						})
			},
			ScrolledWheel: (wheel) => $.evolve({ camera: scrolled($.model.camera, wheel) }),
			ClickedZoom: ({ direction }) => zoom(direction),
			// as the toolbar offers them: a frame on a page; a text, rectangle or ellipse in a frame
			PressedTool: ({ kind }) =>
				readFile($.queries)?.archived === true || (kind !== "frame" && selected === undefined)
					? $.model
					: addLayer(kind),
			PressedStageKey: (pressed) => {
				switch (actionOf(pressed)) {
					case "group":
						return selected === undefined ? $.model : group()
					case "ungroup": {
						const changes = selected === undefined ? [] : ungrouped(layers, selected.id)
						return changes.length === 0 ? $.model : edit(changes).evolve({ selected: null })
					}
					// a layer's look, copied and put on the layers picked: its styles, not its words
					case "copyStyles":
						return selected === undefined
							? $.model
							: $.evolve({ copiedStyles: { ...selected.styles } })
					case "pasteStyles":
						return pasteStyles()
					case "toggleHidden":
					case "toggleLocked": {
						const slot = pressed.code === "KeyH" ? "hidden" : "locked"
						return selected === undefined
							? $.model
							: edit([
									{ _tag: "SetLayer", layer: selected.id, slot, value: selected[slot] ? "" : "1" },
								])
					}
					case "forward":
						return order(1)
					case "back":
						return order(-1)
					case "delete":
						return removePicked()
					case "deselect":
						return $.evolve({ selected: null })
					// what is placed by offsets is moved a pixel, or ten with shift
					case "nudgeLeft":
					case "nudgeRight":
					case "nudgeUp":
					case "nudgeDown": {
						const step = pressed.shift ? 10 : 1
						const action = actionOf(pressed)
						const by =
							action === "nudgeLeft"
								? { x: -step, y: 0 }
								: action === "nudgeRight"
									? { x: step, y: 0 }
									: action === "nudgeUp"
										? { x: 0, y: -step }
										: { x: 0, y: step }
						const changes =
							selected === undefined || readFile($.queries)?.archived === true
								? []
								: nudged(
										layers.filter(
											(each) => each.id === selected.id || alsoOf($.model).includes(each.id),
										),
										by,
									)
						return changes.length === 0 ? $.model : edit(changes)
					}
					case "zoomIn":
						return zoom(1)
					case "zoomOut":
						return zoom(-1)
					case "zoomReset":
						return zoom(0)
					case "fitAll":
						return fit(true)
					case "fitSelected":
						return fit(false)
					case "editPoints":
						return selected === undefined ? $.model : openPoints(selected.id)
					// the tools' letters are the page's (PressedTool), answered wherever focus is
					case "addFrame":
					case "addText":
					case "addBox":
					case "addEllipse":
						return $.model
					case undefined:
						return $.model
				}
			},
			ClickedOrder: ({ direction }) => order(direction),
			MovedInto: ({ frame }) => {
				if (selected === undefined || frame === selected.parent) {
					return $.model
				}
				const { inside } = arranged(layers, selected.page ?? undefined)
				return edit([
					{
						_tag: "MoveLayer",
						layer: selected.id,
						home: { parent: frame },
						place: placeBetween(inside(frame).at(-1)?.place ?? "", null),
					},
				])
			},
			// the page before it is shown next; undone like any other edit
			RemovedPage: () => {
				const pages = [...(canvas?.pages ?? [])].sort(byPlace)
				const page = shownPage()
				if (page === undefined || pages.length < 2) {
					return $.model
				}
				const at = pages.indexOf(page)
				const next = pages[at === 0 ? 1 : at - 1]
				return $.evolve({ page: next?.id ?? null, selected: null, error: null }).run(
					EditCanvas.make({
						id: $.props.id,
						changes: [{ _tag: "SetPage", page: page.id, slot: "deleted", value: "1" }],
					}).pipe(
						Command.match({
							onSuccess: () => DesignPageMessage.Edited({ reason: null }),
							onFailure: (failure) => DesignPageMessage.Edited({ reason: failureText(failure) }),
						}),
					),
				)
			},
			SetToken: ({ name, value }) =>
				readFile($.queries)?.archived === true
					? $.model
					: edit([{ _tag: "SetToken", token: name, value }]),
			// a new color, named after those there, to be changed in place
			AddedToken: () =>
				readFile($.queries)?.archived === true
					? $.model
					: edit([
							{
								_tag: "SetToken",
								token: nextToken(tokensOf(canvas), "color"),
								value: "#3b82f6",
							},
						]),
			UsedTextStyle: ({ style }) =>
				selected === undefined || style === (selected.textStyle ?? "")
					? $.model
					: edit([{ _tag: "SetLayer", layer: selected.id, slot: "textStyle", value: style }]),
			SetTextStyle: ({ name, value }) =>
				readFile($.queries)?.archived === true
					? $.model
					: edit([{ _tag: "SetTextStyle", style: name, value }]),
			// plain type, named after the styles there, to be changed in place
			AddedTextStyle: () =>
				readFile($.queries)?.archived === true
					? $.model
					: edit([
							{
								_tag: "SetTextStyle",
								style: nextToken(textStylesOf(canvas), "text"),
								value: PLAIN_TYPE,
							},
						]),
			// the selected text's type becomes a style, and the text uses it
			MadeTextStyle: () => {
				if (selected === undefined || selected.kind !== "text") {
					return $.model
				}
				const style = nextToken(textStylesOf(canvas), "text")
				return edit([
					{ _tag: "SetTextStyle", style, value: typeOf(selected.styles) },
					{ _tag: "SetLayer", layer: selected.id, slot: "textStyle", value: style },
				])
			},
			// the frames of the page shown, one at a time, from the selected one's or the first
			ClickedPresent: () => {
				const shown = shownPage()
				const { tops } = arranged(layers, shown?.id)
				if (tops.length === 0) {
					return $.model
				}
				const top = selected === undefined ? undefined : topOf(layers, selected)
				const at = tops.findIndex((each) => each.id === top?.id)
				return $.evolve({ presenting: Math.max(0, at), trail: [] })
			},
			// stepping leaves where links went, and goes on among the page's frames
			SteppedPresent: ({ by }) => {
				const { tops } = arranged(layers, shownPage()?.id)
				const at = $.model.presenting
				return at === null
					? $.model
					: $.evolve({ presenting: stepped(at, by, tops.length), trail: [] })
			},
			ClosedPresent: () => $.evolve({ presenting: null, trail: [] }),
			PressedPresentKey: ({ key }) => {
				const at = $.model.presenting
				// Escape goes back along the links followed before it ends the presentation
				if (at !== null && key === "Escape" && $.model.trail.length > 0) {
					return $.evolve({ trail: $.model.trail.slice(0, -1) })
				}
				const { tops } = arranged(layers, shownPage()?.id)
				const next = at === null ? null : presentKey(at, key, tops.length)
				return next === undefined || at === null
					? $.model
					: $.evolve({ presenting: next, trail: next === null ? [] : $.model.trail })
			},
			Linked: ({ frame }) =>
				selected === undefined || frame === (selected.link ?? "")
					? $.model
					: edit([{ _tag: "SetLayer", layer: selected.id, slot: "link", value: frame }]),
			// a linked layer pressed: its frame is shown, on whichever page it is
			FollowedLink: ({ frame }) =>
				$.model.presenting === null || linkTarget(layers, frame) === undefined
					? $.model
					: $.evolve({ trail: [...$.model.trail, frame] }),
			NamedPage: ({ name }) => {
				const pages = [...(canvas?.pages ?? [])].sort(byPlace)
				const page = pages.find((each) => each.id === $.model.page) ?? pages[0]
				return page === undefined || name === "" || name === page.name
					? $.model
					: edit([{ _tag: "SetPage", page: page.id, slot: "name", value: name }])
			},
			ClickedVersion: ({ mark }) =>
				$.evolve({ error: null, selected: null, picking: null, tint: null, typing: null }).run(
					RestoreCanvas.make({ id: $.props.id, mark }).pipe(
						Command.match({
							onSuccess: () => DesignPageMessage.Edited({ reason: null }),
							onFailure: (failure) => DesignPageMessage.Edited({ reason: failureText(failure) }),
						}),
					),
				),
			ClickedAddPage: () => {
				const pages = [...(canvas?.pages ?? [])].sort(byPlace)
				return $.evolve({ error: null }).run(
					AddPage.make({
						id: $.props.id,
						name: `Page ${pages.length + 1}`,
						place: placeBetween(pages.at(-1)?.place ?? "", null),
					}).pipe(
						Command.match({
							onSuccess: (done) =>
								DesignPageMessage.AddedPage(
									done.outcome === "applied"
										? { page: done.page, reason: null }
										: { page: null, reason: "The page could not be added." },
								),
							onFailure: (failure) =>
								DesignPageMessage.AddedPage({ page: null, reason: failureText(failure) }),
						}),
					),
				)
			},
			AddedPage: ({ page, reason }) =>
				page === null
					? $.evolve({ error: reason })
					: $.evolve({ page, selected: null, camera: FIRST_VIEW, error: null }),
			ClickedAdd: ({ kind }) => addLayer(kind),
			Added: ({ layer, reason }) =>
				$.evolve({ error: reason, selected: layer ?? $.model.selected }),
			Named: ({ name }) =>
				selected === undefined || name === selected.name
					? $.model
					: edit([{ _tag: "SetLayer", layer: selected.id, slot: "name", value: name }]),
			Wrote: ({ content }) =>
				selected === undefined || content === selected.content
					? $.model
					: edit([{ _tag: "SetLayer", layer: selected.id, slot: "content", value: content }]),
			// The drawing grows by half the stroke's change on every side, and its layer with it,
			// so the stroke isn't cut off and the drawing stays the same size and in the same place.
			Stroked: ({ width }) => {
				if (selected === undefined || selected.kind !== "vector") {
					return $.model
				}
				const set = withStrokeWidth(selected.content, width)
				if (set.content === selected.content) {
					return $.model
				}
				const box = viewBoxOf(selected.content)
				const placed =
					selected.styles.position === "absolute" || selected.styles.position === "fixed"
				const sides = [
					["width", "left", box?.width],
					["height", "top", box?.height],
				] as const
				const grown = sides.flatMap(([size, offset, units]) => {
					const now = pixels(selected.styles[size])
					if (set.by === 0 || units === undefined || now === undefined) {
						return []
					}
					const by = (set.by * now) / units
					const at = pixels(selected.styles[offset])
					return [
						{
							_tag: "SetStyle" as const,
							layer: selected.id,
							prop: size,
							value: `${round(now + 2 * by)}px`,
						},
						...(placed && at !== undefined
							? [
									{
										_tag: "SetStyle" as const,
										layer: selected.id,
										prop: offset,
										value: `${round(at - by)}px`,
									},
								]
							: []),
					]
				})
				return edit([
					{ _tag: "SetLayer", layer: selected.id, slot: "content", value: set.content },
					...grown,
				])
			},
			// a style set in the inspector goes on every layer picked, as one edit
			Styled: ({ props, value }) => {
				if (selected === undefined) {
					return $.model
				}
				const picked = [selected.id, ...alsoOf($.model)]
				return edit([
					...picked.flatMap((layer) =>
						props.map((prop) => ({
							_tag: "SetStyle" as const,
							layer,
							prop,
							value: value === "" ? null : value,
						})),
					),
					// a layer placed by its offsets is placed in its frame, which is then their origin
					...(props.includes("position") && value === "absolute" ? anchors(layers, picked) : []),
				])
			},
			ToggledPen: () =>
				$.evolve({
					pen:
						$.model.pen !== null || readFile($.queries)?.archived === true
							? null
							: { points: [], frame: null, at: null, held: false },
				}),
			PenPressed: ({ x, y, frame }) => {
				const pen = $.model.pen
				if (pen === null) {
					return $.model
				}
				const camera = $.model.camera
				const [first] = pen.points
				// a press on the first point closes the path
				if (
					first !== undefined &&
					pen.points.length > 2 &&
					Math.hypot(
						(first.x - camera.x) * camera.zoom - x,
						(first.y - camera.y) * camera.zoom - y,
					) <= CLOSE_REACH
				) {
					return endPen(true)
				}
				const into =
					pen.frame ??
					(frame === null
						? null
						: {
								id: frame.id,
								x: (frame.left + frame.borderLeft * camera.zoom) / camera.zoom + camera.x,
								y: (frame.top + frame.borderTop * camera.zoom) / camera.zoom + camera.y,
							})
				if (into === null) {
					return $.evolve({ error: "Start a path inside a frame." })
				}
				const point = { x: x / camera.zoom + camera.x, y: y / camera.zoom + camera.y, hx: 0, hy: 0 }
				return $.evolve({
					error: null,
					pen: { ...pen, frame: into, points: [...pen.points, point], held: true },
				})
			},
			PenDragged: ({ x, y }) => {
				const pen = $.model.pen
				const last = pen?.points.at(-1)
				if (pen === null || last === undefined || !pen.held) {
					return $.model
				}
				const camera = $.model.camera
				const handle = {
					hx: x / camera.zoom + camera.x - last.x,
					hy: y / camera.zoom + camera.y - last.y,
				}
				return $.evolve({
					pen: { ...pen, points: [...pen.points.slice(0, -1), { ...last, ...handle }] },
				})
			},
			PenReleased: () =>
				$.model.pen === null ? $.model : $.evolve({ pen: { ...$.model.pen, held: false } }),
			PenHovered: ({ at }) =>
				$.model.pen === null ? $.model : $.evolve({ pen: { ...$.model.pen, at } }),
			PenKey: ({ key }) => {
				const pen = $.model.pen
				if (pen === null) {
					return $.model
				}
				if (key === "Backspace") {
					const points = pen.points.slice(0, -1)
					return $.evolve({
						pen: { ...pen, points, frame: points.length === 0 ? null : pen.frame },
					})
				}
				// Enter keeps what is drawn; Escape too, and puts the pen away when nothing is
				return pen.points.length > 1
					? endPen(false)
					: $.evolve({ pen: key === "Escape" ? null : pen })
			},
			MovedLayer: ({ layer, phase, dx, dy, from }) => {
				const zoom = $.model.camera.zoom
				const left = Math.round(from.x + dx / zoom)
				const top = Math.round(from.y + dy / zoom)
				// the layers picked with it, placed by offsets in pixels and not locked, go as far
				const along = ($.model.selected === layer ? alsoOf($.model) : []).flatMap((id) => {
					const each = layers.find((one) => one.id === id)
					const x = pixels(each?.styles.left)
					const y = pixels(each?.styles.top)
					const placed = each?.styles.position === "absolute" || each?.styles.position === "fixed"
					return each === undefined ||
						each.locked ||
						!placed ||
						id === layer ||
						x === undefined ||
						y === undefined
						? []
						: [
								{
									layer: id,
									styles: {
										left: `${Math.round(x + dx / zoom)}px`,
										top: `${Math.round(y + dy / zoom)}px`,
									},
								},
							]
				})
				if (phase !== "end") {
					const gesture = { layer, styles: { left: `${left}px`, top: `${top}px` } }
					return $.evolve({ gesture, carried: along }).run(tell(gesture, $.model.aim))
				}
				const was = layers.find((each) => each.id === layer)?.styles ?? {}
				const placed = [
					["left", `${left}px`],
					["top", `${top}px`],
				].filter(([prop, value]) => was[prop ?? ""] !== value)
				const changes = [
					...placed.map(([prop = "", value = ""]) => ({
						_tag: "SetStyle" as const,
						layer,
						prop,
						value,
					})),
					...along.flatMap((each) =>
						Object.entries(each.styles).map(([prop, value]) => ({
							_tag: "SetStyle" as const,
							layer: each.layer,
							prop,
							value,
						})),
					),
				]
				return (changes.length === 0 ? $.evolve({}) : edit(changes))
					.evolve({ gesture: null, carried: [] })
					.run(...untold())
			},
			ToggledComponent: () =>
				selected === undefined || selected.kind !== "frame"
					? $.model
					: edit([
							{
								_tag: "SetLayer",
								layer: selected.id,
								slot: "component",
								value: selected.component ? "" : "1",
							},
						]),
			AddedInstance: () => {
				if (selected === undefined || (!selected.component && selected.master === null)) {
					return $.model
				}
				const fresh = `${selected.id}-i${canvas?.seq ?? 0}`
				return edit(instanced(layers, selected, fresh)).evolve({ selected: fresh })
			},
			WentToComponent: () => {
				const component = layers.find((each) => each.id === selected?.master && !each.deleted)
				return component === undefined
					? $.model
					: $.evolve({
							selected: component.id,
							page: pageOf(layers, component) ?? $.model.page,
						})
			},
			Detached: () =>
				selected === undefined || selected.master === null
					? $.model
					: edit(detached(layers, selected, `${selected.id}-d${canvas?.seq ?? 0}-`)),
			PickedFont: ({ name, type, uri }) => {
				const kind = fontKindOf(name, type)
				return kind === undefined
					? $.evolve({ error: "A font is a .woff2, .woff, .ttf or .otf file." })
					: $.evolve({ error: null }).run(
							storedAs($.props.id, { name, type: kind, uri }, (file, reason) =>
								DesignPageMessage.StoredFont({ family: familyOf(name), file, reason }),
							),
						)
			},
			StoredFont: ({ family, file, reason }) =>
				file === null
					? $.evolve({ error: reason ?? "That font could not be stored." })
					: edit([{ _tag: "SetFont", family, file: `/api/files/${file}` }]),
			RemovedFont: ({ family }) => edit([{ _tag: "SetFont", family, file: null }]),
			PickedFill: ({ name, type, uri }) => {
				if (selected === undefined) {
					return $.model
				}
				const layer = selected.id
				return type.startsWith("image/")
					? $.evolve({ error: null }).run(
							storedAs($.props.id, { name, type, uri }, (file, reason) =>
								DesignPageMessage.StoredFill({ layer, file, reason }),
							),
						)
					: $.evolve({ error: "Only a picture can fill a layer." })
			},
			StoredFill: ({ layer, file, reason }) =>
				file === null
					? $.evolve({ error: reason ?? "That picture could not be stored." })
					: edit(
							[
								["background-image", `url("/api/files/${file}")`],
								["background-size", "cover"],
								["background-position", "center"],
								["background-repeat", "no-repeat"],
							].map(([prop = "", value = ""]) => ({
								_tag: "SetStyle" as const,
								layer,
								prop,
								value,
							})),
						),
			Worded: ({ text, words }) => {
				const layer = layers.find((each) => each.id === text)
				return selected === undefined || layer === undefined
					? $.model
					: edit(worded(selected, layer, words))
			},
			Restyled: ({ styles }) =>
				selected === undefined || styles.length === 0
					? $.model
					: edit(
							styles.map(([prop, value]) => ({
								_tag: "SetStyle" as const,
								layer: selected.id,
								prop,
								value: value === "" ? null : value,
							})),
						),
			// a refused color is no longer shown
			Edited: ({ reason }) =>
				$.evolve(reason === null ? { error: null } : { error: reason, tint: null, sizing: null }),
		})
	},
	head: ({ queries }) => [
		Head.title(Option.getOrUndefined(AsyncResult.value(queries.file))?.doc.title ?? "Design"),
	],
	view: (h, model) => {
		const file = readFile(h.queries)
		const canvas = readCanvas(h.queries)
		const pages = [...(canvas?.pages ?? [])].sort(byPlace)
		const tint = model.tint
		// the color being dragged is drawn as if the layer held it
		const sizing = model.sizing
		// what the others are dragging is drawn as they drag it, and this page's own drag over that
		const theirs = model.points.flatMap((point) =>
			point.gesture === undefined || point.gesture === null ? [] : [point.gesture],
		)
		const layers = (canvas?.layers ?? [])
			.map(
				gesturedBy([
					...theirs,
					...(model.gesture === null ? [] : [model.gesture]),
					...model.carried,
				]),
			)
			.map(sizedBy(sizing))
			.map((layer) =>
				tint !== null && layer.id === tint.layer && shared(layer, tint.props) === tint.was
					? {
							...layer,
							styles: {
								...layer.styles,
								...Object.fromEntries(tint.props.map((prop) => [prop, tint.value])),
							},
						}
					: layer,
			)
		const page = pages.find((each) => each.id === model.page) ?? pages[0]
		const { tops, inside } = arranged(layers, page?.id)
		// what the canvas draws: each instance filled with its component's layers
		const drawnAll = drawn(layers)
		const stage = arranged(drawnAll, page?.id)
		// where the last link followed went, while it is still a frame on a page; else the page's own
		const followed =
			model.trail.length === 0 ? undefined : linkTarget(layers, model.trail.at(-1) ?? "")
		const presentingFrame =
			model.presenting === null ? undefined : (followed ?? tops[model.presenting])
		const selected = layers.find((layer) => layer.id === model.selected)
		const locked = file?.archived === true
		const also = new Set(alsoOf(model))
		// the others who have this design open, by name; this person's own tabs are not others
		const mine = meOf(h.queries.me)?.email
		const nameOf = (email: string) =>
			peopleOf(h.queries.people).find((person) => person.email === email)?.name ?? email
		// who made a version: a person by name, a bot by its app's name
		const bots = Option.getOrElse(AsyncResult.value(h.queries.bots), () => [])
		const byOf = (by: string) => bots.find((bot) => bot.id === by)?.client ?? nameOf(by)
		const others = model.here
			.filter((email) => email !== mine)
			.map((email) => ({ id: email, name: nameOf(email) }))
		const versions = Option.getOrElse(
			AsyncResult.value(h.queries.versions),
			(): ReadonlyArray<CanvasVersion> => [],
		)

		// a row's own switches: shown while it is pointed at, and always when they are on
		// the open comments on layers, with the layer each is about while it is still there
		const thread = Option.getOrElse(AsyncResult.value(h.queries.thread), () => [])
		const commented = thread.flatMap((message) => {
			if (
				message.parent !== null ||
				message.archived ||
				message.resolved ||
				message.spot === null
			) {
				return []
			}
			const layer = layers.find((each) => each.id === message.spot?.item && !each.deleted)
			return [
				{ id: message.id, layer, place: layer === undefined ? Infinity : layers.indexOf(layer) },
			]
		})
		// the frame a layer links to, while it is one on a page
		const linkedTo = (layer: Layer) =>
			layer.link === null ? undefined : linkTarget(layers, layer.link)
		const talkedOf = (layer: Layer) => commented.filter((each) => each.layer === layer).length
		// the layers talked about, each with its first open comment: their pins on the canvas
		const talked = layers.flatMap((layer) => {
			const said = commented.filter((each) => each.layer === layer)
			return said[0] === undefined
				? []
				: [{ layer: layer.id, comment: said[0].id, count: said.length, label: labelOf(layer) }]
		})
		const flagButton = (layer: Layer, slot: "hidden" | "locked") =>
			h.button
				.attrs({
					type: "button",
					"aria-label": `${slot === "hidden" ? (layer.hidden ? "Show" : "Hide") : layer.locked ? "Unlock" : "Lock"} ${labelOf(layer)}`,
					"aria-pressed": layer[slot] ? "true" : "false",
					disabled: locked ? "" : undefined,
					...sx(styles.flag, layer[slot] && styles.flagOn),
				})
				.on("click", DesignPageMessage.ToggledFlag({ layer: layer.id, slot }))
				.children(FrameIcon(h, slot === "hidden" ? (layer.hidden ? "eyeOff" : "eye") : "lock", 13))
		const rows = (layer: Layer, depth: number): ReadonlyArray<View.Content<Message>> => [
			h.li.key(layer.id).children(
				h.div.attrs(sx(styles.rowLine, stylex.defaultMarker())).children(
					model.renaming === layer.id
						? Input(h, { style: styles.rename })
								.key(`rename:${layer.id}`)
								.attrs({ "aria-label": "Layer name", maxlength: "200" })
								.value(layer.name)
								.onMount(FocusName())
								.on("change", ({ value }) =>
									DesignPageMessage.RenamedLayer({ layer: layer.id, name: value }),
								)
								.on("keydown", ({ key }) =>
									key === "Escape"
										? DesignPageMessage.RenamingLayer({ layer: null })
										: DesignPageMessage.Pointed(),
								)
						: h.button
								.attrs({
									type: "button",
									"aria-pressed": layer.id === model.selected ? "true" : "false",
									"data-row": layer.id,
									"data-kind": layer.kind,
									...sx(
										styles.row,
										depth > 0 && styles.inner,
										(layer.id === model.selected || also.has(layer.id)) && styles.current,
										layer.hidden && styles.faded,
									),
								})
								.on("click", ({ shift }) =>
									DesignPageMessage.PickedLayer({ layer: layer.id, shift }),
								)
								.on("dblclick", DesignPageMessage.RenamingLayer({ layer: layer.id }))
								// as a file is renamed: F2 on its row
								.on("keydown", ({ key }) =>
									key === "F2"
										? DesignPageMessage.RenamingLayer({ layer: layer.id })
										: DesignPageMessage.Pointed(),
								)
								.children(
									FrameIcon(
										h,
										layer.component
											? "component"
											: layer.master === null
												? ICON_OF[layer.kind]
												: "instance",
									),
									h.span.attrs(sx(side.name)).children(labelOf(layer)),
									linkedTo(layer) !== undefined &&
										h.span
											.attrs({
												role: "img",
												"aria-label": `Links to ${labelOf(linkedTo(layer) ?? layer)}`,
												title: `Links to ${labelOf(linkedTo(layer) ?? layer)}`,
												...sx(styles.linked),
											})
											.children(FrameIcon(h, "link", 13)),
									talkedOf(layer) > 0 &&
										h.span
											.attrs({
												"aria-label": `${talkedOf(layer)} open ${talkedOf(layer) === 1 ? "comment" : "comments"}`,
												...sx(styles.talked),
											})
											.children(String(talkedOf(layer))),
								),
					flagButton(layer, "locked"),
					flagButton(layer, "hidden"),
				),
				layer.kind === "frame" &&
					inside(layer.id).length > 0 &&
					h.ul.attrs(sx(side.list, styles.inner)).children(
						// the front layer first, as a stack is read
						inside(layer.id)
							.toReversed()
							.flatMap((each) => rows(each, depth + 1)),
					),
			),
		]

		const add = (kind: typeof Kind.Type, label: string, icon: FrameIconName, letter: string) =>
			Button(h, { size: "sm", emphasis: "ghost", iconOnly: true })
				.attrs({ "aria-label": label, title: `${label}  ${letter}` })
				.on("click", DesignPageMessage.ClickedAdd({ kind }))
				.children(FrameIcon(h, icon))

		return Page(
			h,
			{
				trail: [{ label: "Designs", href: designsHref() }, { label: file?.title ?? "Design" }],
				actions: [
					others.length > 0 &&
						h.div.attrs({ role: "group", "aria-label": "Also here", ...sx(styles.here) }).children(
							others.map((who) =>
								h.span
									.key(who.id)
									.attrs({ title: who.name })
									.children(Avatar(h, who, 20)),
							),
						),
					// the tools, as icons named by what they add, each with its letter
					!locked &&
						h.div.attrs({ role: "toolbar", "aria-label": "Tools", ...sx(styles.tools) }).children(
							page !== undefined && add("frame", "Add frame", "panel", "F"),
							selected !== undefined && add("text", "Add text", "type", "T"),
							selected !== undefined && add("box", "Add rectangle", "square", "R"),
							selected !== undefined && add("ellipse", "Add ellipse", "circle", "O"),
							page !== undefined &&
								Button(h, { size: "sm", emphasis: "ghost", iconOnly: true })
									.attrs({
										"aria-label": "Pen",
										title: "Pen  P",
										"aria-pressed": model.pen === null ? "false" : "true",
									})
									.on("click", DesignPageMessage.ToggledPen())
									.children(FrameIcon(h, "pencil")),
							selected !== undefined &&
								h.label
									.attrs({
										title: "Add a picture",
										...sx(
											...buttonStyle({ size: "sm", emphasis: "ghost", iconOnly: true }),
											styles.picker,
										),
									})
									.children(
										h.input
											.key("image")
											.attrs({
												type: "file",
												accept: "image/*",
												"aria-label": "Add a picture",
												...sx(visuallyHidden),
											})
											.value("")
											.on("change", ({ files }) => {
												const [file] = files
												return file === undefined
													? undefined
													: DesignPageMessage.PickedImage({
															name: file.name,
															type: file.type,
															uri: URL.createObjectURL(file),
														})
											}),
										FrameIcon(h, "image"),
									),
						),
					tops.length > 0 &&
						Button(h, { size: "sm", emphasis: "ghost" })
							.attrs({ title: "Show the frames of this page one at a time" })
							.on("click", DesignPageMessage.ClickedPresent())
							.children("Present"),
					Button(h, { size: "sm", emphasis: "ghost" })
						.attrs({ "aria-pressed": model.commenting ? "true" : "false" })
						.on("click", DesignPageMessage.ClickedComments())
						.children(commented.length > 0 ? `Comments ${commented.length}` : "Comments"),
					// what is done to the selected layer: copied, put forward or back, saved as a picture
					selected !== undefined &&
						Menu(h, {
							key: "layer-actions",
							props: {
								label: "Layer actions",
								emphasis: "ghost",
								size: "sm",
								align: "end",
								entries: [
									...(locked
										? []
										: [
												{
													_tag: "Item" as const,
													value: "duplicate",
													label: "Duplicate",
													shortcut: "mod+d",
												},
												{
													_tag: "Item" as const,
													value: "forward",
													label: "Bring forward",
													shortcut: "]",
												},
												{ _tag: "Item" as const, value: "back", label: "Send back", shortcut: "[" },
												{ _tag: "Separator" as const },
											]),
									{
										_tag: "Item" as const,
										value: "png",
										label: "Save as PNG",
										disabled: model.box === null,
									},
									{
										_tag: "Item" as const,
										value: "svg",
										label: "Save as SVG",
										disabled: model.box === null,
									},
									{
										_tag: "Item" as const,
										value: "html",
										label: "Save as HTML",
										disabled: model.box === null,
									},
								],
							},
							onEmit: only({
								RequestedPick: ({ value }) =>
									value === "duplicate"
										? DesignPageMessage.ClickedDuplicate()
										: value === "forward" || value === "back"
											? DesignPageMessage.ClickedOrder({ direction: value === "forward" ? 1 : -1 })
											: DesignPageMessage.ClickedExport({
													as: value === "svg" || value === "html" ? value : "png",
												}),
							}),
						}),
					selected !== undefined &&
						CopyButton(h, {
							key: `copy:${selected.id}`,
							props: {
								value: layerHtml(engineCanvas(canvas), selected.id, true),
								label: "Copy HTML",
							},
						}),
				],
			},
			h.div.attrs(sx(styles.root)).children(
				presentingFrame !== undefined &&
					Present(h, {
						title: file?.title ?? "the design",
						frame: { id: presentingFrame.id, label: labelOf(presentingFrame) },
						at: followed === undefined ? (model.presenting ?? 0) : null,
						count: tops.length,
						html: layerHtml(engineCanvas(canvas), presentingFrame.id, true),
						faces: fontFaces(engineCanvas(canvas)),
						to: {
							stepped: (by) => DesignPageMessage.SteppedPresent({ by }),
							closed: () => DesignPageMessage.ClosedPresent(),
							pressed: (key) => DesignPageMessage.PressedPresentKey({ key }),
							followed: (frame) => DesignPageMessage.FollowedLink({ frame }),
						},
					}),
				h.aside.attrs({ "aria-label": "Pages and layers", ...sx(styles.side) }).children(
					h.section.attrs({ "aria-label": "Pages" }).children(
						h.div
							.attrs(sx(styles.headed))
							.children(
								h.h2.attrs(sx(side.heading)).children("Pages"),
								!locked &&
									Button(h, { size: "sm", emphasis: "ghost", iconOnly: true })
										.attrs({ "aria-label": "Add a page" })
										.on("click", DesignPageMessage.ClickedAddPage())
										.children(FrameIcon(h, "plus")),
							),
						h.ul.attrs(sx(side.list)).children(
							pages.map((each) =>
								h.li.key(each.id).children(
									h.button
										.attrs({
											type: "button",
											"aria-current": each.id === page?.id ? "page" : undefined,
											...sx(styles.row, each.id === page?.id && styles.current),
										})
										.on("click", DesignPageMessage.PickedPage({ page: each.id }))
										.children(h.span.attrs(sx(side.name)).children(each.name)),
								),
							),
						),
					),
					h.section.attrs({ "aria-label": "Layers" }).children(
						h.h2.attrs(sx(side.heading)).children("Layers"),
						tops.length === 0
							? h.p.attrs(sx(styles.none)).children("No layers on this page.")
							: h.ul
									.attrs(sx(side.list))
									.onMount(treeDrag((drop) => DesignPageMessage.DroppedLayer(drop)))
									.children(tops.toReversed().flatMap((layer) => rows(layer, 0))),
					),
					versions.length > 1 &&
						h.section.attrs({ "aria-label": "Versions", ...sx(styles.versions) }).children(
							h.h2.attrs(sx(side.heading)).children("Versions"),
							h.ul.attrs(sx(side.list)).children(
								versions.slice(0, SHOWN_VERSIONS).map((version) =>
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
													h.span.attrs(sx(side.name)).children(shortWhen(version.at)),
													h.span.attrs(sx(side.name, side.rowBy)).children(byOf(version.by)),
												),
											version.shown
												? h.span.attrs(sx(side.rowEnd)).children("Shown")
												: !locked &&
														Button(h, { size: "sm", emphasis: "ghost" })
															.attrs({
																"aria-label": `Bring back the version of ${shortWhen(version.at)}`,
															})
															.on("click", DesignPageMessage.ClickedVersion({ mark: version.mark }))
															.children("Bring back"),
										),
								),
							),
						),
					AgentEdits(h, {
						key: `agent-edits:${h.props.id}`,
						props: { id: h.props.id, locked },
					}),
				),
				Stage(
					h,
					{
						camera: model.camera,
						tops: stage.tops,
						inside: stage.inside,
						selected: model.selected,
						typing: model.typing,
						drop: model.drop,
						html: selected === undefined ? null : layerHtml(engineCanvas(canvas), selected.id),
						pointers: model.points.flatMap((point) =>
							point.page === page?.id && point.x !== null && point.y !== null
								? [
										{
											key: `${point.from}:${point.tab}`,
											name: nameOf(point.from),
											color: personColor(point.from),
											x: (point.x - model.camera.x) * model.camera.zoom,
											y: (point.y - model.camera.y) * model.camera.zoom,
										},
									]
								: [],
						),
						also,
						theirs: new Map(
							model.points.flatMap((point): ReadonlyArray<readonly [string, string]> =>
								point.layer === null ? [] : [[point.layer, personColor(point.from)]],
							),
						),
						handles:
							selected === undefined || selected.locked || locked || model.typing !== null
								? null
								: model.box,
						talked,
						pins: model.pins,
						tokens: tokensOf(canvas),
						fonts: fontsOf(canvas),
						pen: model.pen === null ? null : penShown(model.pen, model.camera),
						marquee: model.marquee,
						guides: model.guides,
						measures: model.measures,
						points: pointsShown(model, layers),
						to: (message) => message,
					},
					model.error !== null &&
						h.div
							.attrs(sx(styles.notice))
							.children(InlineNotice(h, { tone: "danger", text: model.error })),
					canvas !== undefined &&
						tops.length === 0 &&
						h.div.attrs(sx(styles.empty)).children(
							h.p.children("Nothing on this page yet."),
							!locked &&
								Button(h, { size: "sm" })
									.on("click", DesignPageMessage.ClickedAdd({ kind: "frame" }))
									.children("Add a frame"),
						),
					h.div.attrs({ role: "group", "aria-label": "Zoom", ...sx(styles.zoom) }).children(
						Button(h, { size: "sm", emphasis: "ghost", iconOnly: true })
							.attrs({ "aria-label": "Zoom out" })
							.on("click", DesignPageMessage.ClickedZoom({ direction: -1 }))
							.children(FrameIcon(h, "minus")),
						h.button
							.attrs({
								type: "button",
								"aria-label": "Reset the view",
								...sx(styles.row, styles.zoomLabel),
							})
							.on("click", DesignPageMessage.ClickedZoom({ direction: 0 }))
							.children(zoomLabel(model.camera.zoom)),
						Button(h, { size: "sm", emphasis: "ghost", iconOnly: true })
							.attrs({ "aria-label": "Zoom in" })
							.on("click", DesignPageMessage.ClickedZoom({ direction: 1 }))
							.children(FrameIcon(h, "plus")),
						Button(h, { size: "sm", emphasis: "ghost" })
							.attrs({
								title:
									selected === undefined
										? "Show everything on this page"
										: "Show the selected layer",
							})
							.on("click", DesignPageMessage.ClickedFit())
							.children("Fit"),
					),
				),
				model.commenting
					? h.aside.attrs({ "aria-label": "Comments", ...sx(styles.comments) }).children(
							ThreadPanel(h, {
								key: `comments:${h.props.id}`,
								props: {
									homeType: "doc",
									home: h.props.id,
									archived: locked,
									heading: "Comments",
									spot:
										selected === undefined
											? null
											: {
													quote: labelOf(selected).slice(0, 500),
													at: Math.max(0, layers.indexOf(selected)),
													item: selected.id,
												},
									gone: commented.flatMap(({ id, layer }) => (layer === undefined ? [id] : [])),
									order: commented.toSorted((a, b) => a.place - b.place).map((each) => each.id),
									open: model.comment,
								},
								onEmit: (event) =>
									event._tag === "OpenedSpot"
										? DesignPageMessage.OpenedComment({ id: event.id })
										: event._tag === "CanceledSpot"
											? DesignPageMessage.CanceledComment()
											: undefined,
							}),
						)
					: Inspector(h, {
							picked: 1 + alsoOf(model).length,
							// an instance shows the styles it is drawn with: its component's under its own
							layer: drawnAll.find((each) => each.id === selected?.id) ?? selected,
							locked,
							picking: model.picking,
							page,
							spare: pages.length > 1,
							frames: selected === undefined ? [] : framesFor(selected, layers),
							targets: linkTargets(pages, layers),
							colors: colorsIn(layers),
							tokens: tokensOf(canvas),
							fonts: fontsOf(canvas),
							textStyles: textStylesOf(canvas),
							parent:
								selected?.parent === null || selected === undefined
									? undefined
									: layers.find((each) => each.id === selected.parent),
							component: layers.find((each) => each.id === selected?.master && !each.deleted),
							texts: textsOf(layers, selected?.master ?? ""),
							computed: model.computed,
							drawn:
								model.box === null
									? null
									: {
											width: model.box.width / model.camera.zoom,
											height: model.box.height / model.camera.zoom,
										},
							to: {
								tokenSet: (name, value) => DesignPageMessage.SetToken({ name, value }),
								tokenAdded: () => DesignPageMessage.AddedToken(),
								textStyleUsed: (style) => DesignPageMessage.UsedTextStyle({ style }),
								textStyleSet: (name, value) => DesignPageMessage.SetTextStyle({ name, value }),
								textStyleAdded: () => DesignPageMessage.AddedTextStyle(),
								textStyleMade: () => DesignPageMessage.MadeTextStyle(),
								componentToggled: () => DesignPageMessage.ToggledComponent(),
								instanceAdded: () => DesignPageMessage.AddedInstance(),
								wentToComponent: () => DesignPageMessage.WentToComponent(),
								detached: () => DesignPageMessage.Detached(),
								worded: (text, words) => DesignPageMessage.Worded({ text, words }),
								fontPicked: (picked) => DesignPageMessage.PickedFont(picked),
								fillPicked: (picked) => DesignPageMessage.PickedFill(picked),
								fontRemoved: (family) => DesignPageMessage.RemovedFont({ family }),
								aligned: (how) => DesignPageMessage.Aligned({ how }),
								stroked: (width) => DesignPageMessage.Stroked({ width }),
								moved: (frame) => DesignPageMessage.MovedInto({ frame }),
								linked: (frame) => DesignPageMessage.Linked({ frame }),
								pageNamed: (name) => DesignPageMessage.NamedPage({ name }),
								pageRemoved: () => DesignPageMessage.RemovedPage(),
								screened: (width, height) => DesignPageMessage.Screened({ width, height }),
								picking: (prop) => DesignPageMessage.TogglePicker({ prop }),
								tinted: (props, value, live) =>
									DesignPageMessage.Tinted({ props: [...props], value, live }),
								named: (name) => DesignPageMessage.Named({ name }),
								wrote: (content) => DesignPageMessage.Wrote({ content }),
								styled: (props, value) => DesignPageMessage.Styled({ props: [...props], value }),
								restyled: (styles) => DesignPageMessage.Restyled({ styles: [...styles] }),
							},
						}),
			),
		)
	},
})
