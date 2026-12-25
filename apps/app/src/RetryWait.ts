import { Effect } from "effect"

// A line that broke is tried again after a wait that grows. A laptop opened again, or a network
// that is back, is no reason to sit the rest of it out: the browser says so, and it is tried then.

/** Ends when the browser is online again, or the page is shown again. */
const back = Effect.callback<void>((resume) => {
	const online = () => resume(Effect.void)
	const shown = () => {
		if (globalThis.document?.visibilityState === "visible") {
			resume(Effect.void)
		}
	}
	globalThis.addEventListener?.("online", online)
	globalThis.document?.addEventListener?.("visibilitychange", shown)
	return Effect.sync(() => {
		globalThis.removeEventListener?.("online", online)
		globalThis.document?.removeEventListener?.("visibilitychange", shown)
	})
})

/** Waits so many milliseconds before a broken line is tried again, or until the page is back. */
export const waitToRetry = (millis: number): Effect.Effect<void> =>
	back.pipe(Effect.timeoutOrElse({ duration: millis, orElse: () => Effect.void }))
