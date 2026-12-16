import { Subscription } from "effect/ui"
import { Effect, Queue, Stream } from "effect"
import type { Context } from "effect"

// A page that must hear Search ask for something of it (a New issue, a relation) sits apart from
// Search in the page, so Search asks here and whichever of them the page has hears it, as a toast's
// own action reaches the page that offered it (the kit's onToastAction). One shape for every such
// ask that carries nothing: each names its own, so one does not wake another's.

/** Where asks go, and who hears them: one for the whole app. */
export interface AsksShape {
	/** asks every one listening */
	readonly ask: () => void
	readonly listen: (listener: () => void) => () => void
}

export const makeAsks = (): AsksShape => {
	const listeners = new Set<() => void>()
	return {
		ask: () => {
			for (const listener of listeners) {
				listener()
			}
		},
		listen: (listener) => {
			listeners.add(listener)
			return () => {
				listeners.delete(listener)
			}
		},
	}
}

/** The ask: every listener hears it. */
export const askOf = (asks: Context.Reference<AsksShape>) =>
	Effect.map(Effect.service(asks), (each) => {
		each.ask()
	})

/** Hears an ask as `message`, for as long as the subscription is asked for. */
export const onAsked = <Msg>(asks: Context.Reference<AsksShape>, name: string, message: Msg) =>
	Subscription.make(name, "page", () =>
		Stream.callback<Msg>((queue) =>
			Effect.flatMap(Effect.service(asks), (each) =>
				Effect.acquireRelease(
					Effect.sync(() => each.listen(() => Queue.offerUnsafe(queue, message))),
					(stop) => Effect.sync(stop),
				),
			),
		),
	)
