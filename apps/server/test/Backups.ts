import * as Effect from "effect/Effect"
import type { Going } from "../src/BackupRecord.ts"
import type { Clock } from "../src/Scheduler.ts"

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
