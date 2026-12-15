import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { FrameIcon } from "../ui/uicontext/components/AppFrame.ts"
import { Button, buttonStyle } from "../ui/uicontext/components/Button.ts"
import { Input, InputGroup, Select } from "../ui/uicontext/components/FormControls.ts"
import { sx, visuallyHidden } from "../ui/uicontext/components/Sx.ts"
import {
	added,
	carried,
	FILL_KINDS,
	fillKindOf,
	fillOpen,
	homeOf,
	paintCss,
	paintedAs,
	readFills,
	refilled,
	repainted,
	writeFills,
} from "./Fills.ts"
import type { Fill, Paint } from "./Fills.ts"
import { recolored, writeGradient } from "./Gradient.ts"
import type { Gradient } from "./Gradient.ts"
import { barred, GradientBar } from "./GradientBar.ts"
import {
	distributed,
	quarterTurned,
	reversed,
	stopMoved,
	stopRemoved,
	stopsSpare,
} from "./GradientStops.ts"
import { ColorCells, PickerOn, unnamed } from "./InspectorColor.ts"
import type { Palette } from "./InspectorColor.ts"
import {
	ALIGN_PATHS,
	GripIcon,
	InspectorIcon,
	ORIENT_PATHS,
	REVERSE_PATH,
} from "./InspectorIcons.ts"
import { IconButton, Section } from "./InspectorSection.ts"
import { styles } from "./InspectorStyles.ts"
import { listDrag } from "./ListDrag.ts"
import type { Layer } from "./Stage.ts"

// The Fill section: what the layer is painted with, as a list with the one on top first. What a
// fill is and how it is kept is Fills.ts; this draws the list and says what was asked of it.

const KIND_WORDS = {
	Solid: "Solid",
	Linear: "Linear gradient",
	Radial: "Radial gradient",
	Conic: "Conic gradient",
} as const satisfies Record<(typeof FILL_KINDS)[number], string>

/** The color spaces a gradient is offered to mix in, by what CSS calls each. */
const SPACES = { oklab: "OKLab", oklch: "OKLCH" } as const

/** What is done to a whole gradient with one press. */
const GRADIENT_ACTIONS = [
	{ label: "Rotate 90°", icon: ORIENT_PATHS.quarter, of: quarterTurned },
	{ label: "Reverse", icon: REVERSE_PATH, of: reversed },
	{ label: "Space stops evenly", icon: ALIGN_PATHS.across, of: distributed },
] as const

/** The ways a picture fits the layer it fills, as the choice names them. */
const FITS = ["cover", "contain", "auto"] as const

export interface FillsTo<M> {
	/** every picked layer takes each property's value, in one edit; "" clears one */
	readonly dressed: (styles: ReadonlyArray<readonly [string, string]>) => M
	readonly styled: (props: ReadonlyArray<string>, value: string) => M
	/** a color to show while it is dragged (live), or to keep */
	readonly tinted: (props: ReadonlyArray<string>, value: string, live: boolean) => M
	readonly picking: (key: string | null) => M
	/** a picture was picked to fill the layer, over what it has */
	readonly fillPicked: (file: {
		readonly name: string
		readonly type: string
		readonly uri: string
	}) => M
}

export const Fills = <M, const C extends ReadonlyArray<View.Input<M, unknown>>>(
	h: Html.H<M>,
	options: {
		readonly layer: Layer
		readonly locked: boolean
		/** the color whose picker is open, by its key */
		readonly picking: string | null
		readonly palette: Palette
		/** what a text is written in while nothing says */
		readonly hint: string
		/** what else the section holds, under the list */
		readonly fields: C
		readonly to: FillsTo<M>
	},
) => {
	const { layer, locked, picking, palette, to } = options
	const text = layer.kind === "text"
	const fills = readFills(layer.styles, text)
	const keep = (next: ReadonlyArray<Fill>) => to.dressed(writeFills(next, text))
	const repaint = (index: number, paint: Paint) => {
		const { home, value } = repainted(fills, index, paint, text)
		return to.styled([home], value)
	}
	const tint = (index: number, paint: Paint, live: boolean) => {
		const { home, value } = repainted(fills, index, paint, text)
		return to.tinted([home], value, live)
	}
	const nameOf = (index: number): string => {
		const home = homeOf(fills, index, text)
		return home === "color"
			? "Color"
			: home === "background-color"
				? "Background"
				: `Fill ${index + 1}`
	}

	const typeChoice = (paint: Paint, index: number, name: string) =>
		InputGroup(
			h,
			{ quiet: true, start: "Type", style: styles.frame },
			Select(h, { size: "sm", style: styles.control })
				.key(`${layer.id}:fill:${index}:${fillKindOf(paint) ?? ""}`)
				.attrs({ "aria-label": `${name} type` })
				.on("change", ({ value }) => {
					const kind = FILL_KINDS.find((each) => each === value)
					return kind === undefined
						? undefined
						: keep(refilled(fills, index, { paint: paintedAs(paint, kind) }))
				})
				.children(
					FILL_KINDS.map((kind) =>
						h.option
							.key(kind)
							.attrs({ value: kind, selected: fillKindOf(paint) === kind ? "" : undefined })
							.children(KIND_WORDS[kind]),
					),
				),
		)

	/** A number in percent; what is typed that is not one writes the number kept again. */
	const percentField = (label: string, caption: string, now: number, kept: (value: number) => M) =>
		InputGroup(
			h,
			{ quiet: true, start: caption, end: "%", style: styles.frame },
			Input(h, { size: "sm", style: styles.control })
				.key(`${layer.id}:${label}:${now}`)
				.attrs({ "aria-label": label, title: label, value: `${now}`, inputmode: "decimal" })
				.on("change", ({ value }) => {
					const typed = Number.parseFloat(value)
					return kept(Number.isFinite(typed) ? typed : now)
				}),
		)

	/** A gradient's own fields: its bar, its stops, how it lies and how its colors are mixed. */
	const gradientFields = (
		gradient: Gradient,
		index: number,
		name: string,
	): ReadonlyArray<View.Content<M>> => {
		const { shape, space } = gradient
		const given = (next: Gradient): Paint => ({ _tag: "Gradient", gradient: next })
		const keepGradient = (next: Gradient) => repaint(index, given(next))
		const current = gradient.stops.findIndex((_, at) => picking === `fill:${index}:stop:${at}`)
		// what the choice offers, and any other space it was written with
		const spaces = space === null || space in SPACES ? [] : [space]
		return [
			GradientBar(h, {
				label: `${name} stops`,
				gradient,
				css: writeGradient(gradient),
				drawn: unnamed(
					writeGradient({ ...gradient, shape: { _tag: "Linear", angle: 90 } }),
					palette.tokens,
				),
				current: current === -1 ? null : current,
				to: (said) => {
					if (said._tag === "Picked") {
						return to.picking(`fill:${index}:stop:${said.index}`)
					}
					const next = barred(gradient, said)
					return next === undefined
						? undefined
						: tint(index, given(next), said._tag === "Carried" && said.live)
				},
			}),
			h.div
				.key("lie")
				.attrs(sx(styles.tinted))
				.children(
					shape._tag !== "Radial" &&
						h.label.attrs({ title: "Angle", ...sx(styles.field, styles.grow) }).children(
							InputGroup(
								h,
								{ quiet: true, start: "Angle", end: "°", style: styles.frame },
								Input(h, { size: "sm", style: styles.control })
									.key(`${layer.id}:fill:${index}:angle:${shape.angle}`)
									.attrs({
										"aria-label": `${name} angle`,
										value: `${shape.angle}`,
										inputmode: "decimal",
									})
									.on("change", ({ value }) => {
										const angle = Number.parseFloat(value)
										// what is not a number changes nothing: the angle kept is written back
										return keepGradient(
											Number.isFinite(angle)
												? { ...gradient, shape: { ...shape, angle } }
												: gradient,
										)
									}),
							),
						),
					GRADIENT_ACTIONS.map((action) =>
						Button(h, { size: "sm", emphasis: "ghost", iconOnly: true })
							.key(action.label)
							.attrs({ "aria-label": `${action.label} ${name.toLowerCase()}`, title: action.label })
							.on("click", keepGradient(action.of(gradient)))
							.children(InspectorIcon(h, action.icon)),
					),
				),
			// where its center is and how far it reaches, each across and down the layer
			shape._tag !== "Linear" &&
				h.div
					.key("center")
					.attrs(sx(styles.pair))
					.children(
						percentField(`${name} center across`, "X", shape.center.x, (x) =>
							keepGradient({ ...gradient, shape: { ...shape, center: { ...shape.center, x } } }),
						),
						percentField(`${name} center down`, "Y", shape.center.y, (y) =>
							keepGradient({ ...gradient, shape: { ...shape, center: { ...shape.center, y } } }),
						),
					),
			shape._tag === "Radial" &&
				h.div
					.key("radius")
					.attrs(sx(styles.pair))
					.children(
						percentField(`${name} reach across`, "Reach X", shape.radius.x, (x) =>
							keepGradient({
								...gradient,
								shape: { ...shape, radius: { ...shape.radius, x: Math.max(1, x) } },
							}),
						),
						percentField(`${name} reach down`, "Reach Y", shape.radius.y, (y) =>
							keepGradient({
								...gradient,
								shape: { ...shape, radius: { ...shape.radius, y: Math.max(1, y) } },
							}),
						),
					),
			InputGroup(
				h,
				{ quiet: true, start: "Mix in", style: styles.frame },
				Select(h, { size: "sm", style: styles.control })
					.key(`${layer.id}:fill:${index}:space:${space ?? ""}`)
					.attrs({
						"aria-label": `${name} color space`,
						title: "How the colors between two stops are worked out. OKLab keeps them even.",
					})
					.on("change", ({ value }) =>
						keepGradient({ ...gradient, space: value === "" ? null : value }),
					)
					.children(
						["", ...Object.keys(SPACES), ...spaces].map((value) =>
							h.option
								.key(value)
								.attrs({ value, selected: (space ?? "") === value ? "" : undefined })
								.children(
									value === ""
										? "Default"
										: (Object.entries(SPACES).find(([each]) => each === value)?.[1] ?? value),
								),
						),
					),
			),
			...gradient.stops.map((stop, at) => {
				const key = `fill:${index}:stop:${at}`
				const open = picking === key
				const said = `${name} stop ${at + 1}`
				return h.div
					.key(key)
					.attrs(sx(styles.field))
					.children(
						h.div.attrs(sx(styles.tinted)).children(
							...ColorCells(h, {
								key: `${layer.id}:${key}`,
								label: `${said} color`,
								value: stop.color,
								open,
								locked,
								palette,
								// closed, its fill's own fields stay open
								toggled: to.picking(open ? `fill:${index}` : key),
								typed: (value) =>
									keepGradient(value === "" ? gradient : recolored(gradient, at, value)),
							}),
							h.div.attrs(sx(styles.place)).children(
								InputGroup(
									h,
									{ quiet: true, end: "%", style: styles.frame },
									Input(h, { size: "sm", style: styles.control })
										.key(`${layer.id}:${key}:at:${stop.at}`)
										.attrs({
											"aria-label": `${said} place`,
											value: `${stop.at}`,
											inputmode: "decimal",
										})
										.on("change", ({ value }) => {
											const place = Number.parseFloat(value)
											return keepGradient(
												Number.isFinite(place) ? stopMoved(gradient, at, place) : gradient,
											)
										}),
								),
							),
							stopsSpare(gradient) &&
								IconButton(h, {
									label: `Remove ${said.toLowerCase()}`,
									icon: "minus",
									on: keepGradient(stopRemoved(gradient, at)),
								}),
						),
						open &&
							PickerOn(h, {
								key: `pick:${layer.id}:${key}`,
								value: stop.color,
								palette,
								tinted: (value, live) => tint(index, given(recolored(gradient, at, value)), live),
								typed: (value) => keepGradient(recolored(gradient, at, value)),
							}),
					)
			}),
		]
	}

	/** What a row says of its fill beside its swatch. */
	const cells = (fill: Fill, index: number, name: string, open: boolean) => {
		const { paint } = fill
		const toggled = to.picking(open ? null : `fill:${index}`)
		if (paint._tag === "Solid") {
			return ColorCells(h, {
				key: `${layer.id}:fill:${index}`,
				label: name,
				value: paint.color,
				open,
				locked,
				palette,
				toggled,
				typed: (value) =>
					value === ""
						? keep(fills.filter((_, at) => at !== index))
						: repaint(index, { _tag: "Solid", color: value }),
			})
		}
		if (paint._tag === "Css") {
			return [
				Input(h, { size: "sm", style: styles.control })
					.key(`${layer.id}:fill:${index}:${paint.css}`)
					.attrs({
						"aria-label": name,
						value: paint.css,
						disabled: locked ? "" : undefined,
						spellcheck: "false",
					})
					.on("change", ({ value }) =>
						value.trim() === ""
							? keep(fills.filter((_, at) => at !== index))
							: repaint(index, { _tag: "Css", css: value.trim() }),
					),
			]
		}
		return [
			h.button
				.key("swatch")
				.attrs({
					type: "button",
					"aria-label": `Edit ${name.toLowerCase()}`,
					"aria-expanded": open ? "true" : "false",
					disabled: locked ? "" : undefined,
					...sx(styles.swatch, styles.painted(unnamed(paintCss(paint), palette.tokens))),
				})
				.on("click", toggled),
			h.span
				.key("words")
				.attrs(sx(styles.worded))
				.children(paint._tag === "Image" ? "Image" : KIND_WORDS[paint.gradient.shape._tag]),
		]
	}

	/** What is under a row while it is open. */
	const under = (fill: Fill, index: number, name: string): View.Content<M> => {
		const { paint } = fill
		switch (paint._tag) {
			case "Solid":
				return h.div.attrs(sx(styles.field)).children(
					typeChoice(paint, index, name),
					PickerOn(h, {
						key: `pick:${layer.id}:fill:${index}`,
						value: paint.color,
						palette,
						tinted: (value, live) => tint(index, { _tag: "Solid", color: value }, live),
						typed: (value) => repaint(index, { _tag: "Solid", color: value }),
					}),
				)
			case "Gradient":
				return h.div
					.attrs(sx(styles.field))
					.children(typeChoice(paint, index, name), ...gradientFields(paint.gradient, index, name))
			case "Image":
				return InputGroup(
					h,
					{ quiet: true, start: "Fit", style: styles.frame },
					Select(h, { size: "sm", style: styles.control })
						.key(`${layer.id}:fill:${index}:${fill.size}`)
						.attrs({ "aria-label": "Image fit" })
						.on("change", ({ value }) => keep(refilled(fills, index, { size: value })))
						.children(
							// a size written some other way stays a choice, so picking does not lose it unseen
							[...FITS.filter((fit) => fit !== fill.size), fill.size].toSorted().map((value) =>
								h.option
									.key(value)
									.attrs({ value, selected: fill.size === value ? "" : undefined })
									.children(value),
							),
						),
				)
			case "Css":
				return false
		}
	}

	const row = (fill: Fill, index: number) => {
		const name = nameOf(index)
		const key = `fill:${index}`
		const open = !locked && fillOpen(picking) === index
		return h.li
			.key(key)
			.attrs({ "data-item": String(index), ...sx(styles.stacked) })
			.children(
				h.div.attrs(sx(styles.tinted, fill.hidden && styles.faded)).children(
					// carried by its grip, or moved with ↑ and ↓ while that has focus
					!locked &&
						fills.length > 1 &&
						h.button
							.key("grip")
							.attrs({
								type: "button",
								"data-grip": "",
								"aria-label": `Move ${name.toLowerCase()}`,
								title: "Drag to move, or press ↑ and ↓",
								...sx(styles.grip),
							})
							.children(GripIcon(h)),
					...cells(fill, index, name, open),
					!locked &&
						IconButton(h, {
							label: `${fill.hidden ? "Show" : "Hide"} ${name.toLowerCase()}`,
							icon: fill.hidden ? "eyeOff" : "eye",
							pressed: fill.hidden,
							on: keep(refilled(fills, index, { hidden: !fill.hidden })),
						}),
					!locked &&
						IconButton(h, {
							label: `Remove ${name.toLowerCase()}`,
							icon: "minus",
							on: keep(fills.filter((_, at) => at !== index)),
						}),
				),
				open && under(fill, index, name),
			)
	}

	const addImage = () =>
		h.label
			.attrs({
				title: "Add image fill",
				...sx(...buttonStyle({ size: "sm", emphasis: "ghost", iconOnly: true }), styles.picker),
			})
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
							: to.fillPicked({ name: file.name, type: file.type, uri: URL.createObjectURL(file) })
					}),
				FrameIcon(h, "image"),
			)

	// a text with no fill of its own is still written in some color: its field says which, greyed
	const written = () => {
		const open = picking === "color" && !locked
		return h.div.attrs(sx(styles.field, styles.wide)).children(
			h.div.attrs(sx(styles.tinted)).children(
				ColorCells(h, {
					key: `${layer.id}:color`,
					label: "Color",
					value: "",
					hint: options.hint,
					open,
					locked,
					palette,
					toggled: to.picking(open ? null : "color"),
					typed: (value) => to.styled(["color"], value),
				}),
			),
			open &&
				PickerOn(h, {
					key: `pick:${layer.id}:color`,
					value: options.hint,
					palette,
					tinted: (value, live) => to.tinted(["color"], value, live),
					typed: (value) => to.styled(["color"], value),
				}),
		)
	}

	return Section(
		h,
		"Fill",
		!locked &&
			h.div
				.attrs(sx(styles.icons))
				.children(
					(layer.kind === "frame" || text) && addImage(),
					IconButton(h, { label: "Add fill", icon: "plus", on: keep(added(fills)) }),
				),
		fills.length === 0
			? text && written()
			: h.ul
					.attrs({ "aria-label": "Fills", ...sx(styles.stack, styles.wide) })
					.onMount(listDrag(({ from, to: place }) => keep(carried(fills, from, place))))
					.children(fills.map(row)),
		...options.fields,
	)
}
