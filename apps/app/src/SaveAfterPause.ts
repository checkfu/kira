import { Effect, Stream } from "effect"
import { Subscription } from "effect/ui"

// What every field that saves as it is typed in shares: a doc's text, a record's description and
// title.
// Typing saves once it pauses, a reload or a closed tab asks first while words are not kept, and
// a save that landed is said, dim, for a moment.

/** How long typing pauses before what was typed is saved, in milliseconds. */
export const SAVE_AFTER = 1500

/**
 * The longest a doc's words go unsent while typing never pauses, in milliseconds: a long run of
 * typing is kept as it goes, not only once it stops.
 */
export const SAVE_AT_MOST = 5000

/** Said, dim, for a moment after a save lands. */
export const SAVED = "Saved"

/** How long "Saved" is said, in milliseconds. */
export const SAVED_FOR = 2000

/**
 * Once typing pauses on `words`: one wait, started over by each key, as the words change. `name`
 * tells the fields of one page apart.
 */
export const saveAfterPause = <M>(name: string, words: string, due: () => M) =>
	Subscription.make(name, words, () =>
		Stream.fromEffect(Effect.sleep(`${SAVE_AFTER} millis`)).pipe(Stream.map(due)),
	)

/** A title as it is kept: one line, its runs of spaces and line breaks one space, none at its ends. */
export const oneLine = (words: string) => words.replaceAll(/\s+/gu, " ").trim()

/** A moment after a save lands: "Saved" has been said long enough. */
export const savedFades = <M>(name: string, faded: () => M) =>
	Subscription.make(name, "", () =>
		Stream.fromEffect(Effect.sleep(`${SAVED_FOR} millis`)).pipe(Stream.map(faded)),
	)

const askToStay = (event: BeforeUnloadEvent) => {
	event.preventDefault()
}

/**
 * The browser's own "leave this page?" for as long as it is subscribed to. It says nothing to
 * the page: it only stands between a reload, or a closed tab, and words not yet kept.
 */
export const leavePrompt: Stream.Stream<never> = Stream.callback<never>(() =>
	Effect.acquireRelease(
		Effect.sync(() => globalThis.addEventListener?.("beforeunload", askToStay)),
		() => Effect.sync(() => globalThis.removeEventListener?.("beforeunload", askToStay)),
	).pipe(Effect.andThen(Effect.never)),
)
