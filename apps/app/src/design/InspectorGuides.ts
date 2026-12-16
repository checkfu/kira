import { GUIDES_MOST, guidesIn, guidesText } from "@kira/board/LayerGuides"
import type { Guide, GuideAlign, GuidePattern } from "@kira/board/LayerGuides"
import type { Html } from "effect/ui/html"
import { Input, Select } from "../ui/uicontext/components/FormControls.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { newGuide, withField } from "./Guides.ts"
import { InspectorList } from "./InspectorList.ts"
import type { ListRow } from "./InspectorList.ts"
import { IconButton, Section } from "./InspectorSection.ts"
import { styles } from "./InspectorStyles.ts"
import type { Layer } from "./StageTypes.ts"

// A frame's layout guides: columns, rows or a square grid drawn over it while it is designed, met by
// what is carried or sized in it, and in no export. Each is a row; the section has a "+" for one more.

const PATTERNS: ReadonlyArray<{ readonly value: GuidePattern; readonly word: string }> = [
	{ value: "columns", word: "Columns" },
	{ value: "rows", word: "Rows" },
	{ value: "grid", word: "Grid" },
]

const ALIGNS: ReadonlyArray<{ readonly value: GuideAlign; readonly word: string }> = [
	{ value: "stretch", word: "Stretch" },
	{ value: "start", word: "Start" },
	{ value: "center", word: "Center" },
	{ value: "end", word: "End" },
]

/** A frame's width as a first guide is made for it: what it says in pixels, else a desktop's. */
const widthOf = (layer: Layer): number => {
	const px = /^(\d+(?:\.\d+)?)px$/u.exec(layer.styles["width"] ?? "")
	return px === null ? 1200 : Number(px[1])
}

/** The first id of the form g1, g2 that no guide has. */
const freshId = (guides: ReadonlyArray<Guide>): string => {
	const taken = new Set(guides.map((each) => each.id))
	const found = Array.from({ length: guides.length + 1 }, (_, at) => `g${at + 1}`).find(
		(each) => !taken.has(each),
	)
	return found ?? `g${guides.length + 1}`
}

/** A guide shown, or hidden without being taken away. */
const shownAs = (guide: Guide, shown: boolean): Guide => {
	const { visible: _, ...rest } = guide
	return shown ? rest : { ...rest, visible: false }
}

/** A guide with its alignment set; stretch is what a guide without one does. */
const alignedAs = (guide: Guide, align: GuideAlign): Guide => {
	const { align: _, ...rest } = guide
	return align === "stretch" ? rest : { ...rest, align }
}

export const Guides = <M>(
	h: Html.H<M>,
	options: {
		readonly layer: Layer
		readonly locked: boolean
		/** the frame's guides are these, as the text a layer keeps them in; "" for none */
		readonly guided: (text: string) => M
	},
) => {
	const { layer, locked } = options
	const guides = guidesIn(layer.guides ?? null)
	const keep = (next: ReadonlyArray<Guide>) => options.guided(guidesText(next) ?? "")
	const given = (index: number, next: Guide) =>
		guides.map((each, at) => (at === index ? next : each))
	const rows = guides.map((guide, index): ListRow<M> => {
		const name = `Guide ${index + 1}`
		const key = `${layer.id}:guide:${guide.id}`
		const number = (label: string, field: "count" | "gutter" | "margin" | "size") =>
			h.label.attrs(sx(styles.field)).children(
				label,
				Input(h, { size: "sm", style: styles.control })
					.key(`${key}:${field}:${guide[field]}`)
					.attrs({
						"aria-label": `${name} ${label.toLowerCase()}`,
						value: `${guide[field]}`,
						inputmode: "decimal",
						disabled: locked ? "" : undefined,
					})
					.on("change", ({ value }) => {
						const typed = Number.parseFloat(value)
						return keep(
							Number.isFinite(typed) ? given(index, withField(guide, field, typed)) : guides,
						)
					}),
			)
		const align = guide.align ?? "stretch"
		const tracks = guide.pattern !== "grid"
		return {
			index,
			name,
			hidden: guide.visible === false,
			hid: keep(given(index, shownAs(guide, guide.visible === false))),
			removed: keep(guides.filter((_, at) => at !== index)),
			cells: [
				Select(h, { size: "sm", style: styles.control })
					.key(`${key}:pattern:${guide.pattern}`)
					.attrs({ "aria-label": `${name} kind`, disabled: locked ? "" : undefined })
					.on("change", ({ value }) => {
						const next = PATTERNS.find((each) => each.value === value)
						return keep(
							next === undefined ? guides : given(index, { ...guide, pattern: next.value }),
						)
					})
					.children(
						PATTERNS.map(({ value, word }) =>
							h.option
								.key(value)
								.attrs({ value, selected: value === guide.pattern ? "" : undefined })
								.children(word),
						),
					),
			],
			under: h.div.attrs(sx(styles.pair)).children(
				tracks && number("Count", "count"),
				tracks && number("Gutter", "gutter"),
				tracks && number("Margin", "margin"),
				(!tracks || align !== "stretch") && number(tracks ? "Width" : "Size", "size"),
				tracks &&
					h.label.attrs(sx(styles.field)).children(
						"Align",
						Select(h, { size: "sm", style: styles.control })
							.key(`${key}:align:${align}`)
							.attrs({ "aria-label": `${name} align`, disabled: locked ? "" : undefined })
							.on("change", ({ value }) => {
								const next = ALIGNS.find((each) => each.value === value)
								return keep(
									next === undefined ? guides : given(index, alignedAs(guide, next.value)),
								)
							})
							.children(
								ALIGNS.map(({ value, word }) =>
									h.option
										.key(value)
										.attrs({ value, selected: value === align ? "" : undefined })
										.children(word),
								),
							),
					),
			),
		}
	})
	return Section(
		h,
		"Guides",
		!locked &&
			guides.length < GUIDES_MOST &&
			IconButton(h, {
				label: "Add guide",
				icon: "plus",
				on: keep([...guides, newGuide(freshId(guides), "columns", widthOf(layer))]),
			}),
		rows.length > 0 &&
			InspectorList(h, {
				label: "Guides",
				locked,
				moved: (from, to) => {
					const carried = guides.filter((_, at) => at !== from)
					const picked = guides[from]
					return picked === undefined
						? keep(guides)
						: keep([...carried.slice(0, to), picked, ...carried.slice(to)])
				},
				rows,
			}),
	)
}
