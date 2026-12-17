import { readFromMachine } from "@kira/wire/Machine"
import type { FromMachine, ToMachine } from "@kira/wire/Machine"
import type { SessionPlace } from "@kira/board/MachineWords"
import type {
	CarryOutcome,
	MachineArchiving,
	RunState,
	SetupState,
	StandingDetail,
} from "@kira/wire/MachineApi"
import * as Effect from "effect/Effect"
import * as Queue from "effect/Queue"
import * as Stream from "effect/Stream"
import { makeBridge } from "../src/Bridge.ts"
import type { BridgeOptions, KiraError, MachineSession } from "../src/Bridge.ts"
import { PicturesError } from "../src/Pictures.ts"
import type { Pictures } from "../src/Pictures.ts"
import { fakeCore } from "./fakeCore.ts"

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

/** How kira answers what a terminal showed: the status it refuses it with, if it does. */
interface FakeKira {
	refuses: number | null
	/** the files it keeps for sessions, by id */
	files: Map<string, string>
	/** whether it answers when asked for one */
	answers: boolean
}

/** A bridge over the fake core and a board that keeps what it was told, with one session running. */
export const setUpWith = (more: Partial<BridgeOptions>) =>
	Effect.gen(function* () {
		const fake = fakeCore()
		const kept = fakePictures()
		const sessions: Array<MachineSession> = [
			{ id: "s1", title: "Fix login", harness: "shell", terminal: null, state: null },
		]
		/** The archived sessions kira says still have a worktree here. */
		const archived: Array<string> = []
		/** What their projects say is done as they are put away. */
		const archiving: Array<MachineArchiving> = []
		/** Where each session was said to work. */
		const housed: Array<readonly [string, SessionPlace]> = []
		const told: Array<string> = []
		/** What was said beside each of them. */
		const details: Array<StandingDetail | undefined> = []
		/** The sessions kira was told run another program than before. */
		const restarts: Array<string> = []
		/** How far making a worktree ready was said to be. */
		const setups: Array<SetupState> = []
		const shown: Array<string> = []
		/** What was said of the terminals besides an agent's: its id, where it is, how it stands. */
		const extras: Array<string> = []
		/** What was said of each run: its id and how it stands. */
		const ran: Array<readonly [string, RunState]> = []
		/** What was said came of carrying sessions on. */
		const carried: Array<CarryOutcome> = []
		/** The status kira refuses what a terminal showed with, if it does. */
		const kira: FakeKira = { refuses: null, files: new Map(), answers: true }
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
				archived: Effect.sync(() => [...archived]),
				archiving: Effect.sync(() => [...archiving]),
				file: (_, file) =>
					Effect.suspend(() => {
						const text = kira.files.get(file)
						const not: KiraError = {
							_tag: "KiraError",
							message: "kira did not give it",
							...(kira.answers ? { status: 404 } : {}),
						}
						return kira.answers && text !== undefined
							? Effect.succeed(new TextEncoder().encode(text))
							: Effect.fail(not)
					}),
				placed: (id, terminal) => Effect.sync(() => change(id, { terminal })),
				told: (id, state, _, detail, restarted) =>
					Effect.sync(() => {
						details.push(detail)
						if (restarted === true) {
							restarts.push(id)
						}
						told.push(state)
						change(id, { state })
					}),
				housed: (id, place) => Effect.sync(() => void housed.push([id, place])),
				extra: (session, id, terminal, state) =>
					Effect.sync(() => {
						extras.push(`${id} ${terminal} ${state}`)
						change(session, {
							terminals: sessions
								.find((each) => each.id === session)
								?.terminals?.map((each) => (each.id === id ? { ...each, terminal, state } : each)),
						})
					}),
				carried: (session, id, outcome) =>
					Effect.sync(() => {
						carried.push(outcome)
						const asked = sessions.find((each) => each.id === session)?.carry
						if (asked?.id !== id) {
							return false
						}
						change(session, {
							carry: undefined,
							...(outcome._tag === "Started" ? { terminal: outcome.terminal, state: null } : {}),
						})
						return true
					}),
				ran: (session, id, state) =>
					Effect.sync(() => {
						ran.push([id, state])
						const run = sessions.find((each) => each.id === session)?.run
						if (run?.id === id) {
							change(session, { run: { ...run, state } })
						}
					}),
				worked: () => Effect.void,
				setup: (session, state) =>
					Effect.sync(() => {
						setups.push(state)
						const setup = sessions.find((each) => each.id === session)?.setup
						if (setup !== undefined) {
							change(session, { setup: { ...setup, state } })
						}
					}),
				shown: (_, text) =>
					Effect.suspend(() => {
						if (kira.refuses !== null) {
							const refused: KiraError = {
								_tag: "KiraError",
								message: "kira did not take it",
								status: kira.refuses,
							}
							return Effect.fail(refused)
						}
						shown.push(text)
						return Effect.void
					}),
			},
			{
				cwd: "/work",
				commands: { shell: ["sh"] },
				shell: ["myshell"],
				shownEvery: 0,
				pictures: kept,
				...more,
			},
		)
		yield* bridge.reconcile
		return {
			...fake,
			bridge,
			sessions,
			archived,
			archiving,
			housed,
			told,
			details,
			restarts,
			setups,
			extras,
			ran,
			carried,
			shown,
			change,
			kira,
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
