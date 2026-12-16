import { Effect, Queue, Stream } from "effect"
import { Subscription } from "effect/ui"
import { HtmlSubscription } from "effect/ui/html"

// The page hidden is the last moment a page can count on: a phone that puts the tab away may
// discard it later with no word, and a closed tab is hidden first. So what waits on a timer to be
// sent (words typed, steps drawn) goes at once when the page hides, not when the timer ends.

/**
 * Sends `message` each time the page becomes hidden, and nothing when it shows again.
 *
 * A component has one visibility subscription, so one that also needs to hear the page shown
 * uses `HtmlSubscription.onVisibility` itself.
 *
 *   subscriptions: ($) => [unsent($.model) && whenHidden(Message.PageHidden())]
 */
export const whenHidden = <Msg>(message: Msg): Subscription.Subscription<Msg> =>
	HtmlSubscription.onVisibility((visible: boolean) => (visible ? undefined : message))

// A closed tab, a reload and a page navigated away from say so with `pagehide` and `beforeunload`, and
// a browser that closes a tab need not make it hidden first. Those two are heard as the page hiding is.

let leaving = false

/**
 * Whether the page has said it is going: what is sent now is sent to outlive it. A reload that was
 * not asked about (a "stay" answer) says nothing more, so it is taken back after a moment.
 */
export const pageIsLeaving = (): boolean => leaving

const STAY_AFTER = 1000

const markLeaving = () => {
	leaving = true
}
const markBack = () => {
	leaving = false
}

/** Hears the page going until the returned function is called, and tells `emit` each time. */
const listenForLeaving = (emit: () => void): (() => void) => {
	const goes = () => {
		markLeaving()
		emit()
	}
	const asked = () => {
		goes()
		// a prompt answered with "stay" leaves the page where it was
		setTimeout(markBack, STAY_AFTER)
	}
	globalThis.addEventListener?.("pagehide", goes)
	globalThis.addEventListener?.("beforeunload", asked)
	globalThis.addEventListener?.("pageshow", markBack)
	return () => {
		globalThis.removeEventListener?.("pagehide", goes)
		globalThis.removeEventListener?.("beforeunload", asked)
		globalThis.removeEventListener?.("pageshow", markBack)
	}
}

/** Sends `message` when the page says it is going, and marks it as leaving while it is. */
export const whenLeaving = <Msg>(name: string, message: Msg): Subscription.Subscription<Msg> =>
	Subscription.make(name, "page", () =>
		Stream.callback<Msg>((queue) =>
			Effect.acquireRelease(
				Effect.sync(() => listenForLeaving(() => Queue.offerUnsafe(queue, message))),
				(stop) => Effect.sync(stop),
			),
		),
	)
