import { Effect, Schema } from "effect"
import { placeBetween } from "./Body.ts"
import {
	apply,
	ComponentSource,
	DRAWN_APART,
	layersIn,
	partAt,
	pagesOf as pagesIn,
	PropDefJson,
	TEXT_STYLE_PARTS,
	TEXT_STYLE_PROPS,
	motionsOf as motionsInCanvas,
	tokensOf as tokensInCanvas,
} from "./Canvas.ts"
import type { Canvas, Home, Layer, Op, PartOverride, Writable } from "./Canvas.ts"
import { DRAWN_MOST, drawnCount, withWords } from "./Instances.ts"
import { DESCRIPTION_LIMIT } from "./ThemeCss.ts"
import { fromHtml, pageHtml } from "./CanvasHtml.ts"
import { outlineOf } from "./CanvasOutline.ts"
import type { Drawn } from "./CanvasHtml.ts"
import { flagged, partOps, stepsTo } from "./DrawnInstances.ts"
import { drawnMoving, motionsBrought, motionsPlayed } from "./DrawnMotions.ts"
import type { Moved } from "./DrawnMotions.ts"
import { drawnWith, renamer, tokensBrought } from "./DrawnTokens.ts"
import type { Themed } from "./ThemeCss.ts"
import {
	canvasOf,
	dropOld,
	dropUnnamed,
	fontsOf,
	hasVersion,
	HeadRow,
	keepVersion,
	VERSION_BYTES,
	versionBytes,
	versionText,
	layersOf,
	opened,
	sameGiven,
	sameParts,
	motionsOf,
	textStylesOf,
	pagesOf,
	tokensOf,
	versionOf,
} from "./CanvasStore.ts"
import { copiedFromIn, pasting } from "./CopiedWords.ts"
import { MotionStep } from "./Motion.ts"
import { FontFaces, fontSources } from "./FontFile.ts"
import { copyOps, placeAfter } from "./DesignWrites.ts"
import { docType, SITTING } from "./Docs.ts"
import type { Docs } from "./Docs.ts"
import { lookedAt } from "./Looks.ts"
import { stands } from "./Records.ts"
import type { Records } from "./Records.ts"
import { refusal } from "./Refused.ts"
import { Run, sameRuns } from "./Runs.ts"
import { rows, tryOut } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import { givenOnOneLine } from "./Values.ts"
import type { Actor } from "./Values.ts"
import { NOT_A_COLOUR } from "./ColourText.ts"
import { personOnly } from "./People.ts"

/**
 * Design files: a row of docs whose kind is "design", with a canvas for a body. The row is
 * placed, moved, put away and found by Docs.ts; this keeps the canvas (Canvas.ts is its
 * engine): its pages and layers in tables, changed by ops, each checked by the engine before
 * it is written.
 *
 * A screen sends the ops it made with the edit count it holds, and is answered the pages and
 * layers changed since, so two screens on one file stay in step by each asking after the
 * workspace's pulse moves.
 */

const Name = Schema.String.check(Schema.isMaxLength(256))
const Place = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(64))
const Part = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100))

/** Where a layer is: straight on a page, or in a frame. */
export const CanvasHome = Schema.Union([
	Schema.Struct({ page: Part }),
	Schema.Struct({ parent: Part }),
])

const strict = { strict: Schema.optional(Schema.Boolean) }

const StyleValue = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200))

/** What a text style sets: each of the five type longhands. */
export const TextStyleValue = Schema.Struct({
	fontFamily: StyleValue,
	fontSize: StyleValue,
	fontWeight: StyleValue,
	lineHeight: StyleValue,
	letterSpacing: StyleValue,
})

/** What each change says, without the id it is sent under. */
const CHANGES = {
	AddPage: { page: Part, name: Name, place: Place },
	SetPage: {
		page: Part,
		slot: Schema.Literals(["name", "place", "deleted", "background", "guides"]),
		value: Schema.String,
		before: Schema.optional(Schema.String),
		...strict,
	},
	AddLayer: {
		layer: Part,
		kind: Schema.String.check(Schema.isMaxLength(40)),
		home: CanvasHome,
		place: Place,
		name: Schema.optional(Name),
		content: Schema.optional(Schema.String),
		runs: Schema.optional(Schema.Array(Run)),
		styles: Schema.optional(Schema.Record(Schema.String, Schema.String)),
		/** a frame of its own about what is added: left out, none */
		around: Schema.optional(Schema.Boolean),
	},
	MoveLayer: {
		layer: Part,
		home: CanvasHome,
		place: Place,
		before: Schema.optional(Schema.Struct({ home: CanvasHome, place: Place })),
		...strict,
	},
	SetLayer: {
		layer: Part,
		slot: Schema.Literals([
			"name",
			"content",
			"master",
			"textStyle",
			"link",
			"guides",
			"exportSettings",
			"deleted",
			"hidden",
			"locked",
			"component",
			"opening",
			"props",
			"source",
		]),
		value: Schema.String,
		runs: Schema.optional(Schema.Array(Run)),
		before: Schema.optional(Schema.String),
		beforeRuns: Schema.optional(Schema.Array(Run)),
		...strict,
	},
	SetStyle: {
		layer: Part,
		prop: Schema.String.check(Schema.isMaxLength(64)),
		value: Schema.NullOr(Schema.String),
		before: Schema.optional(Schema.NullOr(Schema.String)),
		...strict,
	},
	SetPartStyle: {
		layer: Part,
		/** the layer of the instance's component, as it is drawn: its path from the instance */
		part: Schema.String.check(Schema.isMaxLength(200)),
		prop: Schema.String.check(Schema.isMaxLength(64)),
		value: Schema.NullOr(Schema.String),
		before: Schema.optional(Schema.NullOr(Schema.String)),
		...strict,
	},
	SetPartLayer: {
		layer: Part,
		part: Schema.String.check(Schema.isMaxLength(200)),
		slot: Schema.Literals(["content", "hidden", "master"]),
		value: Schema.NullOr(Schema.String),
		runs: Schema.optional(Schema.Array(Run)),
		before: Schema.optional(Schema.NullOr(Schema.String)),
		beforeRuns: Schema.optional(Schema.Array(Run)),
		...strict,
	},
	SetGiven: {
		layer: Part,
		/** the instance whose values are set: "" for the layer itself, else the path of the
		 * nested instance inside its drawing */
		part: Schema.String.check(Schema.isMaxLength(200)),
		prop: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(64)),
		value: Schema.NullOr(Schema.String),
		before: Schema.optional(Schema.NullOr(Schema.String)),
		...strict,
	},
	SetToken: {
		token: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(40)),
		value: Schema.NullOr(Schema.String),
		dark: Schema.optional(Schema.NullOr(Schema.String)),
		beforeDark: Schema.optional(Schema.NullOr(Schema.String)),
		/** its values in other modes, null taking one away; a mode left out keeps what it had */
		modes: Schema.optional(Schema.Record(Schema.String, Schema.NullOr(Schema.String))),
		beforeModes: Schema.optional(Schema.Record(Schema.String, Schema.String)),
		/** what it is for; "" says nothing, and left out, what was said stays */
		description: Schema.optional(Schema.String.check(Schema.isMaxLength(DESCRIPTION_LIMIT))),
		before: Schema.optional(Schema.NullOr(Schema.String)),
		...strict,
	},
	SetFont: {
		family: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(40)),
		/** the font file's address, /api/files/ and its id; null deletes the font */
		file: Schema.NullOr(Schema.String.check(Schema.isMaxLength(200))),
		/** the family's files, `file` the first, and what they can do; left out, `file` is all of it */
		faces: Schema.optional(FontFaces),
		before: Schema.optional(Schema.NullOr(Schema.String)),
		beforeFaces: Schema.optional(Schema.NullOr(FontFaces)),
		...strict,
	},
	SetTextStyle: {
		style: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(40)),
		/** null deletes the style */
		value: Schema.NullOr(TextStyleValue),
		before: Schema.optional(Schema.NullOr(TextStyleValue)),
		...strict,
	},
	SetMotion: {
		motion: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(40)),
		/** null deletes the motion */
		steps: Schema.NullOr(Schema.Array(MotionStep)),
		before: Schema.optional(Schema.NullOr(Schema.Array(MotionStep))),
		...strict,
	},
} as const

/** One change to one part of a canvas, before it has an id: what a screen decides. See Canvas.ts. */
export const CanvasChange = Schema.Union([
	Schema.TaggedStruct("AddPage", CHANGES.AddPage),
	Schema.TaggedStruct("SetPage", CHANGES.SetPage),
	Schema.TaggedStruct("AddLayer", CHANGES.AddLayer),
	Schema.TaggedStruct("MoveLayer", CHANGES.MoveLayer),
	Schema.TaggedStruct("SetLayer", CHANGES.SetLayer),
	Schema.TaggedStruct("SetStyle", CHANGES.SetStyle),
	Schema.TaggedStruct("SetPartStyle", CHANGES.SetPartStyle),
	Schema.TaggedStruct("SetPartLayer", CHANGES.SetPartLayer),
	Schema.TaggedStruct("SetGiven", CHANGES.SetGiven),
	Schema.TaggedStruct("SetToken", CHANGES.SetToken),
	Schema.TaggedStruct("SetFont", CHANGES.SetFont),
	Schema.TaggedStruct("SetTextStyle", CHANGES.SetTextStyle),
	Schema.TaggedStruct("SetMotion", CHANGES.SetMotion),
])
/** A change as it is sent: under an id, so one sent again is applied once. */
export const CanvasOp = Schema.Union([
	Schema.TaggedStruct("AddPage", { id: Part, ...CHANGES.AddPage }),
	Schema.TaggedStruct("SetPage", { id: Part, ...CHANGES.SetPage }),
	Schema.TaggedStruct("AddLayer", { id: Part, ...CHANGES.AddLayer }),
	Schema.TaggedStruct("MoveLayer", { id: Part, ...CHANGES.MoveLayer }),
	Schema.TaggedStruct("SetLayer", { id: Part, ...CHANGES.SetLayer }),
	Schema.TaggedStruct("SetStyle", { id: Part, ...CHANGES.SetStyle }),
	Schema.TaggedStruct("SetPartStyle", { id: Part, ...CHANGES.SetPartStyle }),
	Schema.TaggedStruct("SetPartLayer", { id: Part, ...CHANGES.SetPartLayer }),
	Schema.TaggedStruct("SetGiven", { id: Part, ...CHANGES.SetGiven }),
	Schema.TaggedStruct("SetToken", { id: Part, ...CHANGES.SetToken }),
	Schema.TaggedStruct("SetFont", { id: Part, ...CHANGES.SetFont }),
	Schema.TaggedStruct("SetTextStyle", { id: Part, ...CHANGES.SetTextStyle }),
	Schema.TaggedStruct("SetMotion", { id: Part, ...CHANGES.SetMotion }),
])

export const CanvasOutcome = Schema.Literals([
	"applied",
	"nothing",
	"Changed",
	"NotThere",
	"AlreadyThere",
	"BadKind",
	"InsideItself",
	"NotAFrame",
	"TopNotAFrame",
	"BadStyle",
	"NotAColour",
	"NoMotion",
	"MotionInUse",
	"BadValue",
	"BadImage",
	"NotAComponent",
	"InInstance",
	"ComponentInInstance",
	"HasInstances",
	"NotAnInstance",
	"NotAPart",
	"NotAnOpening",
	"NotAProp",
	"BadProps",
])

const PageTold = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	place: Schema.String,
	deleted: Schema.Boolean,
	/** left out for a page with none: a screen from before pages had one reads it the same */
	background: Schema.optional(Schema.String),
	/** the page's ruler guides as text, left out when it has none */
	guides: Schema.optional(Schema.String),
})

/** What one instance change of a drawn layer says, as it is told over the wire. */
const PartChangesTold = Schema.Struct({
	styles: Schema.optional(Schema.Record(Schema.String, Schema.String)),
	content: Schema.optional(Schema.String),
	runs: Schema.optional(Schema.Array(Run)),
	hidden: Schema.optional(Schema.Boolean),
	master: Schema.optional(Schema.String),
	given: Schema.optional(Schema.Record(Schema.String, Schema.String)),
})
type PartChangesTold = typeof PartChangesTold.Type

export type LayerTold = typeof LayerTold.Type

export const LayerTold = Schema.Struct({
	id: Schema.String,
	// any word: a page from before a kind was added still reads a design that has one
	kind: Schema.String,
	page: Schema.NullOr(Schema.String),
	parent: Schema.NullOr(Schema.String),
	place: Schema.String,
	name: Schema.String,
	content: Schema.String,
	/** how parts of a text's words are drawn (Runs.ts); left out, all alike */
	runs: Schema.optional(Schema.Array(Run)),
	deleted: Schema.Boolean,
	hidden: Schema.Boolean,
	locked: Schema.Boolean,
	// a page newer than the server meets answers from before components (Api.ts)
	component: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
	// and before slots
	opening: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
	// and before a frame could be made of its own about what was added on empty canvas
	around: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
	master: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** what an instance changes of each layer its component draws, by path; left out, nothing */
	parts: Schema.optional(
		Schema.Record(Schema.String, PartChangesTold).pipe(
			Schema.withDecodingDefaultKey(Effect.succeed({})),
		),
	),
	/** an instance's values for its component's props, by prop id; left out, none */
	given: Schema.optional(
		Schema.Record(Schema.String, Schema.String).pipe(
			Schema.withDecodingDefaultKey(Effect.succeed({})),
		),
	),
	/** for a component, the inputs its instances may set, as the door wrote them; left out, none */
	props: Schema.optional(Schema.Array(PropDefJson)),
	/** for a component, where it lives in code; left out, none */
	source: Schema.optional(Schema.NullOr(ComponentSource)),
	styles: Schema.Record(Schema.String, Schema.String),
	// and before text styles
	textStyle: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	// and before links
	link: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	// and before layout guides: left out, none
	guides: Schema.optional(Schema.NullOr(Schema.String)),
	exportSettings: Schema.optional(Schema.NullOr(Schema.String)),
})

/** One change of a drawn layer, as the engine holds it: its maps made. */
const engineChange = (change: PartChangesTold): PartOverride => {
	const made: Writable<PartOverride> = {}
	if (change.styles !== undefined) {
		made.styles = new Map(Object.entries(change.styles))
	}
	if (change.content !== undefined) {
		made.content = change.content
	}
	if (change.runs !== undefined) {
		made.runs = change.runs
	}
	if (change.hidden !== undefined) {
		made.hidden = change.hidden
	}
	if (change.master !== undefined) {
		made.master = change.master
	}
	if (change.given !== undefined) {
		made.given = new Map(Object.entries(change.given))
	}
	return made
}

/** One change of a drawn layer, as it is told: its maps said as records. */
const toldChange = (change: PartOverride): PartChangesTold => {
	const said: Writable<PartChangesTold> = {}
	if (change.styles !== undefined) {
		said.styles = Object.fromEntries(change.styles)
	}
	if (change.content !== undefined) {
		said.content = change.content
	}
	if (change.runs !== undefined) {
		said.runs = [...change.runs]
	}
	if (change.hidden !== undefined) {
		said.hidden = change.hidden
	}
	if (change.master !== undefined) {
		said.master = change.master
	}
	if (change.given !== undefined) {
		said.given = Object.fromEntries(change.given)
	}
	return said
}

/** A layer as it is told, as the engine holds it: its maps made, what is left out made none. */
export const engineLayer = (layer: LayerTold): Layer => ({
	...layer,
	guides: layer.guides ?? null,
	styles: new Map(Object.entries(layer.styles)),
	given: new Map(Object.entries(layer.given ?? {})),
	props: layer.props ?? [],
	source: layer.source ?? null,
	parts: new Map(
		Object.entries(layer.parts ?? {}).map(([path, change]) => [path, engineChange(change)]),
	),
})

/** A layer as the engine holds it, as it is told: its maps said as records, none left out. */
export const toldLayer = (layer: Layer): LayerTold => ({
	...layer,
	styles: Object.fromEntries(layer.styles),
	given: Object.fromEntries(layer.given),
	parts: Object.fromEntries([...layer.parts].map(([path, change]) => [path, toldChange(change)])),
})

/** A token of the file: a value its layers share by name. */
const TokenTold = Schema.Struct({
	name: Schema.String,
	value: Schema.String,
	dark: Schema.optional(Schema.String),
	modes: Schema.optional(Schema.Record(Schema.String, Schema.String)),
	description: Schema.optional(Schema.String),
	deleted: Schema.Boolean,
})

/** A font the file carries: a family its layers use, drawn from a file of the design's. */
const FontTold = Schema.Struct({
	family: Schema.String,
	file: Schema.String,
	/** its files, once they have been read (FontFile.ts) */
	faces: Schema.optional(FontFaces),
	deleted: Schema.Boolean,
})

/** A text style of the file: the type its texts share by name. */
const TextStyleTold = Schema.Struct({
	name: Schema.String,
	...TextStyleValue.fields,
	deleted: Schema.Boolean,
})

/** A motion of the file: keyframes its layers play by name. */
const MotionTold = Schema.Struct({
	name: Schema.String,
	steps: Schema.Array(MotionStep),
	deleted: Schema.Boolean,
})

/** What an edit of a canvas answers: each op's outcome, and what the caller lacks. */
export const CanvasEdited = Schema.Struct({
	outcomes: Schema.Array(CanvasOutcome),
	/** the file's edit count now: what the caller holds from here */
	seq: Schema.Int,
	/** the pages and layers changed since the count the caller held; the deleted among them say so */
	pages: Schema.Array(PageTold),
	layers: Schema.Array(LayerTold),
	/** the tokens changed since that count, the same way */
	tokens: Schema.Array(TokenTold),
	/** and the fonts; a page newer than the server meets answers from before fonts (Api.ts) */
	fonts: Schema.Array(FontTold).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
	/** and the text styles, the same way */
	textStyles: Schema.Array(TextStyleTold).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
	/** and the motions, the same way */
	motions: Schema.Array(MotionTold).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
})
export type CanvasEdited = typeof CanvasEdited.Type

/** What a caller holds of a canvas, by id: the told replace the held, the gone leave. */
const merged = <A extends { readonly deleted: boolean }>(
	held: ReadonlyArray<A>,
	told: ReadonlyArray<A>,
	idOf: (each: A) => string,
): ReadonlyArray<A> => {
	const by = new Map(held.map((each) => [idOf(each), each]))
	for (const each of told) {
		if (each.deleted) {
			by.delete(idOf(each))
		} else {
			by.set(idOf(each), each)
		}
	}
	return [...by.values()]
}

/**
 * A canvas held, brought up to date by what an edit told since its count: what a caller that
 * asks with `since` keeps, so it is sent only what changed. The result is what asking from 0
 * would answer: nothing deleted in it.
 */
export const mergeTold = (held: CanvasEdited, told: CanvasEdited): CanvasEdited => ({
	outcomes: told.outcomes,
	seq: told.seq,
	pages: merged(held.pages, told.pages, (page) => page.id),
	layers: merged(held.layers, told.layers, (layer) => layer.id),
	tokens: merged(held.tokens, told.tokens, (token) => token.name),
	fonts: merged(held.fonts, told.fonts, (font) => font.family),
	textStyles: merged(held.textStyles, told.textStyles, (style) => style.name),
	motions: merged(held.motions, told.motions, (motion) => motion.name),
})

/** The most ops one call carries: a pasted screen of layers fits, a whole file does not. */
export const CANVAS_OPS = 500

/** The ops that can make the drawing grow by an instance of an instance. */
const drawsMore = (op: Op): boolean =>
	(op._tag === "SetLayer" && (op.slot === "master" || op.slot === "props")) ||
	(op._tag === "SetGiven" && op.value !== null) ||
	(op._tag === "SetPartLayer" && op.slot === "master")

/** Why HTML could not be read, in words for whoever wrote it. */
const UNREAD = {
	TooMany: "That is too much to draw at once: 2000 elements at most. Draw it in parts.",
	TooDeep: "That is nested too deep: 40 levels at most.",
	Unclosed: "The HTML ends inside a tag: close it and send it again.",
} as const

/** The most HTML one drawing takes. */
export const HTML_LIMIT = 400_000

/** What drawing HTML answers: the layers added straight in the home, and the styles left out. */
export const CanvasPasted = Schema.Struct({
	layers: Schema.Array(Schema.String),
	left: Schema.Array(Schema.String),
})
export type CanvasPasted = typeof CanvasPasted.Type

export const ComparisonTarget = Schema.Union([
	Schema.TaggedStruct("Version", { mark: Schema.Int, shown: Schema.Int }),
	Schema.TaggedStruct("Agent", { seq: Schema.Int }),
])
export const SavedPair = Schema.Struct({
	before: Schema.String,
	after: Schema.String,
	from: Schema.Int,
	to: Schema.Int,
})

/** How many versions of one design may have a label: each is a canvas whole, kept for good. */
const LABELS_MOST = 100

/** The most characters a version's label holds. */
export const VERSION_LABEL_MOST = 100

/** A version's label as a caller sends it: empty words take the label off. */
export const VersionLabel = givenOnOneLine(
	Schema.String.check(Schema.isMaxLength(VERSION_LABEL_MOST)),
)

/** A version of a canvas that can be shown again. */
export const CanvasVersion = Schema.Struct({
	mark: Schema.Int,
	by: Schema.String,
	at: Schema.Int,
	/** it is the version the canvas shows now */
	shown: Schema.Boolean,
	/** an Undo or a Redo put it on the canvas last, not an edit or a bringing back */
	undid: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
	/** what someone called it: it is kept until the label is taken off */
	label: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
})
export type CanvasVersion = typeof CanvasVersion.Type

/** An edit a bot made to a canvas, as the design page lists it for a person to look over. */
export const AgentEdit = Schema.Struct({
	/** its line of history: undoing it is undoing this */
	seq: Schema.Int,
	bot: Schema.String,
	/** the person it worked for */
	for: Schema.NullOr(Schema.String),
	at: Schema.Int,
	/** what it did to the layers, by name: "Hero and Card added · Title moved and recoloured" */
	what: Schema.String,
	/** something has undone it since */
	undone: Schema.Boolean,
})
export type AgentEdit = typeof AgentEdit.Type

/** How many of the bots' edits a person is shown at once, newest first. */
const AGENT_EDITS_SHOWN = 50

/** How many layers each kind of change names before it says how many more. */
const NAMED = 3

/** A layer's own fields, compared one by one: nothing is drawn or written out to tell. */
const FIELDS = [
	"kind",
	"page",
	"parent",
	"place",
	"name",
	"content",
	"hidden",
	"locked",
	"component",
	"master",
	"textStyle",
	"link",
	"guides",
	"exportSettings",
] as const

/** What can happen to a layer between two versions, in a designer's words, in the order said. */
const EDIT_WORDS = [
	"added",
	"deleted",
	"moved",
	"resized",
	"recoloured",
	"reworded",
	"changed",
] as const
type EditWord = (typeof EDIT_WORDS)[number]

/** Where a layer sits: in its frame, on the page, and against its neighbours. */
const PLACE_PROP =
	/^(?:left|top|right|bottom|inset(?:-.+)?|translate|position|margin(?:-.+)?|grid-(?:row|column)(?:-.+)?|align-self|order|z-index)$/u
/** How big it is. */
const SIZE_PROP = /^(?:(?:min-|max-)?(?:width|height)|flex-(?:grow|shrink|basis)|aspect-ratio)$/u
/** What colour it is. */
const COLOUR_PROP = /^(?:background(?:-.+)?|fill|stroke|.*-color|color)$/u

/** The layer's own fields that say where it sits. */
const PLACE_FIELDS = ["page", "parent", "place"] as const

/** What became of a layer that was there before and is there still, in the words said. */
const changesOf = (before: Layer, after: Layer): ReadonlyArray<EditWord> => {
	const words = new Set<EditWord>()
	for (const field of FIELDS) {
		if (before[field] !== after[field]) {
			words.add(
				PLACE_FIELDS.some((each) => each === field)
					? "moved"
					: field === "content" && after.kind === "text"
						? "reworded"
						: "changed",
			)
		}
	}
	// an instance's changes to what its component draws, or its prop values: it says changed
	if (!sameGiven(before.given, after.given) || !sameParts(before.parts, after.parts)) {
		words.add("changed")
	}
	// the same words with part of them drawn another way
	if (before.content === after.content && !sameRuns(before.runs, after.runs)) {
		words.add("changed")
	}
	for (const prop of new Set([...before.styles.keys(), ...after.styles.keys()])) {
		if (before.styles.get(prop) !== after.styles.get(prop)) {
			words.add(
				PLACE_PROP.test(prop)
					? "moved"
					: SIZE_PROP.test(prop)
						? "resized"
						: COLOUR_PROP.test(prop)
							? "recoloured"
							: "changed",
			)
		}
	}
	return EDIT_WORDS.filter((word) => words.has(word))
}

/** Names in a list: "Hero", "Hero and Card", "Hero, Card and Title", or the `most` first and how many more. */
const listed = (names: ReadonlyArray<string>, most = NAMED) => {
	const shown = names.slice(0, most)
	const more = names.length - shown.length
	return more > 0
		? `${shown.join(", ")} and ${more} more`
		: shown.length === 1
			? shown.join("")
			: `${shown.slice(0, -1).join(", ")} and ${shown.at(-1) ?? ""}`
}

/**
 * What taking a canvas from one version to the next did to its layers, by name, in a designer's
 * words: each layer added, deleted, moved, resized, recoloured, reworded (a text's words) or
 * otherwise changed, those that changed alike named together: "Hero added · Title and Card
 * moved and recoloured". An unnamed layer is named by its kind. "An edit" when either version
 * is no longer kept, or when only pages, tokens or fonts changed.
 */
export const editWords = (was: Canvas | undefined, now: Canvas | undefined): string => {
	if (was === undefined || now === undefined) {
		return "An edit"
	}
	const alike = new Map<string, { words: ReadonlyArray<EditWord>; names: Array<string> }>()
	for (const after of now.layers.values()) {
		const before = was.layers.get(after.id)
		const words: ReadonlyArray<EditWord> =
			before === undefined || (before.deleted && !after.deleted)
				? after.deleted
					? []
					: ["added"]
				: after.deleted
					? before.deleted
						? []
						: ["deleted"]
					: changesOf(before, after)
		if (words.length > 0) {
			const said = words.join(" ")
			const group = alike.get(said) ?? { words, names: [] }
			group.names.push(after.name === "" ? `a ${after.kind}` : after.name)
			alike.set(said, group)
		}
	}
	const rank = (words: ReadonlyArray<EditWord>) =>
		words.map((word) => String(EDIT_WORDS.indexOf(word))).join("")
	const said = [...alike.values()]
		.toSorted((one, other) => rank(one.words).localeCompare(rank(other.words)))
		.map(({ words, names }) => `${listed(names)} ${listed(words, EDIT_WORDS.length)}`)
		.join(" · ")
	return said === "" ? "An edit" : `${said.charAt(0).toUpperCase()}${said.slice(1)}`
}

/** How many versions of a canvas are kept: an older line of its history can no longer be undone. */
export const VERSIONS = 200

/** How many edits back an op's id is still known; an older one sent again is answered Changed. */
const KEPT = 1000

export { FIRST_PAGE } from "./CanvasStore.ts"

/** Why a drawing was not taken, in words for whoever drew it. */
const WHY: ReadonlyMap<string, string> = new Map([
	["NotThere", "There is no such layer or page in this design."],
	["NotAFrame", "Layers go in a frame: that layer is not one."],
	[
		"TopNotAFrame",
		"Only a frame sits straight on a page. A div holding only words is text. Wrap the element in a div with a width to make a frame, or draw into a frame.",
	],
	["BadStyle", "A style is not allowed there."],
	["NotAColour", NOT_A_COLOUR],
	["NoMotion", "The design has no motion of that name. Make it with DesignSetMotion first."],
	["MotionInUse", "A layer plays that motion: take it off the layer first."],
	[
		"BadValue",
		"A name or a text is too long, or a shader's or a control's settings are not ones it takes.",
	],
	[
		"BadImage",
		"An image or a font shows a file attached to this design: /api/files/ and the file's id.",
	],
	["InsideItself", "A layer cannot go inside itself, nor an instance draw itself."],
	[
		"InInstance",
		"An instance holds no layers of its own: change its component, or the instance's own styles and words.",
	],
	[
		"NotAnInstance",
		"Only an instance holds changes to the layers its component draws, or prop values.",
	],
	["NotAPart", "That layer is not drawn in this instance any more."],
	["NotAnOpening", "Layers go into an instance only in its slots."],
	["NotAProp", "The component has no such prop, or that value is not one it takes."],
	["BadProps", "A prop definition is not one the engine takes."],
	["ComponentInInstance", "An instance cannot be a component, nor a component an instance."],
	["HasInstances", "Instances use this component: detach them first."],
])

/** Why an edit was refused, in words for whoever made it. */
export const whyRefused = (outcome: string): string =>
	WHY.get(outcome) ?? "That could not be changed."

/** A short name for a key: the start of the ids of what one call adds. */
export const stemOf = (key: string): string => {
	let one = 2_166_136_261
	let other = 5381
	for (let index = 0; index < key.length; index += 1) {
		const code = key.codePointAt(index) ?? 0
		one = Math.imul(one ^ code, 16_777_619) >>> 0
		other = (Math.imul(other, 33) + code) >>> 0
	}
	return `l${one.toString(36)}${other.toString(36)}-`
}

/** The address of a stored file, as an image layer or a style names it. */
const STORED = /^\/api\/files\/([\w-]{1,80})$/u

export const makeDesigns = (
	sql: Sql,
	records: Records,
	docs: Docs,
	/** whether a file is attached to a design file: the only images it may show */
	attached: (design: string, file: string) => boolean,
	/** told of each change an agent made, with the layers it named */
	worked: (design: string, bot: string, layers: ReadonlyArray<string>) => void = () => {},
) => {
	/** Which addresses a design may show: the files attached to it. */
	const ownPictures = (design: string) => (address: string) => {
		const file = STORED.exec(address)?.[1]
		return file !== undefined && attached(design, file)
	}
	const told = (file: string, since: number, seq: number) => ({
		seq,
		pages: pagesOf(sql, file, since)
			// a caller that holds nothing is not told of what is gone
			.filter((page) => since > 0 || page.deleted === 0)
			.map(({ seq: _, deleted, background, guides, ...page }) => ({
				...page,
				deleted: deleted === 1,
				...(background === null ? {} : { background }),
				...(guides === null ? {} : { guides }),
			})),
		layers: layersOf(sql, file, since)
			.filter((layer) => since > 0 || layer.deleted === 0)
			.map(({ seq: _, deleted, hidden, locked, component, parts, given, ...layer }) => ({
				...layer,
				deleted: deleted === 1,
				hidden: hidden === 1,
				locked: locked === 1,
				component: component === 1,
				// an instance's changes and prop values are said only when there are any, as a
				// page from before there were any reads a layer without them the same
				...(parts.size === 0
					? {}
					: {
							parts: Object.fromEntries(
								[...parts].map(([path, change]) => {
									const said: Writable<PartChangesTold> = {}
									if (change.styles !== undefined) {
										said.styles = Object.fromEntries(change.styles)
									}
									if (change.content !== undefined) {
										said.content = change.content
									}
									if (change.runs !== undefined) {
										said.runs = [...change.runs]
									}
									if (change.hidden !== undefined) {
										said.hidden = change.hidden
									}
									if (change.master !== undefined) {
										said.master = change.master
									}
									if (change.given !== undefined) {
										said.given = Object.fromEntries(change.given)
									}
									return [path, said]
								}),
							),
						}),
				...(given.size === 0 ? {} : { given: Object.fromEntries(given) }),
				...(layer.props === undefined || layer.props.length === 0
					? {}
					: { props: [...layer.props] }),
				...(layer.source === undefined || layer.source === null ? {} : { source: layer.source }),
			})),
		tokens: tokensOf(sql, file, since)
			.filter((token) => since > 0 || token.deleted === 0)
			.map(({ seq: _, deleted, ...token }) => ({ ...token, deleted: deleted === 1 })),
		fonts: fontsOf(sql, file, since)
			.filter((font) => since > 0 || font.deleted === 0)
			.map(({ seq: _, deleted, ...font }) => ({ ...font, deleted: deleted === 1 })),
		textStyles: textStylesOf(sql, file, since)
			.filter((style) => since > 0 || style.deleted === 0)
			.map(({ seq: _, deleted, ...style }) => ({ ...style, deleted: deleted === 1 })),
		motions: motionsOf(sql, file, since)
			.filter((motion) => since > 0 || motion.deleted === 0)
			.map(({ seq: _, deleted, ...motion }) => ({ ...motion, deleted: deleted === 1 })),
	})

	const designFile = (id: string, writer?: Actor) => {
		const file = docs.get(id)
		if (file === undefined) {
			throw refusal("NotFound")
		}
		if (file.kind !== "design") {
			throw refusal("NotAllowedHere", "Only a design file has a canvas.")
		}
		if (writer !== undefined) {
			if (file.archived || file.hidden) {
				throw refusal("Archived")
			}
			docType(sql).mayChange?.({ id }, writer, "body")
		}
		return file
	}

	const designs = {
		preview: <A>(work: () => A) => tryOut(sql, work),
		/** A canvas mark can be shown again. Its per-file sequence also advances on undo. */
		revision: (id: string, actor: Actor) => {
			designFile(id, actor)
			const head = rows(sql, HeadRow, "SELECT seq, kept FROM design_heads WHERE file = ?", id)[0]
			return JSON.stringify([id, head?.seq ?? 1])
		},
		/**
		 * Changes a design file's canvas by ops, from a caller that held it at `since` (0: it
		 * holds nothing), and answers what that caller lacks. Each op has its own outcome: one
		 * sent again does nothing, one the engine will not take says why, and one too old to be
		 * recognised is Changed, for the caller to read again. With no ops it only reads.
		 */
		edit: (
			id: string,
			since: number,
			ops: ReadonlyArray<Op>,
			actor: Actor,
			key?: string,
		): CanvasEdited =>
			sql.atomically(() => {
				const file = designFile(id, ops.length === 0 ? undefined : actor)
				const head = opened(sql, id)
				if (ops.length === 0) {
					return { outcomes: [], ...told(id, since, head.seq) }
				}
				const before = canvasOf(sql, id)
				let canvas = before
				// a text style rewrites every text using it: no more of them than one call may draw,
				// and no text takes one already at that many, so every style stays one it can change
				const users = (style: string) =>
					[...before.layers.values()].filter((layer) => layer.textStyle === style && !layer.deleted)
						.length
				for (const op of ops) {
					if (op._tag === "SetTextStyle" && op.value !== null && users(op.style) > CANVAS_OPS) {
						throw refusal(
							"BadInput",
							`${users(op.style)} texts use ${op.style}: a style changes while ${CANVAS_OPS} at most use it.`,
						)
					}
					if (
						op._tag === "SetLayer" &&
						op.slot === "textStyle" &&
						op.value !== "" &&
						users(op.value) >= CANVAS_OPS
					) {
						throw refusal(
							"BadInput",
							`${CANVAS_OPS} texts use ${op.value} already: that is the most.`,
						)
					}
				}
				// an image, in a layer or behind one, is a file attached to this design
				const mayLoad = ownPictures(id)
				const shows = (op: Op): string | undefined =>
					op._tag === "SetFont"
						? (op.faces?.files.find((each) => !mayLoad(each.file))?.file ?? op.file ?? undefined)
						: op._tag === "AddLayer" && op.kind === "image"
							? op.content
							: op._tag === "SetLayer" &&
								  op.slot === "content" &&
								  canvas.layers.get(op.layer)?.kind === "image"
								? op.value
								: op._tag === "SetPartLayer" &&
									  op.slot === "content" &&
									  (() => {
											const held = canvas.layers.get(op.layer)
											return held === undefined
												? false
												: (partAt(canvas, held, op.part)?.layer.kind ?? "") === "image"
									  })()
									? (op.value ?? undefined)
									: undefined
				const done: Array<string> = []
				let structural = false
				const outcomes = ops.map((op) => {
					// its id would be known if it had been applied since: older than that, nobody can say
					if (since < head.kept && !canvas.seen.has(op.id)) {
						return "Changed" as const
					}
					const shown = shows(op)
					if (shown !== undefined && shown !== "" && !mayLoad(shown)) {
						return "BadImage" as const
					}
					const result = apply(canvas, op, mayLoad)
					canvas = result.canvas
					if (result.outcome === "applied") {
						done.push(op.id)
						// only these can make the drawing grow by an instance of an instance
						structural ||= drawsMore(op)
					}
					return result.outcome
				})
				if (structural && drawnCount(canvas) >= DRAWN_MOST) {
					throw refusal(
						"BadInput",
						"That would draw too many layers to show: use fewer instances, or nest them less.",
					)
				}
				const [first] = done
				if (first === undefined) {
					return { outcomes, ...told(id, since, head.seq) }
				}
				// The edit is a line of the file's history, from the version shown to a new one.
				// Both are kept whole, so the line can be undone; a run of edits in one sitting
				// is one line. Setting the field shows the version: that writes the rows.
				// a mark is never used twice: above every edit count and every mark so far
				const mark = Math.max(head.seq, file.canvas) + 1
				// A version is the canvas whole, in one row, and a row has a most. A file at it
				// takes only what does not make it bigger, so it can still be worked in and
				// never becomes one that no edit can be saved to.
				const text = versionText(canvas)
				const bytes = versionBytes(text)
				if (bytes > VERSION_BYTES && bytes > versionBytes(versionText(before))) {
					throw refusal(
						"BadInput",
						"This design is as big as one file can be. Start another design for what comes next.",
					)
				}
				// the version shown is kept already unless this is the file's first edit
				if (!hasVersion(sql, id, file.canvas)) {
					keepVersion(sql, id, file.canvas, before)
				}
				keepVersion(sql, id, mark, canvas, text)
				records.amend(
					"doc",
					id,
					"canvas",
					file.canvas,
					mark,
					actor,
					key ?? `canvas:${id}:${first}`,
					// a person's edit is a line of its own, so the undo key puts back one step; an
					// agent's many small calls in one sitting are one line. By who it is, not by the
					// key: a person's paste carries one too, so that a retry draws nothing twice
					key === undefined || actor.kind !== "agent" ? 0 : SITTING,
				)
				dropUnnamed(sql, id, mark)
				dropOld(sql, id, VERSIONS)
				const seq = opened(sql, id).seq
				for (const op of done) {
					sql.run("INSERT INTO design_ops (file, id, seq) VALUES (?, ?, ?)", id, op, seq)
				}
				const kept = seq - head.kept > 2 * KEPT ? seq - KEPT : head.kept
				if (kept !== head.kept) {
					sql.run("DELETE FROM design_ops WHERE file = ? AND seq <= ?", id, kept)
					sql.run("UPDATE design_heads SET kept = ? WHERE file = ?", kept, id)
				}
				return { outcomes, ...told(id, since, seq) }
			}),
		/**
		 * What a layer of a design is called, for a comment to quote: its name, else a text's
		 * words, else its kind. Nothing when the design has no such layer.
		 */
		layerSaid: (id: string, layer: string): string | undefined => {
			if (docs.get(id)?.kind !== "design") {
				throw refusal("NotAllowedHere", "Only a design file has a canvas.")
			}
			const held = canvasOf(sql, id).layers.get(layer)
			if (held === undefined || held.deleted) {
				return undefined
			}
			const words = held.content.replaceAll(/\s+/gu, " ").trim()
			return held.name !== "" ? held.name : held.kind === "text" && words !== "" ? words : held.kind
		},

		compare: (id: string, target: typeof ComparisonTarget.Type) => {
			const file = docs.get(id)
			if (file?.kind !== "design") {
				throw refusal("NotFound")
			}
			const marks = () => {
				if (target._tag === "Version") {
					if (file.canvas !== target.shown) {
						throw refusal(
							"BadInput",
							"The design changed. Reopen Versions to compare the latest save.",
						)
					}
					return { from: target.mark, to: file.canvas }
				}
				const [line] = rows(
					sql,
					Schema.Struct({ was: Schema.String, now: Schema.String }),
					"SELECT was, now FROM changes WHERE type='doc' AND record=? AND field='canvas' AND kind='agent' AND seq=?",
					id,
					target.seq,
				)
				if (line === undefined) {
					throw refusal("NotFound", "This edit is unavailable.")
				}
				return { from: Number(line.was), to: Number(line.now) }
			}
			const { from, to } = marks()
			const before = versionOf(sql, id, from)
			const after = versionOf(sql, id, to)
			if (!before || !after) {
				throw refusal("NotFound", "A version needed for comparison is no longer available.")
			}
			return { from, to, before: versionText(before), after: versionText(after) }
		},

		/** A design's canvas as it is now, to read. */
		canvas: (id: string): Canvas => {
			if (docs.get(id)?.kind !== "design") {
				throw refusal("NotAllowedHere", "Only a design file has a canvas.")
			}
			opened(sql, id)
			return canvasOf(sql, id)
		},

		/** Whether a design draws this file now: in a layer, behind one, or as a font. */
		shows: (id: string, address: string): boolean => {
			const canvas = canvasOf(sql, id)
			return (
				[...canvas.layers.values()].some(
					(layer) =>
						!layer.deleted &&
						(layer.content === address ||
							[...layer.styles.values()].some((value) => value.includes(address))),
				) ||
				fontSources([...canvas.fonts.values()].filter((font) => !font.deleted)).some(
					(font) => font.file === address,
				)
			)
		},

		/** A layer with what draws it, for an agent to see (Looks.ts). */
		looked: (id: string, layer: string) => {
			if (docs.get(id)?.kind !== "design") {
				throw refusal("NotAllowedHere", "Only a design file has a canvas.")
			}
			return lookedAt(canvasOf(sql, id), layer)
		},

		/** A design file's pages, each as HTML: what an agent reads. */
		html: (
			id: string,
		): ReadonlyArray<{
			readonly id: string
			readonly name: string
			readonly html: string
			/** the page's layers as an outline: a line a layer, to find one without reading the HTML */
			readonly outline: string
			/** the color behind the page's layers; left out for a page with none */
			readonly background?: string | undefined
		}> => {
			if (docs.get(id)?.kind !== "design") {
				throw refusal("NotAllowedHere", "Only a design file has a canvas.")
			}
			opened(sql, id)
			const canvas = canvasOf(sql, id)
			return pagesIn(canvas).map((page) => ({
				id: page.id,
				name: page.name,
				html: pageHtml(canvas, page.id),
				outline: outlineOf(canvas, page.id),
				...(page.background === undefined ? {} : { background: page.background }),
			}))
		},

		/**
		 * Adds drawn layers (CanvasHtml) at the end of a home, as one edit: all of them or none.
		 * The layers are named from `key`, so the same call sent again adds nothing. Answers the
		 * ids of the layers added straight in the home.
		 */
		draw: (
			id: string,
			home: Home,
			drawn: ReadonlyArray<Drawn>,
			actor: Actor,
			key: string,
			/** takes what the home holds off first, in the same edit */
			replace = false,
			/** the tokens it is drawn with, made in the same edit where the design has none such */
			theme: ReadonlyArray<Themed> = [],
			/** and the motions it plays, the same way */
			moved: ReadonlyArray<Moved> = [],
		): ReadonlyArray<string> =>
			sql.atomically(() => {
				const stem = stemOf(key)
				let made = 0
				opened(sql, id)
				const held = canvasOf(sql, id)
				const ops: Array<Op> = replace
					? layersIn(held, home)
							// what this same call drew before is not what it replaces
							.filter((layer) => !layer.id.startsWith(stem))
							.map((layer): Op => ({
								_tag: "SetLayer",
								id: `${stem}off:${layer.id}`,
								layer: layer.id,
								slot: "deleted",
								value: "1",
							}))
					: []
				// drawn on what is left: a component taken off has no new instances
				const canvas = ops.reduce((before, op) => apply(before, op).canvas, held)
				const { made: tokens, named } = tokensBrought(tokensInCanvas(canvas), theme)
				ops.push(
					...tokens.map(({ name, value, dark, modes, description }): Op => ({
						_tag: "SetToken",
						id: `${stem}token:${name}`,
						token: name,
						value,
						...(dark !== undefined && { dark }),
						...(modes !== undefined && { modes }),
						...(description !== undefined && { description }),
					})),
				)
				const css = renamer(named)
				const motions = motionsBrought(
					motionsInCanvas(canvas),
					moved.map(({ name, steps }) => ({
						name,
						steps: steps.map(({ at, styles }) => ({
							at,
							styles: Object.fromEntries(
								Object.entries(styles).map(([prop, value]) => [prop, css(value)]),
							),
						})),
					})),
				)
				ops.push(
					...motions.made.map(({ name, steps }): Op => ({
						_tag: "SetMotion",
						id: `${stem}motion:${name}`,
						motion: name,
						steps,
					})),
				)
				// a component of this drawing is made whole before what is an instance of it says so
				const own = new Map<string, Drawn>()
				const finding = (layer: Drawn): void => {
					if (layer.component !== undefined && !own.has(layer.component)) {
						own.set(layer.component, layer)
					}
					layer.inside.forEach(finding)
				}
				const layers = drawnMoving(drawnWith(drawn, named), motions.named)
				layers.forEach(finding)
				/** the ids the layers of this drawing are given, by the layer */
				const ids = new Map<Drawn, string>()
				const later: Array<() => void> = []
				/** what instances change, once every instance there is one */
				const changes: Array<() => void> = []
				const masterNamed = (of: string): string => {
					const drawnHere = own.get(of)
					return (drawnHere === undefined ? undefined : ids.get(drawnHere)) ?? of
				}
				/** Where a part is, by the ids the drawing wrote or the layers' names, as the ids they are given. */
				const partIn = (component: Drawn, path: string): string => {
					let from: Drawn | undefined = component
					return path
						.split(DRAWN_APART)
						.flatMap((step) => {
							const way: ReadonlyArray<Drawn> | undefined =
								from === undefined ? undefined : stepsTo(from, step)
							const found = way?.at(-1)
							from = found?.instance === undefined ? found : own.get(found.instance.of)
							return way === undefined ? [step] : way.map((each) => ids.get(each) ?? step)
						})
						.join(DRAWN_APART)
				}
				const add = (layer: Drawn, into: Home, place: string): string => {
					made += 1
					const name = `${stem}${made}`
					ids.set(layer, name)
					if (layer.hidden === true) {
						later.push(() => ops.push(flagged(name, "hidden")))
					}
					const drawnAs = layer.instance === undefined ? undefined : own.get(layer.instance.of)
					if (layer.instance !== undefined && drawnAs !== undefined) {
						const { overrides, given } = layer.instance
						ops.push({
							_tag: "AddLayer",
							id: `add:${name}`,
							layer: name,
							kind: "frame",
							home: into,
							place,
							name: layer.name,
							content: "",
							styles: Object.fromEntries([
								// where the component stands on its page is not where this does
								...["left", "top", "right", "bottom"].flatMap((side) =>
									drawnAs.styles.has(side) ? [[side, "auto"] as const] : [],
								),
								...[...layer.styles].filter(([prop, value]) => drawnAs.styles.get(prop) !== value),
							]),
						})
						later.push(() => {
							const master = ids.get(drawnAs)
							if (master === undefined) {
								return
							}
							ops.push({
								_tag: "SetLayer",
								id: `master:${name}`,
								layer: name,
								slot: "master",
								value: master,
							})
							changes.push(() =>
								ops.push(
									...partOps(
										name,
										Object.entries(overrides ?? {}).map(([path, change]) => [
											partIn(drawnAs, path),
											{
												...change,
												...(change.master !== undefined && {
													master: masterNamed(change.master),
												}),
											},
										]),
									),
								),
							)
							if (given !== undefined && Object.keys(given).length > 0) {
								throw refusal(
									"BadInput",
									`${layer.instance?.of ?? ""} is made in this drawing and has no props yet: say what an instance changes with data-overrides, by the layer's name.`,
								)
							}
						})
						return name
					}
					const component =
						layer.instance === undefined ? undefined : canvas.layers.get(layer.instance.of)
					if (layer.instance !== undefined && component?.component === true && !component.deleted) {
						const instance = layer.instance
						const overrides = instance.overrides ?? {}
						// an instance of a component this design has is one again: its own styles are those
						// it was drawn with that the component's differ from. Its words are the changes
						// the HTML carries for its texts; those it carries the old way (drawn inside it,
						// said by no change) go where they were read from
						ops.push(
							{
								_tag: "AddLayer",
								id: `add:${name}`,
								layer: name,
								kind: "frame",
								home: into,
								place,
								name: layer.name,
								content: [...instance.words].reduce(
									(content, [text, words]) =>
										overrides[text]?.content !== undefined ||
										canvas.layers.get(text)?.content === words
											? content
											: withWords(content, text, words),
									"",
								),
								styles: Object.fromEntries(
									[...layer.styles].filter(([prop, value]) => component.styles.get(prop) !== value),
								),
							},
							{
								_tag: "SetLayer",
								id: `master:${name}`,
								layer: name,
								slot: "master",
								value: component.id,
							},
							// what the HTML says it changed of what its component draws, each its own op
							...partOps(name, Object.entries(overrides)),
						)
						// what the HTML gave the component's props, by the prop's id or its name, and
						// what it drew into the component's slots, at the drawn paths those frames have
						const defs = component.props ?? []
						for (const [named, value] of Object.entries(instance.given ?? {})) {
							const prop = defs.find((each) => each.id === named || each.name === named)
							if (prop !== undefined) {
								ops.push({
									_tag: "SetGiven",
									id: `given:${name}:${prop.id}`,
									layer: name,
									part: "",
									prop: prop.id,
									value,
								})
							}
						}
						const openings = layersIn(canvas, { parent: component.id }).filter(
							(each) => each.opening && !each.deleted,
						)
						const addSlot = (kid: Drawn, drawnParent: string, place: string): void => {
							made += 1
							const kidName = `${stem}${made}`
							ops.push({
								_tag: "AddLayer",
								id: `slot:${kidName}`,
								layer: kidName,
								kind: kid.kind,
								home: { parent: drawnParent },
								place,
								name: kid.name,
								content: kid.content,
								...(kid.runs !== undefined && { runs: kid.runs }),
								styles: Object.fromEntries(kid.styles),
							})
							let kidLast = ""
							for (const each of kid.inside) {
								kidLast = placeBetween(kidLast, null)
								addSlot(each, `${drawnParent}${DRAWN_APART}${kidName}`, kidLast)
							}
						}
						for (const group of layer.instance.slots ?? []) {
							const frame = openings.find((each) => each.name === group.slot) ?? openings[0]
							if (frame === undefined) {
								continue
							}
							let slotLast = ""
							for (const kid of group.inside) {
								slotLast = placeBetween(slotLast, null)
								addSlot(kid, `${name}~${frame.id}`, slotLast)
							}
						}
						return name
					}
					ops.push({
						_tag: "AddLayer",
						id: `add:${name}`,
						layer: name,
						kind: layer.kind,
						home: into,
						place,
						name: layer.name,
						content: layer.content,
						...(layer.runs !== undefined && { runs: layer.runs }),
						...(layer.around === true && { around: true }),
						styles: Object.fromEntries(layer.styles),
					})
					if (layer.component !== undefined && own.get(layer.component) === layer) {
						later.unshift(() => ops.push(flagged(name, "component")))
					}
					// a text drawn with a style this design has uses it again, while its type is that style's
					const style =
						layer.textStyle === undefined ? undefined : canvas.textStyles.get(layer.textStyle)
					if (
						style !== undefined &&
						!style.deleted &&
						TEXT_STYLE_PARTS.every(
							(part) => layer.styles.get(TEXT_STYLE_PROPS[part]) === style[part],
						)
					) {
						ops.push({
							_tag: "SetLayer",
							id: `text-style:${name}`,
							layer: name,
							slot: "textStyle",
							value: style.name,
						})
					}
					// a layer drawn with a link to a frame this design has on a page links there again
					const target = layer.link === undefined ? undefined : canvas.layers.get(layer.link)
					if (
						target !== undefined &&
						!target.deleted &&
						target.kind === "frame" &&
						target.parent === null
					) {
						ops.push({
							_tag: "SetLayer",
							id: `link:${name}`,
							layer: name,
							slot: "link",
							value: target.id,
						})
					}
					let last = ""
					for (const each of layer.inside) {
						last = placeBetween(last, null)
						add(each, { parent: name }, last)
					}
					return name
				}
				let last = layersIn(canvas, home).at(-1)?.place ?? ""
				const tops = layers.map((layer) => {
					last = placeBetween(last, null)
					return add(layer, home, last)
				})
				later.forEach((each) => each())
				changes.forEach((each) => each())
				if (ops.length > CANVAS_OPS) {
					throw refusal(
						"BadInput",
						`That is ${ops.length} changes to the canvas, about one a layer: ${CANVAS_OPS} at most at a time. Draw it in parts.`,
					)
				}
				designs.change(id, ops, actor, key)
				return tops
			}),

		/**
		 * Draws HTML with inline styles at the end of a home, as one edit: what the door's
		 * DesignDraw and a person's paste both do. Refused in words when the HTML cannot be
		 * read or holds nothing; answers the layers added and the styles left out.
		 */
		paste: (
			id: string,
			home: Home,
			html: string,
			actor: Actor,
			key: string,
			replace = false,
		): CanvasPasted => {
			const read = fromHtml(html, ownPictures(id))
			if (typeof read === "string") {
				throw refusal("BadInput", UNREAD[read])
			}
			if (read.layers.length === 0) {
				throw refusal("BadInput", "There is nothing to draw in that HTML.")
			}
			const by = pasting(sql, copiedFromIn(html), actor)
			const played = motionsPlayed(read.layers)
			const moved = read.motions.filter(({ name }) => played.has(name))
			const held = new Set([...moved.map(({ name }) => name), ...designs.canvas(id).motions.keys()])
			return {
				layers: designs.draw(id, home, read.layers, by, key, replace, read.tokens, moved),
				left: [
					...read.left,
					...[...played].flatMap((name) =>
						held.has(name) ? [] : [`the motion ${name}, which the design has none of`],
					),
				],
			}
		},

		/**
		 * Copies a layer and what is in it, as one edit: right after it, or at the end of a home.
		 * Answers each layer copied with its copy.
		 */
		duplicate: (
			id: string,
			layer: string,
			to: Home | undefined,
			actor: Actor,
			key: string,
		): ReadonlyMap<string, string> =>
			sql.atomically(() => {
				opened(sql, id)
				const canvas = canvasOf(sql, id)
				const source = canvas.layers.get(layer)
				if (source === undefined || source.deleted) {
					throw refusal("NotFound", "The design has no layer with that id to copy.")
				}
				const home: Home =
					to ?? (source.parent === null ? { page: source.page ?? "" } : { parent: source.parent })
				const place = placeAfter(layersIn(canvas, home), to === undefined ? source.id : undefined)
				const { ops, copies } = copyOps(canvas, source, home, place, stemOf(key))
				if (ops.length > CANVAS_OPS) {
					throw refusal(
						"BadInput",
						`${copies.size} layers are too many to copy at once: copy what is in it in parts.`,
					)
				}
				designs.change(id, ops, actor, key)
				return copies
			}),

		/**
		 * Moves a layer, as one edit: before a layer (beside it, in its home), or else at the
		 * end of a frame, or else at the end of a page. Answers where it went.
		 */
		move: (
			id: string,
			layer: string,
			to: { readonly before?: string; readonly into?: string; readonly page?: string },
			actor: Actor,
			key: string,
		): Home =>
			sql.atomically(() => {
				opened(sql, id)
				const canvas = canvasOf(sql, id)
				const next = to.before === undefined ? undefined : canvas.layers.get(to.before)
				if (to.before !== undefined && (next === undefined || next.deleted)) {
					throw refusal("NotFound", "There is no layer like that to put it before.")
				}
				const home: Home =
					next !== undefined
						? next.parent === null
							? { page: next.page ?? "" }
							: { parent: next.parent }
						: to.into !== undefined
							? { parent: to.into }
							: { page: to.page ?? "" }
				const beside = layersIn(canvas, home).filter((each) => each.id !== layer)
				const at = next === undefined ? beside.length : beside.indexOf(next)
				const place = placeBetween(beside[at - 1]?.place ?? "", beside[at]?.place ?? null)
				designs.change(
					id,
					[{ _tag: "MoveLayer", id: `${stemOf(key)}move`, layer, home, place }],
					actor,
					key,
				)
				return home
			}),

		/** Adds a page at the end, as one edit; the same key sent again adds nothing. Answers its id. */
		addPage: (id: string, name: string, actor: Actor, key: string): string =>
			sql.atomically(() => {
				opened(sql, id)
				const page = `${stemOf(key)}page`
				const last = pagesIn(canvasOf(sql, id)).at(-1)?.place ?? ""
				designs.change(
					id,
					[{ _tag: "AddPage", id: `add:${page}`, page, name, place: placeBetween(last, null) }],
					actor,
					key,
				)
				return page
			}),

		/** Changes a canvas by ops as one edit: all of them or none, refused in words when one is not taken. */
		change: (id: string, ops: ReadonlyArray<Op>, actor: Actor, key: string): void =>
			sql.atomically(() => {
				const { outcomes } = designs.edit(id, 0, ops, actor, key)
				const at = outcomes.findIndex((outcome) => outcome !== "applied" && outcome !== "nothing")
				const refused = outcomes[at]
				if (refused !== undefined) {
					const op = ops[at]
					// of several layers changed, the one that could not be is named
					const which =
						(op?._tag === "SetLayer" || op?._tag === "SetStyle") &&
						ops.some((each) => "layer" in each && each.layer !== op.layer)
							? ` That was for the layer ${op.layer}; nothing was changed.`
							: ""
					throw refusal("BadInput", `${whyRefused(refused)}${which}`)
				}
				if (actor.kind === "agent" && outcomes.includes("applied")) {
					worked(
						id,
						actor.by,
						ops.flatMap((op) => ("layer" in op ? [op.layer] : [])),
					)
				}
			}),

		/**
		 * The versions of a canvas that can be shown again, newest first: each with who made it and
		 * when, as the newest line of history that showed it says. One with a label may have no line
		 * left: it is whoever's gave the label, from then.
		 */
		history: (id: string): ReadonlyArray<CanvasVersion> => {
			const shown = docs.get(id)?.canvas
			return rows(
				sql,
				Schema.Struct({
					mark: Schema.Int,
					by: Schema.String,
					at: Schema.Int,
					undid: Schema.Int,
					label: Schema.NullOr(Schema.String),
				}),
				`SELECT kept.mark, kept.label, COALESCE(line.by, kept.labelled_by) AS by,
					COALESCE(line.at, kept.labelled_at) AS at, line.undoes IS NOT NULL AS undid
				FROM design_versions AS kept
				LEFT JOIN (SELECT CAST(now AS INTEGER) AS mark, MAX(seq) AS seq, by, at, undoes FROM changes
					WHERE type = 'doc' AND record = ?1 AND field = 'canvas' GROUP BY now) AS line
					ON line.mark = kept.mark
				WHERE kept.file = ?1 AND (line.mark IS NOT NULL OR kept.label IS NOT NULL)
				ORDER BY at DESC, line.seq DESC, kept.mark DESC`,
				id,
			).map((version) => ({
				...version,
				shown: version.mark === shown,
				undid: version.undid === 1,
			}))
		},

		/**
		 * Gives a version of a canvas a label, the one shown when no mark says which: it is then
		 * kept however many come after. Empty words take the label off. Answers the version's mark.
		 */
		nameVersion: (
			id: string,
			{ label, mark }: { readonly label: string; readonly mark?: number | undefined },
			actor: Actor,
		): number =>
			sql.atomically(() => {
				const file = docs.get(id)
				if (file === undefined) {
					throw refusal("NotFound")
				}
				if (file.kind !== "design") {
					throw refusal("NotAllowedHere", "Only a design file has a canvas.")
				}
				if (file.archived || file.hidden) {
					throw refusal("Archived")
				}
				const named = mark ?? file.canvas
				if (!hasVersion(sql, id, named)) {
					if (named !== file.canvas) {
						throw refusal("NotFound", "That version is no longer kept.")
					}
					// a design nobody has changed yet has no version until now
					opened(sql, id)
					keepVersion(sql, id, named, canvasOf(sql, id))
				}
				const labelled = rows(
					sql,
					Schema.Struct({ mark: Schema.Int }),
					"SELECT mark FROM design_versions WHERE file = ? AND label IS NOT NULL AND mark <> ?",
					id,
					named,
				).length
				if (label !== "" && labelled >= LABELS_MOST) {
					throw refusal(
						"BadInput",
						`${LABELS_MOST} versions of this design have a label: that is the most. Take one off first.`,
					)
				}
				sql.run(
					"UPDATE design_versions SET label = ?, labelled_by = ?, labelled_at = ? WHERE file = ? AND mark = ?",
					label === "" ? null : label,
					label === "" ? null : actor.by,
					label === "" ? null : actor.at,
					id,
					named,
				)
				records.beat()
				return named
			}),

		/**
		 * Shows an earlier version of a canvas again: one line of history, undone like any
		 * other. Refused when that version is no longer kept.
		 */
		restore: (id: string, mark: number, actor: Actor, key: string): void =>
			sql.atomically(() => {
				const file = docs.get(id)
				if (file === undefined) {
					throw refusal("NotFound")
				}
				if (file.kind !== "design") {
					throw refusal("NotAllowedHere", "Only a design file has a canvas.")
				}
				if (file.archived || file.hidden) {
					throw refusal("Archived")
				}
				if (file.canvas !== mark) {
					records.bringBack("doc", id, "canvas", file.canvas, mark, actor, key)
				}
			}),

		/**
		 * The edits bots made to a canvas that a person has not marked seen, newest first: each
		 * its line of history, so undoing one is the Undo of any line, part by part.
		 */
		agentEdits: (id: string, person: string): ReadonlyArray<AgentEdit> => {
			const file = docs.get(id)
			if (file === undefined || file.kind !== "design") {
				throw refusal("NotFound")
			}
			const lines = rows(
				sql,
				Schema.Struct({
					seq: Schema.Int,
					bot: Schema.String,
					for: Schema.NullOr(Schema.String),
					at: Schema.Int,
					was: Schema.NullOr(Schema.String),
					now: Schema.NullOr(Schema.String),
					undone: Schema.Int,
				}),
				`SELECT c.seq, c.by AS bot, c.on_behalf AS "for", c.at, c.was, c.now,
					NOT ${stands("c")} AS undone
				FROM changes AS c
				WHERE c.type = 'doc' AND c.record = ?1 AND c.field = 'canvas' AND c.kind = 'agent'
					AND c.at > COALESCE((SELECT at FROM read_marks
						WHERE person = ?2 AND subject_type = 'design_agents' AND subject = ?1), -1)
				ORDER BY c.seq DESC LIMIT ?3`,
				id,
				person,
				AGENT_EDITS_SHOWN,
			)
			// one line's `was` is often the next line's `now`: each kept version is read once
			const read = new Map<number, Canvas | undefined>()
			const version = (mark: string | null) => {
				if (mark === null) {
					return undefined
				}
				const at = Number(mark)
				if (!read.has(at)) {
					read.set(at, versionOf(sql, id, at))
				}
				return read.get(at)
			}
			return lines.map(({ was, now, undone, ...line }) => ({
				...line,
				undone: undone === 1,
				what: editWords(version(was), version(now)),
			}))
		},

		/**
		 * A person has looked over a canvas's bot edits up to `at`, the newest they were shown:
		 * those leave their list, and one made after stays. Their own state: no history, and it
		 * never moves back.
		 */
		agentEditsSeen: (id: string, at: number, actor: Actor): void => {
			personOnly("DesignAgentEditsSeen", actor)
			if (docs.get(id) === undefined) {
				throw refusal("NotFound")
			}
			sql.run(
				`INSERT INTO read_marks (person, subject_type, subject, at) VALUES (?, 'design_agents', ?, ?)
				ON CONFLICT (person, subject_type, subject) DO UPDATE SET at = MAX(at, excluded.at)`,
				actor.by,
				id,
				at,
			)
		},

		/** How many versions of a file's canvas are kept. */
		versions: (id: string): number =>
			rows(
				sql,
				Schema.Struct({ mark: Schema.Int }),
				"SELECT mark FROM design_versions WHERE file = ?",
				id,
			).length,
	}
	return designs
}
export type Designs = ReturnType<typeof makeDesigns>
