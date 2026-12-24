import { makeBoard } from "@kira/board/Board"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Layer, Option, Redacted, Schema } from "effect"
import { HttpClient, HttpClientResponse } from "effect/http"
import { TestClock } from "effect/testing"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { makeCheckfu, planApprovedBy } from "../src/Checkfu.ts"
import { codeTools, readOnlyTools } from "../src/CheckfuTools.ts"
import { makeCodeRoutes } from "../src/CodeRoutes.ts"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import { answeredBy, builtOf } from "./Calls.ts"
import { standingsClocks } from "./host.ts"

// Approving a plan on a host that behaves as the release on live does (fc9c5a06): a session's tools
// are read as a turn begins and stay that turn's, a held call's result sets the same turn going
// again, and a message sent while a turn runs is read in that turn. So the go-ahead must reach the
// agent in the turn after the one that proposed the plan, or it has nothing to carry it out with.

const ADA = "ada@example.com"
const SESSION = `code_${"a".repeat(32)}`
const PLAN_CALL = "sevt_p"
const ASKS = `/api/code/sessions/${SESSION}/asks/${PLAN_CALL}`

const Sent = Schema.Struct({
	events: Schema.Array(
		Schema.Struct({
			type: Schema.String,
			content: Schema.Array(Schema.Struct({ text: Schema.String })),
		}),
	),
})
const Tools = Schema.Struct({ tools: Schema.Array(Schema.Unknown) })

/** What an event says beyond its kind: the call it is or answers, or why the turn rests. */
interface EventMore {
	readonly id?: string
	readonly name?: string
	readonly input?: { readonly plan: string }
	readonly custom_tool_use_id?: string
	readonly stop_reason?: { readonly type: string; readonly event_ids?: ReadonlyArray<string> }
}
interface HostEvent extends EventMore {
	readonly id: string
	readonly seq: number
	readonly type: string
	readonly created_at: string
}
interface HostTurn {
	readonly tools: "reading" | "all"
	readonly heard: Array<string>
}

/** The host with one session, resting on its plan: its turns, and what each read with which tools. */
const oldHost = () => {
	const events: Array<HostEvent> = []
	const named = new Set<string>()
	const turns: Array<HostTurn> = [{ tools: "reading", heard: ["Build it"] }]
	const host = { tools: "reading" as HostTurn["tools"], running: false, refuses: false }
	const add = (type: string, more: EventMore = {}) => {
		const seq = events.length + 1
		events.push({ id: `e${seq}`, seq, type, created_at: new Date(seq).toISOString(), ...more })
	}
	const proposes = () => {
		add("session.status_running")
		add("agent.custom_tool_use", { id: PLAN_CALL, name: "propose_plan", input: { plan: "1. Fix" } })
		add("session.status_idle", {
			stop_reason: { type: "requires_action", event_ids: [PLAN_CALL] },
		})
	}
	const take = (type: string, text: string) => {
		if (type === "user.message" && !host.running) {
			turns.push({ tools: host.tools, heard: [text] })
		} else {
			turns.at(-1)?.heard.push(text)
		}
		add(type, type === "user.custom_tool_result" ? { custom_tool_use_id: PLAN_CALL } : {})
		if (!host.running) {
			host.running = true
			add("session.status_running")
		}
	}
	proposes()
	const client = HttpClient.make((request) =>
		Effect.sync(() => {
			const path = new URL(request.url).pathname
			const body =
				request.body._tag === "Uint8Array" ? new TextDecoder().decode(request.body.body) : ""
			const answer = () => {
				if (path.endsWith("/events") && request.method === "POST") {
					if (host.refuses) {
						return Response.json({ error: { message: "bad" } }, { status: 400 })
					}
					const name = request.headers["idempotency-key"] ?? ""
					if (name === "" || !named.has(name)) {
						named.add(name)
						for (const event of Schema.decodeSync(Schema.fromJsonString(Sent))(body).events) {
							take(event.type, event.content.map(({ text }) => text).join(""))
						}
					}
					return Response.json({ data: [] })
				}
				if (path.endsWith("/events")) {
					return Response.json({ data: events.toReversed(), next_page: null })
				}
				if (path === "/v1/sessions/run_1" && request.method === "POST") {
					const { tools } = Schema.decodeSync(Schema.fromJsonString(Tools))(body)
					host.tools = JSON.stringify(tools) === JSON.stringify(readOnlyTools) ? "reading" : "all"
					return Response.json({ id: "run_1" })
				}
				if (path === "/v1/sessions/run_1") {
					return Response.json({ agent: { id: "agent_1" } })
				}
				if (path === "/v1/agents/agent_1") {
					return Response.json({ version: 1, tools: codeTools })
				}
				return Response.json({ data: [], next_page: null })
			}
			return HttpClientResponse.fromWeb(request, answer())
		}),
	)
	return {
		host,
		turns,
		layer: Layer.succeed(HttpClient.HttpClient, client),
		/** The turn that runs ends. */
		rests: () => {
			host.running = false
			add("session.status_idle", { stop_reason: { type: "end_turn" } })
		},
	}
}

const setUp = Effect.gen(function* () {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.code.host(
		{ id: SESSION, title: "Go", prompt: "Build it", model: "m", planFirst: true },
		person(ADA, 2),
		"k1",
	)
	board.code.attach(SESSION, "run_1", person(ADA, 3), "k2")
	board.code.stood(SESSION, "waiting", 4)
	const made = oldHost()
	const checkfu = yield* makeCheckfu(
		{ url: "http://host.test", key: Redacted.make("k") },
		made.layer,
	)
	const routes = builtOf(makeCodeRoutes(board, checkfu))
	const [clock] = standingsClocks(board, checkfu)
	const decide = (body: {
		readonly decision: "approve" | "changes" | "reject"
		readonly note?: string
	}) =>
		Effect.map(
			answeredBy(
				routes,
				new Request(`http://kira${ASKS}`, {
					method: "POST",
					headers: { [ACTOR_HEADER]: ADA },
					body: JSON.stringify(body),
				}),
			),
			Option.match({ onNone: () => 0, onSome: ({ status }) => status }),
		)
	/** The alarm rings when the clock next asks to. */
	const rings = Effect.gen(function* () {
		const due = (yield* clock?.nextDue(0) ?? Effect.succeed(null)) ?? 0
		yield* clock?.tend(due) ?? Effect.void
		return due
	})
	const waits = () => board.codeWaiting.list(SESSION, person(ADA, 99)).map(({ text }) => text)
	return { ...made, board, decide, rings, waits }
})

describe("a plan approved where a turn keeps the tools it began with", () => {
	it.effect("the go-ahead begins a turn of its own, with every tool, and goes once", () =>
		Effect.gen(function* () {
			const { decide, rests, rings, turns, waits } = yield* setUp
			assert.strictEqual(yield* decide({ decision: "approve" }), 204)
			// the turn that proposed it is told to end, and reads nothing more
			assert.deepStrictEqual(turns, [
				{ tools: "reading", heard: ["Build it", planApprovedBy("Ada")] },
			])
			assert.deepStrictEqual(waits(), ["Go ahead with the plan."])
			// pressed again: the call is answered, so nothing more waits or goes
			assert.strictEqual(yield* decide({ decision: "approve" }), 409)
			// still running when looked at: not sent into it
			yield* rings
			assert.strictEqual(turns.length, 1)
			rests()
			yield* rings
			yield* rings
			assert.deepStrictEqual(turns.slice(1), [{ tools: "all", heard: ["Go ahead with the plan."] }])
			assert.deepStrictEqual(waits(), [])
		}),
	)

	it.effect("the go-ahead goes before what its person had left waiting", () =>
		Effect.gen(function* () {
			const { board, decide, rests, rings, turns } = yield* setUp
			board.codeWaiting.add({ id: "w1", session: SESSION, text: "And the footer" }, person(ADA, 5))
			yield* TestClock.adjust("1 second")
			yield* decide({ decision: "approve" })
			rests()
			yield* rings
			rests()
			yield* rings
			assert.deepStrictEqual(
				turns.slice(1).map(({ heard }) => heard),
				[["Go ahead with the plan."], ["And the footer"]],
			)
		}),
	)

	it.effect("with no page open, it is looked for every few seconds, not a minute on", () =>
		Effect.gen(function* () {
			const { decide, rings } = yield* setUp
			yield* decide({ decision: "approve" })
			assert.isAtMost(yield* rings, 10_000)
		}),
	)

	it.effect("an approval whose answer did not go keeps one go-ahead, and a no takes it back", () =>
		Effect.gen(function* () {
			const { board, decide, host, waits } = yield* setUp
			host.refuses = true
			assert.notStrictEqual(yield* decide({ decision: "approve" }), 204)
			assert.notStrictEqual(yield* decide({ decision: "changes", note: "Skip the tests" }), 204)
			assert.deepStrictEqual(waits(), [
				"Go ahead with the plan, with these changes: Skip the tests",
			])
			host.refuses = false
			assert.strictEqual(yield* decide({ decision: "reject" }), 204)
			assert.deepStrictEqual(waits(), [])
			assert.strictEqual(board.code.get(SESSION)?.mode, "plans_first")
		}),
	)
})
