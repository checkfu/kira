import { makeBoard } from "@kira/board/Board"
import { HOSTED_SLOTS, SAY_WAITS } from "@kira/board/CodeSessions"
import { answering, makeDoor } from "@kira/board/Door"
import type { DoorCall } from "@kira/board/Door"
import { Result } from "effect"
import { TestClock } from "effect/testing"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { CheckfuError } from "../src/Checkfu.ts"
import { Board, Pulse } from "../src/Services.ts"
import { makeRunTending, STARTS_A_TEND } from "../src/RunTending.ts"
import { nothingChanged } from "./host.ts"

const ADA = "ada@example.com"

/** The services a tending is made from: the board, and the pulse. */
const servicesOf = (
	board: ReturnType<typeof makeBoard>,
	tell: Effect.Effect<void>,
): [Layer.Layer<Board>, Layer.Layer<Pulse>] => [
	Layer.succeed(Board, board),
	Layer.succeed(Pulse, { tell }),
]
const ada = person(ADA, 1)

/** A board with `count` hosted sessions waiting, a host that answers as told, and starts held until run. */
const setUp = (
	count: number,
	answer: (attempt: string) => string | number = (attempt) => `run_${attempt}`,
	/** How the host answers what is said to a run: taken, or refused with this status. */
	hears: (run: string, text: string) => number | undefined = () => undefined,
) =>
	Effect.gen(function* () {
		const board = makeBoard(memory())
		board.people.join(ADA, "Ada", ada)
		for (let n = 0; n < count; n++) {
			// Ada's first few, then others': each person has HOSTED_SLOTS runs at most, and this is
			// about how many tending asks for at once
			const owner = n < HOSTED_SLOTS ? ADA : `p${n}@example.com`
			if (owner !== ADA) {
				board.people.invite(owner, ada)
				board.people.join(owner, `P${n}`, person(owner, 1))
			}
			board.code.host(
				{ id: `s${n}`, title: "Go", prompt: "Build it", model: "m" },
				person(owner, 2 + n),
				`k${n}`,
			)
		}
		const asked: Array<string> = []
		const heard: Array<[string, string]> = []
		/** The name each message was sent under, taken or not. */
		const named: Array<string | undefined> = []
		const held: Array<Effect.Effect<void>> = []
		const checkfu = {
			...nothingChanged,
			models: Effect.succeed(["first"]),
			environments: Effect.succeed([]),
			vaults: Effect.succeed([]),
			message: (run: string, text: string, _pictures?: ReadonlyArray<unknown>, once?: string) => {
				named.push(once)
				const status = hears(run, text)
				if (status !== undefined) {
					return Effect.fail(new CheckfuError({ status, message: "no" }))
				}
				heard.push([run, text])
				return Effect.succeed("asked" as const)
			},
			end: () => Effect.void,
			start: (options: { readonly attempt: string }) => {
				asked.push(options.attempt)
				const said = answer(options.attempt)
				return typeof said === "string"
					? Effect.succeed(said)
					: Effect.fail(new CheckfuError({ status: said, message: "no" }))
			},
		}
		let told = 0
		const tend = yield* makeRunTending(checkfu, (start) =>
			Effect.sync(() => void held.push(start)),
		).pipe(
			Effect.provide(
				servicesOf(
					board,
					Effect.sync(() => void told++),
				),
			),
		)
		/** Runs the starts held so far. */
		const land = Effect.suspend(() =>
			Effect.forEach(held.splice(0), (start) => start, { discard: true }),
		)
		return { board, asked, heard, named, held, tend, land, told: () => told }
	})

describe("tending runs", () => {
	it.effect("does nothing where no host is set up: the board is not read and nothing is held", () =>
		Effect.gen(function* () {
			const { board } = yield* setUp(2)
			const held: Array<Effect.Effect<void>> = []
			let read = 0
			const watched = {
				...board,
				code: {
					...board.code,
					unstarted: (take: number) => {
						read++
						return board.code.unstarted(take)
					},
				},
			}
			const tend = yield* makeRunTending(undefined, (start) =>
				Effect.sync(() => void held.push(start)),
			).pipe(Effect.provide(servicesOf(watched, Effect.void)))
			yield* tend
			assert.deepStrictEqual([read, held.length, board.code.unstarted(10).length], [0, 0, 2])
		}),
	)

	it.effect(
		"asks the host for a waiting session's run, behind the change, and tells the pages after",
		() =>
			Effect.gen(function* () {
				const { board, asked, held, tend, land, told } = yield* setUp(1)
				yield* tend
				// nothing is asked of the host until the start runs, behind the answer
				assert.deepStrictEqual([asked, held.length], [[], 1])
				yield* land
				assert.deepStrictEqual(board.code.get("s0")?.life, {
					_tag: "Working",
					run: "run_s0",
				})
				assert.deepStrictEqual([asked, told()], [["s0"], 1])
				// it has its run: nothing more to tend
				yield* tend
				assert.strictEqual(held.length, 0)
			}),
	)

	it.effect("asks once for a session while its start is in flight", () =>
		Effect.gen(function* () {
			const { asked, held, tend, land } = yield* setUp(1)
			yield* tend
			yield* tend
			yield* tend
			assert.strictEqual(held.length, 1)
			yield* land
			assert.deepStrictEqual(asked, ["s0"])
		}),
	)

	it.effect(
		"asks for a few at a time, the oldest first; the rest start as those are recorded, with no other change",
		() =>
			Effect.gen(function* () {
				const { board, asked, held, tend, land } = yield* setUp(STARTS_A_TEND + 2)
				yield* tend
				yield* tend
				assert.strictEqual(held.length, STARTS_A_TEND)
				yield* land
				assert.deepStrictEqual(
					asked,
					Array.from({ length: STARTS_A_TEND }, (_, n) => `s${n}`),
				)
				// each start recorded made room: the two that waited are held now, untended by anyone
				assert.strictEqual(held.length, 2)
				yield* land
				assert.strictEqual(asked.length, STARTS_A_TEND + 2)
				assert.deepStrictEqual([board.code.unstarted(10).length, held.length], [0, 0])
			}),
	)

	it.effect("leaves a failed start alone until its owner tries again", () =>
		Effect.gen(function* () {
			const { board, asked, held, tend, land } = yield* setUp(1, () => 503)
			yield* tend
			yield* land
			assert.deepStrictEqual(board.code.get("s0")?.life, { _tag: "NotStarted", why: "unreachable" })
			// a host that is down is not asked again on every change
			yield* tend
			yield* tend
			assert.deepStrictEqual([held.length, asked.length], [0, 1])
			board.code.retry("s0", person(ADA, 9), "r1")
			yield* tend
			yield* land
			assert.strictEqual(asked.length, 2)
		}),
	)

	describe("what a bot says to a session", () => {
		const CLAUDE = `agent_${"c".repeat(32)}`
		/** Ada's session s0 with its run, and a bot of hers at a door on this hosted workspace. */
		const started = (hears?: (run: string, text: string) => number | undefined) =>
			Effect.gen(function* () {
				const made = yield* setUp(1, undefined, hears)
				made.board.bots.connect(CLAUDE, "Claude", ada)
				made.board.code.attach("s0", "run_s0", person(ADA, 3), "a")
				const door = makeDoor(made.board, true)
				const call: DoorCall = {
					actor: made.board.bots.admit(ADA, CLAUDE, "mcp", 1_800_000_000_000),
					link: (path) => path,
					newId: (type) => `${type}_1`,
				}
				return { ...made, door, call }
			})

		it.effect(
			"reaches the host only after its person's yes, and is gone from the board once taken",
			() =>
				Effect.gen(function* () {
					const { board, door, call, heard, tend, land } = yield* started()
					const asked = answering(() =>
						door.act(
							{ command: "CodeSay", input: { code: "s0", text: "Now the docs" }, key: "k" },
							call,
						),
					)
					assert.strictEqual(
						Result.isFailure(asked) ? asked.failure.refused : "answered",
						"NeedsApproval",
					)
					yield* tend
					yield* land
					assert.deepStrictEqual(heard, [])
					const [approval] = board.approvals.open(call.actor.at)
					door.answer(approval?.id ?? "", true, person(ADA, call.actor.at + 1))
					yield* tend
					yield* land
					assert.deepStrictEqual(heard, [["run_s0", "Now the docs"]])
					assert.deepStrictEqual(board.code.unsaid(10), [])
					// taken, its agent is at work on it, idle as the server last saw it or not
					board.code.stood("s0", "idle", call.actor.at)
					board.code.say("s0", { id: "say_2", text: "And the tests" }, person(ADA, 9), "k2")
					yield* tend
					yield* land
					const life = board.code.get("s0")?.life
					assert.strictEqual(life?._tag, "Working")
				}),
		)

		it.effect(
			"stays while the host is down, and is dropped unsent once its session cannot hear it",
			() =>
				Effect.gen(function* () {
					let status: number | undefined = 503
					const { board, heard, tend, land } = yield* started(() => status)
					board.code.say("s0", { id: "say_1", text: "Go on" }, person(ADA, 5), "k")
					yield* tend
					yield* land
					assert.strictEqual(board.code.unsaid(10).length, 1)
					// the host says the session is gone: dropped, with a line saying so
					status = 404
					yield* tend
					yield* land
					assert.deepStrictEqual(heard, [])
					assert.deepStrictEqual(board.code.unsaid(10), [])
					assert.isTrue(board.history("code_session", "s0").some((line) => line.field === "unsent"))
				}),
		)

		it.effect("is sent again under the same name, so a send that landed unseen is taken once", () =>
			Effect.gen(function* () {
				// the host's answer does not arrive in time; the message may have landed all the same
				let status: number | undefined = 504
				const { board, heard, named, tend, land } = yield* started(() => status)
				board.code.say("s0", { id: "say_1", text: "Go on" }, person(ADA, 5), "k")
				yield* tend
				yield* land
				status = undefined
				yield* tend
				yield* land
				assert.deepStrictEqual(heard, [["run_s0", "Go on"]])
				// both sends carry the one name: the host takes what it has under it once
				assert.deepStrictEqual(named, ["kira-say-say_1", "kira-say-say_1"])
			}),
		)

		it.effect("is dropped unsent after waiting an hour: steering goes stale", () =>
			Effect.gen(function* () {
				const { board, heard, tend, land } = yield* started()
				board.code.say("s0", { id: "say_1", text: "Go on" }, person(ADA, 5), "k")
				yield* TestClock.adjust(SAY_WAITS + 10)
				yield* tend
				yield* land
				assert.deepStrictEqual(heard, [])
				assert.deepStrictEqual(board.code.unsaid(10), [])
			}),
		)
	})
})
