import { Schema } from "effect"

/** The model that makes pictures for bots (apps/server/src/PictureMaking.ts), as its service names it. */
export const PICTURE_MODEL = "gpt-image-2.6-flare"
/** Whose model it is, and whose key pays for it. */
export const PICTURE_SERVICE = "OpenAI"

export const PictureShape = Schema.Literals(["square", "wide", "tall"])
export type PictureShape = typeof PictureShape.Type
export const PictureQuality = Schema.Literals(["low", "medium", "high"])
export type PictureQuality = typeof PictureQuality.Type

/** How many pictures one bot asks for in a day: what holds a bot without a monthly limit. */
export const PICTURES_A_DAY = 20
/** The longest words a picture is asked for in. */
export const PICTURE_WORDS_MOST = 4000
/** What a picture is called: one line, and nothing a computer refuses in a file's name. */
export const PictureName = Schema.String.check(
	Schema.isMaxLength(80),
	Schema.isPattern(/^[^\s\\/:*?"<>|][^\p{Cc}\\/:*?"<>|]*$/u),
)

/** What a file that a model made says of it: the model, and what it cost in millionths of a dollar. */
export const MadeBy = Schema.Struct({ by: Schema.String, micros: Schema.Int })
export type MadeBy = typeof MadeBy.Type

/** A picture a bot asks for. */
export interface PictureAsk {
	readonly name: string
	readonly prompt: string
	readonly shape: PictureShape
	readonly quality: PictureQuality
}
