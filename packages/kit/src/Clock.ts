import type * as Domain from "@alchemy.run/domain"
import type {
	AnyDefinition,
	Client,
	InstanceOf,
	Schedulable,
	Target,
} from "@alchemy.run/domain/Aggregate"
import type * as DateTime from "effect/DateTime"
import type * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as RpcMiddleware from "effect/rpc/RpcMiddleware"
import { Unauthorized } from "./Refusal.ts"
import { CurrentStamp, onTheClock } from "./Stamp.ts"

/**
 * The clock: anything that happens at a time is a command scheduled on the record itself, as a
 * Durable Object alarm (Alchemy's `schedule`), under a fixed id that names what it is for, such
 * as `expire`. The id is the record's own, so scheduling it again replaces the earlier one, and
 * cancelling it takes it off.
 *
 * A scheduled command is never refused: Alchemy schedules only commands that declare no
 * rejections, and `whenItStillApplies` turns a refusal into recording nothing.
 *
 * Not measured yet: how late an alarm fires on Cloudflare. Stories run on a clock they control,
 * so they prove a command fires when it falls due, not the drift of the real alarm.
 */

/** When a scheduled command falls due: at a time, or after a while from now. */
export type When = { readonly at: DateTime.Utc } | { readonly after: Duration.Input }

/**
 * The system's entry at the gate. A command only the clock (or a reaction) sends lists it as its
 * middleware: its `decide` may read the stamp, and the stamp it reads is the one the command was
 * scheduled with, `onTheClock`. Nobody from outside comes in this way: `SystemEntryLive`
 * refuses every call that reaches it through an Api.
 */
export class SystemEntry extends RpcMiddleware.Service<SystemEntry, { provides: CurrentStamp }>()(
	"Kit/SystemEntry",
	{ error: Unauthorized },
) {}

/** No call from outside comes in through the system's entry. */
export const SystemEntryLive = Layer.succeed(SystemEntry, () => Effect.fail(new Unauthorized()))

/**
 * Schedule a command on its record, to send at a time, stamped as the system on the clock. The
 * purpose is the command's id on that record, such as `expire`: scheduling the same purpose
 * again replaces the earlier one, pending or already run.
 *
 *   yield* Clock.schedule(invites, new InviteExpire({ inviteId }), "expire", { after: "7 days" })
 */
export const schedule = <Def extends AnyDefinition, Cmd extends InstanceOf<Schedulable<Def>>>(
	client: Client<Def>,
	command: Cmd,
	purpose: string,
	when: When,
): Effect.Effect<Domain.Aggregate.ScheduleReceipt> =>
	client
		.schedule(command, { commandId: purpose, ...when })
		.pipe(Effect.provideService(CurrentStamp, onTheClock))

/** Move a scheduled command to a new time: `schedule` again under the same purpose. */
export const replace = schedule

/**
 * Take a scheduled command off its record, by its purpose. Succeeds with whether it was still
 * pending: `false` when it already ran, was cancelled before, or was never scheduled.
 */
export const cancel = <Def extends AnyDefinition>(
	client: Client<Def>,
	target: Target<Def>,
	purpose: string,
): Effect.Effect<boolean> =>
	client.unschedule(target, purpose).pipe(
		Effect.as(true),
		Effect.catchTags({
			AlreadyExecuted: () => Effect.succeed(false),
			AlreadyCancelled: () => Effect.succeed(false),
			NotScheduled: () => Effect.succeed(false),
		}),
	)

/**
 * A scheduled command's `decide`, never refused: written like any other, failing with a refusal
 * when the command no longer applies (the invite was accepted, the record archived), and
 * recording nothing instead when it does.
 *
 *   decide: { InviteExpire: Clock.whenItStillApplies(Effect.fn(function* (invite, command) { ... })) }
 */
export const whenItStillApplies =
	<S, C, X, Ev, E, R>(
		decide: (state: S, command: C, ctx: X) => Effect.Effect<ReadonlyArray<Ev>, E, R>,
	) =>
	(state: S, command: C, ctx: X): Effect.Effect<ReadonlyArray<Ev>, never, R> =>
		Effect.orElseSucceed(decide(state, command, ctx), () => [])
