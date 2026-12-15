import { RunOn } from "@kira/board/AutomationHere"
import { Context, Effect, Queue, Schema, Stream } from "effect"
import { Subscription } from "effect/ui"
import { AppCommand } from "./AppCommand.ts"
import type { AppRoute } from "./routes.ts"

// "Run automation…" in a record's menu, and in Search on a record's page, opens one dialog the
// shell holds. The menus and the dialog sit apart in the page, so a menu asks here for a record and
// the dialog hears it, as Search asks for a new issue (NewIssueAsked).

/** A record automations can be run on, by its type and its id. */
export const OnRecord = Schema.Struct({ on: RunOn, record: Schema.String })
export type OnRecord = typeof OnRecord.Type

/** Where asks go, and who hears them: one for the whole app. */
export interface AutomationsOnAsksShape {
	readonly ask: (of: OnRecord) => void
	readonly listen: (listener: (of: OnRecord) => void) => () => void
}

const makeAsks = (): AutomationsOnAsksShape => {
	const listeners = new Set<(of: OnRecord) => void>()
	return {
		ask: (of) => {
			for (const listener of listeners) {
				listener(of)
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

export const AutomationsOnAsks: Context.Reference<AutomationsOnAsksShape> =
	Context.Reference<AutomationsOnAsksShape>("kira/AutomationsOnAsks", { defaultValue: makeAsks })

/** Ask for a record's automations to be shown. */
export const AskAutomationsOn = AppCommand.make(
	"AskAutomationsOn",
	{ args: { of: OnRecord } },
	({ of }) =>
		Effect.map(Effect.service(AutomationsOnAsks), (asks) => {
			asks.ask(of)
		}),
)

/** Hears an ask for a record's automations, for as long as the subscription is asked for. */
export const onAutomationsAsked = <Msg>(message: (of: OnRecord) => Msg) =>
	Subscription.make("automations-on-asked", "page", () =>
		Stream.callback<Msg>((queue) =>
			Effect.flatMap(Effect.service(AutomationsOnAsks), (asks) =>
				Effect.acquireRelease(
					Effect.sync(() => asks.listen((of) => Queue.offerUnsafe(queue, message(of)))),
					(stop) => Effect.sync(stop),
				),
			),
		),
	)

/** What the menus and Search call it. */
export const RUN_AUTOMATION = { value: "run-automation", label: "Run automation…" } as const

/** The record a page is of, where its address holds the id: an issue's holds its key instead. */
export const recordOfRoute = (route: typeof AppRoute.Type): OnRecord | null => {
	switch (route._tag) {
		case "Project":
		case "ProjectIssues":
		case "OldProjectUpdates":
		case "ProjectDocs":
			return { on: "project", record: route.params.id }
		case "Doc":
			return { on: "doc", record: route.params.id }
		case "Design":
			return { on: "design", record: route.params.id }
		case "Whiteboard":
			return { on: "whiteboard", record: route.params.id }
		case "Table":
			return { on: "table", record: route.params.id }
		case "Row":
			return { on: "row", record: route.params.id }
		case "Channel":
			return { on: "channel", record: route.params.id }
		default:
			return null
	}
}
