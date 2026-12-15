import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { iconStroke } from "./IconStroke.ts"
import { spinning } from "./Loop.ts"
import { sx, visuallyHidden } from "./Sx.ts"
import type { Style } from "./Sx.ts"
import { color, font, space } from "./tokens.stylex.ts"

// The live line under a field: its error, or while there's none, where a check stands. FormField,
// Date Picker, Time Picker and the segmented fields share it, so every field in a form reads the same.

const styles = stylex.create({
	error: {
		display: "flex",
		alignItems: "flex-start",
		gap: space.xs,
		margin: 0,
		color: color.danger,
		fontSize: font.sm,
		overflowWrap: "anywhere",
	},
	status: {
		display: "flex",
		alignItems: "center",
		gap: space.xs,
		margin: 0,
		color: color.muted,
		fontSize: font.sm,
		overflowWrap: "anywhere",
	},
	success: { color: color.success },
	// the error's line, held open while there's no error, so the first error doesn't move what's below
	// a line of its text, or the 14px icon nudged 2px down where that is taller
	reserved: { margin: 0, fontSize: font.sm, minBlockSize: "max(1lh, 16px)" },
	icon: { flexShrink: 0 },
	errorIcon: { marginBlockStart: space.xxs },
})

export type FieldTone = "error" | "pending" | "success"

export interface FieldMessageOptions {
	/** the line's id, which the control's `aria-describedby` names */
	readonly id: string
	/** what the line says; nothing shown when left out */
	readonly text?: string | null | undefined
	readonly tone?: FieldTone
	/** keeps the line's room while it's empty */
	readonly reserve?: boolean
	readonly style?: Style
}

const icon = <M>(h: Pick<Html.H<M>, "svg" | "path" | "circle">, tone: FieldTone) =>
	h.svg
		.attrs({
			width: "14",
			height: "14",
			viewBox: "0 0 14 14",
			fill: "none",
			"aria-hidden": "true",
			...sx(styles.icon, tone === "error" && styles.errorIcon, tone === "pending" && spinning),
		})
		.children(
			tone === "pending"
				? h.path.attrs({
						d: "M12 7a5 5 0 1 1-5-5",
						stroke: "currentColor",
						"stroke-width": "1.6",
						"stroke-linecap": "round",
						...sx(iconStroke.w160),
					})
				: tone === "success"
					? h.path.attrs({
							d: "M3 7.4l2.6 2.6L11 4.6",
							stroke: "currentColor",
							"stroke-width": "1.8",
							"stroke-linecap": "round",
							"stroke-linejoin": "round",
							...sx(iconStroke.w180),
						})
					: [
							h.circle.attrs({
								cx: "7",
								cy: "7",
								r: "5.5",
								stroke: "currentColor",
								"stroke-width": "1.4",
								...sx(iconStroke.w140),
							}),
							h.path.attrs({
								d: "M7 4.2v3.3M7 9.6v.1",
								stroke: "currentColor",
								"stroke-width": "1.6",
								"stroke-linecap": "round",
								...sx(iconStroke.w160),
							}),
						],
		)

/** The line under a field for its error or a check's status, with FormField's icon and spacing. */
export const FieldMessage = <M>(
	h: Pick<Html.H<M>, "p" | "span" | "svg" | "path" | "circle">,
	options: FieldMessageOptions,
) => {
	const { id, text, tone = "error", reserve = false, style } = options
	const shown = text !== null && text !== undefined && text !== ""
	return h.p
		.attrs({
			id,
			role: "status",
			...sx(
				!shown
					? reserve
						? styles.reserved
						: visuallyHidden
					: tone === "error"
						? styles.error
						: styles.status,
				shown && tone === "success" && styles.success,
				shown && style,
			),
		})
		.children(shown ? [icon(h, tone), h.span.children(text)] : null)
}
