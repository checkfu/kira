import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { sx, visuallyHidden } from "./Sx.ts"
import type { Style } from "./Sx.ts"
import { color, corner, font, leading, space, stroke, weight, family } from "./tokens.stylex.ts"

// Kbd: a keyboard key, or a combination such as ⌘K, as small keycaps beside a label, in a menu or
// in a tooltip. A combination is a <kbd> of <kbd>s, as HTML defines it. The caps show symbols and
// screen readers hear words ("Command K"), so a symbol is never the only thing read out.
//
//   Kbd(h, "mod+k")            ⌘ K on a Mac, Ctrl K elsewhere
//   Kbd(h, "⌘⇧P")              ⌘ ⇧ P
//   Kbd(h, ["Shift", "Enter"]) ⇧ ↵
//
// Write keys joined by "+", as one string of symbols, or as a list. "mod" is ⌘ on a Mac and Ctrl
// elsewhere: pass `mac` from `isMac()` once the page runs in a browser (it's true by default, so a
// page rendered on the server matches the first paint).

/** One key: what its cap shows, and what a screen reader says. */
export interface Key {
	readonly cap: string
	readonly spoken: string
}

const MODIFIER_SYMBOLS = new Set(["⌘", "⇧", "⌥", "⌃"])

/** A named key's caps and spoken names, by its name in lower case. */
interface NamedKeys {
	readonly [name: string]: readonly [string, string, string, string]
}

// name (lower case) → [cap on a Mac, cap elsewhere, spoken on a Mac, spoken elsewhere]
const NAMED: NamedKeys = {
	mod: ["⌘", "Ctrl", "Command", "Control"],
	cmd: ["⌘", "⌘", "Command", "Command"],
	command: ["⌘", "⌘", "Command", "Command"],
	meta: ["⌘", "Win", "Command", "Windows"],
	"⌘": ["⌘", "⌘", "Command", "Command"],
	ctrl: ["⌃", "Ctrl", "Control", "Control"],
	control: ["⌃", "Ctrl", "Control", "Control"],
	"⌃": ["⌃", "⌃", "Control", "Control"],
	shift: ["⇧", "Shift", "Shift", "Shift"],
	"⇧": ["⇧", "⇧", "Shift", "Shift"],
	alt: ["⌥", "Alt", "Option", "Alt"],
	option: ["⌥", "Alt", "Option", "Alt"],
	opt: ["⌥", "Alt", "Option", "Alt"],
	"⌥": ["⌥", "⌥", "Option", "Option"],
	enter: ["↵", "Enter", "Return", "Enter"],
	return: ["↵", "Enter", "Return", "Enter"],
	"↵": ["↵", "↵", "Return", "Return"],
	escape: ["Esc", "Esc", "Escape", "Escape"],
	esc: ["Esc", "Esc", "Escape", "Escape"],
	tab: ["Tab", "Tab", "Tab", "Tab"],
	pageup: ["PgUp", "PgUp", "Page up", "Page up"],
	pagedown: ["PgDn", "PgDn", "Page down", "Page down"],
	space: ["Space", "Space", "Space", "Space"],
	backspace: ["⌫", "Backspace", "Delete", "Backspace"],
	delete: ["⌦", "Del", "Forward delete", "Delete"],
	up: ["↑", "↑", "Up arrow", "Up arrow"],
	arrowup: ["↑", "↑", "Up arrow", "Up arrow"],
	"↑": ["↑", "↑", "Up arrow", "Up arrow"],
	down: ["↓", "↓", "Down arrow", "Down arrow"],
	arrowdown: ["↓", "↓", "Down arrow", "Down arrow"],
	"↓": ["↓", "↓", "Down arrow", "Down arrow"],
	left: ["←", "←", "Left arrow", "Left arrow"],
	arrowleft: ["←", "←", "Left arrow", "Left arrow"],
	"←": ["←", "←", "Left arrow", "Left arrow"],
	right: ["→", "→", "Right arrow", "Right arrow"],
	arrowright: ["→", "→", "Right arrow", "Right arrow"],
	"→": ["→", "→", "Right arrow", "Right arrow"],
}

/** Splits a combination into its keys: "mod+k", "Shift + Enter", "⌘⇧P", or a list as it is. */
export const splitKeys = (keys: string | ReadonlyArray<string>): ReadonlyArray<string> => {
	if (typeof keys !== "string") {
		return keys.map((key) => key.trim()).filter((key) => key !== "")
	}
	const text = keys.trim()
	// "+" alone is the plus key; "mod++" is mod and plus
	if (text.length > 1 && text.includes("+")) {
		const parts = text.split("+").map((part) => part.trim())
		const out: Array<string> = []
		for (const [index, part] of parts.entries()) {
			if (part !== "") {
				out.push(part)
			} else if (index === parts.length - 1 && parts[index - 1] === "") {
				out.push("+")
			}
		}
		return out
	}
	// a run of modifier symbols, then the key: "⌘⇧P" → ⌘ ⇧ P
	const chars = Array.from(text)
	const modifiers: Array<string> = []
	for (
		let first = chars[0];
		chars.length > 1 && first !== undefined && MODIFIER_SYMBOLS.has(first);
		first = chars[0]
	) {
		modifiers.push(first)
		chars.shift()
	}
	return chars.length === 0 ? modifiers : [...modifiers, chars.join("")]
}

/** What each key's cap shows and what a screen reader says, for a Mac or another platform. */
export const keysOf = (
	keys: string | ReadonlyArray<string>,
	options: { readonly mac?: boolean } = {},
): ReadonlyArray<Key> => {
	const mac = options.mac ?? true
	return splitKeys(keys).map((key) => {
		const named = NAMED[key.toLowerCase()]
		if (named !== undefined) {
			return { cap: mac ? named[0] : named[1], spoken: mac ? named[2] : named[3] }
		}
		const cap = key.length === 1 ? key.toUpperCase() : key.charAt(0).toUpperCase() + key.slice(1)
		return { cap, spoken: key === "+" ? "Plus" : cap }
	})
}

/** The combination as one line of text, for a title or a menu's shortcut column: "⌘K", "Ctrl+K". */
export const formatKeys = (
	keys: string | ReadonlyArray<string>,
	options: { readonly mac?: boolean } = {},
) => {
	const caps = keysOf(keys, options).map((key) => key.cap)
	return (options.mac ?? true) ? caps.join("") : caps.join("+")
}

/** The combination in words, as a screen reader should say it: "Command K". */
export const spokenKeys = (
	keys: string | ReadonlyArray<string>,
	options: { readonly mac?: boolean } = {},
) =>
	keysOf(keys, options)
		.map((key) => key.spoken)
		.join(" ")

/** Whether the page runs on a Mac (or an iPad), for `mac`. False on the server. */
export const isMac = () =>
	typeof navigator !== "undefined" &&
	/Mac|iPhone|iPad|iPod/u.test(navigator.platform || navigator.userAgent)

const styles = stylex.create({
	combo: {
		display: "inline-flex",
		alignItems: "center",
		gap: space.xxs,
		verticalAlign: "middle",
		fontFamily: family.sans,
		fontStyle: "normal",
	},
	cap: {
		boxSizing: "border-box",
		display: "inline-flex",
		alignItems: "center",
		justifyContent: "center",
		paddingInline: space.xs,
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: color.lineStrong,
		borderRadius: `calc(${corner.tag} - 2px)`,
		backgroundColor: color.raised,
		// a hairline lip at the bottom, so the cap reads as a key
		boxShadow: `inset 0 -1px 0 ${color.lineStrong}`,
		color: color.muted,
		fontFamily: "inherit",
		fontWeight: weight.medium,
		lineHeight: leading.solid,
		whiteSpace: "nowrap",
		fontVariantNumeric: "tabular-nums",
	},
	md: { minWidth: 20, height: 20, fontSize: font.xs },
	// on a filled surface (inside a solid button): the ink of what it sits on, a faint outline
	inherit: {
		borderColor: "color-mix(in srgb, currentColor 30%, transparent)",
		backgroundColor: "transparent",
		boxShadow: "none",
		color: "inherit",
	},
	sm: { minWidth: 16, height: 16, paddingInline: 3, fontSize: font.xxs },
	// no box of its own; gone on a touch screen with no keyboard to press
	hint: { display: { default: "contents", "@media (hover: none) and (pointer: coarse)": "none" } },
})

export interface KbdOptions {
	/** The keycap's size; `md` by default. */
	readonly size?: "sm" | "md"
	/** "inherit" takes the color of what it sits on, for a keycap inside a button */
	readonly tone?: "default" | "inherit"
	/** ⌘ ⌥ ⇧ on a Mac, Ctrl Alt Shift elsewhere; true by default */
	readonly mac?: boolean
	/** StyleX styles applied after the keycap’s own. */
	readonly style?: Style
}

export const Kbd = <M>(
	h: Html.H<M>,
	keys: string | ReadonlyArray<string>,
	options: KbdOptions = {},
) => {
	const caps = keysOf(keys, options)
	const size = options.size ?? "md"
	// a key combination reads left to right in every language
	return h.kbd.attrs({ dir: "ltr", ...sx(styles.combo, options.style) }).children(
		h.span.attrs(sx(visuallyHidden)).children(caps.map((key) => key.spoken).join(" ")),
		...caps.map((key, index) =>
			h.kbd
				.key(`${index}`)
				.attrs({
					"aria-hidden": "true",
					...sx(styles.cap, styles[size], options.tone === "inherit" && styles.inherit),
				})
				.children(key.cap),
		),
	)
}

/**
 * Around a key hint ("⌘↵ to post", ⌘K on a search button): it shows where there's a keyboard and
 * hides on a touch-only screen. It adds no box, so the hint lays out as if it weren't there.
 *
 *   KeyHint(h).children(Kbd(h, "mod+enter", { size: "sm" }), " to post")
 */
export const KeyHint = <M>(h: Html.H<M>) =>
	h.span.attrs({ "data-key-hint": "", ...sx(styles.hint) })
