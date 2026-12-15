import type { Html } from "effect/ui/html"
import type { View } from "effect/ui"
import * as stylex from "@stylexjs/stylex"
import type { IconName } from "./icons/paths.ts"
import { iconPaths } from "./icons/paths.ts"
import { sx } from "./Sx.ts"
import type { Style } from "./Sx.ts"
import { color, font, space } from "./tokens.stylex.ts"

// What stands around a record's title, drawn one way wherever the record is: in a list, on a board's
// card, in the inbox, in a search and among its parent's records. Both are small and dim, so the
// title leads. A view that draws its own instead is how two views of one record come to differ.

const styles = stylex.create({
	key: {
		flexShrink: 0,
		color: color.muted,
		fontSize: font.meta,
		fontWeight: 400,
		// digits of one width, so the keys down a list line up
		fontVariantNumeric: "tabular-nums",
		whiteSpace: "nowrap",
	},
	value: {
		display: "inline-flex",
		alignItems: "center",
		gap: space.xs,
		minWidth: 0,
		color: color.muted,
		fontSize: font.meta,
		fontWeight: 400,
		whiteSpace: "nowrap",
	},
	danger: { color: color.danger },
	icon: { flexShrink: 0, width: 13, height: 13 },
})

/**
 * A record's key: "KIR-12". `style` places it, and never changes how it looks; `key` names it among
 * its siblings in a row that moves its parts.
 */
export const RecordKey = <M>(h: Html.H<M>, words: string, style?: Style, key?: string) =>
	(key === undefined ? h.span : h.span.key(key)).attrs(sx(styles.key, style)).children(words)

// how wide a character of a key is, beside a digit: capitals differ, digits are all one width
const widthOf = (character: string) =>
	/\d/u.test(character) ? 1 : /[MW]/u.test(character) ? 1.6 : /[-IJ]/u.test(character) ? 0.8 : 1.2

/** The width that holds the widest of these keys, so what follows them lines up from row to row. */
export const recordKeyWidth = (keys: ReadonlyArray<string>) =>
	`${Math.ceil(Math.max(0, ...keys.map((key) => Array.from(key).reduce((sum, each) => sum + widthOf(each), 0))))}ch`

/** A value with a mark before it, both in the value's colour: a clock and "3h left", red once late. */
export const MarkedValue = <M>(
	h: Html.H<M>,
	options: {
		readonly icon: IconName
		readonly tone?: "quiet" | "danger" | undefined
		/** what it is in full, said on hover */
		readonly note?: string | undefined
	},
	...value: View.Children<M, never>
) =>
	h.span
		.attrs({ title: options.note, ...sx(styles.value, options.tone === "danger" && styles.danger) })
		.children(
			h.svg
				.attrs({
					viewBox: "0 0 24 24",
					fill: "none",
					stroke: "currentColor",
					"stroke-width": "1.8",
					"stroke-linecap": "round",
					"stroke-linejoin": "round",
					"aria-hidden": "true",
					...sx(styles.icon),
				})
				.children(h.path.attr("d", iconPaths[options.icon])),
			...value,
		)
