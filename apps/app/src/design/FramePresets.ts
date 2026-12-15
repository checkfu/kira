import * as stylex from "@stylexjs/stylex"
import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { AppCommand } from "../AppCommand.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { Input } from "../ui/uicontext/components/FormControls.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, font } from "../ui/uicontext/components/tokens.stylex.ts"
import { styles } from "./InspectorStyles.ts"

// The sizes a frame on the page is commonly made as, by what they are for; the list of them, shown
// beside the canvas while the frame tool is in hand; and the plain frame each is made as.

/** How large a frame is, in its own pixels. */
export interface FrameSize {
	readonly width: number
	readonly height: number
}

export interface FramePreset extends FrameSize {
	/** the only one so called: what is kept of it, and what a choice of it names */
	readonly name: string
}

const preset = (name: string, width: number, height: number): FramePreset => ({
	name,
	width,
	height,
})

/** The one a click makes until another is picked. */
const FIRST = preset("Phone", 390, 844)

/** Screens in the pixels a page is laid out in, paper at 72 to the inch. */
export const FRAME_PRESETS = [
	{
		group: "Phone",
		presets: [
			FIRST,
			preset("Phone, standard", 402, 874),
			preset("Phone, tall", 412, 915),
			preset("Phone, thin", 420, 912),
			preset("Phone, large", 440, 956),
		],
	},
	{
		group: "Tablet",
		presets: [
			preset("Tablet", 768, 1024),
			preset("Tablet, small", 744, 1133),
			preset("Tablet, 11 inch", 834, 1194),
			preset("Tablet, 13 inch", 1032, 1376),
			preset("Tablet, wide", 1280, 800),
			preset("Tablet with keyboard", 1440, 960),
		],
	},
	{
		group: "Desktop",
		presets: [
			preset("Desktop", 1440, 1024),
			preset("Desktop, short", 1440, 900),
			preset("Laptop", 1280, 832),
			preset("Laptop, 14 inch", 1512, 982),
			preset("Laptop, 16 inch", 1728, 1117),
			preset("Full HD", 1920, 1080),
		],
	},
	{
		group: "Presentation",
		presets: [preset("Slide 16:9", 1920, 1080), preset("Slide 4:3", 1024, 768)],
	},
	{
		group: "Watch",
		presets: [preset("Watch, small", 187, 223), preset("Watch, large", 208, 248)],
	},
	{
		group: "Paper",
		presets: [
			preset("A4", 595, 842),
			preset("A5", 420, 595),
			preset("A6", 298, 420),
			preset("Letter", 612, 792),
			preset("Tabloid", 792, 1224),
		],
	},
	{
		group: "Social media",
		presets: [
			preset("Portrait post", 1080, 1350),
			preset("Square post", 1080, 1080),
			preset("Story", 1080, 1920),
			preset("Landscape post", 1200, 675),
			preset("Link preview", 1200, 630),
			preset("Profile header", 1500, 500),
			preset("Page cover", 851, 315),
			preset("Wide cover", 1584, 396),
			preset("Video thumbnail", 1280, 720),
		],
	},
] as const

const ALL: ReadonlyArray<FramePreset> = FRAME_PRESETS.flatMap(({ presets }) => presets)

/** The preset of this name; the first for one that is none, or is no longer there. */
export const presetNamed = (name: string | undefined): FramePreset =>
	ALL.find((each) => each.name === name) ?? FIRST

export const sizeWords = ({ width, height }: FrameSize) => `${width} × ${height}`

type Styles = Readonly<Record<string, string>>

/** Which of a frame's heights its size goes by: the fixed one when it has one. */
export const heightProp = (styles_: Styles) =>
	(styles_["height"] ?? "") === "" ? "min-height" : "height"

/** The preset a frame is the size of, if it is one's. */
export const presetOf = (styles_: Styles): FramePreset | undefined =>
	ALL.find(
		(each) =>
			styles_["width"] === `${each.width}px` && styles_[heightProp(styles_)] === `${each.height}px`,
	)

/**
 * A frame drawn on the page, or made as a preset: white, exactly its size, cut off at its edges,
 * and laying nothing out, so what is put in it stays where it is put.
 */
export const plainFrame = ({ width, height }: FrameSize) => ({
	width: `${width}px`,
	height: `${height}px`,
	"background-color": "#ffffff",
	color: "#111111",
	"font-family": "Inter, system-ui, sans-serif",
	"box-sizing": "border-box",
	"overflow-x": "hidden",
	"overflow-y": "hidden",
})

/** Kept between a frame and those before it, in the page's pixels. */
const APART = 80

/**
 * Where a frame picked from the list goes, in the page's pixels: to the right of everything drawn,
 * level with its top, so it covers nothing. With nothing drawn, or before it is measured, null.
 */
export const besideAll = (
	all: { readonly x: number; readonly y: number; readonly width: number } | null,
	camera: { readonly x: number; readonly y: number; readonly zoom: number },
) =>
	all === null
		? null
		: {
				x: Math.round(camera.x + (all.x + all.width) / camera.zoom + APART),
				y: Math.round(camera.y + all.y / camera.zoom),
			}

// ---- The list ---------------------------------------------------------------------------------

const list = stylex.create({
	rows: { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column" },
	row: { width: "100%", justifyContent: "space-between", paddingInline: 8, fontWeight: 400 },
	size: { color: color.muted, fontSize: font.base, fontVariantNumeric: "tabular-nums" },
})

/** A size typed: "1280", or "1280x720" with the height begun or whole. */
const SIZE = /^(\d+)\s*(?:[x×*]\s*(\d*))?$/u

/** Whether a preset is what was typed: some of its name, or its width or height, or both as a size. */
const found = (typed: string) => {
	const words = typed.trim().toLowerCase()
	const [, one, other] = SIZE.exec(words) ?? []
	return ({ name, width, height }: FramePreset) =>
		name.toLowerCase().includes(words) ||
		(one !== undefined &&
			(other === undefined
				? `${width}`.startsWith(one) || `${height}`.startsWith(one)
				: `${width}` === one && `${height}`.startsWith(other)))
}

/** The presets that are what was typed, under what they are for; a group's own name finds all of it. */
export const presetsFound = (
	typed: string,
): ReadonlyArray<{ readonly group: string; readonly presets: ReadonlyArray<FramePreset> }> =>
	FRAME_PRESETS.flatMap(({ group, presets }) => {
		const all: ReadonlyArray<FramePreset> = presets
		const words = typed.trim().toLowerCase()
		const shown = group.toLowerCase().includes(words) ? all : all.filter(found(typed))
		return shown.length === 0 ? [] : [{ group, presets: shown }]
	})

const FramePresetsMessage = UiSchema.TaggedEnum({
	Typed: { query: Schema.String },
	Picked: { name: Schema.String },
})

const FramePresetsEvents = UiSchema.TaggedEnum({ Picked: { name: Schema.String } })

/** Beside the canvas while the frame tool is in hand: pressing one makes a frame of that size. */
export const FramePresets = Html.component({
	name: "FramePresets",
	props: Schema.Struct({
		/** the one a click on the canvas makes */
		current: Schema.optional(Schema.String),
	}),
	model: Schema.Struct({ query: Schema.String }),
	message: FramePresetsMessage,
	events: FramePresetsEvents,
}).make({
	init: () => ({ query: "" }),
	update: ($, message) =>
		FramePresetsMessage.match(message, {
			Typed: ({ query }) => $.evolve({ query }),
			Picked: ({ name }) => $.emit(FramePresetsEvents.Picked({ name })),
		}),
	view: (h, model) => {
		const current = presetNamed(h.props.current)
		const groups = presetsFound(model.query)
		return h.aside.attrs({ "aria-label": "Frame sizes", ...sx(styles.root) }).children(
			h.div
				.key("search")
				.attrs(sx(styles.group))
				.children(
					Input(h, { size: "sm" })
						.attrs({
							type: "search",
							"aria-label": "Search frame sizes",
							placeholder: "Search a name or size",
							autocomplete: "off",
						})
						.value(model.query)
						.on("input", ({ value }) => FramePresetsMessage.Typed({ query: value })),
				),
			groups.length === 0 &&
				h.p
					.key("none")
					.attrs({ role: "status", ...sx(styles.group, styles.none) })
					.children("No size is called that. Drag on the canvas for one of your own."),
			groups.map(({ group, presets }) =>
				h.section
					.key(group)
					.attrs({ "aria-label": group, ...sx(styles.group) })
					.children(
						h.h3.attrs(sx(styles.heading)).children(group),
						h.ul.attrs(sx(list.rows)).children(
							presets.map((each) =>
								h.li.key(each.name).children(
									Button(h, { size: "sm", emphasis: "ghost", style: list.row })
										.attrs({ "aria-current": each.name === current.name ? "true" : undefined })
										.on("click", FramePresetsMessage.Picked({ name: each.name }))
										.children(
											h.span.children(each.name),
											h.span.attrs(sx(list.size)).children(sizeWords(each)),
										),
								),
							),
						),
					),
			),
		)
	},
})

// ---- Kept in this browser ---------------------------------------------------------------------

const KEY = "design-frame-preset"

/** The preset last picked in this browser. One that refuses storage: the first. */
export const readPreset = Effect.sync(() => {
	try {
		return presetNamed(localStorage.getItem(KEY) ?? undefined).name
	} catch {
		return FIRST.name
	}
})

/** Keeps it for every design opened in this browser. */
export const KeepPreset = AppCommand.make(
	"design/KeepPreset",
	{ args: { name: Schema.String } },
	({ name }) =>
		Effect.sync(() => {
			try {
				localStorage.setItem(KEY, name)
			} catch {
				// private browsing: the choice holds on this page
			}
		}),
)
