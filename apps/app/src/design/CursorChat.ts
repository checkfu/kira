import * as stylex from "@stylexjs/stylex"
import { Html } from "effect/ui/html"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { font } from "../ui/uicontext/components/tokens.stylex.ts"
import type { Mode as ModeType } from "./Mode.ts"
import { Mode } from "./Mode.ts"

// A few words said at the pointer: typed beside it, seen by the others beside it as they are typed,
// and gone soon after the typing stops. Nothing of them is kept: a comment is for what should be.

/** The most that is said at once: one message on the live line holds it, with where it is said. */
export const WORDS_MOST = 60

/** How long words stay once their typing stops, and how much of that they spend fading. */
export const WORDS_STAY = 5000
const FADES = 1000

/** What is being said; null when nothing is, or nothing yet. */
export const wordsSaid = (mode: ModeType): string | null =>
	mode._tag === "Saying" && mode.words.trim() !== "" ? mode.words : null

/** The mode once the words are done with: Idle, unless something else has started since. */
export const saidEnded = (mode: ModeType): ModeType => (mode._tag === "Saying" ? Mode.Idle() : mode)

/** The words' field, for its caret. */
export const WordsField = Html.ref<HTMLInputElement>("design-words")

const fade = stylex.keyframes({ from: { opacity: 1 }, to: { opacity: 0 } })

const styles = stylex.create({
	// the pointer passes through it: what is under it still hears where the pointer is
	own: { position: "absolute", pointerEvents: "none", zIndex: 1 },
	bubble: {
		marginBlockStart: 12,
		maxWidth: 320,
		paddingBlock: 4,
		paddingInline: 8,
		borderWidth: 0,
		borderRadius: 10,
		fontFamily: "inherit",
		fontSize: font.base,
		lineHeight: 1.4,
		color: "#fff",
		overflowWrap: "anywhere",
	},
	field: {
		boxSizing: "content-box",
		outline: "none",
		"::placeholder": { color: "rgb(255 255 255 / 0.75)" },
	},
	fading: { animationName: fade, animationFillMode: "forwards", animationTimingFunction: "linear" },
})

/** What someone else says, under their pointer: each new word of it starts its fading again. */
export const WordsHeard = <M>(h: Html.H<M>, words: string, color: string) =>
	h.span
		.key(`words:${words}`)
		.attrs(sx(styles.bubble, styles.fading))
		.style({
			backgroundColor: color,
			animationDuration: `${FADES}ms`,
			animationDelay: `${WORDS_STAY - FADES}ms`,
		})
		.children(words)

/** The field this person says them in, beside their pointer. */
export const WordsSaying = <M>(
	h: Html.H<M>,
	options: {
		readonly words: string
		readonly color: string
		/** where the pointer is, in the stage's pixels */
		readonly at: { readonly x: number; readonly y: number }
		readonly typed: (words: string) => M
		/** ended by a key, or left for another part of the page */
		readonly ended: (by: "key" | "leaving") => M
	},
) =>
	h.div
		.key("words")
		.attrs(sx(styles.own))
		.style({ left: `${options.at.x + 12}px`, top: `${options.at.y}px` })
		.children(
			h.input
				.ref(WordsField)
				.attrs({
					type: "text",
					"aria-label": "Say something at your pointer",
					placeholder: "Say something",
					maxlength: String(WORDS_MOST),
					autocomplete: "off",
					value: options.words,
					...sx(styles.bubble, styles.field),
				})
				.style({
					backgroundColor: options.color,
					width: `${Math.min(WORDS_MOST, Math.max(14, options.words.length + 1))}ch`,
				})
				.on("input", ({ value }) => options.typed(value))
				.on("blur", options.ended("leaving"))
				.on("keydown", ({ key, composing }) =>
					!composing && (key === "Escape" || key === "Enter") ? options.ended("key") : undefined,
				),
		)
