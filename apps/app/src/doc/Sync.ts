import { Schema } from "effect"

// Where a doc's text on this page stands against the board: one state at a time, and one
// function that moves between them. The page asks the board for one thing at a time (a save,
// a read, or bringing an earlier version back), and what the reader types meanwhile is never
// let go: it stays unsent in whichever state it was typed in, and goes once that ask is answered.

/**
 * - Clean: the board has every word here, and nothing is on its way.
 * - Dirty: words typed here are not sent yet.
 * - Saving: a save is on its way; `again` is that more was typed since it was sent, or that it
 *   carried only part of what there was to send.
 * - Reading: a read of what others changed is on its way; `dirty` is that words here are unsent.
 * - Restoring: an earlier version is being brought back; `dirty` as in Reading.
 */
export const Sync = Schema.Union([
	Schema.TaggedStruct("Clean", {}),
	Schema.TaggedStruct("Dirty", {}),
	Schema.TaggedStruct("Saving", { again: Schema.Boolean }),
	Schema.TaggedStruct("Reading", { dirty: Schema.Boolean }),
	Schema.TaggedStruct("Restoring", { dirty: Schema.Boolean }),
])
export type Sync = typeof Sync.Type

export const CLEAN: Sync = { _tag: "Clean" }
export const DIRTY: Sync = { _tag: "Dirty" }

/** What happens to a doc's text on the page. */
export type SyncMove =
	/** the reader changed the text */
	| { readonly _tag: "Typed" }
	/** a save of what was typed went; `more` is that it carried only part of it */
	| { readonly _tag: "SaveSent"; readonly more: boolean }
	/** a save was due and the text says what the board has: there was nothing to send */
	| { readonly _tag: "NothingToSend" }
	| { readonly _tag: "ReadSent" }
	| { readonly _tag: "RestoreSent" }
	/** the board answered a save or a read; `met` is that the reader's words met newer ones and go again */
	| { readonly _tag: "Answered"; readonly met: boolean }
	/** a save or a read did not get through */
	| { readonly _tag: "Failed" }
	/** the earlier version is back on the board, and is read next */
	| { readonly _tag: "Restored" }
	| { readonly _tag: "RestoreFailed" }

/** Words typed here that the board does not have and that no save on its way carries. */
export const unsent = (sync: Sync): boolean => {
	switch (sync._tag) {
		case "Clean": {
			return false
		}
		case "Dirty": {
			return true
		}
		case "Saving": {
			return sync.again
		}
		case "Reading":
		case "Restoring": {
			return sync.dirty
		}
	}
}

/** Something is on its way to the board: nothing else is asked of it until that is answered. */
export const onItsWay = (sync: Sync): boolean => {
	switch (sync._tag) {
		case "Clean":
		case "Dirty": {
			return false
		}
		case "Saving":
		case "Reading":
		case "Restoring": {
			return true
		}
	}
}

/** What is on its way writes the text: a save, or an earlier version coming back. */
export const writing = (sync: Sync): boolean => {
	switch (sync._tag) {
		case "Clean":
		case "Dirty":
		case "Reading": {
			return false
		}
		case "Saving":
		case "Restoring": {
			return true
		}
	}
}

/** Nothing on its way: with words unsent, or with none. */
const resting = (dirty: boolean): Sync => (dirty ? DIRTY : CLEAN)

/** The reader changed the text: unsent wherever it stands, and what is on its way goes on. */
const typedIn = (sync: Sync): Sync => {
	switch (sync._tag) {
		case "Clean":
		case "Dirty": {
			return DIRTY
		}
		case "Saving": {
			return { _tag: "Saving", again: true }
		}
		case "Reading": {
			return { _tag: "Reading", dirty: true }
		}
		case "Restoring": {
			return { _tag: "Restoring", dirty: true }
		}
	}
}

/**
 * The one place a doc's text moves between states. A move that does not apply where the text
 * stands leaves it there: a save, a read or a version is sent only when nothing is on its way.
 */
export const moved = (sync: Sync, move: SyncMove): Sync => {
	switch (move._tag) {
		case "Typed": {
			return typedIn(sync)
		}
		case "SaveSent": {
			return sync._tag === "Dirty" ? { _tag: "Saving", again: move.more } : sync
		}
		case "NothingToSend": {
			return sync._tag === "Dirty" ? CLEAN : sync
		}
		case "ReadSent": {
			return onItsWay(sync) ? sync : { _tag: "Reading", dirty: unsent(sync) }
		}
		case "RestoreSent": {
			return sync._tag === "Clean" ? { _tag: "Restoring", dirty: false } : sync
		}
		// what was typed while it was on its way is still unsent; words that met newer ones go again
		case "Answered": {
			return resting(unsent(sync) || move.met)
		}
		// what a save carried was not written: it is unsent again
		case "Failed": {
			return resting(unsent(sync) || writing(sync))
		}
		case "Restored": {
			return { _tag: "Reading", dirty: unsent(sync) }
		}
		case "RestoreFailed": {
			return sync._tag === "Reading" ? sync : resting(unsent(sync))
		}
	}
}

/** What the page says under the text about its saving. */
export const savedWords = (sync: Sync): string =>
	writing(sync) ? "Saving…" : unsent(sync) ? "Not saved yet" : ""
