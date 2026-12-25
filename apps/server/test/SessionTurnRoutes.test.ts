import { NOT_CONNECTED } from "./offlineMachine.ts"
import { assert, describe, it } from "@effect/vitest"
import { makeBoard } from "@kira/board/Board"
import { ACTOR_HEADER, AGENT_HEADER } from "@kira/board/Handlers"
import type { TurnTold, TurnWant } from "@kira/board/SessionTurns"
import { person } from "@kira/board/Values"
import { SecureRandom } from "effect/crypto"
import * as Effect from "effect/Effect"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { makeMachineRoutes } from "../src/MachineRoutes.ts"
import type { LandAnswer } from "../src/Relay.ts"
import { filesBackIn } from "@kira/board/FilesBack"
import { memory } from "../../../packages/board/test/sqlite.ts"

// What a page asks of the turns of a session on a person's machine. The machine is not here: what it
// would answer is given, and what it was asked is kept.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const MINI = `machine_${"b".repeat(32)}`
const ID = "code_turns"
const NOW = "c".repeat(40)
const AFTER = "d".repeat(40)
/** Two turns that ended, at 3 and at 6: its machine keeps the files from before the second. */
const EVENTS = (["user.message", "agent.message", "session.status_idle"] as const).flatMap(
	(type, at) =>
		[at + 1, at + 4].map((seq) => ({
			seq,
			id: `e${seq}`,
			type,
			at: "2026-01-01T00:00:00Z",
			text: "words",
			tool: null,
			toolId: null,
			kind: null,
			isError: false,
			tokens: 0,
		})),
)
const WORK = {
	files: [{ path: "src/login.ts", kind: "changed", lines: { added: 1, removed: 2 } }],
	more: 0,
} as const

const setUp = (answers: (want: TurnWant) => LandAnswer<TurnTold>) => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BEN, person(ADA, 1))
	board.people.join(BEN, "Ben", person(BEN, 1))
	board.machines.connect({ id: MINI, name: "Studio" }, person(ADA, 2))
	board.machines.saidAcp(MINI, true)
	board.code.start(
		{ id: ID, title: "Fix login", machine: MINI, harness: "acp" },
		person(ADA, 3),
		"k1",
	)
	board.code.placed(ID, "t1", person(ADA, 4), "k2")
	board.code.said(
		ID,
		EVENTS.toSorted((one, other) => one.seq - other.seq),
		person(ADA, 4),
	)
	const asked: Array<TurnWant> = []
	const poked: Array<string> = []
	const gate = makeMachineRoutes<string, never, never>(
		board,
		{
			put: () => Effect.void,
			get: () => Effect.succeed(null),
			delete: () => Effect.void,
		},
		undefined,
		{
			...NOT_CONNECTED,
			online: () => Effect.succeed(true),
			poke: (machine) =>
				Effect.sync(() => {
					poked.push(machine)
				}),
			turns: (_machine, _session, want) =>
				Effect.sync(() => {
					asked.push(want)
					return answers(want)
				}),
		},
	)
	const ask = (
		method: string,
		rest: string,
		as: string,
		{ body, headers = {} }: { body?: object; headers?: Record<string, string> } = {},
	) => {
		const path = `/api/code/sessions/${ID}${rest}`
		return Option.getOrThrow(gate.act(path.split("?")[0] ?? "", method)).pipe(
			Effect.provideService(
				HttpServerRequest.HttpServerRequest,
				HttpServerRequest.fromWeb(
					new Request(`http://kira${path}`, {
						method,
						headers: { [ACTOR_HEADER]: as, ...headers },
						...(body === undefined ? {} : { body: JSON.stringify(body) }),
					}),
				),
			),
			Effect.provide(SecureRandom.layerWebCrypto),
			Effect.flatMap((response) => {
				const web = HttpServerResponse.toWeb(response)
				return Effect.promise(async () => ({ status: web.status, said: await web.text() }))
			}),
		)
	}
	const lines = () =>
		filesBackIn(board.history("code_session", ID)).map(({ did, turn, after, run, was }) => ({
			did,
			turn,
			after,
			run,
			was,
		}))
	return { board, asked, poked, ask, lines }
}

const machine = (want: TurnWant): LandAnswer<TurnTold> => {
	switch (want._tag) {
		case "List": {
			const turns = [{ number: 2, at: 20, why: "turn" as const, said: 4 }]
			return { _tag: "Answered", outcome: { _tag: "List", turns } }
		}
		case "Read": {
			return { _tag: "Answered", outcome: { _tag: "Read", work: WORK } }
		}
		case "File": {
			const patch = { _tag: "Shown", before: "a", after: want.path } as const
			return { _tag: "Answered", outcome: { _tag: "File", patch } }
		}
		case "Look": {
			return { _tag: "Answered", outcome: { _tag: "Look", work: WORK, now: NOW } }
		}
		case "PutBack": {
			return { _tag: "Answered", outcome: { _tag: "PutBack", work: WORK, kept: 3, now: AFTER } }
		}
	}
}

const jsonOf = Schema.decodeSync(Schema.fromJsonString(Schema.Json))

describe("a machine session's turns", () => {
	it.effect("are read from its machine, for its owner alone", () =>
		Effect.gen(function* () {
			const { asked, ask } = setUp(machine)
			for (const rest of ["/turns", "/turns/2", "/turns/2/file?path=a.txt", "/files-back?turn=6"]) {
				assert.strictEqual((yield* ask("GET", rest, BEN)).status, 403)
			}
			const body = { turn: 6, asked: "Add a test", key: "b1", now: NOW }
			assert.strictEqual((yield* ask("POST", "/files-back", BEN, { body })).status, 403)
			assert.strictEqual((yield* ask("POST", "/files-back/undo", BEN, { body })).status, 403)
			assert.deepStrictEqual(asked, [])

			const said = (rest: string) =>
				Effect.map(ask("GET", rest, ADA), (answer) => jsonOf(answer.said))
			assert.deepStrictEqual(yield* said("/turns"), {
				turns: [{ number: 2, at: 20, why: "turn", said: 4 }],
			})
			assert.deepStrictEqual(yield* said("/turns/2"), WORK)
			assert.deepStrictEqual(yield* said("/turns/2/file?path=src%2Fa.txt"), {
				_tag: "Shown",
				before: "a",
				after: "src/a.txt",
			})
			assert.strictEqual((yield* ask("GET", "/turns/2/file", ADA)).status, 400)
			const old = yield* setUp(() => ({ _tag: "Outdated" })).ask("GET", "/turns", ADA)
			assert.include(old.said, "Update the connector")
		}),
	)

	it.effect("make a new session on the same machine, from a turn whose files it still keeps", () =>
		Effect.gen(function* () {
			const kept = (forks: boolean, said: number) =>
				setUp(() => ({
					_tag: "Answered",
					outcome: {
						_tag: "List",
						turns: [{ number: 2, at: 20, why: "turn", said }],
						...(forks ? { forks } : {}),
					},
				}))
			const body = { id: "code_two", title: "Tabs", prompt: "Use tabs", at: 3, key: "f1" }
			const { board, ask, poked } = kept(true, 4)
			assert.strictEqual((yield* ask("POST", "/fork", BEN, { body })).status, 403)
			assert.strictEqual((yield* ask("POST", "/fork", ADA, { body: { at: 3 } })).status, 400)
			assert.isUndefined(board.code.get("code_two"))
			assert.deepStrictEqual(jsonOf((yield* ask("POST", "/fork", ADA, { body })).said), {
				id: "code_two",
			})
			const made = board.code.get("code_two")
			assert.deepStrictEqual(
				[made?.machine, made?.harness, made?.prompt, made?.forked],
				[MINI, "acp", "Use tabs", { session: ID, at: 3 }],
			)
			assert.deepStrictEqual(poked, [MINI])

			// the files from the end of the first turn are gone; the last turn's are the files now
			const gone = kept(true, 9)
			const not = yield* gone.ask("POST", "/fork", ADA, { body })
			assert.deepStrictEqual([not.status, gone.board.code.get("code_two")], [409, undefined])
			assert.include(not.said, "no longer keeps")
			assert.strictEqual(
				(yield* gone.ask("POST", "/fork", ADA, { body: { ...body, at: 6 } })).status,
				200,
			)
			const old = kept(false, 4)
			assert.include((yield* old.ask("POST", "/fork", ADA, { body })).said, "Update the connector")
			assert.isUndefined(old.board.code.get("code_two"))
		}),
	)

	it.effect("offers to go back to before a turn by where it ended, or says why not", () =>
		Effect.gen(function* () {
			const { asked, ask } = setUp(machine)
			const offered = (turn: string) =>
				Effect.map(ask("GET", `/files-back?turn=${turn}`, ADA), (answer) => jsonOf(answer.said))
			assert.deepStrictEqual(yield* offered("6"), { _tag: "Offered", work: WORK, now: NOW })
			assert.deepInclude(asked, { _tag: "Look", turn: 2 })
			// the first turn's files are kept no more: never those of the turn beside it
			assert.include(JSON.stringify(yield* offered("3")), "no longer keeps")
			assert.strictEqual((yield* ask("GET", "/files-back?turn=soon", ADA)).status, 400)
		}),
	)

	it.effect("puts files back on a person's press, keeps that it did, and undoes it", () =>
		Effect.gen(function* () {
			const { asked, ask, lines } = setUp(machine)
			const body = { turn: 6, asked: "Add a test", key: "b1", now: NOW }
			const app = { body, headers: { [AGENT_HEADER]: "agent_one" } }
			assert.strictEqual((yield* ask("POST", "/files-back", ADA, app)).status, 403)
			assert.strictEqual((yield* ask("POST", "/files-back/undo", ADA, app)).status, 403)
			assert.strictEqual((yield* ask("POST", "/files-back", ADA, { body: {} })).status, 400)
			assert.strictEqual(
				(yield* ask("POST", "/files-back/undo", ADA, { body: { key: "u0" } })).status,
				409,
			)
			assert.deepStrictEqual(asked, [])

			const { status, said } = yield* ask("POST", "/files-back", ADA, { body })
			assert.strictEqual(`${status} ${said}`, '200 {"told":true}')
			assert.deepStrictEqual(asked.at(-1), { _tag: "PutBack", turn: 2, now: NOW })
			const back = { did: "back" as const, turn: 6, after: 6, run: AFTER, was: "3" }
			assert.deepStrictEqual(lines(), [back])

			const undone = yield* ask("POST", "/files-back/undo", ADA, { body: { key: "u1" } })
			assert.strictEqual(undone.status, 200)
			assert.deepStrictEqual(asked.at(-1), { _tag: "PutBack", turn: 3, now: AFTER })
			assert.deepStrictEqual(lines()[1], { ...back, did: "undone", was: null })
			const again = yield* ask("POST", "/files-back/undo", ADA, { body: { key: "u2" } })
			assert.strictEqual(again.status, 409)
		}),
	)

	it.effect("says which repositories were left changed, where git stopped among several", () =>
		Effect.gen(function* () {
			const { ask, lines } = setUp((want) =>
				want._tag === "PutBack"
					? { _tag: "Answered", outcome: { _tag: "Not", why: "failed", left: ["api", "web"] } }
					: machine(want),
			)
			const body = { turn: 6, asked: "Add a test", key: "b1", now: NOW }
			const { status, said } = yield* ask("POST", "/files-back", ADA, { body })
			assert.strictEqual(status, 409)
			assert.include(said, "api, web")
			assert.deepStrictEqual(lines(), [])
		}),
	)

	it.effect("says why it was not done, and keeps nothing of it", () =>
		Effect.gen(function* () {
			let why: "working" | "changed" = "working"
			const { board, ask, lines } = setUp((want) =>
				want._tag === "PutBack"
					? { _tag: "Answered", outcome: { _tag: "Not", why } }
					: machine(want),
			)
			const body = { turn: 6, asked: "Add a test", key: "b1", now: NOW }
			const working = yield* ask("POST", "/files-back", ADA, { body })
			assert.strictEqual(working.status, 409)
			assert.include(working.said, "Stop it first")
			assert.deepStrictEqual(lines(), [])

			board.code.filesPutBack(
				ID,
				{ did: "back", turn: 6, after: 6, run: AFTER, was: "3" },
				person(ADA, 5),
				"b2",
			)
			why = "changed"
			const gone = yield* ask("POST", "/files-back/undo", ADA, { body: { key: "u1" } })
			assert.include(gone.said, "can't be undone any more")

			board.code.told(ID, "ended", person(ADA, 6), 6)
			assert.include((yield* ask("POST", "/files-back", ADA, { body })).said, "has ended")
		}),
	)
})
