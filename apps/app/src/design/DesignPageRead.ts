import { DARK, valueIn } from "@kira/board/TokenKinds"
import { lookingOf } from "../Looking.ts"
import { NOT_A_COLOUR } from "@kira/board/ColourText"
import { shifted } from "./Constraints.ts"
import type { CanvasChange, CanvasEdited, CanvasVersion, TextStyleValue } from "@kira/board/Designs"
import { LayerTold } from "@kira/board/Designs"
import { fromHtml, readStyles } from "@kira/board/CanvasHtml"
import { controlLook, controlText, FIRST_CONTROLS } from "@kira/board/Control"
import type { ControlTag } from "@kira/board/Control"
import { FIRST_SHADER, shaderText } from "@kira/board/Shader"
import type { Doc } from "@kira/board/Docs"
import { Command } from "effect/ui"
import { Option, Schema } from "effect"
import type { AsyncResult } from "effect/reactivity"
import { AttachFiles, failureText } from "../Kira.ts"
import type { PictureCopied } from "../Kira.ts"
import { designsHref, docHref, issueHref, projectHref, rowHref } from "../routes.ts"
import { issueKey } from "../Issue.ts"
import type { Camera } from "../ui/uicontext/components/canvas/Camera.ts"
import { arranged } from "./Stage.ts"
import type { Box, Layer } from "./StageTypes.ts"
import { labelOf } from "./LayerLabels.ts"
import { stillOpen } from "../StillOpen.ts"

// What a design's page starts new layers from and reads out of the file and its canvas: all
// plain functions of what they are given.

export type Change = typeof CanvasChange.Type
/** A style set on a layer, or taken off it. */
type StyleChange = Extract<Change, { readonly _tag: "SetStyle" }>

/** What of a layer says whether it holds others. */
type Held = Pick<Layer, "id" | "kind" | "parent" | "styles" | "deleted" | "master" | "locked">

/**
 * The frame a new layer goes in. A selected frame takes it when it is one that holds layers:
 * it stands on a page by itself, lays out what is in it, or has something in it already. A
 * shape is a frame too, but a bare one: what is added with it selected goes beside it, into
 * the frame the shape is in, as it does beside a text.
 */
export const holderFor = (
	layers: ReadonlyArray<Held>,
	selected: Held | undefined,
): string | undefined => {
	if (selected === undefined) {
		return undefined
	}
	const holds =
		selected.kind === "frame" &&
		selected.master === null &&
		(selected.parent === null ||
			(selected.styles["display"] ?? "") !== "" ||
			layers.some((each) => each.parent === selected.id && !each.deleted))
	const frame = holds ? selected : layers.find((each) => each.id === selected.parent)
	return frame?.locked || frame?.deleted ? undefined : frame?.id
}

/** What a person is told when what they paste is not a frame and no frame is there to take it. */
/** What an empty page says of what comes from elsewhere: HTML and pictures paste, pictures drop. */
export const EMPTY_PASTE = "Paste HTML or a picture, or drop a picture here."

/** What is said when an edit is one a part of an instance does not take. */
export const DETACH_TO_REARRANGE = "Detach to rearrange."

/** What is said when an edit needs the component's base and a variant is being edited. */
export const LEAVE_VARIANT_EDITING = "Leave variant editing to add or move layers."

/** What a phone says over a design with something on it: it is for looking at there. */
export const PHONE_LOOKS =
	"A phone shows a design, presents it and comments on it. Change it on a wider screen."

export const NO_FRAME = "Add a frame first, then paste into it."

/**
 * Whether a page itself takes this paste: every layer it would put straight on the page is a
 * frame. Read as the board reads it. What cannot be read, or holds nothing, is left to the board
 * to answer, so this says no only to what the board would refuse for not being a frame.
 */
export const pageTakes = (html: string): boolean => {
	const read = fromHtml(html)
	return typeof read === "string" || read.layers.every((layer) => layer.kind === "frame")
}

/** The room a frame starts with: what is put in it sits off its edges, and apart. */
const ROOM = {
	"row-gap": "8px",
	"column-gap": "8px",
	"padding-top": "16px",
	"padding-right": "16px",
	"padding-bottom": "16px",
	"padding-left": "16px",
}

/**
 * A new top frame: a phone's screen, laid out as a column, so what is put in it stacks, with the
 * room every frame starts with: words put in it are not flush to its edge.
 */
export const SCREEN = {
	width: "390px",
	"min-height": "844px",
	display: "flex",
	"flex-direction": "column",
	...ROOM,
	"background-color": "#ffffff",
	color: "#111111",
	"font-family": "Inter, system-ui, sans-serif",
	"box-sizing": "border-box",
	"overflow-x": "hidden",
	"overflow-y": "hidden",
}

/** What a new control starts as: its first settings in its first look, and as wide as a form's field. */
const control = (tag: ControlTag) => ({
	kind: "control" as const,
	name: FIRST_CONTROLS[tag].name,
	content: controlText(FIRST_CONTROLS[tag].control),
	styles: {
		...Object.fromEntries(readStyles(controlLook(tag)).styles),
		"flex-shrink": "0",
		"box-sizing": "border-box",
		...(FIELDS.has(tag) ? { width: "240px" } : {}),
		...(tag === "Area" ? { height: "80px" } : {}),
	},
})
const FIELDS: ReadonlySet<ControlTag> = new Set(["Field", "Area", "Select", "Range"])
const FIRST = {
	Field: control("Field"),
	Area: control("Area"),
	Check: control("Check"),
	Radio: control("Radio"),
	Switch: control("Switch"),
	Select: control("Select"),
	Range: control("Range"),
} satisfies Record<ControlTag, ReturnType<typeof control>>

/** What each kind starts as inside a frame. */
export const STARTS = {
	frame: {
		kind: "frame",
		name: "Frame",
		content: "",
		styles: {
			display: "flex",
			"flex-direction": "column",
			...ROOM,
			// it hugs what it holds, as a button holds its words; empty, its padding shows it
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
	shader: {
		kind: "shader",
		name: "Shader",
		content: shaderText(FIRST_SHADER),
		styles: { width: "120px", height: "120px", "flex-shrink": "0", "box-sizing": "border-box" },
	},
	...FIRST,
} as const

/**
 * The name a new frame straight on a page takes: the number after the frames there, or the next
 * one free when a frame already has it.
 */
export const frameName = (tops: ReadonlyArray<{ readonly name: string }>): string => {
	const taken = new Set(tops.map((each) => each.name))
	// of these, at most tops.length are taken
	const names = Array.from({ length: tops.length + 1 }, (_, at) => `Frame ${tops.length + 1 + at}`)
	return names.find((name) => !taken.has(name)) ?? `Frame ${tops.length + 1}`
}

/**
 * The name of the frame made around a shape put on empty canvas: Frame, then Frame 2 and on, the
 * first no frame on the page has. The shape in it keeps its own name, so the two are not alike.
 */
export const wrapperName = (tops: ReadonlyArray<{ readonly name: string }>): string => {
	const taken = new Set(tops.map((each) => each.name))
	const free = Array.from({ length: tops.length + 1 }, (_, at) =>
		at === 0 ? "Frame" : `Frame ${at + 1}`,
	)
	return free.find((name) => !taken.has(name)) ?? `Frame ${tops.length + 1}`
}

const asRead = Schema.decodeUnknownOption(LayerTold)

/** What these changes set a layer they add to, beside what it is added with. */
const setOn = (changes: ReadonlyArray<Change>, layer: string) =>
	Object.fromEntries(
		changes.flatMap((change): ReadonlyArray<readonly [string, boolean | string | null]> =>
			change._tag !== "SetLayer" || change.layer !== layer
				? []
				: change.slot === "hidden"
					? [[change.slot, change.value !== ""]]
					: change.slot === "master" ||
						  change.slot === "textStyle" ||
						  change.slot === "link" ||
						  change.slot === "guides" ||
						  change.slot === "exportSettings"
						? [[change.slot, change.value === "" ? null : change.value]]
						: [],
		),
	)

/** The layers these changes add, as the canvas will read once the board has taken them. */
export const comingOf = (changes: ReadonlyArray<Change>): ReadonlyArray<Layer> =>
	changes.flatMap((change) =>
		change._tag === "AddLayer"
			? Option.toArray(
					asRead({
						id: change.layer,
						kind: change.kind,
						page: "page" in change.home ? change.home.page : null,
						parent: "parent" in change.home ? change.home.parent : null,
						place: change.place,
						name: change.name ?? "",
						content: change.content ?? "",
						runs: change.runs,
						deleted: false,
						hidden: false,
						locked: false,
						styles: change.styles ?? {},
						...setOn(changes, change.layer),
					}),
				)
			: [],
	)

/**
 * The layers as the page will hold them: those read, and those this page asked for that the
 * read does not show yet.
 */
export const withComing = (
	layers: ReadonlyArray<Layer>,
	coming: ReadonlyArray<Layer>,
): ReadonlyArray<Layer> => [
	...layers,
	...coming.filter((each) => !layers.some((layer) => layer.id === each.id)),
]

/**
 * Where a layer added by its tool goes: into the frame picked (or the one holding the layer
 * picked), else into the frame under the pointer; undefined when neither, on empty canvas, where
 * only a frame may sit, so the new layer comes in a frame of its own.
 */
export const homeFor = (
	layers: ReadonlyArray<Held>,
	selected: Held | undefined,
	over: string | null,
): string | undefined =>
	holderFor(layers, selected) ??
	holderFor(
		layers,
		layers.find((each) => each.id === over && !each.deleted),
	)

/** A length a style says in pixels; none for anything else. */
const place = (value: string | undefined): number | undefined => {
	const number = Number.parseFloat(value ?? "")
	return value?.endsWith("px") === true && Number.isFinite(number) ? number : undefined
}

/**
 * The frame on its way that a shape drawn at `at` (the stage's pixels) lands in: a top frame this
 * page asked for that the read does not show yet, so nothing drawn says what is under the pointer.
 * Its corner is said as a drawn frame's is, so a shape put in it is placed by it. SEEN (KIR-831): a
 * shape drawn the instant after a frame was taken for one drawn on empty canvas.
 */
export const comingFrameAt = (
	coming: ReadonlyArray<Layer>,
	read: ReadonlyArray<{ readonly id: string }>,
	at: { readonly x: number; readonly y: number },
	camera: { readonly x: number; readonly y: number; readonly zoom: number },
): { readonly layer: string; readonly x: number; readonly y: number } | undefined => {
	for (const each of coming) {
		if (each.kind !== "frame" || each.parent !== null || each.deleted) {
			continue
		}
		if (read.some((known) => known.id === each.id)) {
			continue
		}
		const left = place(each.styles["left"])
		const top = place(each.styles["top"])
		const width = place(each.styles["width"])
		const height = place(each.styles["height"])
		if (left === undefined || top === undefined || width === undefined || height === undefined) {
			continue
		}
		const x = (left - camera.x) * camera.zoom
		const y = (top - camera.y) * camera.zoom
		if (
			at.x >= x &&
			at.x <= x + width * camera.zoom &&
			at.y >= y &&
			at.y <= y + height * camera.zoom
		) {
			return { layer: each.id, x, y }
		}
	}
	return undefined
}

/** What a frame made around a layer added on empty canvas starts as: as wide as what it holds. */
export const AROUND = {
	display: "flex",
	"flex-direction": "column",
	...ROOM,
	width: "fit-content",
	"box-sizing": "border-box",
	"background-color": "#ffffff",
	color: "#111111",
	"font-family": "Inter, system-ui, sans-serif",
}

/** The other layers picked with the selected one: none once another is selected. */
export const alsoOf = (model: {
	readonly selected: string | null
	readonly also: { readonly with: string | null; readonly layers: ReadonlyArray<string> }
}): ReadonlyArray<string> => (model.also.with === model.selected ? model.also.layers : [])

/** The texts among the layers picked, the selected one first. */
export const textsPicked = <
	L extends { readonly id: string; readonly kind: string; readonly deleted: boolean },
>(
	model: Parameters<typeof alsoOf>[0],
	layers: ReadonlyArray<L>,
): ReadonlyArray<L> =>
	[model.selected, ...alsoOf(model)].flatMap((id) =>
		layers.filter((each) => each.id === id && each.kind === "text" && !each.deleted),
	)

/** A box on the stage, in the stage's own pixels. */
interface Drawn {
	readonly x: number
	readonly y: number
	readonly width: number
	readonly height: number
}

/** The place on the stage that stays where it is as the view zooms. */
interface Pivot {
	readonly x: number
	readonly y: number
}

/**
 * The point on the stage a step of the zoom keeps still: the middle of what is picked, or the
 * middle of the stage when nothing is, or when that middle is out of sight (zooming about it would
 * carry what is in sight away). Before the stage is measured, its corner.
 */
export const zoomPivot = (
	view: { readonly width: number; readonly height: number } | null,
	picked: ReadonlyArray<Drawn>,
): Pivot => {
	if (view === null) {
		return { x: 0, y: 0 }
	}
	const left = Math.min(...picked.map((each) => each.x))
	const top = Math.min(...picked.map((each) => each.y))
	const right = Math.max(...picked.map((each) => each.x + each.width))
	const bottom = Math.max(...picked.map((each) => each.y + each.height))
	const middle = { x: (left + right) / 2, y: (top + bottom) / 2 }
	return picked.length > 0 &&
		middle.x >= 0 &&
		middle.y >= 0 &&
		middle.x <= view.width &&
		middle.y <= view.height
		? middle
		: { x: view.width / 2, y: view.height / 2 }
}

/** The file's text styles, by name, without the deleted. */
export const motionsOf = (canvas: CanvasEdited | undefined) =>
	(canvas?.motions ?? [])
		.filter((motion) => !motion.deleted)
		.toSorted((one, other) => one.name.localeCompare(other.name))

export const textStylesOf = (canvas: CanvasEdited | undefined) =>
	(canvas?.textStyles ?? [])
		.filter((style) => !style.deleted)
		.toSorted((one, other) => (one.name < other.name ? -1 : 1))

/** The type a new text style starts with: what a text shows with nothing set. */
export const PLAIN_TYPE: typeof TextStyleValue.Type = {
	fontFamily: "system-ui, sans-serif",
	fontSize: "16px",
	fontWeight: "400",
	lineHeight: "1.5",
	letterSpacing: "0",
}

/** A text's type as a style: each part it sets, and the plain one for each it leaves alone. */
export const typeOf = (styles: Readonly<Record<string, string>>): typeof TextStyleValue.Type => ({
	fontFamily: styles["font-family"] ?? PLAIN_TYPE.fontFamily,
	fontSize: styles["font-size"] ?? PLAIN_TYPE.fontSize,
	fontWeight: styles["font-weight"] ?? PLAIN_TYPE.fontWeight,
	lineHeight: styles["line-height"] ?? PLAIN_TYPE.lineHeight,
	letterSpacing: styles["letter-spacing"] ?? PLAIN_TYPE.letterSpacing,
})

/** The frames a link may go to, page by page, named with their page when there are more pages. */
export const linkTargets = (
	pages: ReadonlyArray<{ readonly id: string; readonly name: string }>,
	layers: ReadonlyArray<Layer>,
) =>
	pages.flatMap((page) => {
		const { tops } = arranged(layers, page.id)
		return tops.map((frame) => ({
			id: frame.id,
			name: pages.length > 1 ? `${page.name} / ${labelOf(frame, tops)}` : labelOf(frame, tops),
		}))
	})

/** A frame a link may go to: one that is there, straight on a page. */
export const linkTarget = (layers: ReadonlyArray<Layer>, id: string) =>
	layers.find(
		(layer) => layer.id === id && !layer.deleted && layer.kind === "frame" && layer.parent === null,
	)

/** The frames links were followed from, up to the last one still there: where Back goes. */
export const stillThere = (
	layers: ReadonlyArray<Layer>,
	trail: ReadonlyArray<string>,
): ReadonlyArray<string> =>
	trail.slice(0, trail.findLastIndex((frame) => linkTarget(layers, frame) !== undefined) + 1)

/** How near the edge of the stage a frame brought in view may lie. */
const BROUGHT_NEAR = 48

/**
 * The camera moved so that a box on the stage is seen: left alone where it is seen whole, else with
 * the box in the middle, or from its start along a side it is longer than. The zoom stays.
 */
export const broughtIn = (
	camera: Camera,
	box: Box,
	view: { readonly width: number; readonly height: number },
): Camera => {
	const whole =
		box.x >= 0 && box.y >= 0 && box.x + box.width <= view.width && box.y + box.height <= view.height
	const shift = (start: number, length: number, room: number) =>
		(start - Math.max(BROUGHT_NEAR, (room - length) / 2)) / camera.zoom
	return whole
		? camera
		: {
				...camera,
				x: camera.x + shift(box.x, box.width, view.width),
				y: camera.y + shift(box.y, box.height, view.height),
			}
}

/** The file's tokens, by name, without the deleted. */
export const tokensOf = (canvas: CanvasEdited | undefined) =>
	(canvas?.tokens ?? [])
		.filter((token) => !token.deleted)
		.toSorted((one, other) => (one.name < other.name ? -1 : 1))

/** A draft has no saved values yet. A saved name can disappear on undo or a remote edit. */
export const ThemeMode = Schema.Union([Schema.String, Schema.Struct({ draft: Schema.String })])

export const themeModeOf = (
	canvas: CanvasEdited | undefined,
	picked: typeof ThemeMode.Type | null | undefined,
): string | null => {
	if (typeof picked !== "string") {
		return picked?.draft ?? null
	}
	return picked === DARK ||
		canvas?.tokens.some((token) => !token.deleted && valueIn(token, picked) !== undefined)
		? picked
		: null
}

/**
 * Stores a picked file as one of the design's files, then tells which file it became, or
 * why it could not be stored.
 */
export const storedAs = <A>(
	design: string,
	file: File,
	told: (file: string | null, reason: string | null) => A,
) =>
	AttachFiles.make({ homeType: "doc", home: design, files: [file] }).pipe(
		Command.match({
			onSuccess: (stored) => told(stored[0]?.id ?? null, null),
			onFailure: (failure) => told(null, failureText(failure)),
		}),
	)

/** The tools' letters, as the shortcuts list names them (Keys.ts). */
/**
 * The ways to save the layer picked as a file, as the File menu and the layer's actions offer
 * them: what each is saved as, and a PNG at its drawn size or at twice it. The inspector's Export
 * section has every format and size.
 */
export const SAVES = [
	{ value: "png-1x", label: "Save as PNG 1x", as: "png", scale: 1 },
	{ value: "png-2x", label: "Save as PNG 2x", as: "png", scale: 2 },
	{ value: "html", label: "Save as HTML", as: "html", scale: 1 },
] as const

/** What the page says once the layer's picture is on the clipboard, or why it is not. */
export const PNG_COPIED: Readonly<Record<typeof PictureCopied.Type, string>> = {
	copied: "Copied as PNG",
	unsupported: "Couldn't copy: this browser can't put a picture on the clipboard",
	refused: "Couldn't copy: the browser didn't allow the clipboard",
	undrawn: "Couldn't copy: the layer couldn't be drawn as a picture",
}

/** The save a menu's pick names, if it names one. */
export const saveOf = (value: string) => SAVES.find((each) => each.value === value)

export const TOOL_KEYS = [
	{ key: "f", kind: "frame" },
	{ key: "t", kind: "text" },
	{ key: "r", kind: "box" },
	{ key: "o", kind: "ellipse" },
	{ key: "s", kind: "shader" },
] as const

/**
 * The camera with a point of the page brought to the middle of the stage, at the same zoom,
 * when the point is out of sight; as it is when the point shows already, or before the stage
 * has said its size.
 */
export const centredOn = (
	camera: Camera,
	view: { readonly width: number; readonly height: number } | null,
	point: { readonly x: number; readonly y: number },
): Camera => {
	if (view === null) {
		return camera
	}
	const x = (point.x - camera.x) * camera.zoom
	const y = (point.y - camera.y) * camera.zoom
	return x >= 0 && x <= view.width && y >= 0 && y <= view.height
		? camera
		: {
				...camera,
				x: point.x - view.width / (2 * camera.zoom),
				y: point.y - view.height / (2 * camera.zoom),
			}
}

/** Room left on each side when a design is brought in to a page's width, in the page's pixels. */
const FIT_MARGIN = 16

/** Room kept at the foot of the stage for the zoom and the hints there, in the page's pixels. */
export const FIT_FOOT = 56

/** Room kept above a screen brought in whole, for the frame's name over it. */
export const FIT_HEAD = 32

/** Taller than this many stages, a design is a long page: brought in to its width, not whole. */
const LONG = 2

/**
 * The camera that brings what is drawn (`all`, in the stage's pixels under `camera`) in to the
 * page when it runs past it: centred side to side, its top where it starts. In to the page's width;
 * and, given the stage's `height`, whole when it is a screen (up to `LONG` stages tall), so its foot
 * is not under what stands there: a long page comes in to its width alone. As it is when it fits already.
 * Never zoomed up.
 */
export const widthFitted = (
	camera: Camera,
	all: { readonly x: number; readonly y: number; readonly width: number; readonly height?: number },
	width: number,
	height?: number,
): Camera => {
	const room = height === undefined ? undefined : height - FIT_HEAD - FIT_FOOT
	const tall = all.height === undefined ? undefined : all.height / camera.zoom
	const screen = room !== undefined && tall !== undefined && tall <= (LONG * room) / camera.zoom
	// it fits when it is clear of both edges by the margin, and a screen's foot clear of the zoom
	const across = all.x >= FIT_MARGIN && all.x + all.width <= width - FIT_MARGIN
	const down = !screen || all.y + (all.height ?? 0) <= (height ?? 0) - FIT_FOOT
	if (across && down) {
		return camera
	}
	const left = all.x / camera.zoom + camera.x
	const top = all.y / camera.zoom + camera.y
	const wide = all.width / camera.zoom
	const zoom = Math.min(
		camera.zoom,
		(width - 2 * FIT_MARGIN) / wide,
		screen && room !== undefined && tall !== undefined ? room / tall : camera.zoom,
	)
	return {
		x: left - (width - wide * zoom) / 2 / zoom,
		// a screen brought in whole starts under its name; anything else keeps its top where it is
		y: top - (down ? Math.max(all.y, FIT_MARGIN) : FIT_HEAD) / zoom,
		zoom,
	}
}

/**
 * Whether the view still owes what is drawn a framing: `waiting` for the first measure of a view
 * not moved yet; `asked` when its person just gave a frame a screen's size, moved or not; `done`.
 */
export const Framing = Schema.Literals(["waiting", "asked", "done"])
export type Framing = typeof Framing.Type

interface Framed {
	readonly camera: Camera
	readonly framing: Framing
}

/** A stage narrower than this is a phone's. */
const PHONE = 640

/** Whether the stage measured is a phone's: it looks, presents and comments, and changes nothing. */
export const onAPhone = (view: { readonly width: number } | null): boolean =>
	view !== null && view.width < PHONE

/** What a design is brought in to when it opens: all of it, or on a phone the page's first frame. */
export const openedOn = <B>(view: {
	readonly width: number
	readonly all: B | null
	readonly first?: B | null | undefined
}): B | null => (view.width < PHONE ? (view.first ?? view.all) : view.all)

/**
 * The camera once the stage has measured what is drawn. Waiting, on a view not moved yet and
 * with nothing drawn by its person, the design is brought in to the page; asked, it is brought in
 * whatever the view; after that, the camera is its person's.
 */
export const framedOnView = (
	camera: Camera,
	framing: Framing,
	all: {
		readonly x: number
		readonly y: number
		readonly width: number
		readonly height?: number
	} | null,
	view: { readonly width: number; readonly height: number },
	first: Camera,
	drawn = false,
) => {
	if (framing === "done" || all === null) {
		return { camera, framing } satisfies Framed
	}
	const untouched =
		!drawn && camera.x === first.x && camera.y === first.y && camera.zoom === first.zoom
	return {
		camera:
			framing === "asked" || untouched ? widthFitted(camera, all, view.width, view.height) : camera,
		framing: "done",
	} satisfies Framed
}

/**
 * What the header says a design file is in, then the file: its project, then what it sits
 * under (a doc or an issue), each a link. A file in neither is under Designs, the list of them.
 */
/**
 * Whether the version shown is not the newest kept: someone brought an earlier one back. What
 * was made after it is not on the canvas, and is still in the list to bring back.
 */
export const earlierShown = (
	versions: ReadonlyArray<{
		readonly mark: number
		readonly shown: boolean
		readonly undid?: boolean
	}>,
): boolean => {
	const shown = versions.find((each) => each.shown)
	// an Undo put it back: Redo is the way on, and nothing need be said
	return (
		shown !== undefined && shown.undid !== true && versions.some((each) => each.mark > shown.mark)
	)
}

export const designTrail = (file: {
	readonly title: string
	readonly project: { readonly id: string; readonly title: string } | undefined
	readonly under:
		| { readonly type: "doc" | "row"; readonly id: string; readonly title: string }
		| { readonly type: "issue"; readonly number: number; readonly title: string }
		| null
	readonly prefix: string
	/** a phone's header has room for the file's name alone: the drawer has the way back */
	readonly phone?: boolean
}): ReadonlyArray<{ readonly label: string; readonly href?: string }> => {
	if (file.phone === true) {
		return [{ label: file.title }]
	}
	const above = [
		...(file.project === undefined
			? []
			: [{ label: file.project.title, href: projectHref(file.project.id) }]),
		...(file.under === null
			? []
			: file.under.type === "issue"
				? [
						{
							label: `${issueKey(file.prefix, file.under)} ${file.under.title}`,
							href: issueHref(file.prefix, file.under),
						},
					]
				: [
						{
							label: file.under.title,
							href: file.under.type === "row" ? rowHref(file.under.id) : docHref(file.under.id),
						},
					]),
	]
	return [
		...(above.length === 0 ? [{ label: "Designs", href: designsHref() }] : above),
		{ label: file.title },
	]
}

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

/**
 * The offsets of each layer placed by them, moved by so many pixels and kept to the same edges. A
 * layer in its frame's flow, or one whose offset is in some other unit, is left where it is.
 */
export const nudged = (
	layers: ReadonlyArray<{
		readonly id: string
		readonly locked: boolean
		readonly parent: string | null
		readonly styles: Readonly<Record<string, string>>
	}>,
	by: { readonly x: number; readonly y: number },
): ReadonlyArray<StyleChange> =>
	layers.flatMap((layer) => {
		// a frame on the page itself is placed by its left and top alone
		const placed =
			layer.parent === null ||
			layer.styles.position === "absolute" ||
			layer.styles.position === "fixed"
		if (!placed || layer.locked) {
			return []
		}
		return [
			...(by.x === 0 ? [] : Object.entries(shifted(layer.styles, "x", by.x, by.x))),
			...(by.y === 0 ? [] : Object.entries(shifted(layer.styles, "y", by.y, by.y))),
		].map(([prop, value]) => ({ _tag: "SetStyle" as const, layer: layer.id, prop, value }))
	})

/** What a refused change says. */
export const REFUSED: ReadonlyMap<string, string> = new Map([
	["BadImage", "That file isn't attached to this design."],
	["BadStyle", "That value can't be used there."],
	["BadValue", "That value can't be used there."],
	["NotAColour", NOT_A_COLOUR],
	["NoMotion", "The design has no motion of that name."],
	["MotionInUse", "A layer plays that motion: take it off the layer first."],
	["NotThere", "That layer is gone."],
	["NotAFrame", "Layers go in a frame: that layer is not one."],
	["TopNotAFrame", "Only a frame sits straight on a page. Draw it inside a frame."],
	["Changed", "Someone changed that first. Try again."],
	["InsideItself", "A layer can't go inside itself, nor an instance draw itself."],
	["NotAComponent", "That frame is no longer a component. Make it one first."],
	[
		"InInstance",
		"An instance holds no layers of its own: change its component, or its own styles and words.",
	],
	["ComponentInInstance", "An instance can't be a component, nor a component an instance."],
	["HasInstances", "Instances use this component: detach them first."],
	["NotAnInstance", "Only an instance holds changes to what its component draws."],
	["NotAPart", "That layer is not drawn in this instance any more."],
	["NotAnOpening", "Layers go into an instance only in its slots."],
	["NotAProp", "The component has no such prop, or it does not take that value."],
	["BadProps", "Those prop definitions can't be used."],
])

export const readFile = (queries: {
	readonly file: AsyncResult.AsyncResult<{ readonly doc: Doc }, unknown>
}) => Option.getOrUndefined(stillOpen(queries.file))?.doc

/** Whether the design is looked at and not changed: it is archived, or its reader only looks. */
export const isLocked = (page: {
	readonly queries: Parameters<typeof readFile>[0]
	readonly reads: Parameters<typeof lookingOf>[0]["reads"]
}): boolean => readFile(page.queries)?.archived === true || lookingOf(page)

export const readCanvas = (queries: {
	readonly canvas: AsyncResult.AsyncResult<CanvasEdited, unknown>
}) => Option.getOrUndefined(stillOpen(queries.canvas))

/** The versions of a design with a label, the newest first: those a public link may stay at. */
export const labelledVersions = (versions: ReadonlyArray<CanvasVersion>) =>
	versions.flatMap(({ mark, label }) => (label === null ? [] : [{ value: String(mark), label }]))
