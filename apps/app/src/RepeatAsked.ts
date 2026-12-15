import { Context, Effect, Queue, Schema, Stream } from "effect"
import { Subscription } from "effect/ui"
import { AppCommand } from "./AppCommand.ts"

// "Repeat…" in an issue's menu, and Repeat in New issue, open one dialog the shell holds: they ask
// here for an issue and the dialog hears it, as a record's automations are asked for
// (AutomationsOnAsked).

/** The issue to repeat: its id and its title. */
export const RepeatedIssue = Schema.Struct({ id: Schema.String, title: Schema.String })
export type RepeatedIssue = typeof RepeatedIssue.Type

/** Where asks go, and who hears them: one for the whole app. */
export interface RepeatAsksShape {
	readonly ask: (issue: RepeatedIssue) => void
	readonly listen: (listener: (issue: RepeatedIssue) => void) => () => void
}

const makeAsks = (): RepeatAsksShape => {
	const listeners = new Set<(issue: RepeatedIssue) => void>()
	return {
		ask: (issue) => {
			for (const listener of listeners) {
				listener(issue)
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

export const RepeatAsks: Context.Reference<RepeatAsksShape> = Context.Reference<RepeatAsksShape>(
	"kira/RepeatAsks",
	{ defaultValue: makeAsks },
)

/** Ask for the dialog that makes an issue repeat. */
export const AskRepeat = AppCommand.make(
	"AskRepeat",
	{ args: { issue: RepeatedIssue } },
	({ issue }) =>
		Effect.map(Effect.service(RepeatAsks), (asks) => {
			asks.ask(issue)
		}),
)

/** Hears an ask, for as long as the subscription is asked for. */
export const onRepeatAsked = <Msg>(message: (issue: RepeatedIssue) => Msg) =>
	Subscription.make("repeat-asked", "page", () =>
		Stream.callback<Msg>((queue) =>
			Effect.flatMap(Effect.service(RepeatAsks), (asks) =>
				Effect.acquireRelease(
					Effect.sync(() => asks.listen((issue) => Queue.offerUnsafe(queue, message(issue)))),
					(stop) => Effect.sync(stop),
				),
			),
		),
	)

/** What an issue's menu calls it. */
export const REPEAT = { value: "repeat", label: "Repeat…" } as const
