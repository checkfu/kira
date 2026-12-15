import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { RpcTest } from "effect/rpc"
import { Api } from "../src/Api.ts"
import type { Definition } from "../src/Automations.ts"
import { makeBoard } from "../src/Board.ts"
import type { Board } from "../src/Board.ts"
import { makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import { ACTOR_HEADER, AGENT_HEADER, handlers, PLAIN_HEADERS, served } from "../src/Handlers.ts"
import { isRefused } from "../src/Refused.ts"
import type { Refused } from "../src/Refused.ts"
import { person } from "../src/Values.ts"
import type { Actor } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// SEEN on a dev stage: Cara opened an automation of Ben's that "Runs as Ben via Rex", turned it
// on, and it went on, still acting and spending as Ben. An automation acts and spends as one
// person, so only that person makes it act or changes what it does: every such command below is
// asked as Cara (and as an agent acting for her) and refused, with nothing changed; asked as Ben,
// or as an agent acting for Ben, each is done. Everyone may still read it, and duplicate it.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const CARA = "cara@example.com"
/** Ben's bot that lives in Kira: what the automation runs as. */
const REX = `agent_${"a".repeat(32)}`
/** An app Ben connected, and one Cara did. */
const BENS_APP = `agent_${"b".repeat(32)}`
const CARAS_APP = `agent_${"c".repeat(32)}`

/** Two agent steps on a schedule, run as Rex. */
const DAILY: Definition = {
	trigger: { kind: "schedule", cron: "0 9 * * 1-5", timezone: "Europe/London" },
	start: "summarize",
	steps: {
		summarize: { kind: "agent", prompt: "Summarize yesterday's issues.", next: "post" },
		post: { kind: "agent", prompt: "Post it in #general.", next: null },
	},
	bot: REX,
	budget: 200,
}
const NEWER: Definition = {
	...DAILY,
	steps: { ...DAILY.steps, post: { kind: "agent", prompt: "Post it in #team.", next: null } },
}

/**
 * A row's needs: whether an agent may send it at all (the others are a person's alone, refused to
 * any agent before this rule), and the automation archived, or a run of it queued.
 */
interface Setup {
	readonly agents?: true
	readonly archived?: true
	readonly queued?: true
}

/** Ben's automation a1: version 1 on, version 2 a draft, run a1.1 failed; as a row needs it. */
const world = (setup: Setup = {}) => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	for (const [email, name] of [
		[BEN, "Ben"],
		[CARA, "Cara"],
	] as const) {
		board.people.invite(email, person(ADA, 1))
		board.people.join(email, name, person(email, 2))
	}
	board.hosted.make({ id: REX, name: "Rex", emoji: "🦖", instructions: "" }, person(BEN, 3), null)
	board.hosted.made(REX, { agent: "agt_rex", vault: "vlt_rex", keyDigest: "d1" }, 3)
	board.bots.connect(BENS_APP, "Claude", person(BEN, 3))
	board.bots.connect(CARAS_APP, "Claude", person(CARA, 3))
	board.automations.create({ id: "a1", title: "Daily summary" }, person(BEN, 4), "c1")
	const first = board.automations.saveDraft("a1", 0, DAILY, person(BEN, 5), "v1")
	board.automations.turnOn("a1", 1, first.digest, {}, person(BEN, 6), "on")
	board.automations.sent("a1", "aut_1", board.automations.work().send[0]?.digest ?? "")
	board.automations.runNow("a1", person(BEN, 7), "r1")
	board.automations.started("a1.1", "cr_1", 8)
	board.automations.ended("a1.1", "failed", 0, 9)
	if (setup.queued === true) {
		board.automations.runNow("a1", person(BEN, 10), "r2")
	}
	board.automations.saveDraft("a1", 1, NEWER, person(BEN, 11), "v2")
	if (setup.archived === true) {
		board.automations.edit("a1", "archived", false, true, person(BEN, 12), "ar")
	}
	return board
}

/** Everything a command could change of it: its fields, its versions, its runs, its address. */
const stateOf = (board: Board) => {
	const automation = board.automations.get("a1")
	return {
		automation,
		policies: board.automations.policies("a1"),
		versions: board.automations.versions("a1").map((each) => [each.number, each.digest]),
		runs: board.automations.runs("a1").map((each) => [each.id, each.state, each.dry]),
	}
}

const AS = (actor: string, agent?: string) => ({
	headers:
		agent === undefined
			? { [ACTOR_HEADER]: actor }
			: { [ACTOR_HEADER]: actor, [AGENT_HEADER]: agent },
})
type As = ReturnType<typeof AS>

const clientOf = (board: Board) =>
	Effect.suspend(() => RpcTest.makeClient(Api)).pipe(
		Effect.provide(served(Effect.sync(() => handlers(board, PLAIN_HEADERS)))),
	)
type Client = Effect.Success<ReturnType<typeof clientOf>>

/** A screen's command, asked as someone. */
type Ask = (api: Client, as: As, board: Board) => Effect.Effect<unknown, Refused>

/** What a version's turn-on is checked against: the digest the person was shown. */
const digestOf = (board: Board, number: number) =>
	board.automations.versions("a1").find((each) => each.number === number)?.digest ?? ""

/** Every screen's command that makes it act or changes it. */
const SCREENS: ReadonlyArray<readonly [string, Ask, Setup]> = [
	[
		"AutomationTurnOn: turn on version 2",
		(api, as, board) =>
			api.AutomationTurnOn(
				{ id: "a1", was: 2, digest: digestOf(board, 2), policies: {}, key: "t" },
				as,
			),
		{},
	],
	[
		"AutomationTurnOff",
		(api, as) => api.AutomationTurnOff({ id: "a1", key: "t" }, as),
		{ agents: true },
	],
	[
		"AutomationRunNow: run now",
		(api, as) => api.AutomationRunNow({ id: "a1", key: "t" }, as),
		{ agents: true },
	],
	[
		"AutomationRunNow: try the draft",
		(api, as) => api.AutomationRunNow({ id: "a1", key: "t", version: 2, dry: true }, as),
		{},
	],
	[
		"AutomationRunNow: test to here",
		(api, as) => api.AutomationRunNow({ id: "a1", key: "t", version: 2, step: "summarize" }, as),
		{},
	],
	[
		"AutomationSaveDraft: a new version",
		(api, as) => api.AutomationSaveDraft({ id: "a1", was: 2, definition: DAILY, key: "t" }, as),
		{ agents: true },
	],
	[
		"AutomationEdit: rename",
		(api, as) =>
			api.AutomationEdit(
				{ id: "a1", field: "title", was: "Daily summary", to: "Mine now", key: "t" },
				as,
			),
		{ agents: true },
	],
	[
		"AutomationEdit: describe",
		(api, as) =>
			api.AutomationEdit({ id: "a1", field: "description", was: "", to: "Mine now", key: "t" }, as),
		{ agents: true },
	],
	[
		"AutomationEdit: archive",
		(api, as) =>
			api.AutomationEdit({ id: "a1", field: "archived", was: false, to: true, key: "t" }, as),
		{ agents: true },
	],
	[
		"AutomationEdit: restore",
		(api, as) =>
			api.AutomationEdit({ id: "a1", field: "archived", was: true, to: false, key: "t" }, as),
		{ agents: true, archived: true },
	],
	["AutomationRunRetry", (api, as) => api.AutomationRunRetry({ was: "a1.1", key: "t" }, as), {}],
	["AutomationRunAgain", (api, as) => api.AutomationRunAgain({ was: "a1.1", key: "t" }, as), {}],
	[
		"AutomationRunStop",
		(api, as) => api.AutomationRunStop({ run: "a1.2", key: "t" }, as),
		{ queued: true },
	],
	["AutomationHookMake", (api, as) => api.AutomationHookMake({ id: "a1", key: "t" }, as), {}],
]

/** The door's commands that make it act or change it, sent by an agent acting for someone. */
type DoorCommand = Parameters<ReturnType<typeof makeDoor>["act"]>[0]["command"]
const DOOR: ReadonlyArray<readonly [DoorCommand, unknown]> = [
	["AutomationSaveDraft", { automation: "a1", was: 2, definition: DAILY }],
	["AutomationTurnOff", { automation: "a1" }],
	["AutomationRun", { automation: "a1" }],
	["AutomationArchive", { automation: "a1" }],
]

const doorCall = (by: string, forWhom: string): DoorCall => ({
	actor: { by, kind: "agent", for: forWhom, door: "mcp", at: 1_800_000_000_000 },
	link: (path) => `https://app.example${path}`,
	newId: (type) => `${type}_x`,
})

/** The door's answer, or its refusal's tag. */
const doorAsk = (board: Board, command: DoorCommand, input: unknown, call: DoorCall) => {
	try {
		return makeDoor(board).act({ command, input, key: "t" }, call)
	} catch (error) {
		if (isRefused(error)) {
			return error.tag
		}
		throw error
	}
}

describe("an automation acts and spends as one person: only they make it act or change it", () => {
	for (const [name, ask, how] of SCREENS) {
		it.effect(`${name}: refused to Cara, and to an agent acting for her; nothing changes`, () =>
			Effect.gen(function* () {
				for (const as of [AS(CARA), AS(CARA, CARAS_APP)]) {
					const board = world(how)
					const before = stateOf(board)
					const api = yield* clientOf(board)
					const got = yield* Effect.result(ask(api, as, board))
					assert.strictEqual(got._tag, "Failure", `${name} as ${JSON.stringify(as.headers)}`)
					if (got._tag === "Failure" && as.headers[AGENT_HEADER] === undefined) {
						assert.strictEqual(got.failure.tag, "NotYours")
						assert.strictEqual(
							got.failure.message,
							"This automation runs as Ben: only Ben can turn it on, run it or change it. Duplicate it to make your own.",
						)
					}
					assert.deepStrictEqual(stateOf(board), before)
				}
			}),
		)

		it.effect(
			`${name}: done for Ben${how.agents === true ? ", and for an agent acting for him" : ""}`,
			() =>
				Effect.gen(function* () {
					for (const as of how.agents === true ? [AS(BEN), AS(BEN, BENS_APP)] : [AS(BEN)]) {
						const board = world(how)
						const api = yield* clientOf(board)
						const got = yield* Effect.result(ask(api, as, board))
						assert.strictEqual(
							got._tag,
							"Success",
							`${name} as ${JSON.stringify(as.headers)}: ${got._tag === "Failure" ? got.failure.message : ""}`,
						)
					}
				}),
		)
	}

	for (const [command, input] of DOOR) {
		it(`the door's ${command}: refused to an agent acting for Cara, done for one acting for Ben`, () => {
			const board = world()
			const before = stateOf(board)
			assert.strictEqual(doorAsk(board, command, input, doorCall(CARAS_APP, CARA)), "NotYours")
			assert.deepStrictEqual(stateOf(board), before)
			const done = doorAsk(world(), command, input, doorCall(BENS_APP, BEN))
			assert.notStrictEqual(typeof done, "string", `${command} for Ben: ${String(done)}`)
		})
	}

	it("Cara can't put back a change of it: an undo is a change too", () => {
		const board = world()
		board.automations.edit("a1", "title", "Daily summary", "Morning summary", person(BEN, 20), "rn")
		const [renamed] = board.history("automation", "a1").filter((line) => line.field === "title")
		assert.throws(
			() => board.undo(renamed?.seq ?? 0, person(CARA, 21), "u1"),
			"This automation runs as Ben",
		)
		assert.strictEqual(board.automations.get("a1")?.title, "Morning summary")
		board.undo(renamed?.seq ?? 0, person(BEN, 22), "u2")
		assert.strictEqual(board.automations.get("a1")?.title, "Daily summary")
	})

	it("a run's step waiting for a yes is answered by Ben alone: the run acts and spends as him", () => {
		const board = world({ queued: true })
		board.automations.started("a1.2", "cr_2", 20)
		board.automations.yesFor("a1.2", { node: "post__ask", visit: 1, message: "Post it" }, 21)
		const [asked] = board.approvals.open(22)
		assert.throws(
			() => makeDoor(board).answer(asked?.id ?? "", true, person(CARA, 23)),
			"This automation runs as Ben: only Ben can answer for its run.",
		)
		assert.strictEqual(board.approvals.get(asked?.id ?? "")?.state, "asked")
		makeDoor(board).answer(asked?.id ?? "", true, person(BEN, 24))
		assert.strictEqual(board.approvals.get(asked?.id ?? "")?.state, "used")
	})

	// a question only Ben can answer was in every member's inbox: it is in his alone now
	it.effect(
		"a run's step waiting for a yes is in Ben's inbox, and his agent's, and not Cara's",
		() =>
			Effect.gen(function* () {
				const board = world({ queued: true })
				board.automations.started("a1.2", "cr_2", 20)
				board.automations.yesFor("a1.2", { node: "post__ask", visit: 1, message: "Post it" }, 21)
				const api = yield* clientOf(board)
				const inbox = (as: As) =>
					Effect.map(api.Approvals(undefined, as), (open) => open.map((each) => each.for))
				assert.deepStrictEqual(yield* inbox(AS(BEN)), [BEN])
				assert.deepStrictEqual(yield* inbox(AS(BEN, BENS_APP)), [BEN])
				assert.deepStrictEqual(yield* inbox(AS(CARA)), [])
				assert.deepStrictEqual(yield* inbox(AS(CARA, CARAS_APP)), [])
			}),
	)

	// a coding session's question is answered by its person alone: it is in their inbox alone
	it.effect(
		"a held coding session start or word is in Ben's inbox, and his agent's, and not Cara's",
		() =>
			Effect.gen(function* () {
				const board = world()
				const ask = (command: string, n: number) =>
					board.approvals.ask(
						{
							id: `ap_${n}`,
							bot: BENS_APP,
							for: BEN,
							day: "1970-01-01",
							why: "It needs a yes.",
							held: { command, input: `{"n":${n}}`, key: `k${n}` },
							shown: command,
						},
						30 + n,
					)
				ask("CodeStart", 1)
				ask("CodeSay", 2)
				// any member may answer another held command: it stays in every inbox
				ask("IssueDelete", 3)
				const api = yield* clientOf(board)
				const inbox = (as: As) =>
					Effect.map(api.Approvals(undefined, as), (open) => open.map((each) => each.command))
				const all = ["CodeStart", "CodeSay", "IssueDelete"]
				assert.deepStrictEqual(yield* inbox(AS(BEN)), all)
				assert.deepStrictEqual(yield* inbox(AS(BEN, BENS_APP)), all)
				assert.deepStrictEqual(yield* inbox(AS(CARA)), ["IssueDelete"])
				assert.deepStrictEqual(yield* inbox(AS(CARA, CARAS_APP)), ["IssueDelete"])
				// and the latest approvals, whatever became of them, the same
				const past = (as: As) =>
					Effect.map(api.ApprovalsPast({ take: 50 }, as), (all) =>
						all.map((each) => each.command).toSorted((one, other) => one.localeCompare(other)),
					)
				const sorted = all.toSorted((one, other) => one.localeCompare(other))
				assert.deepStrictEqual(yield* past(AS(BEN)), sorted)
				assert.deepStrictEqual(yield* past(AS(BEN, BENS_APP)), sorted)
				assert.deepStrictEqual(yield* past(AS(CARA)), ["IssueDelete"])
				assert.deepStrictEqual(yield* past(AS(CARA, CARAS_APP)), ["IssueDelete"])
			}),
	)

	// the past answers held the open step's input word for word: they are the inbox's, to a reader
	it.effect(
		"the latest approvals hold Ben's held step for Ben and his agent, and not for Cara",
		() =>
			Effect.gen(function* () {
				const board = world({ queued: true })
				board.automations.started("a1.2", "cr_2", 20)
				board.automations.yesFor("a1.2", { node: "post__ask", visit: 1, message: "Post it" }, 21)
				const api = yield* clientOf(board)
				const past = (as: As) =>
					Effect.map(api.ApprovalsPast({ take: 50 }, as), (all) => all.map((each) => each.for))
				assert.deepStrictEqual(yield* past(AS(BEN)), [BEN])
				assert.deepStrictEqual(yield* past(AS(BEN, BENS_APP)), [BEN])
				assert.deepStrictEqual(yield* past(AS(CARA)), [])
				assert.deepStrictEqual(yield* past(AS(CARA, CARAS_APP)), [])
			}),
	)

	// what a run's steps took in and gave back can be what Ben's connections gave back
	it.effect("a run's trace is read by Ben and his agent, and refused to Cara and hers", () =>
		Effect.gen(function* () {
			const board = world()
			const traced = (actor: Actor) => board.automations.traced("a1.1", actor).checkfuRun
			assert.strictEqual(traced(person(BEN, 20)), "cr_1")
			assert.strictEqual(traced(doorCall(BENS_APP, BEN).actor), "cr_1")
			// through the screens' RPC: Ben is let through, to a host there is none of here
			const api = yield* clientOf(board)
			const trace = (as: As) => Effect.flip(api.AutomationRunTrace({ run: "a1.1" }, as))
			for (const as of [AS(BEN), AS(BEN, BENS_APP)]) {
				assert.strictEqual((yield* trace(as)).tag, "Unavailable")
			}
			for (const as of [AS(CARA), AS(CARA, CARAS_APP)]) {
				const refused = yield* trace(as)
				assert.deepStrictEqual(
					[refused.tag, refused.message],
					["NotYours", "Only Ben can read what this run's steps took in and gave back."],
				)
			}
		}),
	)

	it.effect("everyone reads it and its runs", () =>
		Effect.gen(function* () {
			const board = world()
			const api = yield* clientOf(board)
			const read = yield* api.AutomationGet({ id: "a1" }, AS(CARA))
			assert.deepStrictEqual(
				[read.automation.title, read.runs.map((each) => each.id), read.runsAs],
				["Daily summary", ["a1.1"], BEN],
			)
		}),
	)

	it("a draft can't name another person's bot: it would act and spend as them", () => {
		const board = world()
		board.automations.create({ id: "c1", title: "Cara's" }, person(CARA, 20), "cc")
		assert.throws(
			() => board.automations.saveDraft("c1", 0, DAILY, person(CARA, 21), "cv"),
			"That bot is Ben's: an automation runs as a bot of the person who saves it. Pick one of yours.",
		)
		assert.strictEqual(board.automations.get("c1")?.latest, 0)
		// nor Ben's own name another's
		assert.throws(() =>
			board.automations.saveDraft("a1", 2, { ...DAILY, bot: CARAS_APP }, person(BEN, 22), "bv"),
		)
	})

	it("duplicated by Cara, the copy runs as her: she turns it on and changes it, and Ben can't", () => {
		const board = world()
		// her copy as the page saves it: Ben's newest draft, on a bot of hers
		const copy = board.automations.create(
			{ id: "c1", title: "Copy of Daily summary", definition: { ...NEWER, bot: CARAS_APP } },
			person(CARA, 20),
			"cc",
		)
		const version = board.automations.versions(copy.id)[0]
		assert.strictEqual(version?.definition.bot, CARAS_APP)
		board.automations.turnOn(copy.id, 1, version?.digest ?? "", {}, person(CARA, 21), "on-copy")
		board.automations.edit(copy.id, "title", copy.title, "Cara's summary", person(CARA, 22), "rn")
		assert.deepStrictEqual(
			[board.automations.get(copy.id)?.on, board.automations.get(copy.id)?.title],
			[true, "Cara's summary"],
		)
		assert.throws(() => board.automations.turnOff(copy.id, person(BEN, 23), "off"))
		assert.isTrue(board.automations.get(copy.id)?.on)
		// copied as it was, on Rex, it is refused: the copy would act as Ben
		assert.throws(() =>
			board.automations.create(
				{ id: "c2", title: "Copy", definition: NEWER },
				person(CARA, 24),
				"c2",
			),
		)
		assert.isUndefined(board.automations.get("c2"))
	})
})
