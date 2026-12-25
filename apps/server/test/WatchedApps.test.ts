import type { Graph } from "@kira/board/AutomationGraph"
import { makeBoard } from "@kira/board/Board"
import { person } from "@kira/board/Values"
import { PAGE_FAILS_MOST } from "@kira/board/WatchedPages"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import type * as Schema from "effect/Schema"
import { TestClock } from "effect/testing"
import { CheckfuError } from "../src/Checkfu.ts"
import type { CheckfuRun } from "../src/Checkfu.ts"
import { ANSWER_EVERY, ANSWER_MOST, watchedApps } from "../src/WatchedApps.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"

// A connected app a bot watches is asked by the agent service, as an automation of one step, and
// kira's clock is the only schedule. The service here keeps what it is sent and answers as told.

const ADA = "ada@example.com"
const MAX = `agent_${"a".repeat(32)}`
const WATCH = `watch_${"1".repeat(12)}`
const SERVER = "https://sheets.example.com/mcp"
const T0 = Date.UTC(2026, 11, 14, 8, 0)
const HOUR = 3_600_000

const setUp = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.hosted.make(
		{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
		person(ADA, 2),
		"https://door",
	)
	board.hosted.made(MAX, { agent: "agent_host_max", vault: "vlt_max", keyDigest: "d1" }, 3)
	board.connections.start({ id: "sheets", owner: MAX, server: SERVER }, person(ADA, 4), "start")
	board.connections.checked(
		"sheets",
		{
			attempt: 1,
			ok: true,
			tools: [{ name: "list_rows", description: "Lists rows.", readOnly: true }],
		},
		5,
	)
	board.connections.confirm(
		"sheets",
		board.connections.get("sheets")?.foundDigest ?? "",
		["list_rows"],
		person(ADA, 6),
		"confirm",
	)
	board.watches.add(
		{
			id: WATCH,
			bot: MAX,
			prompt: "Tell me who signed up.",
			kind: "app",
			app: { connection: "sheets", tool: "list_rows", input: { sheet: "Sign-ups" }, every: 60 },
		},
		person(ADA, T0),
	)

	/** What the service was sent, what it says of a run, and which of its calls fail. */
	const service = {
		copies: new Map<string, Graph>(),
		runs: new Map<string, string>(),
		asked: [] as Array<string>,
		status: "succeeded",
		output: "Bob" as Schema.Json,
		error: undefined as string | undefined,
		stored: undefined as number | undefined,
		credentials: 1,
		down: new Set<string>(),
		away: { status: 503, message: "starting up" } as ConstructorParameters<typeof CheckfuError>[0],
	}
	const unless = <A>(call: string, work: () => A) =>
		Effect.suspend(() =>
			service.down.has(call) ? Effect.fail(new CheckfuError(service.away)) : Effect.sync(work),
		)
	const clock = watchedApps(board, {
		credentials: () =>
			unless("credentials", () =>
				Array.from({ length: service.credentials }, (_, at) => ({
					id: `cred_${at + 1}`,
					auth: { type: "mcp_oauth", mcp_server_url: SERVER },
				})),
			),
		testTools: (graph) =>
			unless("testTools", () => ({ checked: Object.keys(graph.nodes).length, problems: [] })),
		twin: ({ checkfuId, graph }) =>
			unless("twin", () => {
				const id =
					checkfuId !== null && service.copies.has(checkfuId)
						? checkfuId
						: `auto_${service.runs.size + service.copies.size + 1}`
				service.copies.set(id, graph)
				return id
			}),
		runAutomation: (copy, key) =>
			Effect.suspend(() => {
				if (!service.copies.has(copy)) {
					return Effect.fail(
						new CheckfuError({
							status: 404,
							message: `Automation ${copy} not found.`,
							note: { type: "not_found_error" },
						}),
					)
				}
				service.asked.push(key)
				const run = service.runs.get(key) ?? `run_${service.runs.size + 1}`
				service.runs.set(key, run)
				// a lost answer: the run is there, and kira does not hear of it
				return unless("runAutomation", () => run)
			}),
		automationRun: (id) =>
			unless("automationRun", (): CheckfuRun => ({
				id,
				status: service.status,
				steps:
					service.status === "running"
						? []
						: [
								{
									node: "ask",
									exit: service.error === undefined ? "out" : "error",
									...(service.error === undefined ? {} : { error: { message: service.error } }),
									...(service.stored === undefined
										? { output: service.output }
										: { stored_output: { size_bytes: service.stored } }),
								},
							],
			})),
		stepOutput: () => unless("stepOutput", () => service.output),
	})
	const at = (time: number) =>
		Effect.andThen(
			TestClock.setTime(time),
			Effect.suspend(() => clock.tend(time)),
		)
	/** One check: asked, and its answer looked for. */
	const check = (time: number) => Effect.andThen(at(time), at(time + ANSWER_EVERY))
	return {
		board,
		service,
		clock,
		at,
		check,
		watch: () => board.watches.of(MAX, ADA)[0],
		next: () => Effect.runSync(clock.nextDue(0)),
	}
}

describe("the clock of the apps bots watch", () => {
	it.effect("asks with the connection's credential, and only a new answer starts the bot", () =>
		Effect.gen(function* () {
			const { board, service, at, check, next } = setUp()
			assert.strictEqual(next(), T0)
			yield* at(T0)
			assert.deepStrictEqual(
				[...service.copies.values()],
				[
					{
						start: "ask",
						nodes: {
							ask: {
								type: "tool",
								target: { type: "mcp", url: SERVER, name: "list_rows" },
								vault_id: "vlt_max",
								credential_id: "cred_1",
								idempotent: true,
								arguments: { sheet: "Sign-ups" },
								then: { out: null, error: null },
							},
						},
					},
				],
			)
			assert.strictEqual(next(), T0 + ANSWER_EVERY)
			yield* at(T0 + ANSWER_EVERY)
			yield* check(T0 + 2 * HOUR)
			assert.isNull(board.watches.due(T0 + 2 * HOUR + ANSWER_EVERY), "the same answer")
			service.output = [{ type: "text", text: "Bob\nCleo" }]
			yield* check(T0 + 4 * HOUR)
			assert.isNotNull(board.watches.due(T0 + 4 * HOUR + ANSWER_EVERY))
			// one copy, sent once, however often it is asked
			assert.strictEqual(service.copies.size, 1)
			assert.strictEqual(service.runs.size, 3)
		}),
	)

	it.effect("waits for an answer that is slow, and gives up on one that never comes", () =>
		Effect.gen(function* () {
			const { service, at, watch, next } = setUp()
			service.status = "running"
			yield* at(T0)
			yield* at(T0 + ANSWER_EVERY)
			assert.isNull(watch()?.page?.fault)
			assert.strictEqual(next(), T0 + 2 * ANSWER_EVERY)
			yield* at(T0 + ANSWER_MOST + 1)
			assert.strictEqual(watch()?.page?.fault, "it took too long to answer")
			assert.strictEqual(service.runs.size, 1, "one run was asked for")
		}),
	)

	it.effect("asks the same run again when the answer to asking was lost", () =>
		Effect.gen(function* () {
			const { board, service, at } = setUp()
			service.down.add("runAutomation")
			yield* at(T0)
			assert.deepInclude(board.watches.appsDue(1)[0], { run: null, due: T0 + HOUR })
			service.down.clear()
			// its person asks for it now, at the time it was first due: it is the run there already is
			board.watches.check(WATCH, person(ADA, T0))
			yield* at(T0)
			assert.strictEqual(service.asked.length, 2)
			assert.strictEqual(service.runs.size, 1)
		}),
	)

	it.effect("holds nothing against the app when the service is away", () =>
		Effect.gen(function* () {
			const { service, at, watch } = setUp()
			for (const [n, call] of ["credentials", "testTools", "twin"].entries()) {
				service.down = new Set([call])
				yield* at(T0 + n * 2 * HOUR)
			}
			service.down.clear()
			yield* at(T0 + 8 * HOUR)
			service.down.add("automationRun")
			yield* at(T0 + 8 * HOUR + ANSWER_EVERY)
			yield* at(T0 + 8 * HOUR + ANSWER_MOST + 1)
			assert.isNull(watch()?.page?.fault)
			assert.isFalse(watch()?.paused)
		}),
	)

	it.effect("pauses after a few failures of the app, saying what the service said", () =>
		Effect.gen(function* () {
			const { service, check, watch } = setUp()
			service.status = "failed"
			service.error = "The tool failed."
			for (let n = 0; n < PAGE_FAILS_MOST; n += 1) {
				yield* check(T0 + n * 2 * HOUR)
			}
			assert.isTrue(watch()?.paused)
			assert.strictEqual(watch()?.page?.fault, "The tool failed.")
			assert.strictEqual(service.runs.size, PAGE_FAILS_MOST)
		}),
	)

	it.effect("says why when the service will not have it, as when it is full", () =>
		Effect.gen(function* () {
			const { service, at, watch } = setUp()
			service.down.add("twin")
			service.away = {
				status: 429,
				message: "Too many automations.",
				note: { type: "rate_limit_error", code: "automation_capacity_reached" },
			}
			yield* at(T0)
			assert.isNotNull(watch()?.page?.fault)
			assert.isFalse(watch()?.paused)
		}),
	)

	it.effect("has its bot made again when the service no longer knows the bot's agent", () =>
		Effect.gen(function* () {
			const { board, service, at, watch } = setUp()
			service.down.add("twin")
			service.away = {
				status: 404,
				message: "Agent agent_host_max not found.",
				note: { type: "not_found_error" },
			}
			yield* at(T0)
			assert.isNull(watch()?.page?.fault)
			assert.isNull(board.hosted.onHost(MAX))
			assert.deepStrictEqual(board.watches.appsDue(5), [], "asked once the bot is there again")
		}),
	)

	it.effect("asks nothing while its bot is stopped at its monthly limit, and goes on after", () =>
		Effect.gen(function* () {
			const { board, service, at, watch, next } = setUp()
			board.hosted.edit(MAX, { limit: 5_000_000 }, person(ADA, T0))
			const spent = (micros: number, when: number) =>
				board.botBudgets.kept(
					{ bot: MAX, agent: "agent_host_max" },
					{ budget: "bdg_1", limit: 5_000_000, spent: micros },
					when,
				)
			spent(5_000_000, T0)
			yield* at(T0)
			assert.strictEqual(service.runs.size, 0)
			assert.isNull(watch()?.page?.fault)
			assert.strictEqual(next(), T0 + HOUR)
			spent(0, T0 + 1)
			yield* at(T0 + HOUR)
			assert.strictEqual(service.runs.size, 1)
		}),
	)

	it.effect("asks nothing once the tool is turned off, or no one credential is the app's", () =>
		Effect.gen(function* () {
			const { board, service, at, watch } = setUp()
			service.credentials = 2
			yield* at(T0)
			assert.match(watch()?.page?.fault ?? "", /2 credentials/u)
			service.credentials = 1
			board.connections.setPolicy("sheets", "list_rows", "ask", "off", person(ADA, T0), "off")
			yield* at(T0 + 2 * HOUR)
			assert.match(watch()?.page?.fault ?? "", /turned off/u)
			assert.strictEqual(service.runs.size, 0)
		}),
	)

	it.effect("makes its copy again when the service no longer knows it", () =>
		Effect.gen(function* () {
			const { service, check, watch } = setUp()
			yield* check(T0)
			service.copies.clear()
			yield* check(T0 + 2 * HOUR)
			yield* check(T0 + 2 * HOUR + 2 * ANSWER_EVERY)
			assert.strictEqual(service.copies.size, 1)
			assert.strictEqual(service.runs.size, 2)
			assert.isNull(watch()?.page?.fault)
		}),
	)

	it.effect("reads an answer the service keeps apart, and says when one is too long", () =>
		Effect.gen(function* () {
			const { service, check, watch } = setUp()
			service.stored = 1000
			yield* check(T0)
			assert.isNotNull(watch()?.page?.checkedAt)
			assert.isNull(watch()?.page?.fault)
			service.stored = 10 * 1024 * 1024
			yield* check(T0 + 2 * HOUR)
			assert.strictEqual(watch()?.page?.fault, "its answer is too long to compare")
		}),
	)
})
