import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { sx } from "./Sx.ts"
import type { Style } from "./Sx.ts"
import { color, corner, density, font, motion, space, stroke, weight } from "./tokens.stylex.ts"
import { FieldMessage } from "./FieldMessage.ts"
import { touch } from "./Touch.ts"
import { labels } from "./Locale.ts"
import { formControlsLabels } from "./locale/en/formControls.ts"

const { t } = labels(formControlsLabels)

// A native select draws its own arrow; hide it and draw a small chevron with two gradient strokes in
// the muted ink, so it follows the theme and color scheme, with room on the right so the value never
// runs under it.
const chevron = `linear-gradient(45deg, transparent calc(50% - .75px), ${color.muted} calc(50% - .75px), ${color.muted} calc(50% + .75px), transparent calc(50% + .75px)),
	linear-gradient(-45deg, transparent calc(50% - .75px), ${color.muted} calc(50% - .75px), ${color.muted} calc(50% + .75px), transparent calc(50% + .75px))`

// a browser-filled field's tint, covered by the field's own fill
const autofilled = `inset 0 0 0 100vmax ${color.panel}`

// the hover hairline: a step from the resting one toward the text color
/**
 * A field's line at rest: quiet, a step above the lines that divide a page, so a column of fields
 * reads as its values and not as a stack of boxes. Hover brings the full control line, focus the ring.
 */
const fieldLine = `color-mix(in srgb, ${color.controlLine} 35%, ${color.line})`
const controlHover = color.controlLine

const styles = stylex.create({
	field: { display: "grid", gap: space.sm, minInlineSize: 0 },
	// a checkbox or a switch beside its label: the control in one column, the text in the other
	inline: {
		gridTemplateColumns: "auto minmax(0, 1fr)",
		columnGap: space.md,
		rowGap: space.xxs,
		alignItems: "center",
	},
	inlineEnd: { gridTemplateColumns: "minmax(0, 1fr) auto", columnGap: space.xl },
	inlineControl: {
		gridColumn: "1",
		gridRow: "1",
		display: "flex",
		alignItems: "center",
		minBlockSize: 20,
	},
	inlineEndControl: { gridColumn: "2" },
	inlineText: { gridColumn: "2" },
	inlineEndText: { gridColumn: "1" },
	label: { fontWeight: weight.medium, fontSize: font.sm, color: color.fg },
	// the label and a hint at the end of its line, such as a count of characters
	// on a narrow screen the hint drops under the label rather than past the field's edge
	labelRow: {
		display: "flex",
		flexWrap: "wrap",
		alignItems: "baseline",
		justifyContent: "space-between",
		columnGap: space.md,
		rowGap: space.xxs,
		minInlineSize: 0,
	},
	hint: {
		flexShrink: 0,
		maxInlineSize: "100%",
		fontSize: font.xs,
		color: color.muted,
		fontVariantNumeric: "tabular-nums",
	},
	hintOver: { color: color.danger },
	mark: { marginInlineStart: space.xxs, color: color.danger, fontWeight: weight.medium },
	optional: { marginInlineStart: space.xs, color: color.muted, fontWeight: weight.regular },
	inlineLabel: {
		gridRow: "1",
		fontWeight: weight.regular,
		fontSize: font.base,
		lineHeight: 1.4,
		cursor: "pointer",
	},
	description: { margin: 0, color: color.muted, fontSize: font.sm, overflowWrap: "anywhere" },
	// inside InputAddons or InputGroup (marked `data-control-frame` with StyleX's default marker) the
	// group draws the frame and focus ring, so the field drops its own and fills the group
	control: {
		boxSizing: "border-box",
		flexGrow: { default: null, [stylex.when.ancestor("[data-control-frame]")]: 1 },
		alignSelf: { default: null, [stylex.when.ancestor("[data-control-frame]")]: "stretch" },
		blockSize: { default: null, [stylex.when.ancestor("[data-control-frame]")]: "auto" },
		marginBlock: {
			default: null,
			[stylex.when.ancestor("[data-control-frame]")]: `calc(-1 * ${stroke.control})`,
		},
		inlineSize: "100%",
		minInlineSize: 0,
		// a finger needs a taller target than a pointer
		minBlockSize: { default: density.field, [stylex.when.ancestor("[data-control-frame]")]: 0 },
		borderWidth: { default: stroke.control, [stylex.when.ancestor("[data-control-frame]")]: 0 },
		borderStyle: "solid",
		// at rest the line is quiet; hover brings the control line and focus the ring; an error stays red through
		// both; read-only and disabled fields drop to a quiet hairline
		borderColor: {
			default: fieldLine,
			':hover:not(:focus-visible, :disabled, [readonly], [aria-invalid="true"])': {
				default: null,
				"@media (hover: hover) and (pointer: fine)": controlHover,
			},
			":focus-visible": color.focusRing,
			":is(:disabled, [readonly]):not(:focus-visible)": color.lineStrong,
			':is([aria-invalid="true"])': color.danger,
		},
		borderRadius: { default: corner.control, [stylex.when.ancestor("[data-control-frame]")]: 0 },
		// read-only and disabled fields sit on a recessed fill, so they don't read as fields to type in
		backgroundColor: {
			default: color.panel,
			":is(:disabled, [readonly])": {
				default: color.raised,
				[stylex.when.ancestor("[data-control-frame]")]: "transparent",
			},
			[stylex.when.ancestor("[data-control-frame]")]: "transparent",
		},
		color: { default: color.fg, ":disabled": color.muted },
		fontFamily: "inherit",
		fontSize: { default: font.base, "@media (pointer: coarse)": "1rem" },
		lineHeight: 1.5,
		paddingBlock: space.xs,
		paddingInline: { default: space.lg, [stylex.when.ancestor("[data-control-frame]")]: space.md },
		// focus is the shared ring, on the field's border; an error draws it in red
		outline: {
			default: "none",
			":focus-visible": {
				default: `${stroke.focus} solid ${color.focusRing}`,
				[stylex.when.ancestor("[data-control-frame]")]: "none",
			},
			':is([aria-invalid="true"]):focus-visible': {
				default: `${stroke.focus} solid ${color.danger}`,
				[stylex.when.ancestor("[data-control-frame]")]: "none",
			},
		},
		outlineOffset: 0,
		// a value the browser filled in keeps the field's own colors, not the browser's tint: a fill drawn
		// inside the field covers the tint, which nothing else can override
		boxShadow: { default: "none", ":autofill": autofilled },
		WebkitTextFillColor: { default: null, ":autofill": color.fg },
		transitionProperty: "border-color, background-color",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.ease,
		appearance: { default: null, ":is(select)": "none" },
		backgroundImage: { default: null, ":is(select)": chevron },
		backgroundRepeat: "no-repeat",
		backgroundPosition: {
			default: "right 16px center, right 12px center",
			":dir(rtl)": "left 12px center, left 16px center",
		},
		backgroundSize: "4px 4px",
		paddingInlineEnd: { default: null, ":is(select)": 32 },
		cursor: { default: null, ":is(select)": "pointer", ":disabled": "not-allowed" },
		"::placeholder": { color: color.faint },
	},
	// a box of several lines keeps its room and its rows at every size: a small one's text is not
	// held to one control's height
	textarea: {
		minBlockSize: 80,
		blockSize: "auto",
		paddingBlock: space.sm,
		resize: "vertical",
	},
	// a dense control for toolbars, rows and side panels: a control's height, no taller
	small: { minBlockSize: density.control, blockSize: density.control, paddingBlock: 0 },
	// a label above its own control: a click on the text focuses the control
	wrapLabel: {
		display: "flex",
		flexDirection: "column",
		gap: space.sm,
		fontSize: font.sm,
		color: color.muted,
	},
	// a field with no frame of its own, inside something that draws one
	bare: {
		flexGrow: 1,
		height: 28,
		borderWidth: 0,
		padding: 0,
		backgroundColor: "transparent",
		color: color.fg,
		fontFamily: "inherit",
		fontSize: { default: font.base, "@media (pointer: coarse)": "1rem" },
		outline: { default: null, ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: stroke.focusGap,
		"::placeholder": { color: color.faint },
	},
	plainError: { margin: 0, fontSize: font.sm, color: color.danger },
	plainHint: { fontSize: font.sm, color: color.faint },
	// an input with fixed text at its start or end ("app.example.com/", "USD"): the frame is the
	// group's, so the text sits inside the field and the focus ring goes around both
	// its height and border are touch.fieldFrame's; the input inside stretches to fill it
	group: {
		display: "flex",
		alignItems: "stretch",
		inlineSize: "100%",
		minInlineSize: 0,
		borderColor: {
			default: fieldLine,
			":has(:focus-visible)": color.focusRing,
			":has([aria-invalid='true'])": color.danger,
		},
		borderRadius: `calc(${corner.card} - 4px)`,
		backgroundColor: color.panel,
		overflow: "hidden",
		transitionProperty: "border-color",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.ease,
		outline: {
			default: "none",
			":has(:focus-visible)": `${stroke.focus} solid ${color.focusRing}`,
			":has([aria-invalid='true']):has(:focus-visible)": `${stroke.focus} solid ${color.danger}`,
		},
		outlineOffset: 0,
	},
	inGroup: {
		flexGrow: 1,
		borderWidth: 0,
		borderRadius: 0,
		boxShadow: "none",
		backgroundColor: "transparent",
		borderColor: "transparent",
		outline: "none",
	},
	addon: {
		display: "flex",
		alignItems: "center",
		flexShrink: 0,
		paddingInline: space.md,
		color: color.muted,
		fontSize: font.sm,
		whiteSpace: "nowrap",
		userSelect: "none",
		backgroundColor: color.raised,
	},
	addonStart: {
		borderInlineEndWidth: stroke.control,
		borderInlineEndStyle: "solid",
		borderInlineEndColor: color.line,
	},
	addonEnd: {
		borderInlineStartWidth: stroke.control,
		borderInlineStartStyle: "solid",
		borderInlineStartColor: color.line,
	},
	// a quiet caption or unit: in the field's own fill, the input's text running on beside it
	addonQuiet: { backgroundColor: "transparent", fontSize: "inherit" },
	quietStart: { paddingInlineStart: space.md, paddingInlineEnd: 0 },
	quietEnd: { paddingInlineStart: 0, paddingInlineEnd: space.md },
})

export interface ControlOptions {
	/** Marks the value as wrong: a red border, and `aria-invalid` for assistive technology. */
	readonly invalid?: boolean
	/** `sm` for toolbars, table rows and side panels, a control's height; `md` for forms; `md` by default. */
	readonly size?: "sm" | "md"
	/** StyleX styles applied after the control's own. */
	readonly style?: Style
}

const controlAttrs = ({ invalid, size, style }: ControlOptions, variant?: Style) => ({
	...sx(styles.control, size === "sm" && styles.small, variant, style),
	"aria-invalid": invalid === true ? ("true" as const) : undefined,
})

/**
 * Styles for native controls you lay out yourself, the same as Input's: `sx(field.input)` on an
 * input, select or textarea; `field.label` on a `<label>` that wraps its text and control;
 * `field.bare` for a field inside something that draws the frame; `field.error` and `field.hint` for
 * the lines under it. For a label, a description and an error wired to the control, use FormField.
 */
export const field = {
	input: [styles.control, styles.small],
	label: styles.wrapLabel,
	bare: styles.bare,
	error: styles.plainError,
	hint: styles.plainHint,
} as const

export const Input = <M>(h: Pick<Html.H<M>, "input">, options: ControlOptions = {}) =>
	h.input.attrs(controlAttrs(options))

export const Select = <M>(h: Pick<Html.H<M>, "select">, options: ControlOptions = {}) =>
	h.select.attrs(controlAttrs(options))

export const Textarea = <M>(h: Pick<Html.H<M>, "textarea">, options: ControlOptions = {}) =>
	h.textarea.attrs(controlAttrs(options, styles.textarea))

/**
 * An input with fixed text before or after it, inside one frame: a URL's domain, a currency, a unit.
 * The text is hidden from screen readers; say it in the label or description when it matters.
 *
 *   InputGroup(h, { start: "app.example.com/" }, Input(h, { invalid }).attrs(attrs).value(slug))
 */
export const InputGroup = <M, C extends View.Input<M, unknown>>(
	h: Pick<Html.H<M>, "div" | "span">,
	options: {
		/** fixed text before the input: "https://", or a caption that does something, such as a drag handle */
		readonly start?: View.Input<M, never>
		/** fixed text after it: "kg" */
		readonly end?: View.Input<M, never>
		/**
		 * the fixed text sits on the field's own line, muted, with no rule or fill between: a short
		 * caption ("W") and a unit ("px") in a dense panel, where the field's name is its `aria-label`
		 */
		readonly quiet?: boolean
		/** StyleX styles applied after the group's own */
		readonly style?: Style
	},
	input: C,
) =>
	h.div
		.attrs({
			"data-control-frame": "",
			...sx(touch.fieldFrame, styles.group, stylex.defaultMarker(), options.style),
		})
		.children(
			options.start === undefined
				? null
				: h.span
						.attrs({
							"aria-hidden": "true",
							...sx(
								styles.addon,
								options.quiet === true ? [styles.addonQuiet, styles.quietStart] : styles.addonStart,
							),
						})
						.children(options.start),
			input,
			options.end === undefined
				? null
				: h.span
						.attrs({
							"aria-hidden": "true",
							...sx(
								styles.addon,
								options.quiet === true ? [styles.addonQuiet, styles.quietEnd] : styles.addonEnd,
							),
						})
						.children(options.end),
		)

/** @deprecated An input inside InputGroup drops its frame on its own. */
export const inGroup = styles.inGroup

export interface FieldOptions {
	/** The control's id. The label, description and error take ids made from it. */
	readonly id: string
	/** The label's text, which names the control. */
	readonly label: string
	/** A hint under the control, read out with it. */
	readonly description?: string
	/** What's wrong with the value. Shown under the control, announced, and marks the control invalid. */
	readonly error?: string
	/** A short note at the end of the label's line: a count such as "12/48", or "Max 5 MB". */
	readonly hint?: string
	/** The hint warns, as a count past its limit does. */
	readonly hintOver?: boolean
	/** An empty value is an error: a mark after the label, and `aria-required` on the control. */
	readonly required?: boolean
	/** May stay empty, said after the label: for a form where most fields are required. */
	readonly optional?: boolean
	/** Where an async check stands, in the error's place while there's no error: "Checking…", "acme is available". */
	readonly status?: { readonly tone: "pending" | "success"; readonly text: string }
	/**
	 * Keeps a line under the control for the error while there's none, so an error shown on blur
	 * doesn't push what's below (a Save someone is pressing) out from under the pointer. On by
	 * default for a required stacked field; turn it on for one with other checks, such as an email.
	 */
	readonly reserveError?: boolean
	/**
	 * where the label sits: above the control (text fields, selects, a radio group), or beside it, with
	 * the control first (a checkbox) or last (a switch in a settings row); `stacked` by default
	 */
	readonly layout?: "stacked" | "inline" | "inline-end"
	/**
	 * the control is a group of controls (a radio group, a segmented control): a group can't be the
	 * target of a `<label for>`, so the label names it through `aria-labelledby` instead
	 */
	readonly group?: boolean
	/** StyleX styles for the label: a row field's label that hides behind column headings. */
	readonly labelStyle?: Style
	/** StyleX styles for the field's wrapper. */
	readonly style?: Style
}

/** What a field hands its control: spread it on a native control, or pass it as a control's `field`. */
export type FieldControlAttrs = {
	readonly id: string
	readonly "aria-describedby": string | undefined
	readonly "aria-invalid": "true" | undefined
	readonly "aria-required"?: "true" | undefined
	/** set for a group, which its label names by id */
	readonly "aria-labelledby"?: string | undefined
}

/**
 * A label, an optional description and an error around one control, wired together: the label names
 * the control, and the description and the error describe it. Spread the attributes it hands over on
 * a native input, select or textarea, or pass them as the `field` of a Checkbox, Switch, Radio Group
 * or Segmented Control.
 *
 *   FormField(h, { id: "email", label: "Email" }, (attrs) => Input(h).attrs(attrs))
 *   FormField(h, { id: "digest", label: "Weekly digest", layout: "inline-end" }, (field) =>
 *     Switch(h, { checked: model.digest, onToggle: (checked) => Msg.ToggledDigest({ checked }), field }))
 *   FormField(h, { id: "plan", label: "Plan", group: true }, (field) =>
 *     RadioGroup(h, { id: "plan", value: model.plan, options, onChange: (value) => Msg.PickedPlan({ value }), field }))
 */
export const FormField = <M, C extends View.Input<M, unknown>>(
	h: Pick<Html.H<M>, "div" | "label" | "p" | "span" | "svg" | "path" | "circle">,
	options: FieldOptions,
	control: (attrs: FieldControlAttrs) => C,
) => {
	const {
		id,
		label,
		description,
		error,
		hint,
		hintOver = false,
		required = false,
		optional = false,
		status,
		layout = "stacked",
		group = false,
		style,
	} = options
	const reserve = layout === "stacked" && (options.reserveError ?? required)
	const descriptionId = description ? `${id}-description` : undefined
	const errorId = error ? `${id}-error` : undefined
	const tone = errorId !== undefined ? "error" : status?.tone
	const describedBy = [descriptionId, tone === undefined ? undefined : `${id}-error`]
		.filter(Boolean)
		.join(" ")
	const labelId = `${id}-label`
	const inline = layout !== "stacked"
	const end = layout === "inline-end"
	const text = inline && (end ? styles.inlineEndText : styles.inlineText)
	const labelStyle = sx(styles.label, inline && styles.inlineLabel, text, options.labelStyle)
	const rendered = control({
		id,
		"aria-describedby": describedBy || undefined,
		"aria-invalid": errorId === undefined ? undefined : "true",
		...(required ? { "aria-required": "true" as const } : {}),
		...(group ? { "aria-labelledby": labelId } : {}),
	})
	const marks = [
		// the control tells a screen reader it's required; the mark is for the eye
		required ? h.span.attrs({ "aria-hidden": "true", ...sx(styles.mark) }).children("*") : null,
		optional ? h.span.attrs(sx(styles.optional)).children(t(h, "formControls.optional")) : null,
	]
	const labelElement = group
		? h.div.attrs({ id: labelId, ...labelStyle }).children(label, marks)
		: h.label.attrs({ for: id, id: labelId, ...labelStyle }).children(label, marks)
	return h.div
		.attrs(sx(styles.field, inline && styles.inline, end && styles.inlineEnd, style))
		.children(
			hint === undefined || inline
				? labelElement
				: h.div
						.attrs(sx(styles.labelRow))
						.children(
							labelElement,
							h.span.attrs(sx(styles.hint, hintOver && styles.hintOver)).children(hint),
						),
			inline
				? h.div.attrs(sx(styles.inlineControl, end && styles.inlineEndControl)).children(rendered)
				: rendered,
			descriptionId === undefined
				? null
				: h.p.attrs({ id: descriptionId, ...sx(styles.description, text) }).children(description),
			// one live line under the control: the error, or while there's none, where a check stands
			FieldMessage(h, {
				id: `${id}-error`,
				text: error || status?.text,
				tone: tone ?? "error",
				reserve,
				style: text || undefined,
			}),
		)
}
