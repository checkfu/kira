import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import type { FieldControlAttrs } from "../ui/uicontext/components/FormControls.ts"
import {
	calmPersona,
	PersonaAvatar,
	PersonaColor,
	personaFor,
	PersonaShape,
	personaWords,
} from "../ui/uicontext/components/Persona.ts"
import type { Persona, PersonaState } from "../ui/uicontext/components/Persona.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, corner } from "../ui/uicontext/components/tokens.stylex.ts"
import type { Style } from "../ui/uicontext/components/Sx.ts"
import { doingWords, faceState } from "./Doing.ts"
import type { BotDoing } from "./Doing.ts"

// A bot's face: the kit's persona, a flat shape in one color with two eyes, so a list of bots is
// told apart at a glance and each says what it is doing by how it moves. A bot keeps its face in
// its stored mark, written as shape-color; a bot made with an older mark gets one fixed by its id.

const isShape = Schema.is(PersonaShape)
const isColor = Schema.is(PersonaColor)

/** A face as a bot's stored mark keeps it. */
export const faceMark = (face: Persona): string => `${face.shape}-${face.color}`

/** A face in words, for a picker and a screen reader: "Orange blob". */
export const faceWords = (face: Persona): string =>
	`${personaWords.color[face.color]} ${personaWords.shape[face.shape].toLowerCase()}`

/** The face a stored mark names; none when the mark is not a face. */
export const faceIn = (mark: string): Persona | undefined => {
	const [shape, tint] = mark.split("-")
	return isShape(shape) && isColor(tint) ? calmPersona({ shape, color: tint }) : undefined
}

/** The faces a new bot chooses from: one of each shape, each in its own color. */
export const FACES: ReadonlyArray<Persona> = [
	{ shape: "blob", color: "orange" },
	{ shape: "drop", color: "blue" },
	{ shape: "square", color: "green" },
	{ shape: "cloud", color: "purple" },
	{ shape: "hexagon", color: "teal" },
	{ shape: "triangle", color: "brown" },
	{ shape: "pill", color: "pink" },
	{ shape: "circle", color: "amber" },
]

/** What has a face: a bot, or a bot a teammate offers as a copy. */
export interface Faced {
	readonly id: string
	readonly emoji: string
}

/** A bot's face: the one its mark names, else one fixed by its id, the same everywhere. */
export const faceOf = (bot: Faced): Persona => faceIn(bot.emoji) ?? personaFor(bot.id)

interface BotFaceOptions {
	readonly bot: Faced
	/** 16, 20, 32, 44 or 96 pixels; 32 by default */
	readonly size?: "xs" | "sm" | "md" | "lg" | "xl" | undefined
	/** how the face moves, where only that is known; idle by default */
	readonly state?: PersonaState | undefined
	/** what the bot is doing: its motion or mark, and what hovering it says */
	readonly doing?: BotDoing | undefined
	/** the time, for how long it has been at it */
	readonly now?: number | null | undefined
	readonly style?: Style | undefined
}

const styles = stylex.create({
	hover: { display: "inline-flex", flexShrink: 0 },
	marks: { display: "flex", flexWrap: "wrap", gap: 6 },
	// as a picker's choices: the picked one filled with the selected color, and the focus ring
	// kept for focus, not for which one is picked
	mark: {
		display: "grid",
		placeItems: "center",
		padding: 0,
		// a finger's target on touch
		inlineSize: 44,
		blockSize: 44,
		borderRadius: corner.control,
		borderWidth: 0,
		backgroundColor: { default: "transparent", ":hover": color.hover },
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	markPicked: { backgroundColor: color.selected },
})

/**
 * The faces to choose from, as a radio group: the one whose stored mark is `picked` is checked.
 * The caller's field gives it its label (`attrs`), here and wherever a bot's face is changed.
 */
export const FacePicker = <M>(
	h: Html.H<M>,
	options: {
		readonly attrs: FieldControlAttrs
		readonly picked: string
		readonly onPick: (mark: string) => M
	},
) =>
	h.div.attrs({ ...options.attrs, role: "radiogroup", ...sx(styles.marks) }).children(
		FACES.map((face) => {
			const mark = faceMark(face)
			return h.button
				.key(mark)
				.attrs({
					type: "button",
					role: "radio",
					"aria-checked": mark === options.picked ? "true" : "false",
					"aria-label": faceWords(face),
					...sx(styles.mark, mark === options.picked && styles.markPicked),
				})
				.on("click", options.onPick(mark))
				.children(PersonaAvatar(h, { persona: face, state: "done" }))
		}),
	)

/** A bot's face beside its name: hidden from a screen reader, which has the name. */
export const BotFace = <M>(h: Html.H<M>, options: BotFaceOptions) => {
	const { doing } = options
	const words = doing === undefined ? null : doingWords(doing, options.now ?? null)
	const face = PersonaAvatar(h, {
		persona: faceOf(options.bot),
		size: options.size,
		state: doing === undefined ? options.state : faceState(doing),
		style: options.style,
	})
	// the name beside it, and what its row says, are what a screen reader reads
	return words === null
		? face
		: h.span.attrs({ title: words, "aria-hidden": "true", ...sx(styles.hover) }).children(face)
}
