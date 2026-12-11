import * as Domain from "@alchemy.run/domain"
import { Story } from "@alchemy.run/domain/Story"
import { expect, it } from "@effect/vitest"
import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import * as Clock from "../src/Clock.ts"
import { Shard, shardOf } from "../src/Reaction.ts"
import { CurrentStamp, onTheClock, personOnScreen, Stamp } from "../src/Stamp.ts"

// The clock's rules (1.2), on a small offer that lapses a week after it is made unless it is
// taken, paused or made again: ScheduledCommandsAreNeverRefused, SchedulingAgainReplaces and
// TheClockFiresOnTime. The offer exists only here; the clock's first real users come later.

const OfferId = Schema.String

class OfferMade extends Domain.Event("OfferMade", { stamp: Stamp }) {}
class OfferRenewed extends Domain.Event("OfferRenewed", { stamp: Stamp }) {}
class OfferTaken extends Domain.Event("OfferTaken", { stamp: Stamp }) {}
class OfferPaused extends Domain.Event("OfferPaused", { stamp: Stamp }) {}
class OfferLapsed extends Domain.Event("OfferLapsed", { at: Schema.Int, stamp: Stamp }) {}

class NotOpen extends Domain.Rejection("NotOpen", {}) {}

const input = { offerId: OfferId }

class OfferMake extends Domain.Command("OfferMake", {
	middleware: [Clock.SystemEntry],
	input,
	events: [OfferMade],
}) {}
class OfferRenew extends Domain.Command("OfferRenew", {
	middleware: [Clock.SystemEntry],
	input,
	events: [OfferRenewed],
	rejects: [NotOpen],
}) {}
class OfferTake extends Domain.Command("OfferTake", {
	middleware: [Clock.SystemEntry],
	input,
	events: [OfferTaken],
	rejects: [NotOpen],
}) {}
class OfferPause extends Domain.Command("OfferPause", {
	middleware: [Clock.SystemEntry],
	input,
	events: [OfferPaused],
	rejects: [NotOpen],
}) {}
/** Sent only by the clock: no rejections, so Alchemy lets it be scheduled. */
class OfferLapse extends Domain.Command("OfferLapse", {
	middleware: [Clock.SystemEntry],
	input,
	events: [OfferLapsed],
}) {}

const Status = Schema.Literals(["none", "open", "taken", "paused", "lapsed"])

const openOr = (status: typeof Status.Type) =>
	status === "open" ? Effect.void : Effect.fail(new NotOpen())

/** A paused offer would still lapse: only cancelling the lapse keeps it. */
const stillLapses = (status: typeof Status.Type) =>
	status === "open" || status === "paused" ? Effect.void : Effect.fail(new NotOpen())

class Offer extends Domain.Aggregate("Offer", {
	id: OfferId,
	state: Schema.Struct({ status: Status }),
	initial: { status: "none" },
	commands: [OfferMake, OfferRenew, OfferTake, OfferPause, OfferLapse],
	keyOf: (command) => command.offerId,
	decide: {
		OfferMake: Effect.fn(function* () {
			return [new OfferMade({ stamp: yield* CurrentStamp })]
		}),
		OfferRenew: Effect.fn(function* (offer) {
			yield* openOr(offer.status)
			return [new OfferRenewed({ stamp: yield* CurrentStamp })]
		}),
		OfferTake: Effect.fn(function* (offer) {
			yield* openOr(offer.status)
			return [new OfferTaken({ stamp: yield* CurrentStamp })]
		}),
		OfferPause: Effect.fn(function* (offer) {
			yield* openOr(offer.status)
			return [new OfferPaused({ stamp: yield* CurrentStamp })]
		}),
		// Written like any other decide, refusing an offer taken or lapsed; the clock's wrapper
		// records nothing instead.
		OfferLapse: Clock.whenItStillApplies(
			Effect.fn(function* (offer: { readonly status: typeof Status.Type }, _, ctx) {
				yield* stillLapses(offer.status)
				return [
					new OfferLapsed({ at: DateTime.toEpochMillis(ctx.now), stamp: yield* CurrentStamp }),
				]
			}),
		),
	},
	evolve: {
		OfferMade: () => ({ status: "open" as const }),
		OfferRenewed: (offer) => offer,
		OfferTaken: () => ({ status: "taken" as const }),
		OfferPaused: () => ({ status: "paused" as const }),
		OfferLapsed: () => ({ status: "lapsed" as const }),
	},
}) {}

/** An offer lapses a week after it was last made or renewed; pausing it takes the lapse off. */
class LapseOffers extends Domain.Policy("LapseOffers", {
	from: Offer,
	on: [OfferMade, OfferRenewed, OfferPaused],
	key: Shard,
	keyOf: {
		OfferMade: ({ source }) => shardOf(source.id),
		OfferRenewed: ({ source }) => shardOf(source.id),
		OfferPaused: ({ source }) => shardOf(source.id),
	},
}) {}

const LapseOffersLive = LapseOffers.toLayer(
	Effect.gen(function* () {
		const offers = yield* Offer
		return (trigger) =>
			trigger.event._tag === "OfferPaused"
				? Effect.asVoid(Clock.cancel(offers, trigger.source.id, "lapse"))
				: Effect.asVoid(
						// From the event's own time, so a redelivered event schedules the same moment.
						Clock.schedule(offers, new OfferLapse({ offerId: trigger.source.id }), "lapse", {
							at: DateTime.add(trigger.envelope.at, { days: 7 }),
						}),
					)
	}),
)

class Offering extends Domain.Model("Offering", {
	aggregates: [Offer],
	policies: [LapseOffers],
}) {}

const story = Story.make(Offering, {
	layer: LapseOffersLive.pipe(Layer.provideMerge(Domain.VaultTest)),
})

const ada = personOnScreen("ada@example.com")
const offer = Offer.ref("offer-1")
const START = "2026-01-05T09:00:00.000Z"
const daysAfterStart = (days: number) => Date.parse(START) + days * 24 * 60 * 60 * 1000

const isAt = (status: typeof Status.Type) =>
	Story.state(offer, (state) => {
		expect(state.status).toBe(status)
	})

it.effect("TheClockFiresOnTime: a scheduled command fires when it falls due, not before", () =>
	story(
		Story.clock(START),
		Story.provide(CurrentStamp, ada),
		Story.when(new OfferMake({ offerId: offer.id })),
		Story.then(offer, new OfferMade({ stamp: ada })),
		Story.clock(daysAfterStart(7) - 1),
		isAt("open"),
		Story.advance("1 millis"),
		Story.then(offer, new OfferLapsed({ at: daysAfterStart(7), stamp: onTheClock })),
		isAt("lapsed"),
	),
)

it.effect("SchedulingAgainReplaces: the same purpose scheduled again moves it, once", () =>
	story(
		Story.clock(START),
		Story.provide(CurrentStamp, ada),
		Story.when(new OfferMake({ offerId: offer.id })),
		Story.then(offer, new OfferMade({ stamp: ada })),
		Story.advance("5 days"),
		Story.when(new OfferRenew({ offerId: offer.id })),
		Story.then(offer, new OfferRenewed({ stamp: ada })),
		// The first lapse was due now; it was replaced, so nothing fires.
		Story.clock(daysAfterStart(7)),
		isAt("open"),
		Story.clock(daysAfterStart(12)),
		Story.then(offer, new OfferLapsed({ at: daysAfterStart(12), stamp: onTheClock })),
		Story.advance("30 days"),
		isAt("lapsed"),
	),
)

it.effect("a cancelled command never fires", () =>
	story(
		Story.clock(START),
		Story.provide(CurrentStamp, ada),
		Story.when(new OfferMake({ offerId: offer.id })),
		Story.then(offer, new OfferMade({ stamp: ada })),
		Story.when(new OfferPause({ offerId: offer.id })),
		Story.then(offer, new OfferPaused({ stamp: ada })),
		Story.advance("30 days"),
		isAt("paused"),
	),
)

it.effect(
	"ScheduledCommandsAreNeverRefused: one that no longer applies records nothing, refusing nothing",
	() =>
		story(
			Story.clock(START),
			Story.provide(CurrentStamp, ada),
			Story.when(new OfferMake({ offerId: offer.id })),
			Story.then(offer, new OfferMade({ stamp: ada })),
			Story.advance("1 day"),
			Story.when(new OfferTake({ offerId: offer.id })),
			Story.then(offer, new OfferTaken({ stamp: ada })),
			// The lapse still fires a week in; the offer is taken, so it records nothing.
			Story.advance("30 days"),
			isAt("taken"),
		),
)

it.effect("the wrapper turns a refusal into recording nothing, and keeps what applies", () =>
	Effect.gen(function* () {
		const lapse = Clock.whenItStillApplies((open: boolean) =>
			open ? Effect.succeed(["lapsed"]) : Effect.fail(new NotOpen()),
		)
		expect(yield* lapse(false, undefined, undefined)).toEqual([])
		expect(yield* lapse(true, undefined, undefined)).toEqual(["lapsed"])
	}),
)
