import type { Html } from "effect/ui/html"
import { Switch as KitSwitch } from "effect/ui/kit"
import * as stylex from "@stylexjs/stylex"
import type { FieldControlAttrs } from "./FormControls.ts"
import { sx } from "./Sx.ts"
import type { Style } from "./Sx.ts"
import { touchArea } from "./touch.stylex.ts"
import {
	color,
	corner,
	density,
	elevation,
	font,
	leading,
	motion,
	space,
	stroke,
	state,
} from "./tokens.stylex.ts"

// Switch: turns a setting on or off at once, with no Save to press (use a Checkbox for a choice a form
// submits later). A real button with role="switch": Space and Enter flip it, Tab reaches it, and a
// name submits it with its form. The caller owns the value: pass `checked`, store what `onToggle`
// asks for.
//
//   Switch(h, { checked: model.digest, label: "Weekly digest", onToggle: (checked) => Msg.ToggledDigest({ checked }) })
//
// Inside a FormField (layout "inline-end" for a settings row), leave `label` out and pass `field`.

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
	track: {
		boxSizing: "border-box",
		position: "relative",
		display: "inline-flex",
		alignItems: "center",
		flexShrink: 0,
		margin: 0,
		padding: space.xxs,
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		// off: a hairline at control contrast around a quiet fill; on: the accent
		borderColor: {
			default: color.controlLine,
			":is([data-checked])": color.accent,
			':is([aria-invalid="true"]):not([data-checked])': color.danger,
		},
		borderRadius: corner.pill,
		backgroundColor: { default: color.selected, ":is([data-checked])": color.accent },
		cursor: { default: "pointer", ":disabled": "not-allowed", ":is([data-readonly])": "default" },
		"::after": {
			content: '""',
			position: "absolute",
			insetBlock: `min(-8px, ${touchArea.reach})`,
			insetInline: `min(-4px, ${touchArea.reach})`,
		},
		opacity: { default: 1, ":disabled": state.disabled },
		transitionProperty: "background-color, border-color, transform",
		transitionDuration: motion.base,
		transitionTimingFunction: motion.easeOut,
		transform: {
			default: null,
			":active:not(:disabled, [data-readonly])": `scale(${motion.press})`,
		},
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: stroke.focusGap,
	},
	md: { width: 34, height: 20 },
	sm: { width: 28, height: 16 },
	thumb: {
		display: "block",
		borderRadius: corner.pill,
		backgroundColor: { default: color.muted, ":is([data-checked])": color.accentFg },
		boxShadow: elevation.control,
		// the thumb moves across: on-screen movement, so it eases both ways and stays put with reduced motion
		transitionProperty: "translate, background-color, scale",
		transitionDuration: `${motion.move}, ${motion.base}, ${motion.move}`,
		transitionTimingFunction: `${motion.easeInOut}, ${motion.ease}, ${motion.easeInOut}`,
		scale: { default: 0.86, ":is([data-checked])": 1 },
	},
	// the thumb travels the track's inner width less its own
	thumbMd: {
		width: 14,
		height: 14,
		translate: { default: "0 0", ":is([data-checked])": "14px 0" },
	},
	thumbSm: {
		width: 10,
		height: 10,
		translate: { default: "0 0", ":is([data-checked])": "12px 0" },
	},
})

export interface SwitchOptions<M> {
	/** names the switch among others in the same view; needed for more than one */
	readonly key?: string
	/** Whether it's on. The caller keeps it and passes back what `onToggle` asks for. */
	readonly checked: boolean
	/** Can't be pressed or focused, and is skipped when its form submits. */
	readonly disabled?: boolean
	/** Shows the value and stays focusable, but a press doesn't change it: a setting only an admin can change. */
	readonly readOnly?: boolean
	/** Must be on before its form submits. */
	readonly required?: boolean
	/** the form field's name: an on switch submits its `value` under it */
	readonly name?: string
	/** What an on switch submits under `name`; `on` by default. */
	readonly value?: string
	/** The track's size; `md` by default. */
	readonly size?: "sm" | "md"
	/** the visible label beside the switch; leave it out inside a FormField */
	readonly label?: string
	/** the accessible name when there's no visible label */
	readonly ariaLabel?: string
	/** what a press asks for: the value to store and pass back as `checked` */
	readonly onToggle: (checked: boolean) => M
	/** a FormField's attributes: its label names the switch, its description and error describe it */
	readonly field?: FieldControlAttrs
	/** StyleX styles applied after the switch’s own. */
	readonly style?: Style
}

export const Switch = <M>(h: Html.H<M>, options: SwitchOptions<M>) => {
	const size = options.size ?? "md"
	return KitSwitch(h, {
		...(options.key === undefined ? {} : { key: options.key }),
		props: {
			checked: options.checked,
			disabled: options.disabled === true,
			readOnly: options.readOnly === true,
			required: options.required === true,
			...(options.name === undefined ? {} : { name: options.name }),
			...(options.value === undefined ? {} : { value: options.value }),
		},
		onToggle: ({ checked }) => options.onToggle(checked),
		view: (parts) => {
			const track = parts
				.root(h.button)
				.attrs({
					...options.field,
					"aria-label": options.ariaLabel,
					...sx(styles.track, styles[size], options.label === undefined && options.style),
				})
				.children(
					parts
						.thumb(h.span)
						.attrs(sx(styles.thumb, size === "md" ? styles.thumbMd : styles.thumbSm)),
				)
			return options.label === undefined
				? track
				: h.label
						.attrs(
							sx(
								styles.row,
								parts.disabled && styles.rowDisabled,
								options.readOnly && styles.rowReadOnly,
								options.style,
							),
						)
						.children(track, h.span.children(options.label))
		},
	})
}
