import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { sx } from "./Sx.ts"
import type { Style } from "./Sx.ts"

// PressGuard: over a card's answers for the first moment they stand where they do. A press meant for
// what stood there before, or the second of two on the card beside, never answers a card nobody has
// read. The keyboard has no such slip, and is let through.
//
//   h.div.attrs(sx(styles.row, guarded)).children(Save, Decline, PressGuard(h, "ask_1 ask_2"))
//
// `among` is the ids of the cards it stands among: once they change, it is in force again.

const styles = stylex.create({
	guarded: { position: "relative" },
	guard: {
		position: "absolute",
		inset: 0,
		pointerEvents: "none",
		animationName: stylex.keyframes({
			from: { pointerEvents: "auto" },
			to: { pointerEvents: "auto" },
		}),
		animationDuration: "500ms",
	},
})

/** For what holds the answers: the guard covers all of it. */
export const guarded: Style = styles.guarded

export const PressGuard = <M>(h: Html.H<M>, among = "") =>
	// made again, and so in force again, whenever the cards around it change
	h.span.key(`guard:${among}`).attrs({ "aria-hidden": "true", ...sx(styles.guard) })
