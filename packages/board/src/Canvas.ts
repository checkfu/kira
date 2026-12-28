// The canvas of a design file: pages of layers, changed one part at a time.
//
// A layer is one element of a page, drawn by the browser as real HTML: a frame is a box that
// holds other layers and lays them out, a text holds words, an image shows a file, a vector
// holds a drawing, a shader is filled with a moving effect (Shader.ts), a control can be typed in
// or ticked where the design is tried (Control.ts). Its kind is set when it is added and never
// changes. A layer has its place (the page or the frame it is in, and a sort key among its
// siblings), a name, its content,
// and one value for each CSS property it sets. An op changes one of those; sent again, it
// does nothing. Two people changing different properties of one layer both keep their change,
// and the last writer of one property wins.
//
// The engine refuses what would make a canvas no browser should draw: a layer inside itself,
// a layer inside something that is not a frame, a top layer that is not a frame, and a style
// that is not on the list or whose value was not checked (see `checkStyle`).
//
// A frame may be a component: a part made once and used again. An instance is a frame whose
// `master` names a component; it holds no layers of its own and is drawn as the component's,
// with its own styles over the component's and its own words for the component's texts
// (Instances.ts draws them). The engine refuses an instance that would draw itself.
//
// This file is the engine alone: plain values in, plain values out, no tables. The rules it
// keeps are tested on generated op sequences in test/Canvas.test.ts.

import {
	inAStep,
	isMotionName,
	MOTION_LIMIT,
	motionsNamed,
	sameSteps,
	STEP_LIMIT,
} from "./Motion.ts"
import type { Motion, MotionSteps } from "./Motion.ts"
import { Option, Schema } from "effect"
import {
	DARK,
	DEFAULT_MODE,
	isModeName,
	sameModes,
	tokensInMode,
	valueIn,
	valuesAfter,
} from "./TokenKinds.ts"
import { isRulerGuides } from "./RulerGuides.ts"
import { inOrder, Run, RUN_PROPS, RUNS_MOST, sameRuns } from "./Runs.ts"
import { controlIn } from "./Control.ts"
import { shaderIn } from "./Shader.ts"
import { FONT_FAMILY, sameFaces } from "./FontFile.ts"
import { notAColour } from "./ColourText.ts"
import { refusedModes, refusedValue } from "./StyleValues.ts"
import { savedExports } from "./ExportSettings.ts"
import { guidesKept } from "./LayerGuides.ts"
import { readKey, SAME_IN_ALL } from "./States.ts"
import type { FontFaces } from "./FontFile.ts"

export const KINDS = ["frame", "text", "image", "vector", "shader", "control"] as const
export type Kind = (typeof KINDS)[number]
/**
 * What a layer's kind may be when it is read: one of ours, or one a newer writer made. A reader keeps
 * the word it was given, draws what it does not know as a box that says so, and writes it back as it
 * was, so a kind added later is safe the day it is added. Only `isKind` lets one be made here.
 */
export type LayerKind = Kind | (string & {})

export const isKind = (kind: string): kind is Kind =>
	(KINDS as ReadonlyArray<string>).includes(kind)

export interface Page {
	readonly id: string
	readonly name: string
	/** a sort key among the pages */
	readonly place: string
	readonly deleted: boolean
	/** the color behind the page's layers: a CSS color or a color token; none draws the canvas's own */
	readonly background?: string | undefined
	/** the ruler guides dragged out across the page (RulerGuides.ts), as text; none draws none */
	readonly guides?: string | undefined
}

/**
 * The value an override writes to take a property away: the component's own is not drawn. CSS
 * never has an empty value, so nothing else writes one, and only an override may hold it.
 */
export const TAKEN = ""

/** What one instance changes of one layer its component draws, held by that layer's path. */
export interface PartOverride {
	/** the properties it sets, `TAKEN` taking one away */
	readonly styles?: ReadonlyMap<string, string>
	/** its words, or an image's file address */
	readonly content?: string
	/** the parts of its words drawn differently, with `content` */
	readonly runs?: ReadonlyArray<Run>
	/** kept, and not drawn */
	readonly hidden?: boolean
	/** drawn as this component instead, when the layer is an instance */
	readonly master?: string
	/** its values for its component's props, by prop id */
	readonly given?: ReadonlyMap<string, string>
}

/** The same, with what may be written: made again piece by piece. */
export type Writable<Value> = { -readonly [K in keyof Value]: Value[K] }

/**
 * One input a component accepts, named for people and agents: its kind says what the instance's
 * value does (a text's words, whether layers show, which of a set of looks, which component a
 * frame draws as, a picture's file). The instance's value is held in its `given` by the prop's
 * id, so renaming keeps every value.
 */
/** Where a component lives in code, as the JSON the door and the wire carry it. */
export const ComponentSource = Schema.Struct({ path: Schema.String, export: Schema.String })

/** What a choice's option changes of one part, as the JSON holds it: records, not maps. */
export const OptionChange = Schema.Struct({
	styles: Schema.optional(Schema.Record(Schema.String, Schema.String)),
	content: Schema.optional(Schema.String),
	runs: Schema.optional(Schema.Array(Run)),
	hidden: Schema.optional(Schema.Boolean),
	master: Schema.optional(Schema.String),
	given: Schema.optional(Schema.Record(Schema.String, Schema.String)),
})

/** One prop input, as the JSON the door and the wire carry it. */
export const PropDefJson = Schema.Union([
	Schema.TaggedStruct("Text", { id: Schema.String, name: Schema.String, layer: Schema.String }),
	Schema.TaggedStruct("Toggle", {
		id: Schema.String,
		name: Schema.String,
		layers: Schema.Array(Schema.String),
		shown: Schema.Boolean,
	}),
	Schema.TaggedStruct("Choice", {
		id: Schema.String,
		name: Schema.String,
		options: Schema.Array(
			Schema.Struct({
				id: Schema.String,
				name: Schema.String,
				parts: Schema.Record(Schema.String, OptionChange),
			}),
		),
		default: Schema.String,
	}),
	Schema.TaggedStruct("Swap", {
		id: Schema.String,
		name: Schema.String,
		layer: Schema.String,
		among: Schema.Array(Schema.String),
	}),
	Schema.TaggedStruct("Picture", { id: Schema.String, name: Schema.String, layer: Schema.String }),
])

export type PropDef = typeof PropDefJson.Type

/** An empty set of part changes: a layer holds one only while an instance changes something. */
export const noParts: ReadonlyMap<string, PartOverride> = new Map()

/** An instance's values for its component's props, while it has none. */
export const noGiven: ReadonlyMap<string, string> = new Map()

/** A component's props, while it declares none. */
const noProps: ReadonlyArray<PropDef> = []

export interface Layer {
	readonly id: string
	readonly kind: LayerKind
	/** the page a top layer is on; null for a layer inside a frame, which is on its frame's page */
	readonly page: string | null
	/** the frame it is in; null for a top layer */
	readonly parent: string | null
	/** a sort key among its siblings */
	readonly place: string
	readonly name: string
	/** a text's words, an image's file address, a vector's drawing, a shader's or a control's settings; "" for a frame */
	readonly content: string
	/** the parts of a text's words drawn differently from the rest (Runs.ts); left out, none are */
	readonly runs?: ReadonlyArray<Run> | undefined
	/** a deleted layer stays, marked, and what is inside it is not shown */
	readonly deleted: boolean
	/** a hidden layer is kept but not drawn, with what is in it */
	readonly hidden: boolean
	/** a locked layer is not picked or moved on the canvas: only from the list of layers */
	readonly locked: boolean
	/** a frame made to be used again: instances of it may be put anywhere */
	readonly component: boolean
	/** a frame inside a component that instances may hold their own layers in: a slot */
	readonly opening: boolean
	/** a frame the page made of its own about what was added on empty canvas: carried with what it holds */
	readonly around: boolean
	/** for an instance, the component it is drawn as; null for every other layer */
	readonly master: string | null
	/** for an instance, what it changes of each layer its component draws, by that layer's path */
	readonly parts: ReadonlyMap<string, PartOverride>
	/** for an instance, its values for its component's props, by prop id */
	readonly given: ReadonlyMap<string, string>
	/** for a component, the inputs its instances may set */
	readonly props: ReadonlyArray<PropDef>
	/** for a component, where it lives in code: the file and the exported name */
	readonly source: typeof ComponentSource.Type | null
	/** one value per CSS property, longhand only */
	readonly styles: ReadonlyMap<string, string>
	/** a text's text style, by name: its five longhands are written through into `styles` */
	readonly textStyle: string | null
	/** where a click on it goes when the design is presented: a frame straight on a page, or null */
	readonly link: string | null
	/** a frame's layout guides as the text LayerGuides.ts reads, or null: drawn over it, never exported */
	readonly guides: string | null
	readonly exportSettings?: string | null | undefined
}

/**
 * A value the whole file shares, by name: a color, a size, a font. A layer's style names it as
 * `var(--name)`, so changing the token changes every layer using it. A deleted one stays,
 * marked, so every screen is told it went.
 */
export interface Token {
	readonly name: string
	readonly value: string
	readonly dark?: string | undefined
	/** its values in the design's other modes, by the mode's name (TokenKinds.ts) */
	readonly modes?: Readonly<Record<string, string>> | undefined
	/** what it is for, in words; left out when nothing is said */
	readonly description?: string | undefined
	readonly deleted: boolean
}

/** What a text style sets: one value for each of the five type longhands. */
export interface TextStyleValue {
	readonly fontFamily: string
	readonly fontSize: string
	readonly fontWeight: string
	readonly lineHeight: string
	readonly letterSpacing: string
}

/** Each part of a text style, and the longhand it writes. */
export const TEXT_STYLE_PROPS = {
	fontFamily: "font-family",
	fontSize: "font-size",
	fontWeight: "font-weight",
	lineHeight: "line-height",
	letterSpacing: "letter-spacing",
} as const satisfies Record<keyof TextStyleValue, string>

/** The parts of a text style, in order. */
export const TEXT_STYLE_PARTS: ReadonlyArray<keyof TextStyleValue> = [
	"fontFamily",
	"fontSize",
	"fontWeight",
	"lineHeight",
	"letterSpacing",
]

/**
 * A named set of type a text uses, by name: changing it changes every text using it. Its values
 * are written through into each text's styles, so a page's HTML stands alone. A deleted one
 * stays, marked, as a token does.
 */
export interface TextStyle extends TextStyleValue {
	readonly name: string
	readonly deleted: boolean
}

/**
 * A font the file carries: a family name its layers use in `font-family`, drawn from a font
 * file attached to this design. A deleted one stays, marked, as a token does.
 */
export interface Font {
	readonly family: string
	/** the font file's address: /api/files/ and the id of a file attached to this design */
	readonly file: string
	/** the family's files, when they have been read: `file` is the first. None for a font of one file unread */
	readonly faces?: FontFaces | undefined
	readonly deleted: boolean
}

export interface Canvas {
	readonly pages: ReadonlyMap<string, Page>
	readonly layers: ReadonlyMap<string, Layer>
	readonly tokens: ReadonlyMap<string, Token>
	/** by family */
	readonly fonts: ReadonlyMap<string, Font>
	/** by name */
	readonly textStyles: ReadonlyMap<string, TextStyle>
	/** by name (Motion.ts) */
	readonly motions: ReadonlyMap<string, Motion>
	/** the id of every op applied */
	readonly seen: ReadonlySet<string>
}

/** The mode a layer says it is drawn in, when the design has it: a frame's in none keeps its frame's. */
export const ownMode = (canvas: Canvas, layer: Layer): string | undefined => {
	const mode = layer.kind === "frame" ? layer.styles.get("mode") : undefined
	return mode === DEFAULT_MODE ||
		mode === DARK ||
		(mode !== undefined && tokensOf(canvas).some((token) => valueIn(token, mode) !== undefined))
		? mode
		: undefined
}

/**
 * The mode a layer's tokens have their values in: the nearest frame's that says one. A top frame
 * with a dark color scheme was in dark before a frame could name its mode, and still is.
 */
export const frameMode = (canvas: Canvas, layer: Layer): string | undefined => {
	let at = layer
	while (true) {
		const mode = ownMode(canvas, at)
		if (mode !== undefined) {
			return mode
		}
		const parent = at.parent === null ? undefined : canvas.layers.get(at.parent)
		if (parent === undefined) {
			return at.styles.get("color-scheme") === DARK ? DARK : undefined
		}
		at = parent
	}
}

/** The color a layer's words are written in: its own, or the nearest one said by a frame it is in. */
export const colorAround = (canvas: Canvas, layer: Layer): string | undefined => {
	let at: Layer | undefined = layer
	while (at !== undefined) {
		const color = at.styles.get("color")
		if (color !== undefined) {
			return color
		}
		at = at.parent === null ? undefined : canvas.layers.get(at.parent)
	}
	return undefined
}

/** The CSS variables a layer inherits from its frame, including aliases in that mode. */
export const tokensFor = (canvas: Canvas, layer: Layer) =>
	tokensInMode(tokensOf(canvas), frameMode(canvas, layer))

export const empty: Canvas = {
	pages: new Map(),
	layers: new Map(),
	tokens: new Map(),
	fonts: new Map(),
	textStyles: new Map(),
	motions: new Map(),
	seen: new Set(),
}

/** Where a layer is: on a page as a top layer, or in a frame. */
export type Home =
	| { readonly page: string; readonly parent?: undefined }
	| { readonly parent: string; readonly page?: undefined }

interface Strict<Value> {
	/**
	 * A strict op is refused as Changed when the part no longer holds `before` (an undo, a
	 * server's edit); any other applies over what is there.
	 */
	readonly strict?: boolean | undefined
	readonly before?: Value | undefined
}

interface RenameMode {
	readonly _tag: "RenameMode"
	readonly from: string
	readonly to: string | null
	readonly values: Readonly<Record<string, string>>
	readonly frames: ReadonlyArray<{ readonly layer: string; readonly part?: string | undefined }>
}

export type Op =
	| (RenameMode & { readonly id: string })
	| {
			readonly id: string
			readonly _tag: "AddPage"
			readonly page: string
			readonly name: string
			readonly place: string
	  }
	| ({
			readonly id: string
			readonly _tag: "SetPage"
			readonly page: string
			readonly slot: "name" | "place" | "deleted" | "background" | "guides"
			readonly value: string
	  } & Strict<string>)
	| {
			readonly id: string
			readonly _tag: "AddLayer"
			readonly layer: string
			readonly kind: string
			readonly home: Home
			readonly place: string
			readonly name?: string | undefined
			readonly content?: string | undefined
			readonly runs?: ReadonlyArray<Run> | undefined
			readonly styles?: Readonly<Record<string, string>> | undefined
			/** a frame of its own about what was added: carried with its only child, for as long as it holds just that */
			readonly around?: boolean | undefined
	  }
	| ({
			readonly id: string
			readonly _tag: "MoveLayer"
			readonly layer: string
			readonly home: Home
			readonly place: string
	  } & Strict<{ readonly home: Home; readonly place: string }>)
	| {
			readonly id: string
			readonly _tag: "Ungroup"
			readonly layer: string
			readonly home: Home
			readonly place: string
	  }
	| ({
			readonly id: string
			readonly _tag: "SetLayer"
			readonly layer: string
			readonly slot:
				| "name"
				| "content"
				| "master"
				| "textStyle"
				| "link"
				| "guides"
				| "exportSettings"
				| "props"
				| "source"
				| FlagSlot
			readonly value: string
			/** with a text's content, the parts of it drawn differently; left out, none are any more */
			readonly runs?: ReadonlyArray<Run> | undefined
			/** with `strict`, the runs it had; left out, they are not looked at */
			readonly beforeRuns?: ReadonlyArray<Run> | undefined
	  } & Strict<string>)
	| ({
			readonly id: string
			readonly _tag: "SetStyle"
			readonly layer: string
			readonly prop: string
			/** null takes the property off */
			readonly value: string | null
	  } & Strict<string | null>)
	| ({
			readonly id: string
			readonly _tag: "SetPartStyle"
			readonly layer: string
			/** the layer of the instance's component this changes, as it is drawn: its path from the instance */
			readonly part: string
			readonly prop: string
			/** null takes the change off; `TAKEN` takes the component's own away */
			readonly value: string | null
	  } & Strict<string | null>)
	| ({
			readonly id: string
			readonly _tag: "SetGiven"
			readonly layer: string
			/** the instance whose given holds the value: "" for the layer itself, else the path
			 * of the nested instance inside its drawing */
			readonly part: string
			readonly prop: string
			/** null takes the value off, so the prop's default draws */
			readonly value: string | null
	  } & Strict<string | null>)
	| ({
			readonly id: string
			readonly _tag: "SetPartLayer"
			readonly layer: string
			readonly part: string
			readonly slot: "content" | "hidden" | "master"
			/** null takes the change off; content is words, hidden is "1" or "", master a component's id */
			readonly value: string | null
			/** with a part's content, the parts of its words drawn differently */
			readonly runs?: ReadonlyArray<Run> | undefined
			/** with `strict`, the runs it had */
			readonly beforeRuns?: ReadonlyArray<Run> | undefined
	  } & Strict<string | null>)
	| ({
			readonly id: string
			readonly _tag: "SetLayer"
			readonly layer: string
			readonly slot:
				| "name"
				| "content"
				| "master"
				| "textStyle"
				| "link"
				| "guides"
				| "exportSettings"
				| "props"
				| "source"
				| FlagSlot
			readonly value: string
			/** with a text's content, the parts of it drawn differently; left out, none are any more */
			readonly runs?: ReadonlyArray<Run> | undefined
			/** with `strict`, the runs it had; left out, they are not looked at */
			readonly beforeRuns?: ReadonlyArray<Run> | undefined
	  } & Strict<string>)
	| ({
			readonly id: string
			readonly _tag: "SetStyle"
			readonly layer: string
			readonly prop: string
			/** null takes the property off */
			readonly value: string | null
	  } & Strict<string | null>)
	| ({
			readonly id: string
			readonly _tag: "SetToken"
			readonly token: string
			/** null deletes the token */
			readonly value: string | null
			readonly dark?: string | null | undefined
			readonly beforeDark?: string | null | undefined
			/** Compare just the supplied mode values or description, keeping the live default. */
			readonly patch?: true | undefined
			readonly beforeDescription?: string | undefined
			/** its values in other modes, null taking one away; a mode left out keeps what it had */
			readonly modes?: Readonly<Record<string, string | null>> | undefined
			readonly beforeModes?: Readonly<Record<string, string>> | undefined
			/** what it is for; "" says nothing, and left out, what was said stays */
			readonly description?: string | undefined
	  } & Strict<string | null>)
	| ({
			readonly id: string
			readonly _tag: "SetFont"
			readonly family: string
			/** the font file's address; null deletes the font */
			readonly file: string | null
			/** the family's files, `file` the first; left out, it is drawn from `file` alone */
			readonly faces?: FontFaces | undefined
			/** with `strict`, the files it had; left out, they are not looked at */
			readonly beforeFaces?: FontFaces | null | undefined
	  } & Strict<string | null>)
	| ({
			readonly id: string
			readonly _tag: "SetTextStyle"
			readonly style: string
			/** null deletes the style: its texts keep its values and lose its name */
			readonly value: TextStyleValue | null
	  } & Strict<TextStyleValue | null>)
	| ({
			readonly id: string
			readonly _tag: "SetMotion"
			readonly motion: string
			/** null deletes the motion, refused while a layer plays it */
			readonly steps: MotionSteps | null
	  } & Strict<MotionSteps | null>)

export type Refusal =
	/** only an instance holds changes to what its component draws, or prop values */
	| "NotAnInstance"
	/** the instance's component does not draw a layer at that path any more */
	| "NotAPart"
	/** layers go into an instance only in its slots */
	| "NotAnOpening"
	/** the component has no such prop, or the value is not one it takes */
	| "NotAProp"
	/** a prop definition is not one the engine takes */
	| "BadProps"
	/** the page or layer it names is not there */
	| "NotThere"
	/** a page or layer with that id is there already */
	| "AlreadyThere"
	/** not one of the kinds */
	| "BadKind"
	/** it would put a layer inside itself or inside something in it */
	| "InsideItself"
	/** only a frame holds layers */
	| "NotAFrame"
	/** a top layer is a frame */
	| "TopNotAFrame"
	/** a property off the list, or a value that was not let through */
	| "BadStyle"
	/** a color's property given what is not a color: a gradient, a url, a stray word */
	| "NotAColour"
	/** an animation names a motion the design has none of */
	| "NoMotion"
	/** a motion some layer plays can't go: take it off them first */
	| "MotionInUse"
	/** a name, place or content that is too long or not a value of its part */
	| "BadValue"
	/** an instance's master is a component frame that is there */
	| "NotAComponent"
	/** an instance holds no layers of its own: it is drawn as its component */
	| "InInstance"
	/** an instance cannot be a component, nor a component an instance */
	| "ComponentInInstance"
	/** a component with live instances cannot stop being one: detach them first */
	| "HasInstances"

export type Outcome =
	/** the part changed */
	| "applied"
	/** an op with this id was applied before: nothing changes */
	| "nothing"
	/** a strict op whose `before` is no longer what the part holds */
	| "Changed"
	| Refusal

export interface Result {
	readonly canvas: Canvas
	readonly outcome: Outcome
}

// ---- Styles ---------------------------------------------------------------------------------
// A style reaches a real element in every reader's browser, so each is checked on the way in:
// the property is on the list (longhand, and nothing that reaches outside the canvas), and the
// value is plain CSS that loads nothing but this file's own images.

const POSITION = ["static", "relative", "absolute"]
// the last is how a text is cut after so many lines, with -webkit-line-clamp
const DISPLAY = [
	"flex",
	"inline-flex",
	"block",
	"inline-block",
	"inline",
	"grid",
	"none",
	"-webkit-box",
]
const VISIBILITY = ["visible", "hidden"]
const OVERFLOW = ["visible", "hidden", "clip", "auto", "scroll"]

/** A property whose value is one of a few words: anything else could move a layer off its canvas. */
export const CANVAS_WORDS: ReadonlyMap<string, ReadonlyArray<string>> = new Map([
	["color-scheme", ["light", "dark"]],
	// whether a frame is a button (States.ts)
	["press", ["button", "disabled"]],
	["position", POSITION],
	["display", DISPLAY],
	["visibility", VISIBILITY],
	["overflow-x", OVERFLOW],
	["overflow-y", OVERFLOW],
])

const SIDES = ["top", "right", "bottom", "left"]
const CORNERS = ["top-left", "top-right", "bottom-right", "bottom-left"]

/** Every property a layer may set. Longhand only: a shorthand is expanded before it gets here. */
export const PROPERTIES: ReadonlySet<string> = new Set([
	...CANVAS_WORDS.keys(),
	// the set of token values a frame is drawn with (TokenKinds.ts)
	"mode",
	// layout
	"flex-direction",
	"flex-wrap",
	"justify-content",
	"align-items",
	"align-content",
	"align-self",
	"justify-self",
	"flex-grow",
	"flex-shrink",
	"flex-basis",
	"row-gap",
	"column-gap",
	"order",
	"grid-template-columns",
	"grid-template-rows",
	"grid-column-start",
	"grid-column-end",
	"grid-row-start",
	"grid-row-end",
	"grid-auto-flow",
	// size and place
	"box-sizing",
	"width",
	"height",
	"min-width",
	"min-height",
	"max-width",
	"max-height",
	"aspect-ratio",
	// the size of a frame that fits its layers, while it has none
	"contain-intrinsic-width",
	"contain-intrinsic-height",
	...SIDES,
	"z-index",
	...SIDES.map((side) => `padding-${side}`),
	...SIDES.map((side) => `margin-${side}`),
	"rotate",
	"scale",
	"translate",
	"transform",
	"transform-origin",
	// paint
	"background-color",
	"background-image",
	"background-size",
	"background-position",
	"background-repeat",
	"background-clip",
	"background-origin",
	"background-blend-mode",
	"opacity",
	"mix-blend-mode",
	"box-shadow",
	"filter",
	"backdrop-filter",
	"clip-path",
	"isolation",
	// border and outline
	...SIDES.flatMap((side) => ["width", "style", "color"].map((part) => `border-${side}-${part}`)),
	...CORNERS.map((corner) => `border-${corner}-radius`),
	"outline-width",
	"outline-style",
	"outline-color",
	"outline-offset",
	// text
	"color",
	"font-family",
	"font-size",
	"font-weight",
	"font-style",
	"font-stretch",
	"font-variation-settings",
	"font-feature-settings",
	"font-optical-sizing",
	"line-height",
	"letter-spacing",
	"word-spacing",
	"text-align",
	"text-decoration-line",
	"text-decoration-style",
	"text-decoration-color",
	"text-decoration-thickness",
	"text-underline-offset",
	"text-decoration-skip-ink",
	"text-transform",
	"text-overflow",
	"text-wrap",
	"text-shadow",
	"text-indent",
	"white-space",
	"word-break",
	"overflow-wrap",
	"vertical-align",
	"-webkit-text-stroke-width",
	"-webkit-text-stroke-color",
	"paint-order",
	"-webkit-line-clamp",
	"-webkit-box-orient",
	// how it goes from one look to another
	"transition-property",
	"transition-duration",
	"transition-timing-function",
	"transition-delay",
	"animation-name",
	"animation-duration",
	"animation-timing-function",
	"animation-delay",
	"animation-iteration-count",
	"animation-direction",
	"animation-fill-mode",
	// controls
	"accent-color",
	"caret-color",
	// images and drawings
	"object-fit",
	"object-position",
	"fill",
	"stroke",
	"stroke-width",
])

/** Whether a layer may set this: a property on the list, or one in a state or from a width up (States.ts). */
const isStyleKey = (key: string): boolean => {
	const { state, width, prop } = readKey(key)
	return (
		PROPERTIES.has(prop) && ((state === undefined && width === undefined) || !SAME_IN_ALL.has(prop))
	)
}

/**
 * Whether a value ends where it should in a style sheet, where a state's are written: one that
 * opens a comment or a quote and leaves it open would take the rules after it along.
 */
const closes = (value: string): boolean =>
	!/\/\*|!/u.test(value) && value.split('"').length % 2 === 1 && value.split("'").length % 2 === 1

/** The longest value a property takes: a long gradient or font list fits, a pasted file does not. */
export const STYLE_LIMIT = 2000

/** What a value is made of: words, numbers, units, commas, quotes and brackets. Nothing that ends a declaration. */
const PLAIN = /^[\w\s.,%#()\-+*/"'!]*$/u

const URL_CALL = /url\(/giu
/** A url written the one way the engine lets through: double-quoted, nothing odd inside. */
const URL_QUOTED = /url\("([^"\\()\s]*)"\)/gu
/** Functions that fetch, run or read what is not this layer's. */
const FORBIDDEN =
	/(?:expression|image-set|element|paint|src|env)\s*\(|javascript:|-moz-binding|behavior/iu

const balanced = (value: string): boolean => {
	let depth = 0
	for (const letter of value) {
		if (letter === "(") {
			depth += 1
		} else if (letter === ")") {
			depth -= 1
			if (depth < 0) {
				return false
			}
		}
	}
	return depth === 0
}

/** Says which addresses a style may load: this file's own images and nothing else. */
export type MayLoad = (address: string) => boolean

/** Loads nothing: the answer when the caller names no images. */
export const loadsNothing: MayLoad = () => false

/**
 * Whether a layer may set this property to this value. The property is on the list; the value
 * is short, plain CSS with its brackets closed, names no function that fetches or runs, and
 * every url in it is one `mayLoad` lets through.
 */
export const checkStyle = (
	key: string,
	value: string,
	mayLoad: MayLoad = loadsNothing,
): boolean => {
	const { prop } = readKey(key)
	if (
		!isStyleKey(key) ||
		(prop !== key && !closes(value)) ||
		value.length === 0 ||
		value.length > STYLE_LIMIT ||
		notAColour(prop, value) ||
		refusedValue(prop, value) !== undefined
	) {
		return false
	}
	if (prop === "mode") {
		return value === DEFAULT_MODE || isModeName(value)
	}
	const words = CANVAS_WORDS.get(prop)
	if (words !== undefined) {
		return words.includes(value)
	}
	// a url's address has characters a plain value does not: check the rest without them
	const urls = [...value.matchAll(URL_QUOTED)]
	if ((value.match(URL_CALL) ?? []).length !== urls.length) {
		return false
	}
	const rest = value.replaceAll(URL_QUOTED, "url()")
	if (!PLAIN.test(rest) || !balanced(rest) || FORBIDDEN.test(rest)) {
		return false
	}
	return urls.every((url) => mayLoad(url[1] ?? ""))
}

/**
 * Whether a text may be drawn with these runs: in order within its words, and each style one a
 * part of a text may have, checked as a layer's is. A run loads nothing.
 */
const checkRuns = (content: string, runs: ReadonlyArray<Run>): boolean =>
	runs.length <= RUNS_MOST &&
	inOrder(content, runs) &&
	runs.every(({ styles }) =>
		Object.entries(styles).every(([prop, value]) => RUN_PROPS.has(prop) && checkStyle(prop, value)),
	)

// ---- Applying -------------------------------------------------------------------------------

/** The longest name, and the longest content: a text's words or a drawing. */
/**
 * A token's name: lower case words joined by hyphens, as its custom property is written. No
 * underscore and no capital, so a name never meets a property the canvas itself sets.
 */
export const TOKEN_NAME = /^[a-z][a-z0-9-]{0,39}$/u

const NOT_A_FAMILY = new Set([
	"serif",
	"sans-serif",
	"monospace",
	"cursive",
	"fantasy",
	"math",
	"emoji",
	"fangsong",
	"system-ui",
	"ui-serif",
	"ui-sans-serif",
	"ui-monospace",
	"ui-rounded",
	"inherit",
	"initial",
	"unset",
	"revert",
	"revert-layer",
	"default",
])
/** Whether a name is CSS's own for a kind of font, drawn by whatever the computer has of it. */
export const isGenericFamily = (family: string): boolean => NOT_A_FAMILY.has(family.toLowerCase())
/** Whether a font may go by this family name. */
export const checkFamily = (family: string): boolean =>
	FONT_FAMILY.test(family) && family.trim() === family && !isGenericFamily(family)

/**
 * Whether a token may hold this value: short, plain CSS as a style's value is, that loads
 * nothing at all, since a token may be used by any property.
 */
export const checkTokenValue = (value: string): boolean =>
	value.length > 0 &&
	value.length <= STYLE_LIMIT &&
	PLAIN.test(value) &&
	balanced(value) &&
	!FORBIDDEN.test(value) &&
	!/url\(/iu.test(value)

export const NAME_LIMIT = 256
export const CONTENT_LIMIT = 200_000
const PLACE = /^[0-9a-z]{1,64}$/u

const homeOf = (layer: Layer): Home =>
	layer.parent === null ? { page: layer.page ?? "" } : { parent: layer.parent }

const sameHome = (one: Home, other: Home): boolean =>
	one.page === other.page && one.parent === other.parent

/** Whether `inside` is `layer` or somewhere in it. */
const within = (layers: ReadonlyMap<string, Layer>, inside: string, layer: string): boolean => {
	let at: string | null = inside
	// a canvas the engine made has no loop, and a bound keeps one it did not make from hanging
	for (let steps = 0; at !== null && steps <= layers.size * 2; steps += 1) {
		if (at === layer) {
			return true
		}
		at = layers.has(at) ? (layers.get(at)?.parent ?? null) : upOfLayer(layers, at)
	}
	return false
}

/** The parent of a layer or, for a drawn id, the drawn path's owner. */
const upOfLayer = (layers: ReadonlyMap<string, Layer>, id: string): string | null => {
	const at = id.lastIndexOf(DRAWN_APART)
	return at === -1 ? null : id.slice(0, at)
}

/** Whether content is a layer's of this kind: a shader's and a control's are their settings, and any words are another's. */
const holdsContent = (kind: LayerKind, content: string): boolean =>
	content.length <= CONTENT_LIMIT &&
	(kind !== "shader" || shaderIn(content) !== undefined) &&
	(kind !== "control" || controlIn(content) !== undefined)

/** Why a layer of this kind cannot have this home; undefined when it can. `moving` is the layer itself, when it is there already. */
const homeRefused = (
	canvas: Canvas,
	kind: LayerKind,
	home: Home,
	moving: string | undefined,
): Refusal | undefined => {
	if (home.parent === undefined) {
		if (!canvas.pages.has(home.page)) {
			return "NotThere"
		}
		return kind === "frame" ? undefined : "TopNotAFrame"
	}
	// a drawn parent is an instance's slot: the instance must be live and the frame an opening
	if (home.parent.includes(DRAWN_APART)) {
		const at = openingRefused(canvas, home.parent)
		if (at !== undefined) {
			return at
		}
		return moving !== undefined && within(canvas.layers, home.parent, moving)
			? "InsideItself"
			: undefined
	}
	const parent = canvas.layers.get(home.parent)
	if (parent === undefined) {
		return "NotThere"
	}
	if (parent.kind !== "frame") {
		return "NotAFrame"
	}
	if (parent.master !== null) {
		return "InInstance"
	}
	return moving !== undefined && within(canvas.layers, home.parent, moving)
		? "InsideItself"
		: undefined
}

/** Why layers may not go into this drawn id: it must be a live instance's opening frame. */
const openingRefused = (canvas: Canvas, drawn: string): Refusal | undefined => {
	const [one, ...rest] = drawn.split(DRAWN_APART)
	const instance = canvas.layers.get(one ?? "")
	if (
		instance === undefined ||
		instance.deleted ||
		instance.kind !== "frame" ||
		instance.master === null
	) {
		return "NotAnOpening"
	}
	// the first step names a layer of the instance's component
	let frame: Layer | undefined = canvas.layers.get(instance.master ?? "") ?? undefined
	if (frame !== undefined && (frame.deleted || !frame.component)) {
		frame = undefined
	}
	for (const step of rest) {
		const inside = insideOf(canvas)
		const child = (inside.get(frame?.id ?? "") ?? []).find((each) => each.id === step)
		if (child === undefined) {
			return "NotAnOpening"
		}
		frame = child
	}
	return frame !== undefined && frame.kind === "frame" && frame.opening ? undefined : "NotAnOpening"
}

const withLayer = (canvas: Canvas, id: string, layer: Layer): Canvas => ({
	...canvas,
	layers: new Map(canvas.layers).set(layer.id, layer),
	seen: new Set(canvas.seen).add(id),
})

/** The instance with one part's change: gone again when it holds nothing, so the map stays small. */
const withParts = (
	canvas: Canvas,
	id: string,
	instance: Layer,
	part: string,
	change: PartOverride | undefined,
): Canvas => {
	const parts = new Map(instance.parts)
	if (change === undefined) {
		parts.delete(part)
	} else {
		parts.set(part, change)
	}
	return withLayer(canvas, id, { ...instance, parts })
}

const withPage = (canvas: Canvas, id: string, page: Page): Canvas => ({
	...canvas,
	pages: new Map(canvas.pages).set(page.id, page),
	seen: new Set(canvas.seen).add(id),
})

/** The slots of a layer that are yes or no, written "1" or "". */
type FlagSlot = "deleted" | "hidden" | "locked" | "component" | "opening"
const isFlagSlot = (slot: string): slot is FlagSlot =>
	slot === "deleted" ||
	slot === "hidden" ||
	slot === "locked" ||
	slot === "component" ||
	slot === "opening"

/** What sets a layer apart in an instance's drawing: no id the engine keeps holds it. */
export const DRAWN_APART = "~"

/** The frame a layer or drawn id stands in: a drawn path's owner, its parent's parent. */
const upOf = (canvas: Canvas, id: string): string | null => {
	if (canvas.layers.has(id)) {
		return canvas.layers.get(id)?.parent ?? null
	}
	const at = id.lastIndexOf(DRAWN_APART)
	return at === -1 ? null : id.slice(0, at)
}

/** The layers that are not deleted, by the frame they are in. */
const insideOf = (canvas: Canvas): ReadonlyMap<string, ReadonlyArray<Layer>> =>
	childrenIndex(canvas.layers.values())

/**
 * The live layers in each frame, by the frame's id, in the order given: one pass, so a design
 * of many layers is indexed in time that grows with them and no faster.
 */
export const childrenIndex = <
	L extends { readonly parent: string | null; readonly deleted: boolean },
>(
	layers: Iterable<L>,
): Map<string, Array<L>> => {
	const inside = new Map<string, Array<L>>()
	for (const each of layers) {
		if (each.parent === null || each.deleted) {
			continue
		}
		const held = inside.get(each.parent)
		if (held === undefined) {
			inside.set(each.parent, [each])
		} else {
			held.push(each)
		}
	}
	return inside
}

/** Where an instance's changes are held while a path is walked: whose they are, and under what. */
interface Scope {
	/** the drawn id of the instance the changes belong to, with the apart mark */
	readonly from: string
	readonly parts: ReadonlyMap<string, PartOverride>
}

/** The component a layer at a path is drawn as, once every instance's swap in scope is over it. */
const drawnMaster = (
	scopes: ReadonlyArray<Scope>,
	path: string,
	base: string | null,
): string | null => {
	let master = base
	for (const { from, parts } of scopes) {
		const swap = path.startsWith(from) ? parts.get(path.slice(from.length))?.master : undefined
		if (swap !== undefined) {
			master = swap
		}
	}
	return master
}

/** The live component a layer draws as; undefined when it draws plain, or as nothing. */
const liveMaster = (canvas: Canvas, layer: Layer): Layer | undefined => {
	const component = layer.master === null ? undefined : canvas.layers.get(layer.master)
	return component !== undefined && !component.deleted && component.component
		? component
		: undefined
}

/**
 * The layer of an instance's component a part path names, as the instance draws it: `frame~label`
 * is the label under the component's frame, and through an instance in the component too, drawn
 * as a swap may say. Undefined when nothing is drawn at that path any more.
 */
export const partAt = (
	canvas: Canvas,
	instance: Layer,
	path: string,
): { readonly layer: Layer; readonly drawn: string } | undefined => {
	const component = liveMaster(canvas, instance)
	if (component === undefined) {
		return undefined
	}
	const inside = insideOf(canvas)
	const steps = path === "" ? [] : path.split(DRAWN_APART)
	const walk = (
		frame: Layer,
		drawn: string,
		scopes: ReadonlyArray<Scope>,
		at: ReadonlyArray<string>,
	): { readonly layer: Layer; readonly drawn: string } | undefined => {
		const [step, ...rest] = at
		if (step === undefined) {
			return undefined
		}
		const layer = (inside.get(frame.id) ?? []).find((each) => each.id === step)
		if (layer === undefined) {
			return undefined
		}
		const here = `${drawn}${DRAWN_APART}${step}`
		if (rest.length === 0) {
			return { layer, drawn: here }
		}
		if (layer.master === null) {
			// a plain frame of the component: what is in it is drawn as it is
			return walk(layer, here, scopes, rest)
		}
		// an instance in the component: drawn as its master, as the instance may have swapped it
		const as = drawnMaster(scopes, here, layer.master)
		const drawnAs = as === null ? undefined : canvas.layers.get(as)
		if (drawnAs === undefined || drawnAs.deleted || !drawnAs.component) {
			return undefined
		}
		return walk(
			drawnAs,
			here,
			[{ from: `${here}${DRAWN_APART}`, parts: layer.parts }, ...scopes],
			rest,
		)
	}
	return walk(
		component,
		instance.id,
		[{ from: `${instance.id}${DRAWN_APART}`, parts: instance.parts }],
		steps,
	)
}

/**
 * Every component a layer may draw: the one it is an instance of, the ones its parts are swapped
 * to, and the ones its component's props may put in (a swap among them, a choice's options that
 * swap a part). A drawing that reaches itself by any of them never ends.
 */
export const swappedIn = (canvas: Canvas, layer: Layer): ReadonlyArray<string> => [
	...(layer.master === null ? [] : [layer.master]),
	...swapsOf(canvas, layer),
]

const swapsOf = (canvas: Canvas, layer: Layer): ReadonlyArray<string> => {
	const found: Array<string> = []
	for (const [path, part] of layer.parts) {
		if (part.master !== undefined) {
			found.push(part.master)
		}
		if (part.given === undefined) {
			continue
		}
		// a value a part holds for a swap prop of the instance it names draws that component
		const held = partAt(canvas, layer, path)?.layer
		const of = held === undefined ? undefined : canvas.layers.get(held.master ?? "")
		const values: ReadonlyArray<readonly [string, string]> =
			Symbol.iterator in part.given ? [...part.given] : Object.entries(part.given)
		for (const [prop, value] of values) {
			const def = of?.props.find((each) => each.id === prop)
			if (def?._tag === "Swap" && value !== "") {
				found.push(value)
			}
		}
	}
	const component = layer.master === null ? undefined : canvas.layers.get(layer.master)
	for (const prop of component?.props ?? []) {
		if (prop._tag === "Swap") {
			found.push(...prop.among)
			const given = layer.given.get(prop.id)
			if (given !== undefined) {
				found.push(given)
			}
		}
		if (prop._tag === "Choice") {
			for (const option of prop.options) {
				for (const change of Object.values(option.parts)) {
					if (change.master !== undefined) {
						found.push(change.master)
					}
				}
			}
		}
	}
	return found
}

const drawsItself = (
	canvas: Canvas,
	inside: ReadonlyMap<string, ReadonlyArray<Layer>>,
	instance: Layer,
): boolean => {
	if (instance.master === null || instance.deleted) {
		return false
	}
	const held = new Set<string>()
	for (let at: string | null = instance.id; at !== null && !held.has(at);) {
		held.add(at)
		at = upOf(canvas, at)
	}
	/** Whether drawing any of `starts` comes back to a layer of `held`. */
	const reaches = (starts: ReadonlyArray<string>, held: ReadonlySet<string>): boolean => {
		const seen = new Set<string>()
		const next = [...starts]
		while (next.length > 0) {
			const at = next.pop() ?? ""
			const each = canvas.layers.get(at)
			if (each === undefined || each.deleted || seen.has(at)) {
				continue
			}
			if (held.has(at)) {
				return true
			}
			seen.add(at)
			next.push(...swappedIn(canvas, each), ...(inside.get(at) ?? []).map((child) => child.id))
			// the slot content of every instance that draws this layer is drawn with it
			for (const [drawn, children] of inside) {
				if (drawn.includes(DRAWN_APART) && drawn.endsWith(`${DRAWN_APART}${at}`)) {
					next.push(...children.map((child) => child.id))
				}
			}
		}
		return false
	}
	if (reaches(swappedIn(canvas, instance), held)) {
		return true
	}
	// what the instance swaps in is drawn inside its own component, so it may not draw that
	// component either
	return reaches(swapsOf(canvas, instance), new Set([...held, instance.master]))
}

/** Whether, on this canvas, an instance in `layer` or `layer` itself would draw itself. */
const anyDrawsItself = (canvas: Canvas, layer: string): boolean => {
	const inside = insideOf(canvas)
	const next = [layer]
	for (let steps = 0; next.length > 0 && steps <= canvas.layers.size; steps += 1) {
		const each = canvas.layers.get(next.pop() ?? "")
		if (each === undefined) {
			continue
		}
		if (drawsItself(canvas, inside, each)) {
			return true
		}
		next.push(...(inside.get(each.id) ?? []).map((child) => child.id))
	}
	return false
}

/**
 * Why `layer` cannot be an instance of `master`; undefined when it can. The component is a
 * frame that is there, the instance is a frame with no layers of its own, and drawing the
 * component never comes back to the instance or to what holds it.
 */
/**
 * Why a layer may not link to `target`: it links only to another frame that sits straight on a
 * page. A link stays when its frame later goes or moves; what presents it follows it only while
 * it is a frame on a page (`linkedFrame`).
 */
const linkRefused = (canvas: Canvas, layer: Layer, target: string): Refusal | undefined => {
	const frame = canvas.layers.get(target)
	if (frame === undefined || frame.deleted) {
		return "NotThere"
	}
	if (frame.id === layer.id) {
		return "BadValue"
	}
	return frame.kind === "frame" && frame.parent === null ? undefined : "NotAFrame"
}

/** The frame a layer's link goes to, while it is one straight on a page. */
export const linkedFrame = (canvas: Canvas, layer: Layer): Layer | undefined => {
	const frame = layer.link === null ? undefined : canvas.layers.get(layer.link)
	return frame !== undefined && !frame.deleted && frame.kind === "frame" && frame.parent === null
		? frame
		: undefined
}

const masterRefused = (canvas: Canvas, layer: Layer, master: string): Refusal | undefined => {
	const component = canvas.layers.get(master)
	if (layer.kind !== "frame") {
		return "NotAFrame"
	}
	if (layer.component) {
		return "ComponentInInstance"
	}
	if (component === undefined || component.deleted) {
		return "NotThere"
	}
	if (component.kind !== "frame" || !component.component) {
		return "NotAComponent"
	}
	if ((insideOf(canvas).get(layer.id) ?? []).length > 0) {
		return "InInstance"
	}
	const after = { ...canvas, layers: new Map(canvas.layers).set(layer.id, { ...layer, master }) }
	return anyDrawsItself(after, layer.id) ? "InsideItself" : undefined
}

const flag = (value: string): boolean | undefined =>
	value === "1" ? true : value === "" ? false : undefined

const withToken = (canvas: Canvas, id: string, token: Token): Canvas => ({
	...canvas,
	tokens: new Map(canvas.tokens).set(token.name, token),
	seen: new Set(canvas.seen).add(id),
})

const withFont = (canvas: Canvas, id: string, font: Font): Canvas => ({
	...canvas,
	fonts: new Map(canvas.fonts).set(font.family, font),
	seen: new Set(canvas.seen).add(id),
})

const withTextStyle = (canvas: Canvas, id: string, style: TextStyle): Canvas => ({
	...canvas,
	textStyles: new Map(canvas.textStyles).set(style.name, style),
	seen: new Set(canvas.seen).add(id),
})

const withMotion = (canvas: Canvas, id: string, motion: Motion): Canvas => ({
	...canvas,
	motions: new Map(canvas.motions).set(motion.name, motion),
	seen: new Set(canvas.seen).add(id),
})

/** Whether a style plays only motions the design has. */
const playsWhatIsThere = (canvas: Canvas, key: string, value: string): boolean =>
	readKey(key).prop !== "animation-name" ||
	motionsNamed(value).every((name) => canvas.motions.get(name)?.deleted === false)

/** The layers that play a motion: by their own styles, in a state, in an instance of theirs or in a variant. */
export const playedBy = (canvas: Canvas, motion: string): ReadonlyArray<Layer> => {
	const plays = (styles: Iterable<readonly [string, string]>) =>
		[...styles].some(
			([key, value]) =>
				readKey(key).prop === "animation-name" && motionsNamed(value).includes(motion),
		)
	return [...canvas.layers.values()].filter(
		(layer) =>
			!layer.deleted &&
			(plays(layer.styles) ||
				[...layer.parts.values()].some((part) => plays(part.styles ?? [])) ||
				(layer.props ?? []).some(
					(prop) =>
						prop._tag === "Choice" &&
						prop.options.some((option) =>
							Object.values(option.parts).some((part) => plays(Object.entries(part.styles ?? {}))),
						),
				)),
	)
}

/** Whether these are a motion's steps: in order, each somewhere of its own, with styles a step holds. */
export const checkSteps = (steps: MotionSteps): boolean =>
	steps.length > 0 &&
	steps.length <= STEP_LIMIT &&
	steps.every(
		({ at, styles }, index) =>
			at >= 0 &&
			at <= 100 &&
			at > (steps[index - 1]?.at ?? -1) &&
			Object.entries(styles).every(
				([prop, value]) => inAStep(prop) && checkStyle(prop, value, loadsNothing),
			),
	)

/** A layer's styles with a text style's five longhands written in. */
const writtenThrough = (styles: ReadonlyMap<string, string>, value: TextStyleValue) => {
	const written = new Map(styles)
	for (const part of TEXT_STYLE_PARTS) {
		written.set(TEXT_STYLE_PROPS[part], value[part])
	}
	return written
}

const valueOf = (style: TextStyle | undefined): TextStyleValue | null =>
	style === undefined || style.deleted
		? null
		: {
				fontFamily: style.fontFamily,
				fontSize: style.fontSize,
				fontWeight: style.fontWeight,
				lineHeight: style.lineHeight,
				letterSpacing: style.letterSpacing,
			}

const sameValue = (one: TextStyleValue | null, other: TextStyleValue | null) =>
	one === null || other === null
		? one === other
		: TEXT_STYLE_PARTS.every((part) => one[part] === other[part])

const TEXT_STYLE_LONGHANDS: ReadonlySet<string> = new Set(Object.values(TEXT_STYLE_PROPS))

/** An older server receives an ordinary strict write, with the default the person saw. */
export const tokenPatch = (
	token: Token,
	changes: Pick<Extract<Op, { _tag: "SetToken" }>, "modes" | "dark" | "description">,
) => ({
	_tag: "SetToken" as const,
	token: token.name,
	value: token.value,
	strict: true as const,
	patch: true as const,
	before: token.value,
	...(changes.modes !== undefined && { beforeModes: token.modes ?? {} }),
	...(changes.dark !== undefined && { beforeDark: token.dark ?? null }),
	...(changes.description !== undefined && { beforeDescription: token.description ?? "" }),
	...changes,
})

/** Capture only the values and assignments a rename or removal will change. */
export const modeRenamed = (
	canvas: Canvas,
	from: string,
	to: string | null,
): RenameMode | string => {
	const frames: Array<{ layer: string; part?: string }> = []
	for (const layer of canvas.layers.values()) {
		if (layer.deleted) {
			continue
		}
		for (const prop of layer.props) {
			const option =
				prop._tag === "Choice"
					? prop.options.find((each) =>
							Object.values(each.parts).some((part) => part.styles?.["mode"] === from),
						)
					: undefined
			if (option !== undefined) {
				return `The ${option.name} choice of ${prop.name} is drawn in this mode. Change the choice first.`
			}
		}
		if (layer.styles.get("mode") === from) {
			frames.push({ layer: layer.id })
		}
		for (const [part, change] of layer.parts) {
			if (change.styles?.get("mode") === from) {
				frames.push({ layer: layer.id, part })
			}
		}
	}
	const values = Object.fromEntries(
		tokensOf(canvas).flatMap((token) => {
			const value = valueIn(token, from)
			return value === undefined ? [] : [[token.name, value] as const]
		}),
	)
	return { _tag: "RenameMode", from, to, values, frames }
}

const applied = (canvas: Canvas): Result => ({ canvas, outcome: "applied" })

/**
 * Applies one op. Total: every op has an outcome, and only "applied" changes the canvas.
 * `mayLoad` says which image addresses a style may name.
 */
export const apply = (canvas: Canvas, op: Op, mayLoad: MayLoad = loadsNothing): Result => {
	const refuse = (outcome: Outcome): Result => ({ canvas, outcome })
	if (canvas.seen.has(op.id)) {
		return refuse("nothing")
	}
	switch (op._tag) {
		case "AddPage": {
			if (canvas.pages.has(op.page)) {
				return refuse("AlreadyThere")
			}
			if (op.name.length > NAME_LIMIT || !PLACE.test(op.place)) {
				return refuse("BadValue")
			}
			return applied(
				withPage(canvas, op.id, { id: op.page, name: op.name, place: op.place, deleted: false }),
			)
		}
		case "SetPage": {
			const page = canvas.pages.get(op.page)
			if (page === undefined) {
				return refuse("NotThere")
			}
			const was = op.slot === "deleted" ? (page.deleted ? "1" : "") : (page[op.slot] ?? "")
			if (op.strict === true && was !== op.before) {
				return refuse("Changed")
			}
			if (op.slot === "background") {
				// nothing clears it; else a color as a layer's would be, so it is drawn as one
				if (op.value !== "" && !checkStyle("background-color", op.value)) {
					return refuse(notAColour("background-color", op.value) ? "NotAColour" : "BadValue")
				}
				const { background: _, ...rest } = page
				return applied(
					withPage(canvas, op.id, op.value === "" ? rest : { ...rest, background: op.value }),
				)
			}
			if (op.slot === "guides") {
				// text that is no list of places is refused; nothing clears them
				if (!isRulerGuides(op.value)) {
					return refuse("BadValue")
				}
				const { guides: _, ...rest } = page
				return applied(
					withPage(canvas, op.id, op.value === "" ? rest : { ...rest, guides: op.value }),
				)
			}
			if (op.slot === "deleted") {
				const deleted = flag(op.value)
				return deleted === undefined
					? refuse("BadValue")
					: applied(withPage(canvas, op.id, { ...page, deleted }))
			}
			if (op.slot === "place" ? !PLACE.test(op.value) : op.value.length > NAME_LIMIT) {
				return refuse("BadValue")
			}
			return applied(withPage(canvas, op.id, { ...page, [op.slot]: op.value }))
		}
		case "AddLayer": {
			if (canvas.layers.has(op.layer)) {
				return refuse("AlreadyThere")
			}
			// an instance's drawing names its parts with it; no layer kept may look like one
			if (op.layer.includes(DRAWN_APART)) {
				return refuse("BadValue")
			}
			if (!isKind(op.kind)) {
				return refuse("BadKind")
			}
			const refused = homeRefused(canvas, op.kind, op.home, undefined)
			if (refused !== undefined) {
				return refuse(refused)
			}
			const name = op.name ?? ""
			const content = op.content ?? ""
			if (name.length > NAME_LIMIT || !holdsContent(op.kind, content) || !PLACE.test(op.place)) {
				return refuse("BadValue")
			}
			const runs = op.runs ?? []
			if (runs.length > 0 && op.kind !== "text") {
				return refuse("BadKind")
			}
			const styles = Object.entries(op.styles ?? {})
			if (styles.some(([prop, value]) => notAColour(prop, value))) {
				return refuse("NotAColour")
			}
			if (
				!checkRuns(content, runs) ||
				!styles.every(([prop, value]) => checkStyle(prop, value, mayLoad))
			) {
				return refuse("BadStyle")
			}
			if (!styles.every(([prop, value]) => playsWhatIsThere(canvas, prop, value))) {
				return refuse("NoMotion")
			}
			return applied(
				withLayer(canvas, op.id, {
					id: op.layer,
					kind: op.kind,
					page: op.home.page ?? null,
					parent: op.home.parent ?? null,
					textStyle: null,
					link: null,
					guides: null,
					place: op.place,
					name,
					content,
					...(runs.length > 0 && { runs }),
					deleted: false,
					hidden: false,
					locked: false,
					component: false,
					opening: false,
					around: op.around === true,
					master: null,
					parts: noParts,
					given: noGiven,
					props: noProps,
					source: null,
					styles: new Map(styles),
				}),
			)
		}
		case "MoveLayer": {
			const layer = canvas.layers.get(op.layer)
			if (layer === undefined) {
				return refuse("NotThere")
			}
			if (
				op.strict === true &&
				(op.before === undefined ||
					!sameHome(op.before.home, homeOf(layer)) ||
					op.before.place !== layer.place)
			) {
				return refuse("Changed")
			}
			const refused = homeRefused(canvas, layer.kind, op.home, layer.id)
			if (refused !== undefined) {
				return refuse(refused)
			}
			if (!PLACE.test(op.place)) {
				return refuse("BadValue")
			}
			const moved = withLayer(canvas, op.id, {
				...layer,
				page: op.home.page ?? null,
				parent: op.home.parent ?? null,
				place: op.place,
			})
			// an instance carried into what its component draws would draw itself
			return anyDrawsItself(moved, layer.id) ? refuse("InsideItself") : applied(moved)
		}
		case "Ungroup": {
			const frame = canvas.layers.get(op.layer)
			if (
				frame === undefined ||
				frame.kind !== "frame" ||
				frame.deleted ||
				frame.locked ||
				frame.master !== null ||
				!sameHome(homeOf(frame), op.home) ||
				frame.place !== op.place ||
				layersIn(canvas, { parent: op.layer }).length > 0
			) {
				return refuse("Changed")
			}
			return apply(canvas, {
				id: op.id,
				_tag: "SetLayer",
				layer: op.layer,
				slot: "deleted",
				value: "1",
			})
		}
		case "SetLayer": {
			const layer = canvas.layers.get(op.layer)
			if (layer === undefined) {
				return refuse("NotThere")
			}
			const slot = op.slot
			const was = isFlagSlot(slot)
				? layer[slot]
					? "1"
					: ""
				: slot === "props"
					? JSON.stringify(layer.props ?? [])
					: slot === "source"
						? JSON.stringify(layer.source ?? null)
						: slot === "master"
							? (layer.master ?? "")
							: slot === "textStyle"
								? (layer.textStyle ?? "")
								: slot === "link"
									? (layer.link ?? "")
									: slot === "guides" || slot === "exportSettings"
										? (layer[slot] ?? "")
										: layer[slot]
			if (
				op.strict === true &&
				(was !== op.before || (op.beforeRuns !== undefined && !sameRuns(op.beforeRuns, layer.runs)))
			) {
				return refuse("Changed")
			}
			if (isFlagSlot(slot)) {
				const value = flag(op.value)
				if (value === undefined) {
					return refuse("BadValue")
				}
				if (slot === "opening") {
					// a slot is a frame strictly inside a component: instances may hold layers there
					if (value && layer.kind !== "frame") {
						return refuse("NotAFrame")
					}
					if (value) {
						if (layer.parent === null || layer.parent.includes(DRAWN_APART)) {
							return refuse("NotAnOpening")
						}
						let at: string | null = layer.parent
						let inComponent = false
						for (let steps = 0; at !== null && steps <= canvas.layers.size; steps += 1) {
							const ancestor = canvas.layers.get(at)
							if (ancestor === undefined) {
								break
							}
							if (ancestor.component) {
								inComponent = true
								break
							}
							at = ancestor.parent
						}
						if (!inComponent) {
							return refuse("NotAnOpening")
						}
					}
				}
				if (slot === "component" && value && layer.kind !== "frame") {
					return refuse("NotAFrame")
				}
				if (slot === "component" && value && layer.master !== null) {
					return refuse("ComponentInInstance")
				}
				if (slot === "component" && value === false) {
					const used = [...canvas.layers.values()].some(
						(each) => !each.deleted && each.master === layer.id,
					)
					if (used) {
						return refuse("HasInstances")
					}
				}
				const changed = withLayer(canvas, op.id, { ...layer, [slot]: value })
				if (slot !== "deleted" || value) {
					return applied(changed)
				}
				// a layer brought back is refused where it could not be put now
				const parent = layer.parent === null ? undefined : canvas.layers.get(layer.parent)
				if (parent?.master !== null && parent?.master !== undefined) {
					return refuse("InInstance")
				}
				return anyDrawsItself(changed, layer.id) ? refuse("InsideItself") : applied(changed)
			}
			if (slot === "master") {
				if (op.value === "") {
					return applied(withLayer(canvas, op.id, { ...layer, master: null }))
				}
				const refused = masterRefused(canvas, layer, op.value)
				return refused === undefined
					? applied(withLayer(canvas, op.id, { ...layer, master: op.value }))
					: refuse(refused)
			}
			if (slot === "textStyle") {
				if (op.value === "") {
					return applied(withLayer(canvas, op.id, { ...layer, textStyle: null }))
				}
				if (layer.kind !== "text") {
					return refuse("BadKind")
				}
				const value = valueOf(canvas.textStyles.get(op.value))
				return value === null
					? refuse("NotThere")
					: applied(
							withLayer(canvas, op.id, {
								...layer,
								textStyle: op.value,
								styles: writtenThrough(layer.styles, value),
							}),
						)
			}
			if (slot === "link") {
				const refused = op.value === "" ? undefined : linkRefused(canvas, layer, op.value)
				return refused === undefined
					? applied(withLayer(canvas, op.id, { ...layer, link: op.value === "" ? null : op.value }))
					: refuse(refused)
			}
			if (slot === "exportSettings") {
				if (op.value !== "") {
					if (savedExports(op.value) === undefined) {
						return refuse("BadValue")
					}
				}
				return applied(withLayer(canvas, op.id, { ...layer, exportSettings: op.value || null }))
			}
			if (slot === "guides") {
				if (op.value === "") {
					return applied(withLayer(canvas, op.id, { ...layer, guides: null }))
				}
				if (layer.kind !== "frame") {
					return refuse("NotAFrame")
				}
				return guidesKept(op.value)
					? applied(withLayer(canvas, op.id, { ...layer, guides: op.value }))
					: refuse("BadValue")
			}
			if (slot === "props") {
				// whole prop definitions, as JSON: names unique, kinds known, paths in this
				// component's own drawing; a definition that is not taken is refused whole
				const read = Schema.decodeOption(Schema.fromJsonString(Schema.Array(PropDefJson)))(
					op.value === "" ? "[]" : op.value,
				)
				if (Option.isNone(read)) {
					return refuse("BadProps")
				}
				const defs = read.value
				const names = new Set(defs.map((each) => each.name))
				if (defs.some((each) => each.name.length > NAME_LIMIT || names.size !== defs.length)) {
					return refuse("BadProps")
				}
				const inside = insideOf(canvas)
				const at = (steps: ReadonlyArray<string>): Layer | undefined => {
					let frame: Layer | undefined = layer
					for (const step of steps) {
						if (frame === undefined) {
							return undefined
						}
						frame = (inside.get(frame.id) ?? []).find((child) => child.id === step)
					}
					return frame
				}
				for (const def of defs) {
					const paths =
						def._tag === "Text" || def._tag === "Picture" || def._tag === "Swap"
							? [def.layer]
							: def._tag === "Toggle"
								? def.layers
								: []
					if (paths.some((one) => at(one.split(DRAWN_APART)) === undefined)) {
						return refuse("BadProps")
					}
				}
				const defined = withLayer(canvas, op.id, {
					...layer,
					props: defs.length === 0 ? noProps : defs,
				})
				// a definition may swap a part to the component itself: its instances would never end
				for (const each of canvas.layers.values()) {
					if (!each.deleted && each.master === layer.id && anyDrawsItself(defined, each.id)) {
						return refuse("InsideItself")
					}
				}
				return applied(defined)
			}
			if (slot === "source") {
				// where the component lives in code: a JSON object or "" for none
				const read = Schema.decodeOption(Schema.fromJsonString(Schema.NullOr(ComponentSource)))(
					op.value === "" ? "null" : op.value,
				)
				if (Option.isNone(read)) {
					return refuse("BadValue")
				}
				return applied(withLayer(canvas, op.id, { ...layer, source: read.value }))
			}
			if (slot === "name" ? op.value.length > NAME_LIMIT : !holdsContent(layer.kind, op.value)) {
				return refuse("BadValue")
			}
			if (slot === "name") {
				return applied(withLayer(canvas, op.id, { ...layer, name: op.value }))
			}
			const { runs: _, ...plain } = layer
			const runs = op.runs ?? []
			if (runs.length > 0 && layer.kind !== "text") {
				return refuse("BadKind")
			}
			return checkRuns(op.value, runs)
				? applied(
						withLayer(canvas, op.id, {
							...plain,
							content: op.value,
							...(runs.length > 0 && { runs }),
						}),
					)
				: refuse("BadStyle")
		}
		case "SetGiven": {
			const instance = canvas.layers.get(op.layer)
			if (instance === undefined || instance.deleted || instance.master === null) {
				return refuse("NotAnInstance")
			}
			// the component whose props the value is set against: the instance's own for "", else
			// the component the nested instance at that path draws
			const drawn = op.part === "" ? instance : partAt(canvas, instance, op.part)?.layer
			const component = drawn === undefined ? undefined : liveMaster(canvas, drawn)
			if (component === undefined || component.deleted || !component.component) {
				return refuse("NotAProp")
			}
			const prop = component.props.find((each) => each.id === op.prop)
			if (prop === undefined) {
				return refuse("NotAProp")
			}
			const was =
				op.part === ""
					? (instance.given.get(op.prop) ?? null)
					: (instance.parts.get(op.part)?.given?.get(op.prop) ?? null)
			if (op.strict === true && was !== (op.before ?? null)) {
				return refuse("Changed")
			}
			// what the value must be for the kind: not one it takes is NotAProp
			const ok = (test: boolean) => (test || op.value === null ? undefined : "NotAProp")
			let refuseKind: Outcome | undefined
			if (op.value !== null) {
				switch (prop._tag) {
					case "Toggle":
						refuseKind = ok(flag(op.value) !== undefined)
						break
					case "Choice":
						refuseKind = ok(prop.options.some((option) => option.id === op.value))
						break
					case "Swap":
						refuseKind = ok(prop.among.length === 0 || prop.among.includes(op.value))
						break
					default:
						refuseKind = ok(op.value.length <= CONTENT_LIMIT)
				}
			}
			if (refuseKind !== undefined) {
				return refuse(refuseKind)
			}
			// a swap draws what it names: a live component, and (checked after it is held) no
			// drawing that never ends
			if (prop._tag === "Swap" && op.value !== null) {
				const as = canvas.layers.get(op.value)
				if (as === undefined || as.deleted || !as.component || as.kind !== "frame") {
					return refuse("NotAComponent")
				}
			}
			const heldGiven = (held: Canvas) =>
				op.value !== null && anyDrawsItself(held, instance.id)
					? refuse("InsideItself")
					: applied(held)
			// the value is held in the instance's own given, or in the part's change
			if (op.part === "") {
				const given = new Map(instance.given)
				if (op.value === null) {
					given.delete(op.prop)
				} else {
					given.set(op.prop, op.value)
				}
				return heldGiven(withLayer(canvas, op.id, { ...instance, given }))
			}
			const was2 = instance.parts.get(op.part)
			const given = new Map(was2?.given ?? [])
			if (op.value === null) {
				given.delete(op.prop)
			} else {
				given.set(op.prop, op.value)
			}
			const next: Writable<PartOverride> = { ...was2 }
			if (given.size === 0) {
				delete next.given
			} else {
				next.given = given
			}
			// a change that nothing says any more leaves, so the map stays small
			const holds =
				next.styles === undefined &&
				next.content === undefined &&
				next.runs === undefined &&
				next.hidden === undefined &&
				next.master === undefined &&
				next.given === undefined
			return heldGiven(withParts(canvas, op.id, instance, op.part, holds ? undefined : next))
		}
		case "SetPartStyle":
		case "SetPartLayer": {
			const instance = canvas.layers.get(op.layer)
			if (instance === undefined || instance.deleted || instance.master === null) {
				return refuse("NotAnInstance")
			}
			const at = partAt(canvas, instance, op.part)
			if (at === undefined) {
				return refuse("NotAPart")
			}
			const was = instance.parts.get(op.part)
			const wasSlot =
				op._tag === "SetPartStyle"
					? (was?.styles?.get(op.prop) ?? null)
					: op.slot === "content"
						? (was?.content ?? null)
						: op.slot === "hidden"
							? was?.hidden === undefined
								? null
								: was.hidden
									? "1"
									: ""
							: (was?.master ?? null)
			if (op._tag === "SetPartLayer" && op.slot === "content" && op.beforeRuns !== undefined) {
				if (!sameRuns(op.beforeRuns, was?.runs)) {
					return refuse("Changed")
				}
			}
			if (op.strict === true && wasSlot !== (op.before ?? null)) {
				return refuse("Changed")
			}
			// a change that nothing says any more leaves, so the map stays small
			const made = (change: Writable<PartOverride>): PartOverride | undefined => {
				const next: Writable<PartOverride> = {}
				if (change.styles !== undefined && change.styles.size > 0) {
					next.styles = change.styles
				}
				if (change.content !== undefined) {
					next.content = change.content
				}
				if (change.runs !== undefined) {
					next.runs = change.runs
				}
				if (change.hidden !== undefined) {
					next.hidden = change.hidden
				}
				if (change.master !== undefined) {
					next.master = change.master
				}
				if (change.given !== undefined && change.given.size > 0) {
					next.given = change.given
				}
				return next.styles === undefined &&
					next.content === undefined &&
					next.runs === undefined &&
					next.hidden === undefined &&
					next.master === undefined &&
					next.given === undefined
					? undefined
					: next
			}
			if (op._tag === "SetPartStyle") {
				if (op.value !== null && op.value !== TAKEN && !checkStyle(op.prop, op.value, mayLoad)) {
					return refuse(notAColour(op.prop, op.value) ? "NotAColour" : "BadStyle")
				}
				if (
					op.value !== null &&
					op.value !== TAKEN &&
					!playsWhatIsThere(canvas, op.prop, op.value)
				) {
					return refuse("NoMotion")
				}
				const styles = new Map(was?.styles ?? [])
				if (op.value === null) {
					styles.delete(op.prop)
				} else {
					styles.set(op.prop, op.value)
				}
				const change: Writable<PartOverride> = { ...was }
				if (styles.size === 0) {
					delete change.styles
				} else {
					change.styles = styles
				}
				return applied(withParts(canvas, op.id, instance, op.part, made(change)))
			}
			if (op.slot === "content") {
				if (op.value !== null && !holdsContent(at.layer.kind, op.value)) {
					return refuse("BadValue")
				}
				const runs = op.runs ?? []
				if (runs.length > 0 && at.layer.kind !== "text") {
					return refuse("BadKind")
				}
				if (!checkRuns(op.value ?? "", runs)) {
					return refuse("BadStyle")
				}
				const change: Writable<PartOverride> = { ...was }
				if (op.value === null) {
					delete change.content
					delete change.runs
				} else {
					change.content = op.value
					if (runs.length === 0) {
						delete change.runs
					} else {
						change.runs = runs
					}
				}
				return applied(withParts(canvas, op.id, instance, op.part, made(change)))
			}
			if (op.slot === "hidden") {
				const value = op.value === null ? undefined : flag(op.value)
				if (op.value !== null && value === undefined) {
					return refuse("BadValue")
				}
				const change: Writable<PartOverride> = { ...was }
				if (value === undefined) {
					delete change.hidden
				} else {
					change.hidden = value
				}
				return applied(withParts(canvas, op.id, instance, op.part, made(change)))
			}
			// a swap: null takes it back; a component's id draws the part as it from now on
			if (op.value !== null) {
				if (op.value === "") {
					return refuse("BadValue")
				}
				const as = canvas.layers.get(op.value)
				if (as === undefined || as.deleted || !as.component || as.kind !== "frame") {
					return refuse("NotAComponent")
				}
				const change: Writable<PartOverride> = { ...was, master: op.value }
				const swapped = withParts(canvas, op.id, instance, op.part, made(change))
				return anyDrawsItself(swapped, instance.id) ? refuse("InsideItself") : applied(swapped)
			}
			const change: Writable<PartOverride> = { ...was }
			delete change.master
			return applied(withParts(canvas, op.id, instance, op.part, made(change)))
		}
		case "SetStyle": {
			const layer = canvas.layers.get(op.layer)
			if (layer === undefined) {
				return refuse("NotThere")
			}
			if (op.strict === true && (layer.styles.get(op.prop) ?? null) !== (op.before ?? null)) {
				return refuse("Changed")
			}
			const styles = new Map(layer.styles)
			if (op.value === null) {
				// taking off a property that is on no list is still taking nothing off
				if (!isStyleKey(op.prop)) {
					return refuse("BadStyle")
				}
				styles.delete(op.prop)
			} else {
				if (!checkStyle(op.prop, op.value, mayLoad)) {
					return refuse(notAColour(readKey(op.prop).prop, op.value) ? "NotAColour" : "BadStyle")
				}
				if (!playsWhatIsThere(canvas, op.prop, op.value)) {
					return refuse("NoMotion")
				}
				styles.set(op.prop, op.value)
			}
			// a text whose type no longer matches its style no longer claims it
			const style =
				layer.textStyle === null ? null : valueOf(canvas.textStyles.get(layer.textStyle))
			const keeps =
				style === null ||
				!TEXT_STYLE_LONGHANDS.has(op.prop) ||
				TEXT_STYLE_PARTS.every((part) => styles.get(TEXT_STYLE_PROPS[part]) === style[part])
			return applied(
				withLayer(canvas, op.id, { ...layer, styles, textStyle: keeps ? layer.textStyle : null }),
			)
		}
		case "RenameMode": {
			const { from, to } = op
			if (
				!isModeName(from) ||
				from === DARK ||
				(to !== null && (!isModeName(to) || to === DARK || to === from))
			) {
				return refuse("BadValue")
			}
			const current = modeRenamed(canvas, from, to)
			if (
				typeof current === "string" ||
				!sameModes(current.values, op.values) ||
				current.frames.length !== op.frames.length ||
				(to !== null && tokensOf(canvas).some((token) => valueIn(token, to) !== undefined))
			) {
				return refuse("Changed")
			}
			const expected = new Set(op.frames.map(({ layer, part }) => JSON.stringify([layer, part])))
			// Validate the final palette, never an intermediate one with both names at the limit.
			const tokens = new Map(canvas.tokens)
			for (const [name, value] of Object.entries(current.values)) {
				const token = tokens.get(name)
				if (token === undefined) {
					return refuse("Changed")
				}
				const { modes: _, ...rest } = token
				tokens.set(name, {
					...rest,
					...valuesAfter(token, { modes: { [from]: null, ...(to !== null && { [to]: value }) } }),
				})
			}
			let next: Canvas = { ...canvas, tokens }
			if (refusedModes(tokensOf(next)) !== undefined) {
				return refuse("BadStyle")
			}
			for (const { layer, part } of current.frames) {
				if (!expected.has(JSON.stringify([layer, part]))) {
					return refuse("Changed")
				}
				const base = { id: op.id, layer, prop: "mode", value: to }
				const result = apply(
					{ ...next, seen: empty.seen },
					part === undefined
						? { ...base, _tag: "SetStyle" }
						: { ...base, _tag: "SetPartStyle", part },
					mayLoad,
				)
				if (result.outcome !== "applied") {
					return refuse(result.outcome)
				}
				next = result.canvas
			}
			return applied({ ...next, seen: new Set(canvas.seen).add(op.id) })
		}
		case "SetToken": {
			if (!TOKEN_NAME.test(op.token)) {
				return refuse("BadValue")
			}
			const held = canvas.tokens.get(op.token)
			const was = held === undefined || held.deleted ? null : held.value
			if (op.patch === true) {
				if (
					held === undefined ||
					held.deleted ||
					op.value === null ||
					(op.description !== undefined && op.beforeDescription !== (held.description ?? "")) ||
					(op.dark !== undefined && op.beforeDark !== (held.dark ?? null)) ||
					Object.keys(op.modes ?? {}).some(
						(mode) =>
							valueIn(held, mode) !==
							(Object.hasOwn(op.beforeModes ?? {}, mode) ? op.beforeModes?.[mode] : undefined),
					)
				) {
					return refuse("Changed")
				}
				return apply(canvas, { ...op, patch: undefined, strict: false, value: held.value }, mayLoad)
			}
			if (
				op.strict === true &&
				(was !== (op.before ?? null) ||
					(op.beforeDescription !== undefined &&
						op.beforeDescription !== (was === null ? "" : (held?.description ?? ""))) ||
					(op.beforeDark !== undefined &&
						op.beforeDark !== (was === null ? null : (held?.dark ?? null))) ||
					(op.beforeModes !== undefined &&
						!sameModes(op.beforeModes, was === null ? undefined : held?.modes)))
			) {
				return refuse("Changed")
			}
			if (op.value === null) {
				return held === undefined || held.deleted
					? refuse("NotThere")
					: applied(withToken(canvas, op.id, { ...held, deleted: true }))
			}
			if (!checkTokenValue(op.value)) {
				return refuse("BadStyle")
			}
			if (op.modes !== undefined && Object.hasOwn(op.modes, DARK)) {
				return refuse("BadValue")
			}
			const byMode = valuesAfter(was === null ? undefined : held, op)
			if (![byMode.dark ?? "x", ...Object.values(byMode.modes ?? {})].every(checkTokenValue)) {
				return refuse("BadStyle")
			}
			const tokens = tokensOf(canvas)
			if (
				[byMode, ...tokens].some(({ dark, modes }) => dark !== undefined || modes !== undefined) &&
				refusedModes([
					...tokens.filter((token) => token.name !== op.token),
					{ name: op.token, value: op.value, ...byMode },
				]) !== undefined
			) {
				return refuse("BadStyle")
			}
			const description = op.description ?? (was === null ? "" : (held?.description ?? ""))
			return applied(
				withToken(canvas, op.id, {
					name: op.token,
					value: op.value,
					...(description !== "" && { description }),
					...byMode,
					deleted: false,
				}),
			)
		}
		case "SetTextStyle": {
			if (!TOKEN_NAME.test(op.style)) {
				return refuse("BadValue")
			}
			const held = canvas.textStyles.get(op.style)
			if (op.strict === true && !sameValue(valueOf(held), op.before ?? null)) {
				return refuse("Changed")
			}
			const users = [...canvas.layers.values()].filter((layer) => layer.textStyle === op.style)
			if (op.value === null) {
				if (held === undefined || held.deleted) {
					return refuse("NotThere")
				}
				// its texts keep the type they show, and no longer name it
				return applied(
					users.reduce(
						(changed, layer) => withLayer(changed, op.id, { ...layer, textStyle: null }),
						withTextStyle(canvas, op.id, { ...held, deleted: true }),
					),
				)
			}
			const value = op.value
			if (
				!TEXT_STYLE_PARTS.every((part) =>
					checkStyle(TEXT_STYLE_PROPS[part], value[part], loadsNothing),
				)
			) {
				return refuse("BadStyle")
			}
			return applied(
				users
					.filter((layer) => !layer.deleted)
					.reduce(
						(changed, layer) =>
							withLayer(changed, op.id, { ...layer, styles: writtenThrough(layer.styles, value) }),
						withTextStyle(canvas, op.id, { name: op.style, ...value, deleted: false }),
					),
			)
		}
		case "SetMotion": {
			if (!isMotionName(op.motion)) {
				return refuse("BadValue")
			}
			const held = canvas.motions.get(op.motion)
			const was = held === undefined || held.deleted ? null : held.steps
			if (op.strict === true && !sameSteps(was, op.before ?? null)) {
				return refuse("Changed")
			}
			if (op.steps === null) {
				return held === undefined || held.deleted
					? refuse("NotThere")
					: playedBy(canvas, op.motion).length > 0
						? refuse("MotionInUse")
						: applied(withMotion(canvas, op.id, { ...held, deleted: true }))
			}
			if (!checkSteps(op.steps)) {
				return refuse("BadStyle")
			}
			return was === null && motionsOf(canvas).length >= MOTION_LIMIT
				? refuse("BadValue")
				: applied(withMotion(canvas, op.id, { name: op.motion, steps: op.steps, deleted: false }))
		}
		case "SetFont": {
			if (!checkFamily(op.family)) {
				return refuse("BadValue")
			}
			const held = canvas.fonts.get(op.family)
			const was = held === undefined || held.deleted ? null : held.file
			const drew = was === null ? undefined : held?.faces
			if (
				op.strict === true &&
				(was !== (op.before ?? null) ||
					(op.beforeFaces !== undefined && !sameFaces(drew, op.beforeFaces ?? undefined)))
			) {
				return refuse("Changed")
			}
			if (op.file === null) {
				return held === undefined || held.deleted
					? refuse("NotThere")
					: applied(withFont(canvas, op.id, { ...held, deleted: true }))
			}
			// a font is drawn from files of this design's, as an image is
			const faces = op.faces
			return [op.file, ...(faces?.files ?? []).map((each) => each.file)].every(mayLoad) &&
				(faces === undefined || faces.files[0]?.file === op.file)
				? applied(
						withFont(canvas, op.id, {
							family: op.family,
							file: op.file,
							...(faces !== undefined && { faces }),
							deleted: false,
						}),
					)
				: refuse("BadValue")
		}
	}
}

/** Applies ops in order; the outcomes line up with the ops. */
export const applyAll = (
	canvas: Canvas,
	ops: ReadonlyArray<Op>,
	mayLoad: MayLoad = loadsNothing,
) => {
	let now = canvas
	const outcomes: Array<Outcome> = []
	for (const op of ops) {
		const result = apply(now, op, mayLoad)
		now = result.canvas
		outcomes.push(result.outcome)
	}
	return { canvas: now, outcomes }
}

// ---- Reading --------------------------------------------------------------------------------

const byPlace = <A extends { readonly place: string; readonly id: string }>(
	one: A,
	other: A,
): number =>
	one.place < other.place ? -1 : one.place > other.place ? 1 : one.id < other.id ? -1 : 1

/** The motions kept, by name. */
export const motionsOf = (canvas: Canvas): ReadonlyArray<Motion> =>
	[...canvas.motions.values()]
		.filter((motion) => !motion.deleted)
		.toSorted((one, other) => (one.name < other.name ? -1 : 1))

/** The tokens kept, by name. */
export const tokensOf = (canvas: Canvas): ReadonlyArray<Token> =>
	[...canvas.tokens.values()]
		.filter((token) => !token.deleted)
		.sort((one, other) => (one.name < other.name ? -1 : 1))

/** The fonts carried, by family. */
export const fontsOf = (canvas: Canvas): ReadonlyArray<Font> =>
	[...canvas.fonts.values()]
		.filter((font) => !font.deleted)
		.sort((one, other) => (one.family < other.family ? -1 : 1))

/** The text styles kept, by name. */
export const textStylesOf = (canvas: Canvas): ReadonlyArray<TextStyle> =>
	[...canvas.textStyles.values()]
		.filter((style) => !style.deleted)
		.sort((one, other) => (one.name < other.name ? -1 : 1))

/** The pages shown, in order. */
export const pagesOf = (canvas: Canvas): ReadonlyArray<Page> =>
	[...canvas.pages.values()].filter((page) => !page.deleted).sort(byPlace)

/** The layers shown directly in a home, in order: the back one first. */
export const layersIn = (canvas: Canvas, home: Home): ReadonlyArray<Layer> =>
	[...canvas.layers.values()]
		.filter((layer) => !layer.deleted && sameHome(homeOf(layer), home))
		.sort(byPlace)

/** The page a layer is on: its own when it is a top layer, else its frame's. */
export const pageOf = (canvas: Canvas, id: string): string | undefined => {
	let at = canvas.layers.get(id)
	for (let steps = 0; at !== undefined && steps <= canvas.layers.size; steps += 1) {
		if (at.parent === null) {
			return at.page ?? undefined
		}
		at = canvas.layers.get(at.parent)
	}
	return undefined
}
