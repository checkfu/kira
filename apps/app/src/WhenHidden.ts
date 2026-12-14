import type { Subscription } from "effect/ui"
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
