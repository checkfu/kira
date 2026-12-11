import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { CurrentStamp, reactionStamp } from "./Stamp.ts"
import type { Stamp } from "./Stamp.ts"

/**
 * What a reaction is given of the event that caused it: the event, with its stamp, and where it
 * was committed. A policy's trigger is one.
 */
export interface Trigger {
	readonly event: { readonly stamp: Stamp }
	readonly envelope: { readonly stream: string; readonly seq: number }
}

/** An event's id: its stream and its place there, such as `Task/task_1:2`. */
export const eventIdOf = (envelope: Trigger["envelope"]) => `${envelope.stream}:${envelope.seq}`

/**
 * The id of a command a reaction sends: what it is for, then the event that caused it, such as
 * `assign:ada@example.com:Task/task_1:2` (ground rule 13). A redelivered event sends the same id,
 * so the command does nothing twice.
 */
export const reactionCommandId = (trigger: Trigger, purpose: string) =>
	`${purpose}:${eventIdOf(trigger.envelope)}`

/**
 * Send a reaction's command: stamped from the event that caused it (StampFollowsTheCause), with
 * an id built from that event and what the command is for. The only way a reaction stamps a
 * command.
 *
 *   yield* react(trigger, `assign:${person}`, (options) =>
 *     assigning.send(new TaskAssign({ ... }), options))
 */
export const react = <A, E, R>(
	trigger: Trigger,
	purpose: string,
	send: (options: { readonly commandId: string }) => Effect.Effect<A, E, R>,
	options: { readonly handsToAnAgent?: boolean } = {},
): Effect.Effect<A, E, Exclude<R, CurrentStamp>> =>
	send({ commandId: reactionCommandId(trigger, purpose) }).pipe(
		Effect.provideService(
			CurrentStamp,
			reactionStamp(trigger.event.stamp, eventIdOf(trigger.envelope), options),
		),
	)

/**
 * How many partitions a reaction or a list keyed by shard has. Reactions and lists are keyed by
 * member, by agent, or by one of these, never one per record (ground rule 13): each new
 * partition costs its first event about two seconds.
 */
export const SHARDS = 16

/** One of the 16 shards: `shard-0` to `shard-15`. */
export const Shard = Schema.String.check(Schema.isPattern(/^shard-(?:[0-9]|1[0-5])$/u))
export type Shard = typeof Shard.Type

/** The shard an id falls in: the same one every time (FNV-1a over its characters). */
export const shardOf = (id: string): Shard => {
	let hash = 0x81_1c_9d_c5
	for (let i = 0; i < id.length; i++) {
		hash ^= id.charCodeAt(i)
		hash = Math.imul(hash, 0x01_00_01_93)
	}
	return `shard-${(hash >>> 0) % SHARDS}`
}
