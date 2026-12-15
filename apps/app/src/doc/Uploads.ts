import { Schema } from "effect"

// A file on its way into a doc. Its block is in the page and not in the text: the text can only
// name a file that is stored.

/** Where an upload stands: so many bytes up, or stopped, with why. */
const At = Schema.Union([
	Schema.TaggedStruct("Sending", { loaded: Schema.Finite }),
	Schema.TaggedStruct("Stopped", { reason: Schema.String }),
])

/** A file being stored for `block`, with what it takes to send it again. */
export const Upload = Schema.Struct({
	block: Schema.String,
	name: Schema.String,
	/** in bytes */
	size: Schema.Finite,
	type: Schema.String,
	/** where the browser holds it */
	preview: Schema.String,
	at: At,
})
export type Upload = typeof Upload.Type

export const going = (loaded: number): typeof At.Type => ({ _tag: "Sending", loaded })
export const stopped = (reason: string): typeof At.Type => ({ _tag: "Stopped", reason })

/** The uploads with one of them somewhere else. */
export const uploadAt = (
	uploads: ReadonlyArray<Upload>,
	block: string,
	at: typeof At.Type,
): ReadonlyArray<Upload> => uploads.map((each) => (each.block === block ? { ...each, at } : each))
