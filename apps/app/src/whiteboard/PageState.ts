import { WhiteboardChange } from "@kira/board/Whiteboards"
import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { NOT_SAVED, SAVING } from "../SaveAfterPause.ts"

// The two things a whiteboard's page is in the middle of, each as one state with its moves here:
// saving this person's steps to the board, and what is shown beside the canvas.

/**
 * This person's steps on their way to the board. One call is out at a time: steps made meanwhile
 * queue for the next. `taken` is the board's count after the last step of theirs it took.
 */
export const Saving = UiSchema.TaggedEnum({
	Saved: { taken: Schema.Int },
	Sending: {
		queued: Schema.Array(WhiteboardChange),
		taken: Schema.Int,
		/** the call that is out has gone unanswered long enough to say so */
		late: Schema.Boolean,
	},
})
export type Saving = typeof Saving.Type

type Changes = ReadonlyArray<WhiteboardChange>

/** A move, and the changes to send now because of it, if any. */
export interface Moved {
	readonly saving: Saving
	readonly send: Changes | null
}

/** A step was taken on the canvas: it goes now, or waits behind the call that is out. */
export const stepped = (saving: Saving, changes: Changes): Moved =>
	Saving.match(saving, {
		Saved: ({ taken }): Moved => ({
			saving: Saving.Sending({ queued: [], taken, late: false }),
			send: changes,
		}),
		Sending: ({ queued, taken, late }): Moved => ({
			saving: Saving.Sending({ queued: [...queued, ...changes], taken, late }),
			send: null,
		}),
	})

/**
 * The call that was out was answered: taken at `mark`, or refused (`mark` null). What queued
 * goes next after one that was taken; after a refusal it is let go, since it was made on top of
 * a step the board does not have.
 */
export const answered = (saving: Saving, mark: number | null): Moved =>
	Saving.match(saving, {
		// an answer with no call out: nothing to move
		Saved: (): Moved => ({ saving, send: null }),
		Sending: ({ queued, taken }): Moved => {
			const now = mark ?? taken
			return mark !== null && queued.length > 0
				? { saving: Saving.Sending({ queued: [], taken: now, late: false }), send: queued }
				: { saving: Saving.Saved({ taken: now }), send: null }
		},
	})

/** The call that is out is late, if one is. */
export const ranLate = (saving: Saving): Saving =>
	Saving.match(saving, {
		Saved: () => saving,
		Sending: (sending) => Saving.Sending({ ...sending, late: true }),
	})

/** What the page says of its saving: nothing once every step has reached the board. */
export const savingWords = (saving: Saving): string =>
	Saving.match(saving, {
		Saved: () => "",
		Sending: ({ late }) => (late ? NOT_SAVED : SAVING),
	})

/**
 * Whether a nudge (someone else changed the whiteboard) reads the board now. Not while this
 * person's changes are on their way: the board's answer to them reads it, with what the others
 * did since.
 */
export const readsNow = (saving: Saving): boolean => saving._tag === "Saved"

/**
 * Whether the board's scene, read at `mark`, must wait before the canvas takes it: a call is
 * out, or the read is from before this person's last step.
 */
export const holdsBack = (saving: Saving, mark: number): boolean =>
	Saving.match(saving, {
		Saved: ({ taken }) => mark < taken,
		Sending: () => true,
	})

/**
 * Saving as Back, forward or a reload bring it back: no call is out after one, so nothing is
 * on its way; what was queued was never sent, and the canvas takes the board's scene.
 */
export const savingAtRest = (saving: Saving): Saving =>
	Saving.match(saving, {
		Saved: () => saving,
		Sending: ({ taken }) => Saving.Saved({ taken }),
	})

/** What is beside the canvas: nothing, or the comments with at most one of them open. */
export const Side = UiSchema.TaggedEnum({
	Canvas: {},
	Comments: { open: Schema.NullOr(Schema.String) },
})
export type Side = typeof Side.Type

/** The Comments button: shows them, with none open, or puts them away. */
export const toggled = (side: Side): Side =>
	Side.match(side, {
		Canvas: () => Side.Comments({ open: null }),
		Comments: () => Side.Canvas(),
	})

/** A pin pressed on the canvas: the comments show with that one open. */
export const pinned = (id: string): Side => Side.Comments({ open: id })

/** A comment pressed in the comments: it opens, or closes if it was the one open. */
export const pressed = (side: Side, id: string): Side =>
	Side.match(side, {
		Canvas: () => side,
		Comments: ({ open }) => Side.Comments({ open: open === id ? null : id }),
	})

/** The person no longer wants the open comment. */
export const cleared = (side: Side): Side =>
	Side.match(side, {
		Canvas: () => side,
		Comments: () => Side.Comments({ open: null }),
	})

/** The comment that is open, if the comments show and one is. */
export const openComment = (side: Side): string | null =>
	Side.match(side, { Canvas: () => null, Comments: ({ open }) => open })
