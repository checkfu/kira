import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { AppCommand } from "../AppCommand.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { svgDataUrl } from "../ui/uicontext/components/canvas/Export.ts"
import { Shape } from "../ui/uicontext/components/canvas/Scene.ts"
import { Dialog, DialogBody } from "../ui/uicontext/components/Dialog.ts"
import { SegmentedControl } from "../ui/uicontext/components/SegmentedControl.ts"
import { Switch } from "../ui/uicontext/components/Switch.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, corner, font, space, stroke } from "../ui/uicontext/components/tokens.stylex.ts"
import { carrying } from "./BoardFonts.ts"
import { drawingOf, PictureLook, PLAIN, Snapshot } from "./BoardPictures.ts"

// Export image: a picture of the board, or of what is picked, seen before it is saved or copied.
// What is shown is the very drawing that is saved. The board does the saving, so the dialog can go.

const ExportMessage = UiSchema.TaggedEnum({
	/** one of the choices made */
	Chose: { look: PictureLook },
	/** the drawing with its photos and fonts in it, ready to be shown */
	Drew: { svg: Schema.String, src: Schema.String },
	Closed: {},
	Picked: { to: Schema.Literals(["png", "svg", "clipboard"]) },
})

const ExportEvents = UiSchema.TaggedEnum({
	Closed: {},
	Picked: { to: Schema.Literals(["png", "svg", "clipboard"]), ...Snapshot },
})

const Draw = AppCommand.make(
	"whiteboard/DrawExport",
	{ args: { svg: Schema.String }, mode: "switch" },
	({ svg }) =>
		Effect.map(carrying(svg), (whole) => ExportMessage.Drew({ svg, src: svgDataUrl(whole) })),
)

const styles = stylex.create({
	// its three short labels are each wide enough for a finger
	scale: { minInlineSize: { default: null, "@media (pointer: coarse)": 138 } },
	body: { display: "grid", gap: space.lg },
	// squares behind a drawing with nothing behind it, so nothing is told from white
	preview: {
		display: "grid",
		placeItems: "center",
		height: 260,
		padding: space.md,
		borderRadius: corner.control,
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: color.line,
		backgroundColor: color.panel,
		backgroundImage: `conic-gradient(${color.hover} 25%, transparent 0 50%, ${color.hover} 0 75%, transparent 0)`,
		backgroundSize: "16px 16px",
	},
	picture: { display: "block", maxWidth: "100%", maxHeight: 234, objectFit: "contain" },
	row: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: space.md },
	size: { margin: 0, color: color.muted, fontSize: font.sm, fontVariantNumeric: "tabular-nums" },
})

export const ExportDialog = Html.component({
	name: "ExportDialog",
	props: Schema.Struct({
		shapes: Schema.Array(Shape),
		selection: Schema.Array(Schema.String),
		/** what the board is drawn on, as its color in the light; white when not said */
		sheet: Schema.optional(Schema.String),
	}),
	model: Schema.Struct({
		look: PictureLook,
		/** the last drawing made ready, and what it is of: an older one is never shown for a newer */
		drawn: Schema.NullOr(Schema.Struct({ svg: Schema.String, src: Schema.String })),
	}),
	message: ExportMessage,
	events: ExportEvents,
}).make({
	init: ($) => {
		const drawing = drawingOf($.props.shapes, $.props.selection, PLAIN, $.props.sheet)
		const first = $.set({ look: PLAIN, drawn: null })
		return drawing === null ? first : first.run(Draw.make({ svg: drawing.svg }))
	},
	update: ($, message) =>
		ExportMessage.match(message, {
			Chose: ({ look }) => {
				const drawing = drawingOf($.props.shapes, $.props.selection, look, $.props.sheet)
				const next = $.evolve({ look })
				return drawing === null ? next : next.run(Draw.make({ svg: drawing.svg }))
			},
			Drew: (drawn) => $.evolve({ drawn: { svg: drawn.svg, src: drawn.src } }),
			Closed: () => $.emit(ExportEvents.Closed()),
			Picked: ({ to }) => {
				const drawing = drawingOf($.props.shapes, $.props.selection, $.model.look, $.props.sheet)
				return drawing === null ? $.model : $.emit(ExportEvents.Picked({ to, ...drawing }))
			},
		}),
	view: (h, model) => {
		const { look } = model
		const drawing = drawingOf(h.props.shapes, h.props.selection, look, h.props.sheet)
		const choice = (key: "only" | "background" | "dark", label: string) =>
			Switch(h, {
				key,
				label,
				checked: look[key],
				onToggle: (on) => ExportMessage.Chose({ look: { ...look, [key]: on } }),
			})
		const save = (to: "png" | "svg" | "clipboard", label: string, primary = false) =>
			Button(h, primary ? { tone: "primary" } : {})
				.key(to)
				.disabled(drawing === null)
				.on("click", ExportMessage.Picked({ to }))
				.children(label)
		const pixels = (side: number) =>
			Math.round(side * (drawing?.scale ?? 1)).toLocaleString("en-US")
		return Dialog(h, {
			key: "export",
			open: true,
			onOpenChange: (open) => (open ? undefined : ExportMessage.Closed()),
			title: "Export image",
			size: "md",
			children: DialogBody(
				h,
				h.div.attrs(sx(styles.body)).children(
					h.div.attrs(sx(styles.preview)).children(
						drawing === null
							? "Nothing to draw"
							: h.img.attrs({
									alt: "What will be exported",
									src: model.drawn?.svg === drawing.svg ? model.drawn.src : svgDataUrl(drawing.svg),
									...sx(styles.picture),
								}),
					),
					h.props.selection.length > 0 && choice("only", "Only what is selected"),
					choice("background", "Background"),
					choice("dark", "Dark"),
					h.div.attrs(sx(styles.row)).children(
						SegmentedControl(h, {
							key: "scale",
							label: "Scale",
							size: "sm",
							style: styles.scale,
							value: String(look.scale),
							options: ([1, 2, 3] as const).map((scale) => ({
								value: String(scale),
								label: `${scale}x`,
							})),
							onChange: (value) =>
								ExportMessage.Chose({
									look: { ...look, scale: value === "1" ? 1 : value === "3" ? 3 : 2 },
								}),
						}),
						drawing !== null &&
							h.p
								.attrs(sx(styles.size))
								.children(`${pixels(drawing.w)} by ${pixels(drawing.h)} pixels`),
					),
				),
			),
			footer: [
				Button(h, {}).key("cancel").on("click", ExportMessage.Closed()).children("Cancel"),
				save("clipboard", "Copy to clipboard"),
				save("svg", "Save SVG"),
				save("png", "Save PNG", true),
			],
		})
	},
})
