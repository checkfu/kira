import * as stylex from "@stylexjs/stylex"
import type { Html } from "effect/ui/html"
import type { View } from "effect/ui"
import { sx } from "./ui/uicontext/components/Sx.ts"

// Where what waits for a person stands, over the box they write in. A card shows all that a yes is
// for, however long, so this scrolls and the card does not: from its top, so a long command is read
// before its answers are reached, and never past the room a phone leaves the box and the words above.

const styles = stylex.create({
	room: {
		maxBlockSize: "55dvh",
		overflowY: "auto",
		overscrollBehavior: "contain",
		// room for a card's focus ring, which this would clip
		marginInline: -4,
		paddingInline: 4,
		marginBlockStart: -4,
		paddingBlockStart: 4,
	},
})

export const asksRoom = <M, const C extends ReadonlyArray<View.Input<M, unknown>>>(
	h: Pick<Html.H<M>, "div">,
	...asks: C
) =>
	h.div
		.key("asks-room")
		.attrs(sx(styles.room))
		.children(...asks)
