import { makeBoard } from "@kira/board/Board"
import type { Sql } from "@kira/board/Sql"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import { MACHINE_HEADER } from "@kira/wire/Machine"
import * as Effect from "effect/Effect"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import { DatabaseSync } from "node:sqlite"
import { makeMachineRoutes } from "../src/MachineRoutes.ts"

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const MINI = `machine_${"a".repeat(32)}`

const memory = (): Sql => {
	const database = new DatabaseSync(":memory:")
	return {
		all: (query, ...binds) => database.prepare(query).all(...binds),
		run: (query, ...binds) => {
			database.prepare(query).run(...binds)
		},
		atomically: (work) => work(),
	}
}

const setUp = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BEN, person(ADA, 1))
	board.people.join(BEN, "Ben", person(BEN, 1))
	return { board, gate: makeMachineRoutes(board) }
}

describe("the gates in front of a machine", () => {
	it("connects a machine the first time its sign-in is used, and marks it seen", () => {
		const { board, gate } = setUp()
		assert.deepStrictEqual(board.machines.all(person(ADA, 2)), [])
		assert.isTrue(gate.admit(MINI, ADA, "Studio Mac mini", 5))
		assert.isTrue(gate.admit(MINI, ADA, "Another name", 9))
		const [machine] = board.machines.all(person(BEN, 10))
		assert.deepStrictEqual(
			[machine?.id, machine?.owner, machine?.name, machine?.lastSeenAt],
			[MINI, ADA, "Studio Mac mini", 9],
		)
	})

	it("admits nobody but its owner, no stranger, and nothing once it is revoked", () => {
		const { board, gate } = setUp()
		assert.isFalse(gate.admit(MINI, "eve@example.com", "Eve's", 5))
		assert.isFalse(gate.admit("not a machine", ADA, "Odd", 5))
		assert.isTrue(gate.admit(MINI, ADA, "Studio Mac mini", 5))
		assert.isFalse(gate.admit(MINI, BEN, "Ben's now", 6))
		board.machines.revoke(MINI, person(ADA, 7))
		assert.isFalse(gate.admit(MINI, ADA, "Studio Mac mini", 8))
	})

	it("answers where a session's terminal is: its owner steers, another member watches", () => {
		const { board, gate } = setUp()
		gate.admit(MINI, ADA, "Studio Mac mini", 5)
		board.code.start(
			{ id: "s1", title: "Fix login", machine: MINI, harness: "claude-code" },
			person(ADA, 6),
			"k1",
		)
		assert.deepStrictEqual(gate.reach("s1", ADA, 7), {
			ok: false,
			status: 409,
			error: "This session's terminal is still starting.",
		})
		board.code.placed("s1", "t7", person(ADA, 8), "k2")
		assert.deepStrictEqual(gate.reach("s1", ADA, 9), {
			ok: true,
			machine: MINI,
			terminal: "t7",
			steer: true,
		})
		assert.deepStrictEqual(gate.reach("s1", BEN, 9), {
			ok: true,
			machine: MINI,
			terminal: "t7",
			steer: false,
		})
		assert.strictEqual(gate.reach("t7", ADA, 9).ok, false)
		assert.strictEqual(gate.reach("s1", "eve@example.com", 9).ok, false)
	})

	it.effect(
		"tells a machine the project each of its sessions is filed under, and the id of one named to it",
		() =>
			Effect.gen(function* () {
				const { board, gate } = setUp()
				board.machines.connect({ id: MINI, name: "Studio" }, person(ADA, 2))
				board.projects.create({ id: "p1", title: "Billing" }, person(ADA, 3), "p1")
				board.projects.create({ id: "p2", title: "Billing v2" }, person(ADA, 3), "p2")
				board.code.start(
					{ id: "m1", title: "Fix login", machine: MINI, harness: "claude-code", project: "p1" },
					person(ADA, 4),
					"k1",
				)
				board.code.start(
					{ id: "m2", title: "No project", machine: MINI, harness: "claude-code" },
					person(ADA, 5),
					"k2",
				)
				/** A machine's GET, as the door passes it on: the JSON it is answered. */
				const asked = (path: string, as = ADA) =>
					Option.getOrThrow(gate.route(path.split("?")[0] ?? path, "GET")).pipe(
						Effect.provideService(
							HttpServerRequest.HttpServerRequest,
							HttpServerRequest.fromWeb(
								new Request(`http://kira${path}`, {
									headers: { [ACTOR_HEADER]: as, [MACHINE_HEADER]: MINI },
								}),
							),
						),
						Effect.flatMap((response) => Effect.promise(() => HttpServerResponseText(response))),
					)
				const sessions = yield* asked("/machine/sessions")
				assert.include(sessions, '"id":"m1"')
				assert.include(sessions, '"project":{"id":"p1","title":"Billing"}')
				assert.include(sessions, '"project":null')
				// a name, any case, answers the id of the one live project that has it: not one that only starts so
				assert.strictEqual(
					yield* asked("/machine/projects?name=billing"),
					'{"projects":[{"id":"p1","title":"Billing"}]}',
				)
				assert.strictEqual(yield* asked("/machine/projects?name=Nothing"), '{"projects":[]}')
				assert.strictEqual(yield* asked("/machine/projects"), '{"projects":[]}')
				// an archived project is not one to keep a folder for
				board.projects.edit("p1", "archived", false, true, person(ADA, 6), "a1")
				assert.strictEqual(yield* asked("/machine/projects?name=Billing"), '{"projects":[]}')
				// and nobody but the machine's own sign-in is answered
				assert.notInclude(yield* asked("/machine/projects?name=Billing v2", BEN), "p2")
			}),
	)
})

/** A response's body as text. */
const HttpServerResponseText = (response: HttpServerResponse.HttpServerResponse) =>
	HttpServerResponse.toWeb(response).text()
