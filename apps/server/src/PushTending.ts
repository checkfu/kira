import type { Board } from "@kira/board/Board"
import type { InFront, PushDue, PushNotice } from "@kira/board/Push"
import { Clock, Effect, Option, Schema, Semaphore } from "effect"
import type * as HttpClient from "effect/http/HttpClient"
import type { Clock as Timed } from "./Scheduler.ts"
import type { Sealing } from "./Sealing.ts"
import { makePushKeys, push, PUSH_BYTES, PushKeys } from "./WebPush.ts"

/**
 * Sends each device what the board says it is to be told (Push.ts), behind the answer of whatever
 * made it due: a push service that is slow or down holds up nothing and undoes nothing, and what did
 * not go is still due.
 */

/** How soon the alarm looks for what a pass behind an answer should have sent, had the object stopped. */
const LEFT_AFTER = 30_000
/** Devices sent to at once. */
const AT_ONCE = 8

const storedKeys = Schema.fromJsonString(PushKeys)

/** What a push says to the device's own worker (apps/app/public/push.js), which draws it. */
const pushWords = (
	due: Pick<PushDue, "close"> & { readonly notice: PushNotice | null },
	badge: number,
): string => {
	const said = (close: ReadonlyArray<string>) => {
		const { notice } = due
		return JSON.stringify({
			badge,
			close,
			...(notice === null
				? {}
				: {
						notice: {
							tag: notice.tag,
							title: notice.title,
							body: notice.body,
							path: notice.path,
							answers: notice.answers,
						},
					}),
		})
	}
	let close = due.close
	while (close.length > 0 && new TextEncoder().encode(said(close)).length > PUSH_BYTES) {
		close = close.slice(0, Math.floor(close.length / 2))
	}
	return said(close)
}

/**
 * Whether a push that shows nothing may be sent there. Some push services take a device's leave to
 * notify away for it, so what is over is taken down there with the next notice, or by an open page.
 */
const takesQuiet = (endpoint: string) =>
	["fcm.googleapis.com", "updates.push.services.mozilla.com"].includes(new URL(endpoint).hostname)

const readKeys = (from: Sealing) =>
	Effect.map(from.read("push_keys"), (text) =>
		text === undefined ? undefined : Option.getOrUndefined(Schema.decodeOption(storedKeys)(text)),
	)

export const makePushTending = (
	board: Board,
	sealing: Sealing | undefined,
	web: HttpClient.HttpClient,
	inFront: (person: string) => ReadonlyArray<InFront>,
	behind: (work: Effect.Effect<void>) => Effect.Effect<void>,
) => {
	/** The workspace's pair, or undefined where it has none yet, or none can be kept. */
	const kept = Effect.suspend(() => (sealing === undefined ? Effect.undefined : readKeys(sealing)))
	// asked for by two pages at once, it is still made once
	const making = Semaphore.makeUnsafe(1)
	/**
	 * The pair, made the first time one is asked for. Devices subscribed under another, which this
	 * deployment's key no longer opens, can be reached no more: they are let go, and subscribe again.
	 */
	const keys = Effect.gen(function* () {
		const found = yield* kept
		if (found !== undefined || sealing === undefined) {
			return found
		}
		const fresh = yield* makePushKeys
		yield* Effect.sync(() => {
			board.push.keyLost()
		})
		yield* sealing.keep("push_keys", yield* Effect.orDie(Schema.encodeEffect(storedKeys)(fresh)))
		return fresh
	}).pipe(making.withPermits(1))

	const badgeOf = (who: string, now: number) =>
		board.approvals.open(now).filter((each) => each.for === who).length +
		board.notices.inbox(who).unread.all

	const sendTo = (own: PushKeys, { device, show, seen, close }: PushDue) =>
		Effect.gen(function* () {
			const now = yield* Clock.currentTimeMillis
			const badge = badgeOf(device.person, now)
			const mark = (what: Parameters<Board["push"]["told"]>[1]) =>
				Effect.sync(() => {
					board.push.told(device.id, what, now)
				})
			yield* mark({ shown: [], quiet: seen, closed: [] })
			// oldest first, so the newest is on top; what is over goes with the first of them
			const notices = show.toReversed()
			const [first, ...rest] = notices
			if (first === undefined) {
				if (close.length > 0 && takesQuiet(device.endpoint)) {
					yield* push(web, own, device, pushWords({ notice: null, close }, badge), "low")
					yield* mark({ shown: [], quiet: [], closed: close })
				}
			} else {
				yield* push(web, own, device, pushWords({ notice: first, close }, badge), "high")
				yield* mark({ shown: [first], quiet: [], closed: close })
			}
			for (const notice of rest) {
				yield* push(web, own, device, pushWords({ notice, close: [] }, badge), "high")
				yield* mark({ shown: [notice], quiet: [], closed: [] })
			}
			board.push.reached(device.id)
		}).pipe(
			Effect.catchTags({
				DeviceGone: () =>
					Effect.sync(() => {
						board.push.gone(device.id)
					}),
				NotPushed: ({ why }) =>
					Effect.flatMap(Clock.currentTimeMillis, (now) =>
						Effect.sync(() => {
							board.push.failed(device.id, now)
						}),
					).pipe(
						Effect.andThen(
							Effect.logWarning("push: a device was not told, and is tried again", {
								device: device.id,
								why,
							}),
						),
					),
			}),
		)

	const dueNow = Effect.map(Clock.currentTimeMillis, (now) => board.push.due(now, inFront))

	/** One at a time, so nothing is sent twice; asked for while one runs, it looks once more at the end. */
	let state: "idle" | "sending" | "again" = "idle"
	const pass: Effect.Effect<void> = Effect.suspend(() => {
		if (state !== "idle") {
			state = "again"
			return Effect.void
		}
		state = "sending"
		const look: Effect.Effect<void> = Effect.gen(function* () {
			const own = yield* kept
			if (own !== undefined) {
				yield* Effect.forEach(yield* dueNow, (due) => sendTo(own, due), {
					concurrency: AT_ONCE,
					discard: true,
				})
			}
		}).pipe(
			Effect.andThen(
				Effect.suspend(() => {
					if (state !== "again") {
						return Effect.void
					}
					state = "sending"
					return look
				}),
			),
		)
		return Effect.ensuring(
			look,
			Effect.sync(() => {
				state = "idle"
			}),
		)
	})

	/** Sends what is due behind the answer; nothing is read while nobody has a device on. */
	const tend = Effect.suspend(() => (board.push.any() ? behind(pass) : Effect.void))

	const clock: Timed = {
		name: "notices on devices",
		nextDue: (now) =>
			Effect.gen(function* () {
				// with no pair that opens, no pass can send: the next one waits for a device to subscribe
				if (!board.push.any() || (yield* kept) === undefined) {
					return null
				}
				const retry = board.push.nextRetry()
				const left = board.push
					.due(now, inFront)
					.some(
						({ show, close, device }) =>
							show.length > 0 || (close.length > 0 && takesQuiet(device.endpoint)),
					)
				return left ? Math.min(retry ?? Infinity, now + LEFT_AFTER) : retry
			}),
		tend: () => pass,
	}
	return { keys, tend, clock }
}
export type PushTending = ReturnType<typeof makePushTending>
