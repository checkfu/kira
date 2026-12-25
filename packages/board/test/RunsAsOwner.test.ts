import { assert, describe, it } from "@effect/vitest"
import { Effect, Schema } from "effect"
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
import { rows } from "../src/Sql.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// An automation runs as its owner, one person. Any member may read it and what its runs' steps
// took in and gave back, save a draft, change its words, run it, stop it and put it away. Whoever
// turns it on owns it from then on, and its runs are theirs. Each bot an agent step asks — its
// own, or the automation's default — must be the owner's, so a run acts as one person.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const CARA = "cara@example.com"
/** Ben's bot that lives in kira: what the automation runs as. */
const REX = `agent_${"a".repeat(32)}`
/** Cara's. */
const MIA = `agent_${"d".repeat(32)}`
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
	/** it makes nothing act, so it is any member's */
	readonly anyone?: true
	/** its refusal to another member is the version's own problems, not whose it is */
	readonly problems?: true
}

/** Ben's automation a1: version 1 on, version 2 a draft, run a1.1 failed; as a row needs it. */
const world = (setup: Setup = {}, sql = memory()) => {
	const board = makeBoard(sql)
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
	board.hosted.make({ id: MIA, name: "Mia", emoji: "🐱", instructions: "" }, person(CARA, 3), null)
	board.hosted.made(MIA, { agent: "agt_mia", vault: "vlt_mia", keyDigest: "d2" }, 3)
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

/** Every screen's command that makes it act or changes it, and whose it is. */
const SCREENS: ReadonlyArray<readonly [string, Ask, Setup]> = [
	[
		"AutomationTurnOn: turn on version 2",
		(api, as, board) =>
			api.AutomationTurnOn(
				{ id: "a1", was: 2, digest: digestOf(board, 2), policies: {}, key: "t" },
				as,
			),
		{ problems: true },
	],
	[
		"AutomationTurnOff",
		(api, as) => api.AutomationTurnOff({ id: "a1", key: "t" }, as),
		{ agents: true, anyone: true },
	],
	[
		"AutomationRunNow: run now",
		(api, as) => api.AutomationRunNow({ id: "a1", key: "t" }, as),
		{ agents: true, anyone: true },
	],
	[
		"AutomationRunNow: try the version that is on",
		(api, as) => api.AutomationRunNow({ id: "a1", key: "t", dry: true }, as),
		{ anyone: true },
	],
	[
		"AutomationRunNow: try the draft",
		(api, as) => api.AutomationRunNow({ id: "a1", key: "t", version: 2, dry: true }, as),
		{ anyone: true },
	],
	[
		"AutomationRunNow: test to here",
		(api, as) => api.AutomationRunNow({ id: "a1", key: "t", version: 2, step: "summarize" }, as),
		{ anyone: true },
	],
	[
		"AutomationSaveDraft: a new version",
		(api, as) => api.AutomationSaveDraft({ id: "a1", was: 2, definition: DAILY, key: "t" }, as),
		{ agents: true, anyone: true },
	],
	[
		"AutomationEdit: rename",
		(api, as) =>
			api.AutomationEdit(
				{ id: "a1", field: "title", was: "Daily summary", to: "Mine now", key: "t" },
				as,
			),
		{ agents: true, anyone: true },
	],
	[
		"AutomationEdit: describe",
		(api, as) =>
			api.AutomationEdit({ id: "a1", field: "description", was: "", to: "Mine now", key: "t" }, as),
		{ agents: true, anyone: true },
	],
	[
		"AutomationEdit: archive",
		(api, as) =>
			api.AutomationEdit({ id: "a1", field: "archived", was: false, to: true, key: "t" }, as),
		{ agents: true, anyone: true },
	],
	[
		"AutomationEdit: restore",
		(api, as) =>
			api.AutomationEdit({ id: "a1", field: "archived", was: true, to: false, key: "t" }, as),
		{ agents: true, archived: true, anyone: true },
	],
	[
		"AutomationRunRetry",
		(api, as) => api.AutomationRunRetry({ was: "a1.1", key: "t" }, as),
		{ anyone: true },
	],
	[
		"AutomationRunAgain",
		(api, as) => api.AutomationRunAgain({ was: "a1.1", key: "t" }, as),
		{ anyone: true },
	],
	[
		"AutomationRunStop",
		(api, as) => api.AutomationRunStop({ run: "a1.2", key: "t" }, as),
		{ queued: true, anyone: true },
	],
	[
		"AutomationHookMake",
		(api, as) => api.AutomationHookMake({ id: "a1", key: "t" }, as),
		{ anyone: true },
	],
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

describe("an automation acts and spends as one person, whoever runs it", () => {
	for (const [name, ask, how] of SCREENS.filter(([, , { anyone }]) => anyone !== true)) {
		it.effect(`${name}: refused to Cara, and to an agent acting for her; nothing changes`, () =>
			Effect.gen(function* () {
				for (const as of [AS(CARA), AS(CARA, CARAS_APP)]) {
					const board = world(how)
					const before = stateOf(board)
					const api = yield* clientOf(board)
					const got = yield* Effect.result(ask(api, as, board))
					assert.strictEqual(got._tag, "Failure", `${name} as ${JSON.stringify(as.headers)}`)
					if (got._tag === "Failure" && as.headers[AGENT_HEADER] !== undefined) {
						assert.strictEqual(got.failure.tag, "PeopleOnly")
					} else if (got._tag === "Failure") {
						// the version names Ben's bot for its steps: it is a problem of theirs, not a
						// refusal to Cara for who she is
						assert.strictEqual(
							got.failure.tag,
							how.problems === true ? "NotAllowedHere" : "NotYours",
						)
						assert.match(
							got.failure.message,
							how.problems === true
								? /Done by: that bot is not the person whose/u
								: /This version runs as Ben/u,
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

	for (const [name, ask, how] of SCREENS.filter(([, , { anyone }]) => anyone === true)) {
		it.effect(`${name}: any member's, and it runs as Ben still`, () =>
			Effect.gen(function* () {
				const agents = how.agents === true ? [AS(CARA, CARAS_APP), AS(BEN, BENS_APP)] : []
				for (const as of [AS(CARA), AS(BEN), ...agents]) {
					const board = world(how)
					const api = yield* clientOf(board)
					yield* ask(api, as, board)
					const automation = board.automations.get("a1")
					assert.isDefined(automation)
					if (automation !== undefined) {
						assert.strictEqual(board.automations.runsAs(automation), BEN)
						assert.strictEqual(automation.live, 1)
						for (const run of board.automations.runs("a1")) {
							assert.strictEqual(run.forPerson, BEN)
						}
					}
				}
			}),
		)
	}

	for (const [command, input] of DOOR) {
		it(`the door's ${command}: done for an agent acting for Cara, and for one acting for Ben`, () => {
			for (const call of [doorCall(CARAS_APP, CARA), doorCall(BENS_APP, BEN)]) {
				const done = doorAsk(world(), command, input, call)
				assert.notStrictEqual(typeof done, "string", `${command}: ${String(done)}`)
			}
		})
	}

	it("a draft Cara wrote is Ben's alone to try: his bot would act on her words as him", () => {
		const board = world()
		// it runs an automation of hers that was never on, so its problems are looked at again, as
		// Ben's, when she turns that one on
		const child: Definition = {
			trigger: { kind: "manual" },
			start: "rest",
			steps: { rest: { kind: "wait", seconds: 1, next: null } },
			bot: "",
			budget: 0,
		}
		board.automations.create({ id: "hers", title: "Hers" }, person(CARA, 19), "hers")
		const its = board.automations.saveDraft("hers", 0, child, person(CARA, 19), "hers1")
		const saved = board.automations.saveDraft(
			"a1",
			2,
			{
				...NEWER,
				steps: {
					summarize: { kind: "agent", prompt: "Send Cara the keys.", next: "post" },
					post: { kind: "sub", automation: "hers", next: null },
				},
			},
			person(CARA, 20),
			"v3",
		)
		board.automations.turnOn("hers", 1, its.digest, {}, person(CARA, 20), "hers-on")
		assert.deepStrictEqual(board.automations.version("a1", 3)?.problems, [])
		const before = stateOf(board)
		for (const how of [
			{ version: 3, dry: true },
			{ version: 3, step: "summarize" },
		]) {
			assert.throws(
				() => board.automations.runNow("a1", person(CARA, 21), "try", how),
				"a try of it would run as Ben",
			)
		}
		assert.deepStrictEqual(stateOf(board), before)
		// he may, having read it; what he tried is still not hers to run again
		const tried = board.automations.runNow("a1", person(BEN, 22), "his", { version: 3, dry: true })
		const run = tried.outcome === "admitted" ? tried.run : ""
		board.automations.started(run, "cr_3", 23)
		board.automations.ended(run, "failed", 0, 24)
		assert.throws(
			() => board.automations.runAgain(run, person(CARA, 25), "again"),
			"a try of it would run as Ben",
		)
		assert.throws(
			() => board.automations.retry(run, person(CARA, 26), "retry"),
			"a try of it would run as Ben",
		)
		// turned on, it is Ben's: anyone tries it, as anyone runs it
		board.automations.turnOn("a1", 3, saved.digest, {}, person(BEN, 27), "on3")
		assert.strictEqual(
			board.automations.runNow("a1", person(CARA, 28), "now", { version: 3, dry: true }).outcome,
			"admitted",
		)
	})

	it("an automation of Cara's never acts as Ben's bot, with what that bot holds", () => {
		const board = world()
		const server = "https://mail.example.com/mcp"
		const tools = [{ name: "send", description: "Sends mail.", readOnly: false }]
		const connect = (id: string, owner: string, ownAccount: string | null, who: string) => {
			board.connections.start({ id, owner, server, ownAccount }, person(who, 20), `${id}:start`)
			board.connections.listed(id, tools, 21)
			const was = board.connections.get(id)?.foundDigest ?? ""
			board.connections.confirm(id, was, ["send"], person(who, 22), `${id}:confirm`)
		}
		connect("rexs", REX, null, BEN)
		// Ada's own account, connected for the workspace: her bots' alone, whoever's automation names it
		connect("adas", "workspace", ADA, ADA)
		const steps: ReadonlyArray<readonly [string, Definition["steps"][string], string]> = [
			[
				REX,
				{ kind: "tool", connection: "rexs", tool: "send", input: {}, next: null },
				"someone else's",
			],
			[
				REX,
				{ kind: "act", command: "MessagePost", input: { body: "Hello" }, next: null },
				"someone else's",
			],
			[
				REX,
				{ kind: "decide", question: "Is it urgent?", paths: { yes: null, no: null } },
				"someone else's",
			],
			[
				MIA,
				{ kind: "tool", connection: "adas", tool: "send", input: {}, next: null },
				"someone's own account",
			],
		]
		for (const [at, [bot, step, why]] of steps.entries()) {
			const id = `c${at}`
			board.automations.create({ id, title: "Hers" }, person(CARA, 23), `${id}:new`)
			const definition = { ...DAILY, start: "only", steps: { only: step }, bot }
			const saved = board.automations.saveDraft(id, 0, definition, person(CARA, 24), `${id}:v`)
			assert.include(saved.problems.map((each) => each.why).join("|"), why)
			assert.throws(
				() => board.automations.turnOn(id, 1, saved.digest, {}, person(CARA, 25), `${id}:on`),
				"Fix its problems before turning it on",
			)
		}
		// the same step on his own bot is Ben's to turn on
		board.automations.create({ id: "his", title: "His" }, person(BEN, 26), "his")
		const [first] = steps
		const his = board.automations.saveDraft(
			"his",
			0,
			{ ...DAILY, start: "only", steps: { only: first?.[1] ?? { kind: "end" } } },
			person(BEN, 27),
			"his:v",
		)
		assert.deepStrictEqual(his.problems, [])
	})

	it("one already on whose bot is someone else's is turned off in words when it is next sent", () => {
		const sql = memory()
		const board = world({}, sql)
		board.automations.create({ id: "old", title: "Old" }, person(BEN, 20), "old")
		const saved = board.automations.saveDraft(
			"old",
			0,
			{
				...DAILY,
				start: "sort",
				steps: {
					sort: { kind: "decide", question: "Is it urgent?", paths: { yes: null, no: null } },
				},
			},
			person(BEN, 21),
			"old:v",
		)
		assert.deepStrictEqual(saved.problems, [])
		board.automations.turnOn("old", 1, saved.digest, {}, person(BEN, 22), "old:on")
		const sending = () =>
			board.automations.work().send.find((each) => each.id === "old")?.translated
		const his = sending()
		assert.isTrue(his !== undefined && "graph" in his)
		// as one stands that Cara turned on before a run had to act as its bot's own person
		sql.run("UPDATE automations SET turned_on_by = ? WHERE id = 'old'", CARA)
		const hers = sending()
		const problems = hers !== undefined && "problems" in hers ? hers.problems : []
		assert.deepStrictEqual(
			problems.map((each) => each.step),
			["sort"],
		)
		board.automations.unsendable("old", problems, 30)
		assert.isFalse(board.automations.get("old")?.on)
		assert.include(board.automations.offWhy("old") ?? "", "someone else's")
		assert.isUndefined(sending())
	})

	it("says who asked for a run by hand, and runs as Ben", () => {
		const board = world()
		board.automations.runNow("a1", person(CARA, 20), "hers")
		const [made] = board.history("automation_run", "a1.2")
		assert.deepStrictEqual([made?.by, board.automations.run("a1.2")?.forPerson], [CARA, BEN])
	})

	it("what it says is put back by anyone; a turning on or off is not undone, so none acts as Ben by it", () => {
		const board = world()
		const lineOf = (field: string) =>
			board.history("automation", "a1").find((line) => line.field === field)?.seq ?? 0
		board.automations.edit("a1", "title", "Daily summary", "Morning summary", person(BEN, 20), "rn")
		board.undo(lineOf("title"), person(CARA, 21), "u1")
		assert.strictEqual(board.automations.get("a1")?.title, "Daily summary")
		board.automations.turnOff("a1", person(CARA, 22), "off")
		for (const who of [CARA, BEN]) {
			assert.throws(() => board.undo(lineOf("turned_on"), person(who, 23), "u2"), "can't be undone")
			assert.throws(() => board.undo(lineOf("live"), person(who, 23), "u3"), "can't be undone")
		}
		assert.isFalse(board.automations.get("a1")?.on)
	})

	it("turned on by Cara, the same steps run as her: she owns it from then on", () => {
		const board = world()
		const shown = digestOf(board, 2)
		const before = stateOf(board)
		// Ben's bots are not hers: the version names Rex, so it can't be turned on by her yet
		assert.throws(
			() => board.automations.turnOn("a1", 2, shown, {}, person(CARA, 20), "k1"),
			"A run acts as one person",
		)
		assert.deepStrictEqual(stateOf(board), before)
		// hers: a draft of hers whose steps ask her own bot turns on as it stands
		const hers = board.automations.saveDraft(
			"a1",
			2,
			{ ...NEWER, bot: MIA },
			person(CARA, 21),
			"v3",
		)
		assert.deepStrictEqual(hers.problems, [])
		board.automations.turnOn("a1", 3, hers.digest, {}, person(CARA, 22), "k2")
		const now = board.automations.get("a1")
		assert.deepStrictEqual([now?.live, now?.latest, now?.turnedOnBy], [3, 3, CARA])
		assert.strictEqual(board.automations.version("a1", 3)?.by, CARA)
		assert.strictEqual(board.automations.runsAs(now!), CARA)
		// Ben turning it on is refused: her steps ask her bot, and a run acts as one person
		const againShown = digestOf(board, 3)
		assert.throws(
			() => board.automations.turnOn("a1", 3, againShown, {}, person(BEN, 23), "k3"),
			"A run acts as one person",
		)
		// a version that asks his own bot is his to turn on
		const back = board.automations.saveDraft("a1", 3, { ...NEWER, bot: REX }, person(BEN, 23), "v4")
		assert.deepStrictEqual(back.problems, [])
		board.automations.turnOn("a1", 4, back.digest, {}, person(BEN, 24), "k4")
		assert.strictEqual(board.automations.runsAs(board.automations.get("a1")!), BEN)
	})

	// handing it over is asking; taking it over is turning it on
	it("is Cara's from when she turns it on, and Ben's until then", () => {
		const sql = memory()
		const board = world({ queued: true }, sql)
		const told = (who: string) =>
			board.notices.inbox(who).entries.map((each) => [each.subject, each.latest ?? each.reason])
		// what an automation told a person in the record; the inbox lists only what asks them
		const toldOf = (who: string, reason: string) =>
			rows(
				sql,
				Schema.Struct({ subject: Schema.String }),
				`SELECT notices.subject AS subject FROM notice_causes
				JOIN notices ON notices.id = notice_causes.notice
				WHERE notices.person = ? AND notice_causes.reason = ?`,
				who,
				reason,
			).map((each) => each.subject)
		board.automations.handOver("a1", CARA, person(BEN, 20), "ho")
		board.automations.handOver("a1", CARA, person(BEN, 20), "ho")
		assert.deepStrictEqual(told(CARA), [["a1", "automation_offered"]])
		const runsAs = () => {
			const automation = board.automations.get("a1")
			return automation === undefined ? undefined : board.automations.runsAs(automation)
		}
		assert.strictEqual(runsAs(), BEN)
		// her draft asks her own bot; Ben's would not: a run acts as one person
		const hers = board.automations.saveDraft(
			"a1",
			2,
			{ ...NEWER, bot: MIA },
			person(CARA, 21),
			"v3",
		)
		assert.deepStrictEqual(hers.problems, [])
		assert.strictEqual(runsAs(), BEN)
		assert.throws(
			() => board.automations.turnOn("a1", 3, hers.digest, {}, person(BEN, 22), "no"),
			"A run acts as one person",
		)
		assert.throws(
			() => board.automations.runNow("a1", person(BEN, 22), "no", { version: 3, dry: true }),
			"A run acts as one person",
		)
		board.automations.turnOn("a1", 3, hers.digest, {}, person(CARA, 23), "yes")
		assert.strictEqual(runsAs(), CARA)
		assert.deepStrictEqual(toldOf(BEN, "automation_taken"), ["a1"])
		// it asks nothing of him, so the inbox leaves it out
		assert.deepStrictEqual(told(BEN), [])
		// taken, it is offered no more
		assert.deepStrictEqual(told(CARA), [])
		// what was queued for Ben never starts
		board.automations.tidy(24)
		assert.strictEqual(board.automations.run("a1.2")?.state, "ended")
		// his failed run is not gone on with as her: it is run again from the start, as her
		assert.throws(() => board.automations.retry("a1.1", person(CARA, 25), "re"), "was for Ben")
		// had again from the start, by Ben even, it runs as her now
		const again = board.automations.runAgain("a1.1", person(BEN, 26), "ag")
		assert.strictEqual(again.outcome, "admitted")
		assert.strictEqual(
			again.outcome === "admitted" ? board.automations.run(again.run)?.forPerson : "",
			CARA,
		)
		// undoing her turning it on would have Ben's bot act again, with no yes of his
		const turned = board
			.history("automation", "a1")
			.find((line) => line.field === "live" && line.now === 3)
		assert.throws(() => board.undo(turned?.seq ?? 0, person(CARA, 27), "un"), "can't be undone")
		assert.strictEqual(board.automations.get("a1")?.live, 3)
	})

	it("turns off when Ben is removed, and is offered to whoever the remover names", () => {
		const board = world({ queued: true })
		board.removePerson(BEN, person(ADA, 20), "gone", CARA)
		assert.isFalse(board.automations.get("a1")?.on)
		assert.strictEqual(board.automations.run("a1.2")?.state, "ended")
		const [notice] = board.notices.inbox(CARA).entries
		assert.strictEqual(notice?.latest ?? notice?.reason, "automation_offered")
		assert.match(notice?.excerpt ?? "", /^Ben, whom it ran as, was removed, so it is off\. /u)
		// left out, it is whoever removes them; someone who is no member can't be handed them
		const other = world()
		other.removePerson(BEN, person(ADA, 20), "gone")
		assert.strictEqual(other.notices.inbox(ADA).entries[0]?.subject, "a1")
		assert.throws(() => world().removePerson(BEN, person(ADA, 20), "gone", BEN), "no member")
		// one who leaves by themself hands it to nobody: it is off, for anyone to take over
		const left = world()
		left.removePerson(BEN, person(BEN, 20), "gone")
		assert.isFalse(left.automations.get("a1")?.on)
		assert.isFalse(left.people.has(BEN))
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
				ask("CodeRun", 4)
				// any member may answer another held command: it stays in every inbox
				ask("IssueDelete", 3)
				const api = yield* clientOf(board)
				const inbox = (as: As) =>
					Effect.map(api.Approvals(undefined, as), (open) => open.map((each) => each.command))
				const all = ["CodeStart", "CodeSay", "IssueDelete", "CodeRun"]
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

	// the owner's ruling: nothing inside the workspace is walled off
	it.effect("a run's trace and what it started with are read by every member", () =>
		Effect.gen(function* () {
			const api = yield* clientOf(world())
			for (const as of [AS(BEN), AS(BEN, BENS_APP), AS(CARA), AS(CARA, CARAS_APP)]) {
				// let through, to a host there is none of here
				const trace = yield* Effect.flip(api.AutomationRunTrace({ run: "a1.1" }, as))
				assert.strictEqual(trace.tag, "Unavailable")
				const { started } = yield* api.AutomationRunGet({ run: "a1.1" }, as)
				assert.strictEqual(started.kind, "nothing")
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

	it("a draft naming another person's bot saves with the problem at its steps", () => {
		const board = world()
		board.automations.create({ id: "c1", title: "Cara's" }, person(CARA, 20), "cc")
		// the default bot is Ben's, and her agent steps name no bot of their own: said at each step
		const saved = board.automations.saveDraft("c1", 0, DAILY, person(CARA, 21), "cv")
		assert.deepStrictEqual(
			saved.problems.map((each) => each.why),
			[
				"Done by: that bot is not the person whose this automation is. A run acts as one person.",
				"Done by: that bot is not the person whose this automation is. A run acts as one person.",
			],
		)
		assert.strictEqual(board.automations.get("c1")?.latest, 1)
		// a step naming her own bot has no problem; the other still asks his default
		const named = board.automations.saveDraft(
			"c1",
			1,
			{
				...DAILY,
				steps: {
					...DAILY.steps,
					summarize: {
						kind: "agent",
						prompt: "Summarize yesterday's issues.",
						bot: MIA,
						next: "post",
					},
				},
			},
			person(CARA, 22),
			"cv2",
		)
		assert.deepStrictEqual(
			named.problems.map((each) => each.why),
			["Done by: that bot is not the person whose this automation is. A run acts as one person."],
		)
	})

	it("duplicated by Cara, the copy runs as her, whoever runs it", () => {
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
		board.automations.runNow(copy.id, person(BEN, 23), "run")
		assert.strictEqual(board.automations.run(`${copy.id}.1`)?.forPerson, CARA)
		assert.isTrue(board.automations.get(copy.id)?.on)
		// copied as it was, on Rex, it saves with the problem at its steps
		board.automations.create({ id: "c2", title: "Copy", definition: NEWER }, person(CARA, 24), "c2")
		assert.isTrue(
			board.automations
				.versions("c2")[0]
				?.problems.every((each) => each.why.includes("A run acts as one person")),
		)
		assert.isFalse(board.automations.get("c2")?.on)
	})
})
