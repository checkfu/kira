import { makeBoard } from "@kira/board/Board"
import { actorOf } from "@kira/board/Bots"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import type { SentWith } from "@kira/board/SentWith"
import { CheckfuError } from "../src/Checkfu.ts"
import type { SessionWords } from "../src/Checkfu.ts"
import { toldWith } from "../src/ToldWith.ts"
import type { Told } from "../src/ToldWith.ts"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { TestClock } from "effect/testing"
import { COUNTED_AFTER } from "../src/NameTending.ts"
import { GroupView } from "@kira/board/BotGroups"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { makeBotGroupRoutes } from "../src/BotGroupRoutes.ts"
import { answeredBy, builtOf } from "./Calls.ts"

// A person's group of their own bots, over HTTP: a message goes to one bot's own chat, one speaks
// at a time, and a bot's suggestion sends nothing until the person takes it.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const bot = (letter: string) => `agent_${letter.repeat(32)}`
const [MAX, SAM] = [bot("a"), bot("b")]
const GROUP = "group_abcdefgh"
const DOOR = "https://kira-door-x.example.workers.dev"

const setUp = (
	options: {
		readonly host?: boolean
		/** what the one who picks a bot answers */
		readonly pick?: Effect.Effect<string | null, CheckfuError>
	} = {},
) => {
	/** what kira does behind its answers */
	const behind: Array<Effect.Effect<void>> = []
	/** what the one who picks was asked */
	const asked: Array<string> = []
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
	/** what went with each message: who wrote it, when kira did */
	const notes: Array<SentWith["kira"] | undefined> = []
	/** what kira told the bot beside each message */
	const beside: Array<string | null> = []
	/** what was said in each session, as the host has it */
	const words = new Map<string, ReadonlyArray<SessionWords>>()
	let told = 0
	const host = {
		message: (
			run: string,
			text: string,
			_pictures?: unknown,
			_once?: unknown,
			_mode?: unknown,
			sentWith?: SentWith,
			besides: ReadonlyArray<Told> = [],
		) =>
			Effect.sync(() => {
				beside.push(toldWith(besides, 8000))
				notes.push(sentWith?.kira)
				sent.push({ run, text })
				return "without" as const
			}),
		words: (run: string) => Effect.succeed(words.get(run) ?? []),
		askOnce: ({ text }: { readonly text: string }) =>
			Effect.suspend(() => {
				asked.push(text)
				return Effect.map(options.pick ?? Effect.succeed(null), (said) => ({
					session: "asked",
					said,
				}))
			}),
		costOfOne: () => Effect.succeed({ micros: 7, unpriced: 0 }),
		latest: () =>
			Effect.succeed({
				said: "Draft: Monday is for planning.",
				turn: "ready" as const,
				asks: false,
			}),
	}
	const made = makeBotGroupRoutes(
		board,
		options.host === false ? undefined : host,
		Effect.sync(() => {
			told += 1
		}),
		(work) => Effect.sync(() => void behind.push(work)),
	)
	const routes = builtOf(made)
	const call = (who: string | null, method: string, path: string, body?: unknown) =>
		Effect.flatMap(
			answeredBy(
				routes,
				new Request(`http://kira${path}`, {
					method,
					headers: who === null ? {} : { [ACTOR_HEADER]: who },
					...(body === undefined ? {} : { body: JSON.stringify(body) }),
				}),
			),
			Option.match({
				onNone: () => Effect.succeed({ status: 0, said: "" }),
				onSome: (response) =>
					Effect.promise(async () => ({
						status: response.status,
						said: await HttpServerResponse.toWeb(response).text(),
					})),
			}),
		)
	const make = () =>
		call(ADA, "POST", "/api/bots/groups", {
			id: GROUP,
			title: "Planning",
			bots: [MAX, SAM],
			key: "g1",
		})
	return { board, sent, notes, beside, asked, behind, words, told: () => told, call, make }
}

const say = (text: string) => ({ text })
const viewOf = Schema.decodeUnknownSync(Schema.fromJsonString(GroupView))
const Listed = Schema.Struct({ groups: Schema.Array(Schema.Struct({ id: Schema.String })) })
const listOf = Schema.decodeUnknownSync(Schema.fromJsonString(Listed))

describe("a group, over HTTP", () => {
	it.effect("is made, listed and read by its person alone", () =>
		Effect.gen(function* () {
			const { board, call, make } = setUp()
			assert.strictEqual((yield* call(null, "POST", "/api/bots/groups", {})).status, 401)
			const made = yield* make()
			assert.strictEqual(made.status, 201)
			assert.deepStrictEqual(
				viewOf(made.said).members.map((member) => member.name),
				["Max", "Sam"],
			)
			const listed = listOf((yield* call(ADA, "GET", "/api/bots/groups")).said)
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
			// the roster is no field a caller edits: it changes through a member's add and leave, each
			// checked as its own; a direct write of it is not read
			const roster = yield* call(ADA, "PUT", `/api/bots/groups/${GROUP}`, {
				field: "members",
				was: `${MAX},${SAM}`,
				to: MAX,
				key: "g3",
			})
			assert.strictEqual(roster.status, 400)
			assert.deepStrictEqual(
				board.botGroups.get(GROUP)?.members.map((member) => member.bot),
				[MAX, SAM],
			)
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
				const chat = viewOf(first.said).members[0]?.chat ?? ""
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

	const picking = (pick: Effect.Effect<string | null, CheckfuError>) =>
		Effect.gen(function* () {
			const all = setUp({ pick })
			yield* all.make()
			all.board.botGroups.edit(GROUP, "answers", "lead", "automatic", person(ADA, 5), "auto")
			const going = yield* Effect.forkChild(
				all.call(ADA, "POST", `/api/bots/groups/${GROUP}/messages`, say("Check the numbers")),
			)
			yield* TestClock.adjust("5 seconds")
			const answered = yield* Fiber.join(going)
			assert.strictEqual(answered.status, 202)
			const turns = viewOf(answered.said).turns
			return {
				...all,
				turns: turns.map((turn) => (turn._tag === "Said" ? [turn.bot, turn.picked] : [])),
			}
		})

	it.effect("asks who fits where the group says kira picks, and keeps what that cost", () =>
		Effect.gen(function* () {
			const { turns, asked, behind, board } = yield* picking(Effect.succeed(` ${SAM}\n`))
			assert.deepStrictEqual(turns, [[SAM, true]])
			assert.include(asked[0], "Check the numbers")
			const reading = yield* Effect.forkChild(Effect.all(behind, { discard: true }))
			yield* TestClock.adjust(COUNTED_AFTER)
			yield* Fiber.join(reading)
			const chat = board.botGroups.get(GROUP)?.members[1]?.chat ?? ""
			assert.deepStrictEqual(board.costs.of(chat), { _tag: "Known", micros: 7 })
		}),
	)

	it.effect("goes to the lead where the pick is unsure, fails or takes too long", () =>
		Effect.gen(function* () {
			for (const pick of [
				Effect.succeed("unsure"),
				Effect.succeed(null),
				Effect.fail(new CheckfuError({ status: 500, message: "down" })),
				Effect.never,
			]) {
				assert.deepStrictEqual((yield* picking(pick)).turns, [[MAX, false]])
			}
		}),
	)

	it.effect("gives words nobody has to a bot, and sends to several chosen on the page", () =>
		Effect.gen(function* () {
			const { board, asked, call, make } = setUp()
			yield* make()
			board.botGroups.edit(GROUP, "answers", "lead", "mentions", person(ADA, 5), "named")
			const path = `/api/bots/groups/${GROUP}`
			const kept = yield* call(ADA, "POST", `${path}/messages`, say("Thinking aloud"))
			assert.strictEqual(viewOf(kept.said).turns[0]?._tag, "Unheard")
			assert.strictEqual((yield* call(BEN, "POST", `${path}/unheard/1`, { bot: SAM })).status, 404)
			const given = yield* call(ADA, "POST", `${path}/unheard/1`, { bot: SAM })
			assert.strictEqual(given.status, 202)
			const both = yield* call(ADA, "POST", `${path}/messages`, { text: "You two", to: [SAM, MAX] })
			assert.deepStrictEqual(
				viewOf(both.said).waiting.map((each) => [each.bot, each.text]),
				[
					[SAM, "Thinking aloud"],
					[MAX, "You two"],
					[SAM, "You two"],
				],
			)
			assert.deepStrictEqual(asked, [])
		}),
	)

	it.effect("keeps a message written while a bot is answering, to be sent or taken back", () =>
		Effect.gen(function* () {
			const { sent, call, make } = setUp()
			yield* make()
			yield* call(ADA, "POST", `/api/bots/groups/${GROUP}/messages`, say("Plan the week"))
			const kept = yield* call(ADA, "POST", `/api/bots/groups/${GROUP}/messages`, say("Also"))
			assert.strictEqual(kept.status, 202)
			assert.deepStrictEqual(
				viewOf(kept.said).waiting.map((each) => [each.seq, each.bot, each.text, each._tag]),
				[[2, MAX, "Also", "Waiting"]],
			)
			assert.deepStrictEqual(sent, [])
			const waiting = `/api/bots/groups/${GROUP}/waiting/2`
			assert.strictEqual((yield* call(BEN, "DELETE", waiting)).status, 404)
			const back = yield* call(ADA, "DELETE", waiting)
			assert.deepStrictEqual([back.status, JSON.parse(back.said)], [200, { text: "Also" }])
			assert.strictEqual((yield* call(ADA, "DELETE", waiting)).status, 404)
		}),
	)

	it.effect(
		"tells a bot what the others were asked and answered since it last spoke, beside the words",
		() =>
			Effect.gen(function* () {
				const { board, sent, beside, words, call, make } = setUp()
				yield* make()
				const write = (text: string, to: string) =>
					call(ADA, "POST", `/api/bots/groups/${GROUP}/messages`, { text, to })
				const chatAt = (index: number) => board.botGroups.get(GROUP)?.members[index]?.chat ?? ""
				yield* write("Plan the week", MAX)
				board.hosted.attach(chatAt(0), "run_1", 20)
				board.hosted.stood(chatAt(0), "idle", 21)
				const said = (by: SessionWords["by"], text: string, at: number) => ({
					by,
					text,
					at,
					lost: false,
				})
				words.set("run_1", [
					said("person", "Plan the week", 100),
					said("bot", "Monday first.", 101),
				])
				// Sam is written to for the first time: what was said before is in what kira tells it first
				yield* write("Do you agree?", SAM)
				const [first] = board.hosted.unstarted(5).filter((each) => each.chat.id === chatAt(1))
				assert.strictEqual(first?.first, "Do you agree?")
				assert.include(first?.sentWith?.about ?? "", "Max:\n> Monday first.")
				board.hosted.attach(chatAt(1), "run_2", 22)
				board.hosted.stood(chatAt(1), "idle", 23)
				words.set("run_2", [said("person", "Do you agree?", 200), said("bot", "No, Tuesday.", 201)])
				yield* write("Which day did Sam say?", MAX)
				// the person's words are theirs alone
				assert.deepStrictEqual(sent, [{ run: "run_1", text: "Which day did Sam say?" }])
				assert.include(beside[0] ?? "", "Your person to Sam:\n> Do you agree?")
				assert.include(beside[0] ?? "", "Sam:\n> No, Tuesday.")
				// nothing it said or was asked itself
				assert.notInclude(beside[0] ?? "", "Monday first.")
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
				const { board, sent, notes, call, make } = setUp()
				yield* make()
				const view = (text: string) =>
					call(ADA, "POST", `/api/bots/groups/${GROUP}/messages`, say(text))
				const one = viewOf((yield* view("Plan the week")).said).members[0]?.chat ?? ""
				board.hosted.attach(one, "run_1", 20)
				board.hosted.stood(one, "idle", 21)
				const two = viewOf((yield* view(`@${SAM} your view?`)).said).members[1]?.chat ?? ""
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
				assert.deepStrictEqual(notes, [
					{ kind: "group-turn", line: "Asked to answer next, as Max suggested" },
				])
				// only its person may: another member finds nothing
				assert.strictEqual(
					(yield* call(BEN, "POST", `/api/bots/groups/${GROUP}/passes/${again}/take`)).status,
					404,
				)
			}),
	)

	it.effect(
		"tells a chat kept at the group's making of the group beside the first words sent to it here, and never after",
		() =>
			Effect.gen(function* () {
				const { board, sent, beside, call } = setUp()
				// the conversation Ada already had with Max, begun and at rest, comes with Max
				const kept = `chat_${"1".repeat(32)}`
				board.hosted.startChat({ id: kept, bot: MAX, text: "Hello" }, person(ADA, 4))
				board.hosted.attach(kept, "run_kept", 20)
				board.hosted.stood(kept, "idle", 21)
				const made = yield* call(ADA, "POST", "/api/bots/groups", {
					id: GROUP,
					title: "Planning",
					bots: [MAX, SAM],
					key: "g1",
					chats: [kept],
				})
				assert.strictEqual(made.status, 201)
				const write = (text: string) =>
					call(ADA, "POST", `/api/bots/groups/${GROUP}/messages`, { text, to: MAX })
				assert.strictEqual((yield* write("Plan the week")).status, 202)
				// the words go to that chat, and what kira tells it beside them says where it is
				assert.deepStrictEqual(sent, [{ run: "run_kept", text: "Plan the week" }])
				assert.include(beside[0] ?? "", 'you are Max in the group conversation "Planning"')
				assert.include(beside[0] ?? "", "with Max, Sam")
				// told once: the next words are beside nothing of the group
				board.hosted.stood(kept, "idle", 30)
				assert.strictEqual((yield* write("And the budget")).status, 202)
				assert.deepStrictEqual(sent[1], { run: "run_kept", text: "And the budget" })
				assert.notInclude(beside[1] ?? "", "in the group conversation")
			}),
	)
})
