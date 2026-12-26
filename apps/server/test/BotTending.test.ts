import { makeBoard } from "@kira/board/Board"
import { HOST_FORGOT_AGAIN } from "@kira/board/HostedBots"
import type { KeptOnHost } from "@kira/board/HostedBots"
import type { Board } from "@kira/board/Board"
import { digestOf } from "@kira/board/HookSecret"
import { actorOf } from "@kira/board/Bots"
import { NAMED_APART } from "@kira/board/BotTasks"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import { TestClock } from "effect/testing"
import { isDeepStrictEqual } from "node:util"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as Layer from "effect/Layer"
import * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { PERSONS_ONLY } from "@kira/board/DoorSchemas"
import { bareSystem } from "../src/CheckfuTools.ts"
import { BOT_DOOR_PATH, CheckfuError, failureOf, botSystem, makeCheckfu } from "../src/Checkfu.ts"
import type { AgentConnection } from "../src/AgentConnections.ts"
import type { BotOnHost, Checkfu } from "../src/Checkfu.ts"
import { serverNameOf } from "@kira/board/Connections"
import type { SignIn } from "../src/ToolCredentials.ts"
import { makeBotTending, UNKEPT } from "../src/BotTending.ts"
import type { Listed, Refused } from "../src/McpTools.ts"
import { Board as BoardService, Pulse } from "../src/Services.ts"

const ADA = "ada@example.com"
/** What a bot's agent was told of its connections. */
type Told = {
	readonly door: string
	readonly connections: ReadonlyArray<AgentConnection>
	readonly signIns: ReadonlyArray<SignIn>
}
const byServer = (a: SignIn, b: SignIn) => a.mcp_server_name.localeCompare(b.mcp_server_name)
const MAX = `agent_${"a".repeat(32)}`
const DOOR = "https://kira-door-x.example.workers.dev"
/** What a bot's credential and agent were sent as, as far as the test reads them. */
const CredentialBody = Schema.Struct({
	auth: Schema.Struct({
		type: Schema.String,
		scope: Schema.Struct({ match: Schema.String, targets: Schema.Array(Schema.String) }),
		send: Schema.Struct({ type: Schema.String, name: Schema.String, value: Schema.String }),
		token: Schema.String,
	}),
})
const AgentBody = Schema.Struct({
	name: Schema.String,
	model: Schema.Struct({ id: Schema.String, effort: Schema.optional(Schema.String) }),
	system: Schema.String,
	mcp_servers: Schema.Array(
		Schema.Struct({ type: Schema.String, name: Schema.String, url: Schema.String }),
	),
	tools: Schema.Array(
		Schema.Union([
			Schema.Struct({
				type: Schema.Literal("mcp_toolset"),
				mcp_server_name: Schema.String,
				default_config: Schema.Struct({
					permission_policy: Schema.Struct({ type: Schema.String }),
				}),
			}),
			Schema.Struct({
				type: Schema.Literal("browser_toolset"),
				configs: Schema.Array(Schema.Struct({ name: Schema.String, enabled: Schema.Boolean })),
			}),
			Schema.Struct({
				type: Schema.Literal("agent_toolset"),
				configs: Schema.Array(
					Schema.Struct({
						name: Schema.String,
						enabled: Schema.Boolean,
						permission_policy: Schema.optionalKey(Schema.Struct({ type: Schema.String })),
					}),
				),
			}),
			Schema.Struct({ type: Schema.Literal("custom"), name: Schema.String }),
		]),
	),
})

/** A board's write that cannot be done: a fault of kira's own. */
const throwing = () => {
	throw new TypeError("the disk is full")
}

/** A board with Ada's bot Max, a host that answers as told, and the host's work held until run. */
const setUp = (
	options: {
		readonly door?: string | null
		readonly make?: () => Effect.Effect<{ agent: string; vault: string }, CheckfuError>
		/** How the host answers for a teammate's key: its vault, or a refusal. */
		readonly teammateKey?: () => Effect.Effect<string, CheckfuError>
		/** The board the tending is given, in place of the true one: for a board that throws. */
		readonly given?: (board: Board) => Board
		/** How the host answers being told a bot changed: by default, it hears it. */
		readonly update?: (agent: string) => Effect.Effect<void, CheckfuError>
		/** How the host answers a chat's start: by default, its session. */
		readonly start?: (
			chat: Parameters<Checkfu["startChat"]>[0],
		) => Effect.Effect<string, CheckfuError>
		/** How the host answers a side question of a session: by default, in a session of its own. */
		readonly aside?: (from: string) => Effect.Effect<never, CheckfuError>
		/** Whether the host's forks remember their turns: by default, they do. */
		readonly forks?: boolean
		/** What a session saved for its bot's later conversations: by default, nothing. */
		readonly kept?: (run: string) => ReadonlyArray<KeptOnHost>
		/** How the host answers being asked for a folder of kept files: by default, it makes one. */
		readonly folder?: (attempt: string) => Effect.Effect<string, CheckfuError>
		/** Folders the host no longer knows: by default, it knows each. */
		readonly forgot?: ReadonlySet<string>
		/** How the host answers being asked to archive an agent: by default, it does. */
		readonly archiving?: () => Effect.Effect<void, CheckfuError>
		/** How the host answers being asked to remove a key: by default, it does. */
		readonly removing?: () => Effect.Effect<void, CheckfuError>
		/** How the host answers being asked what a vault holds: by default, it says. */
		readonly reading?: () => Effect.Effect<void, CheckfuError>
		/** How the host answers being asked to revoke a chat app link: by default, it does. */
		readonly revoking?: () => Effect.Effect<void, CheckfuError>
		/** The tools a server lists when asked with no key: by default, none (it wants a key, or is down). */
		readonly lists?: (
			server: string,
		) => Effect.Effect<ReadonlyArray<Listed> | "key" | Refused | undefined>
	} = {},
) =>
	Effect.gen(function* () {
		const board = makeBoard(memory())
		board.people.join(ADA, "Ada", person(ADA, 1))
		board.hosted.make(
			{ id: MAX, name: "Max", emoji: "🦊", instructions: "Keep my week tidy." },
			person(ADA, 2),
			options.door === undefined ? DOOR : options.door,
		)
		const keys: Array<string> = []
		const updated: Array<[string, BotOnHost]> = []
		const started: Array<Parameters<Checkfu["startChat"]>[0]> = []
		const asides: Array<Parameters<Checkfu["askAside"]>[0]> = []
		const held: Array<Effect.Effect<void>> = []
		const teammates: Array<{ bot: string; life: string; key: string; kept: string | null }> = []
		const dropped: Array<string> = []
		const archived: Array<string> = []
		const removed: Array<readonly [vault: string, id: string]> = []
		/** what the host's vault of the bot holds, and what its agent was told of connections */
		const creds: Array<{
			readonly id: string
			readonly auth: {
				readonly type: string
				readonly scope?: { readonly match: string; readonly targets: ReadonlyArray<string> }
			}
			readonly metadata?: Readonly<Record<string, string>>
			readonly vault?: string
		}> = []
		const apps: Array<Told | undefined> = []
		const checkfu = {
			// what a bot is told of its skills: BotSkills.test.ts
			lacksRoute: () => Effect.succeed(false),
			putSkill: () => Effect.succeed({ artifact: "artifact_1", version: 1 }),
			credentials: (vault: string) =>
				Effect.andThen(
					options.reading?.() ?? Effect.void,
					Effect.sync(() =>
						creds.filter((each) => each.vault === undefined || each.vault === vault),
					),
				),
			makeBot: (_bot: BotOnHost, _door: string, key: string) => {
				keys.push(key)
				return options.make?.() ?? Effect.succeed({ agent: "agent_host_1", vault: "vlt_1" })
			},
			updateBot: (agent: string, bot: BotOnHost, told?: Told) => {
				updated.push([agent, bot])
				apps.push(told)
				return options.update?.(agent) ?? Effect.void
			},
			startChat: (chat: Parameters<Checkfu["startChat"]>[0]) => {
				started.push(chat)
				return options.start?.(chat) ?? Effect.succeed("sesn_1")
			},
			askAside: (aside: Parameters<Checkfu["askAside"]>[0]) =>
				Effect.suspend(() => {
					asides.push(aside)
					return options.aside?.(aside.from) ?? Effect.succeed({ run: "sesn_aside", after: 12 })
				}),
			forks: Effect.succeed(options.forks ?? true),
			makeTeammateKey: (
				bot: { kiraId: string },
				life: string,
				_door: string,
				key: string,
				kept: string | null,
			) => {
				teammates.push({ bot: bot.kiraId, life, key, kept })
				// as the host does: the same life, the same vault; a new life, a new vault
				return options.teammateKey?.() ?? Effect.succeed(kept ?? `vlt_${life}`)
			},
			workspaceVault: () => Effect.succeed("vlt_workspace"),
			dropVault: (vault: string) => Effect.sync(() => void dropped.push(vault)),
			removeKey: (vault: string, id: string) =>
				Effect.andThen(
					options.removing?.() ?? Effect.void,
					Effect.sync(() => {
						removed.push([vault, id])
						const at = creds.findIndex((each) => each.id === id)
						if (at !== -1) {
							creds.splice(at, 1)
						}
					}),
				),
			makeFolder: (attempt: string) =>
				options.folder?.(attempt) ?? Effect.succeed(`store_${attempt}`),
			keptFiles: (folder: string) =>
				options.forgot?.has(folder) === true
					? Effect.fail(
							new CheckfuError({
								status: 404,
								message: `Memory store ${folder} not found.`,
								note: { type: "not_found_error" },
							}),
						)
					: Effect.succeed([]),
			keptOutputs: (run: string) => Effect.succeed(options.kept?.(run) ?? []),
			revokeChannel: (channel: string) =>
				Effect.andThen(
					options.revoking?.() ?? Effect.void,
					Effect.sync(() => void dropped.push(channel)),
				),
			dropFolder: (folder: string) => Effect.sync(() => void dropped.push(folder)),
			modelsBeside: () => Effect.succeed(["house/usual", "house/fast", "house/unpriced"]),
			prices: Effect.succeed(
				new Map([
					["house/usual", 10],
					["house/fast", 2],
					["house/unpriced", null],
				]),
			),
			archiveAgent: (agent: string) =>
				Effect.andThen(
					options.archiving?.() ?? Effect.void,
					Effect.sync(() => void archived.push(agent)),
				),
			archiveAutomation: (copy: string) =>
				Effect.andThen(
					options.archiving?.() ?? Effect.void,
					Effect.sync(() => void archived.push(copy)),
				),
		}
		/** The server begun again over the same board: it remembers nothing it did not keep there. */
		const restarted = makeBotTending(
			checkfu,
			(work) => Effect.sync(() => void held.push(work)),
			options.lists,
		).pipe(
			Effect.provide([
				Layer.succeed(BoardService, options.given?.(board) ?? board),
				Layer.succeed(Pulse, { tell: Effect.void }),
			]),
		)
		const tend = yield* restarted
		/** Runs the work held so far, and whatever it held in turn. */
		const land: Effect.Effect<void> = Effect.suspend(() =>
			held.length === 0
				? Effect.void
				: Effect.andThen(
						Effect.forEach(held.splice(0), (work) => work, { discard: true }),
						land,
					),
		)
		return {
			board,
			keys,
			updated,
			started,
			asides,
			teammates,
			dropped,
			archived,
			removed,
			tend,
			restarted,
			land,
			creds,
			apps,
		}
	})

describe("tending bots that live in kira", () => {
	it.effect("makes a new bot on the host with a fresh key, keeping only its digest", () =>
		Effect.gen(function* () {
			const { board, keys, tend, land } = yield* setUp()
			yield* tend
			yield* land
			assert.strictEqual(board.hosted.get(MAX)?.state, "ready")
			const [key] = keys
			assert.match(key ?? "", /^kbt_[0-9a-f]{64}$/u)
			assert.deepStrictEqual(board.hosted.byKey(yield* digestOf(key ?? "")), {
				bot: MAX,
				person: ADA,
			})
			// made: nothing more to ask of the host
			yield* tend
			yield* land
			assert.strictEqual(keys.length, 1)
		}),
	)

	const besideIt = (options: Parameters<typeof setUp>[0]) =>
		Effect.gen(function* () {
			const all = yield* setUp(options)
			const { board, tend, land } = all
			const main = { id: "chat_00000001", bot: MAX, text: "Plan my week", main: true }
			board.hosted.startChat(main, person(ADA, 3))
			yield* tend
			yield* land
			const aside = { id: "chat_00000002", bot: MAX, text: "What day is it?", asideOf: main.id }
			board.hosted.stood(main.id, "working", 4)
			const before = board.hosted.chat(main.id)
			board.hosted.startChat(aside, person(ADA, 5))
			yield* tend
			yield* land
			assert.deepStrictEqual(board.hosted.chat(main.id), before)
			assert.strictEqual(all.started.length, 1)
			return { ...all, aside: board.hosted.chat(aside.id) }
		})

	it.effect("asks a side question of the conversation it is beside, which stays as it was", () =>
		Effect.gen(function* () {
			const { asides, aside, board } = yield* besideIt({})
			assert.deepStrictEqual(asides, [
				{
					kiraId: "chat_00000002",
					attempt: "kira-chat-chat_00000002",
					from: "sesn_1",
					title: "What day is it?",
					toolsOff: [],
					pagesHeld: false,
					text: "What day is it?",
				},
			])
			assert.strictEqual(aside?.run, "sesn_aside")
			// what it follows begins after the conversation's own events
			assert.strictEqual(board.hosted.feedAfter("chat_00000002"), 12)
			assert.strictEqual(board.hosted.feedAfter("chat_00000001"), 0)
		}),
	)

	it.effect("says so where the host can't fork a conversation, and starts no bare chat", () =>
		Effect.gen(function* () {
			const { asides, aside } = yield* besideIt({ forks: false })
			assert.deepStrictEqual(asides, [])
			assert.include(aside?.failure ?? "", "newer release")
		}),
	)

	it.effect("says in words that the conversation is gone, not the host's name for it", () =>
		Effect.gen(function* () {
			const { aside } = yield* besideIt({
				aside: (from) =>
					Effect.fail(
						new CheckfuError({
							status: 404,
							message: `Session ${from} not found.`,
							note: { type: "not_found_error" },
						}),
					),
			})
			assert.strictEqual(
				aside?.failure,
				"The agent service no longer has this conversation, so there is nothing to ask on the side.",
			)
		}),
	)

	it.effect("starts an automation's own chat on the model its step names, or says why not", () =>
		Effect.gen(function* () {
			const { board, started, tend, land } = yield* setUp()
			board.automations.create({ id: "a1", title: "Daily" }, person(ADA, 3), "a1")
			const asks = (number: number, model: string | null) =>
				Effect.gen(function* () {
					const run = board.automations.chatOfStep(
						{ id: `a1.${number}`, automation: "a1", number, forPerson: ADA, outside: false },
						{ name: "chat", visit: 1, prompt: "Is it up?", bot: MAX, runsIn: "local", model },
						"UTC",
						3 + number,
					)
					yield* tend
					yield* land
					return board.hosted.chat(board.conversationRuns.get(run)?.chat ?? "")
				})
			assert.isNull((yield* asks(1, "house/fast"))?.failure)
			assert.strictEqual(started.at(-1)?.model, "house/fast")
			assert.strictEqual(started.at(-1)?.sent?.kira?.line, "Automation: Daily, on Fast")
			yield* asks(2, null)
			assert.isUndefined(started.at(-1)?.model)
			assert.lengthOf(started, 2)
			// another provider's, or no longer listed
			assert.include((yield* asks(3, "other/x"))?.failure ?? "", "can't run on other/x")
			// a cost that can't be held to the bot's limit
			board.hosted.edit(MAX, { limit: 5_000_000 }, person(ADA, 20))
			assert.include((yield* asks(30, "house/unpriced"))?.failure ?? "", "no known price")
			assert.lengthOf(started, 2)
		}),
	)

	it.effect("starts a chat once its bot is made, as the bot's agent with its vault", () =>
		Effect.gen(function* () {
			const { board, started, tend, land } = yield* setUp()
			board.hosted.startChat({ id: "chat_00000001", bot: MAX, text: "Hi" }, person(ADA, 3))
			yield* tend
			yield* land
			assert.deepStrictEqual(started, [
				{
					kiraId: "chat_00000001",
					attempt: "kira-chat-chat_00000001",
					agent: "agent_host_1",
					vault: "vlt_1",
					title: "Hi",
					text: "Hi",
					files: [],
					folder: "store_kira-folder-chat_00000001",
					signIns: [],
				},
			])
			assert.strictEqual(board.hosted.chat("chat_00000001")?.run, "sesn_1")
			// a chat whose person sent files ahead of it starts with them
			board.hosted.holdFile(
				{ chat: "chat_00000005", file: "file_1", path: "abc/report.pdf" },
				person(ADA, 4),
			)
			board.hosted.startChat({ id: "chat_00000005", bot: MAX, text: "Read it" }, person(ADA, 5))
			yield* tend
			yield* land
			assert.deepStrictEqual(started[1]?.files, [{ file: "file_1", path: "abc/report.pdf" }])
		}),
	)

	it.effect("starts a chat a task began with the note that says so", () =>
		Effect.gen(function* () {
			const { board, started, tend, land } = yield* setUp()
			yield* tend
			yield* land
			board.tasks.add(
				{
					id: `task_${"1".repeat(32)}`,
					bot: MAX,
					prompt: "What's due?",
					cron: "0 9 * * *",
					timezone: "UTC",
				},
				person(ADA, 6),
			)
			// nine in the morning of the first day
			board.tasks.due(9 * 3_600_000 + 1)
			yield* tend
			yield* land
			assert.deepStrictEqual(
				started.map((chat) => [chat.text, chat.sent]),
				[["What's due?", { kira: { kind: "task", line: "Task: What's due?" } }]],
			)
		}),
	)

	it.effect("tells the host what changed before the bot's next chat starts", () =>
		Effect.gen(function* () {
			const { board, updated, started, tend, land } = yield* setUp()
			yield* tend
			yield* land
			board.hosted.edit(MAX, { instructions: "Plan my week." }, person(ADA, 6))
			board.hosted.startChat({ id: "chat_00000002", bot: MAX, text: "Hi" }, person(ADA, 7))
			yield* tend
			yield* land
			assert.deepStrictEqual(
				updated.map(([agent, bot]) => [agent, bot.instructions, bot.person]),
				[["agent_host_1", "Plan my week.", "Ada"]],
			)
			assert.strictEqual(started.length, 1)
			// her own words: nothing says they are kira's
			assert.isUndefined(started[0]?.sent)
			assert.isFalse(board.hosted.get(MAX)?.behind)
		}),
	)

	it.effect("starts a conversation with the notes its first words are about, told once", () =>
		Effect.gen(function* () {
			const { board, started, tend, land } = yield* setUp()
			yield* tend
			yield* land
			board.botNotes.save(MAX, "acme.md", "Acme pays late.", "", person(ADA, 6))
			board.hosted.startChat({ id: "chat_00000002", bot: MAX, text: "Bill Acme" }, person(ADA, 7))
			yield* tend
			yield* land
			assert.deepStrictEqual(
				started[0]?.notes?.map((note) =>
					note._tag === "Recalled" ? note.notes.map(({ path, text }) => [path, text]) : note._tag,
				),
				[[["acme.md", "Acme pays late."]]],
			)
			assert.deepStrictEqual(board.botRecall.toTell("chat_00000002", "Acme?", 1), [])
		}),
	)

	it.effect(
		"says of a conversation already begun what its bot changed since, as the host kept it",
		() =>
			Effect.gen(function* () {
				const { board, tend, land } = yield* setUp()
				yield* tend
				yield* land
				board.hosted.startChat(
					{ id: "chat_00000002", bot: MAX, text: "Hi", main: true },
					person(ADA, 6),
				)
				yield* tend
				yield* land
				const changed = () =>
					board.hosted.chatsOf(ADA).find((chat) => chat.id === "chat_00000002")?.changed
				assert.deepStrictEqual(changed(), [])
				// the host's agent is changed for the next conversation: this one keeps what it began with
				board.hosted.edit(MAX, { model: "kimi-k3" }, person(ADA, 7))
				yield* tend
				yield* land
				assert.deepStrictEqual(changed(), ["model"])
			}),
	)

	it.effect("keeps what the host refused, and asks nothing more until its person tries again", () =>
		Effect.gen(function* () {
			const { board, keys, tend, land } = yield* setUp({
				make: () => Effect.fail(new CheckfuError({ status: 400, message: "bad model" })),
			})
			yield* tend
			yield* land
			const bot = board.hosted.get(MAX)
			assert.deepStrictEqual(
				[bot?.state, bot?.failure],
				["failed", "The agent service answered: bad model"],
			)
			yield* tend
			yield* land
			assert.strictEqual(keys.length, 1)
			board.hosted.retry(MAX, person(ADA, 9))
			yield* tend
			yield* land
			assert.strictEqual(keys.length, 2)
		}),
	)

	it.effect("keeps a failure on a bot the host made when the board could not keep its answer", () =>
		Effect.gen(function* () {
			const { board, keys, tend, land } = yield* setUp({
				given: (board) => ({ ...board, hosted: { ...board.hosted, made: throwing } }),
			})
			yield* tend
			// the work does not die unheard: it lands, with the failure on the bot for its person
			yield* land
			const bot = board.hosted.get(MAX)
			assert.deepStrictEqual([bot?.state, bot?.failure], ["failed", UNKEPT])
			// and the host is not asked again until its person tries again
			yield* tend
			yield* land
			assert.strictEqual(keys.length, 1)
		}),
	)

	it.effect("asks the host no more when not even the failure could be kept", () =>
		Effect.gen(function* () {
			const { board, keys, tend, land } = yield* setUp({
				given: (board) => ({
					...board,
					hosted: { ...board.hosted, made: throwing, failed: throwing },
				}),
			})
			yield* tend
			// it lands: the job is not run again at once, round and round
			yield* land
			assert.deepStrictEqual([board.hosted.get(MAX)?.state, keys.length], ["making", 1])
		}),
	)

	it.effect("refuses a bot made where the door's address couldn't be told", () =>
		Effect.gen(function* () {
			const { board, keys, tend, land } = yield* setUp({ door: null })
			yield* tend
			yield* land
			assert.strictEqual(board.hosted.get(MAX)?.state, "failed")
			assert.deepStrictEqual(keys, [])
			const failure = board.hosted.get(MAX)?.failure ?? ""
			assert.include(failure, "KIRA_DOOR_URL")
			assert.include(failure, "Try again")
			board.hosted.retry(MAX, person(ADA, 9), DOOR)
			yield* tend
			yield* land
			assert.strictEqual(board.hosted.get(MAX)?.state, "ready")
			assert.strictEqual(board.hosted.doorOf(MAX), DOOR)
		}),
	)
})

describe("tending a bot its person shares", () => {
	const BEN = "ben@example.com"
	/** Max made and shared, and Ben, a teammate, starting a chat with it. */
	const sharedWithBen = (options: Parameters<typeof setUp>[0] = {}) =>
		Effect.gen(function* () {
			const made = yield* setUp(options)
			yield* made.tend
			yield* made.land
			made.board.people.invite(BEN, person(ADA, 3))
			made.board.people.join(BEN, "Ben", person(BEN, 3))
			made.board.hosted.edit(MAX, { shared: true }, person(ADA, 4))
			made.board.hosted.startChat({ id: "chat_0123456789ab", bot: MAX, text: "Hi" }, person(BEN, 5))
			return made
		})

	it.effect("makes a teammate a key of their own, then starts their chat with it alone", () =>
		Effect.gen(function* () {
			const { board, teammates, started, tend, land } = yield* sharedWithBen()
			yield* tend
			yield* land
			const [asked] = teammates
			assert.strictEqual(asked?.bot, MAX)
			assert.match(asked?.key ?? "", /^kbt_[0-9a-f]{64}$/u)
			// the host is told the key row's life: nothing of the teammate's address, plain or digested
			assert.match(asked?.life ?? "", /^key-\d+-\d+$/u)
			assert.notInclude(JSON.stringify(teammates), BEN)
			assert.notInclude(JSON.stringify(teammates), (yield* digestOf(BEN)).slice(0, 16))
			assert.deepStrictEqual(board.hosted.byKey(yield* digestOf(asked?.key ?? "")), {
				bot: MAX,
				person: BEN,
			})
			assert.deepStrictEqual(
				started.map((chat) => [chat.kiraId, chat.vault]),
				[["chat_0123456789ab", `vlt_${asked?.life}`]],
			)
			yield* tend
			yield* land
			assert.strictEqual(teammates.length, 1)
		}),
	)

	it.effect(
		"shows a key the host wouldn't make on the teammate's chat, and asks again on a retry",
		() =>
			Effect.gen(function* () {
				let refuse = true
				const { board, teammates, started, tend, land } = yield* sharedWithBen({
					teammateKey: () =>
						refuse
							? Effect.fail(new CheckfuError({ status: 500, message: "no room" }))
							: Effect.succeed("vlt_ben"),
				})
				yield* tend
				yield* land
				assert.strictEqual(
					board.hosted.chat("chat_0123456789ab")?.failure,
					"The agent service answered: no room",
				)
				// not asked again on every change
				yield* tend
				yield* land
				assert.strictEqual(teammates.length, 1)
				refuse = false
				board.hosted.retryChat("chat_0123456789ab", person(BEN, 9))
				yield* tend
				yield* land
				assert.strictEqual(teammates.length, 2)
				assert.deepStrictEqual(
					started.map((chat) => chat.vault),
					["vlt_ben"],
				)
				// the same life asked again: the same vault on the host
				assert.strictEqual(teammates[0]?.life, teammates[1]?.life)
			}),
	)

	it.effect(
		"tells the host a bot has a secret its vault holds, whatever a restored board says of it",
		() =>
			Effect.gen(function* () {
				let down = false
				const { board, creds, updated, tend, land } = yield* setUp({
					reading: () =>
						down ? Effect.fail(new CheckfuError({ status: 500, message: "down" })) : Effect.void,
				})
				yield* tend
				yield* land
				// the board is from before the secret was given: it says there is none
				creds.push({
					id: "cred_own",
					auth: { type: "environment_variable" },
					metadata: { kira_key: "bot_secret", kira_bot: MAX },
				})
				board.hosted.edit(MAX, { instructions: "Keep my month tidy." }, person(ADA, 10))
				yield* tend
				yield* land
				assert.isTrue(updated.at(-1)?.[1].secrets)
				// a vault that can't be read is no word that it holds none: the host is told nothing
				const told = updated.length
				down = true
				board.hosted.edit(MAX, { instructions: "Keep my year tidy." }, person(ADA, 11))
				yield* tend
				yield* land
				assert.lengthOf(updated, told)
			}),
	)

	it.effect("marks a bot made again over a vault that holds its secret", () =>
		Effect.gen(function* () {
			const { creds, updated, tend, land } = yield* setUp()
			creds.push({
				id: "cred_own",
				auth: { type: "environment_variable" },
				metadata: { kira_key: "bot_secret", kira_bot: MAX },
			})
			yield* tend
			// made with no word of it, and told of it at once, before any conversation of it starts
			yield* land
			assert.isTrue(updated.at(-1)?.[1].secrets)
		}),
	)

	it.effect(
		"revokes the chat app links of someone made a viewer, and asks again after a failure",
		() =>
			Effect.gen(function* () {
				let down = true
				const { board, dropped, tend, land } = yield* sharedWithBen({
					revoking: () =>
						down ? Effect.fail(new CheckfuError({ status: 500, message: "down" })) : Effect.void,
				})
				board.projects.create({ id: "p", title: "Launch" }, person(ADA, 5), "p")
				const link = { type: "chatapp", sender: "U0", path: "/p", application: "A0", team: "T0" }
				board.chatChannels.made({ ...link, id: "inc_bot", bot: MAX, person: BEN }, 6)
				board.projectChat.made(
					{ ...link, id: "inc_project", project: "p", agent: "agent_code", person: BEN },
					6,
				)
				const links = () => dropped.filter((each) => each.startsWith("inc_"))
				yield* tend
				yield* land
				assert.isDefined(board.chatChannels.of(MAX, BEN))
				board.setRole(BEN, "viewer", person(ADA, 10))
				yield* tend
				yield* land
				assert.deepStrictEqual(links(), [])
				assert.isDefined(board.chatChannels.of(MAX, BEN))
				down = false
				yield* tend
				yield* land
				assert.sameMembers(links(), ["inc_bot", "inc_project"])
				assert.isUndefined(board.chatChannels.of(MAX, BEN))
				assert.isUndefined(board.projectChat.of("p", BEN))
			}),
	)

	it.effect("revokes everyone's chat app links to a bot once it is retired", () =>
		Effect.gen(function* () {
			const { board, dropped, tend, land } = yield* sharedWithBen()
			const link = { type: "chatapp", sender: "U0", path: "/p", application: "A0", team: "T0" }
			board.chatChannels.made({ ...link, id: "inc_ada", bot: MAX, person: ADA }, 6)
			board.chatChannels.made({ ...link, id: "inc_ben", bot: MAX, person: BEN }, 6)
			board.disconnectBot(MAX, person(ADA, 10))
			yield* tend
			yield* land
			assert.includeMembers(dropped, ["inc_ada", "inc_ben"])
			assert.isUndefined(board.chatChannels.of(MAX, ADA))
			assert.isUndefined(board.chatChannels.of(MAX, BEN))
		}),
	)

	it.effect("deletes a teammate's vault on the host once their key goes", () =>
		Effect.gen(function* () {
			const { board, dropped, teammates, tend, land } = yield* sharedWithBen()
			yield* tend
			yield* land
			board.disconnectBot(MAX, person(ADA, 10))
			yield* tend
			yield* land
			assert.deepStrictEqual(dropped, [`vlt_${teammates[0]?.life}`])
			assert.deepStrictEqual(board.hosted.vaultsGone(10), [])
		}),
	)

	it.effect("gives a teammate put back a new key in the vault their chats began with", () =>
		Effect.gen(function* () {
			const { board, dropped, teammates, tend, land } = yield* sharedWithBen()
			yield* tend
			yield* land
			board.hosted.edit(MAX, { shared: false }, person(ADA, 10))
			yield* tend
			yield* land
			assert.deepStrictEqual([dropped, teammates.length], [[], 1])
			board.hosted.edit(MAX, { shared: true }, person(ADA, 11))
			yield* tend
			yield* land
			const [first, again] = teammates
			assert.strictEqual(again?.kept, `vlt_${first?.life}`)
			assert.isUndefined(board.hosted.byKey(yield* digestOf(first?.key ?? "")))
			assert.deepStrictEqual(board.hosted.byKey(yield* digestOf(again?.key ?? "")), {
				bot: MAX,
				person: BEN,
			})
			assert.strictEqual(board.hosted.chatKey("chat_0123456789ab"), "Ready")
		}),
	)

	it.effect(
		"starts a conversation that somebody else woke on a key of its own, with none of its person's things",
		() =>
			Effect.gen(function* () {
				const { board, started, teammates, tend, land } = yield* setUp({
					start: (chat) => Effect.succeed(`run_${chat.kiraId}`),
					kept: () => [{ path: "budget.xlsx", size: 9, file: "file_1", at: 1 }],
				})
				yield* tend
				yield* land
				board.hosted.startChat({ id: "chat_adaadaadaada", bot: MAX, text: "One" }, person(ADA, 6))
				yield* tend
				yield* land
				board.people.invite(BEN, person(ADA, 7))
				board.people.join(BEN, "Ben", person(BEN, 7))
				board.channels.create({ id: "c1", title: "general" }, person(ADA, 8), "c1")
				const wokenBy = (id: string, by: string, at: number) =>
					Effect.gen(function* () {
						board.messages.post(
							{ id, homeType: "channel", home: "c1", body: `@${MAX} what is in the budget?` },
							person(by, at),
							id,
						)
						const [chat] = board.tasks.wakeNamed(at)
						// the first makes its key, the next starts it
						yield* tend
						yield* land
						yield* tend
						yield* land
						const start = started.find(({ kiraId }) => kiraId === chat)
						return {
							vault: start?.vault,
							folder: start?.folder ?? null,
							files: start?.files?.map(({ file }) => file) ?? [],
							doorAlone: (start?.teammate ?? null) !== null,
						}
					})
				assert.deepStrictEqual(yield* wokenBy("m1", BEN, NAMED_APART), {
					vault: `vlt_${teammates[0]?.life}`,
					folder: null,
					files: [],
					doorAlone: true,
				})
				board.botMentions.read({ ...actorOf(ADA, MAX, "mcp", NAMED_APART + 1), bare: true })
				assert.deepStrictEqual(yield* wokenBy("m2", ADA, 2 * NAMED_APART), {
					vault: "vlt_1",
					folder: "store_kira-folder-chat_adaadaadaada",
					files: ["file_1"],
					doorAlone: false,
				})
				assert.lengthOf(teammates, 1)
			}),
	)

	it.effect(
		"gives every conversation of one person's the same folder, and a teammate another",
		() =>
			Effect.gen(function* () {
				const { board, started, dropped, tend, land } = yield* sharedWithBen()
				board.hosted.startChat({ id: "chat_adaadaadaada", bot: MAX, text: "One" }, person(ADA, 6))
				yield* tend
				yield* land
				board.hosted.startChat({ id: "chat_adaadaadaadb", bot: MAX, text: "Two" }, person(ADA, 7))
				yield* tend
				yield* land
				assert.deepStrictEqual(
					Object.fromEntries(started.map((chat) => [chat.kiraId, chat.folder])),
					{
						chat_0123456789ab: "store_kira-folder-chat_0123456789ab",
						chat_adaadaadaada: "store_kira-folder-chat_adaadaadaada",
						chat_adaadaadaadb: "store_kira-folder-chat_adaadaadaada",
					},
				)
				board.disconnectBot(MAX, person(ADA, 10))
				yield* tend
				yield* land
				assert.notInclude(dropped, "store_kira-folder-chat_adaadaadaada")
				board.deleteBot(MAX, person(ADA, 11))
				yield* tend
				yield* land
				assert.includeMembers(dropped, [
					"store_kira-folder-chat_0123456789ab",
					"store_kira-folder-chat_adaadaadaada",
				])
				assert.deepStrictEqual(board.hosted.foldersGone(5), [])
			}),
	)

	it.effect(
		"starts a conversation with the files its bot kept from the ones before, the newest of each",
		() =>
			Effect.gen(function* () {
				const book = { path: "budget.xlsx", size: 9 }
				const { board, started, tend, land } = yield* setUp({
					start: (chat) =>
						(chat.files ?? []).some(({ file }) => file === "file_gone")
							? Effect.fail(
									new CheckfuError({
										status: 404,
										message: "File file_gone not found.",
										note: { type: "not_found_error" },
									}),
								)
							: Effect.succeed(`run_${chat.kiraId}`),
					kept: (run) =>
						run === "run_chat_adaadaadaada"
							? [
									{ ...book, file: "file_1", at: 1 },
									{ path: "old.png", size: 9, file: "file_gone", at: 1 },
								]
							: [{ ...book, file: "file_2", at: 2 }],
				})
				for (const [index, id] of ["ada", "adb", "adc"].entries()) {
					board.hosted.startChat(
						{ id: `chat_adaadaada${id}`, bot: MAX, text: "Go" },
						person(ADA, 6 + index),
					)
					yield* tend
					yield* land
					yield* tend
					yield* land
				}
				assert.isNull(board.hosted.chat("chat_adaadaadaadc")?.failure)
				assert.deepStrictEqual(
					started.findLast((chat) => chat.kiraId === "chat_adaadaadaadb")?.files,
					[{ file: "file_1", path: "kept/budget.xlsx" }],
				)
				assert.deepStrictEqual(started.at(-1)?.files, [
					{ file: "file_2", path: "kept/budget.xlsx" },
				])
			}),
	)

	/** A host that makes one session for an attempt, as Checkfu does: the same words are answered with it, others refused. */
	const onceEach = (first: CheckfuError) => {
		const made = new Map<string, Parameters<Checkfu["startChat"]>[0]>()
		const answers: Array<string> = []
		return {
			made,
			answers,
			start: (chat: Parameters<Checkfu["startChat"]>[0]) =>
				Effect.suspend(() => {
					const before = made.get(chat.attempt)
					if (before === undefined) {
						made.set(chat.attempt, chat)
						return Effect.fail(first)
					}
					if (!isDeepStrictEqual(before, chat)) {
						return Effect.fail(
							new CheckfuError({
								status: 409,
								message: "This key was used before.",
								note: { type: "conflict_error", code: "idempotency_key_reused" },
							}),
						)
					}
					answers.push(chat.attempt)
					return Effect.succeed("sesn_first")
				}),
		}
	}

	for (const [what, first] of [
		[
			"whose answer was lost",
			new CheckfuError({ status: 503, message: "No answer came.", unanswered: true }),
		],
		[
			"made in a full workspace",
			new CheckfuError({ status: 429, message: "The first turn did not start." }),
		],
	] as const) {
		it.effect(`has the session of a start ${what}, whatever its bot kept or noted since`, () =>
			Effect.gen(function* () {
				const host = onceEach(first)
				const book = { path: "budget.xlsx", size: 9 }
				let file = { ...book, file: "file_1", at: 1 }
				const { board, started, tend, land } = yield* setUp({
					start: (chat) =>
						chat.kiraId === "chat_00000001" ? Effect.succeed("sesn_before") : host.start(chat),
					kept: () => [file],
				})
				board.hosted.startChat({ id: "chat_00000001", bot: MAX, text: "Hi" }, person(ADA, 3))
				yield* tend
				yield* land
				board.botNotes.save(MAX, "acme.md", "Acme pays late.", "", person(ADA, 4))
				board.hosted.startChat({ id: "chat_00000002", bot: MAX, text: "Bill Acme" }, person(ADA, 5))
				yield* tend
				yield* land
				assert.isNotNull(board.hosted.chat("chat_00000002")?.failure)
				file = { ...book, file: "file_2", at: 2 }
				board.botNotes.save(
					MAX,
					"acme.md",
					"Acme pays on time.",
					board.botNotes.get(MAX, ADA, "acme.md")?.base ?? "",
					person(ADA, 6),
				)
				board.hosted.retryChat("chat_00000002", person(ADA, 7))
				yield* tend
				yield* land
				const { run, failure } = board.hosted.chat("chat_00000002") ?? {}
				assert.deepStrictEqual([run, failure], ["sesn_first", null])
				assert.strictEqual(host.made.size, 1)
				assert.deepStrictEqual(started.at(-1)?.files, [
					{ file: "file_1", path: "kept/budget.xlsx" },
				])
				// it was told the note as it was: what it says now is still to be told
				assert.deepStrictEqual(
					board.botRecall.toTell("chat_00000002", "Acme?", 8).map(({ text }) => text),
					["Acme pays on time."],
				)
			}),
		)
	}

	it.effect("begins what waited for the agent service by itself: one to see, then the rest", () =>
		Effect.gen(function* () {
			let away = true
			const { board, started, tend, land } = yield* setUp({
				start: (chat) =>
					away
						? Effect.fail(new CheckfuError({ status: 502, message: "away", unanswered: true }))
						: Effect.succeed(`sesn_${chat.kiraId}`),
			})
			const ids = ["chat_00000001", "chat_00000002", "chat_00000003"]
			for (const [index, id] of ids.entries()) {
				board.hosted.startChat({ id, bot: MAX, text: "Hi" }, person(ADA, 3 + index))
				yield* tend
				yield* land
				yield* TestClock.adjust(1000)
			}
			assert.lengthOf(started, 3)
			assert.include(board.hosted.chat("chat_00000001")?.failure ?? "", "tries again by itself")
			// still away: one is tried, and nothing more is asked
			board.hosted.tryWaiting("oldest", 60_000)
			yield* tend
			yield* land
			assert.lengthOf(started, 4)
			away = false
			board.hosted.tryWaiting("oldest", 120_000)
			yield* tend
			yield* land
			assert.deepStrictEqual(
				ids.map((id) => board.hosted.chat(id)).map((chat) => [chat?.run, chat?.failure]),
				ids.map((id) => [`sesn_${id}`, null]),
			)
			assert.lengthOf(started, 7)
			assert.isNull(board.hosted.waitsOnHost())
		}),
	)

	it.effect(
		"leaves what the agent service refused to its person, and words that waited a day",
		() =>
			Effect.gen(function* () {
				let status = 400
				const { board, started, tend, land } = yield* setUp({
					start: () => Effect.fail(new CheckfuError({ status, message: "no" })),
				})
				board.hosted.startChat({ id: "chat_00000001", bot: MAX, text: "Hi" }, person(ADA, 3))
				yield* tend
				yield* land
				assert.isNull(board.hosted.waitsOnHost())
				status = 503
				board.hosted.startChat({ id: "chat_00000002", bot: MAX, text: "Hi" }, person(ADA, 4))
				yield* tend
				yield* land
				assert.isNotNull(board.hosted.waitsOnHost())
				board.hosted.tryWaiting("oldest", 25 * 3_600_000)
				yield* tend
				yield* land
				assert.lengthOf(started, 2)
				assert.isNull(board.hosted.waitsOnHost())
				// and says so: it no longer says that it is tried again
				assert.include(board.hosted.chat("chat_00000002")?.failure ?? "", "stopped trying")
			}),
	)

	it.effect("asks anew after a refusal that made nothing, with what its bot keeps by then", () =>
		Effect.gen(function* () {
			let refuses = true
			const { board, started, tend, land } = yield* setUp({
				start: () =>
					refuses
						? Effect.fail(new CheckfuError({ status: 400, message: "Too much was sent." }))
						: Effect.succeed("sesn_1"),
			})
			board.hosted.startChat({ id: "chat_00000001", bot: MAX, text: "Bill Acme" }, person(ADA, 3))
			yield* tend
			yield* land
			refuses = false
			board.botNotes.save(MAX, "acme.md", "Acme pays late.", "", person(ADA, 4))
			board.hosted.retryChat("chat_00000001", person(ADA, 5))
			yield* tend
			yield* land
			assert.deepStrictEqual(
				started.map((chat) => chat.notes?.length ?? 0),
				[0, 1],
			)
			assert.strictEqual(board.hosted.chat("chat_00000001")?.run, "sesn_1")
		}),
	)

	it.effect(
		"keeps a teammate's folder while a bot is not shared, and lets it go 30 days after they leave",
		() =>
			Effect.gen(function* () {
				const { board, dropped, tend, land } = yield* sharedWithBen()
				const folder = "store_kira-folder-chat_0123456789ab"
				yield* tend
				yield* land
				const days = (count: number) => count * 24 * 60 * 60_000
				const { edit, folderOf, keptOf, keptSeen } = board.hosted
				keptSeen(MAX, BEN, [{ path: "plan.xlsx", file: "file_1", size: 9, at: 6 }])
				edit(MAX, { shared: false }, person(ADA, 7))
				yield* TestClock.adjust("90 days")
				yield* tend
				yield* land
				assert.strictEqual(folderOf(MAX, BEN), folder)
				board.removePerson(BEN, person(ADA, days(90)), "ben-leaves")
				yield* TestClock.adjust("29 days")
				yield* tend
				yield* land
				assert.strictEqual(folderOf(MAX, BEN), folder)
				assert.notInclude(dropped, folder)
				yield* TestClock.adjust("1 day")
				yield* tend
				yield* land
				assert.isNull(folderOf(MAX, BEN))
				assert.deepStrictEqual(keptOf(MAX, BEN), [])
				assert.include(dropped, folder)
			}),
	)

	it.effect("starts a conversation without a folder where the host will not make one", () =>
		Effect.gen(function* () {
			const { board, started, tend, land } = yield* setUp({
				folder: () => Effect.fail(new CheckfuError({ status: 409, message: "Too many stores." })),
			})
			board.hosted.startChat({ id: "chat_adaadaadaada", bot: MAX, text: "One" }, person(ADA, 6))
			yield* tend
			yield* land
			yield* tend
			yield* land
			assert.deepStrictEqual(
				started.map((chat) => chat.folder),
				[null],
			)
			assert.isNull(board.hosted.chat("chat_adaadaadaada")?.failure)
		}),
	)

	it.effect("makes a folder again when the host no longer knows it", () =>
		Effect.gen(function* () {
			const { board, started, tend, land } = yield* setUp({
				start: (chat) =>
					chat.folder === "memstore_old"
						? Effect.fail(
								new CheckfuError({
									status: 404,
									message: "Memory store memstore_old not found.",
									note: { type: "not_found_error" },
								}),
							)
						: Effect.succeed("sesn_1"),
			})
			board.hosted.folderMade(MAX, ADA, "memstore_old", 5)
			board.hosted.startChat({ id: "chat_adaadaadaada", bot: MAX, text: "One" }, person(ADA, 6))
			for (let turn = 0; turn < 3; turn++) {
				yield* tend
				yield* land
			}
			assert.deepStrictEqual(
				started.map((chat) => chat.folder),
				["memstore_old", "store_kira-folder-chat_adaadaadaada"],
			)
			assert.strictEqual(board.hosted.chat("chat_adaadaadaada")?.run, "sesn_1")
		}),
	)

	it.effect(
		"makes a folder again where the host forgot it and would start a chat on it all the same",
		() =>
			Effect.gen(function* () {
				const { board, started, tend, land } = yield* setUp({ forgot: new Set(["memstore_old"]) })
				board.hosted.folderMade(MAX, ADA, "memstore_old", 5)
				board.hosted.startChat({ id: "chat_adaadaadaada", bot: MAX, text: "One" }, person(ADA, 6))
				for (let turn = 0; turn < 3; turn++) {
					yield* tend
					yield* land
				}
				assert.deepStrictEqual(
					started.map((chat) => chat.folder),
					["store_kira-folder-chat_adaadaadaada"],
				)
				assert.strictEqual(board.hosted.folderOf(MAX, ADA), "store_kira-folder-chat_adaadaadaada")
			}),
	)

	it.effect("archives a deleted bot's agent on the host, asked again until it answers", () =>
		Effect.gen(function* () {
			let down = true
			const { board, archived, dropped, tend, land } = yield* setUp({
				archiving: () =>
					down
						? Effect.fail(new CheckfuError({ status: 503, message: "starting up" }))
						: Effect.void,
			})
			yield* tend
			yield* land
			const held = board.hosted.onHost(MAX)
			const agent = held?.agent ?? "none"
			const vault = held?.vault ?? "none"
			board.disconnectBot(MAX, person(ADA, 10))
			yield* tend
			yield* land
			assert.deepStrictEqual([archived, dropped], [[], []], "retired, the host keeps both")
			board.deleteBot(MAX, person(ADA, 11))
			yield* tend
			yield* land
			assert.deepStrictEqual([archived, dropped], [[], [vault]])
			assert.deepStrictEqual(board.hosted.agentsGone(5), [agent])
			down = false
			yield* tend
			yield* land
			assert.deepStrictEqual(archived, [agent])
			assert.deepStrictEqual(board.hosted.agentsGone(5), [])
		}),
	)

	it.effect(
		"archives what the host kept for a watch that is gone, asked again until it answers",
		() =>
			Effect.gen(function* () {
				let down = true
				const { board, archived, tend, land } = yield* setUp({
					archiving: () =>
						down
							? Effect.fail(new CheckfuError({ status: 503, message: "starting up" }))
							: Effect.void,
				})
				// a copy made for a watch that went while it was being made
				board.watches.appCopied("watch_gone", "auto_1", "digest")
				yield* tend
				yield* land
				assert.deepStrictEqual([archived, board.watches.copiesGone(5)], [[], ["auto_1"]])
				down = false
				yield* tend
				yield* land
				assert.deepStrictEqual([archived, board.watches.copiesGone(5)], [["auto_1"], []])
			}),
	)

	for (const order of ["the old vault dropped first", "the old vault dropped with the new key"]) {
		it.effect(`gives a teammate back a new vault, never the one being dropped: ${order}`, () =>
			Effect.gen(function* () {
				const { board, teammates, dropped, started, tend, land } = yield* sharedWithBen()
				yield* tend
				yield* land
				const old = `vlt_${teammates[0]?.life}`
				board.removePerson(BEN, person(ADA, 10), "gone")
				if (order === "the old vault dropped first") {
					yield* tend
					yield* land
				}
				board.people.invite(BEN, person(ADA, 11))
				board.people.join(BEN, "Ben", person(BEN, 12))
				board.hosted.startChat({ id: "chat_0123456789ac", bot: MAX, text: "Back" }, person(BEN, 13))
				yield* tend
				yield* land
				const [, again] = teammates
				assert.notStrictEqual(again?.life, teammates[0]?.life)
				assert.deepStrictEqual(dropped, [old])
				// the new key lives in the new vault, which nothing drops
				assert.deepStrictEqual(board.hosted.byKey(yield* digestOf(again?.key ?? "")), {
					bot: MAX,
					person: BEN,
				})
				assert.strictEqual(started.at(-1)?.vault, `vlt_${again?.life}`)
				assert.notStrictEqual(started.at(-1)?.vault, old)
				assert.deepStrictEqual(board.hosted.vaultsGone(10), [])
			}),
		)
	}
})

describe("the key of a connection that was disconnected", () => {
	const SHARED = "https://mcp.example.com/mcp"
	/** The workspace's connections to one app, each with its own sign-in in the workspace's vault. */
	const connected = (options: Parameters<typeof setUp>[0] = {}) =>
		Effect.gen(function* () {
			const all = yield* setUp(options)
			const { board, creds, tend, land } = all
			board.settings.sayWorkspaceVaultId("vlt_workspace")
			yield* tend
			yield* land
			for (const [at, id] of ["c1", "c2"].entries()) {
				board.connections.start(
					{ id, owner: "workspace", server: SHARED },
					person(ADA, 10 + at),
					`k-${id}`,
				)
				creds.push({
					id: `cred_${id}`,
					auth: { type: "static_secret", scope: { match: "exact", targets: [SHARED] } },
					metadata: { kira_key: "connection", kira_connection: id },
					vault: "vlt_workspace",
				})
			}
			return all
		})

	it.effect("is removed on the host, and the other account's at the same address stays", () =>
		Effect.gen(function* () {
			const { board, creds, removed, tend, land } = yield* connected()
			board.connections.disconnect("c1", person(ADA, 20), "gone")
			yield* tend
			yield* land
			assert.deepStrictEqual(removed, [["vlt_workspace", "cred_c1"]])
			assert.deepStrictEqual(
				creds.map(({ id }) => id),
				["cred_c2"],
			)
			// done: the host is not asked again
			yield* tend
			yield* land
			assert.strictEqual(removed.length, 1)
			assert.deepStrictEqual([board.hostKeys.disconnected(5), board.hostKeys.gone(5)], [[], []])
		}),
	)

	it.effect("is asked for again until the host has removed it", () =>
		Effect.gen(function* () {
			let down = true
			const { board, removed, tend, land } = yield* connected({
				removing: () =>
					down ? Effect.fail(new CheckfuError({ status: 503, message: "down" })) : Effect.void,
			})
			board.connections.disconnect("c1", person(ADA, 20), "gone")
			yield* tend
			yield* land
			assert.deepStrictEqual(removed, [])
			assert.deepStrictEqual(board.hostKeys.gone(5), [
				{ vault: "vlt_workspace", credential: "cred_c1" },
			])
			down = false
			yield* tend
			yield* land
			assert.deepStrictEqual(removed, [["vlt_workspace", "cred_c1"]])
			assert.deepStrictEqual(board.hostKeys.gone(5), [])
		}),
	)

	it.effect("kept as it was being disconnected, goes too; one still connected is left alone", () =>
		Effect.gen(function* () {
			const { board, creds, removed, tend, land } = yield* connected()
			board.connections.disconnect("c1", person(ADA, 20), "gone")
			yield* tend
			yield* land
			creds.push({
				id: "cred_late",
				auth: { type: "static_secret", scope: { match: "exact", targets: [SHARED] } },
				metadata: { kira_key: "connection", kira_connection: "c1" },
				vault: "vlt_workspace",
			})
			board.hostKeys.kept("c1")
			board.hostKeys.kept("c2")
			yield* tend
			yield* land
			assert.deepStrictEqual(
				removed.map(([, id]) => id),
				["cred_c1", "cred_late"],
			)
		}),
	)
})

/** What a replaced host answers for an agent it never made, as the host words it. */
const unknown = (agent: string) =>
	failureOf(
		404,
		JSON.stringify({
			type: "error",
			error: { type: "not_found_error", message: `Agent ${agent} not found.` },
			request_id: "req_1",
		}),
	)
/** A host whose every bot made is new: agent_host_1, then agent_host_2, and so on. */
const madeAnew = () => {
	let made = 0
	return () => {
		made += 1
		return Effect.succeed({ agent: `agent_host_${made}`, vault: `vlt_${made}` })
	}
}

// A host replaced (a new account, or one emptied) has none of the agents and vaults kira keeps the
// ids of: each answer is 404, and before this a bot failed on it for good
describe("a host replaced", () => {
	it.effect("makes again a bot whose agent the host doesn't know, on a new key, and says so", () =>
		Effect.gen(function* () {
			let forget = true
			const { board, keys, tend, land } = yield* setUp({
				make: madeAnew(),
				update: (agent) => (forget ? Effect.fail(unknown(agent)) : Effect.void),
			})
			yield* tend
			yield* land
			const first = yield* digestOf(keys[0] ?? "")
			board.hosted.edit(MAX, { instructions: "Plan my week." }, person(ADA, 6))
			yield* tend
			yield* land
			forget = false
			// made again as new: its own agent, a fresh key, and the old key opens nothing
			assert.strictEqual(keys.length, 2)
			assert.deepStrictEqual(board.hosted.onHost(MAX), { agent: "agent_host_2", vault: "vlt_2" })
			assert.isUndefined(board.hosted.byKey(first))
			assert.deepStrictEqual(board.hosted.byKey(yield* digestOf(keys[1] ?? "")), {
				bot: MAX,
				person: ADA,
			})
			const bot = board.hosted.get(MAX)
			assert.strictEqual(bot?.state, "ready")
			assert.isNull(bot?.failure)
			assert.isNotNull(bot?.remadeAt)
		}),
	)

	it.effect(
		"holds a chat whose bot the host forgot, unfailed, and starts it on the bot made again",
		() =>
			Effect.gen(function* () {
				let starts = 0
				const { board, keys, started, tend, land } = yield* setUp({
					make: madeAnew(),
					start: (chat) => {
						starts += 1
						return starts === 1 ? Effect.fail(unknown(chat.agent)) : Effect.succeed("sesn_2")
					},
				})
				yield* tend
				yield* land
				board.hosted.startChat({ id: "chat_00000001", bot: MAX, text: "Hi" }, person(ADA, 3))
				yield* tend
				yield* land
				assert.strictEqual(keys.length, 2)
				assert.deepStrictEqual(
					started.map((chat) => chat.agent),
					["agent_host_1", "agent_host_2"],
				)
				const chat = board.hosted.chat("chat_00000001")
				assert.isNull(chat?.failure)
				assert.strictEqual(chat?.run, "sesn_2")
			}),
	)

	it.effect("makes a teammate's key again with the bot", () =>
		Effect.gen(function* () {
			const BEN = "ben@example.com"
			let starts = 0
			const { board, teammates, started, tend, land } = yield* setUp({
				make: madeAnew(),
				start: (chat) => {
					starts += 1
					return starts === 1 ? Effect.fail(unknown(chat.agent)) : Effect.succeed("sesn_2")
				},
			})
			yield* tend
			yield* land
			board.people.invite(BEN, person(ADA, 3))
			board.people.join(BEN, "Ben", person(BEN, 3))
			board.hosted.edit(MAX, { shared: true }, person(ADA, 4))
			board.hosted.startChat({ id: "chat_0123456789ab", bot: MAX, text: "Hi" }, person(BEN, 5))
			yield* tend
			yield* land
			// Ben's first key went with the host: a second, and his chat on it
			assert.strictEqual(teammates.length, 2)
			const [, again] = teammates
			assert.deepStrictEqual(board.hosted.byKey(yield* digestOf(again?.key ?? "")), {
				bot: MAX,
				person: BEN,
			})
			assert.isUndefined(board.hosted.byKey(yield* digestOf(teammates[0]?.key ?? "")))
			assert.deepStrictEqual(
				started.map((chat) => [chat.agent, chat.vault]),
				[
					["agent_host_1", `vlt_${teammates[0]?.life}`],
					["agent_host_2", `vlt_${again?.life}`],
				],
			)
		}),
	)

	// a wrong address, a route that isn't there, a proxy or a host mid-deploy can answer 404 too:
	// letting go then would make every bot again, twice over on a host that still had them
	it.effect(
		"lets go of nothing on a 404 that isn't the host saying it doesn't know that agent",
		() =>
			Effect.gen(function* () {
				for (const answer of [
					"Not Found",
					JSON.stringify({
						type: "error",
						error: { type: "not_found_error", message: "Route POST /v1/agents/x not found." },
					}),
					JSON.stringify({
						type: "error",
						error: { type: "not_found_error", message: "Agent agent_someone_else not found." },
					}),
				]) {
					const { board, keys, tend, land } = yield* setUp({
						make: madeAnew(),
						update: () => Effect.fail(new CheckfuError({ status: 404, message: answer })),
					})
					yield* tend
					yield* land
					board.hosted.edit(MAX, { instructions: "Plan my week." }, person(ADA, 6))
					yield* tend
					yield* land
					assert.strictEqual(keys.length, 1, answer)
					assert.deepStrictEqual(board.hosted.onHost(MAX), {
						agent: "agent_host_1",
						vault: "vlt_1",
					})
					const bot = board.hosted.get(MAX)
					assert.strictEqual(bot?.state, "failed", answer)
					assert.isNull(bot?.remadeAt)
				}
			}),
	)

	it.effect(
		"fails, saying so, when the host forgets it again soon after: never made over and over",
		() =>
			Effect.gen(function* () {
				const { board, keys, tend, land } = yield* setUp({
					make: madeAnew(),
					update: (agent) => Effect.fail(unknown(agent)),
				})
				yield* tend
				yield* land
				board.hosted.edit(MAX, { instructions: "Plan my week." }, person(ADA, 6))
				yield* tend
				yield* land
				board.hosted.edit(MAX, { instructions: "Plan my month." }, person(ADA, 7))
				yield* tend
				yield* land
				assert.strictEqual(keys.length, 2)
				const bot = board.hosted.get(MAX)
				assert.strictEqual(bot?.state, "failed")
				assert.strictEqual(bot?.failure, HOST_FORGOT_AGAIN)
				// SEEN: Try again asked for the agent the host had forgotten, and failed the same way
				board.hosted.retry(MAX, person(ADA, 8))
				yield* tend
				yield* land
				assert.strictEqual(keys.length, 3)
				assert.strictEqual(board.hosted.get(MAX)?.state, "ready")
			}),
	)
})

describe("a bot on the host", () => {
	const PAGE = { data: [], next_page: null }
	it.effect(
		"is a vault keeping its key for the door's address alone, and an agent whose tools are the door's",
		() =>
			Effect.gen(function* () {
				const sent: Array<[string, string]> = []
				const layer = Layer.succeed(
					HttpClient.HttpClient,
					HttpClient.make((request) =>
						Effect.sync(() => {
							const path = new URL(request.url).pathname
							const answer = (body: unknown) =>
								HttpClientResponse.fromWeb(request, Response.json(body, { status: 200 }))
							if (request.method === "POST") {
								sent.push([
									path,
									request.body._tag === "Uint8Array"
										? new TextDecoder().decode(request.body.body)
										: "",
								])
								return answer({ id: path === "/v1/vaults" ? "vlt_1" : "made_1" })
							}
							if (path === "/v1/models") {
								return answer({ data: [{ id: "claude-cheap" }], next_page: null })
							}
							return answer(PAGE)
						}),
					),
				)
				const checkfu = yield* makeCheckfu(
					{ url: "http://host.test", key: Redacted.make("k") },
					layer,
				)
				const bot = {
					kiraId: MAX,
					name: "Max",
					instructions: "Be kind.",
					model: null,
					effort: "high" as const,
					person: "Ada",
				}
				const made = yield* checkfu.makeBot(bot, `${DOOR}/`, "kbt_secret")
				assert.deepStrictEqual(made, { agent: "made_1", vault: "vlt_1" })
				const url = `${DOOR}${BOT_DOOR_PATH}`
				assert.deepStrictEqual(
					sent.map(([path]) => path),
					["/v1/vaults", "/v1/vaults/vlt_1/credentials", "/v1/agents"],
				)
				const credential = yield* Schema.decodeUnknownEffect(Schema.fromJsonString(CredentialBody))(
					sent[1]?.[1],
				)
				assert.deepStrictEqual(credential.auth, {
					type: "static_secret",
					scope: { match: "exact", targets: [url] },
					send: { type: "header", name: "Authorization", value: "Bearer {token}" },
					token: "kbt_secret",
				})
				const agent = yield* Schema.decodeUnknownEffect(Schema.fromJsonString(AgentBody))(
					sent[2]?.[1],
				)
				assert.deepStrictEqual(agent, {
					name: "Max",
					model: { id: "claude-cheap", effort: "high" },
					system: botSystem(bot),
					mcp_servers: [{ type: "url", name: "kira", url }],
					// kira asks its person before each change it should: the host lets each call through.
					// And it may drive a browser (its person watches it in the chat), search the web and read pages.
					tools: [
						{
							type: "mcp_toolset",
							mcp_server_name: "kira",
							default_config: { permission_policy: { type: "always_allow" } },
						},
						{
							type: "browser_toolset",
							configs: [{ name: "request_browser_handoff", enabled: true }],
						},
						{
							type: "agent_toolset",
							configs: [
								{ name: "web_search", enabled: true, permission_policy: { type: "always_allow" } },
								{ name: "web_fetch", enabled: true, permission_policy: { type: "always_allow" } },
								// off: it waits for a yes nobody in a bot's chat can give
								{ name: "send_channel_message", enabled: false },
							],
						},
						// kira's own question, in place of the host's (ask_user), which stays unnamed and so off
						{ type: "custom", name: "ask" },
					],
				})
			}),
	)

	it.effect(
		"has the door's tools and its question alone on a host that knows no browser or web tools",
		() =>
			Effect.gen(function* () {
				const agents: Array<string> = []
				const layer = Layer.succeed(
					HttpClient.HttpClient,
					HttpClient.make((request) =>
						Effect.sync(() => {
							const path = new URL(request.url).pathname
							const answer = (body: unknown, status = 200) =>
								HttpClientResponse.fromWeb(request, Response.json(body, { status }))
							if (path === "/openapi.json") {
								return answer({ paths: { "/v1/agents": { post: {} } } })
							}
							if (request.method !== "POST" && path === "/v1/agents/made_1") {
								return answer({ version: 1 })
							}
							if (request.method !== "POST") {
								return answer(
									path === "/v1/models"
										? { data: [{ id: "claude-cheap" }], next_page: null }
										: PAGE,
								)
							}
							const body =
								request.body._tag === "Uint8Array"
									? new TextDecoder().decode(request.body.body)
									: ""
							if (path.startsWith("/v1/agents")) {
								agents.push(body)
							}
							// an older host: it can't read a request that names a browser
							return body.includes("browser")
								? answer({ error: { message: "Expected a toolset it knows" } }, 400)
								: answer({ id: path === "/v1/vaults" ? "vlt_1" : "made_1" })
						}),
					),
				)
				const checkfu = yield* makeCheckfu(
					{ url: "http://host.test", key: Redacted.make("k") },
					layer,
				)
				const bot = { kiraId: MAX, name: "Max", instructions: "", model: null, person: "Ada" }
				const made = yield* checkfu.makeBot(bot, DOOR, "kbt_secret")
				assert.deepStrictEqual(made, { agent: "made_1", vault: "vlt_1" })
				yield* checkfu.updateBot("made_1", bot)
				// its document says so: it is asked with the door's alone, and refuses nothing
				assert.strictEqual(agents.length, 2)
				for (const sent of agents) {
					const agent = yield* Schema.decodeEffect(
						Schema.fromJsonString(
							Schema.Struct({
								system: Schema.String,
								tools: Schema.Array(Schema.Struct({ type: Schema.String })),
							}),
						),
					)(sent)
					assert.deepStrictEqual(agent.tools, [{ type: "mcp_toolset" }, { type: "custom" }])
					assert.strictEqual(agent.system, botSystem(bot, true))
					assert.notInclude(agent.system, "browser")
				}
			}),
	)

	it.effect("is given a file to read: kept on the host, then placed in its chat's uploads", () =>
		Effect.gen(function* () {
			const sent: Array<{ url: string; type: string | undefined; body: string }> = []
			const layer = Layer.succeed(
				HttpClient.HttpClient,
				HttpClient.make((request) =>
					Effect.sync(() => {
						const url = new URL(request.url)
						for (const [key, value] of request.urlParams.params) {
							url.searchParams.set(key, Redacted.isRedacted(value) ? Redacted.value(value) : value)
						}
						sent.push({
							url: `${url.pathname}${url.search}`,
							type: request.body._tag === "Uint8Array" ? request.body.contentType : undefined,
							body:
								request.body._tag === "Uint8Array"
									? new TextDecoder().decode(request.body.body)
									: "",
						})
						return HttpClientResponse.fromWeb(
							request,
							Response.json({ id: "file_1" }, { status: 201 }),
						)
					}),
				),
			)
			const checkfu = yield* makeCheckfu(
				{ url: "http://host.test", key: Redacted.make("k") },
				layer,
			)
			const placed = yield* checkfu.attach(
				"sesn_1",
				{ name: "Q3 report.pdf", type: "application/pdf", bytes: new TextEncoder().encode("%PDF") },
				"abc",
			)
			assert.deepStrictEqual(placed, {
				file: "file_1",
				mount: "abc/Q3 report.pdf",
				path: "/mnt/session/uploads/abc/Q3 report.pdf",
			})
			assert.deepStrictEqual(sent, [
				{
					url: "/v1/files?filename=Q3+report.pdf&content_type=application%2Fpdf&expires_in_seconds=7776000",
					type: "application/octet-stream",
					body: "%PDF",
				},
				{
					url: "/v1/sessions/sesn_1/resources",
					type: "application/json",
					body: '{"type":"file","file_id":"file_1","mount_path":"abc/Q3 report.pdf"}',
				},
			])
		}),
	)

	it("is told who it acts for, then its person's instructions, last", () => {
		const system = botSystem({
			name: "Max",
			instructions: "Be kind.",
			person: "Ada",
		})
		assert.isTrue(system.startsWith("You are Max, a personal bot for Ada."))
		assert.isTrue(system.endsWith("Ada's instructions for you:\nBe kind."))
	})
})

describe("what a shared bot is told in a teammate's conversation", () => {
	const system = bareSystem({
		name: "Max",
		instructions: "Be kind.",
		toolsOff: ["browser"],
		sites: [{ host: "example.com", says: "block" }],
		owner: "Ada",
		person: "Ben",
	})

	it("says that it acts for the teammate, and has nothing of its owner's to tell", () => {
		assert.include(system, "Here you act for Ben, not for Ada")
		assert.include(system, "You have nothing of Ada's own here")
		assert.notInclude(system, "a personal bot for Ada")
		assert.isTrue(system.endsWith("Be kind."))
	})

	it("says in one that somebody else woke whom it acts for, and offers nothing kept of theirs", () => {
		const woken = bareSystem({ name: "Max", instructions: "", owner: "Ada", person: null })
		assert.include(woken, '"your person" is Ada')
		assert.include(woken, "messages or an issue that are not all from Ada")
		assert.include(woken, "You have nothing of Ada's own here")
		assert.notInclude(woken, "conversations: true")
		assert.notInclude(woken, "outputs/kept")
	})

	it("names no command kira refuses it there", () => {
		for (const command of PERSONS_ONLY) {
			assert.notInclude(system, command)
		}
	})

	it("keeps to what its owner turned off and blocked, saying whose choice that is", () => {
		assert.include(system, "Ada blocked these websites, and all under them: example.com.")
		assert.include(system, "Ada turned off what you would need to use a browser.")
		assert.notInclude(system, "use your browser: your person can watch")
	})
})

describe("what a bot is told of the apps it is connected to", () => {
	const bot = {
		kiraId: MAX,
		name: "Max",
		instructions: "",
		model: null,
		person: "Ada",
		again: null,
	}
	const app = {
		name: "app_48c3b68c10f8",
		url: "https://mcp.example.com/v1",
		tools: [
			{ name: "search_docs", ask: false },
			{ name: "send", ask: true },
		],
	}

	it("says its connected apps' tools are loaded by tool search, naming each by its full name", () => {
		const system = botSystem(bot, false, [app])
		assert.include(system, "tool search")
		assert.include(system, "mcp__app_48c3b68c10f8__search_docs")
		assert.include(system, "mcp__app_48c3b68c10f8__send")
		// an empty listing of an app's tools is not a missing tool
		assert.include(system, "empty")
		// the person's instructions still come last
		assert.isTrue(
			botSystem({ ...bot, instructions: "Be kind." }, false, [app]).endsWith("Be kind."),
		)
	})

	it("says nothing of apps for a bot with none", () => {
		assert.notInclude(botSystem(bot), "tool search")
		assert.strictEqual(botSystem(bot, false, []), botSystem(bot))
	})
})

describe("a bot's agent and its connections", () => {
	const BEN = "ben@example.com"
	const SERVER = "https://mcp.example.com/v1"
	const SEARCH = { name: "search", description: "Looks things up", readOnly: true }
	const SEND = { name: "send", description: "Sends a message", readOnly: false }
	const KEY = {
		id: "cred_1",
		auth: { type: "static_secret", scope: { match: "exact", targets: [SERVER] } },
	}
	/** Max, made, with a working connection that has both tools confirmed. */
	const connected = () => connectedWith({})
	const connectedWith = (options: Parameters<typeof setUp>[0]) =>
		Effect.gen(function* () {
			const made = yield* setUp(options)
			yield* made.tend
			yield* made.land
			made.board.connections.start(
				{ id: "c1", owner: MAX, server: SERVER },
				person(ADA, 10),
				"k-start",
			)
			made.board.connections.checked("c1", { attempt: 1, ok: true, tools: [SEARCH, SEND] }, 11)
			const was = made.board.connections.get("c1")?.foundDigest ?? ""
			made.board.connections.confirm("c1", was, ["search", "send"], person(ADA, 12), "k-confirm")
			return made
		})

	it.effect(
		"holds a workspace connection the person's bot takes, with its tools, beside none of the others",
		() =>
			Effect.gen(function* () {
				const { tend, land, apps, creds, board } = yield* connected()
				board.settings.sayWorkspaceVaultId("vlt_workspace")
				// the workspace's own: the same server, working and confirmed, taken by Max
				board.connections.start(
					{ id: "c-ws", owner: "workspace", server: `${SERVER}-ws` },
					person(ADA, 13),
					"k-ws",
				)
				board.connections.checked("c-ws", { attempt: 1, ok: true, tools: [SEARCH] }, 14)
				const was = board.connections.get("c-ws")?.foundDigest ?? ""
				board.connections.confirm("c-ws", was, ["search"], person(ADA, 15), "k-ws-confirm")
				// another of the workspace's, not taken: none of it reaches the agent
				board.connections.start(
					{ id: "c-else", owner: "workspace", server: `${SERVER}-else` },
					person(ADA, 16),
					"k-else",
				)
				board.connections.attach("c-ws", MAX, true, person(ADA, 17), "k-take")
				creds.push(KEY, {
					...KEY,
					id: "cred_2",
					auth: { type: "static_secret", scope: { match: "exact", targets: [`${SERVER}-ws`] } },
				})
				yield* tend
				yield* land
				// its own, and the taken one; the workspace's untaken one is held by no agent
				assert.deepStrictEqual((apps[0]?.connections ?? []).map((held) => held.url).sort(), [
					SERVER,
					`${SERVER}-ws`,
				])
				const taken = (apps[0]?.connections ?? []).find((held) => held.url === `${SERVER}-ws`)
				assert.deepStrictEqual(taken?.tools, [{ name: "search", ask: false }])
				// let go by its person: the agent is told without it
				board.connections.attach("c-ws", MAX, false, person(ADA, 18), "k-let-go")
				yield* tend
				yield* land
				assert.deepStrictEqual(
					apps.at(-1)?.connections.map((held) => held.url),
					[SERVER],
				)
			}),
	)

	it.effect(
		"signs a workspace's two accounts at one address in each as itself, in a bot with none of its own",
		() =>
			Effect.gen(function* () {
				const { tend, land, apps, creds, board, started } = yield* setUp()
				board.settings.sayWorkspaceVaultId("vlt_workspace")
				yield* tend
				yield* land
				const take = (id: string, at: number) => {
					board.connections.start({ id, owner: "workspace", server: SERVER }, person(ADA, at), id)
					board.connections.checked(id, { attempt: 1, ok: true, tools: [SEARCH] }, at)
					const was = board.connections.get(id)?.foundDigest ?? ""
					board.connections.confirm(id, was, ["search"], person(ADA, at), `${id}-ok`)
					board.connections.attach(id, MAX, true, person(ADA, at), `${id}-take`)
					creds.push({
						...KEY,
						id: `cred_${id}`,
						metadata: { kira_connection: id },
						vault: "vlt_workspace",
					})
					return { mcp_server_name: serverNameOf({ id, label: null }), credential_id: `cred_${id}` }
				}
				const signIns = [take("cwork", 13), take("chome", 14)]
				yield* tend
				yield* land
				assert.deepStrictEqual(apps.at(-1)?.signIns, signIns)
				// a conversation begun now is signed in from its first message
				board.hosted.startChat({ id: "chat_00000001", bot: MAX, text: "Hi" }, person(ADA, 20))
				yield* tend
				yield* land
				assert.deepStrictEqual(started[0]?.signIns?.toSorted(byServer), signIns.toSorted(byServer))
				// a new name for an account is a new name for its server, signed in as before
				const work = board.connections.label("cwork", null, "Work", person(ADA, 20), "name")
				yield* tend
				yield* land
				assert.deepStrictEqual(
					apps.at(-1)?.signIns,
					signIns.map((each) =>
						each.credential_id === "cred_cwork"
							? { ...each, mcp_server_name: serverNameOf(work) }
							: each,
					),
				)
				// a teammate's conversation with the same bot is signed in nowhere
				board.people.invite(BEN, person(ADA, 21))
				board.people.join(BEN, "Ben", person(BEN, 22))
				board.hosted.edit(MAX, { shared: true }, person(ADA, 23))
				board.hosted.startChat({ id: "chat_00000002", bot: MAX, text: "Hi" }, person(BEN, 24))
				for (const _ of [1, 2]) {
					yield* tend
					yield* land
				}
				assert.deepStrictEqual(started[1]?.signIns, [])
				assert.isDefined(started[1]?.teammate)
			}),
	)

	for (const [what, take] of [
		[
			"the last connection was disconnected",
			(board: Board) => board.connections.disconnect("c1", person(ADA, 20), "gone"),
		],
		[
			"the last tools were turned off",
			(board: Board) => {
				for (const { name, policy } of board.connections.get("c1")?.tools ?? []) {
					board.connections.setPolicy("c1", name, policy, "off", person(ADA, 20), `off-${name}`)
				}
			},
		],
	] as const) {
		it.effect(`tells the agent it holds none when ${what} just before the server restarted`, () =>
			Effect.gen(function* () {
				const { board, tend, restarted, land, apps, creds } = yield* connected()
				creds.push(KEY)
				yield* tend
				yield* land
				assert.deepStrictEqual(
					apps.at(-1)?.connections.map((held) => held.url),
					[SERVER],
				)
				const before = apps.length
				take(board)
				// the server went before it told the host
				const tendAgain = yield* restarted
				yield* tendAgain
				yield* land
				assert.deepStrictEqual(
					apps.slice(before).map((told) => told?.connections),
					[[]],
				)
				// told once: nothing is left to say, by this server or the next
				yield* tendAgain
				yield* land
				yield* yield* restarted
				yield* land
				assert.strictEqual(apps.length, before + 1)
			}),
		)
	}

	it.effect("gives a person's own account to their bots alone, whoever took it before", () =>
		Effect.gen(function* () {
			const { board } = yield* setUp()
			board.people.invite(BEN, person(ADA, 3))
			board.people.join(BEN, "Ben", person(BEN, 4))
			board.people.setRole(BEN, "admin", person(ADA, 5))
			board.connections.start(
				{ id: "cben", owner: "workspace", server: SERVER, ownAccount: BEN },
				person(BEN, 6),
				"cben",
			)
			assert.throws(
				() => board.connections.attach("cben", MAX, true, person(ADA, 7), "take"),
				"This is Ben's own account",
			)
			assert.deepStrictEqual(board.connections.listForBot(MAX), [])
		}),
	)

	it.effect(
		"holds a working connection only once a key stands for it, with a tool that sends asking first",
		() =>
			Effect.gen(function* () {
				const { board, tend, land, apps, creds } = yield* connected()
				// no key on the host for its address: the connection is left off the agent
				yield* tend
				yield* land
				assert.deepStrictEqual(apps, [])
				creds.push(KEY)
				board.hosted.nudge(MAX, 30)
				yield* tend
				yield* land
				assert.strictEqual(apps.length, 1)
				const [held] = apps[0]?.connections ?? []
				assert.strictEqual(held?.url, SERVER)
				// reading runs; one that sends, posts or deletes waits for a yes
				assert.deepStrictEqual(held?.tools, [
					{ name: "search", ask: false },
					{ name: "send", ask: true },
				])
				assert.strictEqual(apps[0]?.door, DOOR)
				// told once: asked about again, nothing is sent again
				yield* tend
				yield* land
				assert.strictEqual(apps.length, 1)
			}),
	)

	it.effect(
		"tells the connections again to an agent made anew after the host forgot the first",
		() =>
			Effect.gen(function* () {
				let forget = false
				const { board, tend, land, apps, updated, creds } = yield* connectedWith({
					make: madeAnew(),
					update: (agent) => (forget ? Effect.fail(unknown(agent)) : Effect.void),
				})
				creds.push(KEY)
				yield* tend
				yield* land
				// the host lost its agent: it is made again, as new, with none of what the first held
				forget = true
				board.hosted.edit(MAX, { instructions: "Plan my week." }, person(ADA, 20))
				yield* tend
				yield* land
				forget = false
				yield* tend
				yield* land
				assert.strictEqual(board.hosted.onHost(MAX)?.agent, "agent_host_2")
				const heldBy = (agent: string) =>
					updated.flatMap(([each], at) =>
						each === agent ? [apps[at]?.connections.map((one) => one.url) ?? []] : [],
					)
				assert.isTrue(heldBy("agent_host_1").some((urls) => urls.length === 1))
				assert.isTrue(heldBy("agent_host_2").some((urls) => urls.length === 1))
			}),
	)

	it.effect("tells its apps to the agent made anew for a bot whose person left and came back", () =>
		Effect.gen(function* () {
			const { board, tend, land, apps, updated, creds } = yield* connectedWith({
				make: madeAnew(),
			})
			creds.push(KEY)
			yield* tend
			yield* land
			// they left: its agent and vault are let go, and it is made again once they are back
			board.hosted.signInsGone(ADA, 20)
			yield* tend
			yield* land
			yield* tend
			yield* land
			assert.strictEqual(board.hosted.onHost(MAX)?.agent, "agent_host_2")
			assert.deepStrictEqual(
				updated.flatMap(([agent], at) =>
					agent === "agent_host_2" ? [apps[at]?.connections.map((one) => one.url) ?? []] : [],
				),
				[[SERVER]],
			)
		}),
	)

	describe("a server that needs no key", () => {
		const named = (...names: ReadonlyArray<string>): ReadonlyArray<Listed> =>
			names.map((name) => ({
				name,
				description: `${name} words`,
				readOnly: name === "search",
				inputSchema: {},
			}))
		const both = named("search", "send")

		it.effect(
			"is held once the server itself lists a confirmed tool, with no key on the host",
			() =>
				Effect.gen(function* () {
					const asked: Array<string> = []
					const { tend, land, apps } = yield* connectedWith({
						lists: (server) =>
							Effect.sync(() => {
								asked.push(server)
								return both
							}),
					})
					yield* tend
					yield* land
					assert.strictEqual(apps.length, 1)
					const [held] = apps[0]?.connections ?? []
					assert.strictEqual(held?.url, SERVER)
					assert.deepStrictEqual(held?.tools, [
						{ name: "search", ask: false },
						{ name: "send", ask: true },
					])
					assert.deepStrictEqual(asked, [SERVER])
				}),
		)

		it.effect("is left off where the server wants a key, or lists none of what was confirmed", () =>
			Effect.gen(function* () {
				const wants = yield* connectedWith({ lists: () => Effect.undefined })
				yield* wants.tend
				yield* wants.land
				assert.deepStrictEqual(wants.apps, [])
				const other = yield* connectedWith({ lists: () => Effect.succeed(named("something_else")) })
				yield* other.tend
				yield* other.land
				assert.deepStrictEqual(other.apps, [])
			}),
		)

		it.effect(
			"keeps a yes until the connection changes: a server briefly down takes nothing away",
			() =>
				Effect.gen(function* () {
					let up = true
					const asked: Array<string> = []
					const { board, tend, land, apps } = yield* connectedWith({
						lists: (server) =>
							Effect.sync(() => {
								asked.push(server)
								return up ? both : undefined
							}),
					})
					yield* tend
					yield* land
					assert.strictEqual(apps.length, 1)
					// the server is down at the next look, and a policy changes: still held, and not asked again
					up = false
					board.connections.setPolicy("c1", "send", "each", "always", person(ADA, 20), "p1")
					yield* tend
					yield* land
					assert.deepStrictEqual(apps.at(-1)?.connections[0]?.tools, [
						{ name: "search", ask: false },
						{ name: "send", ask: false },
					])
					assert.strictEqual(asked.length, 1)
				}),
		)

		it.effect(
			"stays held when it is down as kira's server restarts, and goes once disconnected",
			() =>
				Effect.gen(function* () {
					let up = true
					const { board, tend, restarted, land, apps } = yield* connectedWith({
						lists: () => Effect.sync(() => (up ? both : undefined)),
					})
					yield* tend
					yield* land
					assert.strictEqual(apps.length, 1)
					up = false
					const tendAgain = yield* restarted
					yield* tendAgain
					yield* land
					assert.deepStrictEqual(
						apps.map((told) => told?.connections.map((held) => held.url)),
						[[SERVER], [SERVER]],
					)
					board.connections.disconnect("c1", person(ADA, 20), "gone")
					yield* yield* restarted
					yield* land
					assert.deepStrictEqual(apps.at(-1)?.connections, [])
				}),
		)

		it.effect("lists its tools by itself when connected, for a person to confirm, none on", () =>
			Effect.gen(function* () {
				const board = makeBoard(memory())
				const made = yield* setUp({ lists: () => Effect.succeed(both) })
				yield* made.tend
				yield* made.land
				made.board.connections.start(
					{ id: "c9", owner: MAX, server: SERVER },
					person(ADA, 10),
					"k-start",
				)
				yield* made.tend
				yield* made.land
				const held = made.board.connections.get("c9")
				assert.deepStrictEqual(
					held?.found.map((tool) => [tool.name, tool.description, tool.readOnly]),
					[
						["search", "search words", true],
						["send", "send words", false],
					],
				)
				assert.deepStrictEqual(held?.tools, [])
				assert.isDefined(board)
			}),
		)

		it.effect("lists those of a server no bot takes yet, and asks none whose key is kept", () =>
			Effect.gen(function* () {
				const asked: Array<string> = []
				const { board, tend, land, creds } = yield* setUp({
					lists: (server) =>
						Effect.sync(() => {
							asked.push(server)
							return both
						}),
				})
				board.settings.sayWorkspaceVaultId("vlt_workspace")
				creds.push({ ...KEY, vault: "vlt_workspace", metadata: { kira_connection: "c_keyed" } })
				for (const [id, server] of [
					["c_open", "https://open.example.com/mcp"],
					["c_keyed", SERVER],
				] as const) {
					board.connections.start({ id, owner: "workspace", server }, person(ADA, 10), id)
				}
				yield* tend
				yield* land
				assert.deepStrictEqual(asked, ["https://open.example.com/mcp"])
				assert.strictEqual(board.connections.get("c_open")?.found.length, 2)
				assert.isNull(board.connections.get("c_keyed")?.foundDigest)
			}),
		)

		it.effect("leaves a server that won't list to a typed name, and a key's to the same", () =>
			Effect.gen(function* () {
				const wont = yield* setUp({ lists: () => Effect.undefined })
				yield* wont.tend
				yield* wont.land
				wont.board.connections.start({ id: "c9", owner: MAX, server: SERVER }, person(ADA, 10), "k")
				yield* wont.tend
				yield* wont.land
				assert.isNull(wont.board.connections.get("c9")?.foundDigest)
				// with a key on the host the agent service is the one to check, and kira lists nothing
				const keyed = yield* setUp({ lists: () => Effect.succeed(both) })
				keyed.creds.push(KEY)
				yield* keyed.tend
				yield* keyed.land
				keyed.board.connections.start(
					{ id: "c9", owner: MAX, server: SERVER },
					person(ADA, 10),
					"k",
				)
				yield* keyed.tend
				yield* keyed.land
				assert.isNull(keyed.board.connections.get("c9")?.foundDigest)
			}),
		)

		it.effect(
			"drops a yes when, asked again after a while, the server wants a key, and says so on its card",
			() =>
				Effect.gen(function* () {
					let answer: "key" | ReadonlyArray<Listed> = both
					const { board, tend, land, apps } = yield* connectedWith({
						lists: () => Effect.sync(() => answer),
					})
					yield* tend
					yield* land
					assert.strictEqual(apps.length, 1)
					// well within the time: not asked again, and still held
					answer = "key"
					yield* TestClock.adjust("5 minutes")
					yield* tend
					yield* land
					assert.strictEqual(board.connections.get("c1")?.state, "working")
					// after it: the server asks for a key, so it is not held on an old yes, and the card says why
					yield* TestClock.adjust("6 minutes")
					yield* tend
					yield* land
					assert.strictEqual(board.connections.get("c1")?.state, "broken")
					assert.include(board.connections.get("c1")?.why ?? "", "may need a key now")
					assert.deepStrictEqual(apps.at(-1)?.connections, [])
				}),
		)

		it.effect(
			"asks at most three servers at once, and not again for ten minutes one that did not answer",
			() =>
				Effect.gen(function* () {
					let inFlight = 0
					let most = 0
					const asked: Array<string> = []
					const { board, tend, land } = yield* setUp({
						lists: (server) =>
							Effect.gen(function* () {
								asked.push(server)
								inFlight += 1
								most = Math.max(most, inFlight)
								yield* Effect.sleep("1 second")
								inFlight -= 1
								return undefined
							}),
					})
					yield* tend
					yield* land
					for (let index = 0; index < 6; index += 1) {
						board.connections.start(
							{ id: `c${index}`, owner: MAX, server: `https://s${index}.example.com/mcp` },
							person(ADA, 10 + index),
							`k${index}`,
						)
					}
					yield* tend
					const first = yield* Effect.forkChild(land)
					yield* TestClock.adjust("10 seconds")
					yield* Fiber.join(first)
					assert.strictEqual(asked.length, 6)
					assert.isAtMost(most, 3)
					// nobody answered: not asked again soon, then asked again
					yield* TestClock.adjust("2 minutes")
					yield* tend
					const second = yield* Effect.forkChild(land)
					yield* TestClock.adjust("10 seconds")
					yield* Fiber.join(second)
					assert.strictEqual(asked.length, 6)
					yield* TestClock.adjust("10 minutes")
					yield* tend
					const third = yield* Effect.forkChild(land)
					yield* TestClock.adjust("10 seconds")
					yield* Fiber.join(third)
					assert.strictEqual(asked.length, 12)
				}),
		)

		it.effect(
			"breaks a working connection whose key is gone and whose server asks for one, with why",
			() =>
				Effect.gen(function* () {
					const { board, tend, land, apps, creds } = yield* connectedWith({
						lists: () => Effect.succeed("key"),
					})
					creds.push(KEY)
					yield* tend
					yield* land
					assert.strictEqual(apps.length, 1)
					assert.strictEqual(board.connections.get("c1")?.state, "working")
					// the key is taken away on the host: the server wants one, so the card does not say Working
					creds.length = 0
					// the vault is read afresh once its answer is a minute old
					yield* TestClock.adjust("2 minutes")
					board.connections.setPolicy("c1", "send", "each", "always", person(ADA, 20), "p1")
					yield* tend
					yield* land
					assert.strictEqual(board.connections.get("c1")?.state, "broken")
					assert.include(board.connections.get("c1")?.why ?? "", "key")
					assert.deepStrictEqual(apps.at(-1)?.connections, [])
				}),
		)

		it.effect(
			"breaks a server being checked that answered with a refusal, saying what it answered",
			() =>
				Effect.gen(function* () {
					const { board, tend, land } = yield* setUp({
						lists: () => Effect.succeed({ refused: 502 }),
					})
					yield* tend
					yield* land
					board.connections.start({ id: "c9", owner: MAX, server: SERVER }, person(ADA, 10), "k")
					yield* tend
					yield* land
					const held = board.connections.get("c9")
					assert.strictEqual(held?.state, "broken")
					assert.include(held?.why ?? "", "answered 502")
					assert.notInclude(held?.why ?? "", "took too long")
				}),
		)

		it.effect("leaves a working connection as it is when its server could not be reached", () =>
			Effect.gen(function* () {
				const { board, tend, land } = yield* connectedWith({ lists: () => Effect.undefined })
				yield* tend
				yield* land
				assert.strictEqual(board.connections.get("c1")?.state, "working")
			}),
		)

		it.effect(
			"lets a conversation begun before be told of the tools once they are pushed to the agent",
			() =>
				Effect.gen(function* () {
					const { board, tend, land, creds } = yield* connected()
					board.hosted.startChat({ id: "chat_00000077", bot: MAX, text: "Hi" }, person(ADA, 15))
					board.hosted.attach("chat_00000077", "sesn_77", 16)
					assert.isNull(board.hosted.toolsToTell("chat_00000077"))
					creds.push(KEY)
					yield* tend
					yield* land
					const told = board.hosted.toolsToTell("chat_00000077") ?? []
					assert.strictEqual(told.length, 2)
					assert.isTrue(told.every((name) => name.startsWith("mcp__app_")))
				}),
		)

		it.effect("is held on its key once one stands, and not asked of the server then", () =>
			Effect.gen(function* () {
				const asked: Array<string> = []
				const { tend, land, apps, creds } = yield* connectedWith({
					lists: (server) =>
						Effect.sync(() => {
							asked.push(server)
							return undefined
						}),
				})
				creds.push(KEY)
				yield* tend
				yield* land
				assert.strictEqual(apps.length, 1)
				assert.deepStrictEqual(asked, [])
			}),
		)
	})

	it.effect(
		"follows a tool's policy, drops the connection when it breaks, and tells the agent of both",
		() =>
			Effect.gen(function* () {
				const { board, tend, land, apps, creds } = yield* connected()
				creds.push(KEY)
				yield* tend
				yield* land
				// a person lets the sending tool run without asking, and turns the other off
				board.connections.setPolicy("c1", "send", "each", "always", person(ADA, 20), "p1")
				board.connections.setPolicy("c1", "search", "ask", "off", person(ADA, 21), "p2")
				yield* tend
				yield* land
				assert.deepStrictEqual(apps.at(-1)?.connections[0]?.tools, [{ name: "send", ask: false }])
				// broken, it is no longer on the agent
				board.connections.broke("c1", "The sign-in lapsed.", 30)
				yield* tend
				yield* land
				assert.deepStrictEqual(apps.at(-1)?.connections, [])
				assert.strictEqual(apps.length, 3)
			}),
	)

	it.effect(
		"told it is careful, asks before its apps' tools too, before any chat starts on it",
		() =>
			Effect.gen(function* () {
				const { board, tend, land, updated, apps, creds } = yield* connected()
				creds.push(KEY)
				yield* tend
				yield* land
				board.connections.setPolicy("c1", "send", "each", "always", person(ADA, 20), "p1")
				yield* tend
				yield* land
				board.hosted.edit(MAX, { mode: "careful" }, person(ADA, 22))
				assert.strictEqual(board.hosted.get(MAX)?.behind, true)
				yield* tend
				yield* land
				assert.strictEqual(updated.at(-1)?.[1].mode, "careful")
				assert.deepStrictEqual(apps.at(-1)?.connections[0]?.tools, [
					{ name: "search", ask: true },
					{ name: "send", ask: false },
				])
				assert.strictEqual(board.hosted.get(MAX)?.behind, false)
			}),
	)

	it.effect(
		"starts a teammate's chat on the door alone, and the owner's on the agent as it is",
		() =>
			Effect.gen(function* () {
				const BEN = "ben@example.com"
				const { board, started, tend, land, creds } = yield* connected()
				creds.push(KEY)
				board.people.invite(BEN, person(ADA, 4))
				board.people.join(BEN, "Ben", person(BEN, 4))
				board.hosted.edit(
					MAX,
					{ shared: true, tools: [{ tool: "browser", on: false }] },
					person(ADA, 5),
				)
				board.hosted.startChat({ id: "chat_00000001", bot: MAX, text: "Hi" }, person(ADA, 30))
				board.hosted.startChat({ id: "chat_00000002", bot: MAX, text: "Hello" }, person(BEN, 31))
				board.hosted.keyMade(MAX, BEN, { vault: "vlt_ben", keyDigest: "digest_ben" })
				yield* tend
				yield* land
				yield* tend
				yield* land
				const byId = (id: string) => started.find((each) => each.kiraId === id)
				assert.isUndefined(byId("chat_00000001")?.teammate)
				const { system, ...alone } = byId("chat_00000002")?.teammate ?? {}
				assert.deepStrictEqual(alone, {
					door: DOOR,
					mode: "free",
					toolsOff: ["browser"],
					pagesHeld: false,
				})
				// and told whose conversation it is, not that it is its owner's own bot
				assert.include(system ?? "", "Here you act for Ben, not for Ada")
				assert.strictEqual(byId("chat_00000002")?.vault, "vlt_ben")
			}),
	)
})
