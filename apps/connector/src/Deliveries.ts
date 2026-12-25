import type { SayOutcome } from "@kira/wire/Machine"
import { Deferred, Effect, HashMap, Option, Ref } from "effect"

type Receipt =
	| { readonly _tag: "Pending" }
	| { readonly _tag: "Uncertain" }
	| { readonly _tag: "Confirmed" }

/** Nothing of it was given to the agent, and why, in words for its person. */
export interface NotGiven {
	readonly _tag: "NotGiven"
	readonly why: string
}
/** What a message came to. */
export type Came = SayOutcome | NotGiven

export interface Attempt {
	/** The name kira gave the message, by which it is taken once. */
	readonly id: string
	readonly dispatch: Effect.Effect<boolean>
	/** Turns it away before it was dispatched: kira may send it again under its name. */
	readonly refuse: (not: NotGiven) => Effect.Effect<void>
	readonly confirm: Effect.Effect<void>
	readonly ended: Effect.Effect<void>
	readonly answer: Effect.Effect<Came>
}

/** One sign-in, including replacement bridges. No prompt, file or waiting fiber lives in this map. */
export const makeDeliveries = Effect.gen(function* () {
	const receipts = yield* Ref.make(HashMap.empty<string, Receipt>())
	return (session: string, id: string, submit: (attempt: Attempt) => Effect.Effect<Came>) =>
		Effect.uninterruptibleMask((restore) =>
			Effect.gen(function* () {
				const key = JSON.stringify([session, id])
				// A late callback can only change the receipt its own attempt installed.
				const pending = { _tag: "Pending" } as const
				const uncertain = { _tag: "Uncertain" } as const
				const previous = yield* Ref.modify(receipts, (all) => {
					const held = Option.getOrUndefined(HashMap.get(all, key))
					return [held, held === undefined ? HashMap.set(all, key, pending) : all] as const
				})
				if (previous !== undefined) {
					return previous._tag === "Confirmed" ? ("sent" as const) : ("failed" as const)
				}
				const reply = yield* Deferred.make<Came>()
				const replace = (before: Receipt, after: Receipt | null) =>
					Ref.modify(receipts, (all) => {
						if (Option.getOrUndefined(HashMap.get(all, key)) !== before) {
							return [false, all] as const
						}
						return [
							true,
							after === null ? HashMap.remove(all, key) : HashMap.set(all, key, after),
						] as const
					})
				const release = replace(pending, null)
				const attempt: Attempt = {
					id,
					dispatch: replace(pending, uncertain),
					refuse: (not) =>
						Effect.flatMap(release, (clean) =>
							clean ? Effect.asVoid(Deferred.succeed(reply, not)) : Effect.void,
						),
					confirm: Effect.uninterruptible(
						Effect.flatMap(replace(uncertain, { _tag: "Confirmed" }), (confirmed) =>
							confirmed ? Effect.asVoid(Deferred.succeed(reply, "sent")) : Effect.void,
						),
					),
					ended: Effect.flatMap(release, (clean) =>
						Effect.asVoid(Deferred.succeed(reply, clean ? "no_terminal" : "failed")),
					),
					answer: Deferred.await(reply),
				}
				// A turn can outlive the relay's 70-second wait. The runner can still confirm it later.
				return yield* restore(
					submit(attempt).pipe(
						Effect.timeoutOrElse({
							duration: "60 seconds",
							orElse: () => Effect.succeed("failed" as const),
						}),
					),
				).pipe(Effect.ensuring(release))
			}),
		)
})
export type Deliveries = Effect.Success<typeof makeDeliveries>
