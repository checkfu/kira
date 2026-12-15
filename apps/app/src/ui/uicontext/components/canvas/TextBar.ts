import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { sx } from "../Sx.ts"
import type { Style } from "../Sx.ts"
import { color, corner, elevation, font, motion, space, weight, stroke } from "../tokens.stylex.ts"
import { labels } from "../locale/labels.ts"
import { viewportLabels } from "../locale/en/viewport.ts"
import type { Shape } from "./Scene.ts"
import { alignIconPaths, textFamilies, textFormatOf, textSwatches } from "./TextFormat.ts"
import type { TextFormatAction } from "./TextFormat.ts"

const { t } = labels(viewportLabels)

// TextBar: the bar over a text layer being typed into: family, size, bold, italic, underline,
// alignment and color. Each press is one edit on the layer (`textFormatPatch` in TextFormat.ts), and
// none takes the caret out of the text: the canvas keeps it open through the press. Mod+B, Mod+I and
// Mod+U do the same from the keyboard. `CanvasViewport` draws it; an app can place one itself.

const styles = stylex.create({
	bar: {
		display: "flex",
		alignItems: "center",
		gap: space.xxs,
		padding: space.xxs,
		borderRadius: corner.control,
		backgroundColor: color.overlay,
		boxShadow: elevation.menu,
		fontSize: font.sm,
		color: color.fg,
		whiteSpace: "nowrap",
		pointerEvents: "auto",
	},
	group: { display: "flex", alignItems: "center", gap: 1 },
	rule: {
		flexShrink: 0,
		width: 1,
		height: 18,
		marginInline: space.xxs,
		backgroundColor: color.line,
	},
	key: {
		display: "grid",
		placeItems: "center",
		minWidth: { default: 28, "@media (pointer: coarse)": 40 },
		height: { default: 28, "@media (pointer: coarse)": 40 },
		paddingInline: space.xs,
		borderWidth: 0,
		borderRadius: `calc(${corner.control} - 2px)`,
		backgroundColor: {
			default: "transparent",
			"@media (hover: hover) and (pointer: fine)": {
				default: "transparent",
				":hover": color.hover,
			},
		},
		color: "inherit",
		fontSize: font.sm,
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: `calc(-1 * ${stroke.focusGap})`,
		scale: { default: 1, ":active": motion.press },
		transitionProperty: "scale",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.ease,
	},
	on: {
		backgroundColor: {
			default: color.selected,
			"@media (hover: hover) and (pointer: fine)": {
				default: color.selected,
				":hover": color.selected,
			},
		},
	},
	bold: { fontWeight: weight.bold },
	italic: { fontStyle: "italic", fontFamily: "Georgia, serif" },
	underline: { textDecorationLine: "underline", textUnderlineOffset: 2 },
	serif: { fontFamily: "Georgia, serif" },
	mono: { fontFamily: "ui-monospace, Menlo, monospace" },
	size: { minWidth: 26, textAlign: "center", fontVariantNumeric: "tabular-nums" },
	swatch: {
		width: 16,
		height: 16,
		borderRadius: "50%",
		boxShadow: `inset 0 0 0 1px ${color.lineStrong}`,
	},
	swatchOn: {
		boxShadow: `inset 0 0 0 1px ${color.lineStrong}, 0 0 0 2px ${color.overlay}, 0 0 0 3.5px ${color.fg}`,
	},
})

const dyn = stylex.create({ fill: (backgroundColor: string) => ({ backgroundColor }) })

export interface TextBarOptions<M> {
	/** the text layer the bar formats */
	readonly shape: Shape
	/** a press reaches the bar: keep the text open through the focus it takes */
	readonly onPress?: M
	readonly onFormat: (action: TextFormatAction) => M
	readonly style?: Style
}

const familyStyle = { Inter: null, Georgia: styles.serif, monospace: styles.mono } as const

export const TextBar = <M>(h: Html.H<M>, options: TextBarOptions<M>) => {
	const now = textFormatOf(options.shape)
	const key = (
		id: string,
		label: string,
		on: boolean | null,
		action: TextFormatAction,
		extra: Style,
		content: string | View.Content<M>,
	) => {
		const button = h.button.key(id).attrs({
			type: "button",
			"aria-label": label,
			title: label,
			...(on !== null && { "aria-pressed": on ? "true" : "false" }),
			...sx(styles.key, on === true && styles.on, extra),
		})
		return (
			options.onPress === undefined
				? button
				: button.on("pointerdown", () => options.onPress, { preventDefault: true })
		)
			.on("click", options.onFormat(action))
			.children(content)
	}
	const icon = (d: string) =>
		h.svg
			.attrs({
				width: "16",
				height: "16",
				viewBox: "0 0 24 24",
				fill: "none",
				stroke: "currentColor",
				"stroke-width": "1.8",
				"stroke-linecap": "round",
				"aria-hidden": "true",
			})
			.children(h.path.attrs({ d }))
	const rule = (id: string) => h.span.key(id).attrs({ "aria-hidden": "true", ...sx(styles.rule) })
	return h.div
		.attrs({
			role: "toolbar",
			"aria-label": t(h, "viewport.textFormat"),
			"data-text-bar": "",
			...sx(styles.bar, options.style),
		})
		.children(
			h.div
				.key("family")
				.attrs({ role: "group", "aria-label": t(h, "viewport.textFormat"), ...sx(styles.group) })
				.children(
					...textFamilies.map((f) =>
						key(
							`family-${f.value}`,
							t(h, `viewport.font.${f.value}`),
							now.family === f.value,
							{ _tag: "Family", family: f.value },
							familyStyle[f.value],
							t(h, `viewport.font.${f.value}`),
						),
					),
				),
			rule("r1"),
			h.div
				.key("size")
				.attrs({ role: "group", "aria-label": t(h, "viewport.fontSize"), ...sx(styles.group) })
				.children(
					key("smaller", t(h, "viewport.smaller"), null, { _tag: "Size", by: -1 }, null, "−"),
					h.span
						.key("value")
						.attrs({ "aria-live": "polite", ...sx(styles.size) })
						.children(String(Math.round(now.size))),
					key("larger", t(h, "viewport.larger"), null, { _tag: "Size", by: 1 }, null, "+"),
				),
			rule("r2"),
			key("bold", t(h, "viewport.bold"), now.bold, { _tag: "Bold" }, styles.bold, "B"),
			key("italic", t(h, "viewport.italic"), now.italic, { _tag: "Italic" }, styles.italic, "I"),
			key(
				"underline",
				t(h, "viewport.underline"),
				now.underline,
				{ _tag: "Underline" },
				styles.underline,
				"U",
			),
			rule("r3"),
			...(["left", "center", "right"] as const).map((align) =>
				key(
					`align-${align}`,
					t(h, `viewport.align.${align}`),
					now.align === align,
					{ _tag: "Align", align },
					null,
					icon(alignIconPaths[align]),
				),
			),
			rule("r4"),
			h.div
				.key("color")
				.attrs({ role: "group", "aria-label": t(h, "viewport.textColor"), ...sx(styles.group) })
				.children(
					...textSwatches.map((c) =>
						key(
							`color-${c.name}`,
							t(h, `viewport.color.${c.name}`),
							now.color?.toLowerCase() === c.value.toLowerCase(),
							{ _tag: "Color", color: c.value },
							null,
							h.span.attrs({
								"aria-hidden": "true",
								...sx(
									styles.swatch,
									now.color?.toLowerCase() === c.value.toLowerCase() && styles.swatchOn,
									dyn.fill(c.value),
								),
							}),
						),
					),
				),
		)
}
