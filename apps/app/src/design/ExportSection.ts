import { MAX_EXPORTS, MAX_SUFFIX } from "@kira/board/ExportSettings"
import type { Html } from "effect/ui/html"
import { Html as HtmlMake } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Button } from "../ui/uicontext/components/Button.ts"
import { Input, InputGroup, Select } from "../ui/uicontext/components/FormControls.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { copyOf, copyRows } from "./CopyAs.ts"
import {
	another,
	ExportSize,
	FORMAT_NAMES,
	isSized,
	pixelsOf,
	SCALES,
	scaleOf,
} from "./ExportSettings.ts"
import type { ExportSetting, Format } from "./ExportSettings.ts"
import { IconButton, Section } from "./InspectorSection.ts"
import { styles } from "./InspectorStyles.ts"

// The inspector's last section: how what is picked is saved, and the ways to copy it as code or
// as a picture. Only Save settings writes to the design.

/** The button that saves: the Export key goes to it. */
export const ExportRef = HtmlMake.ref("DesignExport.save", "button")

const own = stylex.create({
	row: { display: "flex", alignItems: "center", gap: 4 },
	format: { flexBasis: 0, flexGrow: 1, minWidth: 0 },
})

/** A size as its choice's value, and back. */
const sizeValue = (size: ExportSize): string =>
	size._tag === "Times" ? String(size.by) : size._tag.toLowerCase()

export const ExportSection = <M>(
	h: Html.H<M>,
	options: {
		readonly kind: string
		/** the layer's size as it is drawn; none before it is */
		readonly drawn: { readonly width: number; readonly height: number } | null
		readonly settings: ReadonlyArray<ExportSetting>
		readonly formats: ReadonlyArray<Format>
		readonly otherFiles: number
		readonly canSave: boolean
		readonly changed: boolean
		/** whether what is picked is several frames: they may be the pages of one PDF */
		readonly pages: boolean
		readonly to: {
			readonly changed: (settings: ReadonlyArray<ExportSetting>) => M
			readonly kept: () => M
			readonly saved: () => M
			readonly combined: () => M
			readonly copied: (as: NonNullable<ReturnType<typeof copyOf>>) => M
		}
	},
) => {
	const { settings, drawn, to } = options
	const put = (index: number, change: Partial<ExportSetting>) =>
		to.changed(settings.map((each, at) => (at === index ? { ...each, ...change } : each)))
	const sized = (value: string): ExportSize =>
		value === "width"
			? ExportSize.cases.Width.make({ px: Math.round((drawn?.width ?? 1) * 2) })
			: value === "height"
				? ExportSize.cases.Height.make({ px: Math.round((drawn?.height ?? 1) * 2) })
				: ExportSize.cases.Times.make({ by: Number(value) })
	const rows = settings.map((setting, index) => {
		const called = settings.length === 1 ? "" : ` ${index + 1}`
		const { size } = setting
		// a format this layer has no way to be, chosen while another was picked, stays in the list
		const offered = options.formats.includes(setting.as)
			? options.formats
			: [setting.as, ...options.formats]
		return h.div
			.key(`export:${index}`)
			.attrs({
				role: "group",
				"aria-label": `Export setting${called}`,
				...sx(styles.field, styles.wide),
			})
			.children(
				h.div.attrs(sx(own.row)).children(
					h.div.attrs(sx(own.format)).children(
						Select(h, { size: "sm", style: styles.control })
							.key(`as:${setting.as}`)
							.attrs({ "aria-label": `Format${called}` })
							.on("change", ({ value }) => {
								const as = options.formats.find((each) => each === value)
								return as === undefined ? undefined : put(index, { as })
							})
							.children(
								offered.map((each) =>
									h.option
										.key(each)
										.attrs({ value: each, selected: each === setting.as ? "" : undefined })
										.children(
											options.formats.includes(each)
												? FORMAT_NAMES[each]
												: `${FORMAT_NAMES[each]} · unavailable here`,
										),
								),
							),
					),
					isSized(setting.as) &&
						h.div.attrs(sx(own.format)).children(
							Select(h, { size: "sm", style: styles.control })
								.key(`size:${sizeValue(size)}`)
								.attrs({ "aria-label": `Size${called}` })
								.on("change", ({ value }) => put(index, { size: sized(value) }))
								.children(
									[
										...SCALES.map((by) => ({ value: String(by), label: `${by}x` })),
										{ value: "width", label: "Width" },
										{ value: "height", label: "Height" },
									].map(({ value, label }) =>
										h.option
											.key(value)
											.attrs({ value, selected: value === sizeValue(size) ? "" : undefined })
											.children(label),
									),
								),
						),
					IconButton(h, {
						label: `Remove export setting${called}`,
						icon: "minus",
						on: to.changed(settings.filter((_, at) => at !== index)),
					}),
				),
				h.div.attrs(sx(own.row)).children(
					isSized(setting.as) &&
						size._tag !== "Times" &&
						InputGroup(
							h,
							{ end: "px", quiet: true, style: styles.frame },
							Input(h, { size: "sm", style: styles.control })
								.key(`px:${size._tag}:${size.px}`)
								.attrs({
									"aria-label": `${size._tag} in pixels${called}`,
									inputmode: "numeric",
									value: String(size.px),
								})
								.on("change", ({ value }) => {
									const px = Math.round(Number(value))
									return Number.isFinite(px) && px > 0
										? put(index, { size: { ...size, px } })
										: undefined
								}),
						),
					Input(h, { size: "sm", style: styles.control })
						.key(`suffix:${index}:${setting.suffix}`)
						.attrs({
							"aria-label": `Ending of the file's name${called}`,
							placeholder: "Name ending",
							value: setting.suffix,
							spellcheck: "false",
						})
						.on("change", ({ value }) => put(index, { suffix: value.trim().slice(0, MAX_SUFFIX) })),
				),
			)
	})
	const [first] = settings
	const pixels =
		first === undefined || drawn === null || settings.length > 1 || !isSized(first.as)
			? null
			: pixelsOf(drawn, scaleOf(first.size, drawn))
	const files = options.otherFiles + settings.length
	const section = Section(
		h,
		"Export",
		settings.length < MAX_EXPORTS &&
			IconButton(h, {
				label: "Add an export setting",
				icon: "plus",
				on: to.changed([...settings, another(settings)]),
			}),
		...rows,
		options.canSave &&
			Button(h, { size: "sm", emphasis: "ghost", style: styles.wide })
				.attrs({ title: "Keep these settings with this layer for everyone" })
				.disabled(!options.changed)
				.on("click", to.kept())
				.children(settings.length === 0 ? "Reset to default" : "Save settings"),
		settings.some((each) => each.as === "pdf") &&
			h.p
				.attrs(sx(styles.none, styles.wide))
				.children("A PDF holds a picture of the layer: its words can't be selected."),
		h.div.attrs(sx(styles.actions, styles.wide)).children(
			Button(h, { size: "sm", emphasis: "outline" })
				.ref(ExportRef)
				.attrs({
					title:
						drawn === null
							? "It can be saved once it is drawn"
							: pixels === null
								? undefined
								: `${pixels.width} by ${pixels.height} pixels`,
				})
				.disabled(drawn === null || files === 0)
				.on("click", to.saved())
				.children(files > 1 ? `Export ${files} files` : "Export"),
			options.pages &&
				Button(h, { size: "sm", emphasis: "outline" })
					.attrs({ title: "One page a frame, from the top down" })
					.disabled(drawn === null)
					.on("click", to.combined())
					.children("Export combined PDF"),
		),
		h.div
			.attrs({ role: "group", "aria-label": "Copy as", ...sx(styles.actions, styles.wide) })
			.children(
				copyRows(options.kind, drawn !== null).map((row) => {
					const as = copyOf(row.value)
					return (
						as !== undefined &&
						Button(h, { size: "sm", emphasis: "ghost" })
							.key(row.value)
							.disabled(row.disabled)
							.on("click", to.copied(as))
							.children(row.label)
					)
				}),
			),
	)
	// what a press here did is said at the bottom of the window: above this, so that the next
	// way to copy or save can be pressed while it is still being said
	return section.attrs({ "data-toast-avoid": "" })
}
