import * as Stream from "effect/Stream"
import { Buffer } from "node:buffer"

const MOST = 4 * 1024 * 1024
const ERR_MOST = 2000

/** Keep draining after overflow so the child can finish writing. */
export const printed = <E>(stream: Stream.Stream<Uint8Array, E>) =>
	Stream.runFold(
		Stream.decodeText(stream),
		(): string | null => "",
		(text, chunk) => (text === null || text.length + chunk.length > MOST ? null : text + chunk),
	)

export const gitErrors = <E>(stream: Stream.Stream<Uint8Array, E>) =>
	Stream.runFold(
		Stream.decodeText(stream),
		() => "",
		(text, chunk) => {
			if (text.length + chunk.length <= ERR_MOST) {
				return text + chunk
			}
			// Copy the last code units so a slice cannot retain a large chunk.
			const tail =
				chunk.length >= ERR_MOST
					? chunk.slice(-ERR_MOST)
					: text.slice(chunk.length - ERR_MOST) + chunk
			return Buffer.from(tail, "utf16le").toString("utf16le")
		},
	)
