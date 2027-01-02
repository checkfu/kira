import type { KeptOnHost } from "@kira/board/HostedBots"
import { makeBoard } from "@kira/board/Board"
import { BotLibrary } from "@kira/board/BotLibrary"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import { LEFT_OVER, monthOf } from "@kira/board/BotBudgets"
import { serverNameOf } from "@kira/board/Connections"
import { FORM_TOOL, serverFormOf } from "@kira/board/ServerForms"
import { waitingName } from "@kira/board/CodeWaiting"
import { person } from "@kira/board/Values"
import * as Clock from "effect/Clock"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { makeBotFeedGate } from "../src/BotFeedGate.ts"
import { FILE_BYTES_MOST, FILE_NAME_HEADER, fileNameOf, makeBotRoutes } from "../src/BotRoutes.ts"
import type { Checkfu } from "../src/BotRoutes.ts"
import { feedKinds, makeFeedRoutes } from "../src/FeedRoutes.ts"
import { answeredBy, builtOf, withFeeds } from "./Calls.ts"
import { sendNext } from "../src/CodeWaitingSend.ts"
import { HeldCalls } from "@kira/wire/BotApi"
import { SAID_PICTURE_MOST, SAID_PICTURES_MOST } from "@kira/wire/Machine"
import { QUESTION_SKIPPED } from "@kira/board/CodeFeed"
import type { CodeFeedItem } from "@kira/board/CodeFeed"
import type { SentWith } from "@kira/board/SentWith"
import type { TurnCost } from "@kira/board/Costs"
import { SETTLED_AFTER } from "../src/SessionCosts.ts"
import { CheckfuError } from "../src/Checkfu.ts"
import type { HostAsk, Picture, SavedOutputs } from "../src/Checkfu.ts"

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const MAX = `agent_${"a".repeat(32)}`
const CHAT = "chat_00000001"
const PATH = `/api/bots/chats/${CHAT}/messages`
/** A one-pixel PNG, in base64. */
const DOT =
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYPgPAAEDAQAIicLsAAAAAElFTkSuQmCC"

/** Ada's bot Max with a chat whose run started, Ben a member too, and a host that keeps what it was sent. */
const setUp = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BEN, person(ADA, 1))
	board.people.join(BEN, "Ben", person(BEN, 1))
	board.hosted.make(
		{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
		person(ADA, 2),
		"https://door",
	)
	board.hosted.made(MAX, { agent: "agent_host_1", vault: "vlt_1", keyDigest: "d1" }, 3)
	board.hosted.startChat({ id: CHAT, bot: MAX, text: "Hi" }, person(ADA, 4))
	board.hosted.attach(CHAT, "sesn_1", 5)
	const sent: Array<{
		run: string
		text: string
		pictures: ReadonlyArray<Picture>
		once?: string | undefined
		mode?: "steer" | "queue" | undefined
		with?: SentWith | undefined
	}> = []
	const attached: Array<{ run: string | null; name: string; type: string; size: number }> = []
	/** What the host says the chat's bot left for its person, and those files' bytes. */
	const left = [{ id: "file_out1", name: "sorted report.csv", size: 12 }]
	/** the calls the host holds the run on, by id; and the answers it was given */
	const held: Array<Omit<HostAsk, "input">> = [
		{ id: "evt_handoff", tool: "request_browser_handoff" },
	]
	/** what a chat's feed tells, and what the host says its turns cost */
	const feed: Array<CodeFeedItem> = []
	const costs: Array<TurnCost> = []
	const confirmed: Array<{
		readonly run: string
		readonly ask: string
		readonly allow: boolean
		readonly why: string | null
		readonly corrected?: Schema.JsonObject
	}> = []
	const questions: Array<{ readonly run: string; readonly ask: string; readonly answer: string }> =
		[]
	/** what each run's turns saved, by the run and the page asked for: one not here can't be read */
	const history = new Map<
		string,
		{ readonly data: Array<SavedOutputs>; readonly next_page: string | null }
	>([["sesn_1", { data: [], next_page: null }]])
	/** what the host was asked of its saved files: the run, and what of it */
	const savedAsked: Array<string> = []
	/** the runs the host was asked to stop, and those it won't */
	const stopped: Array<string> = []
	const cantStop = new Set<string>()
	/** the runs the host has forgotten: it answers nothing of them */
	const forgotten = new Set<string>()
	/** the runs the host stopped at its own limit */
	const capped = new Set<string>()
	const lookup = new Map<string, CheckfuError>()
	const duringLookup: Array<() => void> = []
	const unknownRun = (run: string) =>
		new CheckfuError({
			status: 404,
			message: `Session ${run} not found.`,
			note: { type: "not_found_error" },
		})
	const savedToKeep = new Map<string, ReadonlyArray<KeptOnHost>>()
	const deleted: Array<string> = []
	/** what the host keeps in each folder of a bot's files */
	const folders = new Map<
		string,
		ReadonlyArray<{ id: string; path: string; size: number; at: number; content: string }>
	>()
	const checkfu: Checkfu = {
		workspaceFolder: (run, path) =>
			Effect.sync(() => {
				savedAsked.push(`${run} folder ${path}`)
				return path === "/"
					? Option.some({
							data: [
								{ type: "file" as const, name: "notes.md", path: "/notes.md", size: 5 },
								{ type: "file" as const, name: ".env", path: "/.env", size: 9 },
							],
							next_page: null,
						})
					: Option.none()
			}),
		workspaceFile: (run, path) =>
			Effect.sync(() => {
				savedAsked.push(`${run} file ${path}`)
				return Option.some({ encoding: "utf8" as const, content: "hello" })
			}),
		workspaceSearch: (run, query) =>
			Effect.suspend(() => {
				savedAsked.push(`${run} search ${query}`)
				return query === "down"
					? Effect.fail(new CheckfuError({ status: 503, message: "starting up" }))
					: Effect.succeed({
							matches: [{ path: "/notes.md", line: 1, text: "hello" }],
							truncated: false,
						})
			}),
		used: () => Effect.succeed(0),
		turnCosts: () => Effect.succeed(costs),
		outputs: (run) =>
			Effect.suspend(() =>
				forgotten.has(run) ? Effect.fail(unknownRun(run)) : Effect.succeed(left),
			),
		outputHistory: (run, page) =>
			Effect.suspend(() => {
				const saves = history.get(`${run}${page === null ? "" : `@${page}`}`)
				return forgotten.has(run)
					? Effect.fail(new CheckfuError({ status: 404, message: `Session ${run} not found.` }))
					: saves === undefined
						? Effect.fail(new CheckfuError({ status: 503, message: "starting up" }))
						: Effect.succeed(saves)
			}),
		keptOutputs: (run) => Effect.succeed(savedToKeep.get(run) ?? []),
		dropFile: (file) => Effect.sync(() => void deleted.push(file)),
		keptFiles: (folder) =>
			Effect.suspend(() =>
				forgotten.has(folder)
					? Effect.fail(
							new CheckfuError({
								status: 404,
								message: `Memory store ${folder} not found.`,
								note: { type: "not_found_error" },
							}),
						)
					: Effect.succeed((folders.get(folder) ?? []).map(({ content: _, ...file }) => file)),
			),
		keptFile: (folder, file) =>
			Effect.suspend(() => {
				const found = folders.get(folder)?.find((each) => each.id === file)
				return found === undefined
					? Effect.fail(
							new CheckfuError({
								status: 404,
								message: `Memory ${file} not found.`,
								note: { type: "not_found_error" },
							}),
						)
					: Effect.succeed({ path: found.path, content: found.content })
			}),
		dropKept: (folder, file) =>
			Effect.sync(() => {
				folders.set(
					folder,
					(folders.get(folder) ?? []).filter((each) => each.id !== file),
				)
			}),
		fileBytes: (file) => Effect.succeed(Stream.make(new TextEncoder().encode(`bytes of ${file}`))),
		attach: (run, file, folder) =>
			Effect.sync(() => {
				attached.push({ run, name: file.name, type: file.type, size: file.bytes.length })
				return {
					file: `file_${attached.length}`,
					mount: `${folder}/${file.name}`,
					path: `/mnt/session/uploads/${folder}/${file.name}`,
				}
			}),
		follow: (run) =>
			forgotten.has(run) ? Stream.fail(unknownRun(run)) : Stream.fromIterable(feed),
		attachedFile: (run, path) =>
			Effect.succeed(
				run === "sesn_1" && path.startsWith("/mnt/session/uploads/a/")
					? Option.some("file_sent1")
					: Option.none(),
			),
		message: (run, text, pictures = [], once, mode, withIt) =>
			Effect.suspend(() => {
				if (forgotten.has(run)) {
					return Effect.fail(unknownRun(run))
				}
				sent.push({
					run,
					text,
					pictures,
					...(once === undefined ? {} : { once }),
					...(mode === undefined ? {} : { mode }),
					...(withIt === undefined ? {} : { with: withIt }),
				})
				return Effect.succeed("asked" as const)
			}),
		interrupt: (run) =>
			Effect.suspend(() => {
				stopped.push(run)
				return cantStop.has(run)
					? Effect.fail(new CheckfuError({ status: 503, message: "starting up" }))
					: Effect.void
			}),
		liveView: (run) =>
			Effect.succeed({ url: `https://live.example/${run}`, expiresAt: "2026-12-13T00:00:00Z" }),
		// the host holds the run for one yes: the bot's request to have its browser taken over
		asks: (run) => {
			duringLookup.shift()?.()
			const failure = lookup.get(run)
			if (failure !== undefined) {
				return Effect.fail(failure)
			}
			return forgotten.has(run)
				? Effect.fail(unknownRun(run))
				: Effect.succeed(held.map((each) => ({ ...each, input: "{}" })))
		},
		latest: (run) =>
			forgotten.has(run)
				? Effect.fail(unknownRun(run))
				: Effect.succeed({
						turn: "ready",
						said: null,
						asks: false,
						stopped: capped.has(run) ? "retries_exhausted" : "end_turn",
					}),
		answerQuestion: (run, ask, answer) =>
			Effect.sync(() => {
				questions.push({ run, ask, answer })
				held.splice(
					held.findIndex((each) => each.id === ask),
					1,
				)
			}),
		confirm: (run, ask, allow, why, corrected) =>
			Effect.sync(() => {
				confirmed.push({
					run,
					ask,
					allow,
					why,
					...(corrected === undefined ? {} : { corrected }),
				})
				held.splice(
					held.findIndex((each) => each.id === ask),
					1,
				)
			}),
	}
	/** a chat's feed is the Worker's: the workspace is asked at its gate, and told what it keeps */
	const routes = withFeeds(
		builtOf(makeBotRoutes(board, checkfu)),
		makeFeedRoutes(
			feedKinds(
				{
					opening: () => Effect.die("no session's feed is followed here"),
					saw: () => Effect.die("no session's feed is followed here"),
					gone: () => Effect.void,
				},
				makeBotFeedGate(board, checkfu, Effect.void),
			),
			{ follow: checkfu.follow },
		),
	)
	/** The status a route answers a caller with, and what it said. */
	const answer = (who: string, path: string, body: unknown) =>
		Effect.flatMap(
			answeredBy(
				routes,
				new Request(`http://kira${path}`, {
					method: "POST",
					headers: { [ACTOR_HEADER]: who },
					body: JSON.stringify(body),
				}),
			),
			Option.match({
				onNone: () => Effect.succeed({ status: 0, body: "" }),
				onSome: (response) =>
					Effect.promise(async () => ({
						status: response.status,
						body: await HttpServerResponse.toWeb(response).text(),
					})),
			}),
		)
	const ask = (who: string, body: unknown) =>
		Effect.map(
			answeredBy(
				routes,
				new Request(`http://kira${PATH}`, {
					method: "POST",
					headers: { [ACTOR_HEADER]: who },
					body: JSON.stringify(body),
				}),
			),
			Option.match({ onNone: () => Effect.succeed(0), onSome: (response) => response.status }),
		)
	/** What a GET of a chat's path answers a caller: its status, and its body as JSON. */
	const read = (who: string, path: string) =>
		Effect.flatMap(
			answeredBy(routes, new Request(`http://kira${path}`, { headers: { [ACTOR_HEADER]: who } })),
			Option.match({
				onNone: () => Effect.succeed({ status: 0, body: null }),
				onSome: (response) =>
					Effect.promise(() => HttpServerResponse.toWeb(response).text()).pipe(
						Effect.flatMap(Schema.decodeEffect(Schema.fromJsonString(Schema.Json))),
						Effect.map((body) => ({ status: response.status, body })),
					),
			}),
		)
	return {
		board,
		sent,
		attached,
		routes,
		ask,
		answer,
		confirmed,
		questions,
		held,
		read,
		savedAsked,
		folders,
		savedToKeep,
		deleted,
		history,
		stopped,
		cantStop,
		capped,
		forgotten,
		lookup,
		duringLookup,
		feed,
		costs,
	}
}

/** How a page from before a bot had a limit reads what waits: kept as it was, never brought up to date. */
const WaitingBeforeLimits = Schema.fromJsonString(
	Schema.Struct({
		waiting: Schema.Array(
			Schema.Struct({
				id: Schema.String,
				text: Schema.String,
				at: Schema.Int,
				state: Schema.Literals(["Waiting", "Offline", "Sending"]),
				sendingAt: Schema.NullOr(Schema.Int),
				note: Schema.optionalKey(Schema.String),
			}),
		),
	}),
)

describe("what a chat's turn cost", () => {
	it.effect("is kept when its feed says the turn ended, and the bot's budget is to be read", () =>
		Effect.gen(function* () {
			const { board, routes, feed, costs } = setUp()
			board.botBudgets.kept(
				{ bot: MAX, agent: "agent_host_1" },
				{ budget: "bdg_1", limit: 5_000_000, spent: 0 },
				6,
			)
			const now = "1970-01-01T00:00:00.000Z"
			const event = (seq: number, type: string, text: string) => ({
				_tag: "Event" as const,
				event: {
					seq,
					id: `evt_${seq}`,
					type,
					at: now,
					text,
					tool: null,
					toolId: null,
					kind: null,
					isError: false,
					tokens: 0,
				},
			})
			feed.push(event(1, "session.status_running", ""), event(2, "session.status_idle", "end_turn"))
			costs.push({ turn: 1, micros: 120_000, unpriced: 1, at: 7 })
			const path = `/api/bots/chats/${CHAT}/feed`
			const response = Option.getOrThrow(
				yield* answeredBy(
					routes,
					new Request(`http://kira${path}`, { headers: { [ACTOR_HEADER]: ADA } }),
				),
			)
			// its body is read by the test's clock too
			const context = yield* Effect.context<never>()
			yield* Effect.promise(() => HttpServerResponse.toWeb(response, { context }).text())
			assert.deepStrictEqual(board.costs.of(CHAT), { _tag: "AtLeast", micros: 120_000 })
			assert.strictEqual(board.botBudgets.nextLook(), SETTLED_AFTER)
		}),
	)

	// SEEN: a bot stopped at its limit no longer said it needed its person once its chat was opened again
	it.effect("still waits when a page that opens hears its last turn again", () =>
		Effect.gen(function* () {
			const { board, routes, feed } = setUp()
			const event = (seq: number, type: string, text: string) => ({
				_tag: "Event" as const,
				event: {
					seq,
					id: `evt_${seq}`,
					type,
					at: "1970-01-01T00:00:00.000Z",
					text,
					tool: null,
					toolId: null,
					kind: null,
					isError: false,
					tokens: 0,
				},
			})
			board.hosted.stood(CHAT, "waiting", 20)
			feed.push(
				event(1, "session.status_running", ""),
				event(2, "session.status_idle", "retries_exhausted"),
			)
			const response = Option.getOrThrow(
				yield* answeredBy(
					routes,
					new Request(`http://kira/api/bots/chats/${CHAT}/feed`, {
						headers: { [ACTOR_HEADER]: ADA },
					}),
				),
			)
			const context = yield* Effect.context<never>()
			yield* Effect.promise(() => HttpServerResponse.toWeb(response, { context }).text())
			assert.strictEqual(board.hosted.chat(CHAT)?.standing, "waiting")
		}),
	)

	it.effect("is a chat's person's alone to follow, and signed-out callers are told so", () =>
		Effect.gen(function* () {
			const { routes } = setUp()
			const status = (headers: Record<string, string>) =>
				Effect.map(
					answeredBy(routes, new Request(`http://kira/api/bots/chats/${CHAT}/feed`, { headers })),
					Option.match({ onNone: () => 0, onSome: (response) => response.status }),
				)
			assert.strictEqual(yield* status({ [ACTOR_HEADER]: BEN }), 404)
			assert.strictEqual(yield* status({}), 401)
			assert.strictEqual(yield* status({ [ACTOR_HEADER]: ADA }), 200)
		}),
	)
})

describe("what a chat's computer saved", () => {
	const saved = (chat: string) => `/api/bots/chats/${chat}/saved`

	it.effect("is its person's to list, read and search, and never a secret by its name", () =>
		Effect.gen(function* () {
			const { read, savedAsked } = setUp()
			assert.deepStrictEqual(yield* read(ADA, saved(CHAT)), {
				status: 200,
				body: {
					entries: [{ kind: "file", name: "notes.md", path: "/notes.md", size: 5 }],
					next: null,
					hidden: 1,
					saved: true,
				},
			})
			assert.deepStrictEqual(yield* read(ADA, `${saved(CHAT)}/content?path=/notes.md`), {
				status: 200,
				body: { _tag: "Text", path: "/notes.md", size: 5, text: "hello" },
			})
			assert.deepStrictEqual(yield* read(ADA, `${saved(CHAT)}/content?path=/.env`), {
				status: 200,
				body: { _tag: "Hidden", path: "/.env" },
			})
			assert.deepStrictEqual(yield* read(ADA, `${saved(CHAT)}/search?query=hel`), {
				status: 200,
				body: { matches: [{ path: "/notes.md", line: 1, text: "hello" }], truncated: false },
			})
			assert.deepStrictEqual(savedAsked, [
				"sesn_1 folder /",
				"sesn_1 file /notes.md",
				"sesn_1 search hel",
			])
			// one the host can't give is a failure, not a search that found nothing
			assert.deepStrictEqual(yield* read(ADA, `${saved(CHAT)}/search?query=down`), {
				status: 502,
				// a declared call names the refusal beside its words
				body: { _tag: "CodeHostFailed", error: "The agent service answered: starting up" },
			})
		}),
	)

	it.effect("is nobody else's, a shared bot's included: each person reads their own chat's", () =>
		Effect.gen(function* () {
			const { board, read, savedAsked } = setUp()
			board.hosted.edit(MAX, { shared: true }, person(ADA, 6))
			const THEIRS = "chat_00000002"
			board.hosted.startChat({ id: THEIRS, bot: MAX, text: "Hi" }, person(BEN, 7))
			board.hosted.attach(THEIRS, "sesn_2", 8)
			for (const path of ["", "/content?path=/notes.md", "/search?query=hel"]) {
				assert.strictEqual((yield* read(BEN, `${saved(CHAT)}${path}`)).status, 404, path)
				// nor does the bot's own person read a teammate's
				assert.strictEqual((yield* read(ADA, `${saved(THEIRS)}${path}`)).status, 404, path)
			}
			assert.deepStrictEqual(savedAsked, [])
			assert.strictEqual((yield* read(BEN, saved(THEIRS))).status, 200)
			assert.deepStrictEqual(savedAsked, ["sesn_2 folder /"])
		}),
	)
})

describe("the files a bot keeps", () => {
	const KEPT = `/api/bots/${MAX}/kept`
	it.effect(
		"are read, downloaded and deleted by the person they are kept for, and no one else",
		() =>
			Effect.gen(function* () {
				const { board, routes, read, folders, savedToKeep, deleted, forgotten } = setUp()
				const calling = (who: string, method: string, path: string) =>
					Effect.flatMap(
						answeredBy(
							routes,
							new Request(`http://kira${path}`, { method, headers: { [ACTOR_HEADER]: who } }),
						),
						Option.match({
							onNone: () => Effect.die("no such route"),
							onSome: (response) => {
								const web = HttpServerResponse.toWeb(response)
								return Effect.promise(async () => ({
									status: web.status,
									named: web.headers.get("content-disposition"),
									body: await web.text(),
								}))
							},
						}),
					)
				assert.deepStrictEqual((yield* read(ADA, KEPT)).body, { made: false, files: [] })
				board.hosted.folderMade(MAX, ADA, "memstore_ada", 5)
				board.hosted.folderMade(MAX, BEN, "memstore_ben", 5)
				folders.set("memstore_ada", [
					{ id: "mem_1", path: "tools/sum.py", size: 8, at: 9, content: "print(1)" },
				])
				assert.deepStrictEqual((yield* read(ADA, KEPT)).body, {
					made: true,
					files: [{ id: "mem_1", path: "tools/sum.py", size: 8, at: 9 }],
				})
				assert.deepStrictEqual((yield* read(BEN, KEPT)).body, { made: true, files: [] })
				// one that is not text, saved in a conversation: listed, downloaded and deleted beside it
				savedToKeep.set("sesn_1", [{ path: "budget.xlsx", file: "file_9", size: 4, at: 12 }])
				assert.deepStrictEqual((yield* read(ADA, KEPT)).body, {
					made: true,
					files: [
						{ id: "file_9", path: "budget.xlsx", size: 4, at: 12 },
						{ id: "mem_1", path: "tools/sum.py", size: 8, at: 9 },
					],
				})
				assert.strictEqual((yield* calling(BEN, "GET", `${KEPT}/file_9`)).status, 404)
				assert.strictEqual((yield* calling(ADA, "GET", `${KEPT}/file_9`)).body, "bytes of file_9")
				assert.strictEqual((yield* calling(ADA, "DELETE", `${KEPT}/file_9`)).status, 204)
				assert.deepStrictEqual(deleted, ["file_9"])
				assert.deepStrictEqual(board.hosted.keptOf(MAX, ADA), [])
				const got = yield* calling(ADA, "GET", `${KEPT}/mem_1`)
				assert.deepStrictEqual(got, {
					status: 200,
					named: "attachment; filename*=UTF-8''sum.py",
					body: "print(1)",
				})
				assert.strictEqual((yield* calling(BEN, "GET", `${KEPT}/mem_1`)).status, 404)
				yield* calling(BEN, "DELETE", `${KEPT}/mem_1`)
				assert.strictEqual(folders.get("memstore_ada")?.length, 1)
				assert.strictEqual((yield* calling(ADA, "DELETE", `${KEPT}/mem_1`)).status, 204)
				assert.strictEqual(folders.get("memstore_ada")?.length, 0)
				// the agent service was replaced: it is said as that, on every read until a conversation
				// has another folder made
				forgotten.add("memstore_ada")
				for (const _ of [1, 2]) {
					const { status, body } = yield* read(ADA, KEPT)
					assert.strictEqual(status, 200)
					assert.deepStrictEqual(body, { made: true, lost: true, files: [] })
				}
				assert.deepStrictEqual((yield* read(BEN, KEPT)).body, { made: true, files: [] })
			}),
	)
})

describe("a bot's library", () => {
	const library = (chat: string) => `/api/bots/chats/${chat}/library`
	const file = (id: string, name: string, hash = id) => ({ id, name, size: 3, hash })
	const save = (turn: number, at: number, files: SavedOutputs["files"]): SavedOutputs => ({
		turn,
		at,
		reason: null,
		files,
		skipped: [],
	})

	it.effect(
		"lists each file once over its person's chats with it, newest first, and says what is missing",
		() =>
			Effect.gen(function* () {
				const { board, read, history } = setUp()
				for (const [id, run] of [
					["chat_00000002", "sesn_2"],
					["chat_00000003", "sesn_down"],
				] as const) {
					board.hosted.startChat({ id, bot: MAX, text: `About ${run}` }, person(ADA, 10))
					board.hosted.attach(id, run, 11)
				}
				history.set("sesn_1", {
					data: [
						save(3, 300, [file("file_c", "report.csv"), file("file_b2", "notes.txt", "same")]),
					],
					next_page: "3",
				})
				history.set("sesn_1@3", {
					data: [
						{ ...save(2, 200, []), reason: "The sandbox had stopped." },
						{
							...save(1, 100, [file("file_b1", "notes.txt", "same")]),
							skipped: [{ path: "film.mov", reason: "Too large." }],
						},
					],
					next_page: null,
				})
				history.set("sesn_2", {
					data: [save(1, 250, [file("file_d", "plan.md")])],
					next_page: null,
				})
				const { status, body } = yield* read(ADA, library(CHAT))
				assert.strictEqual(status, 200)
				const got = yield* Schema.decodeUnknownEffect(BotLibrary)(body)
				assert.deepStrictEqual(
					got.files.map((one) => [one.name, one.id, one.chat, one.turn]),
					[
						["report.csv", "file_c", CHAT, 3],
						["plan.md", "file_d", "chat_00000002", 1],
						// saved again unchanged: once, from the run that first saved it
						["notes.txt", "file_b1", CHAT, 1],
					],
				)
				assert.deepStrictEqual(
					got.skipped.map((one) => [one.path, one.reason, one.turn]),
					[
						[null, "The sandbox had stopped.", 2],
						["film.mov", "Too large.", 1],
					],
				)
				assert.deepStrictEqual(
					got.unread.map((one) => [one.chat, one.why]),
					[["chat_00000003", "starting up"]],
				)
				assert.strictEqual(got.next, null)

				// the same over all their bots, or one: and nobody else's
				const every = yield* Schema.decodeUnknownEffect(BotLibrary)(
					(yield* read(ADA, "/api/bots/library")).body,
				)
				assert.deepStrictEqual(
					every.files.map((one) => [one.id, one.bot]),
					got.files.map((one) => [one.id, MAX]),
				)
				const none = { files: [], skipped: [], unread: [], gone: 0, next: null }
				assert.deepStrictEqual((yield* read(ADA, "/api/bots/library?bot=agent_none")).body, none)
				assert.deepStrictEqual((yield* read(BEN, "/api/bots/library")).body, none)
				assert.strictEqual((yield* read(ADA, "/api/bots/library?from=-1")).status, 400)
			}),
	)

	it.effect(
		"counts the conversations the agent service no longer has, with no word of its own",
		() =>
			Effect.gen(function* () {
				const { board, read, history, forgotten } = setUp()
				board.hosted.startChat({ id: "chat_00000002", bot: MAX, text: "Hi" }, person(ADA, 10))
				board.hosted.attach("chat_00000002", "sesn_2", 11)
				history.set("sesn_2", {
					data: [save(1, 250, [file("file_d", "plan.md")])],
					next_page: null,
				})
				forgotten.add("sesn_1")
				const got = yield* Schema.decodeUnknownEffect(BotLibrary)(
					(yield* read(ADA, "/api/bots/library")).body,
				)
				assert.deepStrictEqual([got.gone, got.unread, got.files.length], [1, [], 1])
			}),
	)

	it.effect("is its person's alone, and so is each file, though an earlier run saved it", () =>
		Effect.gen(function* () {
			const { board, read, history, routes } = setUp()
			board.hosted.edit(MAX, { shared: true }, person(ADA, 6))
			const THEIRS = "chat_00000002"
			board.hosted.startChat({ id: THEIRS, bot: MAX, text: "Hi" }, person(BEN, 7))
			board.hosted.attach(THEIRS, "sesn_2", 8)
			history.set("sesn_1", {
				data: [save(1, 100, [file("file_old", "old.txt")])],
				next_page: null,
			})
			history.set("sesn_2", { data: [], next_page: null })
			assert.strictEqual((yield* read(BEN, library(CHAT))).status, 404)
			const theirs = yield* read(BEN, library(THEIRS))
			const none = yield* Schema.decodeUnknownEffect(BotLibrary)(theirs.body)
			assert.deepStrictEqual(none.files, [])
			const status = (who: string, path: string) =>
				Effect.map(
					answeredBy(
						routes,
						new Request(`http://kira${path}`, { headers: { [ACTOR_HEADER]: who } }),
					),
					Option.match({ onNone: () => Effect.succeed(0), onSome: (response) => response.status }),
				)
			const at = (chat: string) => `/api/bots/chats/${chat}/files/file_old`
			assert.strictEqual(yield* status(ADA, at(CHAT)), 200)
			assert.strictEqual(yield* status(BEN, at(CHAT)), 404)
			// another chat's file is not reached through one's own
			assert.strictEqual(yield* status(BEN, at(THEIRS)), 404)
		}),
	)
})

describe("a chat's messages", () => {
	it.effect("says a conversation the agent service forgot is gone, and how to go on", () =>
		Effect.gen(function* () {
			const { answer, forgotten, sent } = setUp()
			forgotten.add("sesn_1")
			const said = yield* answer(ADA, PATH, { text: "Are you there?" })
			assert.strictEqual(said.status, 410)
			assert.include(JSON.stringify(said.body), "no longer has this conversation")
			assert.include(JSON.stringify(said.body), "start a new conversation")
			assert.deepStrictEqual(sent, [])
		}),
	)

	it.effect(
		"wait for a teammate's new key once they are put back, and say when it went for good",
		() =>
			Effect.gen(function* () {
				const { answer, board, sent } = setUp()
				const THEIRS = "chat_0000000b"
				const path = `/api/bots/chats/${THEIRS}/messages`
				const say = () => answer(BEN, path, { text: "Are you there?" })
				board.hosted.edit(MAX, { shared: true }, person(ADA, 6))
				board.hosted.startChat({ id: THEIRS, bot: MAX, text: "Hi" }, person(BEN, 7))
				board.hosted.keyMade(MAX, BEN, { vault: "vlt_ben", keyDigest: "d2" })
				board.hosted.attach(THEIRS, "sesn_ben", 8)
				board.hosted.edit(MAX, { shared: false }, person(ADA, 9))
				board.hosted.edit(MAX, { shared: true }, person(ADA, 10))
				board.hosted.keyFailed(MAX, BEN, "The agent service answered: no room", 11)
				const early = yield* say()
				assert.strictEqual(early.status, 409)
				assert.include(early.body, "Send it again in a moment")
				// the one the host would not make is asked for again
				assert.lengthOf(board.hosted.keysWanted(5), 1)
				assert.deepStrictEqual(sent, [])
				board.hosted.keyMade(MAX, BEN, { vault: "vlt_ben", keyDigest: "d3" })
				assert.strictEqual((yield* say()).status, 204)
				assert.deepStrictEqual(
					sent.map(({ run }) => run),
					["sesn_ben"],
				)
				board.disconnectBot(MAX, person(ADA, 12))
				board.restoreBot(MAX, person(ADA, 13))
				const late = yield* say()
				assert.strictEqual(late.status, 410)
				assert.include(late.body, "start a new conversation")
				assert.lengthOf(sent, 1)
			}),
	)

	it.effect("have no files where the agent service forgot the conversation, and no failure", () =>
		Effect.gen(function* () {
			const { forgotten, read } = setUp()
			forgotten.add("sesn_1")
			const { status, body } = yield* read(ADA, `/api/bots/chats/${CHAT}/files`)
			assert.deepStrictEqual([status, body], [200, { files: [] }])
		}),
	)

	it.effect("go under the page's own name for each, so one sent again is the one it was", () =>
		Effect.gen(function* () {
			const { board, sent, ask } = setUp()
			for (const said of ["a1b2.0", "a1b2.0", "a1b2.1"]) {
				assert.strictEqual(yield* ask(ADA, { text: "Hi", said }), 204)
			}
			const [first, again, other] = sent.map(({ once }) => once)
			assert.isDefined(first)
			assert.strictEqual(again, first)
			assert.notStrictEqual(other, first)
			// sent again to wait its turn, as the bot works on it already: under the name it went by
			board.hosted.stood(CHAT, "working", 9)
			assert.strictEqual(yield* ask(ADA, { text: "Hi", said: "a1b2.0", mode: "queue" }), 202)
			assert.deepStrictEqual(
				board.codeWaiting.list(CHAT, person(ADA, 10)).map(({ id }) => waitingName(id)),
				[first],
			)
		}),
	)

	it.effect("go to the bot's run with their pictures, its person's alone", () =>
		Effect.gen(function* () {
			const { sent, ask } = setUp()
			assert.strictEqual(yield* ask(ADA, { text: " What's this? " }), 204)
			assert.strictEqual(
				yield* ask(ADA, { text: "", pictures: [{ mediaType: "image/png", data: DOT }] }),
				204,
			)
			assert.deepStrictEqual(sent, [
				{ run: "sesn_1", text: "What's this?", pictures: [] },
				{ run: "sesn_1", text: "", pictures: [{ mediaType: "image/png", data: DOT }] },
			])
			// someone else's chat is not found
			assert.strictEqual(yield* ask(BEN, { text: "Hi" }), 404)
			assert.strictEqual(sent.length, 2)
		}),
	)

	it.effect(
		"are refused with nothing in them, too many or too big pictures, or ones of another kind",
		() =>
			Effect.gen(function* () {
				const { sent, ask } = setUp()
				const picture = { mediaType: "image/png", data: DOT }
				assert.strictEqual(yield* ask(ADA, { text: "  " }), 400)
				assert.strictEqual(
					yield* ask(ADA, {
						text: "",
						pictures: Array.from({ length: SAID_PICTURES_MOST + 1 }, () => picture),
					}),
					400,
				)
				assert.strictEqual(
					yield* ask(ADA, {
						text: "",
						pictures: [{ mediaType: "image/png", data: "A".repeat(SAID_PICTURE_MOST + 4) }],
					}),
					413,
				)
				assert.strictEqual(
					yield* ask(ADA, { text: "", pictures: [{ mediaType: "application/pdf", data: DOT }] }),
					400,
				)
				assert.strictEqual(
					yield* ask(ADA, {
						text: "",
						pictures: [{ mediaType: "image/png", data: "not base64!" }],
					}),
					400,
				)
				assert.deepStrictEqual(sent, [])
			}),
	)

	it.effect(
		"take a file for the bot to read, from the chat's person alone, and say where it is",
		() =>
			Effect.gen(function* () {
				const { attached, board, routes } = setUp()
				const send = (
					who: string,
					name: string,
					bytes: Uint8Array,
					type = "application/pdf",
					chat = CHAT,
				) =>
					Effect.flatMap(
						answeredBy(
							routes,
							new Request(`http://kira${`/api/bots/chats/${chat}/files`}`, {
								method: "POST",
								headers: {
									[ACTOR_HEADER]: who,
									[FILE_NAME_HEADER]: encodeURIComponent(name),
									"content-type": type,
								},
								body: new Blob([bytes.slice()]),
							}),
						),
						Option.match({
							onNone: () => Effect.succeed({ status: 0, body: "" }),
							onSome: (response) =>
								Effect.promise(async () => ({
									status: response.status,
									body: await HttpServerResponse.toWeb(response).text(),
								})),
						}),
					)
				const pdf = new TextEncoder().encode("%PDF-1.7 a report")
				const placed = yield* send(ADA, "Q3 report.pdf", pdf)
				assert.strictEqual(placed.status, 200)
				assert.match(placed.body, /"path":"\/mnt\/session\/uploads\/[0-9a-z]+\/Q3 report\.pdf"/u)
				assert.deepStrictEqual(attached, [
					{ run: "sesn_1", name: "Q3 report.pdf", type: "application/pdf", size: pdf.length },
				])
				// a path in the name is dropped: only its last part names the file
				assert.strictEqual((yield* send(ADA, "../../etc/passwd", pdf)).status, 200)
				assert.strictEqual(attached[1]?.name, "passwd")
				// nothing in it, no name left, too big, or someone else's chat
				assert.strictEqual((yield* send(ADA, "empty.txt", new Uint8Array(0))).status, 400)
				assert.strictEqual((yield* send(ADA, "...", pdf)).status, 400)
				assert.strictEqual(
					(yield* send(ADA, "big.bin", new Uint8Array(FILE_BYTES_MOST + 1))).status,
					413,
				)
				assert.strictEqual((yield* send(BEN, "report.pdf", pdf)).status, 404)
				assert.strictEqual(attached.length, 2)
				// for a chat that hasn't begun it is kept on the host, in no session, for its start
				const NEXT = `chat_${"7".repeat(32)}`
				const ahead = yield* send(ADA, "notes.txt", pdf, "text/plain", NEXT)
				assert.strictEqual(ahead.status, 200)
				assert.strictEqual(attached[2]?.run, null)
				board.hosted.startChat({ id: NEXT, bot: MAX, text: "Read it" }, person(ADA, 9))
				const [waiting] = board.hosted.unstarted(5)
				assert.strictEqual(waiting?.files.length, 1)
				assert.match(waiting?.files[0]?.path ?? "", /^[0-9a-z]+\/notes\.txt$/u)
				assert.match(
					ahead.body,
					new RegExp(`"path":"/mnt/session/uploads/${waiting?.files[0]?.path}"`, "u"),
				)
			}),
	)

	it.effect(
		"list the files the bot left for its person, and hand over one of them, only to save",
		() =>
			Effect.gen(function* () {
				const { routes } = setUp()
				const get = (who: string, path: string) =>
					Effect.flatMap(
						answeredBy(
							routes,
							new Request(`http://kira${path}`, { headers: { [ACTOR_HEADER]: who } }),
						),
						Option.match({
							onNone: () => Effect.succeed({ status: 0, body: "", headers: new Headers() }),
							onSome: (response) =>
								Effect.promise(async () => {
									const web = HttpServerResponse.toWeb(response)
									return { status: web.status, body: await web.text(), headers: web.headers }
								}),
						}),
					)
				const files = `/api/bots/chats/${CHAT}/files`
				assert.deepStrictEqual(
					yield* Effect.map(get(ADA, files), (listed) => listed.body),
					'{"files":[{"id":"file_out1","name":"sorted report.csv","size":12}]}',
				)
				const one = yield* get(ADA, `${files}/file_out1`)
				assert.deepStrictEqual([one.status, one.body], [200, "bytes of file_out1"])
				// saved, never shown: a file a bot wrote is not a page of kira's
				assert.strictEqual(one.headers.get("content-type"), "application/octet-stream")
				assert.strictEqual(
					one.headers.get("content-disposition"),
					"attachment; filename*=UTF-8''sorted%20report.csv",
				)
				assert.strictEqual(one.headers.get("x-content-type-options"), "nosniff")
				// a file the bot didn't leave here is not found, whatever is on the host; nor someone else's chat
				assert.strictEqual((yield* get(ADA, `${files}/file_other`)).status, 404)
				assert.strictEqual((yield* get(BEN, files)).status, 404)
				assert.strictEqual((yield* get(BEN, `${files}/file_out1`)).status, 404)
			}),
	)

	it.effect("send a message with its files beside its words, at once or when its turn comes", () =>
		Effect.gen(function* () {
			const { ask, board, read, sent } = setUp()
			const files = [{ name: "note.txt", size: 12, path: "/mnt/session/uploads/a/note.txt" }]
			board.hosted.stood(CHAT, "idle", 6)
			assert.strictEqual(yield* ask(ADA, { text: "Read it", attached: files }), 204)
			assert.deepStrictEqual(sent, [
				{ run: "sesn_1", text: "Read it", pictures: [], with: { files } },
			])
			// while the bot works it waits, and what waits says which files it has
			board.hosted.stood(CHAT, "working", 7)
			assert.strictEqual(yield* ask(ADA, { text: "And this", attached: files, mode: "queue" }), 202)
			const { body } = yield* read(ADA, `/api/bots/chats/${CHAT}/waiting`)
			assert.include(JSON.stringify(body), '"name":"note.txt"')
			const host = {
				message: (
					run: string,
					text: string,
					_pictures: ReadonlyArray<Picture> = [],
					_once?: string,
					_mode?: "steer" | "queue",
					withIt?: SentWith,
				) =>
					Effect.sync(() => {
						sent.push({ run, text, pictures: [], with: withIt })
						return "asked" as const
					}),
			}
			assert.strictEqual(yield* sendNext(board, host, CHAT, "sesn_1", 8), "sent")
			assert.deepStrictEqual(sent[1]?.with, { files })
			// a path outside what is sent is no file
			assert.strictEqual(
				yield* ask(ADA, { text: "Hm", attached: [{ name: "x", path: "/workspace/.env" }] }),
				400,
			)
		}),
	)

	it.effect("open a file its person sent, for them alone and only from its own chat", () =>
		Effect.gen(function* () {
			const { routes } = setUp()
			const get = (who: string, path: string) =>
				Effect.flatMap(
					answeredBy(
						routes,
						new Request(
							`http://kira/api/bots/chats/${CHAT}/attached?path=${encodeURIComponent(path)}`,
							{ headers: { [ACTOR_HEADER]: who } },
						),
					),
					Option.match({
						onNone: () => Effect.die("no route"),
						onSome: (response) =>
							Effect.promise(async () => {
								const web = HttpServerResponse.toWeb(response)
								return { status: web.status, body: await web.text(), headers: web.headers }
							}),
					}),
				)
			const text = yield* get(ADA, "/mnt/session/uploads/a/note.txt")
			assert.deepStrictEqual([text.status, text.body], [200, "bytes of file_sent1"])
			assert.strictEqual(text.headers.get("content-type"), "text/plain; charset=utf-8")
			assert.include(text.headers.get("content-security-policy") ?? "", "sandbox")
			// a page is never shown as one of kira's
			const page = yield* get(ADA, "/mnt/session/uploads/a/page.html")
			assert.strictEqual(page.headers.get("content-type"), "application/octet-stream")
			assert.include(page.headers.get("content-disposition") ?? "", "attachment")
			assert.strictEqual((yield* get(ADA, "/mnt/session/uploads/b/other.txt")).status, 404)
			assert.strictEqual((yield* get(BEN, "/mnt/session/uploads/a/note.txt")).status, 404)
		}),
	)

	it("a file's name is its last part, without what a path can't hold", () => {
		assert.strictEqual(fileNameOf(String.raw`C:\Users\ada\notes.txt`), "notes.txt")
		assert.strictEqual(fileNameOf("a\nb\u2028c.csv"), "abc.csv")
		assert.strictEqual(fileNameOf(".env"), "env")
		assert.isUndefined(fileNameOf("dir/"))
	})

	it.effect("give a chat's person, alone, a link to the browser its bot drives", () =>
		Effect.gen(function* () {
			const { answer } = setUp()
			const live = `/api/bots/chats/${CHAT}/live`
			const ada = yield* answer(ADA, live, {})
			assert.strictEqual(ada.status, 200)
			assert.deepStrictEqual(JSON.parse(ada.body), {
				url: "https://live.example/sesn_1",
				expiresAt: "2026-12-13T00:00:00Z",
			})
			assert.strictEqual((yield* answer(BEN, live, {})).status, 404)
		}),
	)

	it.effect(
		"list what the host holds a chat's run on, for its person alone, and take their answer",
		() =>
			Effect.gen(function* () {
				const { board, answer, routes, confirmed } = setUp()
				const asks = `/api/bots/chats/${CHAT}/asks`
				const read = (who: string) =>
					Effect.flatMap(
						answeredBy(
							routes,
							new Request(`http://kira${asks}`, { headers: { [ACTOR_HEADER]: who } }),
						),
						Option.match({
							onNone: () => Effect.succeed({ status: 0, body: "" }),
							onSome: (response) =>
								Effect.promise(async () => ({
									status: response.status,
									body: await HttpServerResponse.toWeb(response).text(),
								})),
						}),
					)
				const listed = yield* read(ADA)
				assert.strictEqual(listed.status, 200)
				assert.deepStrictEqual(JSON.parse(listed.body), {
					asks: [{ id: "evt_handoff", tool: "request_browser_handoff", input: "{}" }],
				})
				assert.strictEqual((yield* read(BEN)).status, 404)
				// someone else's chat takes no answer, nor does one asked about what is not held
				const one = `${asks}/evt_handoff`
				assert.strictEqual((yield* answer(BEN, one, { allow: true })).status, 404)
				assert.strictEqual((yield* answer(ADA, `${asks}/evt_other`, { allow: true })).status, 409)
				assert.strictEqual((yield* answer(ADA, one, { yes: 1 })).status, 400)
				assert.deepStrictEqual(confirmed, [])
				// its person says they could not: the bot is told, in their words
				assert.strictEqual(
					(yield* answer(ADA, one, { allow: false, why: " no sign-in here " })).status,
					204,
				)
				assert.deepStrictEqual(confirmed, [
					{ run: "sesn_1", ask: "evt_handoff", allow: false, why: "no sign-in here" },
				])
				// answered once: asked again, it is no longer held
				assert.strictEqual((yield* answer(ADA, one, { allow: true })).status, 409)
				assert.strictEqual(board.hosted.chat(CHAT)?.standing, "working")
			}),
	)
})

describe("a held call answered by voice", () => {
	const setUpHeld = (more: Pick<HostAsk, "server"> = { server: "app_0123456789ab" }) => {
		const all = setUp()
		all.held.splice(0, all.held.length, { id: "ask_s", tool: "send_message", ...more })
		all.board.hosted.stood(CHAT, "waiting", 6)
		const path = `/api/bots/chats/${CHAT}/asks`
		return { ...all, path, one: `${path}/ask_s` }
	}
	it.effect("is taken for a connected app's tool, and the page is told it may be", () =>
		Effect.gen(function* () {
			const { answer, confirmed, one, path, read } = setUpHeld()
			assert.deepStrictEqual((yield* read(ADA, path)).body, {
				asks: [
					{
						id: "ask_s",
						tool: "send_message",
						server: "app_0123456789ab",
						input: "{}",
						aloud: true,
					},
				],
			})
			assert.strictEqual((yield* answer(ADA, one, { allow: true, spoken: true })).status, 204)
			assert.deepStrictEqual(
				confirmed.map(({ ask, allow }) => [ask, allow]),
				[["ask_s", true]],
			)
		}),
	)
	it.effect("is refused once the bot is marked, and for the host's own tools", () =>
		Effect.gen(function* () {
			const marked = setUpHeld()
			marked.board.bots.mark(MAX, 7, "It read a page.")
			const own = setUpHeld({})
			for (const { answer, confirmed, one, path, read } of [marked, own]) {
				assert.notInclude(JSON.stringify((yield* read(ADA, path)).body), "aloud")
				assert.strictEqual((yield* answer(ADA, one, { allow: true, spoken: true })).status, 409)
				assert.deepStrictEqual(confirmed, [])
				// pressed on the screen, it is an answer
				assert.strictEqual((yield* answer(ADA, one, { allow: true })).status, 204)
			}
		}),
	)
})

describe("a held question the agent service can no longer show", () => {
	it.effect("keeps waiting through a failed lookup and answers the held call after recovery", () =>
		Effect.gen(function* () {
			const { board, answer, lookup, read, held, confirmed, stopped } = setUp()
			const path = `/api/bots/chats/${CHAT}/asks`
			const call = `${path}/${held[0]?.id}`
			board.hosted.stood(CHAT, "waiting", 6)
			for (const failure of [
				new CheckfuError({ status: 503, message: "Try later" }),
				new CheckfuError({ status: 502, message: "Incomplete event pages" }),
				new CheckfuError({ status: 404, message: "Missing gateway" }),
				new CheckfuError({
					status: 404,
					message: "Session sesn_2 not found.",
					note: { type: "not_found_error" },
				}),
			]) {
				lookup.set("sesn_1", failure)
				assert.isAtLeast((yield* read(ADA, path)).status, 500)
				assert.strictEqual((yield* answer(ADA, path + "-dropped", {})).status, 502)
				assert.strictEqual(board.hosted.chat(CHAT)?.standing, "waiting")
			}
			assert.deepStrictEqual([confirmed, stopped], [[], []])
			lookup.clear()
			assert.strictEqual((yield* answer(ADA, path + "-dropped", {})).status, 409)
			assert.strictEqual((yield* read(ADA, path)).status, 200)
			assert.strictEqual((yield* answer(ADA, call, { allow: false })).status, 204)
			assert.strictEqual((yield* answer(ADA, call, { allow: false })).status, 409)
			assert.lengthOf(confirmed, 1)
			assert.deepStrictEqual((yield* read(ADA, path)).body, { asks: [], run: "sesn_1" })
		}),
	)
	it.effect("does not drop a wait that changed while checking the host", () =>
		Effect.gen(function* () {
			const { board, answer, held, duringLookup } = setUp()
			held.length = 0
			board.hosted.stood(CHAT, "waiting", 6)
			duringLookup.push(() => board.hosted.stood(CHAT, "working", 7))
			assert.strictEqual(
				(yield* answer(ADA, `/api/bots/chats/${CHAT}/asks-dropped`, {})).status,
				409,
			)
			assert.strictEqual(board.hosted.chat(CHAT)?.standing, "working")
		}),
	)
	it.effect("is told apart from a run that stopped at the host's own limit", () =>
		Effect.gen(function* () {
			const { board, capped, forgotten, held, read } = setUp()
			const asks = `/api/bots/chats/${CHAT}/asks`
			held.length = 0
			board.hosted.stood(CHAT, "waiting", 6)
			assert.deepStrictEqual((yield* read(ADA, asks)).body, { asks: [], run: "sesn_1" })
			capped.add("sesn_1")
			assert.deepStrictEqual((yield* read(ADA, asks)).body, {
				asks: [],
				run: "sesn_1",
				atLimit: true,
			})
			// the host forgot the run: whatever it stopped for is lost with it
			forgotten.add("sesn_1")
			assert.deepStrictEqual((yield* read(ADA, asks)).body, { asks: [], run: "sesn_1" })
		}),
	)
	it.effect("is dropped by its person alone, once the host holds nothing on the run", () =>
		Effect.gen(function* () {
			const { board, answer, forgotten, held, read } = setUp()
			const drop = `/api/bots/chats/${CHAT}/asks-dropped`
			board.hosted.stood(CHAT, "waiting", 6)
			// the host still holds a call on it: that is answered, not dropped
			held.push({ id: "ask_1", tool: "bash" })
			assert.strictEqual((yield* answer(ADA, drop, {})).status, 409)
			assert.strictEqual(board.hosted.chat(CHAT)?.standing, "waiting")
			// the host forgot the session: nobody else's to drop, and its person's clears the wait
			forgotten.add("sesn_1")
			assert.deepStrictEqual((yield* read(ADA, `/api/bots/chats/${CHAT}/asks`)).body, {
				asks: [],
				run: "sesn_1",
			})
			assert.strictEqual((yield* answer(ADA, drop, { run: "older" })).status, 409)
			assert.strictEqual((yield* answer(BEN, drop, {})).status, 404)
			assert.strictEqual(board.hosted.chat(CHAT)?.standing, "waiting")
			assert.strictEqual((yield* answer(ADA, drop, {})).status, 204)
			assert.strictEqual(board.hosted.chat(CHAT)?.standing, "idle")
		}),
	)

	it.effect(
		"is over once its person opens the chat and the host has lost its run, with nothing new in it",
		() =>
			Effect.gen(function* () {
				const { board, forgotten, routes } = setUp()
				board.hosted.stood(CHAT, "waiting", 6)
				const open = Effect.gen(function* () {
					const response = Option.getOrThrow(
						yield* answeredBy(
							routes,
							new Request(`http://kira/api/bots/chats/${CHAT}/feed`, {
								headers: { [ACTOR_HEADER]: ADA },
							}),
						),
					)
					const context = yield* Effect.context<never>()
					yield* Effect.promise(() => HttpServerResponse.toWeb(response, { context }).text())
				})
				// the host has it: it still waits
				yield* open
				assert.strictEqual(board.hosted.chat(CHAT)?.standing, "waiting")
				forgotten.add("sesn_1")
				yield* open
				const chat = board.hosted.chat(CHAT)
				assert.deepStrictEqual(
					[chat?.standing, chat?.needs, chat?.unreadAt, chat?.updatedAt],
					["idle", null, null, 6],
				)
			}),
	)

	it.effect("is dropped when the host holds nothing at all on the run, as it says none", () =>
		Effect.gen(function* () {
			const { board, answer, held } = setUp()
			board.hosted.stood(CHAT, "waiting", 6)
			held.length = 0
			assert.strictEqual(
				(yield* answer(ADA, `/api/bots/chats/${CHAT}/asks-dropped`, {})).status,
				204,
			)
			assert.strictEqual(board.hosted.chat(CHAT)?.standing, "idle")
		}),
	)
})

describe("the bot's question", () => {
	const setUpAsking = () => {
		const all = setUp()
		all.held.splice(0, all.held.length, { id: "ask_q", tool: "ask" })
		all.board.hosted.stood(CHAT, "waiting", 6)
		return { ...all, path: `/api/bots/chats/${CHAT}/asks/ask_q` }
	}
	it.effect("is answered with its person's words, once, and the bot goes on", () =>
		Effect.gen(function* () {
			const { answer, board, confirmed, path, questions } = setUpAsking()
			// a question takes words, not a yes; and only its person's
			assert.strictEqual((yield* answer(ADA, path, { allow: true })).status, 400)
			assert.strictEqual((yield* answer(ADA, path, { answer: "  " })).status, 400)
			assert.strictEqual((yield* answer(BEN, path, { answer: "Small" })).status, 404)
			assert.strictEqual((yield* answer(ADA, path, { answer: " Small " })).status, 204)
			assert.deepStrictEqual(
				[questions, confirmed],
				[[{ run: "sesn_1", ask: "ask_q", answer: "Small" }], []],
			)
			assert.strictEqual(board.hosted.chat(CHAT)?.standing, "working")
			assert.strictEqual((yield* answer(ADA, path, { answer: "Large" })).status, 409)
		}),
	)
	it.effect("is skipped by a message sent instead, a plain yes too", () =>
		Effect.gen(function* () {
			const { ask, confirmed, questions, sent } = setUpAsking()
			assert.strictEqual(yield* ask(ADA, { text: "yes" }), 204)
			assert.deepStrictEqual(
				questions.map(({ answer }) => answer),
				[QUESTION_SKIPPED],
			)
			assert.deepStrictEqual([sent.map(({ text }) => text), confirmed], [["yes"], []])
		}),
	)
	it.effect("is left waiting while a call that wants a yes waits too", () =>
		Effect.gen(function* () {
			const { ask, held, questions } = setUpAsking()
			held.push({ id: "ask_b", tool: "bash" })
			yield* ask(ADA, { text: "Go on then" })
			assert.deepStrictEqual(questions, [])
		}),
	)
	it.effect("takes no words for a call that wants a yes", () =>
		Effect.gen(function* () {
			const { answer, confirmed, held } = setUpAsking()
			held.push({ id: "ask_b", tool: "bash" })
			const said = yield* answer(ADA, `/api/bots/chats/${CHAT}/asks/ask_b`, { answer: "yes" })
			assert.deepStrictEqual([said.status, confirmed], [400, []])
		}),
	)
})

describe("a held call of a connected app, corrected before it is sent", () => {
	const given = { to: "ben@example.com", body: "Hi", cc: ["ada@example.com"] }
	const ASKS = `/api/bots/chats/${CHAT}/asks`
	const setUpEmail = () => {
		const all = setUp()
		all.held.splice(
			0,
			all.held.length,
			{ id: "ask_e", tool: "send_email", server: "app_0123456789ab", given },
			{ id: "ask_b", tool: "bash" },
		)
		all.board.hosted.stood(CHAT, "waiting", 6)
		return all
	}
	it.effect("runs with its person's words in the whole of what was asked, for them alone", () =>
		Effect.gen(function* () {
			const { answer, confirmed, read } = setUpEmail()
			const { body } = yield* read(ADA, ASKS)
			const listed = yield* Schema.decodeUnknownEffect(HeldCalls)(body)
			assert.deepStrictEqual(
				listed.asks.map((each) => each.editable),
				[
					{
						fields: [
							{ name: "to", value: "ben@example.com" },
							{ name: "body", value: "Hi" },
						],
						rest: JSON.stringify({ cc: ["ada@example.com"] }, null, 2),
					},
					undefined,
				],
			)
			assert.notInclude(JSON.stringify(body), '"given"')
			const changes = { body: "Hello Ben" }
			assert.strictEqual(
				(yield* answer(BEN, `${ASKS}/ask_e`, { allow: true, changes })).status,
				404,
			)
			assert.deepStrictEqual(confirmed, [])
			assert.strictEqual(
				(yield* answer(ADA, `${ASKS}/ask_e`, { allow: true, changes })).status,
				204,
			)
			assert.deepStrictEqual(confirmed, [
				{
					run: "sesn_1",
					ask: "ask_e",
					allow: true,
					why: null,
					corrected: { ...given, body: "Hello Ben" },
				},
			])
		}),
	)
	it.effect("is refused where the call, the field or the answer takes no change", () =>
		Effect.gen(function* () {
			const { answer, confirmed } = setUpEmail()
			for (const [ask, body] of [
				["ask_b", { allow: true, changes: { command: "ls" } }],
				["ask_e", { allow: true, changes: { cc: "eve@example.com" } }],
				["ask_e", { allow: false, changes: { body: "Hello" } }],
			] as const) {
				const said = yield* answer(ADA, `${ASKS}/${ask}`, body)
				assert.strictEqual(said.status, 400)
				assert.include(said.body, "can't be changed")
			}
			assert.deepStrictEqual(confirmed, [])
		}),
	)
})

describe("a connected server's form", () => {
	const AIR = { id: "c1", owner: MAX, server: "https://air.example.com/mcp" }
	const setUpForm = (
		properties: Readonly<Record<string, Schema.JsonObject>> = { seat: { type: "string" } },
	) => {
		const all = setUp()
		all.board.connections.start(AIR, person(ADA, 5), "k-air")
		const form = serverFormOf("book", {
			input_requests: {
				a: {
					method: "elicitation/create",
					params: {
						message: "Which seat?",
						requestedSchema: { type: "object", properties, required: Object.keys(properties) },
					},
				},
			},
		})
		assert.isDefined(form)
		const server = serverNameOf({ ...AIR, label: null })
		all.held.splice(0, all.held.length, { id: "ask_f", tool: FORM_TOOL, server, form })
		all.board.hosted.stood(CHAT, "waiting", 6)
		const asks = `/api/bots/chats/${CHAT}/asks`
		return { ...all, asks, path: `${asks}/ask_f` }
	}
	const seat = (value: string) => ({ form: { action: "accept", values: { "0-0": value } } })

	it.effect("names the server from kira's own connection, and takes one answer, its person's", () =>
		Effect.gen(function* () {
			const { answer, asks, board, confirmed, path, questions, read } = setUpForm()
			const shown = JSON.stringify((yield* read(ADA, asks)).body)
			assert.include(shown, '"from":"air.example.com"')
			assert.include(shown, '"goesTo":"https://air.example.com/mcp"')
			assert.strictEqual((yield* read(BEN, asks)).status, 404)
			assert.strictEqual((yield* answer(BEN, path, seat("12A"))).status, 404)
			// a yes, or words, is no answer to a form; nor is one with a field left empty
			assert.strictEqual((yield* answer(ADA, path, { allow: true })).status, 400)
			assert.strictEqual((yield* answer(ADA, path, { answer: "12A" })).status, 400)
			assert.include((yield* answer(ADA, path, seat(" "))).body, "needs an answer")
			assert.deepStrictEqual([questions, confirmed], [[], []])
			assert.strictEqual((yield* answer(ADA, path, seat("12A"))).status, 204)
			assert.deepStrictEqual(questions, [
				{
					run: "sesn_1",
					ask: "ask_f",
					answer: '{"action":"accept","content":{"seat":"12A"}}',
				},
			])
			assert.strictEqual(board.hosted.chat(CHAT)?.standing, "working")
			assert.strictEqual((yield* answer(ADA, path, seat("14C"))).status, 409)
		}),
	)
	it.effect("is declined, or closed, with nothing sent", () =>
		Effect.gen(function* () {
			for (const action of ["decline", "cancel"]) {
				const { answer, path, questions } = setUpForm()
				assert.strictEqual((yield* answer(ADA, path, { form: { action } })).status, 204)
				assert.deepStrictEqual(
					questions.map((each) => each.answer),
					[JSON.stringify({ action })],
				)
			}
		}),
	)
	it.effect("that asks for a key takes no answer but a no, whatever a page sends", () =>
		Effect.gen(function* () {
			const { answer, path, questions } = setUpForm({ api_key: { type: "string" } })
			const refused = yield* answer(ADA, path, seat("made-up-key-1"))
			assert.deepStrictEqual([refused.status, questions], [400, []])
			assert.notInclude(refused.body, "made-up-key-1")
			assert.strictEqual((yield* answer(ADA, path, { form: { action: "decline" } })).status, 204)
		}),
	)
	it.effect("of a connection kira no longer holds takes no answer but a no", () =>
		Effect.gen(function* () {
			const { answer, asks, board, path, questions, read } = setUpForm()
			board.connections.disconnect("c1", person(ADA, 7), "k-gone")
			assert.include(JSON.stringify((yield* read(ADA, asks)).body), '"goesTo":null')
			assert.strictEqual((yield* answer(ADA, path, seat("12A"))).status, 400)
			assert.deepStrictEqual(questions, [])
		}),
	)
	it.effect("is closed by a message sent instead, a plain yes too, which allows nothing", () =>
		Effect.gen(function* () {
			const { ask, confirmed, questions, sent } = setUpForm()
			assert.strictEqual(yield* ask(ADA, { text: "yes" }), 204)
			assert.deepStrictEqual(
				questions.map((each) => each.answer),
				['{"action":"cancel"}'],
			)
			assert.deepStrictEqual([sent.map(({ text }) => text), confirmed], [["yes"], []])
		}),
	)
	it.effect("a retry leaves the next form open after deliberately skipping the first", () =>
		Effect.gen(function* () {
			const { ask, board, held, questions, sent } = setUpForm()
			const [first] = held
			const message = { text: "Change the booking", said: "booking.0" }
			assert.strictEqual(yield* ask(ADA, message), 204)
			if (first === undefined) {
				return assert.fail("expected a form")
			}
			board.hosted.stood(CHAT, "waiting", 9)
			held.push({ ...first, id: "ask_next" })
			assert.strictEqual(yield* ask(ADA, message), 409)
			assert.lengthOf(sent, 1)
			assert.deepStrictEqual(
				questions.map(({ ask }) => ask),
				["ask_f"],
			)
			assert.deepStrictEqual(
				held.map(({ id }) => id),
				["ask_next"],
			)
		}),
	)
})

describe("a plain yes or no in a chat", () => {
	it.effect("a repeated answer leaves a later call for the person to decide", () =>
		Effect.gen(function* () {
			const { ask, held, confirmed } = setUp()
			const answer = { text: "Yes", said: "choice.0" }
			held.push({ id: "ask_one", tool: "bash" })
			assert.strictEqual(yield* ask(ADA, answer), 204)
			held.push({ id: "ask_two", tool: "write" })
			assert.strictEqual(yield* ask(ADA, answer), 409)
			assert.deepStrictEqual(
				confirmed.map(({ ask }) => ask),
				["ask_one"],
			)
			assert.strictEqual(yield* ask(ADA, { ...answer, said: "choice.1" }), 204)
			assert.deepStrictEqual(
				confirmed.map(({ ask }) => ask),
				["ask_one", "ask_two"],
			)
		}),
	)

	it.effect("answers the one call that waits, and is an ordinary message otherwise", () =>
		Effect.gen(function* () {
			const { ask, sent, confirmed, held } = setUp()
			// only the browser's take-over is held, which has a card of its own: an ordinary message
			assert.strictEqual(yield* ask(ADA, { text: "yes" }), 204)
			assert.deepStrictEqual([sent.map((each) => each.text), confirmed], [["yes"], []])
			// exactly one call waits: "yes" answers it, "No." too, in any case
			held.push({ id: "ask_1", tool: "bash" })
			assert.strictEqual(yield* ask(ADA, { text: " Yes " }), 204)
			assert.deepStrictEqual(
				[sent.length, confirmed.map(({ ask: id, allow, why }) => [id, allow, why])],
				[1, [["ask_1", true, null]]],
			)
			held.push({ id: "ask_2", tool: "bash" })
			assert.strictEqual(yield* ask(ADA, { text: "No." }), 204)
			assert.deepStrictEqual(confirmed.at(-1)?.allow, false)
			// two wait, or the words are more than the one word: an ordinary message, nothing answered
			held.push({ id: "ask_3", tool: "bash" }, { id: "ask_4", tool: "write" })
			const answered = confirmed.length
			assert.strictEqual(yield* ask(ADA, { text: "yes" }), 204)
			assert.strictEqual(yield* ask(ADA, { text: "yes, but only the first" }), 204)
			assert.strictEqual(confirmed.length, answered)
			assert.deepStrictEqual(
				sent.slice(-2).map((each) => each.text),
				["yes", "yes, but only the first"],
			)
		}),
	)

	it.effect("says no, and never yes, to what would run on its person's own computer", () =>
		Effect.gen(function* () {
			const { answer, board, confirmed, held, sent } = setUp()
			const mini = `machine_${"a".repeat(32)}`
			const there = "chat_00000009"
			board.machines.connect({ id: mini, name: "Studio" }, person(ADA, 6))
			board.machines.saidRunsBots(mini, true)
			const engine = { machine: mini, tool: "claude", name: "Claude" }
			board.hosted.edit(MAX, { engine }, person(ADA, 7))
			board.hosted.startChat({ id: there, bot: MAX, text: "Hi" }, person(ADA, 8))
			board.botMachines.placed(there, mini, 9)
			held.push({ id: "ask_1", tool: "Terminal" })
			const say = (text: string) => answer(ADA, `/api/bots/chats/${there}/messages`, { text })
			const refused = yield* say("yes")
			assert.strictEqual(refused.status, 409)
			assert.include(refused.body, "on its card")
			assert.deepStrictEqual([sent, confirmed], [[], []])
			assert.strictEqual((yield* say("no")).status, 204)
			assert.deepStrictEqual(
				confirmed.map(({ ask, allow }) => [ask, allow]),
				[["ask_1", false]],
			)
		}),
	)

	it.effect("is never a spoken one's to give, nor to skip a question with", () =>
		Effect.gen(function* () {
			const { ask, confirmed, held, sent } = setUp()
			// the host waits on a yes and the board has yet to hear of it: words go on as words
			held.push({ id: "ask_1", tool: "bash" })
			assert.strictEqual(yield* ask(ADA, { text: "yes", mode: "spoken" }), 204)
			assert.deepStrictEqual(
				[sent.map(({ text, mode }) => [text, mode]), confirmed],
				[[["yes", "steer"]], []],
			)
			// once the board has heard, nothing spoken goes at all
			const asking = setUp()
			asking.held.splice(0, asking.held.length, { id: "ask_q", tool: "ask" })
			asking.board.hosted.stood(CHAT, "waiting", 6)
			assert.strictEqual(yield* asking.ask(ADA, { text: "yes", mode: "spoken" }), 409)
			assert.strictEqual(yield* asking.ask(ADA, { text: "never mind", mode: "spoken" }), 409)
			assert.deepStrictEqual([asking.sent, asking.confirmed, asking.questions], [[], [], []])
		}),
	)

	it.effect("is only ever the chat's own person's: another member's message is refused", () =>
		Effect.gen(function* () {
			const { ask, confirmed, held } = setUp()
			held.push({ id: "ask_1", tool: "bash" })
			assert.strictEqual(yield* ask(BEN, { text: "yes" }), 404)
			assert.deepStrictEqual(confirmed, [])
		}),
	)
})

describe("a message sent while the bot works", () => {
	const WAITING = `/api/bots/chats/${CHAT}/waiting`
	const waitingOf = Schema.decodeEffect(
		Schema.fromJsonString(
			Schema.Struct({
				waiting: Schema.Array(
					Schema.Struct({
						id: Schema.String,
						text: Schema.String,
						state: Schema.String,
						note: Schema.optionalKey(Schema.String),
						why: Schema.optionalKey(Schema.String),
					}),
				),
			}),
		),
	)
	const get = (
		routes: ReturnType<typeof setUp>["routes"],
		who: string,
		path: string,
		method = "GET",
	) =>
		Effect.flatMap(
			answeredBy(
				routes,
				new Request(`http://kira${path}`, { method, headers: { [ACTOR_HEADER]: who } }),
			),
			Option.match({
				onNone: () => Effect.succeed({ status: 0, body: "" }),
				onSome: (response) =>
					Effect.promise(async () => ({
						status: response.status,
						body: await HttpServerResponse.toWeb(response).text(),
					})),
			}),
		)

	it.effect(
		"steers when asked to, and waits its turn when queued: kept here, its person's to read and take back",
		() =>
			Effect.gen(function* () {
				const { board, ask, sent, routes } = setUp()
				board.hosted.stood(CHAT, "working", 6)
				// steered: the host is told how, and nothing waits
				assert.strictEqual(yield* ask(ADA, { text: "Do it this way", mode: "steer" }), 204)
				assert.deepStrictEqual(
					sent.map((each) => [each.text, each.mode]),
					[["Do it this way", "steer"]],
				)
				// queued while it works: not sent, but kept
				const waiting = { text: "And then this", mode: "queue", said: "again.0" }
				assert.strictEqual(yield* ask(ADA, waiting), 202)
				assert.strictEqual(sent.length, 1)
				const listed = yield* waitingOf((yield* get(routes, ADA, WAITING)).body)
				assert.deepStrictEqual(
					listed.waiting.map((each) => [each.text, each.state]),
					[["And then this", "Waiting"]],
				)
				// a picture can't wait, and neither can anything while the bot waits on a yes
				assert.strictEqual(
					yield* ask(ADA, {
						text: "see",
						mode: "queue",
						pictures: [{ mediaType: "image/png", data: DOT }],
					}),
					400,
				)
				// not someone else's to read or take back
				assert.strictEqual((yield* get(routes, BEN, WAITING)).status, 404)
				const id = listed.waiting[0]?.id
				assert.strictEqual((yield* get(routes, BEN, `${WAITING}/${id}`, "DELETE")).status, 404)
				// taken back, it is gone: and taken back again, it says why
				assert.strictEqual((yield* get(routes, ADA, `${WAITING}/${id}`, "DELETE")).status, 204)
				const again = yield* get(routes, ADA, `${WAITING}/${id}`, "DELETE")
				assert.strictEqual(again.status, 404)
				assert.include(again.body, "isn't waiting any more")
				assert.strictEqual(yield* ask(ADA, waiting), 202)
				assert.deepStrictEqual(JSON.parse((yield* get(routes, ADA, WAITING)).body).waiting, [])
			}),
	)

	it.effect(
		"is kept at the bot's monthly limit, whatever it was sent as, and says why at once",
		() =>
			Effect.gen(function* () {
				const { board, ask, sent, routes } = setUp()
				board.hosted.stood(CHAT, "idle", 6)
				const now = yield* Clock.currentTimeMillis
				const stopped = { budget: "bdg_1", limit: 5_000_000, spent: 5_000_000 }
				const agent = board.hosted.onHost(MAX)?.agent ?? ""
				board.hosted.edit(MAX, { limit: 5_000_000 }, person(ADA, now))
				board.botBudgets.kept({ bot: MAX, agent }, stopped, now)
				assert.strictEqual(yield* ask(ADA, { text: "Hello?" }), 202)
				assert.strictEqual(yield* ask(ADA, { text: "Now!", mode: "steer" }), 202)
				assert.deepStrictEqual(sent, [])
				const { waiting: listed } = yield* waitingOf((yield* get(routes, ADA, WAITING)).body)
				assert.deepStrictEqual(
					listed.map((each) => [each.text, each.state]),
					[
						["Hello?", "Waiting"],
						["Now!", "Waiting"],
					],
				)
				assert.include(listed[0]?.note, "reached its monthly limit of $5.00")
				assert.include(listed[0]?.note, "once you raise the limit on its page")
				// one left from an earlier month is its person's to send, though the bot is at its limit again
				board.codeWaiting.add(
					{ id: "w0", session: CHAT, text: "Old", held: "limit" },
					person(ADA, monthOf(now).from - 1),
				)
				const [old] = (yield* waitingOf((yield* get(routes, ADA, WAITING)).body)).waiting
				assert.deepStrictEqual([old?.text, old?.state, old?.why], ["Old", "Offline", LEFT_OVER])
				// a page from before limits reads the list whole: no state it does not know
				const before = yield* Schema.decodeEffect(WaitingBeforeLimits)(
					(yield* get(routes, ADA, WAITING)).body,
				)
				assert.strictEqual(before.waiting.length, 3)
			}),
	)

	it.effect("goes now when the bot is at rest, and is refused while it waits on a yes", () =>
		Effect.gen(function* () {
			const { board, ask, sent } = setUp()
			board.hosted.stood(CHAT, "idle", 6)
			assert.strictEqual(yield* ask(ADA, { text: "Now", mode: "queue" }), 204)
			assert.deepStrictEqual(
				sent.map((each) => each.text),
				["Now"],
			)
			board.hosted.stood(CHAT, "waiting", 7)
			assert.strictEqual(yield* ask(ADA, { text: "Later", mode: "queue" }), 409)
		}),
	)

	it.effect("is sent when the bot comes to rest, once, the oldest first", () =>
		Effect.gen(function* () {
			const { board, ask, sent } = setUp()
			board.hosted.stood(CHAT, "working", 6)
			yield* ask(ADA, { text: "First", mode: "queue" })
			yield* ask(ADA, { text: "Second", mode: "queue" })
			yield* sendNext(
				board,
				{
					message: (run, text, pictures = [], once, mode) =>
						Effect.sync(() => {
							sent.push({
								run,
								text,
								pictures,
								...(once === undefined ? {} : { once }),
								...(mode === undefined ? {} : { mode }),
							})
							return "asked" as const
						}),
				},
				CHAT,
				"sesn_1",
				20,
			)
			assert.deepStrictEqual(
				sent.map((each) => each.text),
				["First"],
			)
			// under a name of its own: the host takes it once however often it is sent
			assert.match(sent[0]?.once ?? "", /^kira-waiting-wait_/u)
		}),
	)
})

describe("a paused bot", () => {
	it.effect(
		"is told nothing in a chat until it is resumed, and what waited for it still waits",
		() =>
			Effect.gen(function* () {
				const { board, answer, ask, sent, confirmed } = setUp()
				board.hosted.stood(CHAT, "working", 6)
				assert.strictEqual(yield* ask(ADA, { text: "Later", mode: "queue" }), 202)
				board.bots.set(MAX, "paused", true, person(ADA, 7))
				board.hosted.stood(CHAT, "idle", 8)
				const said = yield* answer(ADA, PATH, { text: "Hello?" })
				assert.strictEqual(said.status, 409)
				assert.include(said.body, "Max is paused")
				const held = `/api/bots/chats/${CHAT}/asks/evt_handoff`
				assert.strictEqual((yield* answer(ADA, held, { allow: true })).status, 409)
				assert.deepStrictEqual([sent, confirmed], [[], []])
				assert.isUndefined(board.codeWaiting.next(CHAT))
				assert.deepStrictEqual(board.codeWaiting.chatsToSend(5), [])
				board.bots.set(MAX, "paused", false, person(ADA, 9))
				assert.strictEqual(board.codeWaiting.next(CHAT)?.text, "Later")
				assert.deepStrictEqual(board.codeWaiting.chatsToSend(5), [{ chat: CHAT, run: "sesn_1" }])
			}),
	)
})

describe("retiring a bot", () => {
	const RETIRE = `/api/bots/${MAX}/retire`

	it.effect("stops each turn it is on, then ends its access, for its person alone", () =>
		Effect.gen(function* () {
			const { board, answer, stopped } = setUp()
			board.hosted.stood(CHAT, "working", 6)
			assert.strictEqual((yield* answer(BEN, RETIRE, {})).status, 403)
			assert.deepStrictEqual(stopped, [], "not stopped for someone else")
			const retired = yield* answer(ADA, RETIRE, {})
			assert.deepStrictEqual([retired.status, JSON.parse(retired.body)], [200, { unstopped: 0 }])
			assert.deepStrictEqual(stopped, ["sesn_1"])
			assert.strictEqual(board.hosted.life(MAX)?._tag, "Retired")
		}),
	)

	it.effect("retires it all the same when the host won't stop a turn, and says how many", () =>
		Effect.gen(function* () {
			const { board, answer, cantStop } = setUp()
			board.hosted.stood(CHAT, "working", 6)
			cantStop.add("sesn_1")
			assert.deepStrictEqual(JSON.parse((yield* answer(ADA, RETIRE, {})).body), { unstopped: 1 })
			assert.strictEqual(board.hosted.life(MAX)?._tag, "Retired")
			assert.isUndefined(board.hosted.byKey("d1"))
		}),
	)

	it.effect("leaves its conversations to read, and takes nothing more in them", () =>
		Effect.gen(function* () {
			const { board, answer, ask, read, sent } = setUp()
			board.hosted.stood(CHAT, "working", 6)
			yield* ask(ADA, { text: "Later", mode: "queue" })
			yield* answer(ADA, RETIRE, {})
			for (const path of ["files", "library", "saved"]) {
				const found = yield* read(ADA, `/api/bots/chats/${CHAT}/${path}`)
				assert.strictEqual(found.status, 200, path)
			}
			assert.strictEqual((yield* read(BEN, `/api/bots/chats/${CHAT}/files`)).status, 404)
			assert.strictEqual(yield* ask(ADA, { text: "Hello?" }), 404)
			// what waited for its turn to end is not sent to it
			assert.isUndefined(board.codeWaiting.next(CHAT))
			assert.deepStrictEqual(sent, [])
		}),
	)
})
