import * as Effect from "effect/Effect"
import * as Stream from "effect/Stream"
import type { Going } from "../src/BackupRecord.ts"
import type { Clock } from "../src/Scheduler.ts"
import { togetherIn } from "../src/Together.ts"

/** Where a workspace's record of its backups is kept, in memory; it outlives the workspace that wrote it. */
export const recordStore = () => {
	let held: Going | undefined
	return {
		get: Effect.sync(() => held),
		put: (value: Going) =>
			Effect.sync(() => {
				held = value
			}),
	}
}

/** The nightly backup's clock for a test of another: never due. */
export const NO_BACKUPS: Clock = {
	name: "nightly backup",
	nextDue: () => Effect.succeed(null),
	tend: () => Effect.void,
}

/** A second bucket for a test of the first alone: it holds nothing and takes everything. */
export const NO_SECOND = {
	list: () => Effect.succeed([]),
	delete: () => Effect.void,
	copy: () => Effect.succeed(true),
}

/** The clock of notices on devices, for a test of another: never due. */
export const NO_PUSHES: Clock = {
	name: "notices on devices",
	nextDue: () => Effect.succeed(null),
	tend: () => Effect.void,
}
/** Nor the small pictures of designs. */
export const NO_THUMBS: Clock = {
	name: "design pictures",
	nextDue: () => Effect.succeed(null),
	tend: () => Effect.void,
}

/** A bucket's writing of a backup as it is read, for a test that keeps its text whole. */
export const writing =
	<E, R>(put: (key: string, text: string) => Effect.Effect<number, E, R>) =>
	(key: string, next: Effect.Effect<string | undefined>): Effect.Effect<number, E, R> =>
		Effect.gen(function* () {
			let text = ""
			for (let more = yield* next; more !== undefined; more = yield* next) {
				text += more
			}
			return yield* put(key, text)
		})

/** A bucket to seed from, holding what it is given by key, over a database that is only a test's. */
export const seedBucket = (
	held: Map<string, string>,
	transaction: <A>(work: () => Promise<A>) => Promise<A> = (work) => work(),
) => ({
	get: (key: string) =>
		Effect.sync(() => {
			const text = held.get(key)
			if (text === undefined) {
				return null
			}
			const bytes = new TextEncoder().encode(text)
			// as a bucket sends it: in stretches that end where they end, in the middle of a letter too
			const stretches = Array.from({ length: Math.ceil(bytes.length / 1000) }, (_, at) =>
				bytes.subarray(at * 1000, (at + 1) * 1000),
			)
			return { text: () => Effect.succeed(text), body: Stream.fromIterable(stretches) }
		}),
	delete: (keys: Array<string>) =>
		Effect.sync(() => {
			for (const key of keys) {
				held.delete(key)
			}
		}),
	together: togetherIn({ transaction }),
	restoring: () => Effect.void,
})
