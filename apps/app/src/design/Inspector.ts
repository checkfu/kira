import type { View } from "effect/ui"
import { TEXT_STYLE_PARTS } from "@kira/board/Canvas"
import type { TextStyleValue } from "@kira/board/Canvas"
import { wordsOf } from "@kira/board/Instances"
import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { text } from "../text.stylex.ts"
import { ColorPicker } from "../ui/uicontext/components/canvas/ColorPicker.ts"
import { Button, buttonStyle } from "../ui/uicontext/components/Button.ts"
import { FrameIcon } from "../ui/uicontext/components/AppFrame.ts"
import { iconPaths } from "../ui/uicontext/components/icons/paths.ts"
import { only } from "../ui/uicontext/components/Emit.ts"
import { Input, InputGroup, Select, Textarea } from "../ui/uicontext/components/FormControls.ts"
import { Slider } from "../ui/uicontext/components/Slider.ts"
import { SegmentedControl } from "../ui/uicontext/components/SegmentedControl.ts"
import { sx, visuallyHidden } from "../ui/uicontext/components/Sx.ts"
import { lookOf, withLook } from "./Drawing.ts"
import { leaveOnEscape } from "./LeaveField.ts"
import { ALIGNMENTS, SPREADS } from "./Align.ts"
import { ORIENTATIONS } from "./Orient.ts"
import type { Orientation } from "./Orient.ts"
import { ALIGN_PATHS, InspectorIcon, ORIENT_PATHS } from "./InspectorIcons.ts"
import type { Alignment, Spread } from "./Align.ts"
import { color } from "../ui/uicontext/components/tokens.stylex.ts"
import { FIRST_GRADIENT, readGradient, recolored, writeGradient } from "./Gradient.ts"
import { FIRST_SHADOW, readShadows, reshaped, writeShadows } from "./Shadow.ts"
import { labelOf, sizedAs, sizingOf, tokenIn } from "./Layers.ts"
import { scrub, scrubbed } from "./Scrub.ts"
import { gathered } from "./Units.ts"
import { FONT_FILES, fontStack } from "./Fonts.ts"
import type { Layer } from "./Stage.ts"

// What the selected layer is and how it is styled, as fields. A field holds a CSS value as it
// is written ("390px", "#ffffff", "1.4"): the board checks it, and one it refuses is said so.
// A field over several properties (the four paddings) shows a value only when they agree.

/**
 * The fonts a text layer may pick: stacks every browser can draw without fetching anything,
 * so what is drawn here is what an export shows. Inter is the app's own.
 */
export const FONTS = [
	"Inter, system-ui, sans-serif",
	"system-ui, sans-serif",
	"ui-sans-serif, Helvetica, Arial, sans-serif",
	"ui-serif, Georgia, serif",
	"ui-rounded, system-ui, sans-serif",
	"ui-monospace, Menlo, monospace",
	"Georgia, serif",
	'"Times New Roman", serif',
	'"Courier New", monospace',
] as const

/** The ways a layer may be sized along an axis, as the segments offer them. */
const SIZINGS = ["fixed", "hug", "fill"] as const

/** Equal tracks, as a count writes them: none narrower than its content's own minimum is let grow. */
const EQUAL_TRACKS = /^repeat\(\s*(\d+)\s*,\s*(?:minmax\(\s*0\s*,\s*1fr\s*\)|1fr)\s*\)$/u

/** A grid's tracks as the field shows them: a count when they are that many equal ones. */
export const tracksShown = (value: string): string => EQUAL_TRACKS.exec(value.trim())?.[1] ?? value

/** What the field writes: a count is that many equal tracks; anything else is CSS as typed. */
export const tracksWritten = (typed: string): string => {
	const value = typed.trim()
	return /^\d+$/u.test(value) && Number(value) > 0
		? `repeat(${Number(value)}, minmax(0, 1fr))`
		: value
}

/** How a grid's columns or rows are typed, said where its field shows nothing typed. */
const TRACKS_HINT = "3, or 200px 1fr"

/** Below this the page is a phone's: the canvas alone, its sides put away. */
const NARROW = "@media (max-width: 639px)"

const styles = stylex.create({
	/** a choice showing what the layer is drawn with, nothing being stored: greyed as a hint is */
	drawn: { color: color.muted },
	// a phone has no room for it beside the canvas: the canvas is what is shown there
	root: {
		width: 280,
		flexShrink: 0,
		display: { default: "flex", [NARROW]: "none" },
		flexDirection: "column",
		overflow: "auto",
		// what it hides off to the side, such as a picker's file input, scrolls and clips with it
		position: "relative",
		borderInlineStartWidth: 1,
		borderInlineStartStyle: "solid",
		borderInlineStartColor: color.line,
	},
	group: {
		display: "flex",
		flexDirection: "column",
		gap: 8,
		padding: 12,
		borderBlockEndWidth: 1,
		borderBlockEndStyle: "solid",
		borderBlockEndColor: color.line,
	},
	heading: { margin: 0, fontSize: text.base, fontWeight: 500, color: color.fg },
	// a section's heading with its add button at the end, as the Pages heading has
	headed: { display: "flex", alignItems: "center", justifyContent: "space-between", minHeight: 28 },
	// a field beside a captioned select lines up with the select, not with its caption
	grid: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, alignItems: "end" },
	// a row of small buttons, each a picture of what it does
	icons: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 2 },
	quad: { display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 4 },
	pair: { display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 4 },
	field: {
		display: "flex",
		flexDirection: "column",
		gap: 4,
		minWidth: 0,
		fontSize: text.base,
		color: color.muted,
	},
	wide: { gridColumn: "1 / -1" },
	// a field over the sides, and beside it the button that splits it into one for each side
	sides: { display: "flex", alignItems: "flex-end", gap: 4 },
	grow: { flexGrow: 1, minWidth: 0 },
	split: { backgroundColor: color.selected, color: color.fg },
	sidesHead: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 4 },
	actions: { display: "flex", flexWrap: "wrap", gap: 4 },
	scrub: { cursor: "ew-resize", userSelect: "none", touchAction: "none", alignSelf: "flex-start" },
	none: { margin: 0, padding: 12, fontSize: text.base, color: color.muted, lineHeight: 1.5 },
	control: {
		width: "100%",
		minWidth: 0,
		boxSizing: "border-box",
		fontSize: text.base,
		fontVariantNumeric: "tabular-nums",
	},
	// an axis's sizing: its letter at the start, the segments filling the rest of the row
	sizingRow: { display: "flex", alignItems: "center", gap: 8, minWidth: 0 },
	sizingCaption: { width: 12, flexShrink: 0, fontSize: text.base, color: color.muted },
	// a caption dragged to scrub, on its value's line inside the frame
	inFrame: { alignSelf: "center" },
	// a field's frame: its caption, its value and its unit in one line at the panel's one size
	frame: { fontSize: text.base },
	// the button that opens the folded limits: at the start, as quiet as a caption
	more: { color: color.muted, paddingInline: 4 },
	tinted: { display: "flex", alignItems: "center", gap: 6 },
	swatch: {
		width: 24,
		height: 24,
		flexShrink: 0,
		padding: 0,
		borderRadius: 6,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		cursor: "pointer",
	},
	shade: (backgroundColor: string) => ({ backgroundColor }),
	// a picture fill's swatch: the picture itself, covering it
	picture: (address: string) => ({
		backgroundImage: `url("${address}")`,
		backgroundSize: "cover",
		backgroundPosition: "center",
	}),
	// a field stacks its parts; a font's row puts its remove button beside its name
	fontRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
	// a carried font's name, written in that font
	inFont: (fontFamily: string) => ({ fontFamily }),
	picker: { cursor: "pointer" },
	// SEEN beside the fields: "Add gradient", "Add image fill" and "Add shadow" each filled the row with
	// their words in its middle, loud bars in a column that starts everything at one edge. They sit
	// at the start, as quiet as the button that opens the folded limits
	add: { alignSelf: "flex-start", color: color.muted, paddingInline: 4 },
})

const SIDES = ["top", "right", "bottom", "left"] as const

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
	"Border width": "Width",
	"Outline width": "Width",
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
	fixed: "Stays the size you set.",
	hug: "As big as its content.",
	fill: "Fills its frame.",
	grow: "Takes a share of the room left over in its frame; 0 takes none.",
	minWidth: "It never gets narrower than this.",
	minHeight: "It never gets shorter than this.",
	maxWidth: "It never gets wider than this.",
	maxHeight: "It never gets taller than this.",
	position:
		"Static and relative keep it in line with the other layers; absolute lets you place it anywhere in its frame.",
	display:
		"How it lays out what is inside it: flex in a row or a column, grid in a grid, and none hides it.",
	direction: "Whether the layers inside it sit side by side (row) or one under another (column).",
	align: "Where the layers inside it line up across their row or column.",
	justify: "How the layers inside it spread out along their row or column.",
	wrap: "Whether the layers inside it move onto a new line when they run out of room.",
	gap: "The space between the layers inside it.",
	padding: "The space between its edge and the layers inside it.",
	outline: "A line around the layer, outside its edge: it takes no room and moves nothing.",
	colorTokens: "Colors named once for this file: change one and everything using it changes too.",
	newColorToken: "Name a color to use again across this file.",
	makeComponent: "Turn it into a part you can copy, whose copies follow its changes.",
	linkTo: "The frame that opens when this is clicked while you present the design.",
} as const

// the folded Min and max sizes: opened, they are kept open as a box's sides are kept split
const LIMITS = "Min and max sizes"
const LIMIT_PROPS = ["min-width", "min-height", "max-width", "max-height"]
const PADDING = SIDES.map((side) => `padding-${side}`)
const BORDER = SIDES.map((side) => `border-${side}`)
const RADIUS = ["top-left", "top-right", "bottom-right", "bottom-left"].map(
	(corner) => `border-${corner}-radius`,
)

const BORDER_PROPS = BORDER.flatMap((side) => [`${side}-width`, `${side}-style`, `${side}-color`])
const OVERFLOW = ["overflow-x", "overflow-y"]
const FILTERS = ["filter", "backdrop-filter"]
const FIRST_FILTER = "blur(4px)"
const FIRST_RADIUS = "8px"
const OUTLINE = ["outline-width", "outline-style", "outline-color", "outline-offset"]

/** What "+" on a bare section gives the layer: enough to be seen, and changed from there. */
const FIRST_BORDER = BORDER.flatMap((side) => [
	[`${side}-width`, "1px"] as const,
	[`${side}-style`, "solid"] as const,
	[`${side}-color`, "#d4d4d8"] as const,
])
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
	if (props.length === 2 || props.length === 4) {
		return gathered(values)
	}
	const first = values[0] ?? ""
	return values.every((value) => value === first) ? first : ""
}

/** What each part of a text style is called beside its field. */
const TEXT_STYLE_WORDS = {
	fontFamily: "Font",
	fontSize: "Size",
	fontWeight: "Weight",
	lineHeight: "Line height",
	letterSpacing: "Spacing",
} as const satisfies Record<keyof TextStyleValue, string>

export interface InspectorTo<M> {
	readonly named: (name: string) => M
	readonly wrote: (content: string) => M
	/** the words for a text as they are typed, before they are written */
	readonly typed: (content: string) => M
	/** the properties take the value; "" clears them */
	readonly styled: (props: ReadonlyArray<string>, value: string) => M
	/** the selected layer takes each property's value, in one edit; "" clears one */
	readonly restyled: (styles: ReadonlyArray<readonly [string, string]>) => M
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
	/** the picker moved: a color to show while it is dragged (live), or to keep */
	readonly tinted: (props: ReadonlyArray<string>, value: string, live: boolean) => M
	/** the layer goes into this frame, at its end */
	readonly moved: (frame: string) => M
	/** the page shown takes this name */
	readonly pageNamed: (name: string) => M
	/** the page shown is deleted, with what is on it */
	readonly pageRemoved: () => M
	/** the frame takes a screen's size: its width, and the least it is tall */
	readonly screened: (width: string, height: string) => M
	/** a token takes a value; null deletes it */
	readonly tokenSet: (name: string, value: string | null) => M
	/** a new color token is made */
	readonly tokenAdded: () => M
	/** the frame becomes a component, or stops being one */
	readonly componentToggled: () => M
	/** a new instance of the component, beside it */
	readonly instanceAdded: () => M
	/** the instance's component is selected and shown */
	readonly wentToComponent: () => M
	/** the instance becomes a plain frame holding copies of its component's layers */
	readonly detached: () => M
	/** the instance's own words for one of its component's texts; "" gives back the component's */
	readonly worded: (text: string, words: string) => M
	/** a font file was picked to carry in the design */
	readonly fontPicked: (file: {
		readonly name: string
		readonly type: string
		readonly uri: string
	}) => M
	/** the design stops carrying a font */
	readonly fontRemoved: (family: string) => M
	/** the selected text uses a text style, by name; "" none, keeping its type */
	readonly textStyleUsed: (style: string) => M
	/** a text style takes these values; null deletes it, its texts keeping their type */
	readonly textStyleSet: (name: string, value: TextStyleValue | null) => M
	/** a new text style is made, with plain type */
	readonly textStyleAdded: () => M
	/** a new text style is made of the selected text's type, and the text uses it */
	readonly textStyleMade: () => M

	/** a click on the layer, when presented, shows this frame; "" none */
	readonly linked: (frame: string) => M
	/** the picked layers line up on the outermost of them */
	readonly aligned: (how: Alignment | Spread) => M
	/** a drawing's stroke width set: the drawing grows to hold it */
	readonly stroked: (width: string) => M
	/** a picture was picked to fill the selected layer */
	readonly fillPicked: (file: {
		readonly name: string
		readonly type: string
		readonly uri: string
	}) => M
}

/** A picture fill: one stored file of the design, as the board lets a style name it. */
const FILL_IMAGE = /^url\("(\/api\/files\/[\w-]{1,80})"\)$/u

/** The screens a frame on the page is commonly sized as. */
export const SCREENS = [
	{ name: "Phone", width: "390px", height: "844px" },
	{ name: "Tablet", width: "834px", height: "1194px" },
	{ name: "Laptop", width: "1280px", height: "832px" },
	{ name: "Desktop", width: "1440px", height: "1024px" },
] as const

const screenOf = (layer: Layer) =>
	SCREENS.find(
		(each) => each.width === layer.styles["width"] && each.height === layer.styles["min-height"],
	)

export const Inspector = <M>(
	h: Html.H<M>,
	options: {
		readonly layer: Layer | undefined
		readonly locked: boolean
		/** the words being typed for a text, kept by the page until they are written */
		readonly typing: { readonly layer: string; readonly words: string } | null
		/** the color property whose picker is open */
		readonly picking: string | null
		/** the page shown: its name is changed here while no layer is selected */
		readonly page: { readonly name: string } | undefined
		/** whether the page shown may be deleted: not the only one */
		readonly spare: boolean
		/** the frames a click on the selected layer could show when presented: those on a page, by page */
		readonly targets: ReadonlyArray<{ readonly id: string; readonly name: string }>
		/** the frames the selected layer could go into: not itself, nor anything in it */
		readonly frames: ReadonlyArray<{ readonly id: string; readonly name: string }>
		/** the colors the design already uses, the most used first: offered in every picker */
		readonly colors: ReadonlyArray<string>
		/** the file's tokens, by name */
		readonly tokens: ReadonlyArray<{ readonly name: string; readonly value: string }>
		/** the fonts the file carries, by family */
		readonly fonts: ReadonlyArray<{ readonly family: string }>
		/** the file's text styles, by name */
		readonly textStyles: ReadonlyArray<TextStyleValue & { readonly name: string }>
		/** the frame the selected layer is in, which decides what filling means */
		readonly parent: Layer | undefined
		/** the size the selected layer is drawn at now, in its own pixels; null before it is measured */
		readonly drawn: { readonly width: number; readonly height: number } | null
		/** what the selected layer is drawn with, by property: shown greyed where nothing is stored */
		readonly computed?: Readonly<Record<string, string>>
		/** for an instance, its component while it is there, and the texts it may give words */
		readonly component: Layer | undefined
		readonly texts: ReadonlyArray<Layer>
		/** how many layers are picked, the selected one among them */
		readonly picked: number
		/** the fields over a box's sides (Padding, Corners) shown as a field for each side */
		readonly eachSide?: ReadonlyArray<string>
		readonly to: InspectorTo<M>
	},
) => {
	const { layer, to, locked } = options
	// the file's color tokens: made, changed and deleted here, with a layer selected or none, so a
	// token can be made at the moment a layer wants one
	const tokens = h.section.attrs({ "aria-label": "Color tokens", ...sx(styles.group) }).children(
		h.div
			.attrs(sx(styles.headed))
			.children(
				h.h3
					.attrs({ title: INSPECTOR_SAYS.colorTokens, ...sx(styles.heading) })
					.children("Color tokens"),
				!locked &&
					Button(h, { size: "sm", emphasis: "ghost", iconOnly: true })
						.attrs({ "aria-label": "New color token", title: INSPECTOR_SAYS.newColorToken })
						.on("click", to.tokenAdded())
						.children(FrameIcon(h, "plus")),
			),
		options.tokens.map((token) =>
			h.div
				.key(token.name)
				.attrs(sx(styles.field, styles.wide))
				.children(
					h.span.children(token.name),
					h.div.attrs(sx(styles.tinted)).children(
						h.span.attrs({
							"aria-hidden": "true",
							...sx(styles.swatch, styles.shade(token.value)),
						}),
						Input(h, { size: "sm", style: styles.control })
							.key(`token:${token.name}:${token.value}`)
							.attrs({
								"aria-label": `Token ${token.name}`,
								value: token.value,
								disabled: locked ? "" : undefined,
								spellcheck: "false",
							})
							.on("change", ({ value }) =>
								to.tokenSet(token.name, value.trim() === "" ? null : value.trim()),
							),
						!locked &&
							Button(h, { size: "sm", emphasis: "ghost" })
								.attrs({ "aria-label": `Delete token ${token.name}` })
								.on("click", to.tokenSet(token.name, null))
								.children("×"),
					),
				),
		),
	)
	if (layer === undefined) {
		return h.aside
			.attrs({ "aria-label": "Inspector", ...sx(styles.root) })
			.onMount(leaveOnEscape())
			.children(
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
						options.spare &&
							!locked &&
							Button(h, { size: "sm", emphasis: "ghost" })
								.on("click", to.pageRemoved())
								.children("Delete page"),
					),
				tokens,
				h.section.attrs({ "aria-label": "Text styles", ...sx(styles.group) }).children(
					h.div
						.attrs(sx(styles.headed))
						.children(
							h.h3.attrs(sx(styles.heading)).children("Text styles"),
							!locked &&
								Button(h, { size: "sm", emphasis: "ghost", iconOnly: true })
									.attrs({ "aria-label": "New text style", title: "New text style" })
									.on("click", to.textStyleAdded())
									.children(FrameIcon(h, "plus")),
						),
					options.textStyles.map((style) =>
						h.div
							.key(style.name)
							.attrs(sx(styles.field, styles.wide))
							.children(
								h.div.attrs(sx(styles.actions)).children(
									h.span.children(style.name),
									!locked &&
										Button(h, { size: "sm", emphasis: "ghost" })
											.attrs({ "aria-label": `Delete text style ${style.name}` })
											.on("click", to.textStyleSet(style.name, null))
											.children("×"),
								),
								h.div.attrs(sx(styles.grid)).children(
									TEXT_STYLE_PARTS.map((part) =>
										h.label
											.key(part)
											.attrs(sx(styles.field, part === "fontFamily" && styles.wide))
											.children(
												TEXT_STYLE_WORDS[part],
												Input(h, { size: "sm", style: styles.control })
													.key(`text-style:${style.name}:${part}:${style[part]}`)
													.attrs({
														"aria-label": `${style.name} ${TEXT_STYLE_WORDS[part].toLowerCase()}`,
														value: style[part],
														disabled: locked ? "" : undefined,
														spellcheck: "false",
													})
													.on("change", ({ value }) =>
														value.trim() === "" || value.trim() === style[part]
															? to.textStyleSet(style.name, style)
															: to.textStyleSet(style.name, { ...style, [part]: value.trim() }),
													),
											),
									),
								),
							),
					),
				),
				h.section.attrs({ "aria-label": "Fonts", ...sx(styles.group) }).children(
					h.div.attrs(sx(styles.headed)).children(
						h.h3.attrs(sx(styles.heading)).children("Fonts"),
						!locked &&
							h.label
								.attrs({
									title: "Add a font",
									...sx(
										...buttonStyle({ size: "sm", emphasis: "ghost", iconOnly: true }),
										styles.picker,
									),
								})
								.children(
									h.input
										.key("font")
										.attrs({
											type: "file",
											accept: FONT_FILES,
											"aria-label": "Add a font",
											...sx(visuallyHidden),
										})
										.value("")
										.on("change", ({ files }) => {
											const [file] = files
											return file === undefined
												? undefined
												: to.fontPicked({
														name: file.name,
														type: file.type,
														uri: URL.createObjectURL(file),
													})
										}),
									FrameIcon(h, "plus"),
								),
					),
					options.fonts.map((font) =>
						h.div
							.key(font.family)
							.attrs(sx(styles.field, styles.wide, styles.fontRow))
							.children(
								h.span.attrs(sx(styles.inFont(fontStack(font.family)))).children(font.family),
								!locked &&
									Button(h, { size: "sm", emphasis: "ghost" })
										.attrs({ "aria-label": `Stop carrying ${font.family}` })
										.on("click", to.fontRemoved(font.family))
										.children("×"),
							),
					),
				),
				// an archived design is looked at: nothing in it is picked, and this says the way back
				h.p
					.attrs(sx(styles.none))
					.children(
						locked
							? "This design is archived. Restore it to change it."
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
		LIMIT_PROPS.some((prop) => shared(layer, [prop]) !== "")
	const field = (
		label: string,
		props: ReadonlyArray<string>,
		{
			wide = false,
			named,
			says,
		}: { wide?: boolean; named?: string; says?: string | undefined } = {},
	) => {
		const value = shared(layer, props)
		const hint = drawnAs(props)
		const px = value === "" ? inPx(hint) !== undefined : inPx(value) !== undefined
		const caption = captionOf(label)
		// pointed at, it says what it does when its name alone would not
		const title = says ?? label
		return h.label.attrs({ title, ...sx(styles.field, wide && styles.wide) }).children(
			InputGroup(
				h,
				{
					quiet: true,
					// a number's caption is dragged sideways to change it
					start:
						scrubbed(value, 0, false) === undefined || locked
							? caption
							: h.span
									.attrs({ title: "Drag sideways to change", ...sx(styles.scrub, styles.inFrame) })
									.onMount(scrub(({ value, live }) => to.tinted(props, value, live)))
									.children(caption),
					...(px && { end: "px" }),
					style: styles.frame,
				},
				Input(h, { size: "sm", style: styles.control })
					.key(`${layer.id}:${props[0] ?? label}:${value}`)
					.attrs({
						value: px ? (inPx(value) ?? "") : value,
						"aria-label": named ?? label,
						placeholder: (px ? inPx(hint) : hint) || undefined,
						disabled: locked ? "" : undefined,
						spellcheck: "false",
					})
					.on("change", ({ value }) => to.styled(props, value.trim())),
			),
		)
	}
	// a field over a box's sides: one value for them all ("8px", "8px 16px"), or, split, one for each
	// each side's caption, and what it is called aloud
	const sides = (
		label: string,
		props: ReadonlyArray<string>,
		names: ReadonlyArray<readonly [string, string]>,
		says?: string,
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
						h.div.attrs(sx(styles.grow)).children(field(label, props, { wide: true, says })),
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
	// a color: its value as written, a swatch of it, and under them its picker when open
	const tint = (label: string, props: ReadonlyArray<string>) => {
		const prop = props[0] ?? label
		const value = shared(layer, props)
		// a value naming a token shows the token's color
		const named = tokenIn(value)
		const shown =
			named === undefined
				? value
				: (options.tokens.find((each) => each.name === named)?.value ?? "")
		const open = options.picking === prop && !locked
		return h.div.attrs(sx(styles.field, styles.wide)).children(
			// the caption names the field alone: a label around both would name the swatch
			h.span.children(label),
			h.div.attrs(sx(styles.tinted)).children(
				h.button
					.attrs({
						type: "button",
						"aria-label": `Pick ${label.toLowerCase()}`,
						"aria-expanded": open ? "true" : "false",
						disabled: locked ? "" : undefined,
						...sx(styles.swatch, styles.shade(shown === "" ? "transparent" : shown)),
					})
					.on("click", to.picking(open ? null : prop)),
				Input(h, { size: "sm", style: styles.control })
					.key(`${layer.id}:${prop}:${value}`)
					.attrs({
						"aria-label": label,
						value,
						placeholder: drawnAs(props) || undefined,
						disabled: locked ? "" : undefined,
						spellcheck: "false",
					})
					.on("change", ({ value: typed }) => to.styled(props, typed.trim())),
			),
			open &&
				ColorPicker(h, {
					key: `pick:${layer.id}:${prop}`,
					props: {
						value: /^#[0-9a-f]{6}([0-9a-f]{2})?$/iu.test(shown) ? shown : "#FFFFFF",
						token: named ?? null,
						swatches: options.colors.map((each) => ({ color: each, name: each })),
						tokens: options.tokens.map((each) => ({ color: each.value, name: each.name })),
					},
					onEmit: only({
						RequestedColor: ({ color: picked, live }) =>
							to.tinted(props, picked.toLowerCase(), live),
						RequestedToken: ({ token }) => to.styled(props, `var(--${token})`),
					}),
				}),
		)
	}
	// a drawing's color, written on its svg: picked as any color is, kept once the picker is let go
	const look = (label: string, attr: "stroke" | "fill") => {
		const value = lookOf(layer.content)?.[attr] ?? ""
		const key = `drawing:${attr}`
		const open = options.picking === key && !locked
		const hex = /^#[0-9a-f]{6}([0-9a-f]{2})?$/iu.test(value)
		return h.div.attrs(sx(styles.field, styles.wide)).children(
			h.span.children(label),
			h.div.attrs(sx(styles.tinted)).children(
				h.button
					.attrs({
						type: "button",
						"aria-label": `Pick ${label.toLowerCase()}`,
						"aria-expanded": open ? "true" : "false",
						disabled: locked ? "" : undefined,
						...sx(
							styles.swatch,
							styles.shade(value === "" || value === "none" ? "transparent" : value),
						),
					})
					.on("click", to.picking(open ? null : key)),
				Input(h, { size: "sm", style: styles.control })
					.key(`${layer.id}:${attr}:${value}`)
					.attrs({
						"aria-label": label,
						value,
						placeholder: "none",
						disabled: locked ? "" : undefined,
						spellcheck: "false",
					})
					.on("change", ({ value: typed }) => to.wrote(withLook(layer.content, attr, typed))),
			),
			open &&
				ColorPicker(h, {
					key: `pick:${layer.id}:${key}`,
					props: {
						value: hex ? value : "#18181B",
						token: null,
						swatches: options.colors.map((each) => ({ color: each, name: each })),
						tokens: [],
					},
					onEmit: only({
						RequestedColor: ({ color: picked, live }) =>
							live ? undefined : to.wrote(withLook(layer.content, attr, picked.toLowerCase())),
					}),
				}),
		)
	}
	// a linear gradient: its angle and each stop's color, picked as any color is
	const gradient = () => {
		const props = ["background-image"]
		const now = shared(layer, props)
		const read = readGradient(now)
		if (read === undefined) {
			return (
				now === "" &&
				!locked &&
				h.div.attrs(sx(styles.field, styles.wide)).children(
					Button(h, { size: "sm", emphasis: "ghost", style: styles.add })
						.on("click", to.styled(props, writeGradient(FIRST_GRADIENT)))
						.children("Add gradient"),
				)
			)
		}
		return h.div.attrs(sx(styles.field, styles.wide)).children(
			h.span.children("Gradient"),
			h.label.attrs(sx(styles.field)).children(
				"Angle",
				Input(h, { size: "sm", style: styles.control })
					.key(`${layer.id}:gradient-angle:${read.angle}`)
					.attrs({
						value: `${read.angle}`,
						inputmode: "numeric",
						disabled: locked ? "" : undefined,
					})
					.on("change", ({ value }) => {
						const angle = Number.parseFloat(value)
						return to.styled(
							props,
							Number.isFinite(angle) ? writeGradient({ ...read, angle }) : now,
						)
					}),
			),
			...read.stops.map((stop, index) => {
				const key = `background-image:${index}`
				const open = options.picking === key && !locked
				const label = `Stop ${index + 1} color`
				return h.div.key(key).children(
					h.div.attrs(sx(styles.tinted)).children(
						h.button
							.attrs({
								type: "button",
								"aria-label": `Pick ${label.toLowerCase()}`,
								"aria-expanded": open ? "true" : "false",
								disabled: locked ? "" : undefined,
								...sx(styles.swatch, styles.shade(stop.color)),
							})
							.on("click", to.picking(open ? null : key)),
						Input(h, { size: "sm", style: styles.control })
							.key(`${layer.id}:${key}:${stop.color}`)
							.attrs({
								"aria-label": label,
								value: stop.color,
								disabled: locked ? "" : undefined,
								spellcheck: "false",
							})
							.on("change", ({ value }) =>
								to.styled(props, writeGradient(recolored(read, index, value.trim()))),
							),
					),
					open &&
						ColorPicker(h, {
							key: `pick:${layer.id}:${key}`,
							props: {
								value: /^#[0-9a-f]{6}([0-9a-f]{2})?$/iu.test(stop.color) ? stop.color : "#FFFFFF",
								token: tokenIn(stop.color) ?? null,
								swatches: options.colors.map((each) => ({ color: each, name: each })),
								tokens: options.tokens.map((each) => ({ color: each.value, name: each.name })),
							},
							onEmit: only({
								RequestedColor: ({ color: picked, live }) =>
									to.tinted(
										props,
										writeGradient(recolored(read, index, picked.toLowerCase())),
										live,
									),
								RequestedToken: ({ token }) =>
									to.styled(props, writeGradient(recolored(read, index, `var(--${token})`))),
							}),
						}),
				)
			}),
			!locked &&
				Button(h, { size: "sm", emphasis: "ghost" })
					.on("click", to.styled(props, ""))
					.children("Remove gradient"),
		)
	}
	// A section's button, at the end of its heading: "+" gives it its first value or one more, and
	// "−" takes what is in it away. An archived design is only looked at.
	const headButton = (label: string, icon: "plus" | "minus", message: M) =>
		!locked &&
		Button(h, { size: "sm", emphasis: "ghost", iconOnly: true })
			.attrs({ "aria-label": label, title: label })
			.on("click", message)
			.children(FrameIcon(h, icon))
	const adds = (label: string, message: M) => headButton(label, "plus", message)
	const removes = (label: string, message: M) => headButton(label, "minus", message)
	// a section: its heading, what its heading offers, and its fields. With no fields it is the
	// heading alone, so what a layer has none of takes one row
	const group = <
		const A extends View.Input<M, unknown>,
		const C extends ReadonlyArray<View.Input<M, unknown>>,
	>(
		name: string,
		action: A,
		...fields: C
	) =>
		h.section
			.attrs({ "aria-label": name, ...sx(styles.group) })
			.children(
				h.div
					.attrs(sx(styles.headed))
					.children(h.h3.attrs(sx(styles.heading)).children(name), action),
				fields.some((each) => each !== false) && h.div.attrs(sx(styles.grid)).children(...fields),
			)
	// the layer's shadows of one kind, outside its edge or inside it, each its offset, blur, spread and
	// color. Both kinds are one `box-shadow`, so each is written with the others kept where they are
	const shadows = (inset: boolean) => {
		const props = ["box-shadow"]
		const now = shared(layer, props)
		const read = readShadows(now)
		if (read === undefined) {
			// one not read is CSS to write, once, under Shadow
			return !inset && group("Shadow", false, field("Shadow", props, { wide: true }))
		}
		const word = inset ? "Inner shadow" : "Shadow"
		const ofKind = read.flatMap((shadow, index) => (shadow.inset === inset ? [index] : []))
		const add = adds(
			`Add ${word.toLowerCase()}`,
			to.styled(props, writeShadows([...read, { ...FIRST_SHADOW, inset }])),
		)
		return group(
			word,
			add,
			...read.map((shadow, index) => {
				if (shadow.inset !== inset) {
					return false
				}
				const key = `box-shadow:${index}`
				const open = options.picking === key && !locked
				const named = `${word} ${ofKind.indexOf(index) + 1}`
				const length = (label: string, part: "x" | "y" | "blur" | "spread") =>
					h.label.attrs(sx(styles.field)).children(
						label,
						Input(h, { size: "sm", style: styles.control })
							.key(`${layer.id}:${key}:${part}:${shadow[part]}`)
							.attrs({
								"aria-label": `${named} ${label.toLowerCase()}`,
								value: `${shadow[part]}`,
								inputmode: "decimal",
								disabled: locked ? "" : undefined,
							})
							.on("change", ({ value }) => {
								const typed = Number.parseFloat(value)
								return to.styled(
									props,
									Number.isFinite(typed) && (part !== "blur" || typed >= 0)
										? writeShadows(reshaped(read, index, { [part]: typed }))
										: now,
								)
							}),
					)
				return h.div
					.key(key)
					.attrs(sx(styles.field, styles.wide))
					.children(
						h.div
							.attrs(sx(styles.quad))
							.children(
								length("X", "x"),
								length("Y", "y"),
								length("Blur", "blur"),
								length("Spread", "spread"),
							),
						h.div.attrs(sx(styles.tinted)).children(
							h.button
								.attrs({
									type: "button",
									"aria-label": `Pick ${named.toLowerCase()} color`,
									"aria-expanded": open ? "true" : "false",
									disabled: locked ? "" : undefined,
									...sx(styles.swatch, styles.shade(shadow.color)),
								})
								.on("click", to.picking(open ? null : key)),
							Input(h, { size: "sm", style: styles.control })
								.key(`${layer.id}:${key}:color:${shadow.color}`)
								.attrs({
									"aria-label": `${named} color`,
									value: shadow.color,
									disabled: locked ? "" : undefined,
									spellcheck: "false",
								})
								.on("change", ({ value }) =>
									to.styled(props, writeShadows(reshaped(read, index, { color: value.trim() }))),
								),
							!locked &&
								Button(h, { size: "sm", emphasis: "ghost" })
									.attrs({ "aria-label": `Remove ${named.toLowerCase()}` })
									.on("click", to.styled(props, writeShadows(read.filter((_, at) => at !== index))))
									.children("×"),
						),
						open &&
							ColorPicker(h, {
								key: `pick:${layer.id}:${key}`,
								props: {
									value: /^#[0-9a-f]{6}([0-9a-f]{2})?$/iu.test(shadow.color)
										? shadow.color
										: "#000000",
									token: tokenIn(shadow.color) ?? null,
									swatches: options.colors.map((each) => ({ color: each, name: each })),
									tokens: options.tokens.map((each) => ({ color: each.value, name: each.name })),
								},
								onEmit: only({
									RequestedColor: ({ color: picked, live }) =>
										to.tinted(
											props,
											writeShadows(reshaped(read, index, { color: picked.toLowerCase() })),
											live,
										),
									RequestedToken: ({ token }) =>
										to.styled(
											props,
											writeShadows(reshaped(read, index, { color: `var(--${token})` })),
										),
								}),
							}),
					)
			}),
		)
	}
	const unreadFill = () => {
		const now = shared(layer, ["background-image"])
		return now !== "" && readGradient(now) === undefined && FILL_IMAGE.exec(now) === null
	}
	// a picture filling the layer: one of the design's files, sized to cover or fit it
	const imageFill = () => {
		const now = shared(layer, ["background-image"])
		const shown = FILL_IMAGE.exec(now)?.[1]
		if (shown === undefined) {
			return (
				now === "" &&
				!locked &&
				h.div.attrs(sx(styles.field, styles.wide)).children(
					h.label
						.attrs(sx(...buttonStyle({ size: "sm", emphasis: "ghost" }), styles.picker, styles.add))
						.children(
							h.input
								.key("fill")
								.attrs({
									type: "file",
									accept: "image/*",
									"aria-label": "Add image fill",
									...sx(visuallyHidden),
								})
								.value("")
								.on("change", ({ files }) => {
									const [file] = files
									return file === undefined
										? undefined
										: to.fillPicked({
												name: file.name,
												type: file.type,
												uri: URL.createObjectURL(file),
											})
								}),
							"Add image fill",
						),
				)
			)
		}
		return h.div.attrs(sx(styles.field, styles.wide)).children(
			h.span.children("Image fill"),
			h.div.attrs(sx(styles.tinted)).children(
				h.span.attrs(sx(styles.swatch, styles.picture(shown))),
				Select(h, { size: "sm", style: styles.control })
					.key(`${layer.id}:background-size:${shared(layer, ["background-size"])}`)
					.attrs({ "aria-label": "Image fit", disabled: locked ? "" : undefined })
					.on("change", ({ value }) => to.styled(["background-size"], value))
					.children(
						["cover", "contain", "auto"].map((value) =>
							h.option
								.key(value)
								.attrs({
									value,
									selected: shared(layer, ["background-size"]) === value ? "" : undefined,
								})
								.children(value),
						),
					),
				!locked &&
					Button(h, { size: "sm", emphasis: "ghost" })
						.attrs({ "aria-label": "Remove image fill" })
						.on(
							"click",
							to.restyled([
								["background-image", ""],
								["background-size", ""],
								["background-position", ""],
								["background-repeat", ""],
							]),
						)
						.children("×"),
			),
		)
	}
	// how the layer is sized along an axis: fixed, as its content, or as its frame allows
	// one row an axis: its letter, then the three ways it can be sized
	const sizing = (axis: "width" | "height") =>
		h.div
			.attrs({
				// pointed at, the row says what its three ways mean, for someone who has not met them
				title:
					axis === "width"
						? "Fixed keeps the width set. Hug is as wide as what is in it. Fill is as wide as its frame lets it be."
						: "Fixed keeps the height set. Hug is as tall as what is in it. Fill is as tall as its frame lets it be.",
				...sx(styles.wide, styles.sizingRow),
			})
			.children(
				h.span
					.attrs({ "aria-hidden": "true", ...sx(styles.sizingCaption) })
					.children(axis === "width" ? "W" : "H"),
				SegmentedControl(h, {
					key: `${layer.id}:sizing:${axis}`,
					label: axis === "width" ? "Width sizing" : "Height sizing",
					fullWidth: true,
					style: styles.grow,
					disabled: locked,
					value: sizingOf(layer, options.parent, axis),
					options: [
						{ value: "fixed", label: "Fixed", title: INSPECTOR_SAYS.fixed },
						{ value: "hug", label: "Hug", title: INSPECTOR_SAYS.hug },
						{ value: "fill", label: "Fill", title: INSPECTOR_SAYS.fill },
					],
					onChange: (value) =>
						to.restyled(
							sizedAs(
								layer,
								options.parent,
								axis,
								SIZINGS.find((each) => each === value) ?? "fixed",
								options.drawn === null ? null : options.drawn[axis],
							),
						),
				}),
			)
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
		const drawn = now === "" ? drawnAs(props) : ""
		// its caption inside the frame before the choice, as every field here has it; a caption and a
		// word chosen need the panel's width, so a choice has a row of its own
		return h.label.attrs({ title: says ?? label, ...sx(styles.field, styles.wide) }).children(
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
		)
	}
	const flex =
		layer.kind === "frame" &&
		(layer.styles.display === "flex" || layer.styles.display === "inline-flex")
	const grid =
		layer.kind === "frame" &&
		(layer.styles.display === "grid" || layer.styles.display === "inline-grid")
	const placed = layer.styles.position === "absolute" || layer.styles.position === "fixed"
	const inGrid =
		options.parent?.styles.display === "grid" || options.parent?.styles.display === "inline-grid"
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
						label: "Radius",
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
			sides("Corners", RADIUS, [
				["Top left", "top left"],
				["Top right", "top right"],
				["Bottom right", "bottom right"],
				["Bottom left", "bottom left"],
			]),
		)
	}
	// what a frame is as a part: a component to use again, an instance of one, or neither
	const components = () => {
		if (layer.master === null) {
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
				!locked &&
					Button(h, { size: "sm", emphasis: "ghost" })
						.on("click", to.detached())
						.children("Detach"),
			),
			// the instance's own words for each text of its component
			options.texts.map((text) =>
				h.label
					.key(text.id)
					.attrs(sx(styles.field))
					.children(
						text.name === "" ? "Text" : text.name,
						Input(h, { size: "sm", style: styles.control })
							.key(`${layer.id}:words:${text.id}:${layer.content}`)
							.attrs({
								value: wordsOf(layer.content).get(text.id) ?? "",
								placeholder: text.content,
								disabled: locked ? "" : undefined,
							})
							.on("change", ({ value }) => to.worded(text.id, value)),
					),
			),
		)
	}
	return h.aside
		.attrs({ "aria-label": "Inspector", ...sx(styles.root) })
		.onMount(leaveOnEscape())
		.children(
			// what the layer is, over how it looks: its name, the frame it is in, where a click goes
			group(
				"Layer",
				false,
				h.label.attrs({ title: "Name", ...sx(styles.field, styles.wide) }).children(
					InputGroup(
						h,
						{ quiet: true, start: "Name", style: styles.frame },
						Input(h, { size: "sm", style: styles.control })
							.key(`${layer.id}:name:${layer.name}`)
							// a layer with no name of its own goes by its words or its kind: say which
							.attrs({
								value: layer.name,
								"aria-label": "Name",
								placeholder: labelOf(layer),
								disabled: locked ? "" : undefined,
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
								.key(`${layer.id}:inside:${layer.parent}`)
								.attrs({ "aria-label": "Inside", disabled: locked ? "" : undefined })
								.on("change", ({ value }) => to.moved(value))
								.children(
									options.frames.map((frame) =>
										h.option
											.key(frame.id)
											.attrs({
												value: frame.id,
												selected: frame.id === layer.parent ? "" : undefined,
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
							.key(`${layer.id}:link:${layer.link ?? ""}`)
							.attrs({ "aria-label": "Link to", disabled: locked ? "" : undefined })
							.on("change", ({ value }) => to.linked(value))
							.children(
								[
									{ id: "", name: "None" },
									...options.targets.filter((frame) => frame.id !== layer.id),
								].map((frame) =>
									h.option
										.key(frame.id)
										.attrs({
											value: frame.id,
											selected: frame.id === (layer.link ?? "") ? "" : undefined,
										})
										.children(frame.name),
								),
							),
					),
				),
				layer.kind === "frame" && components(),
			),
			group(
				"Layout",
				false,
				// layers picked together line up: those placed by offsets move; three or more spread out
				// evenly between the outermost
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
											"aria-label": `Spread ${how} evenly`,
											title: `Spread ${how} evenly`,
										})
										.on("click", to.aligned(how))
										.children(InspectorIcon(h, ALIGN_PATHS[how])),
								),
						),
				// a frame that stands on the page is a screen: the common ones by name
				layer.kind === "frame" &&
					layer.parent === null &&
					h.div.attrs(sx(styles.field, styles.wide)).children(
						h.span.children("Screen"),
						Select(h, { size: "sm", style: styles.control })
							.key(
								`${layer.id}:screen:${layer.styles["width"] ?? ""}:${layer.styles["min-height"] ?? ""}`,
							)
							.attrs({ "aria-label": "Screen", disabled: locked ? "" : undefined })
							.on("change", ({ value }) => {
								const screen = SCREENS.find((each) => each.name === value)
								return screen === undefined
									? to.screened("", "")
									: to.screened(screen.width, screen.height)
							})
							.children(
								h.option
									.key("custom")
									.attrs({ value: "", selected: screenOf(layer) === undefined ? "" : undefined })
									.children("Custom"),
								SCREENS.map((screen) =>
									h.option
										.key(screen.name)
										.attrs({
											value: screen.name,
											selected: screenOf(layer)?.name === screen.name ? "" : undefined,
										})
										.children(
											`${screen.name}  ${Number.parseInt(screen.width, 10)} × ${Number.parseInt(screen.height, 10)}`,
										),
								),
							),
					),
				placed && field("X", ["left"]),
				placed && field("Y", ["top"]),
				// turned about its center: 45deg, or -0.25turn
				field("Rotation", ["rotate"]),
				!locked &&
					h.div
						.attrs(sx(styles.icons))
						.children(
							ORIENTATIONS.map((how) =>
								Button(h, { size: "sm", emphasis: "ghost", iconOnly: true })
									.key(how)
									.attrs({ "aria-label": ORIENT_WORDS[how], title: ORIENT_WORDS[how] })
									.on("click", to.oriented(how))
									.children(InspectorIcon(h, ORIENT_PATHS[how])),
							),
						),
				sizing("width"),
				sizing("height"),
				field("Width", ["width"]),
				field("Height", ["height"]),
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
					choice(
						"Position",
						"position",
						["static", "relative", "absolute"],
						INSPECTOR_SAYS.position,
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
					choice("Display", "display", ["flex", "block", "grid", "none"], INSPECTOR_SAYS.display),
				flex &&
					choice(
						"Direction",
						"flex-direction",
						["row", "column", "row-reverse", "column-reverse"],
						INSPECTOR_SAYS.direction,
					),
				flex &&
					choice(
						"Align",
						"align-items",
						["stretch", "flex-start", "center", "flex-end", "baseline"],
						INSPECTOR_SAYS.align,
					),
				flex &&
					choice(
						"Justify",
						"justify-content",
						["flex-start", "center", "flex-end", "space-between", "space-around", "space-evenly"],
						INSPECTOR_SAYS.justify,
					),
				flex && field("Gap", ["row-gap", "column-gap"], { says: INSPECTOR_SAYS.gap }),
				flex && choice("Wrap", "flex-wrap", ["nowrap", "wrap"], INSPECTOR_SAYS.wrap),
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
					),
				(layer.kind === "frame" || holds(layer, OVERFLOW)) &&
					choice("Overflow", OVERFLOW, ["visible", "hidden", "auto"]),
			),
			radius(),
			group(
				"Blending",
				!locked &&
					Button(h, { size: "sm", emphasis: "ghost", iconOnly: true })
						.attrs({
							"aria-label": layer.hidden ? "Show the layer" : "Hide the layer",
							"aria-pressed": layer.hidden ? "true" : "false",
							title: layer.hidden ? "Show the layer" : "Hide the layer",
						})
						.on("click", to.hiddenToggled(layer.id))
						.children(FrameIcon(h, layer.hidden ? "eyeOff" : "eye")),
				field("Opacity", ["opacity"], { wide: true }),
				choice("Blend", "mix-blend-mode", [
					"normal",
					"multiply",
					"screen",
					"overlay",
					"darken",
					"lighten",
					"difference",
				]),
			),
			group(
				"Fill",
				false,
				layer.kind !== "text" && tint("Background", ["background-color"]),
				layer.kind === "text" && tint("Color", ["color"]),
				layer.kind !== "text" && gradient(),
				layer.kind === "frame" && imageFill(),
				// a background neither the gradient nor the picture reads is written as CSS
				layer.kind !== "text" &&
					unreadFill() &&
					field("Gradient or image", ["background-image"], { wide: true }),
				layer.kind === "image" &&
					choice("Fit", "object-fit", ["cover", "contain", "fill", "none", "scale-down"]),
				layer.kind === "image" && field("Position", ["object-position"]),
			),
			// a drawing's line and fill, set on its svg for every shape in it that sets none of its own
			layer.kind === "vector" &&
				lookOf(layer.content) !== undefined &&
				group(
					"Drawing",
					false,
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
					look("Shape fill", "fill"),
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
					choice("Font", "font-family", [
						...options.fonts.map((font) => fontStack(font.family)),
						...FONTS,
					]),
					field("Font size", ["font-size"]),
					choice("Weight", "font-weight", ["300", "400", "500", "600", "700", "800"]),
					choice("Slant", "font-style", ["normal", "italic"]),
					field("Line height", ["line-height"]),
					field("Spacing", ["letter-spacing"]),
					choice("Align", "text-align", ["left", "center", "right", "justify"]),
					choice("Case", "text-transform", ["none", "uppercase", "lowercase", "capitalize"]),
					choice("Decoration", "text-decoration-line", ["none", "underline", "line-through"]),
					// how its lines break: balanced for a heading, pretty for a paragraph, or not at all
					choice("Wrap", "text-wrap", ["wrap", "balance", "pretty", "nowrap"]),
				),
			!holds(layer, OUTLINE)
				? group("Outline", adds("Add outline", to.dressed(FIRST_OUTLINE)))
				: group(
						"Outline",
						removes("Remove outline", to.dressed(cleared(OUTLINE))),
						field("Outline width", ["outline-width"], { says: INSPECTOR_SAYS.outline }),
						field("Offset", ["outline-offset"], { named: "Outline offset" }),
						tint("Outline color", ["outline-color"]),
					),
			!holds(layer, BORDER_PROPS)
				? group("Border", adds("Add border", to.dressed(FIRST_BORDER)))
				: group(
						"Border",
						removes("Remove border", to.dressed(cleared(BORDER_PROPS))),
						field(
							"Border width",
							BORDER.map((side) => `${side}-width`),
						),
						choice(
							"Style",
							BORDER.map((side) => `${side}-style`),
							["solid", "dashed", "dotted", "none"],
						),
						tint(
							"Border color",
							BORDER.map((side) => `${side}-color`),
						),
					),
			shadows(false),
			shadows(true),
			!holds(layer, FILTERS)
				? group("Filters", adds("Add filter", to.styled(["filter"], FIRST_FILTER)))
				: group(
						"Filters",
						removes("Remove filters", to.dressed(cleared(FILTERS))),
						field("Filter", ["filter"], { wide: true }),
						// what is behind the layer, blurred or tinted through it
						field("Backdrop", ["backdrop-filter"], { wide: true }),
					),
			tokens,
		)
}
