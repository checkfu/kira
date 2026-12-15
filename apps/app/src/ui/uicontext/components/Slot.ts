import * as stylex from "@stylexjs/stylex"
import { slotBox } from "./slot.stylex.ts"

// A slot's content is opaque to the view that places it, so the view can't ask whether the caller
// filled it. Instead the slot sits in a box that collapses when empty, and the piece's own content
// after it hides when the box has something in it.
const styles = stylex.create({
	box: { display: { default: "contents", ":empty": "none" } },
	fallback: {
		display: { default: "contents", [stylex.when.siblingBefore(":not(:empty)", slotBox)]: "none" },
	},
})

/**
 * `slot.box` is the box a slot goes in; `slot.fallback`, on the element right after it, is the piece's
 * own content, shown while the slot is empty.
 */
export const slot = { box: [slotBox, styles.box], fallback: styles.fallback } as const
