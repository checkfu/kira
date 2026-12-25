import { motionsNamed } from "@kira/board/Motion"
import type { Motion } from "@kira/board/Motion"
import type { View } from "effect/ui"
import { clips, FlexBlock, LayoutChoice } from "./InspectorLayout.ts"
import type { Layout } from "./InspectorLayout.ts"
import type { Axis, Constraint } from "./Constraints.ts"
import { isAbsolute, laysOut } from "./Flow.ts"
import { Constraints } from "./InspectorConstraints.ts"
import { Switch } from "../ui/uicontext/components/Switch.ts"
import type { PropDef, TextStyleValue } from "@kira/board/Canvas"
import { wordsOf } from "@kira/board/Instances"
import type { Html } from "effect/ui/html"
import { Border, borderProps } from "./InspectorBorder.ts"
import type { BorderSide } from "./InspectorBorder.ts"
import { clampedTo, linesOf } from "./Clamp.ts"
import { ColorCells, PickerOn } from "./InspectorColor.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { iconPaths } from "../ui/uicontext/components/icons/paths.ts"
import { Input, InputGroup, Select, Textarea } from "../ui/uicontext/components/FormControls.ts"
import { Slider } from "../ui/uicontext/components/Slider.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { iconOf } from "@kira/board/Icons"
import type { Icon } from "@kira/board/Icons"
import { IconPicker } from "./IconPicker.ts"
import { lookOf, withLook } from "./Drawing.ts"
import { leaveOnEscape } from "./LeaveField.ts"
import { ALIGNMENTS, SPREADS, TIDY } from "./Align.ts"
import { ORIENTATIONS } from "./Orient.ts"
import type { Orientation } from "./Orient.ts"
import { FRAME_PRESETS, heightProp, presetNamed, presetOf, sizeWords } from "./FramePresets.ts"
import { ALIGN_PATHS, InspectorIcon, KEEP_PATH, ORIENT_PATHS, TIDY_PATH } from "./InspectorIcons.ts"
import { KEEP_PROPORTIONS } from "./Ratio.ts"
import type { Alignment, Spread } from "./Align.ts"
import { Blend, Filters, Shadows } from "./InspectorEffects.ts"
import { Fills } from "./InspectorFills.ts"
import { only } from "../ui/uicontext/components/Emit.ts"
import { Guides } from "./InspectorGuides.ts"
import { Other } from "./InspectorOther.ts"
import { FontsFrom } from "../kira/DesignFonts.ts"
import { FontField } from "./FontField.ts"
import { featuresOpen, FontSettings } from "./InspectorFont.ts"
import { ControlFields } from "./InspectorControl.ts"
import { MotionFields } from "./InspectorMotion.ts"
import type { MotionTo } from "./InspectorMotion.ts"
import { ShaderFields } from "./InspectorShader.ts"
import { IconButton, Section } from "./InspectorSection.ts"
import { SelectionColors } from "./InspectorSelectionColors.ts"
import type { Recolor, UsedColor } from "./SelectionColors.ts"
import { DEFAULT_MODE, modesOf } from "@kira/board/TokenKinds"
import type { Tokened } from "@kira/board/TokenKinds"
import { modeName } from "./TokensFor.ts"
import { States } from "./InspectorStates.ts"
import { Widths } from "./InspectorWidths.ts"
import type { Trying, WidthChange } from "./LayerWidths.ts"
import type { State } from "@kira/board/States"
import { styles } from "./InspectorStyles.ts"
import { tokening } from "./InspectorTokens.ts"
import {
	isFlex,
	isGrid,
	LIMIT_PROPS,
	OUTLINE,
	OVERFLOW,
	PADDING,
	RADIUS,
	TEXT_STROKE,
	UNDERLINE,
	ANIMATION,
	TRANSITION,
} from "./Owned.ts"
import type { ShadowProp } from "./Shadow.ts"
import { isFillsLeast } from "./Layers.ts"
import { labelOf } from "./LayerLabels.ts"
import type { Sizing } from "./Layers.ts"
import { SizeField } from "./InspectorSizing.ts"
import { scrub, scrubbed } from "./Scrub.ts"
import { asPercent, gathered } from "./Units.ts"
import { carriedIn, weightsOf } from "./Fonts.ts"
import type { Carried } from "./Fonts.ts"
import type { Layer } from "./StageTypes.ts"

// What the selected layer is and how it is styled, as fields. A field holds a CSS value as it
// is written ("390px", "#ffffff", "1.4"): the board checks it, and one it refuses is said so.
// A field over several properties (the four paddings) shows a value only when they agree.

/** What each way of spreading layers evenly is called. */
const SPREAD_WORDS = { across: "horizontally", down: "vertically" } as const satisfies Record<
	Spread,
	string
>

/** Equal tracks, as a count writes them: none narrower than its content's own minimum is let grow. */
const EQUAL_TRACKS = /^repeat\(\s*(\d+)\s*,\s*(?:minmax\(\s*0\s*,\s*1fr\s*\)|1fr)\s*\)$/u

/** A grid's tracks as the field shows them: a count when they are that many equal ones. */
const tracksShown = (value: string): string => EQUAL_TRACKS.exec(value.trim())?.[1] ?? value

/** What the field writes: a count is that many equal tracks; anything else is CSS as typed. */
const tracksWritten = (typed: string): string => {
	const value = typed.trim()
	return /^\d+$/u.test(value) && Number(value) > 0
		? `repeat(${Number(value)}, minmax(0, 1fr))`
		: value
}

/** How a grid's columns or rows are typed, said where its field shows nothing typed. */
const TRACKS_HINT = "3, or 200px 1fr"

// a length in whole or part pixels, and its number
const PX = /^(-?\d*\.?\d+)px$/u

// what a field is called inside its frame where its whole name would crowd the value out
const CAPTIONS = {
	Width: "W",
	Height: "H",
	"Min width": "Min W",
	"Min height": "Min H",
	"Max width": "Max W",
	"Max height": "Max H",
	// under Border a lone W reads as the layer's own width
	"Animation easing": "Easing",
	"Border width": "Width",
	"Outline width": "Width",
	"Stroke width": "Width",
	// SEEN: a line of 30 read as "3", cut off by its own caption
	"Line height": "Line",
	"Letter spacing": "Letters",
} satisfies Readonly<Record<string, string>>

// a length's number when it is in pixels
const inPx = (each: string) => PX.exec(each)?.[1]

const captionOf = (label: string): string =>
	Object.entries(CAPTIONS).find(([name]) => name === label)?.[1] ?? label

/**
 * What a control means, in plain words, shown when it is pointed at. Its own word stays on it: a
 * designer knows it, and someone who does not reads this.
 */
export const INSPECTOR_SAYS = {
	motionEasing: "How it goes from one step to the next.",
	motionKeeps:
		"Backwards, it looks like the first step while it waits; forwards, it stays as the last.",
	transition:
		"What eases into a state, such as hover, and back. It plays where the design is presented; the canvas stays still.",
	grow: "Takes a share of the room left over in its frame; 0 takes none.",
	minWidth: "It never gets narrower than this.",
	minHeight: "It never gets shorter than this.",
	maxWidth: "It never gets wider than this.",
	maxHeight: "It never gets taller than this.",
	absolute:
		"On, it stays where it is and can be placed anywhere in its frame. Off, its frame lays it out with the others.",
	align: "Where the layers inside it line up across their row or column.",
	justify: "How the layers inside it spread out along their row or column.",
	clip: "What runs over its edge is not shown.",
	gap: "The space between the layers inside it.",
	padding: "The space between its edge and the layers inside it.",
	outline: "A line around the layer, outside its edge: it takes no room and moves nothing.",
	makeComponent: "Turn it into a part you can copy, whose copies follow its changes.",
	mode: "Which of the design's token values this frame and what is in it are drawn with. Give tokens a value for a mode in Theme.",
	linkTo: "The frame that opens when this is clicked while you present the design.",
} as const

// the folded Min and max sizes: opened, they are kept open as a box's sides are kept split
const LIMITS = "Min and max sizes"
const FIRST_RADIUS = "8px"
const FIRST_TEXT_STROKE = [
	["-webkit-text-stroke-width", "1px"],
	["-webkit-text-stroke-color", "#18181b"],
] as const

/** What "+" on a bare section gives the layer: enough to be seen, and changed from there. */
const EASINGS = ["ease", "linear", "ease-in", "ease-out", "ease-in-out"]
const FIRST_TRANSITION = [
	["transition-property", "all"],
	["transition-duration", "150ms"],
	["transition-timing-function", "ease-out"],
] as const

const FIRST_OUTLINE = [
	["outline-width", "1px"],
	["outline-style", "solid"],
	["outline-color", "#18181b"],
	["outline-offset", "0px"],
] as const

/** The same properties, each cleared. */
const cleared = (props: ReadonlyArray<string>) => props.map((prop) => [prop, ""] as const)

/** Whether the layer keeps a value for any of them: whether a section of them has something in it. */
const holds = (layer: Layer, props: ReadonlyArray<string>): boolean =>
	props.some((prop) => (layer.styles[prop] ?? "") !== "")

/** How far the radius slider goes; a layer rounder than that takes it further. */
const RADIUS_REACH = 64

/** What a turn or a flip is called on its button. */
const ORIENT_WORDS = {
	quarter: "Rotate 90°",
	across: "Flip left to right",
	down: "Flip top to bottom",
} as const satisfies Record<Orientation, string>

/** Two links of a chain: a field's sides held together, or split. */
const SidesIcon = <M>(h: Html.H<M>) =>
	h.svg
		.attrs({
			width: "14",
			height: "14",
			viewBox: "0 0 24 24",
			fill: "none",
			stroke: "currentColor",
			"stroke-width": "1.8",
			"stroke-linecap": "round",
			"stroke-linejoin": "round",
			"aria-hidden": "true",
		})
		.children(h.path.attrs({ d: iconPaths.link }))

/** A border's width, style or color on a side: each side has its own, picked above the fields. */
const BORDER_PART = /^border-(?:top|right|bottom|left)-(?:width|style|color)$/u

/**
 * What the properties hold, as one value: the one they share, or each side's as CSS's shorthand
 * writes them ("8px 16px") over a box's sides or a gap; "" when one is not set, or they differ
 * otherwise.
 */
export const shared = (layer: Layer, props: ReadonlyArray<string>): string =>
	sharedOf(layer.styles, props)

const sharedOf = (
	styles: Readonly<Record<string, string>>,
	props: ReadonlyArray<string>,
): string => {
	const values = props.map((prop) => styles[prop] ?? "")
	if ((props.length === 2 || props.length === 4) && !BORDER_PART.test(props[0] ?? "")) {
		return gathered(values)
	}
	const first = values[0] ?? ""
	return values.every((value) => value === first) ? first : ""
}

/** What a field says, greyed, while its properties hold values it can't show as one. */
const mixedOf = (layer: Layer, mixed: ReadonlySet<string>, props: ReadonlyArray<string>): string =>
	(shared(layer, props) === "" && holds(layer, props)) || props.some((prop) => mixed.has(prop))
		? "Mixed"
		: ""

/** What a menu of choices shows while the layers picked differ: it can't be picked itself. */
const mixedOption = <M>(h: Html.H<M>) =>
	h.option.key("mixed").attrs({ value: "", selected: "", disabled: "" }).children("Mixed")

interface InspectorTo<M> extends MotionTo<M> {
	/** a color becomes a token, wherever it is used in what is picked */
	readonly colorNamed: (color: string) => M
	readonly named: (name: string) => M
	/** the icon picked in place of the one there */
	readonly iconSwapped: (icon: Icon) => M
	readonly wrote: (content: string) => M
	/** the words for a text as they are typed, before they are written */
	readonly typed: (content: string) => M
	/** the properties take the value; "" clears them */
	readonly styled: (props: ReadonlyArray<string>, value: string) => M
	/** the selected frame holds its layers another way, each staying where it is */
	readonly laidOut: (layout: Layout) => M
	/** the picked layers are sized another way along an axis */
	readonly sized: (axis: "width" | "height", as: Sizing) => M
	/** the picked layers keep to something else of their frames along an axis, staying where they are */
	readonly constrained: (axis: Axis, as: Constraint) => M
	/** every picked layer leaves its frame's flow where it is, or joins it again */
	readonly absoluted: () => M
	/** the selected layer takes each property's value, in one edit; "" clears one */
	/** one color changed to another wherever what is picked uses it: shown (live), or kept */
	readonly recolored: (from: string, to: string, live: boolean) => M
	/** the selected frame's layout guides are these, as the text a layer keeps them in; "" for none */
	readonly guided: (text: string) => M
	/** every picked layer takes each property's value, in one edit; "" clears one */
	readonly dressed: (styles: ReadonlyArray<readonly [string, string]>) => M
	/** every picked layer turns a quarter, or flips, from how it lies */
	readonly oriented: (how: Orientation) => M
	/** the layer is hidden, or shown again */
	readonly hiddenToggled: (layer: string) => M
	/** a color's swatch was pressed: its picker opens, or closes when it was open */
	readonly picking: (prop: string | null) => M
	/** a field over a box's sides opens a field for each side, or goes back to one for them all */
	readonly eachSide: (label: string) => M
	/** the border's fields are for this side from now on */
	readonly borderSided: (side: BorderSide) => M
	/** the picker moved: a color to show while it is dragged (live), or to keep */
	readonly tinted: (props: ReadonlyArray<string>, value: string, live: boolean) => M
	readonly stateShown: (state: State | null) => M
	/** the layer's top frame shown at a width, and styled for it and up when `from` names it; null, at its own */
	readonly widthShown: (width: number | null, from?: string) => M
	/** the layer goes into this frame, at its end */
	readonly moved: (frame: string) => M
	/** the page shown takes this name */
	readonly pageNamed: (name: string) => M
	/** the color behind the page's layers written or picked; nothing written clears it */
	readonly pageBackground: (value: string) => M
	/** the page shown is deleted, with what is on it */
	readonly pageRemoved: () => M
	/** the frame takes a screen's size: its width, and the least it is tall */
	readonly screened: (width: string, height: string) => M
	/** the frame becomes a component, or stops being one */
	readonly componentToggled: () => M
	/** a new instance of the component, beside it */
	readonly instanceAdded: () => M
	/** the instance's component is selected and shown */
	readonly wentToComponent: () => M
	/** a part is picked: the instance that draws it is picked instead */
	readonly partInstance: () => M
	/** the instance's value for one prop of its component; null gives the default back */
	readonly propSet: (prop: string, value: string | null) => M
	/** the component's prop list, authored here */
	readonly propRenamed: (prop: string, name: string) => M
	readonly propDeleted: (prop: string) => M
	readonly propDefault: (prop: string, option: string) => M
	readonly propOptionAdded: (prop: string) => M
	readonly propOptionRenamed: (prop: string, option: string, name: string) => M
	readonly propOptionDeleted: (prop: string, option: string) => M
	readonly propPicked: (layer: string) => M
	readonly editingOption: (prop: string, option: string | null) => M
	/** copies the ready prompt that updates the component in code */
	readonly codeCopied: () => M
	/** the instance becomes a plain frame holding copies of its component's layers */
	readonly detached: () => M
	/** one part of what the instance draws is drawn as its component's again */
	readonly partReset: (path: string) => M
	/** the instance holds nothing it changed of its component's layers any more */
	readonly instanceReset: () => M
	/** the instance's own words for one of its component's texts; "" gives back the component's */
	readonly worded: (text: string, words: string) => M
	/** a font the design doesn't have was chosen for the picked texts */
	readonly fontWanted: (from: FontsFrom) => M
	/** the selected text uses a text style, by name; "" none, keeping its type */
	readonly textStyleUsed: (style: string) => M
	/** a new text style is made of the selected text's type, and the text uses it */
	readonly textStyleMade: () => M

	/** a click on the layer, when presented, shows this frame; "" none */
	readonly linked: (frame: string) => M
	/** the picked layers line up on the outermost of them */
	readonly aligned: (how: Alignment | Spread | typeof TIDY) => M
	/** a drawing's stroke width set: the drawing grows to hold it */
	readonly stroked: (width: string) => M
	/** a shader's or a control's settings, shown while something is dragged (live), or kept */
	readonly contentSet: (content: string, live: boolean) => M
	/** a picture was picked to fill the selected layer */
	readonly fillPicked: (file: File) => M
}

/** The picker the Page section's background opens, told from every layer's property. */
const PAGE_BACKGROUND = "page-background"

export const Inspector = <M, R>(
	h: Html.H<M>,
	options: {
		/** what is shown in its place: what the tool in hand offers */
		readonly instead: View.Content<M, R> | false
		/** the row over its sections: who else is here, and the zoom (PanelTop.ts) */
		readonly top?: View.Content<M, R> | false
		readonly layer: Layer | undefined
		/** the properties a text's words, or those picked, differ in: each is left unset in `layer` */
		readonly mixed: ReadonlySet<string>
		readonly locked: boolean
		/** the design is archived, which is why it is locked */
		readonly archived: boolean
		/** its reader may bring it back: said beside why it is locked, and to nobody else */
		readonly restores: boolean
		/** the words being typed for a text, kept by the page until they are written */
		readonly typing: { readonly layer: string; readonly words: string } | null
		/** the color property whose picker is open */
		readonly picking: string | null
		/** the colors used in what is picked, and the one being changed */
		readonly used: ReadonlyArray<UsedColor>
		readonly recolor: Recolor | null
		/** the page shown: its name is changed here while no layer is selected */
		readonly page: { readonly name: string; readonly background?: string | undefined } | undefined
		/** whether the page shown may be deleted: not the only one */
		readonly spare: boolean
		/** the frames a click on the selected layer could show when presented: those on a page, by page */
		readonly targets: ReadonlyArray<{ readonly id: string; readonly name: string }>
		/** the frames the selected layer could go into: not itself, nor anything in it */
		readonly frames: ReadonlyArray<{ readonly id: string; readonly name: string }>
		/** the colors the design already uses, the most used first: offered in every picker */
		readonly colors: ReadonlyArray<string>
		/** the file's tokens, by name */
		readonly tokens: ReadonlyArray<Tokened>
		/** how many typed colors were turned away: a color field is made anew by each, to show what is kept */
		readonly refusals: number
		/** what an instance's change at a path of its component calls that part: its name or words */
		readonly partName?: ((path: string) => string) | undefined
		/** the fonts the file carries, by family */
		readonly fonts: ReadonlyArray<Carried>
		/** the file's text styles, by name */
		readonly textStyles: ReadonlyArray<TextStyleValue & { readonly name: string }>
		readonly motions: ReadonlyArray<Omit<Motion, "deleted">>
		/** the frame the selected layer is in, which decides what filling means */
		readonly parent: Layer | undefined
		/** the size the selected layer is drawn at now, in its own pixels; null before it is measured */
		readonly drawn: { readonly width: number; readonly height: number } | null
		/** what the selected layer is drawn with, by property: shown greyed where nothing is stored */
		readonly computed?: Readonly<Record<string, string>>
		/** for an instance, its component while it is there, and the texts it may give words */
		readonly component: Layer | undefined
		readonly texts: ReadonlyArray<Layer>
		/** a part of an instance picked: the instance's name and the part's own, for the header */
		readonly part: {
			readonly instance: string
			readonly name: string
			readonly label: string
		} | null
		/** how to connect an agent, shown while nothing is picked */
		/** where the picked component lives in code */
		readonly code: { readonly path: string; readonly export: string } | null
		/** the variant being edited of the picked component: which choice prop, and the option */
		readonly editing: { readonly prop: string; readonly option: string | null } | null
		/** the choice props of the picked component, for the variant select */
		readonly choices: ReadonlyArray<{
			readonly prop: string
			readonly name: string
			readonly options: ReadonlyArray<{ readonly id: string; readonly name: string }>
		}>
		/** a picked component's prop definitions, each with the layers it drives by name */
		readonly propsEditor: ReadonlyArray<{
			readonly prop: PropDef
			readonly drives: ReadonlyArray<{ readonly id: string; readonly name: string }>
		}>
		/** the component's props, resolved for the instance: one control each, in order */
		readonly props: ReadonlyArray<
			| {
					readonly kind: "text" | "picture"
					readonly prop: string
					readonly name: string
					readonly said: string
			  }
			| {
					readonly kind: "toggle"
					readonly prop: string
					readonly name: string
					readonly said: boolean
			  }
			| {
					readonly kind: "choice"
					readonly prop: string
					readonly name: string
					readonly said: string
					readonly options: ReadonlyArray<{ readonly id: string; readonly name: string }>
			  }
			| {
					readonly kind: "swap"
					readonly prop: string
					readonly name: string
					readonly said: string
					readonly among: ReadonlyArray<{ readonly id: string; readonly name: string }>
			  }
		>
		readonly connect: View.Content<M, R>
		/** how the selected layer is saved and copied: the last section */
		readonly saves: View.Content<M, R> | false
		/** the state the layer is shown in, and whether it is a button or in one */
		readonly state?: State | undefined
		readonly pressable?: boolean
		/** the width of the layer's top frame, the one it is shown at, those offered, and what the layer changes */
		readonly widths?:
			| {
					readonly own: string
					readonly trying: Trying | undefined
					readonly offered: ReadonlyArray<readonly [width: string, pixels: number]>
					readonly changes: ReadonlyArray<WidthChange>
			  }
			| undefined
		/** how many layers are picked, the selected one among them */
		readonly picked: number
		/** the fields over a box's sides (Padding, Corners) shown as a field for each side */
		readonly eachSide?: ReadonlyArray<string>
		/** which side of the layer the border's fields are for */
		readonly borderSide: BorderSide
		readonly to: InspectorTo<M>
	},
) => {
	const { layer, to, locked } = options
	if (options.instead !== false) {
		return options.instead
	}
	if (layer === undefined) {
		// what the page's color picker offers: the colors the design uses, and its tokens
		const pageColors = {
			colors: options.colors,
			tokens: options.tokens,
			refusals: options.refusals,
		}
		// a part picked of a text being typed stays picked while it is styled here (Stage.ts)
		return h.aside
			.attrs({ "aria-label": "Inspector", "data-styles-text": "", ...sx(styles.root) })
			.onMount(leaveOnEscape())
			.children(
				options.top ?? false,
				options.page !== undefined &&
					h.section.attrs({ "aria-label": "Page", ...sx(styles.group) }).children(
						h.h3.attrs(sx(styles.heading)).children("Page"),
						h.label.attrs(sx(styles.field)).children(
							"Page name",
							Input(h, { size: "sm", style: styles.control })
								.key(`page:${options.page.name}`)
								.attrs({ value: options.page.name, disabled: locked ? "" : undefined })
								.on("change", ({ value }) => to.pageNamed(value.trim())),
						),
						// the color behind the page's layers: a swatch and the value, the picker under them
						h.div.attrs(sx(styles.field, styles.wide)).children(
							h.span.children("Page background"),
							h.div.attrs(sx(styles.tinted)).children(
								...ColorCells(h, {
									key: PAGE_BACKGROUND,
									label: "Page background",
									value: options.page.background ?? "",
									hint: "Default",
									open: options.picking === PAGE_BACKGROUND && !locked,
									locked,
									palette: pageColors,
									toggled: to.picking(options.picking === PAGE_BACKGROUND ? null : PAGE_BACKGROUND),
									typed: to.pageBackground,
								}),
							),
							options.picking === PAGE_BACKGROUND &&
								!locked &&
								PickerOn(h, {
									key: "pick:page-background",
									value: options.page.background ?? "",
									otherwise: "#EEEEEE",
									palette: pageColors,
									tinted: (picked, live) => (live ? undefined : to.pageBackground(picked)),
									typed: to.pageBackground,
								}),
						),
						options.spare &&
							!locked &&
							Button(h, { size: "sm", emphasis: "ghost" })
								.on("click", to.pageRemoved())
								.children("Delete page"),
					),
				!locked && options.connect,
				// an archived design is looked at: nothing in it is picked, and this says the way back
				(!options.archived || options.restores) &&
					h.p
						.attrs(sx(styles.none))
						.children(
							options.archived
								? "This design is archived. Restore it to change it."
								: locked
									? "Select a layer to see its styles."
									: "Select a layer to see and change its styles.",
						),
			)
	}
	// what the layer is drawn with where every one of `props` agrees, or nothing
	const drawnAs = (props: ReadonlyArray<string>) => sharedOf(options.computed ?? {}, props)
	// A field: its caption inside the frame before the value, short where the panel is tight, and its
	// whole name said aloud and shown on hover. A length in pixels shows its number, the unit after it
	// muted; a number typed alone is taken in pixels, as it always was.
	const limitsShown =
		options.eachSide?.includes(LIMITS) === true ||
		LIMIT_PROPS.some(
			(prop) => shared(layer, [prop]) !== "" && !(prop === "min-width" && isFillsLeast(layer)),
		)
	const tokened = tokening(h, {
		layer: layer.id,
		tokens: options.tokens,
		locked,
		valueOf: (props) => shared(layer, props),
		styled: to.styled,
	})
	const field = (
		label: string,
		props: ReadonlyArray<string>,
		{
			wide = false,
			named,
			says,
			rest,
			percent = false,
		}: {
			wide?: boolean
			named?: string
			says?: string | undefined
			/** what a field nothing stores and the browser reports nothing for shows greyed: what the property is at rest */
			rest?: string
			/** the field reads and takes a percentage of what CSS writes as a share: Opacity */
			percent?: boolean
		} = {},
	) => {
		const value = shared(layer, props)
		const hint = mixedOf(layer, options.mixed, props) || drawnAs(props) || (rest ?? "")
		const px = !percent && (value === "" ? inPx(hint) !== undefined : inPx(value) !== undefined)
		const shown = (written: string) =>
			percent ? asPercent(written) : px ? (inPx(written) ?? "") : written
		const caption = captionOf(label)
		// pointed at, it says what it does when its name alone would not
		const title = says ?? label
		return tokened(
			{ name: named ?? label, caption, props, style: wide && styles.wide },
			h.label.attrs({ title, ...sx(styles.field, wide && styles.wide) }).children(
				InputGroup(
					h,
					{
						quiet: true,
						// a number's caption is dragged sideways to change it
						start:
							scrubbed(value, 0, false) === undefined || locked
								? caption
								: h.span
										.attrs({
											title: "Drag sideways to change",
											"data-from": value,
											...sx(styles.scrub, styles.inFrame),
										})
										.onMount(scrub(({ value, live }) => to.tinted(props, value, live)))
										.children(caption),
						...(px && { end: "px" }),
						...(percent && { end: "%" }),
						style: styles.frame,
					},
					Input(h, { size: "sm", style: styles.control })
						// a value refused goes back to the one kept
						.key(`${layer.id}:${props[0] ?? label}:${value}:${options.refusals}`)
						.attrs({
							value: shown(value),
							"aria-label": named ?? label,
							placeholder: shown(hint) || undefined,
							disabled: locked ? "" : undefined,
							spellcheck: "false",
						})
						.on("change", ({ value }) => to.styled(props, value.trim())),
				),
			),
		)
	}
	// a field over a box's sides: one value for them all ("8px", "8px 16px"), or, split, one for each
	// each side's caption, and what it is called aloud
	const mode =
		layer.styles["mode"] ??
		(layer.parent === null && layer.styles["color-scheme"] === "dark" ? "dark" : "")
	const sides = (
		label: string,
		props: ReadonlyArray<string>,
		names: ReadonlyArray<readonly [string, string]>,
		says?: string,
		// the sides two by two while they are not split: each pair's caption, its name aloud, its sides
		pairs: ReadonlyArray<readonly [string, string, ReadonlyArray<string>]> = [],
	) => {
		const split = options.eachSide?.includes(label) === true
		const toggle = Button(h, {
			size: "sm",
			emphasis: "ghost",
			...(split && { style: styles.split }),
		})
			.attrs({
				"aria-label": `${label} for each side`,
				"aria-pressed": split ? "true" : "false",
				title: split ? "One value for every side" : "A value for each side",
			})
			.on("click", to.eachSide(label))
			.children(SidesIcon(h))
		return split
			? h.div.attrs(sx(styles.field, styles.wide)).children(
					h.div
						.attrs(sx(styles.sidesHead))
						.children(h.span.attrs({ title: says }).children(label), toggle),
					h.div.attrs(sx(styles.pair)).children(
						props.map((prop, index) =>
							field(names[index]?.[0] ?? prop, [prop], {
								named: `${label} ${names[index]?.[1] ?? prop}`,
							}),
						),
					),
				)
			: h.div
					.attrs(sx(styles.sides, styles.wide))
					.children(
						pairs.length === 0
							? h.div.attrs(sx(styles.grow)).children(field(label, props, { wide: true, says }))
							: h.div
									.attrs({ title: says, ...sx(styles.grow) })
									.children(
										label,
										h.div
											.attrs(sx(styles.pair))
											.children(
												pairs.map(([caption, name, over]) =>
													field(caption, over, { named: `${label} ${name}` }),
												),
											),
									),
						toggle,
					)
	}
	// a grid's columns or rows: a count of equal ones, or any tracks as CSS writes them
	const tracks = (label: string, prop: string) =>
		h.label.attrs(sx(styles.field, styles.wide)).children(
			label,
			Input(h, { size: "sm", style: styles.control })
				.key(`${layer.id}:${prop}:${shared(layer, [prop])}`)
				.attrs({
					value: tracksShown(shared(layer, [prop])),
					// what it is drawn with, greyed; the hint for typing moves to its title then
					placeholder: drawnAs([prop]) || TRACKS_HINT,
					title: drawnAs([prop]) === "" ? undefined : TRACKS_HINT,
					disabled: locked ? "" : undefined,
					spellcheck: "false",
				})
				.on("change", ({ value }) => to.styled([prop], tracksWritten(value))),
		)
	/** A section with nothing in it until "+" gives it its first values; "−" takes them all away. */
	const gained = <const C extends ReadonlyArray<View.Input<M, unknown>>>(
		name: string,
		props: ReadonlyArray<string>,
		first: ReadonlyArray<readonly [string, string]>,
		...fields: C
	) =>
		holds(layer, props) || props.some((prop) => options.mixed.has(prop))
			? group(name, removes(`Remove ${name.toLowerCase()}`, to.dressed(cleared(props))), ...fields)
			: group(name, adds(`Add ${name.toLowerCase()}`, to.dressed(first)))
	/** How many lines a text shows before it is cut with an ellipsis; emptied, it shows them all. */
	const maxLines = () => {
		const lines = linesOf(layer.styles)
		const title =
			"How many lines show before the rest is cut with an ellipsis. Empty shows them all."
		return h.label.attrs({ title, ...sx(styles.field) }).children(
			InputGroup(
				h,
				{ quiet: true, start: "Max lines", style: styles.frame },
				Input(h, { size: "sm", style: styles.control })
					.key(`${layer.id}:max-lines:${lines ?? ""}`)
					.attrs({
						value: lines === null ? "" : String(lines),
						"aria-label": "Max lines",
						placeholder: "All",
						inputmode: "numeric",
						disabled: locked ? "" : undefined,
					})
					.on("change", ({ value }) => {
						const typed = Number.parseInt(value, 10)
						const next = value.trim() === "" ? null : typed > 0 ? typed : lines
						// not cut and still not: an overflow set by hand stays
						return to.dressed(next === lines ? [] : clampedTo(next))
					}),
			),
		)
	}
	const shadows = (which: {
		readonly prop: ShadowProp
		readonly inset: boolean
		readonly word: string
	}) =>
		Shadows(h, {
			...which,
			layer,
			locked,
			palette,
			picking: options.picking,
			toPicking: to.picking,
			to,
		})
	/** what every picker here offers */
	const palette = {
		colors: options.colors,
		tokens: options.tokens,
		refusals: options.refusals,
		named: to.colorNamed,
	}
	// a color: its value as written, a swatch of it, and under them its picker when open
	const tint = (label: string, props: ReadonlyArray<string>) => {
		const prop = props[0] ?? label
		const value = shared(layer, props)
		const open = options.picking === prop && !locked
		return h.div.attrs(sx(styles.field, styles.wide)).children(
			// the caption names the field alone: a label around both would name the swatch
			h.span.children(label),
			h.div.attrs(sx(styles.tinted)).children(
				...ColorCells(h, {
					key: `${layer.id}:${prop}`,
					label,
					value,
					hint: mixedOf(layer, options.mixed, props) || drawnAs(props),
					open,
					locked,
					palette,
					toggled: to.picking(open ? null : prop),
					typed: (typed) => to.styled(props, typed),
				}),
			),
			open &&
				PickerOn(h, {
					key: `pick:${layer.id}:${prop}`,
					value,
					palette,
					tinted: (picked, live) => to.tinted(props, picked, live),
					typed: (picked) => to.styled(props, picked),
				}),
		)
	}
	// a drawing's color, written on its svg: picked as any color is, kept once the picker is let go
	const look = (label: string, attr: "stroke" | "fill") => {
		const value = lookOf(layer.content)?.[attr] ?? ""
		const key = `drawing:${attr}`
		const open = options.picking === key && !locked
		const drawn = { colors: options.colors, tokens: options.tokens, refusals: options.refusals }
		const wrote = (typed: string) => to.wrote(withLook(layer.content, attr, typed))
		return h.div.attrs(sx(styles.field, styles.wide)).children(
			h.span.children(label),
			h.div.attrs(sx(styles.tinted)).children(
				...ColorCells(h, {
					key: `${layer.id}:${key}`,
					label,
					value,
					hint: "none",
					orNone: true,
					open,
					locked,
					palette: drawn,
					toggled: to.picking(open ? null : key),
					typed: wrote,
				}),
			),
			open &&
				PickerOn(h, {
					key: `pick:${layer.id}:${key}`,
					value,
					otherwise: "#18181B",
					palette: drawn,
					tinted: (picked, live) => (live ? undefined : wrote(picked)),
					typed: wrote,
				}),
		)
	}
	const icon = layer.kind === "vector" ? iconOf(layer.content) : undefined
	// what a section's heading offers: "+" gives the layer its first value or one more, and "−" takes
	// what is in it away. An archived design is only looked at.
	const adds = (label: string, on: M) => !locked && IconButton(h, { label, icon: "plus", on })
	const removes = (label: string, on: M) => !locked && IconButton(h, { label, icon: "minus", on })
	const group = <
		const A extends View.Input<M, unknown>,
		const C extends ReadonlyArray<View.Input<M, unknown>>,
	>(
		name: string,
		action: A,
		...fields: C
	) => Section(h, name, action, ...fields)

	const size = (axis: "width" | "height") =>
		SizeField(h, {
			axis,
			layer,
			parent: options.parent,
			locked,
			drawn: options.drawn === null ? null : options.drawn[axis],
			mixed: options.mixed.has(axis),
			refusals: options.refusals,
			typed: (value) => to.styled([axis], value),
			scrubbed: (value, live) => to.tinted([axis], value, live),
			sized: (as) => to.sized(axis, as),
			tokened,
		})
	const choice = (
		label: string,
		over: string | ReadonlyArray<string>,
		given: ReadonlyArray<string>,
		says?: string,
	) => {
		const props = typeof over === "string" ? [over] : over
		const prop = props[0] ?? label
		const now = shared(layer, props)
		// a value written some other way stays a choice, so picking does not lose it unseen
		const values = now === "" || given.includes(now) ? given : [now, ...given]
		// nothing stored: the choice left empty says, greyed, what the layer is drawn with
		const drawn = now === "" ? mixedOf(layer, options.mixed, props) || drawnAs(props) : ""
		// its caption inside the frame before the choice, as every field here has it; a caption and a
		// word chosen need the panel's width, so a choice has a row of its own
		return tokened(
			{ name: label, caption: captionOf(label), props, style: styles.wide },
			h.label.attrs({ title: says ?? label, ...sx(styles.field, styles.wide) }).children(
				InputGroup(
					h,
					{ quiet: true, start: captionOf(label), style: styles.frame },
					Select(h, { size: "sm", style: [styles.control, drawn !== "" && styles.drawn] })
						.key(`${layer.id}:${prop}:${now}`)
						// named by its caption alone: the label around it would also say every option
						.attrs({ "aria-label": label, disabled: locked ? "" : undefined })
						.on("change", ({ value }) => to.styled(props, value))
						.children(
							["", ...values].map((value) =>
								h.option
									.key(value)
									.attrs({ value, selected: now === value ? "" : undefined })
									.children(value === "" ? drawn || "—" : value),
							),
						),
				),
			),
		)
	}
	const font = carriedIn(layer.styles["font-family"] ?? "", options.fonts)
	const flex = isFlex(layer)
	const grid = isGrid(layer)
	const placed = isAbsolute(layer.styles)
	const inGrid = options.parent !== undefined && isGrid(options.parent)
	// how round its corners are: a slider for the four together in pixels, and the number or one for
	// each corner under it. Words and drawings are seldom rounded, so theirs waits to be asked for
	const radius = () => {
		if (layer.kind !== "frame" && layer.kind !== "image" && !holds(layer, RADIUS)) {
			return group("Radius", adds("Add radius", to.styled(RADIUS, FIRST_RADIUS)))
		}
		const now = shared(layer, RADIUS)
		const round = now === "" ? 0 : Number(inPx(now))
		return group(
			"Radius",
			false,
			// a percentage, or corners that differ, are not one number of pixels
			!Number.isNaN(round) &&
				(now !== "" || !holds(layer, RADIUS)) &&
				h.div.attrs(sx(styles.wide)).children(
					Slider(h, {
						key: `${layer.id}:radius`,
						label: "Radius slider",
						hideLabel: true,
						showValue: false,
						value: round,
						max: Math.max(RADIUS_REACH, Math.ceil(round)),
						format: (value) => `${value}px`,
						disabled: locked,
						onMove: (value) => to.tinted(RADIUS, `${value}px`, true),
						onCommit: (value) => to.tinted(RADIUS, `${value}px`, false),
					}),
				),
			sides("Radius", RADIUS, [
				["Top left", "top left"],
				["Top right", "top right"],
				["Bottom right", "bottom right"],
				["Bottom left", "bottom left"],
			]),
		)
	}
	// what a frame is as a part: a component to use again, an instance of one, or neither. A
	// part picked of an instance takes the instance's block: its owner's component offers texts
	const components = () => {
		if (layer.master === null && options.part === null) {
			return h.div.attrs(sx(styles.field, styles.wide)).children(
				layer.component && h.span.children("Component"),
				!locked &&
					h.div.attrs(sx(styles.actions)).children(
						layer.component &&
							Button(h, { size: "sm", emphasis: "outline" })
								.on("click", to.instanceAdded())
								.children("Create instance"),
						Button(h, { size: "sm", emphasis: "ghost" })
							.on("click", to.componentToggled())
							.attrs({ title: layer.component ? undefined : INSPECTOR_SAYS.makeComponent })
							.children(layer.component ? "Stop being a component" : "Make component"),
					),
			)
		}
		const component = options.component
		return h.div.attrs(sx(styles.field, styles.wide)).children(
			h.span.children(
				component === undefined
					? "Instance of a component that is gone"
					: `Instance of ${component.name === "" ? "a component" : component.name}`,
			),
			h.div.attrs(sx(styles.actions)).children(
				component !== undefined &&
					Button(h, { size: "sm", emphasis: "ghost" })
						.on("click", to.wentToComponent())
						.children("Go to component"),
				// one more of the same beside it, with this one's words: three cards are three presses
				!locked &&
					Button(h, { size: "sm", emphasis: "outline" })
						.on("click", to.instanceAdded())
						.children("Create another"),
				// what it changed of its component's layers, given back at once: shown only while it holds some
				!locked &&
					Object.keys(layer.parts ?? {}).length > 0 &&
					Button(h, { size: "sm", emphasis: "ghost" })
						.on("click", to.instanceReset())
						.children("Reset instance"),
				!locked &&
					Button(h, { size: "sm", emphasis: "ghost" })
						.on("click", to.detached())
						.children("Detach instance"),
			),
			// the instance's own words for each text of its component: what it changed at the
			// text's path, or none, which draws the component's words
			options.texts.map((text) => {
				const change = layer.parts?.[text.id]
				const said =
					change?.content ??
					(change === undefined ? (wordsOf(layer.content).get(text.id) ?? "") : "")
				return h.label
					.key(text.id)
					.attrs(sx(styles.field))
					.children(
						text.name === "" ? "Text" : text.name,
						Input(h, { size: "sm", style: styles.control })
							.key(`${layer.id}:words:${text.id}:${said}`)
							.attrs({
								value: said,
								placeholder: text.content,
								disabled: locked ? "" : undefined,
							})
							.on("change", ({ value }) => to.worded(text.id, value)),
					)
			}),
		)
	}
	/** How words are drawn: a text's, and those in a control. */
	const lettered = () =>
		[
			h.div.attrs(sx(styles.field, styles.wide)).children(
				h.span.children("Font"),
				tokened(
					{ name: "Font", caption: "", props: ["font-family"] },
					FontField(h, {
						key: `${layer.id}:font`,
						props: {
							value: shared(layer, ["font-family"]),
							drawn: mixedOf(layer, options.mixed, ["font-family"]) || drawnAs(["font-family"]),
							carried: options.fonts.map((each) => each.family),
							locked,
						},
						onEmit: only({
							Used: ({ stack }) => to.styled(["font-family"], stack),
							WantedGoogle: ({ family }) => to.fontWanted(FontsFrom.Google({ family })),
							WantedComputer: ({ family }) => to.fontWanted(FontsFrom.Computer({ family })),
						}),
					}),
				),
			),
			field("Font size", ["font-size"]),
			choice("Weight", "font-weight", weightsOf(font)),
			choice("Italic", "font-style", ["normal", "italic"]),
			...FontSettings(h, {
				layer,
				font,
				locked,
				open: featuresOpen(options.eachSide),
				to,
			}),
			field("Line height", ["line-height"]),
			field("Letter spacing", ["letter-spacing"]),
			choice("Align", "text-align", ["left", "center", "right", "justify"]),
		] as const
	// a part picked of a text being typed stays picked while it is styled here (Stage.ts)
	return h.aside
		.attrs({
			"aria-label": "Inspector",
			"data-styles-text": "",
			"data-part":
				options.part === null ? "none" : `${options.part.instance}~${options.part.label}`,
			...sx(styles.root),
		})
		.onMount(leaveOnEscape())
		.children(
			options.top ?? false,
			options.code !== null &&
				h.section
					.key("code")
					.attrs({ "aria-label": "In code", ...sx(styles.group) })
					.children(
						h.span
							.attrs(sx(styles.holds))
							.children(`In code: ${options.code.path}#${options.code.export}`),
						Button(h, { size: "sm", emphasis: "outline" })
							.attrs({ title: "Copies a prompt your coding agent can run" })
							.on("click", to.codeCopied())
							.children("Update in code"),
					),
			options.part !== null &&
				h.section
					.key("inside")
					.attrs({ "aria-label": `Inside ${options.part.name}`, ...sx(styles.group) })
					.children(
						h.span
							.attrs(sx(styles.holds))
							.children(`Inside ${options.part.name} — ${options.part.label}`),
						Button(h, { size: "sm", emphasis: "ghost" })
							.on("click", to.partInstance())
							.children("Select instance"),
					),
			layer.component &&
				options.choices.length > 0 &&
				h.section
					.key("variant")
					.attrs({ "aria-label": "Editing variant", ...sx(styles.group) })
					.children(
						h.span.attrs(sx(styles.holds)).children("Editing variant"),
						...options.choices.map((choice) => {
							// only the choice being edited shows its option: another choice is at its base
							const shown = options.editing?.prop === choice.prop ? options.editing.option : null
							return h.label
								.key(choice.prop)
								.attrs(sx(styles.field))
								.children(
									choice.name,
									Select(h, { size: "sm", style: styles.control })
										.key(`${choice.prop}:${shown ?? "base"}`)
										.attrs({ "aria-label": `Editing ${choice.name}` })
										.on("change", ({ value }) =>
											to.editingOption(choice.prop, value === "" ? null : value),
										)
										.children(
											[{ id: "", name: "Base" }, ...choice.options].map((option) =>
												h.option
													.attrs({
														value: option.id,
														selected: option.id === (shown ?? "") ? "" : undefined,
													})
													.children(option.name),
											),
										),
								)
						}),
					),
			layer.component &&
				options.propsEditor.length > 0 &&
				h.section
					.key("props-editor")
					.attrs({ "aria-label": "Props editor", ...sx(styles.group) })
					.children(
						h.span.attrs(sx(styles.holds)).children("Props"),
						options.propsEditor.map(({ prop, drives }) =>
							h.div
								.key(prop.id)
								.attrs(sx(styles.field, styles.wide))
								.children(
									h.div.attrs(sx(styles.actions)).children(
										Input(h, { size: "sm", style: styles.control })
											.key(`${prop.id}:name:${prop.name}`)
											.attrs({
												value: prop.name,
												"aria-label": `Prop ${prop.name} name`,
											})
											.on("change", ({ value }) => to.propRenamed(prop.id, value)),
										h.span
											.attrs(sx(styles.holds))
											.children(
												prop._tag === "Toggle"
													? "shown or hidden"
													: prop._tag === "Choice"
														? `one of ${prop.options.length}`
														: prop._tag === "Swap"
															? "a component to draw"
															: "words",
											),
										...drives.map((one) =>
											Button(h, { size: "sm", emphasis: "ghost" })
												.key(`drive:${one.id}`)
												.attrs({ title: `Pick ${one.name}` })
												.on("click", () => to.propPicked(one.id))
												.children(one.name),
										),
										Button(h, { size: "sm", emphasis: "ghost", tone: "danger" })
											.on("click", () => to.propDeleted(prop.id))
											.children("Delete"),
									),
									prop._tag === "Choice" &&
										h.div.attrs(sx(styles.actions)).children(
											...prop.options.map((option) =>
												h.div
													.key(option.id)
													.attrs(sx(styles.actions))
													.children(
														Button(h, {
															size: "sm",
															emphasis: option.id === prop.default ? "outline" : "ghost",
														})
															.attrs({
																title:
																	option.id === prop.default ? "The default" : "Make the default",
																"aria-pressed": option.id === prop.default ? "true" : "false",
															})
															.on("click", () => to.propDefault(prop.id, option.id))
															.children(option.id === prop.default ? "Default" : "Set default"),
														Input(h, { size: "sm", style: styles.control })
															.key(`${option.id}:name:${option.name}`)
															.attrs({
																value: option.name,
																"aria-label": `Option ${option.name} name`,
															})
															.on("change", ({ value }) =>
																to.propOptionRenamed(prop.id, option.id, value),
															),
														Button(h, { size: "sm", emphasis: "ghost", tone: "danger" })
															.on("click", () => to.propOptionDeleted(prop.id, option.id))
															.children("Delete"),
													),
											),
											Button(h, { size: "sm", emphasis: "outline" })
												.on("click", () => to.propOptionAdded(prop.id))
												.children("Add option"),
										),
								),
						),
					),
			options.props.length > 0 &&
				h.section
					.key("props")
					.attrs({ "aria-label": "Props", ...sx(styles.group) })
					.children(
						h.span.attrs(sx(styles.holds)).children("Props"),
						options.props.map((one) => {
							const set = (value: string | null) => to.propSet(one.prop, value)
							if (one.kind === "toggle") {
								return h.label
									.key(one.prop)
									.attrs(sx(styles.field))
									.children(
										one.name,
										Button(h, { size: "sm", emphasis: one.said ? "outline" : "ghost" })
											.attrs({
												"aria-pressed": one.said ? "true" : "false",
												"aria-label": `${one.name} shown`,
											})
											.on("click", () => set(one.said ? "" : "1"))
											.children(one.said ? "Shown" : "Hidden"),
									)
							}
							if (one.kind === "choice") {
								return h.label
									.key(one.prop)
									.attrs(sx(styles.field))
									.children(
										one.name,
										Select(h, { size: "sm", style: styles.control })
											.key(`${one.prop}:${one.said}`)
											.attrs({ "aria-label": one.name })
											.on("change", ({ value }) => set(value === "" ? null : value))
											.children(
												[{ id: "", name: "Component default" }, ...one.options].map((option) =>
													h.option
														.attrs({
															value: option.id,
															selected: option.id === one.said ? "" : undefined,
														})
														.children(option.name),
												),
											),
									)
							}
							if (one.kind === "swap") {
								return h.label
									.key(one.prop)
									.attrs(sx(styles.field))
									.children(
										one.name,
										Select(h, { size: "sm", style: styles.control })
											.key(`${one.prop}:${one.said}`)
											.attrs({ "aria-label": one.name })
											.on("change", ({ value }) => set(value === "" ? null : value))
											.children(
												[{ id: "", name: "None" }, ...one.among].map((one_) =>
													h.option
														.attrs({
															value: one_.id,
															selected: one_.id === one.said ? "" : undefined,
														})
														.children(one_.name),
												),
											),
									)
							}
							return h.label
								.key(one.prop)
								.attrs(sx(styles.field))
								.children(
									one.name,
									Input(h, { size: "sm", style: styles.control })
										.key(`${one.prop}:${one.said}`)
										.attrs({
											value: one.said,
											placeholder: one.kind === "picture" ? "an address of a picture" : undefined,
											"aria-label": one.name,
										})
										.on("change", ({ value }) => set(value === "" ? null : value)),
								)
						}),
					),
			// what the instance changed of each layer its component draws, one row per part with
			// the properties it holds there; the cross takes that part back to the component's own
			layer.master !== null &&
				Object.keys(layer.parts ?? {}).length > 0 &&
				h.section
					.key("overrides")
					.attrs({ "aria-label": "Overrides", ...sx(styles.group) })
					.children(
						Object.entries(layer.parts ?? {}).map(([path, change]) => {
							const holds = [
								...Object.keys(change.styles ?? {}),
								...(change.content !== undefined ? ["words"] : []),
								...(change.hidden !== undefined ? ["shown"] : []),
								...(change.master !== undefined ? ["component"] : []),
							]
							return h.div
								.key(path)
								.attrs(sx(styles.field, styles.wide))
								.children(
									h.span
										.attrs(sx(styles.part))
										.children(options.partName?.(path) ?? path.split("~").at(-1) ?? path),
									h.span.attrs(sx(styles.holds)).children(holds.join(", ")),
									!locked &&
										Button(h, { size: "sm", emphasis: "ghost" })
											.attrs({
												"aria-label": `Reset ${options.partName?.(path) ?? path.split("~").at(-1) ?? path}`,
											})
											.on("click", to.partReset(path))
											.children("✕"),
								)
						}),
					),
			// what the layer is, over how it looks: its name, the frame it is in, where a click goes
			group(
				"Layer",
				false,
				h.label.attrs({ title: "Name", ...sx(styles.field, styles.wide) }).children(
					InputGroup(
						h,
						{ quiet: true, start: "Name", style: styles.frame },
						Input(h, { size: "sm", style: styles.control })
							.key(`${layer.id}:name:${layer.name}:${options.picked > 1}`)
							// a layer with no name of its own goes by its words or its kind: say which
							.attrs({
								// one name is not several layers': what is typed here names the one the panel is of
								value: options.picked > 1 ? "" : layer.name,
								"aria-label": "Name",
								placeholder: options.picked > 1 ? `${options.picked} layers` : labelOf(layer),
								disabled: locked || options.picked > 1 ? "" : undefined,
							})
							.on("change", ({ value }) => to.named(value.trim())),
					),
				),
				layer.parent !== null &&
					options.frames.length > 1 &&
					h.div.attrs(sx(styles.field, styles.wide)).children(
						InputGroup(
							h,
							{ quiet: true, start: "Inside", style: styles.frame },
							Select(h, { size: "sm", style: styles.control })
								.key(`${layer.id}:inside:${layer.parent}:${options.mixed.has("parent")}`)
								.attrs({ "aria-label": "Inside", disabled: locked ? "" : undefined })
								.on("change", ({ value }) => to.moved(value))
								.children(
									options.mixed.has("parent") && mixedOption(h),
									options.frames.map((frame) =>
										h.option
											.key(frame.id)
											.attrs({
												value: frame.id,
												selected:
													frame.id === layer.parent && !options.mixed.has("parent")
														? ""
														: undefined,
											})
											.children(frame.name),
									),
								),
						),
					),
				// where a click on it goes when the design is presented
				h.div.attrs({ title: INSPECTOR_SAYS.linkTo, ...sx(styles.field, styles.wide) }).children(
					InputGroup(
						h,
						{ quiet: true, start: "Link to", style: styles.frame },
						Select(h, { size: "sm", style: styles.control })
							.key(`${layer.id}:link:${layer.link ?? ""}:${options.mixed.has("link")}`)
							.attrs({ "aria-label": "Link to", disabled: locked ? "" : undefined })
							.on("change", ({ value }) => to.linked(value))
							.children(
								options.mixed.has("link") && mixedOption(h),
								[
									{ id: "", name: "None" },
									...options.targets.filter((frame) => frame.id !== layer.id),
								].map((frame) =>
									h.option
										.key(frame.id)
										.attrs({
											value: frame.id,
											selected:
												frame.id === (layer.link ?? "") && !options.mixed.has("link")
													? ""
													: undefined,
										})
										.children(frame.name),
								),
							),
					),
				),
				layer.kind === "frame" && components(),
			),
			options.picked === 1 &&
				States(h, {
					layer,
					state: options.state,
					pressable: options.pressable === true,
					locked,
					to,
				}),
			options.picked === 1 &&
				options.widths !== undefined &&
				Widths(h, { layer: layer.id, state: options.state, locked, ...options.widths, to }),
			group(
				"Layout",
				false,
				// layers picked together line up: those placed by offsets move; three or more spread out
				// evenly between the outermost, and any set into rows at one gap by tidying up
				options.picked > 1 &&
					!locked &&
					h.div
						.attrs({ role: "group", "aria-label": "Align", ...sx(styles.wide, styles.icons) })
						.children(
							ALIGNMENTS.map((how) =>
								Button(h, { size: "sm", emphasis: "ghost", iconOnly: true })
									.key(how)
									.attrs({ "aria-label": `Align ${how}`, title: `Align ${how}` })
									.on("click", to.aligned(how))
									.children(InspectorIcon(h, ALIGN_PATHS[how])),
							),
							options.picked > 2 &&
								SPREADS.map((how) =>
									Button(h, { size: "sm", emphasis: "ghost", iconOnly: true })
										.key(how)
										.attrs({
											"aria-label": `Distribute ${SPREAD_WORDS[how]}`,
											title: `Distribute ${SPREAD_WORDS[how]}`,
										})
										.on("click", to.aligned(how))
										.children(InspectorIcon(h, ALIGN_PATHS[how])),
								),
							Button(h, { size: "sm", emphasis: "ghost", iconOnly: true })
								.key(TIDY)
								.attrs({ "aria-label": "Tidy up", title: "Tidy up" })
								.on("click", to.aligned(TIDY))
								.children(InspectorIcon(h, TIDY_PATH)),
						),
				// a frame that stands on the page is a screen: the common ones by name
				layer.kind === "frame" &&
					layer.parent === null &&
					h.div.attrs(sx(styles.field, styles.wide)).children(
						h.span.children("Screen"),
						Select(h, { size: "sm", style: styles.control })
							.key(
								`${layer.id}:screen:${layer.styles["width"] ?? ""}:${layer.styles[heightProp(layer.styles)] ?? ""}`,
							)
							.attrs({ "aria-label": "Screen", disabled: locked ? "" : undefined })
							.on("change", ({ value }) => {
								const { width, height } = presetNamed(value)
								return value === "" ? to.screened("", "") : to.screened(`${width}px`, `${height}px`)
							})
							.children(
								h.option
									.key("custom")
									.attrs({
										value: "",
										selected: presetOf(layer.styles) === undefined ? "" : undefined,
									})
									.children("Custom"),
								FRAME_PRESETS.map(({ group, presets }) =>
									h.optgroup
										.key(group)
										.attrs({ label: group })
										.children(
											presets.map((each) =>
												h.option
													.key(each.name)
													.attrs({
														value: each.name,
														selected: presetOf(layer.styles)?.name === each.name ? "" : undefined,
													})
													.children(`${each.name}  ${sizeWords(each)}`),
											),
										),
								),
							),
					),
				placed &&
					Constraints(h, {
						layer,
						locked,
						field,
						dressed: to.dressed,
						constrained: to.constrained,
						framed: options.parent !== undefined,
					}),
				// turned about its center: 45deg, or -0.25turn
				field("Rotation", ["rotate"], { rest: "0°" }),
				!locked &&
					h.div.attrs(sx(styles.icons)).children([
						...ORIENTATIONS.map((how) =>
							Button(h, { size: "sm", emphasis: "ghost", iconOnly: true })
								.key(how)
								.attrs({ "aria-label": ORIENT_WORDS[how], title: ORIENT_WORDS[how] })
								.on("click", to.oriented(how))
								.children(InspectorIcon(h, ORIENT_PATHS[how])),
						),
						// a side typed takes the other along: a picture or a card keeps its shape
						Button(h, { size: "sm", emphasis: "ghost", iconOnly: true })
							.key("keep")
							.attrs({
								"aria-label": KEEP_PROPORTIONS,
								title: "Typing a width or a height sets the other, keeping the shape",
								"aria-pressed":
									options.eachSide?.includes(KEEP_PROPORTIONS) === true ? "true" : "false",
							})
							.on("click", to.eachSide(KEEP_PROPORTIONS))
							.children(InspectorIcon(h, KEEP_PATH)),
					]),
				size("width"),
				size("height"),
				// the limits are rarely set: they take room only when one is, or when asked for
				limitsShown
					? [
							field("Min width", ["min-width"], { says: INSPECTOR_SAYS.minWidth }),
							field("Min height", ["min-height"], { says: INSPECTOR_SAYS.minHeight }),
							field("Max width", ["max-width"], { says: INSPECTOR_SAYS.maxWidth }),
							field("Max height", ["max-height"], { says: INSPECTOR_SAYS.maxHeight }),
						]
					: !locked &&
							h.div
								.attrs(sx(styles.wide))
								.children(
									Button(h, { size: "sm", emphasis: "ghost", style: styles.more })
										.attrs({ "aria-expanded": "false" })
										.on("click", to.eachSide(LIMITS))
										.children("Min and max sizes"),
								),
				// in its frame's flow, or placed by offsets from the frame's top left corner
				options.parent !== undefined &&
					(laysOut(options.parent.styles) || !placed) &&
					h.div.attrs({ title: INSPECTOR_SAYS.absolute, ...sx(styles.wide) }).children(
						Switch(h, {
							key: `${layer.id}:absolute`,
							checked: placed,
							disabled: locked,
							size: "sm",
							label: "Absolute position",
							onToggle: () => to.absoluted(),
						}),
					),
				choice("Align in its frame", "align-self", [
					"auto",
					"stretch",
					"flex-start",
					"center",
					"flex-end",
				]),
				field("Grow", ["flex-grow"], { says: INSPECTOR_SAYS.grow }),
				// in a grid, how many of its columns and rows the layer takes
				inGrid && choice("Column span", "grid-column-end", ["span 2", "span 3", "span 4", "-1"]),
				inGrid && choice("Row span", "grid-row-end", ["span 2", "span 3", "span 4"]),
				layer.kind === "frame" &&
					layer.master === null &&
					LayoutChoice(h, { layer, locked, picked: to.laidOut }),
				flex && FlexBlock(h, { layer, locked, dressed: to.dressed }),
				flex && field("Gap", ["row-gap", "column-gap"], { says: INSPECTOR_SAYS.gap }),
				// a grid: its columns and rows as tracks, such as repeat(3, 1fr) or 200px 1fr
				grid && tracks("Columns", "grid-template-columns"),
				grid && tracks("Rows", "grid-template-rows"),
				grid && field("Gap", ["row-gap", "column-gap"], { says: INSPECTOR_SAYS.gap }),
				grid && choice("Flow", "grid-auto-flow", ["row", "column", "row dense", "column dense"]),
				grid &&
					choice(
						"Align",
						"align-items",
						["stretch", "start", "center", "end"],
						INSPECTOR_SAYS.align,
					),
				grid &&
					choice(
						"Justify",
						"justify-content",
						["start", "center", "end", "space-between", "stretch"],
						INSPECTOR_SAYS.justify,
					),
				layer.kind === "frame" &&
					(flex || grid || holds(layer, PADDING)) &&
					sides(
						"Padding",
						PADDING,
						[
							["Top", "top"],
							["Right", "right"],
							["Bottom", "bottom"],
							["Left", "left"],
						],
						INSPECTOR_SAYS.padding,
						[
							["↔", "horizontal", ["padding-left", "padding-right"]],
							["↕", "vertical", ["padding-top", "padding-bottom"]],
						],
					),
				layer.kind === "frame" &&
					h.div.attrs({ title: INSPECTOR_SAYS.clip, ...sx(styles.wide) }).children(
						Switch(h, {
							key: `${layer.id}:clip`,
							checked: clips(layer.styles),
							disabled: locked,
							size: "sm",
							label: "Clip content",
							onToggle: (on) =>
								to.dressed(OVERFLOW.map((prop) => [prop, on ? "hidden" : ""] as const)),
						}),
					),
				layer.kind === "frame" &&
					h.div.attrs({ title: INSPECTOR_SAYS.mode, ...sx(styles.field, styles.wide) }).children(
						InputGroup(
							h,
							{ quiet: true, start: "Mode", style: styles.frame },
							Select(h, { size: "sm", style: styles.control })
								.key(`${layer.id}:mode:${mode}`)
								.attrs({ "aria-label": "Mode", disabled: locked ? "" : undefined })
								// a dark color scheme is how a top frame was put in dark before it had a mode
								.on("change", ({ value }) =>
									to.dressed([
										["mode", value],
										["color-scheme", ""],
									]),
								)
								.children(
									[
										["", layer.parent === null ? "Default" : "As its frame"] as const,
										...(layer.parent === null ? [] : [[DEFAULT_MODE, "Default"] as const]),
										...[...new Set([...modesOf(options.tokens), mode])].flatMap((each) =>
											each === "" || each === DEFAULT_MODE ? [] : [[each, modeName(each)] as const],
										),
									].map(([value, name]) =>
										h.option
											.key(value)
											.attrs({ value, selected: value === mode ? "" : undefined })
											.children(name),
									),
								),
						),
					),
				// a text cut after so many lines is cut by its overflow: its Max lines says so; a frame
				// is cut or not by the switch above, and a third way it was given elsewhere is shown
				holds(layer, OVERFLOW) &&
					!(layer.kind === "frame" && clips(layer.styles)) &&
					!(layer.kind === "text" && linesOf(layer.styles) !== null) &&
					choice("Overflow", OVERFLOW, ["visible", "hidden", "auto"]),
			),
			radius(),
			group(
				"Blending",
				!locked &&
					IconButton(h, {
						label: layer.hidden ? "Show the layer" : "Hide the layer",
						icon: layer.hidden ? "eyeOff" : "eye",
						pressed: layer.hidden,
						on: to.hiddenToggled(layer.id),
					}),
				field("Opacity", ["opacity"], { wide: true, rest: "100%", percent: true }),
				Blend(h, { layer, locked, to }),
			),
			layer.kind === "shader"
				? ShaderFields(h, { layer, locked, picking: options.picking, palette, to })
				: Fills(h, {
						layer,
						locked,
						picking: options.picking,
						palette,
						// a text is written in some color, whatever it keeps
						hint: layer.kind === "text" ? drawnAs(["color"]) : "",
						mixed: options.mixed.has("color"),
						fields: [
							layer.kind === "image" &&
								choice("Fit", "object-fit", ["cover", "contain", "fill", "none", "scale-down"]),
							layer.kind === "image" && field("Position", ["object-position"]),
						],
						to,
					}),
			layer.kind === "control" &&
				ControlFields(h, {
					layer,
					locked,
					typing: options.typing,
					tint,
					to,
				}),
			layer.kind === "control" &&
				group("Text", false, tint("Text color", ["color"]), ...lettered()),
			// a drawing's line and fill, set on its svg for every shape in it that sets none of its own
			layer.kind === "vector" &&
				lookOf(layer.content) !== undefined &&
				group(
					"Vector",
					false,
					icon !== undefined &&
						h.div.attrs(sx(styles.field, styles.wide)).children(
							h.span.children("Icon"),
							h.div.attrs(sx(styles.tinted)).children(
								h.span.attrs(sx(styles.control)).children(icon),
								!locked &&
									Button(h, { size: "sm", emphasis: "outline" })
										.attrs({ "aria-expanded": options.picking === "icon" ? "true" : "false" })
										.on("click", to.picking(options.picking === "icon" ? null : "icon"))
										.children("Swap"),
							),
							options.picking === "icon" &&
								!locked &&
								IconPicker(h, {
									key: `icon:${layer.id}`,
									props: { current: icon, locked },
									onEmit: {
										PickedIcon: (event) => to.iconSwapped(event.icon),
									},
								}),
						),
					look("Stroke", "stroke"),
					h.label.attrs(sx(styles.field)).children(
						"Stroke width",
						Input(h, { size: "sm", style: styles.control })
							.key(`${layer.id}:stroke-width:${lookOf(layer.content)?.["stroke-width"] ?? ""}`)
							.attrs({
								value: lookOf(layer.content)?.["stroke-width"] ?? "",
								disabled: locked ? "" : undefined,
								spellcheck: "false",
							})
							.on("change", ({ value }) => to.stroked(value)),
					),
					look("Fill", "fill"),
				),
			layer.kind === "text" &&
				group(
					"Text",
					false,
					h.label.attrs(sx(styles.field, styles.wide)).children(
						"Words",
						Textarea(h, { style: styles.control })
							.key(`${layer.id}:content:${layer.content}`)
							.attrs({ rows: "3", disabled: locked ? "" : undefined })
							// what is being typed, kept by the page: a text area shows its value, and every
							// drawing of the page puts it back, so the value follows the typing
							.value(options.typing?.layer === layer.id ? options.typing.words : layer.content)
							.on("input", ({ value }) => to.typed(value))
							.on("change", ({ value }) => to.wrote(value)),
					),
					// a text style sets the five below together, and every text using it follows it
					h.label.attrs(sx(styles.field, styles.wide)).children(
						"Text style",
						Select(h, { size: "sm", style: styles.control })
							.key(`${layer.id}:text-style:${layer.textStyle ?? ""}`)
							.attrs({ "aria-label": "Text style", disabled: locked ? "" : undefined })
							.on("change", ({ value }) => to.textStyleUsed(value))
							.children(
								["", ...options.textStyles.map((style) => style.name)].map((name) =>
									h.option
										.key(name)
										.attrs({
											value: name,
											selected: (layer.textStyle ?? "") === name ? "" : undefined,
										})
										.children(name === "" ? "None" : name),
								),
							),
					),
					layer.textStyle === null &&
						!locked &&
						Button(h, { size: "sm", emphasis: "ghost" })
							.on("click", to.textStyleMade())
							.children("Make a text style"),
					...lettered(),
					choice("Case", "text-transform", ["none", "uppercase", "lowercase", "capitalize"]),
					// how its lines break: balanced for a heading, pretty for a paragraph, or not at all
					choice("Wrap", "text-wrap", ["wrap", "balance", "pretty", "nowrap"]),
					maxLines(),
				),
			(layer.kind === "text" || holds(layer, UNDERLINE)) &&
				gained(
					"Underline",
					UNDERLINE,
					[["text-decoration-line", "underline"]],
					choice("Line", "text-decoration-line", ["underline", "overline", "line-through", "none"]),
					choice("Style", "text-decoration-style", ["solid", "dashed", "dotted", "wavy"]),
					field("Thickness", ["text-decoration-thickness"], { named: "Underline thickness" }),
					field("Offset", ["text-underline-offset"], { named: "Underline offset" }),
					tint("Underline color", ["text-decoration-color"]),
					choice(
						"Skip ink",
						"text-decoration-skip-ink",
						["auto", "none"],
						"Whether the line breaks where a letter crosses it: auto breaks, none goes through.",
					),
				),
			gained(
				"Transition",
				TRANSITION,
				FIRST_TRANSITION,
				choice(
					"What",
					"transition-property",
					["all", "color, background-color, border-color", "opacity", "box-shadow", "none"],
					INSPECTOR_SAYS.transition,
				),
				field("Duration", ["transition-duration"], { rest: "0s" }),
				field("Delay", ["transition-delay"], { rest: "0s" }),
				choice("Easing", "transition-timing-function", EASINGS),
			),
			MotionFields(h, {
				layer,
				locked,
				refusals: options.refusals,
				motions: options.motions,
				played: motionsNamed(layer.styles["animation-name"]),
				fields: [
					field("Duration", ["animation-duration"], { named: "Animation duration", rest: "0s" }),
					field("Delay", ["animation-delay"], { named: "Animation delay", rest: "0s" }),
					choice(
						"Animation easing",
						"animation-timing-function",
						EASINGS,
						INSPECTOR_SAYS.motionEasing,
					),
					choice("Repeat", "animation-iteration-count", ["1", "2", "3", "infinite"]),
					choice("Direction", "animation-direction", [
						"normal",
						"reverse",
						"alternate",
						"alternate-reverse",
					]),
					choice(
						"Keeps",
						"animation-fill-mode",
						["none", "backwards", "forwards", "both"],
						INSPECTOR_SAYS.motionKeeps,
					),
				],
				removed: to.dressed(cleared(ANIMATION)),
				to,
			}),
			gained(
				"Outline",
				OUTLINE,
				FIRST_OUTLINE,
				field("Outline width", ["outline-width"], { says: INSPECTOR_SAYS.outline }),
				field("Offset", ["outline-offset"], { named: "Outline offset" }),
				tint("Outline color", ["outline-color"]),
			),
			(layer.kind === "text" || holds(layer, TEXT_STROKE)) &&
				gained(
					"Stroke",
					TEXT_STROKE,
					FIRST_TEXT_STROKE,
					field("Stroke width", ["-webkit-text-stroke-width"]),
					choice(
						"Order",
						"paint-order",
						["normal", "stroke"],
						"normal draws the line over the letters' color; stroke draws it under, so they stay whole.",
					),
					tint("Stroke color", ["-webkit-text-stroke-color"]),
				),
			Border(h, {
				layer,
				locked,
				side: options.borderSide,
				sided: to.borderSided,
				dressed: to.dressed,
				fields: [
					field("Border width", borderProps(options.borderSide, "width")),
					choice("Style", borderProps(options.borderSide, "style"), [
						"solid",
						"dashed",
						"dotted",
						"none",
					]),
					tint("Border color", borderProps(options.borderSide, "color")),
				],
			}),
			// a text's shadows are its letters'; one on its box, which a paste may bring, is shown as that
			...(layer.kind === "text"
				? [
						shadows({ prop: "text-shadow", inset: false, word: "Shadow" }),
						holds(layer, ["box-shadow"]) &&
							shadows({ prop: "box-shadow", inset: false, word: "Box shadow" }),
						holds(layer, ["box-shadow"]) &&
							shadows({ prop: "box-shadow", inset: true, word: "Inner shadow" }),
					]
				: [
						shadows({ prop: "box-shadow", inset: false, word: "Shadow" }),
						shadows({ prop: "box-shadow", inset: true, word: "Inner shadow" }),
					]),
			Filters(h, { layer, locked, to }),
			SelectionColors(h, {
				layer: layer.id,
				used: options.used,
				recolor: options.recolor,
				picking: options.picking,
				palette,
				locked,
				to,
			}),
			Other(h, {
				layer,
				parent: options.parent,
				font,
				locked,
				styled: to.styled,
				dressed: to.dressed,
			}),
			layer.kind === "frame" && Guides(h, { layer, locked, guided: to.guided }),
			options.saves,
		)
}
