import { Command, Subscription, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Clock, Effect, Option, Ref, Schema, Stream } from "effect"
import { RefreshAll } from "./Kira.ts"
import { Pulses } from "./PulseLine.ts"
import type { Pulse } from "./PulseLine.ts"

/** The calls whose answers stand as they were, which a reading leaves alone. */
const Kept = Schema.Array(Schema.String)
const LiveIssuesMessage = UiSchema.TaggedEnum({ Pulsed: { kept: Kept }, Read: {} })
/** `owed`: what the reading after this one leaves alone, or null while no change came meanwhile. */
const Reads = Schema.Union([
	Schema.TaggedStruct("Resting", {}),
	Schema.TaggedStruct("Reading", { owed: Schema.NullOr(Kept) }),
])
const RESTING = { _tag: "Resting" } as const satisfies typeof Reads.Type

/** How long a burst (an import, a bot filing a batch) gets to finish before the lists read. */
const SETTLE = 400
/** The shortest and longest wait between two reads while changes keep coming. */
const FIRST_GAP = 1000
const LONGEST_GAP = 10_000

/**
 * One tick a little after a change, and while changes keep coming, ticks
 * further and further apart, so a long import costs the workspace a few reads and not one for each
 * of its changes. The first quiet spell brings the wait back down.
 *
 * Changes "keep coming" when more arrive before the page has read the first, up to the moment it
 * reads: faster than a person makes them, as an import's do. A person's own changes are not that,
 * even a row a second, so their page stays about a second behind what someone else does beside them.
 * How long the page itself waits must not say it: any change falls in a long wait, so a page that
 * had grown slow in a burst stayed ten seconds behind for as long as anyone worked. For the same
 * reason a long wait ends as soon as no change came for a second.
 */
export const paced = <A, E, R>(changes: Stream.Stream<A, E, R>) =>
	Stream.unwrap(
		Effect.map(Ref.make({ last: 0, gap: FIRST_GAP, latest: 0 }), (state) => {
			const burstOver: Effect.Effect<void> = Effect.gen(function* () {
				const now = yield* Clock.currentTimeMillis
				const { last, gap, latest } = yield* Ref.get(state)
				const left = gap === FIRST_GAP ? 0 : Math.min(last + gap, latest + FIRST_GAP) - now
				if (left > 0) {
					yield* Effect.sleep(left)
					yield* burstOver
				}
			})
			return changes.pipe(
				Stream.mapEffect(() =>
					Effect.tap(Clock.currentTimeMillis, (latest) =>
						Ref.update(state, (before) => ({ ...before, latest })),
					),
				),
				// changes that arrive during a wait are one change, and the newest stands for them: it says
				// whether any came after the read
				Stream.buffer({ capacity: 1, strategy: "sliding" }),
				// one from before the last read was in it
				Stream.filterEffect((arrived) => Effect.map(Ref.get(state), ({ last }) => arrived >= last)),
				Stream.mapEffect((arrived) =>
					Effect.gen(function* () {
						const began = yield* Clock.currentTimeMillis
						const { last } = yield* Ref.get(state)
						yield* Effect.sleep(Math.max(SETTLE, last + FIRST_GAP - began))
						yield* burstOver
						const now = yield* Clock.currentTimeMillis
						yield* Ref.update(state, ({ gap, latest }) => ({
							last: now,
							latest,
							gap:
								latest > arrived && now - latest < FIRST_GAP
									? Math.min(gap * 2, LONGEST_GAP)
									: FIRST_GAP,
						}))
					}),
				),
			)
		}),
	)

/**
 * How long a page goes on leaving alone what no change touched. An answer can also rest on the
 * clock, or on what another service says, which no change tells: once a minute, while changes come,
 * everything is read again.
 */
const ALL_AGAIN = 60_000

/**
 * What to leave alone at each reading: what every change since the last one left as it was. A
 * reading with no change since the last is none at all.
 */
export const unread = <E, R>(pulses: Stream.Stream<Pulse, E, R>) =>
	Stream.unwrap(
		Effect.map(Ref.make({ owed: Option.none<ReadonlySet<string>>(), all: 0 }), (state) =>
			pulses.pipe(
				Stream.tap(({ kept }) =>
					Ref.update(state, ({ owed, all }) => ({
						all,
						owed: Option.some(
							Option.match(owed, {
								onNone: () => new Set(kept),
								onSome: (before) => new Set(kept.filter((read) => before.has(read))),
							}),
						),
					})),
				),
				paced,
				Stream.mapEffect(() =>
					Effect.flatMap(Clock.currentTimeMillis, (now) =>
						Ref.modify(state, ({ owed, all }) => {
							const whole = now - all >= ALL_AGAIN
							return [
								Option.map(owed, (kept) => (whole ? [] : [...kept])),
								{ owed: Option.none(), all: whole && Option.isSome(owed) ? now : all },
							]
						}),
					),
				),
				Stream.flatMap(Option.match({ onNone: () => Stream.empty, onSome: Stream.succeed })),
			),
		),
	)

/**
 * Keeps what the screens show fresh. Lists hold a few pages, not the whole
 * workspace, so nothing pushes them a change someone else made. The
 * workspace pushes its pulse when anything changes (or the page asks for it
 * while its socket is down); a moment after it moves, the screens read again,
 * less often while changes keep coming. It shows nothing.
 *
 * A read asked for again before it answers starts over. So a change that comes while the screens
 * read waits for them to end, and one more reading then takes in all that came: read at each, a
 * list whose answer takes longer than the changes are apart (a busy bot, a slow connection) never
 * showed anything new. A read that takes longer than the longest wait is not waited for.
 */
export const LiveIssues = Html.component({
	name: "LiveIssues",
	model: Schema.Struct({ reads: Reads }),
	message: LiveIssuesMessage,
}).make({
	init: () => ({ reads: RESTING }),
	subscriptions: () => [
		Subscription.make("pulse", "workspace", () =>
			Stream.unwrap(Effect.service(Pulses)).pipe(
				// The first pulse can already include changes made after the initial reads.
				unread,
				Stream.map((kept) => LiveIssuesMessage.Pulsed({ kept })),
			),
		),
	],
	update: ($, message) => {
		const read = (kept: ReadonlyArray<string>) =>
			$.set({ reads: { _tag: "Reading", owed: null } }).run(
				RefreshAll.make({ kept }).pipe(
					Command.as(LiveIssuesMessage.Read()),
					Command.afterRefetch(LONGEST_GAP),
				),
			)
		const { reads } = $.model
		return LiveIssuesMessage.match(message, {
			Pulsed: ({ kept }) =>
				reads._tag === "Resting"
					? read(kept)
					: $.set({
							reads: {
								_tag: "Reading",
								owed: reads.owed === null ? kept : reads.owed.filter((call) => kept.includes(call)),
							},
						}),
			Read: () =>
				reads._tag === "Resting" || reads.owed === null
					? $.set({ reads: RESTING })
					: read(reads.owed),
		})
	},
	view: (h) => h.span.attrs({ hidden: "" }),
})
