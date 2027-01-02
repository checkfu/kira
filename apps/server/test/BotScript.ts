import { makeBoard } from "@kira/board/Board"
import { madeIn } from "@kira/board/ChatMade"
import { PLAIN_HEADERS } from "@kira/board/Handlers"
import { person } from "@kira/board/Values"
import { Effect, Layer, Schema, Stream } from "effect"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import { TestClock } from "effect/testing"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { makeAutomationRunner } from "../src/AutomationRunner.ts"
import { makeBotTending } from "../src/BotTending.ts"
import type { BotOnHost, HostTurn } from "../src/Checkfu.ts"
import { botSystem } from "../src/CheckfuTools.ts"
import { sendNext } from "../src/CodeWaitingSend.ts"
import { DoorTools, doorHandlers } from "../src/DoorTools.ts"
import { Board, Host, Pulse } from "../src/Services.ts"
import { makeWorkspaceClocks } from "../src/WorkspaceClocks.ts"
import { NO_BACKUPS, NO_PUSHES, NO_THUMBS } from "./Backups.ts"

// A whole conversation with a bot, its model's part written down: what it calls at kira's door and
// what it then says. All else is the workspace's own: the door, the board, the tending of bots and
// the clocks. So a command renamed, or one that starts to wait for a yes, changes what a story ends in.

/** One call a bot makes at the door. */
const ScriptCall = Schema.Struct({
	tool: Schema.String,
	/** `{{2}}` in it stands for the id the door answered the script's second call with */
	input: Schema.Record(Schema.String, Schema.Json),
	/** what the door answers: that it is done, or the name of its refusal */
	went: Schema.String.pipe(Schema.withDecodingDefaultKey(Effect.succeed("done"))),
})

/** What a bot's model does: one turn for each message it hears, whoever sent it. */
export const BotScript = Schema.Struct({
	/** what its person says, each once the bot is at rest */
	says: Schema.Array(Schema.String),
	/** how many issues its person had filed before: KIR-1 and on */
	issues: Schema.Int.pipe(Schema.withDecodingDefaultKey(Effect.succeed(0))),
	turns: Schema.Array(Schema.Struct({ calls: Schema.Array(ScriptCall), text: Schema.String })),
})
export type BotScript = typeof BotScript.Type

export const ADA = "ada@example.com"
export const MAX = `agent_${"a".repeat(32)}`
export const OWL = `agent_${"b".repeat(32)}`
const NAMES = { [MAX]: "Max", [OWL]: "Owl" }
export const CHAT = "chat_00000000000000000000000000000001"
/** 2026-12-14, a Monday, 08:00 UTC. */
export const MONDAY_8 = Date.UTC(2026, 11, 14, 8)
const DOOR = "https://door.example"
/** How long a story is followed after each thing said: past every clock that asks after a bot. */
const FOLLOWED = 5 * 60_000

const isTool = (name: string): name is keyof typeof DoorTools.tools =>
	Object.hasOwn(DoorTools.tools, name)

/** The first id in a door's answer: what a later call may name. */
const idIn = (answer: string): string =>
	/\b(?:[a-z]+_[0-9a-z_]{8,}|[A-Z]{1,5}-\d+)\b/u.exec(answer)?.[0] ?? ""

/** When the workspace is to be woken; null while nothing has asked. */
interface Rings {
	at: number | null
}

interface Session {
	readonly bot: string
	readonly heard: Array<string>
	turn: HostTurn
}

/** A turn a bot takes: what it heard, and the door it may call, which answers with JSON. */
export interface BotTurn {
	readonly bot: string
	/** what the bot is told it is, as the agent service is given it */
	readonly system: string
	readonly text: string
	readonly call: (made: typeof ScriptCall.Type) => Effect.Effect<string>
}

/** Plays Ada's conversation with Max, and Owl's part when Max hands it work, to where all rest. */
export const played = (script: BotScript, owl?: Pick<BotScript, "turns">) =>
	Effect.gen(function* () {
		const turns = { [MAX]: [...script.turns], [OWL]: [...(owl?.turns ?? [])] }
		/** what a bot was told after its script had ended: it says nothing to it */
		const unscripted: Array<string> = []
		const story = yield* conversation(script, ({ bot, text, call }) =>
			Effect.gen(function* () {
				const turn = turns[bot]?.shift()
				if (turn === undefined) {
					unscripted.push(text)
					return null
				}
				yield* Effect.forEach(turn.calls, call, { discard: true })
				return turn.text
			}),
		)
		return {
			...story,
			unscripted,
			/** turns the bots never came to */
			left: Object.values(turns).flat().length,
		}
	})

/** The same with any model: `takes` is a bot's turn, and answers with what the bot says at its end. */
export const conversation = (
	script: Pick<BotScript, "says" | "issues">,
	takes: (turn: BotTurn) => Effect.Effect<string | null>,
) =>
	Effect.gen(function* () {
		yield* TestClock.setTime(MONDAY_8)
		const board = makeBoard(memory())
		board.people.join(ADA, "Ada", person(ADA, 1))
		for (const [id, name] of Object.entries(NAMES)) {
			board.hosted.make({ id, name, emoji: "🦊", instructions: "" }, person(ADA, 2), DOOR)
		}
		for (let number = 1; number <= script.issues; number += 1) {
			board.issues.file(
				{ id: `issue_${number}`, title: `Issue ${number}` },
				person(ADA, 3),
				`${number}`,
			)
		}
		const sessions = new Map<string, Session>()
		const systems = new Map<string, string>()
		/** every call made, with what the door answered it */
		const calls: Array<{
			readonly bot: string
			readonly tool: string
			readonly went: string
			readonly expected: string
			readonly answer: string
		}> = []
		const door = yield* DoorTools.pipe(Effect.provide(doorHandlers(board, PLAIN_HEADERS, true)))

		const call = (bot: string, made: typeof ScriptCall.Type) =>
			Effect.gen(function* () {
				if (!isTool(made.tool)) {
					return yield* Effect.die(`The door has no tool called ${made.tool}`)
				}
				const input = yield* Schema.decodeEffect(Schema.fromJsonString(Schema.Json))(
					JSON.stringify(made.input).replaceAll(/\{\{(\d+)\}\}/gu, (_, at) =>
						idIn(calls[Number(at) - 1]?.answer ?? ""),
					),
				)
				const results = yield* door.handle(made.tool, input).pipe(
					Effect.flatMap(Stream.runCollect),
					Effect.provideService(
						HttpServerRequest.HttpServerRequest,
						HttpServerRequest.fromWeb(
							new Request(`${DOOR}/bot/mcp`, {
								headers: { [PLAIN_HEADERS.actor]: ADA, [PLAIN_HEADERS.bot]: bot },
							}),
						),
					),
				)
				const last = [...results].at(-1)
				const answer = JSON.stringify(last?.result)
				const refused = /^\{"refused":"(\w+)"/u.exec(answer)?.[1]
				calls.push({
					bot,
					tool: made.tool,
					went: refused ?? "done",
					expected: made.went,
					answer,
				})
				return answer
			}).pipe(Effect.orDie)

		/** What the board has the host do, and the turns the bots are in, not run yet. */
		const held: Array<Effect.Effect<void>> = []
		/** The bot hears a message: its turn is taken once the message was sent. */
		const hears = (session: Session, text: string) => {
			session.heard.push(text)
			session.turn = { turn: "working", said: null, asks: false }
			held.push(
				Effect.map(
					takes({
						bot: session.bot,
						system: systems.get(session.bot) ?? "",
						text,
						call: (made) => call(session.bot, made),
					}),
					(said) => {
						session.turn = { turn: "ready", said, asks: false }
					},
				),
			)
		}

		const tend = yield* makeBotTending(
			{
				forks: Effect.succeed(false),
				askAside: () => Effect.die("No story asks on the side"),
				lacksRoute: () => Effect.succeed(false),
				putSkill: () => Effect.die("no story has a skill"),
				credentials: () => Effect.succeed([]),
				makeBot: (bot: BotOnHost) =>
					Effect.sync(() => {
						systems.set(bot.kiraId, botSystem(bot))
						return { agent: `agent_host_${bot.name}`, vault: `vlt_${bot.name}` }
					}),
				updateBot: () => Effect.void,
				startChat: (chat) => {
					const id = `sesn_${chat.kiraId}`
					const bot = chat.agent === "agent_host_Owl" ? OWL : MAX
					const session: Session = {
						bot,
						heard: [],
						turn: { turn: "working", said: null, asks: false },
					}
					sessions.set(id, session)
					hears(session, chat.text)
					return Effect.succeed(id)
				},
				makeTeammateKey: () => Effect.die("no teammate is here"),
				workspaceVault: () => Effect.succeed("vlt_workspace"),
				dropVault: () => Effect.void,
				removeKey: () => Effect.void,
				revokeChannel: () => Effect.void,
				makeFolder: (attempt: string) => Effect.succeed(`memstore_${attempt}`),
				keptOutputs: () => Effect.succeed([]),
				keptFiles: () => Effect.succeed([]),
				dropFolder: () => Effect.void,
				archiveAgent: () => Effect.void,
				archiveAutomation: () => Effect.void,
				modelsBeside: () => Effect.succeed([]),
				prices: Effect.succeed(new Map<string, number | null>()),
			},
			(work) => Effect.sync(() => void held.push(work)),
		).pipe(
			Effect.provide([Layer.succeed(Board, board), Layer.succeed(Pulse, { tell: Effect.void })]),
		)
		/** The host's work the board has waiting, done until none is left. */
		const settle: Effect.Effect<void> = Effect.gen(function* () {
			yield* tend
			while (held.length > 0) {
				yield* Effect.forEach(held.splice(0), (work) => work, { discard: true })
			}
		})
		const sessionOf = (run: string) => {
			const session = sessions.get(run)
			return session === undefined ? Effect.die(`no session ${run}`) : Effect.succeed(session)
		}
		const host = {
			message: (run: string, text: string) =>
				Effect.map(sessionOf(run), (session) => hears(session, text)).pipe(
					Effect.as("asked" as const),
				),
			latest: (run: string) => Effect.map(sessionOf(run), ({ turn }) => turn),
			wordsSaid: () => Effect.succeed([]),
			used: () => Effect.succeed(0),
			turnCosts: () => Effect.succeed([]),
			capRead: () => Effect.succeed({ capped: false, carried: 0 }),
			carryOn: () => Effect.void,
			asks: () => Effect.succeed([]),
		}
		const alarm: Rings = { at: null }
		const { scheduler } = yield* makeWorkspaceClocks({
			backups: NO_BACKUPS,
			pushes: NO_PUSHES,
			files: NO_PUSHES,
			gitHub: [],
			pictures: NO_PUSHES,
			machines: NO_PUSHES,
			machineActs: NO_PUSHES,
			resumes: NO_PUSHES,
			thumbs: NO_THUMBS,
			erase: () => Effect.succeed(true),
			storage: {
				get: () => Promise.resolve(undefined),
				put: () => Promise.resolve(),
				delete: () => Promise.resolve(true),
			},
			alarm: {
				get: Effect.sync(() => alarm.at),
				set: (at) => Effect.sync(() => void (alarm.at = at)),
				clear: Effect.sync(() => void (alarm.at = null)),
			},
			runner: yield* makeAutomationRunner().pipe(Effect.provideService(Board, board)),
			settle,
			later: (work) => work,
		}).pipe(
			Effect.provide([
				Layer.succeed(Board, board),
				Layer.succeed(Pulse, { tell: Effect.void }),
				Layer.mock(Host)(host),
			]),
		)
		let now = MONDAY_8
		/** All that comes of what was just said, up to `end`: the alarm rung whenever it is set for. */
		const follow = (end: number) =>
			Effect.gen(function* () {
				yield* settle
				yield* scheduler.wake
				while (alarm.at !== null && alarm.at <= end) {
					yield* TestClock.setTime(alarm.at)
					alarm.at = null
					yield* scheduler.ring
					yield* settle
				}
				now = end
				yield* TestClock.setTime(now)
			})
		yield* follow(now)
		for (const [at, text] of script.says.entries()) {
			if (at === 0) {
				board.hosted.startChat({ id: CHAT, bot: MAX, text, main: true }, person(ADA, now))
			} else {
				board.codeWaiting.add({ id: `said_${at}`, session: CHAT, text }, person(ADA, now))
				yield* sendNext(board, host, CHAT, `sesn_${CHAT}`, now)
			}
			yield* follow(now + FOLLOWED)
		}
		return {
			board,
			calls,
			systems,
			/** what a bot was told in its conversations, the first message first */
			heard: (bot: string) =>
				[...sessions.values()].filter((each) => each.bot === bot).flatMap((each) => each.heard),
			/** the cards under the conversation: what the bot made */
			cards: board.chatMade(CHAT, madeIn(calls.map(({ answer }) => answer)), person(ADA, now)),
			/** the yeses it asked for that nobody answered yet */
			approvals: board.approvals.open(now),
			follow: (ms: number) => follow(now + ms),
		}
	})
