import { hearTyping, leaveText } from "./TextTyping.ts"
import { Effect, Queue, Schema, Stream } from "effect"
import { Mount } from "effect/ui"
import { aheadOn, NOTHING_AHEAD } from "./WordsAhead.ts"
import { StageMessage } from "./StageTypes.ts"

/**
 * Typing a text's words in place: the element takes the caret with its words selected, and
 * says what it holds as each key changes it, and again when the caret leaves. A page left with
 * the caret still in it says nothing more: the page keeps the words said once typing pauses.
 * Escape gives the typing up; Enter with the command key ends it. Its keys stay its own: the
 * canvas does not hear them. It says which part of the words is picked; with one picked, the
 * caret may go to the inspector to style it, and the typing goes on.
 */
export const TypeWords = Mount.makeStream(
	"DesignStage.TypeWords",
	{
		args: {
			layer: Schema.String,
			at: Schema.NullOr(Schema.Struct({ x: Schema.Finite, y: Schema.Finite })),
		},
	},
	(node: HTMLElement, { layer, at }) =>
		Stream.callback<StageMessage>((queue) => {
			const offer = (message: StageMessage) => Queue.offerUnsafe(queue, message)
			return Effect.acquireRelease(
				Effect.sync(() => {
					const waited = aheadOn(node)
					const ahead = waited?.opened(layer) ?? NOTHING_AHEAD
					const stop = hearTyping(node, {
						closed: (rich) => offer(StageMessage.ClosedText({ layer, ...rich })),
						typed: (rich) => offer(StageMessage.TypedText({ layer, ...rich })),
						picked: (part) => offer(StageMessage.PickedPart({ layer, ...part })),
						marked: (mark) => offer(StageMessage.MarkedPart({ layer, mark })),
					})
					node.focus()
					// double-clicked, the caret is where it was clicked; else, a text just made, its words
					// are picked to be typed over.
					// SEEN in the bug bash: a text double-clicked to mend a word opened with all its words
					// picked, and the first key typed took the place of every one
					const selection = globalThis.getSelection()
					const point = at === null ? null : caretAt(node, at)
					if (point !== null) {
						selection?.collapse(point.node, point.offset)
					} else {
						selection?.selectAllChildren(node)
					}
					if (ahead.words !== "") {
						// what was typed before it opened goes in as typed: the text says it, and it is kept
						// as any words typed are. Nothing else draws it: drawn by the page too, a letter
						// heard late put the text back to the words the page knew
						document.execCommand("insertText", false, ahead.words)
					}
					if (ahead.ended) {
						leaveText(node)
					}
					return () => {
						waited?.closed(layer)
						stop()
					}
				}),
				(stop) => Effect.sync(stop),
			).pipe(Effect.andThen(Effect.never))
		}),
)

/** The place in `node`'s words under a point on the screen, if it is in them. */
export const caretAt = (
	node: HTMLElement,
	at: { readonly x: number; readonly y: number },
): { readonly node: Node; readonly offset: number } | null => {
	const position = document.caretPositionFromPoint(at.x, at.y)
	return position !== null && node.contains(position.offsetNode)
		? { node: position.offsetNode, offset: position.offset }
		: null
}
