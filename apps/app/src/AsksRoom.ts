import * as stylex from "@stylexjs/stylex"
import { Effect, Schema, Stream } from "effect"
import { Mount } from "effect/ui"
import { Html } from "effect/ui/html"
import type { View } from "effect/ui"
import { sx } from "./ui/uicontext/components/Sx.ts"

// Where what waits for a person stands, over the box they write in. A card shows all that a yes is
// for, however long, so this scrolls and the card does not: from its top, so a long command is read
// before its answers are reached, and never past the room a phone leaves the box and the words above.
//
// A card that comes or goes never moves what is under a person's thumb: the room keeps its distance
// from its end (`HoldAsks`), and cards stack upward from there (`asksStack`), the newest on top.

const styles = stylex.create({
	room: {
		maxBlockSize: "55dvh",
		overflowY: "auto",
		overscrollBehavior: "contain",
		// `HoldAsks` keeps the place: the browser's own anchoring would move it twice
		overflowAnchor: "none",
		// room for a card's focus ring, which this would clip
		marginInline: -4,
		paddingInline: 4,
		marginBlockStart: -4,
		paddingBlockStart: 4,
	},
	stack: { display: "flex", flexDirection: "column-reverse", gap: 8 },
})

const LIST = "data-asks"
/** Marks a list whose children are cards that wait, so the room knows a card from what is inside one. */
export const asksList = { [LIST]: "" }

/**
 * Where the room is scrolled to once its cards have changed: from its top for the first to come,
 * else as far from its end as the person had it.
 */
export const heldAt = (
	was: { readonly cards: number; readonly fromEnd: number },
	room: { readonly scrollHeight: number; readonly clientHeight: number },
): number => (was.cards === 0 ? 0 : room.scrollHeight - room.clientHeight - was.fromEnd)

/** Keeps a person's place among the cards as one comes or goes, and not as one grows (its Details). */
export const HoldAsks = /* @__PURE__ */ Mount.makeStream("HoldAsks", {}, (room: HTMLElement) =>
	Stream.callback<never>(() =>
		Effect.acquireRelease(
			Effect.sync(() => {
				const cardsNow = () => [...room.querySelectorAll(`[${LIST}] > *`)]
				let cards = cardsNow()
				let fromEnd = 0
				const remember = () => {
					fromEnd = room.scrollHeight - room.scrollTop - room.clientHeight
				}
				const sizes = new ResizeObserver(remember)
				const measure = () => {
					sizes.disconnect()
					for (const each of [room, ...cards]) {
						sizes.observe(each)
					}
				}
				// told before the paint, so the cards are never seen to jump
				const changes = new MutationObserver(() => {
					const now = cardsNow()
					if (now.length === cards.length && now.every((card, at) => card === cards[at])) {
						remember()
						return
					}
					room.scrollTop = heldAt({ cards: cards.length, fromEnd }, room)
					cards = now
					measure()
				})
				remember()
				measure()
				room.addEventListener("scroll", remember, { passive: true })
				changes.observe(room, { childList: true, subtree: true })
				return () => {
					changes.disconnect()
					sizes.disconnect()
					room.removeEventListener("scroll", remember)
				}
			}),
			(stop) => Effect.sync(stop),
		),
	),
)

export const AsksRoom = Html.component({
	name: "AsksRoom",
	model: Schema.Struct({}),
	message: Schema.Never,
	slots: ["cards"],
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => h.div.attrs(sx(styles.room)).onMount(HoldAsks({})).children(h.slots.cards),
})

/** Cards that wait, stacked upward: the first asked is nearest the thumb, and the newest on top. */
export const asksStack = <M, const C extends ReadonlyArray<View.Input<M, unknown>>>(
	h: Pick<Html.H<M>, "div">,
	...cards: C
) =>
	h.div
		.key("cards")
		.attrs({ ...asksList, ...sx(styles.stack) })
		.children(...cards)
