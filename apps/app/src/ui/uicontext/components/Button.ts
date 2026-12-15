import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { sx } from "./Sx.ts"
import type { Style } from "./Sx.ts"
import { labelCell } from "./Truncated.ts"
import { buttonPrimary, buttonTone } from "./button.stylex.ts"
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
	tracking,
	weight,
	state,
} from "./tokens.stylex.ts"
import type { Emphasis, Size, Tone } from "./variants.ts"

// Button: a native <button>, so it's focusable, keyboard-operable and takes part in forms with no
// script. A view function: the caller adds `.on("click", ...)`, `.disabled(...)` and children.
//
//   Button(h, { tone: "accent" }).on("click", Msg.ClickedSave()).children("Save")

const styles = stylex.create({
	base: {
		display: "inline-flex",
		// a link styled as a button reads as one
		textDecoration: "none",
		alignItems: "center",
		justifyContent: "center",
		gap: space.sm,
		flexShrink: 0,
		// on a touch screen a short label or a lone icon still gets a whole target
		minInlineSize: { default: null, "@media (pointer: coarse)": density.control },
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: "transparent",
		borderRadius: corner.control,
		fontFamily: "inherit",
		fontWeight: weight.medium,
		lineHeight: leading.solid,
		whiteSpace: "nowrap",
		// never wider than its space: a label too long for it ends in "…" (labelCell)
		maxInlineSize: "100%",
		cursor: { default: "pointer", ":disabled": "not-allowed" },
		opacity: { default: 1, ":disabled": state.disabled },
		letterSpacing: tracking.title,
		// a press sinks it a little, so the button answers before the app does
		transitionProperty: "background-color, border-color, color, box-shadow, transform",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.easeOut,
		transform: { default: null, ":active:not(:disabled)": `scale(${motion.press})` },
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: stroke.focusGap,
	},
	// a finger needs 40px, whatever the size under a pointer
	sm: {
		height: {
			default: `calc(${density.control} - 4px)`,
			"@media (pointer: coarse)": density.control,
		},
		paddingInline: space.md,
		gap: space.xs,
		fontSize: font.sm,
	},
	md: { height: density.control, paddingInline: space.lg, fontSize: font.sm },
	lg: {
		height: { default: `calc(${density.control} + 8px)`, "@media (pointer: coarse)": 44 },
		paddingInline: space.xl,
		borderRadius: `calc(${corner.control} + 4px)`,
		fontSize: font.base,
	},
	iconOnly: { paddingInline: 0, aspectRatio: "1" },
	// emphasis × tone: the tone sets one custom property, the emphasis decides how it's used
	solid: {
		backgroundColor: {
			default: buttonTone.tone,
			":hover:not(:disabled)": {
				default: null,
				"@media (hover: hover) and (pointer: fine)": `color-mix(in srgb, ${buttonTone.tone} 88%, black)`,
			},
		},
		color: buttonTone.onTone,
	},
	soft: {
		backgroundColor: {
			default: `color-mix(in srgb, ${buttonTone.tone} 14%, ${color.panel})`,
			":hover:not(:disabled)": {
				default: null,
				"@media (hover: hover) and (pointer: fine)": `color-mix(in srgb, ${buttonTone.tone} 22%, ${color.panel})`,
			},
		},
		// on its own tint the tone needs a step toward the ink to stay readable (4.5:1)
		color: `color-mix(in srgb, ${buttonTone.toneText} 80%, ${color.fg})`,
	},
	outline: {
		backgroundColor: {
			default: "transparent",
			":hover:not(:disabled)": {
				default: null,
				"@media (hover: hover) and (pointer: fine)": color.hover,
			},
		},
		borderColor: `color-mix(in srgb, ${buttonTone.tone} 55%, ${color.lineStrong})`,
		color: buttonTone.toneText,
	},
	// a hairline and a soft drop on the panel, rather than a dark outline
	neutralOutline: {
		borderColor: color.lineStrong,
		backgroundColor: {
			default: color.panel,
			":hover:not(:disabled)": {
				default: null,
				"@media (hover: hover) and (pointer: fine)": color.hover,
			},
		},
		boxShadow: elevation.control,
	},
	ghost: {
		backgroundColor: {
			default: "transparent",
			":hover:not(:disabled)": {
				default: null,
				"@media (hover: hover) and (pointer: fine)": color.hover,
			},
		},
		color: buttonTone.toneText,
	},
})

const neutralTone = stylex.createTheme(buttonTone, {
	tone: color.fg,
	onTone: color.panel,
	toneText: color.fg,
})
const accentTone = stylex.createTheme(buttonTone, {
	tone: color.accent,
	onTone: color.accentFg,
	toneText: color.accent,
})
const dangerTone = stylex.createTheme(buttonTone, {
	tone: color.danger,
	onTone: color.accentFg,
	toneText: color.danger,
})
const warningTone = stylex.createTheme(buttonTone, {
	tone: color.warning,
	onTone: color.accentFg,
	toneText: color.warning,
})
const successTone = stylex.createTheme(buttonTone, {
	tone: color.success,
	onTone: color.accentFg,
	toneText: color.success,
})
const infoTone = stylex.createTheme(buttonTone, {
	tone: color.info,
	onTone: color.accentFg,
	toneText: color.info,
})

// the app's primary tone if it set one, or the accent where the button is drawn
const primary = stylex.create({
	tone: {
		[buttonTone.tone]: stylex.firstThatWorks(buttonPrimary.tone, color.accent),
		[buttonTone.onTone]: stylex.firstThatWorks(buttonPrimary.onTone, color.accentFg),
		[buttonTone.toneText]: stylex.firstThatWorks(buttonPrimary.toneText, color.accent),
	},
})

const tones = {
	neutral: neutralTone,
	accent: accentTone,
	danger: dangerTone,
	warning: warningTone,
	success: successTone,
	info: infoTone,
	primary: primary.tone,
}

/**
 * Primary actions in ink (text color on paper, paper on ink) instead of the accent: set it on the
 * app's root (`sx(inkPrimary)`) when color stands for status or identity. A subtree may set it too.
 */
export const inkPrimary = stylex.createTheme(buttonPrimary, {
	tone: color.fg,
	onTone: color.panel,
	toneText: color.fg,
})

export interface ButtonOptions {
	/** Height, padding and text size; `md` by default. */
	readonly size?: Size
	/** What it means, or `primary` for the main action, in the accent color unless the app sets `inkPrimary`; `neutral` by default. */
	readonly tone?: Tone | "primary"
	/** How loud it is: filled, tinted, outlined or bare. A neutral button is outlined and any other tone is solid by default. */
	readonly emphasis?: Emphasis
	/** A square button with only an icon; give it an `aria-label`. */
	readonly iconOnly?: boolean
	/** What pressing it does in a form: `submit` sends the form and `reset` clears it; `button` by default. */
	readonly type?: "button" | "submit" | "reset"
	/** StyleX styles applied after the button's own. */
	readonly style?: Style
}

/** The StyleX styles for a button, for an element that must look like one (a link, a menu trigger). */
export const buttonStyle = (options: ButtonOptions = {}): ReadonlyArray<Style> => {
	const tone = options.tone ?? "neutral"
	const emphasis = options.emphasis ?? (tone === "neutral" ? "outline" : "solid")
	return [
		styles.base,
		styles[options.size ?? "md"],
		tones[tone],
		styles[emphasis],
		emphasis === "outline" && tone === "neutral" && styles.neutralOutline,
		options.iconOnly && styles.iconOnly,
		options.style,
	]
}

export const Button = <M>(h: Html.H<M>, options: ButtonOptions = {}) =>
	labelCell(h.button.attrs({ type: options.type ?? "button", ...sx(...buttonStyle(options)) }))

/**
 * A native link with a button's look, for going somewhere rather than doing something; it opens in
 * a new tab like any link.
 *
 *   ButtonLink(h, "/settings", { emphasis: "ghost" }).children("Settings")
 */
export const ButtonLink = <M>(
	h: Html.H<M>,
	href: string,
	options: Omit<ButtonOptions, "type"> = {},
) => labelCell(h.a.attrs({ href, ...sx(...buttonStyle(options)) }))

const labelStyles = stylex.create({
	// both labels share one cell, so the button is as wide as the wider of the two
	stack: {
		display: "inline-grid",
		gridTemplateColumns: "minmax(0, max-content)",
		minInlineSize: 0,
		// what is around it counts its whole width. SEEN at 390: a page's header took the button for
		// narrower than it was, and the menu beside it lay over the page's name
		inlineSize: "max-content",
	},
	label: {
		gridRow: "1",
		gridColumn: "1",
		textAlign: "center",
		overflow: "hidden",
		textOverflow: "ellipsis",
	},
	hidden: { visibility: "hidden" },
})

/**
 * A label that changes while the button works, such as Save and Saving…: the button keeps the width
 * of the wider one, so it doesn't jump under the pointer and the buttons beside it stay put. The
 * hidden label isn't read out; it is still in the button's text, so find the button by its role and name.
 *
 *   Button(h, { tone: "primary" }).disabled(saving).children(ButtonLabel(h, saving, "Save", "Saving…"))
 */
export const ButtonLabel = <M>(
	h: Pick<Html.H<M>, "span">,
	busy: boolean,
	label: string,
	busyLabel: string,
) =>
	h.span.attrs(sx(labelStyles.stack)).children(
		h.span
			.attrs({
				"aria-hidden": busy ? "true" : undefined,
				...sx(labelStyles.label, busy && labelStyles.hidden),
			})
			.children(label),
		h.span
			.attrs({
				"aria-hidden": busy ? undefined : "true",
				...sx(labelStyles.label, !busy && labelStyles.hidden),
			})
			.children(busyLabel),
	)
