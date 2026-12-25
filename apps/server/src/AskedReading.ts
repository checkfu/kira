import type { AskedLife } from "@kira/board/BotAsks"
import { askedSettled } from "@kira/board/DoorAsked"
import type { AskedReading } from "@kira/board/DoorAsked"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import type { Checkfu } from "./Checkfu.ts"

/** ASKED_AGAIN_AFTER: how often a bot that is waited for is looked at again, in ms. */
const ASKED_AGAIN_AFTER = 2000

/**
 * A conversation an app started, read until its bot is done or `wait` seconds are over. `look` admits
 * the caller anew each time, so one its person turns off meanwhile is answered no more. Undefined
 * where the agent service could not be read.
 */
export const askedReading = <E, R>(
	read: Checkfu["askedSince"],
	look: Effect.Effect<{ readonly life: AskedLife; readonly after: number }, E, R>,
	wait: number,
): Effect.Effect<AskedReading | undefined, E, R> =>
	Effect.gen(function* () {
		const until = (yield* Clock.currentTimeMillis) + wait * 1000
		let reading: AskedReading | undefined
		let going = true
		while (going) {
			const { life, after } = yield* look
			reading =
				life._tag === "Running"
					? yield* Effect.orElseSucceed(read(life.run, after), () => undefined)
					: undefined
			const left = until - (yield* Clock.currentTimeMillis)
			going = !askedSettled(life, reading) && left > 0
			if (going) {
				yield* Effect.sleep(Math.min(left, ASKED_AGAIN_AFTER))
			}
		}
		return reading
	})
