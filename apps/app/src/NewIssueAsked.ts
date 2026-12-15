import { Subscription } from "effect/ui"
import { Context, Effect, Queue, Stream } from "effect"
import { AppCommand } from "./AppCommand.ts"

// Search's New issue opens the very New issue C opens. Search and the New issue that takes C on a
// page (the shell's NewIssueKey, or an issue list's own, which marks the row it files) sit apart in
// the page, so Search asks here and whichever of them the page has hears it, as a toast's own
// action reaches the page that offered it (the kit's onToastAction).

/** Where asks for a new issue go, and who hears them: one for the whole app. */
export interface NewIssueAsksShape {
	/** asks every New issue listening */
	readonly ask: () => void
	readonly listen: (listener: () => void) => () => void
}

const makeAsks = (): NewIssueAsksShape => {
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

export const NewIssueAsks: Context.Reference<NewIssueAsksShape> =
	Context.Reference<NewIssueAsksShape>("kira/NewIssueAsks", { defaultValue: makeAsks })

/** Ask the page's New issue to open. */
export const AskNewIssue = AppCommand.make("AskNewIssue", { args: {} }, () =>
	Effect.map(Effect.service(NewIssueAsks), (asks) => {
		asks.ask()
	}),
)

/** Hears an ask for a new issue as `message`, for as long as the subscription is asked for. */
export const onNewIssueAsked = <Msg>(message: Msg) =>
	Subscription.make("new-issue-asked", "page", () =>
		Stream.callback<Msg>((queue) =>
			Effect.flatMap(Effect.service(NewIssueAsks), (asks) =>
				Effect.acquireRelease(
					Effect.sync(() => asks.listen(() => Queue.offerUnsafe(queue, message))),
					(stop) => Effect.sync(stop),
				),
			),
		),
	)
