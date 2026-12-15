import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import {
	PersonaAvatar,
	PersonaColor,
	personaFor,
	PersonaShape,
	personaWords,
} from "../ui/uicontext/components/Persona.ts"
import type { Persona, PersonaState } from "../ui/uicontext/components/Persona.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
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
	return isShape(shape) && isColor(tint) ? { shape, color: tint } : undefined
}

/** The faces a new bot chooses from: one of each shape, each in its own color. */
export const FACES: ReadonlyArray<Persona> = [
	{ shape: "blob", color: "orange" },
	{ shape: "drop", color: "blue" },
	{ shape: "square", color: "green" },
	{ shape: "cloud", color: "purple" },
	{ shape: "hexagon", color: "teal" },
	{ shape: "triangle", color: "red" },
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

export interface BotFaceOptions {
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
})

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
