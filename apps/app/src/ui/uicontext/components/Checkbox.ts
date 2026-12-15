import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Checkbox as KitCheckbox } from "effect/ui/kit"
import * as stylex from "@stylexjs/stylex"
import type { FieldControlAttrs } from "./FormControls.ts"
import { sx } from "./Sx.ts"
import type { Style } from "./Sx.ts"
import { touchArea } from "./touch.stylex.ts"
import { tint } from "./tints.stylex.ts"
import {
	color,
	corner,
	density,
	font,
	icon,
	leading,
	motion,
	space,
	stroke,
	state,
} from "./tokens.stylex.ts"

// Checkbox: a box that is ticked, unticked, or mixed (some of the things it stands for are ticked).
// It's a real button with role="checkbox", so Space toggles it and Tab reaches it; Enter does
// nothing, as with a native checkbox, and a name submits it with its form. The caller owns the value:
// pass `checked` (and `indeterminate`), and store what `onToggle` asks for.
//
//   Checkbox(h, { checked: model.terms, label: "I accept the terms", onToggle: (checked) => Msg.ToggledTerms({ checked }) })
//
// Inside a FormField, leave `label` out and pass the field's attributes as `field`: the field's label
// names it and its description and error describe it.

const draw = stylex.keyframes({ from: { strokeDashoffset: 14 }, to: { strokeDashoffset: 0 } })

const styles = stylex.create({
	row: {
		display: "inline-flex",
		alignItems: "center",
		gap: space.md,
		minBlockSize: {
			default: `calc(${density.row} - 8px)`,
			"@media (pointer: coarse)": density.row,
		},
		color: color.fg,
		fontSize: font.base,
		lineHeight: leading.label,
		cursor: "pointer",
		userSelect: "none",
	},
	rowDisabled: { color: color.muted, cursor: "not-allowed" },
	rowReadOnly: { cursor: "default" },
	box: {
		boxSizing: "border-box",
		display: "inline-grid",
		placeItems: "center",
		flexShrink: 0,
		width: 16,
		height: 16,
		margin: 0,
		padding: 0,
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: {
			default: color.controlLine,
			":is([data-checked], [data-indeterminate])": color.accent,
			':is([aria-invalid="true"]):not([data-checked]):not([data-indeterminate])': color.danger,
		},
		borderRadius: `calc(${corner.tag} - 2px)`,
		backgroundColor: {
			default: color.panel,
			":is([data-checked], [data-indeterminate])": color.accent,
		},
		color: color.accentFg,
		cursor: { default: "pointer", ":disabled": "not-allowed", ":is([data-readonly])": "default" },
		// a press just beside the small box still lands on it
		position: "relative",
		"::after": { content: '""', position: "absolute", inset: `min(-8px, ${touchArea.reach})` },
		opacity: { default: 1, ":disabled": state.disabled },
		transitionProperty: "background-color, border-color, box-shadow",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.ease,
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: stroke.focusGap,
	},
	// a soft halo on hover, so the small box reads as pressable
	hover: {
		boxShadow: {
			default: "none",
			":hover:not(:disabled, [data-readonly])": {
				default: null,
				"@media (hover: hover) and (pointer: fine)": `0 0 0 3px ${tint.fgWash}`,
			},
		},
	},
	indicator: { display: "contents" },
	mark: { width: 12, height: 12, overflow: "visible" },
	stroke: {
		fill: "none",
		stroke: "currentColor",
		strokeWidth: `calc(${icon.stroke} * 2 / 1.5)`,
		strokeLinecap: "round",
		strokeLinejoin: "round",
		strokeDasharray: "14",
		animationName: draw,
		animationDuration: motion.base,
		animationTimingFunction: motion.easeOut,
	},
})

export interface CheckboxOptions<M, V = never> {
	/** names the checkbox among others in the same view; needed for more than one */
	readonly key?: string | undefined
	/** Whether it's ticked. The caller keeps it and passes back what `onToggle` asks for. */
	readonly checked: boolean
	/** some of what it stands for is ticked: shown as a dash, announced as mixed */
	readonly indeterminate?: boolean | undefined
	/** Can't be pressed or focused, and is skipped when its form submits. */
	readonly disabled?: boolean | undefined
	/** Shows the value and stays focusable, but a press doesn't change it: a setting only an admin can change. */
	readonly readOnly?: boolean | undefined
	/** Must be ticked before its form submits. */
	readonly required?: boolean | undefined
	/** the form field's name: a ticked checkbox submits its `value` under it */
	readonly name?: string | undefined
	/** What a ticked box submits under `name`; `on` by default. */
	readonly value?: string | undefined
	/** the visible label beside the box; leave it out inside a FormField */
	readonly label?: string | undefined
	/** between the box and its `label`, and pressed with them: the face of who it stands for */
	readonly mark?: V | undefined
	/** the accessible name when there's no visible label (a row's selection box) */
	readonly ariaLabel?: string | undefined
	/** what a press asks for: the value to store and pass back as `checked` */
	readonly onToggle: (checked: boolean) => M
	/** a FormField's attributes: its label names the box, its description and error describe it */
	readonly field?: FieldControlAttrs | undefined
	/** StyleX styles applied after the checkbox’s own. */
	readonly style?: Style | undefined
}

/** The tick, or the dash of a mixed checkbox. */
const Mark = <M>(h: Html.H<M>, indeterminate: boolean) =>
	h.svg.attrs({ viewBox: "0 0 12 12", "aria-hidden": "true", ...sx(styles.mark) }).children(
		h.path.attrs({
			d: indeterminate ? "M2.5 6h7" : "M2.25 6.25l2.5 2.5 5-5.5",
			...sx(styles.stroke),
		}),
	)

export const Checkbox = <M, const V extends View.Input<M, unknown> = never>(
	h: Html.H<M>,
	options: CheckboxOptions<M, V>,
) =>
	KitCheckbox(h, {
		...(options.key === undefined ? {} : { key: options.key }),
		props: {
			checked: options.checked,
			indeterminate: options.indeterminate === true,
			disabled: options.disabled === true,
			readOnly: options.readOnly === true,
			required: options.required === true,
			...(options.name === undefined ? {} : { name: options.name }),
			...(options.value === undefined ? {} : { value: options.value }),
		},
		onEmit: { Toggled: ({ checked }) => options.onToggle(checked) },
		view: (checkbox) => {
			const box = checkbox
				.root(h.button)
				.attrs({
					...options.field,
					"aria-label": options.ariaLabel,
					...sx(styles.box, styles.hover, options.label === undefined && options.style),
				})
				.children(
					(checkbox.checked || checkbox.indeterminate) &&
						checkbox
							.indicator(h.span.key(checkbox.indeterminate ? "dash" : "tick"))
							.attrs(sx(styles.indicator))
							.children(Mark(h, checkbox.indeterminate)),
				)
			return options.label === undefined
				? box
				: h.label
						.attrs(
							sx(
								styles.row,
								checkbox.disabled && styles.rowDisabled,
								options.readOnly && styles.rowReadOnly,
								options.style,
							),
						)
						.children(box, options.mark, h.span.children(options.label))
		},
	})
