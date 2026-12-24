import { ownKeysOf, ownKeysQuery } from "./OwnKeysHere.ts"
import { Mount, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Effect, Queue, Schema, Stream } from "effect"
import { keyFor, ownPresses } from "./ui/uicontext/components/OwnKeys.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { isElement } from "./ui/uicontext/components/Nodes.ts"
import { isQuietRegion, pageKeys } from "./ui/uicontext/components/PageKeys.ts"
import type { KeymapEntry } from "./ui/uicontext/components/RecordKeys.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, corner, elevation } from "./ui/uicontext/components/tokens.stylex.ts"

// Words picked in an agent's reply can be quoted in the message box: a Quote button shows under
// them, and Q does the same. A quote is plain Markdown, so any agent reads it. It is drawn over the
// conversation it is in, whose replies carry `QUOTABLE`.

/** On a reply whose words can be quoted. */
export const QUOTABLE = { "data-quotable": "" } as const

/** The key, as the keys sheet lists it. */
export const QUOTE_KEY = {
	id: "code.quote",
	keys: ["q"],
	does: "Quote the words picked in a reply",
} as const satisfies KeymapEntry

/** Words as a message quotes them, each line after a mark, with room to write under them. */
export const quoted = (text: string): string =>
	`${text
		.trim()
		.split("\n")
		.map((line) => `> ${line}`.trimEnd())
		.join("\n")}\n\n`

const styles = stylex.create({
	over: { position: "absolute", inset: 0, overflow: "hidden", pointerEvents: "none", zIndex: 3 },
	button: {
		position: "absolute",
		pointerEvents: "auto",
		borderRadius: corner.control,
		backgroundColor: { default: color.overlay, ":hover": color.raised },
		boxShadow: elevation.raised,
	},
	at: (top: number, left: number) => ({ top: `${top}px`, left: `${left}px` }),
})

const Picked = Schema.Struct({ text: Schema.String, top: Schema.Finite, left: Schema.Finite })

const QuoteMessage = UiSchema.TaggedEnum({
	/** words of one reply were picked, and where they end; null once none are */
	Picked: { words: Schema.NullOr(Picked) },
	PressedQuote: {},
	/** the press goes to the button without taking the words' selection away */
	HeldSelection: {},
})

/** How much of the button's width is kept inside the conversation. */
const ROOM = 88

const replyOf = (node: Node): Element | null =>
	(isElement(node) ? node : node.parentElement)?.closest("[data-quotable]") ?? null

/** The words picked in one reply of the conversation `over` lies on, and where they end in it. */
const pickedIn = (over: HTMLElement): typeof Picked.Type | null => {
	const selection = over.ownerDocument.getSelection()
	if (selection === null || selection.isCollapsed || selection.rangeCount === 0) {
		return null
	}
	const range = selection.getRangeAt(0)
	const reply = replyOf(range.startContainer)
	const text = selection.toString().trim()
	if (reply === null || !over.parentElement?.contains(reply) || text === "") {
		return null
	}
	const within = range.cloneRange()
	if (!reply.contains(range.endContainer)) {
		// a triple click picks up to the start of what comes next: that is no word of it
		within.setEnd(reply, reply.childNodes.length)
		if (within.toString().trim() !== range.toString().trim()) {
			return null
		}
	}
	const end = [...within.getClientRects()].at(-1)
	const frame = over.getBoundingClientRect()
	if (end === undefined || end.bottom < frame.top || end.bottom > frame.bottom) {
		return null
	}
	return {
		text,
		// under the last line; over it where there is no room left below
		top: Math.min(end.bottom - frame.top + 4, Math.max(0, frame.height - 36)),
		left: Math.max(4, Math.min(end.right - frame.left - ROOM / 2, frame.width - ROOM)),
	}
}

/** Says which words are picked, as they are picked and as the conversation scrolls under them. */
export const FollowPicked = Mount.makeStream(
	"QuoteSelection.FollowPicked",
	{},
	(node: HTMLElement) =>
		Stream.callback<typeof QuoteMessage.Type>((queue) => {
			// picking with a pointer puts focus on the scroller, which keeps letters from the page's keys
			const onKey = (event: KeyboardEvent) => {
				if (
					event.key === "q" &&
					!event.ctrlKey &&
					!event.metaKey &&
					!event.altKey &&
					isQuietRegion(event.target)
				) {
					Queue.offerUnsafe(queue, QuoteMessage.PressedQuote())
				}
			}
			return Effect.acquireRelease(
				Effect.sync(() => {
					const page = node.ownerDocument
					let none = true
					const say = () => {
						const words = pickedIn(node)
						if (words !== null || !none) {
							Queue.offerUnsafe(queue, QuoteMessage.Picked({ words }))
						}
						none = words === null
					}
					const conversation = node.parentElement
					page.addEventListener("selectionchange", say)
					page.addEventListener("scroll", say, { capture: true, passive: true })
					conversation?.addEventListener("keydown", onKey)
					return () => {
						conversation?.removeEventListener("keydown", onKey)
						page.removeEventListener("selectionchange", say)
						page.removeEventListener("scroll", say, { capture: true })
					}
				}),
				(stop) => Effect.sync(stop),
			)
		}),
)

export const QuoteSelection = Html.component({
	name: "QuoteSelection",
	model: Schema.Struct({ words: Schema.NullOr(Picked) }),
	message: QuoteMessage,
	queries: { preferences: ownKeysQuery },
	events: UiSchema.TaggedEnum({
		/** the words, as a message quotes them */
		Quoted: { text: Schema.String },
	}),
}).make({
	init: () => ({ words: null }),
	subscriptions: ($) => [
		$.model.words !== null &&
			pageKeys(
				ownPresses(ownKeysOf($), [
					{ id: QUOTE_KEY.id, key: "q", message: QuoteMessage.PressedQuote() },
				]),
			),
	],
	update: ($, message) =>
		QuoteMessage.match(message, {
			Picked: ({ words }) => $.evolve({ words }),
			HeldSelection: () => $.model,
			PressedQuote: () =>
				$.model.words === null
					? $.model
					: $.evolve({ words: null }).emit({ _tag: "Quoted", text: quoted($.model.words.text) }),
		}),
	view: (h, { words }) =>
		h.div
			.attrs(sx(styles.over))
			.onMount(FollowPicked())
			.children(
				words !== null &&
					Button(h, {
						size: "sm",
						emphasis: "outline",
						style: [styles.button, styles.at(words.top, words.left)],
					})
						.attrs({
							title: `Quote in your message (${keyFor(ownKeysOf(h), QUOTE_KEY.id, "q").toUpperCase()})`,
						})
						.on("mousedown", QuoteMessage.HeldSelection(), { preventDefault: true })
						.on("click", QuoteMessage.PressedQuote())
						.children("Quote"),
			),
})
