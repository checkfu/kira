import { Schema } from "effect"
import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { sx } from "./Sx.ts"
import { color, corner, elevation, font, motion, space } from "./tokens.stylex.ts"

// FormatBar: the small bar that floats over a message box while words in it are selected: bold,
// italic, strike, code, link and list. Each wraps the selection in the Markdown a message draws.
// `formatSelection` is the pure part, which the keys (Cmd+B, Cmd+I, Cmd+Shift+X) use too;
// `FormatBar` draws the buttons and says which was pressed, and the composer applies it.

export const Format = Schema.Literals(["bold", "italic", "strike", "code", "link", "list"])
export type Format = typeof Format.Type

export const FORMATS: ReadonlyArray<{
	readonly id: Format
	readonly label: string
	/** what the button shows */
	readonly face: string
	/** the key that does it with the selection, said as a screen reader says it */
	readonly keys?: string
}> = [
	{ id: "bold", label: "Bold", face: "B", keys: "Meta+B Control+B" },
	{ id: "italic", label: "Italic", face: "I", keys: "Meta+I Control+I" },
	{ id: "strike", label: "Strikethrough", face: "S", keys: "Meta+Shift+X Control+Shift+X" },
	{ id: "code", label: "Code", face: "<>" },
	{ id: "link", label: "Link", face: "↗" },
	{ id: "list", label: "List", face: "•" },
]

/** The format a key does with the selection, with Cmd or Ctrl held: B, I, and Shift+X. */
export const formatOfKey = (key: string, shift: boolean): Format | undefined => {
	const letter = key.toLowerCase()
	return letter === "b" && !shift
		? "bold"
		: letter === "i" && !shift
			? "italic"
			: letter === "x" && shift
				? "strike"
				: undefined
}

const MARKS = { bold: "**", italic: "_", strike: "~~", code: "`" } as const

export interface Formatted {
	readonly text: string
	/** the selection after it: the words that were selected, or what is left to type over */
	readonly from: number
	readonly to: number
}

const wrapped = (text: string, from: number, to: number, mark: string): Formatted => {
	const inside = text.slice(from, to)
	const before = text.slice(0, from)
	const after = text.slice(to)
	// the marks sit just outside the selection: take them off
	if (before.endsWith(mark) && after.startsWith(mark) && inside !== "") {
		const start = from - mark.length
		return {
			text: before.slice(0, start) + inside + after.slice(mark.length),
			from: start,
			to: start + inside.length,
		}
	}
	// the selection takes its marks with it: take them off
	if (
		inside.length >= mark.length * 2 &&
		inside.startsWith(mark) &&
		inside.endsWith(mark) &&
		inside !== mark.repeat(2)
	) {
		const bare = inside.slice(mark.length, inside.length - mark.length)
		return { text: before + bare + after, from, to: from + bare.length }
	}
	return {
		text: `${before}${mark}${inside}${mark}${after}`,
		from: from + mark.length,
		to: to + mark.length,
	}
}

const linked = (text: string, from: number, to: number): Formatted => {
	const words = text.slice(from, to) === "" ? "link" : text.slice(from, to)
	const made = `[${words}](url)`
	const at = from + words.length + 3
	return { text: text.slice(0, from) + made + text.slice(to), from: at, to: at + 3 }
}

const listed = (text: string, from: number, to: number): Formatted => {
	const start = text.lastIndexOf("\n", from - 1) + 1
	const found = text.indexOf("\n", to)
	const end = found === -1 ? text.length : found
	const lines = text.slice(start, end).split("\n")
	const all = lines.every((line) => line.startsWith("- "))
	const block = lines.map((line) => (all ? line.slice(2) : `- ${line}`)).join("\n")
	return {
		text: text.slice(0, start) + block + text.slice(end),
		from: start,
		to: start + block.length,
	}
}

/** The words after `kind` is applied to the selection `from`..`to`, and where the selection is then. */
export const formatSelection = (
	text: string,
	from: number,
	to: number,
	kind: Format,
): Formatted => {
	const start = Math.max(0, Math.min(from, to, text.length))
	const end = Math.min(text.length, Math.max(from, to))
	return kind === "link"
		? linked(text, start, end)
		: kind === "list"
			? listed(text, start, end)
			: wrapped(text, start, end, MARKS[kind])
}

const styles = stylex.create({
	bar: {
		position: "absolute",
		insetBlockEnd: "100%",
		insetInlineStart: 0,
		zIndex: 2,
		// over words set in transparent text that takes no presses: the bar takes its own
		pointerEvents: "auto",
		userSelect: "none",
		color: color.fg,
		display: "flex",
		gap: 2,
		padding: space.xs,
		marginBlockEnd: space.xs,
		borderRadius: corner.control,
		backgroundColor: color.overlay,
		boxShadow: elevation.menu,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
	},
	button: {
		display: "grid",
		placeItems: "center",
		minWidth: 28,
		height: 28,
		padding: 0,
		borderWidth: 0,
		borderRadius: corner.control,
		backgroundColor: { default: "transparent", ":hover": color.hover },
		color: color.fg,
		fontSize: font.sm,
		fontWeight: 600,
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
		transitionProperty: "background-color",
		transitionDuration: motion.fast,
	},
})

export interface FormatBarOptions<M> {
	/** the bar's accessible name */
	readonly label: string
	/** a button was pressed */
	readonly onPress: (kind: Format) => M
}

/** The bar: a toolbar with a button for each format. Place it in the box it hangs from, `position: relative`: over the words selected. */
export const FormatBar = <M>(h: Html.H<M>, options: FormatBarOptions<M>) =>
	h.div.attrs({ role: "toolbar", "aria-label": options.label, ...sx(styles.bar) }).children(
		...FORMATS.map((format) =>
			h.button
				.key(format.id)
				.attrs({
					type: "button",
					"aria-label": format.label,
					title: format.label,
					"aria-keyshortcuts": format.keys,
					...sx(styles.button),
				})
				.on("click", options.onPress(format.id))
				.children(format.face),
		),
	)
