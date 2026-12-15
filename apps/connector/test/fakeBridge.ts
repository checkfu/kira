import { readFromMachine } from "@kira/wire/Machine"
import type { FromMachine, ToMachine } from "@kira/wire/Machine"
import type { StandingDetail } from "@kira/wire/MachineApi"
import * as Effect from "effect/Effect"
import * as Queue from "effect/Queue"
import * as Stream from "effect/Stream"
import { makeBridge } from "../src/Bridge.ts"
import type { KiraError, MachineSession } from "../src/Bridge.ts"
import { fakeCore } from "./fakeCore.ts"

interface FakeKira {
	/** The status Kira refuses what a terminal showed with, if it does. */
	refuses: number | null
}

/** A bridge over the fake core and a board that keeps what it was told, with one session running. */
export const setUp = Effect.gen(function* () {
	const fake = fakeCore()
	const sessions: Array<MachineSession> = [
		{ id: "s1", title: "Fix login", harness: "shell", terminal: null, state: null },
	]
	const told: Array<string> = []
	/** What was said beside each of them. */
	const details: Array<StandingDetail | undefined> = []
	const shown: Array<string> = []
	const kira: FakeKira = { refuses: null }
	const change = (id: string, to: Partial<MachineSession>) => {
		const at = sessions.findIndex((each) => each.id === id)
		const session = sessions[at]
		if (session !== undefined) {
			sessions[at] = { ...session, ...to }
		}
	}
	const bridge = yield* makeBridge(
		fake.core,
		{
			sessions: Effect.sync(() => [...sessions]),
			placed: (id, terminal) => Effect.sync(() => change(id, { terminal })),
			told: (id, state, _, detail) =>
				Effect.sync(() => {
					details.push(detail)
					told.push(state)
					change(id, { state })
				}),
			housed: () => Effect.void,
			worked: () => Effect.void,
			shown: (_, text) =>
				Effect.suspend(() => {
					if (kira.refuses !== null) {
						const refused: KiraError = {
							_tag: "KiraError",
							message: "Kira did not take it",
							status: kira.refuses,
						}
						return Effect.fail(refused)
					}
					shown.push(text)
					return Effect.void
				}),
		},
		{ cwd: "/work", commands: { shell: ["sh"] }, shownEvery: 0 },
	)
	yield* bridge.reconcile
	return { ...fake, bridge, sessions, told, details, shown, change, kira }
})

/** Says one thing to the bridge down its line, and waits for its answer. */
export const saying = (bridge: Effect.Success<typeof setUp>["bridge"], words: ToMachine) =>
	Effect.gen(function* () {
		const toMachine = yield* Queue.unbounded<string | Uint8Array>()
		const answers = yield* Queue.unbounded<FromMachine>()
		yield* Effect.forkScoped(
			bridge.over({
				incoming: Stream.fromQueue(toMachine),
				send: (message) => {
					const read = typeof message === "string" ? readFromMachine(message) : undefined
					return read === undefined ? Effect.void : Effect.asVoid(Queue.offer(answers, read))
				},
			}),
		)
		yield* Queue.offer(toMachine, JSON.stringify(words))
		return yield* Queue.take(answers)
	}).pipe(Effect.scoped)
