import { Effect, Schema } from "effect"
import { SessionWork } from "./MachineWords.ts"
import { FilesName } from "./SessionTurns.ts"
import type { Change } from "./Values.ts"

// Putting a session's files back to how they were before one of its turns (CODE-25). The agents' host
// holds the saves of a hosted one and does it, and its person's machine those of one that runs there;
// the session's history keeps that its person did, where in the conversation, and the save the files
// stood at before, so it can itself be undone.

/** The history line's field: noted there alone, and no column of the session. */
export const FILES_BACK = "files_back"

/** One time the files were put back, or that was undone. Saves and turns are the host's own names. */
export const FilesBack = Schema.Struct({
	did: Schema.Literals(["back", "undone"]),
	/** where in the session's events the turn ended whose changes were taken back */
	turn: Schema.Int,
	/** where its events stood as it was done: it shows after the last turn that had ended by then */
	after: Schema.Int,
	/**
	 * the newest run then, or on a machine the files as they were left (`FilesName`): while it still is
	 * so, nothing has been built on these files, and it can be undone
	 */
	run: Schema.String,
	/** the save the files stood at before, on a machine its checkpoint's number; null where there is none, and then it can't be undone */
	was: Schema.NullOr(Schema.String),
})
export type FilesBack = typeof FilesBack.Type

const Kept = Schema.fromJsonString(FilesBack)
export const writeFilesBack = Schema.encodeSync(Kept)
const read = Schema.decodeUnknownOption(Kept)

/** A time it was done, with its line of history. */
export type FilesBackLine = FilesBack & Pick<Change, "seq" | "at" | "by">

/** Each time a session's files were put back, or that was undone, the oldest first. */
export const filesBackIn = (history: ReadonlyArray<Change>): ReadonlyArray<FilesBackLine> =>
	history
		.filter((line) => line.field === FILES_BACK)
		.toSorted((one, other) => one.seq - other.seq)
		.flatMap((line) => {
			const kept = read(line.now)
			return kept._tag === "Some"
				? [{ ...kept.value, seq: line.seq, at: line.at, by: line.by }]
				: []
		})

/** What putting the files back to before a turn would do, as the host has them now. */
export const FilesBackOffer = Schema.Union([
	/** the files it changes: one it takes away reads as removed, one it brings back as added */
	Schema.TaggedStruct("Offered", {
		work: SessionWork,
		/** on a machine, the files this was read from: said back, so a yes is to what was shown */
		now: Schema.optionalKey(FilesName),
	}),
	Schema.TaggedStruct("Cannot", { why: Schema.String }),
])
export type FilesBackOffer = typeof FilesBackOffer.Type

/** What a page is answered once it is done: whether the agent could be told of it. */
export const FilesBackDone = Schema.Struct({
	told: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(true))),
})
