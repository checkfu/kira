import { makeBoard } from "@kira/board/Board"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as Option from "effect/Option"
import { TestClock } from "effect/testing"
import { createHmac } from "node:crypto"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import { LOOK_AT_REST_EVERY, LOOK_AT_WORK_EVERY } from "../src/CodeStandings.ts"
import { HOST_HOOK_WINDOW, makeHostCall, makeHostHookScreen } from "../src/HostHook.ts"
import { answeredBy, builtOf } from "./Calls.ts"
import { scriptedHost, standingsClocks } from "./host.ts"

// The agent service's calls: believed only after their signature checks against the secret it gave,
// inside the window, once each; and what a call names is looked at once.

const ADA = "ada@example.com"
const START = 1_800_000_000_000
const SECRET_BYTES = Buffer.from("a signing secret of enough length!!")
const SECRET = `whsec_${SECRET_BYTES.toString("base64")}`

const body = (session: string, type = "session.status_idled") =>
	JSON.stringify({
		type: "event",
		id: "evt_1",
		created_at: new Date(START).toISOString(),
		data: { type, id: session },
	})

/** The headers the service signs a call with, as its own library does. */
const signedHeaders = (payload: string, id: string, at: number, secret = SECRET_BYTES) => {
	const seconds = Math.floor(at / 1000)
	const mac = createHmac("sha256", secret).update(`${id}.${seconds}.${payload}`).digest("base64")
	return {
		"webhook-id": id,
		"webhook-timestamp": String(seconds),
		"webhook-signature": `v1,${mac}`,
	}
}

const setUp = (
	registered = true,
	adopt?: (
		run: string,
		at: number,
	) => Effect.Effect<"taken" | "ended" | "known" | "not ours" | "unread">,
	turnEnded?: (run: string) => Effect.Effect<void>,
	moved?: (now: number) => void,
) => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	const host = scriptedHost()
	board.code.host({ id: "code_0", title: "Go", prompt: "Build it" }, person(ADA, START), "k0")
	const run = Effect.runSync(
		Effect.map(
			host.start({
				kiraId: "code_0",
				attempt: "code_0",
				model: "m",
				title: "Go",
				text: "Build it",
			}),
			(started) => {
				board.code.attach("code_0", started, person(ADA, START), "a0")
				return started
			},
		),
	)
	if (registered) {
		board.hostHook.register("wh_1", SECRET, "https://kira.example/api/code/github", START)
	}
	const call = makeHostCall(board, host, adopt, turnEnded, moved)
	const send = (payload: string, headers: Record<string, string>) =>
		call.pipe(
			Effect.provideService(
				HttpServerRequest.HttpServerRequest,
				HttpServerRequest.fromWeb(
					new Request("https://kira.internal/api/code/github", {
						method: "POST",
						headers: { "content-length": String(payload.length), ...headers },
						body: payload,
					}),
				),
			),
		)
	return { board, host, run, send }
}

describe("a call from the agent service", () => {
	it.effect("is not there until a person has registered the webhook", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(START)
			const { run, send } = setUp(false)
			const payload = body(run)
			assert.strictEqual((yield* send(payload, signedHeaders(payload, "d1", START))).status, 404)
		}),
	)

	it.effect("looks at the one session it names, at once, when its signature checks", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(START)
			const { board, host, run, send } = setUp()
			host.moves(run, { turn: "ready", said: "Which page?", asks: false, at: START + 1000 })
			const payload = body(run)
			const answered = yield* send(payload, signedHeaders(payload, "d1", START + 2000))
			assert.strictEqual(answered.status, 202)
			// exactly one look, of that session, and the board says what the host said
			assert.deepStrictEqual(host.looked, [run])
			assert.strictEqual(board.code.get("code_0")?.life._tag, "Idle")
			// and the webhook is heard from now on
			assert.strictEqual(board.hostHook.hearing(), "hearing")
		}),
	)

	// What a bot's chat or an automation's run waits on is a session kira holds no code row for: the call
	// still says a session moved, so the clocks that ask the host on a timer ask at once.
	it.effect(
		"says a session moved, one of a bot's or an automation's as well as a code session's",
		() =>
			Effect.gen(function* () {
				yield* TestClock.setTime(START)
				const heard: Array<number> = []
				const { send } = setUp(true, undefined, undefined, (now) => void heard.push(now))
				const other = body("sesn_a_bots_chat")
				const answered = yield* send(other, signedHeaders(other, "d1", START + 1000))
				assert.strictEqual(answered.status, 202)
				assert.deepStrictEqual(heard, [START])
				// not for a call that fails its signature, nor for one it has taken before, nor for an event it does not read
				const forged = body("sesn_a_bots_chat")
				yield* send(forged, {
					...signedHeaders(forged, "d2", START + 1000),
					"webhook-signature": "v1,AAAA",
				})
				yield* send(other, signedHeaders(other, "d1", START + 1000))
				const unread = body("sesn_a_bots_chat", "session.created")
				yield* send(unread, signedHeaders(unread, "d3", START + 1000))
				assert.deepStrictEqual(heard, [START])
			}),
	)

	it.effect(
		"tells that a session's turn ended when the host says it idled, and not for another event",
		() =>
			Effect.gen(function* () {
				yield* TestClock.setTime(START)
				const ended: Array<string> = []
				const { run, send } = setUp(true, undefined, (session) =>
					Effect.sync(() => void ended.push(session)),
				)
				const started = body(run, "session.status_run_started")
				yield* send(started, signedHeaders(started, "d1", START + 1000))
				assert.deepStrictEqual(ended, [])
				const idled = body(run)
				yield* send(idled, signedHeaders(idled, "d2", START + 2000))
				assert.deepStrictEqual(ended, [run])
			}),
	)

	it.effect(
		"hands a session kira holds no row for to be taken up only when it says it started",
		() =>
			Effect.gen(function* () {
				yield* TestClock.setTime(START)
				const asked: Array<string> = []
				const { send } = setUp(true, (run) =>
					Effect.sync(() => {
						asked.push(run)
						return "ended" as const
					}),
				)
				const started = body("sess_outside", "session.status_run_started")
				const answered = yield* send(started, signedHeaders(started, "d1", START))
				assert.deepStrictEqual([answered.status, asked], [202, ["sess_outside"]])
				// a session that only stopped is nobody to take up
				const idled = body("sess_other", "session.status_idled")
				yield* send(idled, signedHeaders(idled, "d2", START))
				assert.deepStrictEqual(asked, ["sess_outside"])
			}),
	)

	it.effect(
		"is refused with a signature of another secret, a changed body, or none, and does no work",
		() =>
			Effect.gen(function* () {
				yield* TestClock.setTime(START)
				const { board, host, run, send } = setUp()
				const payload = body(run)
				const other = signedHeaders(
					payload,
					"d1",
					START,
					Buffer.from("another secret, also long enough!"),
				)
				assert.strictEqual((yield* send(payload, other)).status, 401)
				const good = signedHeaders(payload, "d2", START)
				assert.strictEqual((yield* send(`${payload} `, good)).status, 401)
				assert.strictEqual((yield* send(payload, { "webhook-id": "d3" })).status, 401)
				assert.deepStrictEqual(host.looked, [])
				// nothing was believed: not heard
				assert.strictEqual(board.hostHook.hearing(), "waiting")
			}),
	)

	it.effect(
		"is refused outside the window, whatever its signature, and a replay does nothing again",
		() =>
			Effect.gen(function* () {
				yield* TestClock.setTime(START)
				const { host, run, send } = setUp()
				const payload = body(run)
				const stale = signedHeaders(payload, "d1", START - (HOST_HOOK_WINDOW + 5) * 1000)
				assert.strictEqual((yield* send(payload, stale)).status, 401)
				const now = signedHeaders(payload, "d2", START)
				assert.strictEqual((yield* send(payload, now)).status, 202)
				assert.strictEqual((yield* send(payload, now)).status, 200)
				assert.deepStrictEqual(host.looked, [run])
			}),
	)

	it.effect(
		"says no more than it read: a session kira does not have, or an event it does not act on",
		() =>
			Effect.gen(function* () {
				yield* TestClock.setTime(START)
				const { board, host, send } = setUp()
				const unknown = body("run_nobody")
				assert.strictEqual((yield* send(unknown, signedHeaders(unknown, "d1", START))).status, 202)
				const other = body("run_code_0", "vault.created")
				assert.strictEqual((yield* send(other, signedHeaders(other, "d2", START))).status, 202)
				assert.deepStrictEqual(host.looked, [])
				// both were signed, so both were heard
				assert.strictEqual(board.hostHook.hearing(), "hearing")
			}),
	)
})

describe("how often kira asks the agent service meanwhile", () => {
	it.effect("is every minute until a signed call has come, and every five once it has", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(START)
			const { board, host } = setUp()
			const [clock] = standingsClocks(board, host)
			if (clock === undefined) {
				throw new Error("no clock")
			}
			// registered, and nothing heard: as it always was
			assert.strictEqual(board.hostHook.hearing(), "waiting")
			assert.strictEqual(yield* clock.nextDue(START), START + LOOK_AT_WORK_EVERY)
			board.hostHook.heard(START)
			assert.strictEqual(yield* clock.nextDue(START), START + LOOK_AT_REST_EVERY)
		}),
	)

	it.effect(
		"goes back to every minute when the timer finds a session moved with no call about it, until one comes",
		() =>
			Effect.gen(function* () {
				yield* TestClock.setTime(START)
				const { board, host, run } = setUp()
				const [clock] = standingsClocks(board, host)
				if (clock === undefined) {
					throw new Error("no clock")
				}
				board.hostHook.heard(START)
				host.moves(run, { turn: "ready", said: "Done.", asks: false, at: START + 1000 })
				yield* clock.tend(START + LOOK_AT_REST_EVERY)
				assert.strictEqual(board.hostHook.hearing(), "missed")
				// a call comes again: heard
				board.hostHook.heard(START + LOOK_AT_REST_EVERY + 1000)
				assert.strictEqual(board.hostHook.hearing(), "hearing")
			}),
	)
})

describe("a person's press to hear from the agent service", () => {
	/** The screen's route, with an agent service that records what it was asked and can lack the route. */
	const screen = (routes = true) => {
		const board = makeBoard(memory())
		board.people.join(ADA, "Ada", person(ADA, 1))
		const asked: Array<string> = []
		const route = builtOf(
			makeHostHookScreen(board, {
				hasRoute: () => Effect.succeed(routes),
				setsMachines: Effect.succeed(routes),
				setsBudgets: Effect.succeed(routes),
				setsEfforts: Effect.succeed(routes),
				lacks: Effect.succeed(routes ? [] : ["A hosted session's files can't be opened."]),
				addWebhook: (url, events) =>
					Effect.sync(() => {
						asked.push(`add ${url} ${events.length}`)
						return { id: `wh_${asked.length}`, signing_secret: SECRET }
					}),
				dropWebhook: (id) =>
					Effect.sync(() => {
						asked.push(`drop ${id}`)
					}),
			}),
		)
		const press = (method: string, door?: string) =>
			Effect.flatMap(
				answeredBy(
					route,
					new Request("https://kira.internal/api/code/host-hook", {
						method,
						headers: { [ACTOR_HEADER]: ADA },
						...(method === "POST" ? { body: JSON.stringify({ door }) } : {}),
					}),
				),
				(found) =>
					Option.isNone(found) ? Effect.die(new Error("no route")) : Effect.succeed(found.value),
			)
		return { board, asked, press }
	}

	it.effect(
		"registers on a press at a public door, saying what it asked for and never the secret",
		() =>
			Effect.gen(function* () {
				yield* TestClock.setTime(START)
				const { board, asked, press } = screen()
				assert.strictEqual((yield* press("GET")).status, 200)
				// what its release lacks is said with it, for Settings
				const older = yield* screen(false).press("GET")
				const said = new TextDecoder().decode(
					older.body._tag === "Uint8Array" ? older.body.body : undefined,
				)
				assert.include(said, "files can't be opened")
				assert.include(said, '"machines":false,"budgets":false,"efforts":false')
				const made = yield* press("POST", "https://kira.example.com")
				assert.strictEqual(made.status, 200)
				assert.deepStrictEqual(asked, ["add https://kira.example.com/api/code/github 4"])
				assert.strictEqual(board.hostHook.hearing(), "waiting")
				assert.strictEqual(board.hostHook.secret(), SECRET)
				assert.notInclude(JSON.stringify(made.body), SECRET)
				// a second press takes the first away before it makes another: no two call
				yield* press("POST", "https://kira.example.com")
				assert.deepStrictEqual(asked.slice(1), [
					"drop wh_1",
					"add https://kira.example.com/api/code/github 4",
				])
				// and taking it away forgets it
				yield* press("DELETE")
				assert.deepStrictEqual([asked.at(-1), board.hostHook.hearing()], ["drop wh_3", "off"])
			}),
	)

	it.effect(
		"registers nothing at a local stage or an address not public, only at a public one, and nothing where the service's release has no webhooks",
		() =>
			Effect.gen(function* () {
				yield* TestClock.setTime(START)
				const local = screen()
				// a machine's own address, or one that is not https, or none at all, can't be called from the internet
				for (const door of [
					"http://localhost:1337",
					"https://kira.localhost",
					"https://127.0.0.1",
					"https://192.168.1.5",
					"http://kira.example.com",
					"not an address",
				]) {
					assert.strictEqual((yield* local.press("POST", door)).status, 409, door)
				}
				assert.deepStrictEqual(local.asked, [])
				// a public one is called at its own origin, whatever path the press came with
				assert.strictEqual(
					(yield* local.press("POST", "https://kira.example.com/anything")).status,
					200,
				)
				assert.deepStrictEqual(local.asked, ["add https://kira.example.com/api/code/github 4"])
				const fresh = screen()
				const old = screen(false)
				assert.strictEqual((yield* old.press("POST", "https://kira.example.com")).status, 409)
				assert.deepStrictEqual([fresh.asked, old.asked], [[], []])
				assert.deepStrictEqual(
					[fresh.board.hostHook.hearing(), old.board.hostHook.hearing()],
					["off", "off"],
				)
			}),
	)

	it.effect(
		"refuses a method it never offered in words, and a path that is not its own is none",
		() =>
			Effect.gen(function* () {
				const { press } = screen()
				assert.strictEqual((yield* press("PUT")).status, 405)
				const other = yield* answeredBy(
					builtOf(makeHostHookScreen(makeBoard(memory()), undefined)),
					new Request("https://kira.internal/api/code/host-hook/other", { method: "GET" }),
				)
				assert.isTrue(Option.isNone(other))
			}),
	)
})
