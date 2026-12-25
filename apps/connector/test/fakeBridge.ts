import { readFromMachine } from "@kira/wire/Machine"
import type { FromMachine, ToMachine } from "@kira/wire/Machine"
import type { SessionPlace } from "@kira/board/MachineWords"
import type { MachineArchiving, RunState } from "@kira/wire/MachineApi"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Queue from "effect/Queue"
import * as Stream from "effect/Stream"
import type { KeptAgent } from "../src/Agents.ts"
import type { Arranging } from "../src/Arranging.ts"
import { makeBridge } from "../src/Bridge.ts"
import type { BridgeOptions, MachineSession } from "../src/Bridge.ts"
import { PicturesError } from "../src/Pictures.ts"
import type { Pictures } from "../src/Pictures.ts"

/** Waits, on the clock that is the real one, until the thing is so. */
export const until = (check: () => boolean, what: string, takes = 15_000) =>
	Effect.gen(function* () {
		const clock = yield* Clock.Clock
		const began = clock.currentTimeMillisUnsafe()
		while (!check()) {
			if (clock.currentTimeMillisUnsafe() - began > takes) {
				return yield* Effect.die(new Error(`never came to be: ${what}`))
			}
			yield* Effect.sleep("20 millis")
		}
	})

/** The machine's agents as the bridge reads them at each look. */
export const agentsOf = (agents: () => ReadonlyArray<KeptAgent>): Arranging => ({
	arrange: () => Effect.die("not asked of a bridge"),
	folderOf: () => Effect.die("not asked of a bridge"),
	branches: () => Effect.die("not asked of a bridge"),
	conversations: () => Effect.die("not asked of a bridge"),
	names: () => Effect.die("not asked of a bridge"),
	checkFolder: () => Effect.die("not asked of a bridge"),
	agentsOf: Effect.sync(agents),
})

/** The pictures of each session, held in memory: how many it was sent, by its id. */
export const fakePictures = () => {
	const of = new Map<string, number>()
	const full = { now: false }
	const pictures: Pictures = {
		keep: (session, sent) =>
			Effect.suspend(() => {
				if (full.now) {
					return new PicturesError({ message: "The disk is full" })
				}
				const before = of.get(session) ?? 0
				of.set(session, before + sent.length)
				return Effect.succeed(
					sent.map(({ kind }, at) => `/pictures/${session}/${before + at + 1}.${kind}`),
				)
			}),
		give: (session, at, name) =>
			Effect.suspend(() =>
				full.now
					? new PicturesError({ message: "The disk is full" })
					: Effect.succeed(`/pictures/${session}/given-${at + 1}/${name}`),
			),
		clearBut: (sessions) =>
			Effect.sync(() => {
				for (const session of of.keys()) {
					if (!sessions.has(session)) {
						of.delete(session)
					}
				}
			}),
	}
	return { ...pictures, of, full }
}

/** A bridge over a board that keeps what it was told, with one session of an agent not in a terminal. */
export const setUpWith = (more: Partial<BridgeOptions>) =>
	Effect.gen(function* () {
		const kept = fakePictures()
		const sessions: Array<MachineSession> = [
			{
				id: "s1",
				title: "Fix login",
				harness: "acp",
				terminal: null,
				state: null,
				prompt: null,
				project: null,
			},
		]
		/** The archived sessions kira says still have a worktree here. */
		const archived: Array<string> = []
		/** What their projects say is done as they are put away. */
		const archiving: Array<MachineArchiving> = []
		/** Where each session was said to work. */
		const housed: Array<readonly [string, SessionPlace]> = []
		const told: Array<string> = []
		/** What was said of each run: its id and how it stands. */
		const ran: Array<readonly [string, RunState]> = []
		const change = (id: string, to: Partial<MachineSession>) => {
			const at = sessions.findIndex((each) => each.id === id)
			const session = sessions[at]
			if (session !== undefined) {
				sessions[at] = { ...session, ...to }
			}
		}
		const bridge = yield* makeBridge(
			{
				sessions: Effect.sync(() => [...sessions]),
				archived: Effect.sync(() => [...archived]),
				archiving: Effect.sync(() => [...archiving]),
				placed: (id, terminal) => Effect.sync(() => change(id, { terminal })),
				told: (id, state) =>
					Effect.sync(() => {
						told.push(state)
						change(id, { state })
					}),
				housed: (id, place) => Effect.sync(() => void housed.push([id, place])),
				ran: (session, id, state) =>
					Effect.sync(() => {
						ran.push([id, state])
						const run = sessions.find((each) => each.id === session)?.run
						if (run?.id === id) {
							change(session, { run: { ...run, state } })
						}
					}),
				worked: () => Effect.void,
			},
			{
				cwd: "/work",
				pictures: kept,
				...more,
			},
		)
		yield* bridge.reconcile
		return {
			bridge,
			sessions,
			archived,
			archiving,
			housed,
			told,
			ran,
			change,
			kept,
		}
	})

export const setUp = setUpWith({})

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
					return read === undefined || read._tag === "hello"
						? Effect.void
						: Effect.asVoid(Queue.offer(answers, read))
				},
			}),
		)
		yield* Queue.offer(toMachine, JSON.stringify(words))
		return yield* Queue.take(answers)
	}).pipe(Effect.scoped)
