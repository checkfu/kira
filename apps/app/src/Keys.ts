import type { Cause } from "effect"
import { Effect, Queue, Stream } from "effect"

/** Typing somewhere: most keys belong to the field there. */
export const typing = () =>
	document.activeElement?.matches(
		"input, textarea, select, [contenteditable]:not([contenteditable='false'])",
	) === true

/** The platform's command key is down: ⌘ on a Mac, Ctrl elsewhere. */
export const commandKey = (event: KeyboardEvent) =>
	navigator.platform.startsWith("Mac") ? event.metaKey : event.ctrlKey

const listenerFor =
	(queue: Queue.Queue<void, Cause.Done>, wanted: (event: KeyboardEvent) => boolean) =>
	(event: KeyboardEvent) => {
		if (!event.repeat && wanted(event)) {
			event.preventDefault()
			Queue.offerUnsafe(queue, undefined)
		}
	}

/** Each press anywhere on the page of a key `wanted` picks out, which the page then doesn't act on. */
export const presses = (wanted: (event: KeyboardEvent) => boolean) =>
	Stream.callback<void>((queue) =>
		Effect.acquireRelease(
			Effect.sync(() => {
				const listener = listenerFor(queue, wanted)
				document.addEventListener("keydown", listener)
				return listener
			}),
			(listener) => Effect.sync(() => document.removeEventListener("keydown", listener)),
		),
	)
