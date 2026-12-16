import type { Html } from "effect/ui/html"
import { only } from "../ui/uicontext/components/Emit.ts"
import { Input, InputGroup, Select } from "../ui/uicontext/components/FormControls.ts"
import { Menu } from "../ui/uicontext/components/Menu.ts"
import { Slider } from "../ui/uicontext/components/Slider.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { carried } from "./Fills.ts"
import { FILTER_KINDS, firstFilter, readFilters, writeFilters } from "./Filter.ts"
import type { Filter } from "./Filter.ts"
import { ColorCells, PickerOn } from "./InspectorColor.ts"
import type { Offered } from "./InspectorColor.ts"
import type { ListRow } from "./InspectorList.ts"
import { InspectorList } from "./InspectorList.ts"
import { IconButton, Section } from "./InspectorSection.ts"
import { styles } from "./InspectorStyles.ts"
import { carriedOfKind, FIRST_SHADOW, readShadows, reshaped, writeShadows } from "./Shadow.ts"
import type { ShadowProp } from "./Shadow.ts"
import type { Layer } from "./StageTypes.ts"

// What is drawn around, inside and over a layer: its shadows, its filters and how it blends.

interface EffectOptions<M> {
	readonly layer: Layer
	readonly locked: boolean
	readonly to: {
		readonly styled: (props: ReadonlyArray<string>, value: string) => M
		readonly tinted: (props: ReadonlyArray<string>, value: string, live: boolean) => M
	}
}

/** A value as CSS, for what the fields can't show. */
const cssInput = <M>(
	h: Html.H<M>,
	options: {
		readonly key: string
		readonly label: string
		readonly value: string
		readonly locked: boolean
		readonly on: (value: string) => M
	},
) =>
	Input(h, { size: "sm", style: styles.control })
		.key(`${options.key}:${options.value}`)
		.attrs({
			"aria-label": options.label,
			value: options.value,
			disabled: options.locked ? "" : undefined,
			spellcheck: "false",
		})
		.on("change", ({ value }) => options.on(value.trim()))

/**
 * The layer's shadows of one kind, outside its edge or inside it. Both kinds are one `box-shadow`,
 * so each is written with the others kept where they are. A text's are its `text-shadow`, which
 * has no spread and none inside.
 */
export const Shadows = <M>(
	h: Html.H<M>,
	options: EffectOptions<M> & {
		readonly prop: ShadowProp
		readonly inset: boolean
		readonly word: string
		readonly picking: string | null
		readonly palette: Offered<M>
		readonly toPicking: (key: string | null) => M
	},
) => {
	const { layer, locked, prop, inset, word, picking, palette, to } = options
	const now = layer.styles[prop] ?? ""
	const read = readShadows(now, prop)
	if (read === undefined) {
		// one not read is CSS to write, once, under Shadow
		return (
			!inset &&
			Section(
				h,
				word,
				false,
				h.div.attrs(sx(styles.tinted, styles.wide)).children(
					cssInput(h, {
						key: `${layer.id}:${prop}`,
						label: word,
						value: now,
						locked,
						on: (value) => to.styled([prop], value),
					}),
				),
			)
		)
	}
	const ofKind = read.flatMap((shadow, index) =>
		shadow.inset === inset ? [{ shadow, index }] : [],
	)
	const keep = (next: typeof read) => to.styled([prop], writeShadows(next, prop))
	return Section(
		h,
		word,
		!locked &&
			IconButton(h, {
				label: `Add ${word.toLowerCase()}`,
				icon: "plus",
				on: keep([...read, { ...FIRST_SHADOW, inset }]),
			}),
		ofKind.length > 0 &&
			InspectorList(h, {
				label: inset ? "Inner shadows" : "Shadows",
				locked,
				moved: (from, place) => keep(carriedOfKind(read, inset, from, place)),
				rows: ofKind.map(({ shadow, index }, place) => {
					const key = `${prop}:${index}`
					const open = picking === key && !locked
					const name = `${word} ${place + 1}`
					const length = (label: string, part: "x" | "y" | "blur" | "spread") =>
						h.label.attrs(sx(styles.field)).children(
							label,
							Input(h, { size: "sm", style: styles.control })
								.key(`${layer.id}:${key}:${part}:${shadow[part]}`)
								.attrs({
									"aria-label": `${name} ${label.toLowerCase()}`,
									value: `${shadow[part]}`,
									inputmode: "decimal",
									disabled: locked ? "" : undefined,
								})
								.on("change", ({ value }) => {
									const typed = Number.parseFloat(value)
									return Number.isFinite(typed) && (part !== "blur" || typed >= 0)
										? keep(reshaped(read, index, { [part]: typed }))
										: to.styled([prop], now)
								}),
						)
					return {
						index,
						name,
						hidden: shadow.hidden,
						cells: ColorCells(h, {
							key: `${layer.id}:${key}`,
							label: `${name} color`,
							value: shadow.color,
							open,
							locked,
							palette,
							toggled: options.toPicking(open ? null : key),
							typed: (color) => keep(color === "" ? read : reshaped(read, index, { color })),
						}),
						hid: keep(reshaped(read, index, { hidden: !shadow.hidden })),
						removed: keep(read.filter((_, at) => at !== index)),
						under: h.div.attrs(sx(styles.field)).children(
							h.div
								.attrs(sx(prop === "text-shadow" ? styles.triple : styles.quad))
								.children(
									length("X", "x"),
									length("Y", "y"),
									length("Blur", "blur"),
									prop === "box-shadow" && length("Spread", "spread"),
								),
							open &&
								PickerOn(h, {
									key: `pick:${layer.id}:${key}`,
									value: shadow.color,
									otherwise: "#000000",
									palette,
									tinted: (color, live) =>
										to.tinted([prop], writeShadows(reshaped(read, index, { color }), prop), live),
									typed: (color) => keep(reshaped(read, index, { color })),
								}),
						),
					}
				}),
			}),
	)
}

/** The layer's own filters, and those on what is behind it. */
const FILTERED = [
	{ prop: "filter", word: "Filter", list: "Filters" },
	{ prop: "backdrop-filter", word: "Backdrop", list: "Backdrop" },
] as const

export const Filters = <M>(h: Html.H<M>, options: EffectOptions<M>) => {
	const { layer, locked, to } = options
	const lists = FILTERED.map((each) => ({
		...each,
		filters: readFilters(layer.styles[each.prop] ?? ""),
	}))
	const add = Menu(h, {
		key: `${layer.id}:add-filter`,
		props: {
			label: "Add filter",
			iconOnly: true,
			icon: "plus",
			emphasis: "ghost",
			size: "sm",
			align: "end",
			entries: [
				...FILTER_KINDS.map(({ kind, word }) => ({
					_tag: "Item" as const,
					value: `filter:${kind}`,
					label: word,
				})),
				{ _tag: "Separator" as const },
				...FILTER_KINDS.map(({ kind, word }) => ({
					_tag: "Item" as const,
					value: `backdrop-filter:${kind}`,
					label: `Backdrop ${word.toLowerCase()}`,
				})),
			],
		},
		onEmit: only({
			RequestedPick: ({ value }) => {
				const list = lists.find(({ prop }) => value.startsWith(`${prop}:`))
				const shape = FILTER_KINDS.find(({ kind }) => value === `${list?.prop}:${kind}`)
				return list === undefined || shape === undefined
					? undefined
					: to.styled([list.prop], writeFilters([...list.filters, firstFilter(shape)]))
			},
		}),
	})
	const rows = ({ prop, word, filters }: (typeof lists)[number]) => {
		const keep = (next: ReadonlyArray<Filter>) => to.styled([prop], writeFilters(next))
		const given = (index: number, next: Filter) =>
			filters.map((filter, at) => (at === index ? next : filter))
		return filters.map((filter, index): ListRow<M> => {
			const name = `${word} ${index + 1}`
			const key = `${layer.id}:${prop}:${index}`
			const removed = keep(filters.filter((_, at) => at !== index))
			if (filter._tag === "Css") {
				return {
					index,
					name,
					hidden: false,
					hid: undefined,
					removed,
					under: false,
					cells: [
						cssInput(h, {
							key,
							label: name,
							value: filter.css,
							locked,
							on: (css) => (css === "" ? removed : keep(given(index, { _tag: "Css", css }))),
						}),
					],
				}
			}
			const { shape, amount } = filter
			const at = (value: number) => given(index, { ...filter, amount: value })
			return {
				index,
				name,
				hidden: filter.hidden,
				hid: keep(given(index, { ...filter, hidden: !filter.hidden })),
				removed,
				cells: [
					Select(h, { size: "sm", style: styles.control })
						.key(`${key}:${shape.kind}`)
						.attrs({ "aria-label": `${name} type`, disabled: locked ? "" : undefined })
						.on("change", ({ value }) => {
							const next = FILTER_KINDS.find(({ kind }) => kind === value)
							return keep(next === undefined ? filters : given(index, firstFilter(next)))
						})
						.children(
							FILTER_KINDS.map(({ kind, word: says }) =>
								h.option
									.key(kind)
									.attrs({ value: kind, selected: kind === shape.kind ? "" : undefined })
									.children(says),
							),
						),
					h.div.attrs(sx(styles.place)).children(
						InputGroup(
							h,
							{ quiet: true, end: shape.unit === "deg" ? "°" : shape.unit, style: styles.frame },
							Input(h, { size: "sm", style: styles.control })
								.key(`${key}:${amount}`)
								.attrs({
									"aria-label": `${name} amount`,
									value: `${amount}`,
									inputmode: "decimal",
									disabled: locked ? "" : undefined,
								})
								.on("change", ({ value }) => {
									const typed = Number.parseFloat(value)
									// only a turn goes below nothing
									return keep(
										Number.isFinite(typed) && (typed >= 0 || shape.unit === "deg")
											? at(typed)
											: filters,
									)
								}),
						),
					),
				],
				under: Slider(h, {
					key: `${key}:slider`,
					label: `${name} ${shape.word.toLowerCase()}`,
					hideLabel: true,
					showValue: false,
					value: amount,
					min: Math.min(0, Math.floor(amount)),
					max: Math.max(shape.most, Math.ceil(amount)),
					format: (value) => `${value}${shape.unit}`,
					disabled: locked,
					onMove: (value) => to.tinted([prop], writeFilters(at(value)), true),
					onCommit: (value) => to.tinted([prop], writeFilters(at(value)), false),
				}),
			}
		})
	}
	const [own, behind] = lists.map((list) =>
		list.filters.length === 0
			? false
			: InspectorList(h, {
					label: list.list,
					locked,
					rows: rows(list),
					moved: (from, place) =>
						to.styled([list.prop], writeFilters(carried(list.filters, from, place))),
				}),
	)
	return Section(
		h,
		"Filters",
		!locked && add,
		own ?? false,
		behind !== undefined &&
			behind !== false &&
			h.span
				.attrs({ title: "On what is behind the layer, seen through it", ...sx(styles.wide) })
				.children("Backdrop"),
		behind ?? false,
	)
}

/** Every way a layer's colors mix with those behind it, by what they do. */
export const BLENDS = [
	{ group: "Darken", modes: ["darken", "multiply", "color-burn"] },
	{ group: "Lighten", modes: ["lighten", "screen", "plus-lighter", "color-dodge"] },
	{ group: "Contrast", modes: ["overlay", "soft-light", "hard-light"] },
	{ group: "Difference", modes: ["difference", "exclusion"] },
	{ group: "Color", modes: ["hue", "saturation", "color", "luminosity"] },
] as const

const said = (mode: string) =>
	`${mode.charAt(0).toUpperCase()}${mode.slice(1).replaceAll("-", " ")}`

export const Blend = <M>(h: Html.H<M>, options: EffectOptions<M>) => {
	const { layer, locked, to } = options
	const now = layer.styles["mix-blend-mode"] ?? ""
	const option = (value: string, words: string) =>
		h.option
			.key(value)
			.attrs({ value, selected: now === value ? "" : undefined })
			.children(words)
	return h.label.attrs({ title: "Blending", ...sx(styles.field, styles.wide) }).children(
		InputGroup(
			h,
			{ quiet: true, start: "Blending", style: styles.frame },
			Select(h, { size: "sm", style: [styles.control, now === "" && styles.drawn] })
				.key(`${layer.id}:mix-blend-mode:${now}`)
				.attrs({ "aria-label": "Blending", disabled: locked ? "" : undefined })
				.on("change", ({ value }) => to.styled(["mix-blend-mode"], value))
				.children(
					option("", "Normal"),
					// written by an agent or a paste as none of these: it stays a choice, so it is not lost unseen
					now !== "" &&
						!BLENDS.some(({ modes }) => modes.some((mode) => mode === now)) &&
						option(now, said(now)),
					...BLENDS.map(({ group, modes }) =>
						h.optgroup
							.key(group)
							.attrs({ label: group })
							.children(modes.map((mode) => option(mode, said(mode)))),
					),
				),
		),
	)
}
