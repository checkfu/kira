import * as Schema from "effect/Schema"
import { Answered } from "./Answered.ts"
import type { Picture } from "./Checkfu.ts"

// Pictures sent to a run on the host with a message: a bot's chat, and a Code session once its
// agent is running. One shape and one set of limits for both, as the host takes them.

/** The most pictures one message takes, and all their bytes together in base64: what the host takes. */
export const PICTURES_MOST = 8
export const PICTURE_BYTES_MOST = 1_400_000

/** A message's pictures as a route takes them: { mediaType, data } in base64. */
export const MessagePictures = Schema.Array(
	Schema.Struct({
		mediaType: Schema.Literals(["image/png", "image/jpeg", "image/gif", "image/webp"]),
		data: Schema.String.check(Schema.isMinLength(1), Schema.isPattern(/^[A-Za-z0-9+/]+={0,2}$/u)),
	}),
).check(Schema.isMaxLength(PICTURES_MOST))

/** What a route says of a message it couldn't read: too many pictures, or ones of another kind. */
export const UNREAD_MESSAGE = "Send some text, or pictures (PNG, JPEG, GIF or WebP)."

/**
 * Why a message read as asked does not go to the host: nothing in it, or pictures too big
 * together. Undefined for one that goes.
 */
export const refusedMessage = (
	text: string,
	pictures: ReadonlyArray<Picture>,
): Answered | undefined =>
	text === "" && pictures.length === 0
		? new Answered({ status: 400, message: "Send some text, or a picture." })
		: pictures.reduce((sum, picture) => sum + picture.data.length, 0) > PICTURE_BYTES_MOST
			? new Answered({
					status: 413,
					message: "Those pictures are too big together: send fewer, or smaller ones.",
				})
			: undefined
