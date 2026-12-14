import { Command, Subscription, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Clock, Effect, Ref, Schema, Stream } from "effect"
import { RefreshAll } from "./Kira.ts"
import { Pulses } from "./PulseLine.ts"

const LiveIssuesMessage = UiSchema.TaggedEnum({ Pulsed: {}, Refreshed: {} })

/** How long a burst (an import, a bot filing a batch) gets to finish before the lists read. */
const SETTLE = 400
/** The shortest and longest wait between two reads while changes keep coming. */
const FIRST_GAP = 1000
const LONGEST_GAP = 10_000

/**
 * One tick a little after a change, and while changes keep coming, ticks
 * further and further apart. A read asked for again before it answers starts
 * over, so reading on every change of a long import would never show
 * anything. Doubling the wait gives the read room whatever it costs, and the
 * first quiet spell brings the wait back down.
 *
 * Changes "keep coming" when one arrives before the wait since the last read is over: faster
 * than the page reads. A person's own changes a second or two apart are not that, so typing a
 * few rows does not make the page slow to show what someone else then does. (It did: the rule
 * was twice the wait, which a person's own pace met, and a quiet spell had to last twice the
 * wait, up to a minute, to undo it.)
 */
export const paced = <A, E, R>(changes: Stream.Stream<A, E, R>) =>
	Stream.unwrap(
		Effect.map(Ref.make({ last: 0, gap: FIRST_GAP }), (state) =>
			changes.pipe(
				// Changes that arrive during a wait are one change: the next read sees them all.
				Stream.buffer({ capacity: 1, strategy: "dropping" }),
				Stream.mapEffect(() =>
					Effect.gen(function* () {
						const now = yield* Clock.currentTimeMillis
						const { last, gap } = yield* Ref.get(state)
						const steady = now - last < gap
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
 * Keeps what the screens show fresh. Lists hold a few pages, not the whole
 * workspace, so nothing pushes them a change someone else made. The
 * workspace pushes its pulse when anything changes (or the page asks for it
 * while its socket is down); a moment after it moves, the screens read again,
 * less often while changes keep coming. It shows nothing.
 */
export const LiveIssues = Html.component({
	name: "LiveIssues",
	model: Schema.Struct({}),
	message: LiveIssuesMessage,
}).make({
	init: () => ({}),
	subscriptions: () => [
		Subscription.make("pulse", "workspace", () =>
			Stream.unwrap(Effect.service(Pulses)).pipe(
				// The first is where the pulse stands now, not a change.
				Stream.drop(1),
				paced,
				Stream.map(() => LiveIssuesMessage.Pulsed()),
			),
		),
	],
	update: ($, message) =>
		LiveIssuesMessage.match(message, {
			Pulsed: () =>
				$.set($.model).run(RefreshAll.make({}).pipe(Command.as(LiveIssuesMessage.Refreshed()))),
			Refreshed: () => $.model,
		}),
	view: (h) => h.span.attrs({ hidden: "" }),
})
