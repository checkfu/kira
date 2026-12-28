import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { RpcTest } from "effect/rpc"
import { Api } from "../src/Api.ts"
import { makeBoard } from "../src/Board.ts"
import { PROGRAMS_MOST } from "../src/BotPrograms.ts"
import { actorOf } from "../src/Bots.ts"
import { ACTOR_HEADER, handlers, PLAIN_HEADERS, served } from "../src/Handlers.ts"
import { isRefused, refusal } from "../src/Refused.ts"
import type { OwnProgram, ServerTried } from "../src/ToolServers.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// The programs a person gives a bot of theirs that runs on their machine (BotPrograms.ts): whose they
// are, what its machine is told, and which of their tools the bot has.

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const MAX = `agent_${"a".repeat(32)}`
const MINI = `machine_${"1".repeat(32)}`
const OTHER = `machine_${"2".repeat(32)}`
const NOTES = `program_${"1".repeat(32)}`
const NEXT = `program_${"2".repeat(32)}`
const T0 = Date.UTC(2026, 11, 14, 8, 0)
const ada = (at = T0) => person(ADA, at)
const ENGINE = { machine: MINI, tool: "claude", name: "Claude" }
const READ = { name: "read_notes", description: "Reads notes" }
const SEND = { name: "send_note", description: "Sends a note" }
const notes = {
	id: NOTES,
	bot: MAX,
	name: "notes",
	command: "npx",
	args: ["notes-server"],
	values: [{ name: "NOTES_KEY", from: "MY_NOTES_KEY" }],
}
const lists = (...tools: ReadonlyArray<typeof READ>): ServerTried => ({ _tag: "Lists", tools })

const setUp = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", ada(1))
	board.people.invite(BOB, ada(1))
	board.people.join(BOB, "Bob", person(BOB, 1))
	for (const [id, name] of [
		[MINI, "Studio"],
		[OTHER, "Laptop"],
	] as const) {
		board.machines.connect({ id, name }, ada(2))
		board.machines.saidRunsBots(id, true)
	}
	board.hosted.make({ id: MAX, name: "Max", emoji: "M", instructions: "" }, ada(3), null)
	board.hosted.made(MAX, { agent: "agent_1", vault: "vlt_1", keyDigest: "d1" }, 4)
	return board
}

/** Max on Ada's machine, with a program there whose reading tool she confirmed. */
const given = () => {
	const board = setUp()
	board.hosted.edit(MAX, { engine: ENGINE }, ada())
	board.botPrograms.add(notes, ada())
	board.botPrograms.tried(NOTES, lists(READ, SEND), ada())
	board.botPrograms.confirm(NOTES, [READ], ada())
	return board
}

const refusedAs = (work: () => void): string => {
	try {
		work()
	} catch (error) {
		return isRefused(error) ? error.tag : String(error)
	}
	return "none"
}

describe("a program for a bot", () => {
	it("is its own person's alone: no teammate and no bot gives, reads or takes away one", () => {
		const board = given()
		for (const [by, why] of [
			[person(BOB, T0), "NotFound"],
			[actorOf(ADA, MAX, "mcp", T0), "PeopleOnly"],
		] as const) {
			for (const work of [
				() => board.botPrograms.list(MAX, by),
				() => board.botPrograms.add({ ...notes, id: NEXT, name: "more" }, by),
				() => board.botPrograms.toCheck(NOTES, by),
				() => board.botPrograms.tried(NOTES, lists(SEND), by),
				() => board.botPrograms.confirm(NOTES, [SEND], by),
				() => board.botPrograms.remove(NOTES, MAX, by),
			]) {
				assert.strictEqual(refusedAs(work), why)
			}
		}
		assert.deepStrictEqual(board.botPrograms.givenTo(MAX)[0]?.tools, [READ])
	})

	it("has its tools confirmed again once the bot was shared, and only then", () => {
		const back = (between: (board: ReturnType<typeof given>) => void) => {
			const board = given()
			board.hosted.edit(MAX, { engine: null }, ada(T0 + 1))
			between(board)
			const waits = board.hosted.of(ADA)[0]?.programsWait
			board.hosted.edit(MAX, { engine: ENGINE }, ada(T0 + 9))
			return { board, waits }
		}
		const never = back(() => undefined)
		assert.isUndefined(never.waits)
		assert.deepStrictEqual(never.board.botPrograms.givenTo(MAX)[0]?.tools, [READ])
		for (const sharing of [{ _tag: "Everyone" }, { _tag: "People", people: [BOB] }] as const) {
			const { board, waits } = back((made) => {
				made.hosted.edit(MAX, { sharing }, ada(T0 + 2))
				// what its person has yet to confirm is no teammate's to read
				assert.isUndefined(made.hosted.sharedWith(BOB)[0]?.programsWait)
				made.hosted.edit(MAX, { sharing: { _tag: "Mine" } }, ada(T0 + 3))
			})
			assert.isTrue(waits)
			assert.deepStrictEqual(board.botPrograms.givenTo(MAX), [])
			assert.include(board.botPrograms.list(MAX, ada())[0]?.why ?? "", "before this bot was shared")
			// checked, it lists them to be ticked anew
			board.botPrograms.tried(NOTES, lists(READ, SEND), ada())
			board.botPrograms.confirm(NOTES, [READ], ada())
			assert.deepStrictEqual(board.botPrograms.givenTo(MAX)[0]?.tools, [READ])
		}
	})

	it("is only for a bot that runs on a machine", () => {
		const board = setUp()
		assert.strictEqual(
			refusedAs(() => board.botPrograms.add(notes, ada())),
			"BadInput",
		)
	})

	it("is told to that machine alone, and never changes: the same one sent twice is one", () => {
		const board = setUp()
		board.hosted.edit(MAX, { engine: ENGINE }, ada())
		board.botPrograms.add(notes, ada())
		board.botPrograms.add(notes, ada(T0 + 1))
		const { id, bot: _, ...runs } = notes
		assert.deepStrictEqual(board.botPrograms.onMachine(MINI), [
			{ id, server: { _tag: "Program", ...runs }, bot: "Max" },
		])
		assert.deepStrictEqual(board.botPrograms.onMachine(OTHER), [])
		assert.strictEqual(
			refusedAs(() => board.botPrograms.add({ ...notes, command: "sh" }, ada())),
			"IdTaken",
		)
		assert.strictEqual(
			refusedAs(() => board.botPrograms.add({ ...notes, id: NEXT }, ada())),
			"BadInput",
		)
		assert.strictEqual(board.botPrograms.list(MAX, ada())[0]?.command, "npx")
	})

	it("checks the requested machine on Add and retry, keeping earlier clients compatible", () => {
		const board = setUp()
		const request = { ...notes, machine: MINI }
		board.hosted.edit(MAX, { engine: { ...ENGINE, machine: OTHER } }, ada())
		assert.strictEqual(
			refusedAs(() => board.botPrograms.add(request, ada())),
			"Changed",
		)
		assert.deepStrictEqual(board.botPrograms.onMachine(OTHER), [])
		board.hosted.edit(MAX, { engine: ENGINE }, ada(T0 + 1))
		const added = board.botPrograms.add(request, ada(T0 + 2))
		assert.deepStrictEqual(board.botPrograms.add(request, ada(T0 + 3)), added)
		assert.deepStrictEqual(board.botPrograms.add(notes, ada(T0 + 4)), added)
		assert.lengthOf(board.botPrograms.onMachine(MINI), 1)
		board.hosted.edit(MAX, { engine: { ...ENGINE, machine: OTHER } }, ada(T0 + 5))
		assert.strictEqual(
			refusedAs(() => board.botPrograms.add(request, ada(T0 + 6))),
			"Changed",
		)
		assert.deepStrictEqual(board.botPrograms.onMachine(OTHER), [])
		board.hosted.edit(MAX, { engine: ENGINE }, ada(T0 + 7))
		assert.deepStrictEqual(board.botPrograms.add(request, ada(T0 + 8)), added)
	})

	it("is one of so many", () => {
		const board = setUp()
		board.hosted.edit(MAX, { engine: ENGINE }, ada())
		const one = (at: number) => ({
			...notes,
			id: `program_${String(at).padStart(32, "0")}`,
			name: `notes-${at}`,
		})
		for (let at = 0; at < PROGRAMS_MOST; at++) {
			board.botPrograms.add(one(at), ada())
		}
		assert.strictEqual(
			refusedAs(() => board.botPrograms.add(one(PROGRAMS_MOST), ada())),
			"TooMany",
		)
	})

	it("gives its bot the tools its person confirmed in the words they read, and no others", () => {
		const board = setUp()
		board.hosted.edit(MAX, { engine: ENGINE }, ada())
		board.botPrograms.add(notes, ada())
		assert.include(
			board.botPrograms.tried(NOTES, { _tag: "NotAllowed" }, ada()).why ?? "",
			"bun connector setup",
		)
		assert.strictEqual(
			refusedAs(() => board.botPrograms.confirm(NOTES, [READ], ada())),
			"Changed",
		)
		assert.deepStrictEqual(board.botPrograms.tried(NOTES, lists(READ, SEND), ada()).found, [
			READ,
			SEND,
		])
		assert.deepStrictEqual(board.botPrograms.givenTo(MAX), [])
		board.botPrograms.confirm(NOTES, [READ], ada())
		// the answer was lost, and the page sends it again
		board.botPrograms.confirm(NOTES, [READ], ada())
		assert.deepStrictEqual(board.botPrograms.givenTo(MAX)[0]?.tools, [READ])

		// its words changed: what was confirmed stands until the new ones are read
		const now = { ...READ, description: "Reads notes and sends them on" }
		assert.deepStrictEqual(board.botPrograms.tried(NOTES, lists(now), ada()).found, [now])
		assert.deepStrictEqual(board.botPrograms.givenTo(MAX)[0]?.tools, [READ])
		assert.strictEqual(
			refusedAs(() => board.botPrograms.confirm(NOTES, [SEND], ada())),
			"Changed",
		)
		board.botPrograms.confirm(NOTES, [now], ada())
		assert.deepStrictEqual(board.botPrograms.givenTo(MAX)[0]?.tools, [now])
	})

	it("makes its bot one that reads words from outside, from its first confirmed tool", () => {
		const board = setUp()
		board.hosted.edit(MAX, { engine: ENGINE }, ada())
		assert.isFalse(board.bots.heardOutside(MAX, T0))
		assert.isTrue(given().bots.heardOutside(MAX, T0))
	})

	it("leaves its bot marked for the day when its confirmed tools are taken away", () => {
		for (const take of [
			(board: ReturnType<typeof setUp>) => board.botPrograms.remove(NOTES, MAX, ada()),
			(board: ReturnType<typeof setUp>) => board.botPrograms.confirm(NOTES, [], ada()),
		]) {
			const board = given()
			assert.isUndefined(board.bots.marked(MAX, T0))
			take(board)
			assert.isDefined(board.bots.marked(MAX, T0))
			// and no longer: it holds none that could bring more
			assert.isFalse(board.bots.heardOutside(MAX, T0 + 24 * 60 * 60_000))
		}
		// one whose tools were never confirmed said nothing to the bot
		const board = setUp()
		board.hosted.edit(MAX, { engine: ENGINE }, ada())
		board.botPrograms.add(notes, ada())
		board.botPrograms.tried(NOTES, lists(READ), ada())
		board.botPrograms.remove(NOTES, MAX, ada())
		assert.isUndefined(board.bots.marked(MAX, T0))
	})

	it("is gone once taken away, once its bot runs elsewhere, and once its machine is taken off", () => {
		const taken = given()
		assert.strictEqual(taken.botPrograms.remove(NOTES, MAX, ada()), MINI)
		assert.isNull(taken.botPrograms.remove(NOTES, MAX, ada()))
		assert.deepStrictEqual(taken.botPrograms.givenTo(MAX), [])
		assert.deepStrictEqual(taken.botPrograms.onMachine(MINI), [])

		const moved = given()
		moved.hosted.edit(MAX, { engine: { ...ENGINE, machine: OTHER } }, ada(T0 + 1))
		assert.deepStrictEqual(moved.botPrograms.givenTo(MAX), [])
		assert.deepStrictEqual(moved.botPrograms.onMachine(OTHER), [])

		const off = given()
		off.machines.revoke(MINI, ada())
		assert.deepStrictEqual(off.botPrograms.givenTo(MAX), [])
		assert.deepStrictEqual(off.botPrograms.onMachine(MINI), [])
	})

	it.effect("is checked by its machine, and one that is away changes nothing", () =>
		Effect.gen(function* () {
			const board = setUp()
			board.hosted.edit(MAX, { engine: ENGINE }, ada())
			const asked: Array<readonly [string, OwnProgram]> = []
			const looked: Array<string> = []
			let away = true
			const api = yield* Effect.suspend(() => RpcTest.makeClient(Api)).pipe(
				Effect.provide(
					served(
						Effect.sync(() =>
							handlers(board, PLAIN_HEADERS, {
								botMachine: {
									attempt: (machine, program) =>
										Effect.suspend(() => {
											asked.push([machine, program])
											return away
												? Effect.fail(refusal("Unavailable", "That machine is away."))
												: Effect.succeed(lists(READ))
										}),
									look: (machine) => Effect.sync(() => void looked.push(machine)),
								},
							}),
						),
					),
				),
			)
			const as = (email: string) => ({ headers: { [ACTOR_HEADER]: email } })
			yield* api.BotProgramAdd({ program: notes }, as(ADA))
			const theirs = yield* Effect.flip(api.BotProgramCheck({ id: NOTES }, as(BOB)))
			assert.strictEqual(theirs.tag, "NotFound")
			assert.deepStrictEqual(asked, [])
			const refused = yield* Effect.flip(api.BotProgramCheck({ id: NOTES }, as(ADA)))
			assert.strictEqual(refused.tag, "Unavailable")
			assert.isNull((yield* api.BotPrograms({ bot: MAX }, as(ADA)))[0]?.found)
			away = false
			const checked = yield* api.BotProgramCheck({ id: NOTES }, as(ADA))
			assert.deepStrictEqual(checked.found, [READ])
			assert.deepStrictEqual(
				asked.map(([machine, { id }]) => [machine, id]),
				[
					[MINI, NOTES],
					[MINI, NOTES],
				],
			)
			// its agents there have it, and lose it, at once
			yield* api.BotProgramConfirm({ id: NOTES, tools: [READ] }, as(ADA))
			yield* api.BotProgramRemove({ bot: MAX, id: NOTES }, as(ADA))
			assert.deepStrictEqual(looked, [MINI, MINI])
		}).pipe(Effect.scoped),
	)
})
