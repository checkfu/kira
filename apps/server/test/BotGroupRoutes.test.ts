import { makeBoard } from "@kira/board/Board"
import { actorOf } from "@kira/board/Bots"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { makeBotGroupRoutes } from "../src/BotGroupRoutes.ts"

// A person's group of their own bots, over HTTP: a message goes to one bot's own chat, one speaks
// at a time, and a bot's suggestion sends nothing until the person takes it.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const bot = (letter: string) => `agent_${letter.repeat(32)}`
const [MAX, SAM] = [bot("a"), bot("b")]
const GROUP = "group_abcdefgh"
const DOOR = "https://kira-door-x.example.workers.dev"

const setUp = (options: { readonly host?: boolean } = {}) => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BEN, person(ADA, 1))
	board.people.join(BEN, "Ben", person(BEN, 1))
	for (const [id, name] of [
		[MAX, "Max"],
		[SAM, "Sam"],
	] as const) {
		board.hosted.make({ id, name, emoji: "🦊", instructions: "Help." }, person(ADA, 2), DOOR)
		board.hosted.made(
			id,
			{ agent: `agent_${name}`, vault: `vlt_${name}`, keyDigest: `d-${name}` },
			3,
		)
	}
	const sent: Array<{ readonly run: string; readonly text: string }> = []
	let told = 0
	const host = {
		message: (run: string, text: string) =>
			Effect.sync(() => {
				sent.push({ run, text })
				return "without" as const
			}),
		latest: () =>
			Effect.succeed({
				said: "Draft: Monday is for planning.",
				turn: "ready" as const,
				asks: false,
			}),
	}
	const routes = makeBotGroupRoutes(
		board,
		options.host === false ? undefined : host,
		Effect.sync(() => {
			told += 1
		}),
	)
	const call = (who: string | null, method: string, path: string, body?: unknown) =>
		Option.match(routes(path, method), {
			onNone: () => Effect.succeed({ status: 0, said: "" }),
			onSome: (answer) =>
				Effect.flatMap(
					Effect.provideService(
						answer,
						HttpServerRequest.HttpServerRequest,
						HttpServerRequest.fromWeb(
							new Request(`http://kira${path}`, {
								method,
								headers: who === null ? {} : { [ACTOR_HEADER]: who },
								...(body === undefined ? {} : { body: JSON.stringify(body) }),
							}),
						),
					),
					(response) =>
						Effect.promise(async () => ({
							status: response.status,
							said: await HttpServerResponse.toWeb(response).text(),
						})),
				),
		})
	const make = () =>
		call(ADA, "POST", "/api/bots/groups", {
			id: GROUP,
			title: "Planning",
			bots: [MAX, SAM],
			key: "g1",
		})
	return { board, sent, told: () => told, call, make }
}

const say = (text: string) => ({ text })

const readMade = Schema.decodeUnknownSync(
	Schema.fromJsonString(
		Schema.Struct({ members: Schema.Array(Schema.Struct({ name: Schema.String })) }),
	),
)
const readListed = Schema.decodeUnknownSync(
	Schema.fromJsonString(
		Schema.Struct({ groups: Schema.Array(Schema.Struct({ id: Schema.String })) }),
	),
)

describe("a group, over HTTP", () => {
	it.effect("is made, listed and read by its person alone", () =>
		Effect.gen(function* () {
			const { call, make } = setUp()
			assert.strictEqual((yield* call(null, "POST", "/api/bots/groups", {})).status, 401)
			const made = yield* make()
			assert.strictEqual(made.status, 201)
			assert.deepStrictEqual(
				readMade(made.said).members.map((member) => member.name),
				["Max", "Sam"],
			)
			const listed = readListed((yield* call(ADA, "GET", "/api/bots/groups")).said)
			assert.deepStrictEqual(
				listed.groups.map((group) => group.id),
				[GROUP],
			)
			// another member sees none of it
			assert.strictEqual((yield* call(BEN, "GET", `/api/bots/groups/${GROUP}`)).status, 404)
			assert.deepStrictEqual(JSON.parse((yield* call(BEN, "GET", "/api/bots/groups")).said), {
				groups: [],
			})
			// a group of one bot is refused
			const one = yield* call(ADA, "POST", "/api/bots/groups", {
				id: "group_onlyone1",
				title: "One",
				bots: [MAX],
				key: "g2",
			})
			assert.strictEqual(one.status, 400)
		}),
	)

	it.effect(
		"takes a message to one bot's own chat: the first starts it, a later one is written to it",
		() =>
			Effect.gen(function* () {
				const { board, sent, told, call, make } = setUp()
				yield* make()
				const first = yield* call(
					ADA,
					"POST",
					`/api/bots/groups/${GROUP}/messages`,
					say("Plan the week"),
				)
				assert.strictEqual(first.status, 202)
				// a chat is made for the lead, to be started by the server's tending; nothing is written yet
				assert.deepStrictEqual(sent, [])
				assert.strictEqual(told(), 1)
				const chat = JSON.parse(first.said).members[0].chat
				assert.strictEqual(board.hosted.chat(chat)?.bot, MAX)
				// it begins on the host and rests
				board.hosted.attach(chat, "run_1", 20)
				board.hosted.stood(chat, "idle", 21)
				const next = yield* call(
					ADA,
					"POST",
					`/api/bots/groups/${GROUP}/messages`,
					say("And the budget"),
				)
				assert.strictEqual(next.status, 202)
				assert.deepStrictEqual(sent, [{ run: "run_1", text: "And the budget" }])
				// it is working: the page sees it
				assert.strictEqual(board.hosted.chat(chat)?.standing, "working")
			}),
	)

	it.effect("refuses a message while a bot is answering, naming it, and writes nothing", () =>
		Effect.gen(function* () {
			const { sent, call, make } = setUp()
			yield* make()
			yield* call(ADA, "POST", `/api/bots/groups/${GROUP}/messages`, say("Plan the week"))
			const refused = yield* call(ADA, "POST", `/api/bots/groups/${GROUP}/messages`, say("Also"))
			assert.strictEqual(refused.status, 409)
			assert.include(refused.said, "Max is still answering")
			assert.deepStrictEqual(sent, [])
		}),
	)

	it.effect("says so, and keeps nothing, where there is no agent service to answer", () =>
		Effect.gen(function* () {
			const { board, call, make } = setUp({ host: false })
			yield* make()
			const said = yield* call(ADA, "POST", `/api/bots/groups/${GROUP}/messages`, say("Hello"))
			assert.strictEqual(said.status, 409)
			assert.deepStrictEqual(board.botGroups.turns(GROUP), [])
		}),
	)

	it.effect(
		"sends a bot's suggestion only when its person takes it, with the last answer quoted",
		() =>
			Effect.gen(function* () {
				const { board, sent, call, make } = setUp()
				yield* make()
				const view = (text: string) =>
					call(ADA, "POST", `/api/bots/groups/${GROUP}/messages`, say(text))
				const one = JSON.parse((yield* view("Plan the week")).said).members[0].chat
				board.hosted.attach(one, "run_1", 20)
				board.hosted.stood(one, "idle", 21)
				const two = JSON.parse((yield* view(`@${SAM} your view?`)).said).members[1].chat
				board.hosted.attach(two, "run_2", 22)
				board.hosted.stood(two, "idle", 23)
				const seq = board.botGroups.offer(
					GROUP,
					MAX,
					SAM,
					"Sam has the numbers",
					actorOf(ADA, MAX, "mcp", 24),
				)
				// the offer sent nothing
				assert.deepStrictEqual(sent, [])
				const declined = yield* call(ADA, "POST", `/api/bots/groups/${GROUP}/passes/${seq}/decline`)
				assert.strictEqual(declined.status, 200)
				assert.deepStrictEqual(sent, [])
				const again = board.botGroups.offer(
					GROUP,
					MAX,
					SAM,
					"Sam has the numbers",
					actorOf(ADA, MAX, "mcp", 25),
				)
				const taken = yield* call(ADA, "POST", `/api/bots/groups/${GROUP}/passes/${again}/take`)
				assert.strictEqual(taken.status, 200)
				assert.strictEqual(sent.length, 1)
				assert.strictEqual(sent[0]?.run, "run_2")
				assert.include(sent[0]?.text ?? "", "Sam has the numbers")
				assert.include(sent[0]?.text ?? "", "> Draft: Monday is for planning.")
				// only its person may: another member finds nothing
				assert.strictEqual(
					(yield* call(BEN, "POST", `/api/bots/groups/${GROUP}/passes/${again}/take`)).status,
					404,
				)
			}),
	)
})
