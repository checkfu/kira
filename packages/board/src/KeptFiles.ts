import * as Schema from "effect/Schema"

/** The files a bot keeps for one person between their conversations: what the server answers. */
export const KeptFiles = Schema.Struct({
	/** whether it has a folder for them yet: it is made as their next conversation starts */
	made: Schema.Boolean,
	/** the agent service no longer has that folder, nor the text files in it: the next conversation makes another */
	lost: Schema.optional(Schema.Literal(true)),
	/** by path, without their text */
	files: Schema.Array(
		Schema.Struct({
			id: Schema.String,
			path: Schema.String,
			size: Schema.Int,
			/** when it last changed */
			at: Schema.Finite,
		}),
	),
})
export type KeptFiles = typeof KeptFiles.Type
