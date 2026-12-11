import { assert, describe, it } from "@effect/vitest"
import { Email } from "@kira/core/Email"
import { MEMBER_HEADER, PUSH_GAP, pulses } from "@kira/core/Pulse"
import type { Pulse, PulseSignal } from "@kira/core/Pulse"
import { ACTOR_HEADER, AGENT_HEADER } from "@kira/core/Session.middleware"
import type * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as Headers from "effect/http/Headers"
import * as Queue from "effect/Queue"
import * as Ref from "effect/Ref"
import * as Stream from "effect/Stream"
import { TestClock } from "effect/testing"
import { admit, pushAt, pushPulses } from "../src/Pulse.ts"
import type { PulseSocket } from "../src/Pulse.ts"

const ada = Email.make("ada@example.com")
const bob = Email.make("bob@example.com")
const members = new Set<string>([ada, bob])
const isMember = (email: Email) => Effect.succeed(members.has(email))

const admitted = (headers: Record<string, string>) =>
	Effect.exit(admit(Headers.fromInput(headers), isMember))

describe("RoomsAdmitOnlyMembers", () => {
	it.effect("admits a member, as the person the gate read", () =>
		Effect.gen(function* () {
			// What the client says about who it is changes nothing.
			const exit = yield* admitted({ [ACTOR_HEADER]: ada, [MEMBER_HEADER]: bob })
			assert.deepStrictEqual(exit, Exit.succeed(ada))
		}),
	)

	it.effect("refuses a page with no person signed in", () =>
		Effect.gen(function* () {
			// A member named by the client alone is no one.
			const refused = yield* Effect.flip(
				admit(Headers.fromInput({ [MEMBER_HEADER]: ada }), isMember),
			)
			assert.strictEqual(refused.status, 401)
		}),
	)

	it.effect("refuses a person who is not a member, and any agent", () =>
		Effect.gen(function* () {
			const stranger = yield* Effect.flip(
				admit(Headers.fromInput({ [ACTOR_HEADER]: "eve@example.com" }), isMember),
			)
			assert.strictEqual(stranger.status, 403)
			const agent = yield* Effect.flip(
				admit(Headers.fromInput({ [ACTOR_HEADER]: ada, [AGENT_HEADER]: "agent_1" }), isMember),
			)
			assert.strictEqual(agent.status, 403)
		}),
	)
})

/** A socket that records what it was sent. */
const socket = (member: string, last: Pulse | null) => {
	const sent: Array<Pulse> = []
	let shown = last
	const fake: PulseSocket = {
		member,
		get last() {
			return shown
		},
		send: (pulse) =>
			Effect.sync(() => {
				sent.push(pulse)
				shown = pulse
			}),
	}
	return { fake, sent }
}

describe("PulseIsPerMember", () => {
	it.effect("sends each socket its own member's pulse, only when it moved", () =>
		Effect.gen(function* () {
			const pulseOf = new Map<string, Pulse>([
				[ada, { history: 7 }],
				[bob, { history: 3 }],
			])
			const reads: Array<string> = []
			const read = (member: string) =>
				Effect.sync(() => {
					reads.push(member)
					return pulseOf.get(member) ?? { history: 0 }
				})
			const adaPhone = socket(ada, { history: 5 })
			const adaLaptop = socket(ada, { history: 7 })
			const bobs = socket(bob, { history: 2 })
			const sockets = [adaPhone.fake, adaLaptop.fake, bobs.fake]
			yield* pushPulses(sockets, read)
			// One read per member with a page open, however many pages.
			assert.deepStrictEqual(reads.toSorted(), [ada, bob])
			assert.deepStrictEqual(adaPhone.sent, [{ history: 7 }])
			assert.deepStrictEqual(adaLaptop.sent, [], "unchanged, so not sent")
			assert.deepStrictEqual(bobs.sent, [{ history: 3 }])

			// Only Bob's moves: only Bob's socket hears of it.
			pulseOf.set(bob, { history: 4 })
			yield* pushPulses(sockets, read)
			assert.deepStrictEqual(adaPhone.sent, [{ history: 7 }])
			assert.deepStrictEqual(bobs.sent, [{ history: 3 }, { history: 4 }])
		}),
	)

	it.effect("a member whose pulse cannot be read waits for the next push", () =>
		Effect.gen(function* () {
			const ann = socket(ada, null)
			const bobs = socket(bob, null)
			yield* pushPulses([ann.fake, bobs.fake], (member) =>
				member === ada ? Effect.fail("down") : Effect.succeed({ history: 1 }),
			)
			assert.deepStrictEqual(ann.sent, [])
			assert.deepStrictEqual(bobs.sent, [{ history: 1 }])
		}),
	)

	it("writes close together become one push, at most 4 a second", () => {
		assert.strictEqual(pushAt(10_000, 0), 10_000)
		assert.strictEqual(pushAt(10_100, 10_000), 10_000 + PUSH_GAP)
		assert.isAtMost(1000 / PUSH_GAP, 4)
	})
})

describe("PollOnlyWhenPushIsDown", () => {
	it.effect("asks every 3 s (20 s hidden) only while the socket is down", () =>
		Effect.gen(function* () {
			const serverUp = yield* Ref.make(true)
			const hidden = yield* Ref.make(false)
			const reads = yield* Ref.make(0)
			let current: Queue.Queue<PulseSignal, Cause.Done> | undefined
			const connect = Stream.unwrap(
				Effect.map(Ref.get(serverUp), (up) =>
					up
						? Stream.callback<PulseSignal>((queue) =>
								Effect.sync(() => {
									current = queue
									Queue.offerUnsafe(queue, { _tag: "Opened" })
									Queue.offerUnsafe(queue, { _tag: "Pulsed", pulse: { history: 1 } })
								}),
							)
						: Stream.empty,
				),
			)
			const seen: Array<Pulse> = []
			const fiber = yield* pulses({
				connect,
				read: Effect.map(
					Ref.updateAndGet(reads, (count) => count + 1),
					(count) => ({ history: 100 + count }),
				),
				hidden: Ref.get(hidden),
			}).pipe(
				Stream.runForEach((pulse) => Effect.sync(() => seen.push(pulse))),
				Effect.forkChild,
			)

			// The socket is open: no asking, however long.
			yield* TestClock.adjust("10 seconds")
			assert.strictEqual(yield* Ref.get(reads), 0)
			assert.deepStrictEqual(seen, [{ history: 1 }])

			// A deploy closes the socket at 10 s; the page asks every 3 s (12 s, 15 s).
			yield* Ref.set(serverUp, false)
			if (current !== undefined) {
				Queue.endUnsafe(current)
			}
			yield* TestClock.adjust("3 seconds")
			assert.strictEqual(yield* Ref.get(reads), 1)
			yield* TestClock.adjust("3 seconds")
			assert.strictEqual(yield* Ref.get(reads), 2)

			// In the background: the ask planned for 18 s, then every 20 s (38 s).
			yield* Ref.set(hidden, true)
			yield* TestClock.adjust("4 seconds")
			assert.strictEqual(yield* Ref.get(reads), 3)
			yield* TestClock.adjust("17 seconds")
			assert.strictEqual(yield* Ref.get(reads), 3)
			yield* TestClock.adjust("1 second")
			assert.strictEqual(yield* Ref.get(reads), 4)

			// The socket is back (the page connects again at 41 s): it stops asking.
			yield* Ref.set(serverUp, true)
			yield* Ref.set(hidden, false)
			yield* TestClock.adjust("2 minutes")
			assert.strictEqual(yield* Ref.get(reads), 4)
			assert.deepStrictEqual(seen, [
				{ history: 1 },
				{ history: 101 },
				{ history: 102 },
				{ history: 103 },
				{ history: 104 },
				{ history: 1 },
			])
			yield* Fiber.interrupt(fiber)
		}),
	)
})
