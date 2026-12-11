import { Command, Subscription, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Clock, Effect, Ref, Schema, Stream } from "effect"
import { WORKSPACE } from "@kira/core/Workspace"
import { WorkspaceApi } from "@kira/domain/WorkspaceApi.api"
import { RefreshIssues } from "./Kira.ts"

const LiveIssuesMessage = UiSchema.TaggedEnum({ Pulsed: {}, Refreshed: {} })

/** How long a burst (an import, an agent filing a batch) gets to finish before the lists read. */
const SETTLE = 400
/** The shortest and longest wait between two reads while changes keep coming. */
const FIRST_GAP = 1000
const LONGEST_GAP = 30_000

/**
 * One tick a little after a change, and while changes keep coming, ticks
 * further and further apart. A read asked for again before it answers starts
 * over, so reading on every change of a long import would never show
 * anything. Doubling the wait gives the read room whatever it costs, and the
 * first quiet spell brings the wait back down.
 */
const paced = <A, E, R>(changes: Stream.Stream<A, E, R>) =>
	Stream.unwrap(
		Effect.map(Ref.make({ last: 0, gap: FIRST_GAP }), (state) =>
			changes.pipe(
				// Changes that arrive during a wait are one change: the next read sees them all.
				Stream.buffer({ capacity: 1, strategy: "dropping" }),
				Stream.mapEffect(() =>
					Effect.gen(function* () {
						const now = yield* Clock.currentTimeMillis
						const { last, gap } = yield* Ref.get(state)
						const steady = now - last < gap * 2
						const wait = Math.max(SETTLE, last + gap - now)
						yield* Effect.sleep(wait)
						yield* Ref.set(state, {
							last: now + wait,
							gap: steady ? Math.min(gap * 2, LONGEST_GAP) : FIRST_GAP,
						})
					}),
				),
			),
		),
	)

/**
 * Keeps every list of issues fresh. Lists hold a few pages, not the whole
 * workspace, so nothing pushes them a change someone else made. The pulse
 * ticks on every change to any issue; a moment after it does, the lists on
 * screen read their pages again, less often while changes keep coming. It shows nothing.
 */
export const LiveIssues = Html.component({
	name: "LiveIssues",
	model: Schema.Struct({}),
	message: LiveIssuesMessage,
}).make({
	init: () => ({}),
	subscriptions: () => [
		Subscription.make("issue-pulse", WORKSPACE, (key) =>
			Stream.unwrap(
				Effect.map(Effect.service(WorkspaceApi.Client), (api) => api.IssuePulse.watch(key)),
			).pipe(
				// The first is where the pulse stands now, not a change.
				Stream.drop(1),
				paced,
				Stream.map(() => LiveIssuesMessage.Pulsed()),
				// The connection dropped: the lists refetch when asked for again.
				Stream.catchCause(() => Stream.empty),
			),
		),
	],
	update: ($, message) =>
		LiveIssuesMessage.match(message, {
			Pulsed: () =>
				$.set($.model).run(RefreshIssues.make({}).pipe(Command.as(LiveIssuesMessage.Refreshed()))),
			Refreshed: () => $.model,
		}),
	view: (h) => h.span.attrs({ hidden: "" }),
})
