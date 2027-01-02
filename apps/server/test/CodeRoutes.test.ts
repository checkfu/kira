import { digestOf } from "@kira/board/TextDigest"
import type { SentWith } from "@kira/board/SentWith"
import { settingsIn } from "@kira/board/SettingChanged"
import { OLDER_HOST } from "@kira/board/MachineWords"
import { filesBackIn } from "@kira/board/FilesBack"
import { NO_SUCH_TURN, NOTHING_BEFORE, STOP_IT_FIRST } from "../src/FilesBack.ts"
import { makeBoard } from "@kira/board/Board"
import { WORKSPACE } from "@kira/board/Connections"
import { FORM_TOOL, serverFormOf } from "@kira/board/ServerForms"
import { cloudOf, configOf, NO_CLOUD, withUsualMachine } from "@kira/board/CloudEnvironment"
import type { CloudEnvironment } from "@kira/board/CloudEnvironment"
import type { CodeFeedItem } from "@kira/board/CodeFeed"
import { UNSURE_AFTER } from "@kira/board/CodeWaiting"
import { leewayOf, runIn, standingIn } from "@kira/board/CodeSessions"
import { ACTOR_HEADER, AGENT_HEADER } from "@kira/board/Handlers"
import type { PullNow } from "@kira/board/PullMerge"
import { HELD_AT_LIMIT } from "@kira/board/SpendLimits"
import { person } from "@kira/board/Values"
import { toldTo } from "../../../packages/board/test/Told.ts"
import { assert, describe, it } from "@effect/vitest"
import * as Clock from "effect/Clock"
import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import { TestClock } from "effect/testing"
import * as Logger from "effect/Logger"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import { CheckfuError, MachinesUnread, failureOf, feedBody } from "../src/Checkfu.ts"
import type { HostAsk, Picture } from "../src/Checkfu.ts"
import { TURN_GOING } from "../src/HostWork.ts"
import { SourceError } from "../src/ImportJob.ts"
import type { HostFile, HostFolder, HostRun, HostRunDiff, HostSearch } from "../src/HostWork.ts"
import { SAID_PICTURE_MOST, SAID_PICTURES_MOST } from "@kira/wire/Machine"
import { answeredBy, builtOf, withFeeds } from "./Calls.ts"
import { makeCodeFeedGate } from "../src/CodeFeedGate.ts"
import { keepingEnd } from "../src/CodeFeedKeeping.ts"
import { withLeeway } from "../src/CodeLeeway.ts"
import { makeCodeRoutes, WAITED_ITS_TURN, WAITS_ON_A_YES } from "../src/CodeRoutes.ts"
import type { Checkfu } from "../src/CodeRoutes.ts"
import { feedKinds, makeFeedRoutes } from "../src/FeedRoutes.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"

/** What waits on a session's owner, as its page reads it: the calls, and the messages. */
const AsksListed = Schema.Struct({
	asks: Schema.Array(Schema.Struct({ tool: Schema.String })),
	answerable: Schema.Boolean,
})
const WaitingListed = Schema.Struct({
	waiting: Schema.Array(Schema.Struct({ text: Schema.String, state: Schema.String })),
})

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const SESSION = `code_${"a".repeat(32)}`
/** A one-pixel PNG, in base64. */
const DOT =
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYPgPAAEDAQAIicLsAAAAAElFTkSuQmCC"

/** Ada's session with a run attached, Ben a member too, and a Checkfu that keeps what it was sent. */
/** The host's answer for a call its release does not have: `cf_old` is a run on such a host. */
const noRoute = failureOf(
	404,
	JSON.stringify({
		type: "error",
		error: { type: "not_found_error", message: "Route GET /v1/sessions/cf_old not found." },
	}),
)

/** What its first turn cost, as the host says it. */
const FIRST_TURN = { turn: 1, micros: 30_000, unpriced: 1, at: 5 }

interface CodeHost {
	now: PullNow
	fails: boolean
	/** whether the agent service's forks remember their turns */
	forks: boolean
	/** a turn began after the files were looked at: putting them back is refused */
	busy: boolean
	/** the service takes no context for the session's agent */
	deaf: boolean
	/** how its agent's turn stands, when asked */
	turn: "working" | "ready"
}

const setUp = (
	follow: () => Stream.Stream<CodeFeedItem, CheckfuError> = () => Stream.empty,
	planFirst = false,
) => {
	const sql = memory()
	const board = makeBoard(sql)
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BEN, person("ada@example.com", 1))
	board.people.join(BEN, "Ben", person(BEN, 1))
	board.code.host(
		{
			id: SESSION,
			title: "Go",
			prompt: "Build it",
			project: null,
			model: "m",
			...(planFirst ? { planFirst: true } : {}),
		},
		person(ADA, 2),
		"k1",
	)
	/** whether the host takes the tools it is given back, as a test sets it */
	const tools = { takes: true }
	const sent: Array<string> = []
	/** the pictures each message took to the host, in the order sent */
	const pictured: Array<ReadonlyArray<Picture>> = []
	/** what each message asked the host to do with it while the agent works, in the order sent */
	const modes: Array<"steer" | "queue" | null> = []
	/** what went with each message: who wrote it, when kira did */
	const notes: Array<SentWith["kira"] | null> = []
	/** what kira read of what each message names, to go with it: the names, in the order sent */
	const attachedNames: Array<ReadonlyArray<string>> = []
	/** the files named beside each message's words, in the order sent */
	const filesNamed: Array<ReadonlyArray<string>> = []
	/** how the next messages fail, and whether the host took them all the same, as a test sets it */
	const messageFails: Array<{ readonly landed: boolean; readonly status: number }> = []
	const names = new Set<string>()
	/** as the host does: a message under a name it has seen is not taken again */
	const takenOnce = (run: string, text: string, once: string | undefined) => {
		if (once === undefined || !names.has(once)) {
			sent.push(`${run}: ${text}`)
		}
		if (once !== undefined) {
			names.add(once)
		}
	}
	/** what the host's release has, as a test sets it */
	const release = { savesFiles: true }
	/** what the host says the run's turn waits on, as a test sets it */
	const waiting: Array<HostAsk> = []
	/** the run's turns on the host, what each changed, and its workspace's files now, as a test sets them */
	const hostRuns: Array<HostRun> = []
	const hostDiffs = new Map<string, HostRunDiff>()
	const hostFiles = new Map<string, HostFile | "large">()
	/** the folders of its saved workspace by path (a page each, the cursor in its next), and what a search finds */
	const hostFolders = new Map<string, HostFolder>()
	let hostSearch: HostSearch = { matches: [], truncated: false }
	/** the pages and searches the host was asked for, to see that nothing but what was asked goes */
	const hostAsked: Array<string> = []
	/** the environments the host was asked to make for a project's cloud settings, and whether it refuses */
	const hostEnvironments: Array<{ project: string; config: string; id: string }> = []
	let cloudFails = false
	/** whether the host's release takes a machine's size; null when that could not be read */
	let machines: boolean | null = true
	/** each run whose plan-tool calls were answered */
	const plansAnswered: Array<string> = []
	/** the code host, as a merge reads it: how the pull request stands now, or that it can't be read */
	const host: CodeHost = {
		now: {
			repo: "acme/web",
			number: 7,
			stands: "open",
			into: "main",
			head: "b".repeat(40),
			checks: "passing",
			later: "unknown",
		},
		fails: false,
		forks: true,
		busy: false,
		deaf: false,
		turn: "ready",
	}
	const checkfu: Checkfu = {
		models: Effect.succeed(["m"]),
		forks: Effect.sync(() => host.forks),
		latest: () => Effect.sync(() => ({ turn: host.turn, said: null, asks: false })),
		restoreFiles: (run, save) =>
			Effect.suspend(() =>
				host.busy
					? Effect.fail(new CheckfuError({ status: 409, message: "a run going" }))
					: Effect.sync(() => void sent.push(`${run}: files back to ${save}`)),
			),
		tellContext: (run, text, once) =>
			Effect.suspend(() =>
				host.deaf
					? Effect.fail(new CheckfuError({ status: 400, message: "full" }))
					: Effect.sync(() => takenOnce(run, `told: ${text}`, once)),
			),
		environments: Effect.succeed([{ id: "env_1", name: "Node" }]),
		vaultsToPick: Effect.succeed([{ id: "vault_1", name: "GitHub" }]),
		follow,
		liveView: (run) =>
			Effect.succeed({ url: `https://live.example/${run}`, expiresAt: "2026-12-13T00:00:00Z" }),
		// what is sent with a session's first words has its own tests: CodeUploads.test
		attach: () => Effect.die("no file is sent here"),
		dropFile: () => Effect.die("no file is dropped here"),
		attachedFile: () => Effect.succeedNone,
		fileBytes: () => Effect.die("no file is opened here"),
		cloudEnvironment: (project, cloud) =>
			cloudFails || machines === null
				? Effect.fail(
						cloudFails ? new CheckfuError({ status: 500, message: "boom" }) : new MachinesUnread(),
					)
				: Effect.sync(() => {
						const id = `env_${hostEnvironments.length + 1}`
						hostEnvironments.push({ project, config: JSON.stringify(configOf(cloud)), id })
						return { cloud: machines ? cloud : withUsualMachine(cloud), env: id }
					}),
		turnCosts: (_, from) => Effect.succeed(from === null ? [FIRST_TURN] : []),
		answerPlans: (run) =>
			Effect.sync(() => {
				plansAnswered.push(run)
				return { answered: 1, plan: null }
			}),
		// as the host does: no message while the turn waits on a yes
		message: (run, text, pictures = [], once, whileRunning, sentWith) =>
			run === "cf_gone"
				? Effect.fail(new CheckfuError({ status: 404, message: "gone" }))
				: messageFails.length > 0
					? Effect.suspend(() => {
							const { landed, status } = messageFails.shift() ?? { landed: false, status: 500 }
							if (landed) {
								takenOnce(run, text, once)
							}
							return Effect.fail(new CheckfuError({ status, message: "down" }))
						})
					: waiting.length > 0
						? Effect.fail(
								failureOf(
									409,
									JSON.stringify({
										type: "error",
										error: {
											type: "conflict_error",
											message: "The session is awaiting an action.",
											code: "session_awaiting_action",
										},
										request_id: "req_1",
									}),
								),
							)
						: Effect.sync(() => {
								takenOnce(run, text, once)
								pictured.push(pictures)
								modes.push(whileRunning ?? null)
								notes.push(sentWith?.kira ?? null)
								attachedNames.push((sentWith?.attached ?? []).map((item) => item.name))
								filesNamed.push((sentWith?.files ?? []).map((file) => file.name))
								// a host of an older release, which does not know the field
								return text === "old release" ? ("without" as const) : ("asked" as const)
							}),
		interrupt: (run) => Effect.sync(() => void sent.push(`${run}: stop`)),
		end: (run) =>
			run === "cf_gone"
				? Effect.fail(new CheckfuError({ status: 404, message: "gone" }))
				: run === "cf_down"
					? Effect.fail(new CheckfuError({ status: 503, message: "down" }))
					: Effect.sync(() => void sent.push(`${run}: end`)),
		asks: () => Effect.sync(() => [...waiting]),
		unanswered: () => Effect.succeed([]),
		hasRoute: (_method, path) =>
			Effect.sync(() => release.savesFiles || !path.endsWith("/workspace/files")),
		runs: () => Effect.sync(() => [...hostRuns]),
		runDiff: (run, id) =>
			run === "cf_old"
				? Effect.fail(noRoute)
				: Effect.succeed(
						hostDiffs.get(id) ?? { files: [], file_count: 0, patch: "", patch_truncated: false },
					),
		workspaceFile: (run, path) => {
			if (run === "cf_old") {
				return Effect.fail(noRoute)
			}
			const file = hostFiles.get(path)
			return file === "large"
				? Effect.fail(new CheckfuError({ status: 400, message: "too large" }))
				: Effect.succeed(Option.fromUndefinedOr(file))
		},
		workspaceFolder: (run, path, page) =>
			run === "cf_old"
				? Effect.fail(noRoute)
				: Effect.sync(() => {
						hostAsked.push(`folder ${path} ${page ?? ""}`)
						return Option.fromUndefinedOr(
							hostFolders.get(`${path}${page === null ? "" : `@${page}`}`),
						)
					}),
		workspaceSearch: (run, query, path, limit) =>
			run === "cf_old"
				? Effect.fail(noRoute)
				: Effect.sync(() => {
						hostAsked.push(`search ${query} ${path} ${limit}`)
						return hostSearch
					}),
		modelsBeside: () => Effect.succeed(["m", "m2"]),
		compact: (run) =>
			tools.takes
				? Effect.sync(() => {
						sent.push(`${run}: compact`)
						return sent.filter((each) => each === `${run}: compact`).length === 1
					})
				: Effect.fail(new CheckfuError({ status: 409, message: "a turn is running" })),
		runOn: (run, model) =>
			tools.takes
				? Effect.sync(() => void sent.push(`${run}: on ${model}`))
				: Effect.fail(new CheckfuError({ status: 400, message: "no such model" })),
		credentials: () => Effect.succeed([]),
		allow: (run, { mode, asks }) =>
			tools.takes
				? Effect.sync(
						() =>
							void sent.push(
								`${run}: ${mode === "works" ? (asks === "never" ? "tools back" : "tools back, asking") : "tools limited"}`,
							),
					)
				: Effect.fail(new CheckfuError({ status: 409, message: "a turn is running" })),
		answerQuestion: (run, ask, text) =>
			Effect.sync(() => {
				sent.push(`${run}: answer ${ask} (${text})`)
				waiting.splice(
					waiting.findIndex((each) => each.id === ask),
					1,
				)
			}),
		approvePlan: (run, ask, by) =>
			Effect.sync(() => {
				sent.push(`${run}: plan ${ask} approved by ${by}`)
				waiting.splice(
					waiting.findIndex((each) => each.id === ask),
					1,
				)
			}),
		confirm: (run, ask, allow, why) =>
			Effect.sync(() => {
				sent.push(`${run}: ${allow ? "allow" : "deny"} ${ask}${why === null ? "" : ` (${why})`}`)
				waiting.splice(
					waiting.findIndex((each) => each.id === ask),
					1,
				)
			}),
	}
	// what carries a session on is a clock's, not a route's: CodeStandings.test
	const guarded = withLeeway(board, {
		...checkfu,
		carryOn: () => Effect.die("no turn is carried on here"),
	})
	const made = makeCodeRoutes(board, guarded, Effect.void, () =>
		Effect.suspend(() =>
			host.fails
				? Effect.fail(new SourceError({ why: "GitHub couldn't be read." }))
				: Effect.succeed(host.now),
		),
	)
	/** the session's feed is the Worker's: the workspace is asked at its gate, and told what it keeps */
	const routes = withFeeds(
		builtOf(made),
		makeFeedRoutes(
			feedKinds(makeCodeFeedGate(board, checkfu, Effect.void), {
				opening: () => Effect.die("no bot chat's feed is followed here"),
				saw: () => Effect.die("no bot chat's feed is followed here"),
				gone: () => Effect.void,
			}),
			{ follow },
		),
	)
	/** The status a route answers a caller with. */
	const ask = (
		who: string | null,
		method: string,
		path: string,
		body?: unknown,
		more: Readonly<Record<string, string>> = {},
	) =>
		Effect.map(
			answeredBy(
				routes,
				new Request(`http://kira${path}`, {
					method,
					headers: who === null ? {} : { [ACTOR_HEADER]: who, ...more },
					...(body === undefined ? {} : { body: JSON.stringify(body) }),
				}),
			),
			Option.match({ onNone: () => 0, onSome: (response) => response.status }),
		)
	/** What a route answers a caller with, read as JSON. */
	const read = (who: string, path: string) =>
		Effect.flatMap(
			answeredBy(routes, new Request(`http://kira${path}`, { headers: { [ACTOR_HEADER]: who } })),
			Option.match({
				onNone: () => Effect.die("no such route"),
				onSome: (response) => Effect.promise(() => HttpServerResponse.toWeb(response).json()),
			}),
		)
	/** What a route answers with, as JSON (null for no body). */
	const call = (who: string, method: string, path: string, body?: unknown) =>
		Effect.flatMap(
			answeredBy(
				routes,
				new Request(`http://kira${path}`, {
					method,
					headers: { [ACTOR_HEADER]: who },
					...(body === undefined ? {} : { body: JSON.stringify(body) }),
				}),
			),
			Option.match({
				onNone: () => Effect.die("no such route"),
				onSome: (response) =>
					Effect.promise(async () => {
						const web = HttpServerResponse.toWeb(response)
						const text = await web.text()
						return { status: web.status, body: text === "" ? null : JSON.parse(text) }
					}),
			}),
		)
	return {
		release,
		board,
		sql,
		host,
		sent,
		tools,
		messageFails,
		pictured,
		modes,
		notes,
		attachedNames,
		filesNamed,
		ask,
		read,
		call,
		post: (who: string, path: string, body: unknown) => call(who, "POST", path, body),
		waiting,
		routes,
		hostRuns,
		hostDiffs,
		hostFiles,
		hostFolders,
		hostAsked,
		plansAnswered,
		hostEnvironments,
		failCloud: (to: boolean) => {
			cloudFails = to
		},
		setMachines: (to: boolean | null) => {
			machines = to
		},
		setSearch: (found: HostSearch) => {
			hostSearch = found
		},
	}
}

/** One thing the host says happened in a run, as the feed carries it. */
const event = (seq: number, type: string, text = "", at = "2026-01-01T00:00:00Z") =>
	({
		_tag: "Event",
		event: {
			seq,
			id: `e${seq}`,
			type,
			at,
			text,
			tool: null,
			toolId: null,
			kind: null,
			isError: false,
			tokens: 0,
		},
	}) as const

/** A feed's body, as its response carries it. */
const bodyOf = (feed: Stream.Stream<never, CheckfuError>) =>
	Stream.mkString(Stream.decodeText(feedBody("code: the feed", "code_x", feed)))

describe("Code's routes", () => {
	it.effect("are for members: any member reads a session, only its owner speaks to it", () =>
		Effect.gen(function* () {
			const { ask } = setUp()
			const feed = `/api/code/sessions/${SESSION}/feed`
			assert.deepStrictEqual(
				[
					yield* ask(null, "GET", "/api/code/models"),
					yield* ask("eve@example.com", "GET", "/api/code/models"),
					yield* ask(ADA, "GET", "/api/code/models"),
					yield* ask(BEN, "GET", feed),
					yield* ask(ADA, "GET", feed),
					yield* ask(ADA, "GET", "/api/code/sessions/code_nope/feed"),
				],
				[401, 403, 200, 200, 200, 404],
			)
		}),
	)

	it.effect("say whether the host can show saved files, so a page offers them only then", () =>
		Effect.gen(function* () {
			const { read, release } = setUp()
			assert.deepStrictEqual(yield* read(BEN, "/api/code/offers"), { savedFiles: true })
			release.savesFiles = false
			assert.deepStrictEqual(yield* read(BEN, "/api/code/offers"), { savedFiles: false })
		}),
	)

	it.effect("send the comments on a session's changes to its agent as one message, once", () =>
		Effect.gen(function* () {
			const { ask, board, messageFails, notes, sent } = setUp()
			board.code.attach(SESSION, "cf_1", person(ADA, 3), "k2")
			const path = `/api/code/sessions/${SESSION}/comments`
			const write = (id: string, who: string, text: string) =>
				board.codeComments.add(
					{
						id,
						session: SESSION,
						path: "a.ts",
						side: "after",
						from: 2,
						to: 2,
						quoted: "b()",
						text,
					},
					person(who, 4),
					id,
				)
			const states = () =>
				board.codeComments.of(SESSION, person(ADA, 5)).comments.map((each) => each.state._tag)
			write("c1", ADA, "Rename this")
			write("c2", BEN, "And test it")
			// only its owner speaks to its agent
			assert.strictEqual(yield* ask(BEN, "POST", path, { ids: ["c1", "c2"] }), 404)
			assert.strictEqual(
				yield* ask(ADA, "POST", path, {
					ids: ["c1", "c2"],
					reviewed: { c1: digestOf("Rename this"), c2: digestOf("Earlier words") },
				}),
				409,
			)
			assert.deepStrictEqual(sent, [])
			assert.deepStrictEqual(states(), ["Draft", "Draft"])
			// the host said no: nothing arrived, and they are as they were
			messageFails.push({ landed: false, status: 400 })
			assert.strictEqual(yield* ask(ADA, "POST", path, { ids: ["c1", "c2"] }), 502)
			assert.deepStrictEqual(states(), ["Draft", "Draft"])
			// it took them and its answer was lost: not marked sent, since nobody knows
			messageFails.push({ landed: true, status: 504 })
			assert.strictEqual(yield* ask(ADA, "POST", path, { ids: ["c1", "c2"] }), 502)
			assert.deepStrictEqual(states(), ["Sending", "Sending"])
			// pressed again with one more: the first two are not sent twice
			write("c3", ADA, "One more")
			assert.strictEqual(yield* ask(ADA, "POST", path, { ids: ["c1", "c2", "c3"] }), 204)
			assert.deepStrictEqual(states(), ["Sent", "Sent", "Sent"])
			assert.deepStrictEqual(sent, [
				"cf_1: Comments on your changes:\n\n1. a.ts, line 2\n```\nb()\n```\nRename this\n\n2. a.ts, line 2\n```\nb()\n```\nAnd test it",
				"cf_1: A comment on your changes:\n\n1. a.ts, line 2\n```\nb()\n```\nOne more",
			])
			assert.deepStrictEqual(notes, [
				{ kind: "comments", line: "2 comments on its changes" },
				{ kind: "comments", line: "A comment on its changes" },
			])
			assert.strictEqual(yield* ask(ADA, "POST", path, { ids: ["c1", "c2", "c3"] }), 204)
			assert.strictEqual(sent.length, 2)
		}),
	)

	it.effect("send what was written on its pull request at its owner's press, queued and once", () =>
		Effect.gen(function* () {
			const { ask, board, messageFails, modes, sent } = setUp()
			board.code.attach(SESSION, "cf_1", person(ADA, 3), "k2")
			board.projects.create({ id: "p1", title: "Web" }, person(ADA, 3), "p1")
			board.projects.edit("p1", "repo", null, "https://github.com/acme/web", person(ADA, 3), "p1r")
			board.pullRequests.seen(
				{
					repo: "acme/web",
					number: 7,
					title: "Go",
					url: "https://github.com/acme/web/pull/7",
					state: "open",
					body: "",
					branch: `kira/${SESSION}`,
				},
				4,
			)
			board.pullComments.heard(
				{
					repo: "acme/web",
					number: 7,
					id: "comment:1",
					author: "mallory",
					writer: "other",
					verdict: null,
					body: "Rename this",
					path: null,
					line: null,
					url: null,
					did: "written",
				},
				5,
			)
			const path = `/api/code/sessions/${SESSION}/pull-comments`
			const ids = ["acme/web#7/comment:1"]
			const state = () => board.pullComments.of(SESSION).comments[0]?.state._tag
			assert.strictEqual(yield* ask(BEN, "POST", path, { ids }), 404)
			assert.strictEqual(yield* ask(ADA, "POST", path, { ids: [] }), 400)
			const reviewed = { "acme/web#7/comment:1": digestOf("Original text") }
			assert.strictEqual(yield* ask(ADA, "POST", path, { ids, reviewed }), 409)
			assert.strictEqual(state(), "Waiting")
			assert.deepStrictEqual(sent, [])
			messageFails.push({ landed: false, status: 400 })
			assert.strictEqual(yield* ask(ADA, "POST", path, { ids }), 502)
			assert.strictEqual(state(), "Waiting")
			messageFails.push({ landed: true, status: 504 })
			assert.strictEqual(yield* ask(ADA, "POST", path, { ids }), 502)
			assert.strictEqual(state(), "Sending")
			assert.strictEqual(
				yield* ask(ADA, "POST", path, {
					ids,
					reviewed: { "acme/web#7/comment:1": digestOf("Rename this") },
				}),
				204,
			)
			assert.strictEqual(state(), "Sent")
			assert.strictEqual(sent.length, 1)
			assert.include(sent[0] ?? "", "mallory wrote:\n> Rename this")
			assert.strictEqual(modes.at(-1), "queue")
		}),
	)

	/** A session with its pull request, and a code host that says it stands as `host` does. */
	const toMerge = () => {
		const made = setUp()
		const { board } = made
		board.code.attach(SESSION, "cf_1", person(ADA, 3), "k2")
		board.projects.create({ id: "p1", title: "Web" }, person(ADA, 3), "p1")
		board.projects.edit("p1", "repo", null, "https://github.com/acme/web", person(ADA, 3), "p1r")
		board.code.edit(SESSION, "project", null, "p1", person(ADA, 3), "p1s")
		board.pullRequests.seen(
			{
				repo: "acme/web",
				number: 7,
				title: "Go",
				url: "https://github.com/acme/web/pull/7",
				state: "open",
				body: "",
				branch: `kira/${SESSION}`,
				head: OLD,
			},
			4,
		)
		// what kira heard last: its checks passed, on a commit that may be old
		board.pullRequests.checked(
			{
				repo: "acme/web",
				sha: OLD,
				name: "test",
				status: "completed",
				conclusion: "success",
				url: null,
			},
			5,
		)
		return { ...made, path: `/api/code/sessions/${SESSION}/merge` }
	}
	const OLD = "a".repeat(40)
	const HEAD = "b".repeat(40)
	const PULL = "acme/web#7"

	it.effect("tell its agent to merge at its owner's press, at the commit they were shown", () =>
		Effect.gen(function* () {
			const { ask, board, host, modes, notes, path, sent } = toMerge()
			assert.strictEqual(yield* ask(ADA, "GET", `${path}?pull=acme%2Fweb%237`), 200)
			// only its owner, and only a pull request of this session
			assert.strictEqual(yield* ask(BEN, "GET", `${path}?pull=acme%2Fweb%237`), 404)
			assert.strictEqual(yield* ask(BEN, "POST", path, { pull: PULL, head: HEAD }), 404)
			assert.strictEqual(yield* ask(ADA, "POST", path, { pull: "acme/web#8", head: HEAD }), 404)
			assert.strictEqual(yield* ask(ADA, "POST", path, { pull: PULL }), 400)
			assert.deepStrictEqual(sent, [])
			assert.strictEqual(yield* ask(ADA, "POST", path, { pull: PULL, head: HEAD }), 204)
			assert.include(
				sent[0] ?? "",
				`\`gh pr merge 7 --repo acme/web --squash --match-head-commit ${HEAD}\``,
			)
			assert.strictEqual(modes.at(-1), "queue")
			assert.deepStrictEqual(notes, [{ kind: "merge", line: "Asked to merge pull request #7" }])
			board.projects.edit("p1", "merge_method", null, "rebase", person(ADA, 8), "p1m")
			assert.strictEqual(yield* ask(ADA, "POST", path, { pull: PULL, head: HEAD }), 204)
			assert.include(sent[1] ?? "", "--rebase")
			host.now = { ...host.now, stands: "merged" }
			assert.strictEqual(yield* ask(ADA, "POST", path, { pull: PULL, head: HEAD }), 409)
			assert.strictEqual(sent.length, 2)
		}),
	)

	it.effect("has its agent leave it to the code host while checks run, where the host waits", () =>
		Effect.gen(function* () {
			const { ask, host, notes, path, sent } = toMerge()
			const press = ask(ADA, "POST", path, { pull: PULL, head: HEAD, later: true })
			// its checks passed since: nothing to wait for, and not what they said yes to
			host.now = { ...host.now, later: "can" }
			assert.strictEqual(yield* press, 409)
			for (const later of ["set", "not_allowed", "not_waited", "unknown"] as const) {
				host.now = { ...host.now, checks: "running", later }
				assert.strictEqual(yield* press, 409, later)
			}
			assert.deepStrictEqual(sent, [])
			host.now = { ...host.now, later: "can" }
			assert.strictEqual(yield* press, 204)
			assert.include(
				sent[0] ?? "",
				`\`gh pr merge 7 --repo acme/web --squash --auto --match-head-commit ${HEAD}\``,
			)
			assert.deepStrictEqual(notes, [
				{ kind: "merge", line: "Asked to merge pull request #7 when its checks pass" },
			])
		}),
	)

	it.effect("refuses a different destination or merge method even at the same commit", () =>
		Effect.gen(function* () {
			const { ask, path, sent } = toMerge()
			const press = (into: string, method: string) =>
				ask(ADA, "POST", path, { pull: PULL, head: HEAD, into, method })
			assert.strictEqual(yield* press("release", "squash"), 409)
			assert.strictEqual(yield* press("main", "rebase"), 409)
			assert.deepStrictEqual(sent, [])
			assert.strictEqual(yield* press("main", "squash"), 204)
		}),
	)

	it.effect("merge nothing when somebody pushed since its owner looked", () =>
		Effect.gen(function* () {
			const { ask, host, path, sent } = toMerge()
			host.now = { ...host.now, head: "c".repeat(40) }
			assert.strictEqual(yield* ask(ADA, "POST", path, { pull: PULL, head: HEAD }), 409)
			// nor at the commit kira remembers
			assert.strictEqual(yield* ask(ADA, "POST", path, { pull: PULL, head: OLD }), 409)
			assert.deepStrictEqual(sent, [])
		}),
	)

	it.effect("merge nothing for an app, though it has its owner's sign-in", () =>
		Effect.gen(function* () {
			const { ask, path, sent } = toMerge()
			const agent = { [AGENT_HEADER]: "agent_1" }
			assert.strictEqual(yield* ask(ADA, "POST", path, { pull: PULL, head: HEAD }, agent), 403)
			assert.deepStrictEqual(sent, [])
		}),
	)

	it.effect(
		"merge nothing the code host can't be asked about, nor past checks nobody said yes to",
		() =>
			Effect.gen(function* () {
				const { ask, host, path, sent } = toMerge()
				const press = (anyway?: "failing" | "running") =>
					ask(ADA, "POST", path, { pull: PULL, head: HEAD, ...(anyway ? { anyway } : {}) })
				host.now = { ...host.now, checks: "failing" }
				assert.strictEqual(yield* press(), 409)
				// they said yes to checks still running, and those have failed since
				assert.strictEqual(yield* press("running"), 409)
				host.fails = true
				assert.strictEqual(yield* press("failing"), 502)
				assert.deepStrictEqual(sent, [])
				host.fails = false
				assert.strictEqual(yield* press("failing"), 204)
				assert.strictEqual(sent.length, 1)
			}),
	)

	it.effect("leave comments unsent while the session's turn waits on a yes", () =>
		Effect.gen(function* () {
			const { ask, board, sent, waiting } = setUp()
			board.code.attach(SESSION, "cf_1", person(ADA, 3), "k2")
			board.codeComments.add(
				{
					id: "c1",
					session: SESSION,
					path: "a.ts",
					side: "after",
					from: 1,
					to: 1,
					quoted: "",
					text: "No",
				},
				person(ADA, 4),
				"c1",
			)
			waiting.push({ id: "t1", tool: "bash", input: "ls" })
			assert.strictEqual(
				yield* ask(ADA, "POST", `/api/code/sessions/${SESSION}/comments`, { ids: ["c1"] }),
				409,
			)
			assert.deepStrictEqual(sent, [])
			assert.strictEqual(
				board.codeComments.of(SESSION, person(ADA, 5)).comments[0]?.state._tag,
				"Draft",
			)
		}),
	)

	// SEEN on a stage whose host answered 404: a failed session's page asked for its feed about
	// once a second for ever, and each ask went to the host and logged a trace.
	it.effect("do not ask the host for the feed of a session whose run went away there", () =>
		Effect.gen(function* () {
			let asked = 0
			const { board, ask } = setUp(() => {
				asked += 1
				return Stream.fail(new CheckfuError({ status: 404, message: "gone" }))
			})
			board.code.attach(SESSION, "cf_1", person(ADA, 3), "k2")
			board.code.finished(SESSION, 4, "failed")
			assert.strictEqual(yield* ask(ADA, "GET", `/api/code/sessions/${SESSION}/feed`), 200)
			assert.strictEqual(asked, 0)
			// one that finished still has its run there, and what it said is read from it
			const other = setUp(() => {
				asked += 1
				return Stream.empty
			})
			other.board.code.attach(SESSION, "cf_1", person(ADA, 3), "k2")
			other.board.code.finished(SESSION, 4, "finished")
			yield* other.ask(ADA, "GET", `/api/code/sessions/${SESSION}/feed`)
			assert.strictEqual(asked, 1)
		}),
	)

	it.effect(
		"end a feed the host would not give with a line that says so, and log one line for it",
		() => {
			const logged: Array<string> = []
			return Effect.gen(function* () {
				const gone = yield* bodyOf(Stream.fail(new CheckfuError({ status: 404, message: "gone" })))
				assert.include(gone, "event: Broke")
				assert.include(gone, '{"_tag":"Broke","status":404}')
				// the host's own word that it has no such run, which a wrong address or a proxy never says
				const forgot = yield* bodyOf(
					Stream.fail(
						new CheckfuError({
							status: 404,
							message: "Session sesn_1 not found.",
							note: { type: "not_found_error" },
						}),
					),
				)
				assert.include(forgot, '{"_tag":"Broke","status":410}')
				// a defect has no status of the host's
				assert.include(yield* bodyOf(Stream.die("boom")), '{"_tag":"Broke","status":0}')
				// a feed that only ends says nothing more
				assert.strictEqual(yield* bodyOf(Stream.empty), "")
				// the session and the host's status, and no trace: the same line comes on every ask
				assert.deepStrictEqual(logged, [
					'["code: the feed broke",{"session":"code_x","status":404}]',
					'["code: the feed broke",{"session":"code_x","status":410}]',
					'["code: the feed broke before the host answered",{"session":"code_x"}]',
				])
			}).pipe(
				Effect.provide(
					Logger.layer([Logger.make(({ message }) => void logged.push(JSON.stringify(message)))]),
				),
			)
		},
	)

	// a chat with a bot lives in the sessions' table too: it is its person's, never one of Code's
	it.effect("find no session for a chat with a bot, for its person or anyone else", () =>
		Effect.gen(function* () {
			const { board, ask } = setUp()
			const bot = `agent_${"b".repeat(32)}`
			const chat = `chat_${"c".repeat(32)}`
			board.hosted.make(
				{ id: bot, name: "Max", emoji: "🦊", instructions: "Keep my week tidy." },
				person(ADA, 2),
				"https://kira-door-x.example.workers.dev",
			)
			board.hosted.startChat({ id: chat, bot, text: "Plan my week" }, person(ADA, 3))
			board.hosted.attach(chat, "cf_chat", 4)
			assert.deepStrictEqual(
				[
					yield* ask(BEN, "GET", `/api/code/sessions/${chat}/feed`),
					yield* ask(ADA, "GET", `/api/code/sessions/${chat}/feed`),
					yield* ask(BEN, "POST", `/api/code/sessions/${chat}/messages`, { text: "hi" }),
					yield* ask(ADA, "POST", `/api/code/sessions/${chat}/messages`, { text: "hi" }),
					yield* ask(ADA, "POST", `/api/code/sessions/${chat}/end`),
				],
				// no route of Code's takes a chat's id at all
				[0, 0, 0, 0, 0],
			)
			// and the sessions Code reads leave it out, should one ever be asked for by its id
			assert.isUndefined(board.code.get(chat))
			assert.deepStrictEqual(
				board.code.list(null, {}, { take: 10 }).entries.map((each) => each.id),
				[SESSION],
			)
		}),
	)

	it.effect(
		"end a run for its owner alone, once it has one; asked again it answers the same, and lists then say it ended",
		() =>
			Effect.gen(function* () {
				const { board, sent, ask } = setUp()
				const path = `/api/code/sessions/${SESSION}/end`
				const ended = (id: string) => {
					const life = board.code.get(id)?.life
					return life?._tag === "Ended"
				}
				// still starting: nothing to end yet
				assert.strictEqual(yield* ask(ADA, "POST", path), 409)
				board.code.attach(SESSION, "cf_1", person(ADA, 3), "k2")
				// another member may read it, not end it; nobody signed out may
				assert.strictEqual(yield* ask(BEN, "POST", path), 404)
				assert.strictEqual(yield* ask(null, "POST", path), 401)
				assert.isFalse(ended(SESSION))
				assert.strictEqual(yield* ask(ADA, "POST", path), 204)
				assert.isTrue(ended(SESSION))
				// its owner stopped it, and asked again it still says so
				assert.strictEqual(board.code.get(SESSION)?.endedWhy, "stopped")
				assert.strictEqual(yield* ask(ADA, "POST", path), 204)
				assert.strictEqual(board.code.get(SESSION)?.endedWhy, "stopped")
				assert.deepStrictEqual(sent, ["cf_1: end"])
				// a run the host no longer has is ended all the same; a host that is down ends nothing
				board.code.host({ id: "code_b", title: "Go", prompt: "Hi" }, person(ADA, 4), "k3")
				board.code.attach("code_b", "cf_gone", person(ADA, 5), "k4")
				assert.strictEqual(yield* ask(ADA, "POST", "/api/code/sessions/code_b/end"), 204)
				assert.isTrue(ended("code_b"))
				board.code.host({ id: "code_c", title: "Go", prompt: "Hi" }, person(ADA, 6), "k5")
				board.code.attach("code_c", "cf_down", person(ADA, 7), "k6")
				assert.strictEqual(yield* ask(ADA, "POST", "/api/code/sessions/code_c/end"), 502)
				assert.isFalse(ended("code_c"))
			}),
	)

	it.effect("list the host's environments and vaults for members, by id and name only", () =>
		Effect.gen(function* () {
			const { ask } = setUp()
			assert.strictEqual(yield* ask(null, "GET", "/api/code/environments"), 401)
			assert.strictEqual(yield* ask(null, "GET", "/api/code/vaults"), 401)
			assert.strictEqual(yield* ask(BEN, "GET", "/api/code/environments"), 200)
			assert.strictEqual(yield* ask(BEN, "GET", "/api/code/vaults"), 200)
		}),
	)

	// CODE-23: the agent's question, with choices, waits for the session's owner's answer
	it.effect(
		"hold the agent's question for its owner's answer, sent once, and refuse another's",
		() =>
			Effect.gen(function* () {
				const { board, sent, ask, call, waiting } = setUp()
				board.code.attach(SESSION, "cf_1", person(ADA, 3), "k2")
				board.code.stood(SESSION, "waiting", 4)
				waiting.push({
					id: "sevt_q",
					tool: "ask",
					input: JSON.stringify({ question: "Which branch?", choices: ["main", "dev"] }),
				})
				const path = `/api/code/sessions/${SESSION}/asks`
				// listed for anyone to read, answerable by its owner alone
				const listed = yield* call(BEN, "GET", path)
				const { asks, answerable } = yield* Schema.decodeUnknownEffect(AsksListed)(listed.body)
				assert.deepStrictEqual([asks.map((each) => each.tool), answerable], [["ask"], false])
				assert.strictEqual(yield* ask(BEN, "POST", `${path}/sevt_q`, { answer: "main" }), 404)
				// an answer says something, and a yes or no is not an answer to a question
				assert.strictEqual(yield* ask(ADA, "POST", `${path}/sevt_q`, { answer: "  " }), 400)
				assert.strictEqual(yield* ask(ADA, "POST", `${path}/sevt_q`, { allow: true }), 400)
				assert.strictEqual(yield* ask(ADA, "POST", `${path}/sevt_q`, { answer: "main" }), 204)
				assert.deepStrictEqual(sent, ["cf_1: answer sevt_q (main)"])
				// once: it is no longer waiting on it
				assert.strictEqual(yield* ask(ADA, "POST", `${path}/sevt_q`, { answer: "dev" }), 409)
				assert.strictEqual(sent.length, 1)
			}),
	)

	it.effect("give a connected server's form to its owner alone, to answer or decline", () =>
		Effect.gen(function* () {
			const { board, sent, ask, waiting } = setUp()
			board.code.attach(SESSION, "cf_1", person(ADA, 3), "k2")
			const server = "https://air.example.com/mcp"
			board.connections.start({ id: "c1", owner: WORKSPACE, server }, person(ADA, 4), "k-air")
			const form = serverFormOf("book", {
				input_requests: {
					a: {
						method: "elicitation/create",
						params: {
							message: "Which seat?",
							requestedSchema: { type: "object", properties: { seat: { type: "string" } } },
						},
					},
				},
			})
			assert.isDefined(form)
			const held = { tool: FORM_TOOL, input: "", server: "app_0000000000c1", form }
			waiting.push({ id: "sevt_f", ...held }, { id: "sevt_g", ...held })
			const path = `/api/code/sessions/${SESSION}/asks`
			const seat = { form: { action: "accept", values: { "0-0": "12A" } } }
			assert.strictEqual(yield* ask(BEN, "POST", `${path}/sevt_f`, seat), 404)
			// an older page's yes is no answer to it
			assert.strictEqual(yield* ask(ADA, "POST", `${path}/sevt_f`, { allow: true }), 400)
			assert.strictEqual(yield* ask(ADA, "POST", `${path}/sevt_f`, seat), 204)
			const no = { form: { action: "decline" } }
			assert.strictEqual(yield* ask(ADA, "POST", `${path}/sevt_g`, no), 204)
			assert.deepStrictEqual(sent, [
				'cf_1: answer sevt_f ({"action":"accept","content":{"seat":"12A"}})',
				'cf_1: answer sevt_g ({"action":"decline"})',
			])
		}),
	)

	it.effect("skip a waiting question when a message is sent instead, but not a held command", () =>
		Effect.gen(function* () {
			const { board, sent, ask, waiting } = setUp()
			board.code.attach(SESSION, "cf_1", person(ADA, 3), "k2")
			board.code.stood(SESSION, "waiting", 4)
			waiting.push({ id: "sevt_q", tool: "ask", input: JSON.stringify({ question: "Which?" }) })
			const messages = `/api/code/sessions/${SESSION}/messages`
			assert.strictEqual(yield* ask(ADA, "POST", messages, { text: "go with main" }), 204)
			assert.deepStrictEqual(sent, [
				"cf_1: answer sevt_q (Skipped: see the next message)",
				"cf_1: go with main",
			])
			// a command waiting on a yes is no question: nothing is skipped for it
			sent.length = 0
			waiting.push(
				{ id: "sevt_b", tool: "bash", input: "ls" },
				{ id: "sevt_q2", tool: "ask", input: JSON.stringify({ question: "Which?" }) },
			)
			yield* ask(ADA, "POST", messages, { text: "hello" })
			assert.notInclude(sent.join("|"), "Skipped")
		}),
	)

	it.effect("a lost reply never lets the same message skip the agent's next question or plan", () =>
		Effect.gen(function* () {
			const { ask, board, messageFails, sent, waiting } = setUp()
			board.code.attach(SESSION, "cf_1", person(ADA, 3), "k2")
			const messages = `/api/code/sessions/${SESSION}/messages`
			const body = { text: "Fix it", said: "a1b2.0" }
			messageFails.push({ landed: true, status: 504 })
			assert.strictEqual(yield* ask(ADA, "POST", messages, body), 502)
			board.code.stood(SESSION, "waiting", 4)
			waiting.push(
				{ id: "sevt_next", tool: "ask", input: "{}" },
				{ id: "sevt_plan", tool: "propose_plan", input: "{}" },
			)
			const replay = yield* ask(ADA, "POST", messages, body)
			assert.deepStrictEqual(sent, ["cf_1: Fix it"])
			assert.deepStrictEqual(
				waiting.map(({ id }) => id),
				["sevt_next", "sevt_plan"],
			)
			assert.strictEqual(replay, 409)
			assert.strictEqual(yield* ask(ADA, "POST", messages, { ...body, said: "a1b2.1" }), 204)
			assert.deepStrictEqual(waiting, [])
		}),
	)

	it.effect("a retry respects edits and take-backs even after the agent comes to rest", () =>
		Effect.gen(function* () {
			const { ask, board, call, sent } = setUp()
			board.code.attach(SESSION, "cf_1", person(ADA, 3), "k2")
			board.code.stood(SESSION, "working", 4)
			const base = `/api/code/sessions/${SESSION}`
			const original = { text: "First", mode: "queue", said: "a1b2.0" }
			const post = () => call(ADA, "POST", base + "/messages", original)
			const first = yield* post()
			const path = `${base}/waiting/${first.body.queued}`
			assert.strictEqual(yield* ask(ADA, "PATCH", path, { was: "First", text: "Second" }), 204)
			board.code.stood(SESSION, "idle", 5)
			assert.deepStrictEqual(yield* post(), first)
			assert.deepStrictEqual(sent, [])
			assert.strictEqual(yield* ask(ADA, "DELETE", path, { was: "Second" }), 204)
			board.code.stood(SESSION, "working", 6)
			assert.deepStrictEqual(yield* post(), first)
			assert.deepStrictEqual(board.codeWaiting.list(SESSION, person(ADA, 7)), [])
		}),
	)

	it.effect("a message sent again after no answer came is taken once, now or in the queue", () =>
		Effect.gen(function* () {
			const { ask, board, call, messageFails, sent } = setUp()
			board.code.attach(SESSION, "cf_1", person(ADA, 3), "k2")
			const messages = `/api/code/sessions/${SESSION}/messages`
			const said = "a1b2.0"
			// the agent service took it, and its answer was lost
			messageFails.push({ landed: true, status: 504 })
			assert.strictEqual(yield* ask(ADA, "POST", messages, { text: "Fix it", said }), 502)
			assert.strictEqual(yield* ask(ADA, "POST", messages, { text: "Fix it", said }), 204)
			assert.deepStrictEqual(sent, ["cf_1: Fix it"])
			// the same words under another name are another message
			assert.strictEqual(yield* ask(ADA, "POST", messages, { text: "Fix it", said: "a1b2.1" }), 204)
			assert.lengthOf(sent, 2)
			// one that waits its turn is in the queue once
			board.code.stood(SESSION, "working", 6)
			const wait = { text: "Then this", mode: "queue", said: "a1b2.2" }
			const first = yield* call(ADA, "POST", messages, wait)
			const second = yield* call(ADA, "POST", messages, wait)
			assert.strictEqual(first.body.queued, second.body.queued)
			assert.lengthOf(board.codeWaiting.list(SESSION, person(ADA, 7)), 1)
		}),
	)

	// KIR-840: what a message names of kira goes with it, read for its sender
	describe("a message that names an issue or a doc of kira", () => {
		const named = () => {
			const made = setUp()
			made.board.code.attach(SESSION, "cf_1", person(ADA, 3), "k2")
			made.board.issues.file({ id: "i1", title: "Login breaks" }, person(ADA, 4), "i1")
			return made
		}
		it.effect(
			"sends the edited queue entry with its original files and only the new references",
			() =>
				Effect.gen(function* () {
					const { board, call, ask, attachedNames, filesNamed, sent } = named()
					board.issues.file({ id: "i2", title: "Next" }, person(ADA, 5), "i2")
					board.code.stood(SESSION, "working", 6)
					const base = `/api/code/sessions/${SESSION}`
					const was = "Fix KIR-1"
					const { body } = yield* call(ADA, "POST", base + "/messages", {
						text: was,
						mode: "queue",
						attached: [{ name: "shot.png", size: 9, path: "/mnt/session/uploads/a/shot.png" }],
					})
					const path = `${base}/waiting/${body.queued}`
					const edit = { was, text: "Fix KIR-2" }
					assert.strictEqual(yield* ask(BEN, "PATCH", path, edit), 404)
					assert.strictEqual(yield* ask(ADA, "PATCH", path, { was, text: "Fix KIR-77" }), 409)
					assert.strictEqual(yield* ask(ADA, "PATCH", path, edit), 204)
					assert.strictEqual(yield* ask(ADA, "PATCH", path, edit), 409)
					assert.strictEqual(yield* ask(ADA, "DELETE", path, { was }), 409)
					assert.strictEqual(yield* ask(ADA, "POST", path + "/send"), 204)
					assert.deepStrictEqual(sent, ["cf_1: Fix KIR-2"])
					assert.deepStrictEqual(attachedNames, [["KIR-2"]])
					assert.deepStrictEqual(filesNamed, [["shot.png"]])
				}),
		)
		it.effect("brings what it names with it, and says so in the feed", () =>
			Effect.gen(function* () {
				const { ask, attachedNames, sent } = named()
				assert.strictEqual(
					yield* ask(ADA, "POST", `/api/code/sessions/${SESSION}/messages`, {
						text: "Fix KIR-1 first",
					}),
					204,
				)
				assert.deepStrictEqual(sent, ["cf_1: Fix KIR-1 first"])
				assert.deepStrictEqual(attachedNames, [["KIR-1"]])
			}),
		)

		it.effect("is turned away in words, and nothing is sent, when it names what is not there", () =>
			Effect.gen(function* () {
				const { call, attachedNames, sent } = named()
				const answer = yield* call(ADA, "POST", `/api/code/sessions/${SESSION}/messages`, {
					text: "Fix KIR-1 and KIR-77",
				})
				assert.strictEqual(answer.status, 409)
				assert.include(JSON.stringify(answer.body), "KIR-77 isn't here")
				assert.deepStrictEqual(sent, [])
				assert.deepStrictEqual(attachedNames, [])
			}),
		)

		// KIR-835: a picture sent to a session is kept as a file, named beside the words
		it.effect("goes with the files its person gave the session, named beside its words", () =>
			Effect.gen(function* () {
				const { ask, filesNamed } = named()
				assert.strictEqual(
					yield* ask(ADA, "POST", `/api/code/sessions/${SESSION}/messages`, {
						text: "What is wrong here?",
						attached: [{ name: "shot.png", size: 9, path: "/mnt/session/uploads/a/shot.png" }],
					}),
					204,
				)
				assert.deepStrictEqual(filesNamed, [["shot.png"]])
			}),
		)

		it.effect("names nothing of what only looks like a key, and goes as it always did", () =>
			Effect.gen(function* () {
				const { ask, attachedNames, sent } = named()
				assert.strictEqual(
					yield* ask(ADA, "POST", `/api/code/sessions/${SESSION}/messages`, {
						text: "Use UTF-8",
					}),
					204,
				)
				assert.deepStrictEqual(sent, ["cf_1: Use UTF-8"])
				assert.deepStrictEqual(attachedNames, [[]])
			}),
		)
	})

	it.effect("makes a conversation shorter for its owner alone, once there is enough of it", () =>
		Effect.gen(function* () {
			const path = `/api/code/sessions/${SESSION}/compact`
			const { ask, board, sent } = setUp()
			board.code.attach(SESSION, "cf_1", person(ADA, 3), "k2")
			board.code.stood(SESSION, "idle", 4)
			assert.strictEqual(yield* ask(BEN, "POST", path, {}), 404)
			assert.deepStrictEqual(sent, [])
			assert.strictEqual(yield* ask(ADA, "POST", path, {}), 204)
			// nothing more to shorten: said, and no second line of it
			assert.strictEqual(yield* ask(ADA, "POST", path, {}), 409)
			assert.deepStrictEqual(
				settingsIn(board.history("code_session", SESSION)).map(({ set }) => set),
				[{ _tag: "Compacted" }],
			)
		}),
	)

	describe("the model a session runs on", () => {
		const path = `/api/code/sessions/${SESSION}/model`
		const going = (state: "working" | "idle") => {
			const made = setUp()
			made.board.code.attach(SESSION, "cf_1", person(ADA, 3), "k2")
			made.board.code.stood(SESSION, state, 4)
			const stands = () => {
				const session = made.board.code.get(SESSION)
				return [session?.model, session?.nextModel]
			}
			const said = () =>
				settingsIn(made.board.history("code_session", SESSION)).map(({ set }) => set)
			return { ...made, stands, said }
		}
		it.effect("changes at once while it rests, for its owner alone, and its history says so", () =>
			Effect.gen(function* () {
				const { ask, sent, stands, said } = going("idle")
				assert.strictEqual(yield* ask(BEN, "POST", path, { model: "m2" }), 404)
				assert.strictEqual(yield* ask(ADA, "POST", path, {}), 400)
				// another provider's: its key would not pay for it
				assert.strictEqual(yield* ask(ADA, "POST", path, { model: "other/m" }), 409)
				assert.deepStrictEqual(said(), [])
				assert.strictEqual(yield* ask(ADA, "POST", path, { model: "m2" }), 204)
				assert.deepStrictEqual(stands(), ["m2", null])
				assert.deepStrictEqual(sent, ["cf_1: on m2"])
				assert.deepStrictEqual(said(), [{ _tag: "Model", model: "m2", from: "m" }])
			}),
		)
		it.effect("waits for the turn to be over while one runs, and can be taken back", () =>
			Effect.gen(function* () {
				const { ask, sent, stands } = going("working")
				assert.strictEqual(yield* ask(ADA, "POST", path, { model: "m2" }), 204)
				assert.deepStrictEqual(stands(), ["m", "m2"])
				assert.strictEqual(yield* ask(ADA, "POST", path, { model: "m" }), 204)
				assert.deepStrictEqual(stands(), ["m", null])
				assert.deepStrictEqual(sent, [])
			}),
		)
		it.effect("stays the one it was where the service will not take the other, and says so", () =>
			Effect.gen(function* () {
				const { ask, stands, said, tools } = going("idle")
				tools.takes = false
				assert.strictEqual(yield* ask(ADA, "POST", path, { model: "m2" }), 502)
				assert.deepStrictEqual(stands(), ["m", null])
				assert.deepStrictEqual(said(), [{ _tag: "ModelRefused", model: "m2" }])
			}),
		)
	})

	describe("how much a session may do by itself", () => {
		const path = `/api/code/sessions/${SESSION}/leeway`
		const going = (state: "working" | "waiting" | "idle") => {
			const made = setUp()
			made.board.code.attach(SESSION, "cf_1", person(ADA, 3), "k2")
			made.board.code.stood(SESSION, state, 4)
			const stands = () => {
				const session = made.board.code.get(SESSION)
				return session === undefined ? [] : [leewayOf(session), session.nextLeeway]
			}
			return { ...made, stands }
		}
		it.effect("changes at once while it rests, for its owner alone", () =>
			Effect.gen(function* () {
				const { ask, sent, stands } = going("idle")
				assert.strictEqual(yield* ask(BEN, "POST", path, { to: "plans_first" }), 404)
				assert.strictEqual(yield* ask(ADA, "POST", path, { to: "anything" }), 400)
				assert.deepStrictEqual(stands(), ["works", null])
				assert.strictEqual(yield* ask(ADA, "POST", path, { to: "plans_first" }), 204)
				assert.deepStrictEqual(stands(), ["plans_first", null])
				assert.strictEqual(yield* ask(ADA, "POST", path, { to: "asks_first" }), 204)
				assert.deepStrictEqual(stands(), ["asks_first", null])
				assert.deepStrictEqual(
					sent.filter((line) => line.startsWith("cf_1: tools")),
					["cf_1: tools limited", "cf_1: tools back, asking"],
				)
			}),
		)
		it.effect("waits for the turn to be over while one runs, and can be taken back", () =>
			Effect.gen(function* () {
				for (const state of ["working", "waiting"] as const) {
					const { ask, sent, stands } = going(state)
					assert.strictEqual(yield* ask(ADA, "POST", path, { to: "plans_first" }), 204)
					assert.deepStrictEqual(stands(), ["works", "plans_first"])
					assert.strictEqual(yield* ask(ADA, "POST", path, { to: "works" }), 204)
					assert.deepStrictEqual(stands(), ["works", null])
					assert.deepStrictEqual(sent, [])
				}
			}),
		)
		it.effect("is as it was when the host would not take it, and says so", () =>
			Effect.gen(function* () {
				const { ask, tools, stands } = going("idle")
				tools.takes = false
				assert.strictEqual(yield* ask(ADA, "POST", path, { to: "plans_first" }), 502)
				assert.deepStrictEqual(stands(), ["works", null])
			}),
		)
		it.effect("holds a message back until the host has a change that was made meanwhile", () =>
			Effect.gen(function* () {
				const { ask, board, sent, tools } = going("idle")
				board.code.moveNext(SESSION, "plans_first")
				tools.takes = false
				const message = `/api/code/sessions/${SESSION}/messages`
				assert.strictEqual(yield* ask(ADA, "POST", message, { text: "Go on" }), 502)
				assert.deepStrictEqual(sent, [])
				tools.takes = true
				yield* ask(ADA, "POST", message, { text: "Go on" })
				assert.strictEqual(sent[0], "cf_1: tools limited")
				assert.strictEqual(sent.at(-1), "cf_1: Go on")
			}),
		)
	})

	// CODE-24: planning ends only when its person approves, and the tools go back before the answer
	describe("a session started to plan first", () => {
		const plan = {
			id: "sevt_p",
			tool: "propose_plan",
			input: JSON.stringify({ plan: "1. Read the form\n2. Fix it" }),
		}
		const planning = (take = true) => {
			const made = setUp(() => Stream.empty, true)
			made.board.code.attach(SESSION, "cf_1", person(ADA, 3), "k2")
			made.board.code.stood(SESSION, "waiting", 4)
			made.waiting.push(plan)
			made.tools.takes = take
			return made
		}
		const path = `/api/code/sessions/${SESSION}/asks/sevt_p`

		it.effect(
			"approves: it is given its tools back first, then planning ends, then the call is answered",
			() =>
				Effect.gen(function* () {
					const { board, sent, ask } = planning()
					assert.strictEqual(board.code.get(SESSION)?.mode, "plans_first")
					assert.strictEqual(yield* ask(ADA, "POST", path, { decision: "approve" }), 204)
					assert.deepStrictEqual(sent, ["cf_1: tools back", "cf_1: plan sevt_p approved by Ada"])
					assert.notStrictEqual(board.code.get(SESSION)?.mode, "plans_first")
				}),
		)

		it.effect(
			"an earlier turn's rest, read over as a page opens, sends no go-ahead into the turn that runs",
			() =>
				Effect.gen(function* () {
					// a response is read on the real clock, and only a rest of the last minute counts
					const real = yield* TestClock.withLive(Clock.currentTimeMillis)
					const rest = (at: number) =>
						Stream.succeed({
							_tag: "Event" as const,
							event: {
								seq: 3,
								id: "e3",
								type: "session.status_idle",
								at: DateTime.formatIso(DateTime.makeUnsafe(at)),
								text: "end_turn",
								tool: null,
								toolId: null,
								kind: null,
								isError: false,
								tokens: 0,
							},
						})
					const { board, host, routes, sent } = setUp(() => rest(real - 1000), true)
					/** A page opens and reads the feed to its end. */
					const opens = Effect.flatMap(
						answeredBy(
							routes,
							new Request(`http://kira/api/code/sessions/${SESSION}/feed`, {
								headers: { [ACTOR_HEADER]: ADA },
							}),
						),
						Option.match({
							onNone: () => Effect.die("no such route"),
							onSome: (response) => Effect.promise(() => HttpServerResponse.toWeb(response).text()),
						}),
					)
					board.code.attach(SESSION, "cf_1", person(ADA, 3), "k2")
					board.code.approvePlan(SESSION, "sevt_p", "Go ahead with the plan.", person(ADA, real))
					host.turn = "working"
					yield* opens
					assert.deepStrictEqual(sent, [])
					host.turn = "ready"
					yield* opens
					assert.deepStrictEqual(sent, ["cf_1: Go ahead with the plan."])
				}),
		)

		it.effect("approves with changes only with the changes said, and tells the agent them", () =>
			Effect.gen(function* () {
				const { board, sent, ask } = planning()
				assert.strictEqual(yield* ask(ADA, "POST", path, { decision: "changes", note: " " }), 400)
				assert.deepStrictEqual(sent, [])
				assert.strictEqual(board.code.get(SESSION)?.mode, "plans_first")
				assert.strictEqual(
					yield* ask(ADA, "POST", path, { decision: "changes", note: "Skip the tests" }),
					204,
				)
				assert.strictEqual(sent[0], "cf_1: tools back")
				assert.deepStrictEqual(
					board.codeWaiting.list(SESSION, person(ADA, 99)).map(({ text }) => text),
					["Go ahead with the plan, with these changes: Skip the tests"],
				)
				assert.notStrictEqual(board.code.get(SESSION)?.mode, "plans_first")
			}),
		)

		it.effect("turns it down: the agent is told, and it stays read-only and planning", () =>
			Effect.gen(function* () {
				const { board, sent, ask } = planning()
				assert.strictEqual(
					yield* ask(ADA, "POST", path, { decision: "reject", note: "Too big" }),
					204,
				)
				// the reading tools are set again first, whatever it was left with, then the agent is told
				assert.strictEqual(sent.length, 2)
				assert.strictEqual(sent[0], "cf_1: tools limited")
				assert.include(sent[1] ?? "", "Not this: Too big.")
				assert.notInclude(sent.join("|"), "tools back")
				assert.strictEqual(board.code.get(SESSION)?.mode, "plans_first")
			}),
		)

		it.effect(
			"is turned down after an approval whose answer did not go: the reading tools again, then the no",
			() =>
				Effect.gen(function* () {
					const { board, sent, tools, ask, waiting } = planning()
					// the tools went back and planning ended, but the answer failed on the host
					board.code.planApproved(SESSION, 10)
					assert.notStrictEqual(board.code.get(SESSION)?.mode, "plans_first")
					assert.strictEqual(
						yield* ask(ADA, "POST", path, { decision: "reject", note: "Wait" }),
						204,
					)
					assert.strictEqual(sent[0], "cf_1: tools limited")
					assert.include(sent[1] ?? "", "Not this: Wait.")
					assert.strictEqual(board.code.get(SESSION)?.mode, "plans_first")
					// and one the host would not limit is not told anything
					tools.takes = false
					board.code.planApproved(SESSION, 11)
					waiting.push(plan)
					sent.length = 0
					assert.strictEqual(yield* ask(ADA, "POST", path, { decision: "reject" }), 502)
					assert.deepStrictEqual(sent, [])
				}),
		)

		it.effect("is approved again after such a failure, the tools not given twice", () =>
			Effect.gen(function* () {
				const { board, sent, ask } = planning()
				board.code.planApproved(SESSION, 10)
				assert.strictEqual(yield* ask(ADA, "POST", path, { decision: "approve" }), 204)
				assert.deepStrictEqual(sent, ["cf_1: plan sevt_p approved by Ada"])
			}),
		)

		it.effect(
			"is left planning, the plan still waiting, when the host would not give the tools back",
			() =>
				Effect.gen(function* () {
					const { board, sent, ask, waiting } = planning(false)
					assert.strictEqual(yield* ask(ADA, "POST", path, { decision: "approve" }), 502)
					assert.deepStrictEqual(sent, [])
					assert.strictEqual(board.code.get(SESSION)?.mode, "plans_first")
					assert.strictEqual(waiting.length, 1)
				}),
		)

		it.effect("is the owner's alone to approve, and says what to do when nothing is said", () =>
			Effect.gen(function* () {
				const { board, sent, ask } = planning()
				assert.strictEqual(yield* ask(BEN, "POST", path, { decision: "approve" }), 404)
				assert.strictEqual(yield* ask(ADA, "POST", path, { allow: true }), 400)
				assert.deepStrictEqual(sent, [])
				assert.strictEqual(board.code.get(SESSION)?.mode, "plans_first")
			}),
		)

		it.effect(
			"is not approved by a message from its owner, by waking it, or by asking again: the tools stay with the host",
			() =>
				Effect.gen(function* () {
					const { board, sent, ask } = planning()
					const messages = `/api/code/sessions/${SESSION}/messages`
					// a message from its owner skips the proposal and goes through; it is no approval
					assert.strictEqual(yield* ask(ADA, "POST", messages, { text: "looks good" }), 204)
					assert.notInclude(sent.join("|"), "tools back")
					assert.include(sent.join("|"), "Skipped: see the next message")
					assert.strictEqual(board.code.get(SESSION)?.mode, "plans_first")
					// a wake after it rested: the same route, the same answer
					board.code.stood(SESSION, "idle", 9)
					assert.strictEqual(yield* ask(ADA, "POST", messages, { text: "are you there" }), 204)
					assert.notInclude(sent.join("|"), "tools back")
					assert.strictEqual(board.code.get(SESSION)?.mode, "plans_first")
				}),
		)
	})

	// CODE-33: a session that only answers has nothing to approve and is never given its tools
	it.effect("refuses Approve for a session started to Ask, and never gives it its tools", () =>
		Effect.gen(function* () {
			const { board, sent, ask, waiting } = setUp()
			board.code.host(
				{ id: "code_ask", title: "Q", prompt: "How?", askOnly: true },
				person(ADA, 4),
				"k9",
			)
			board.code.attach("code_ask", "cf_2", person(ADA, 5), "k10")
			board.code.stood("code_ask", "waiting", 6)
			waiting.push({
				id: "sevt_p",
				tool: "propose_plan",
				input: JSON.stringify({ plan: "1. Change things" }),
			})
			assert.strictEqual(
				yield* ask(ADA, "POST", "/api/code/sessions/code_ask/asks/sevt_p", {
					decision: "approve",
				}),
				409,
			)
			assert.notInclude(sent.join("|"), "tools back")
			assert.strictEqual(board.code.get("code_ask")?.mode, "only_asks")
			assert.notStrictEqual(board.code.get("code_ask")?.mode, "plans_first")
		}),
	)

	it.effect("send to a run only once it has started", () =>
		Effect.gen(function* () {
			const { board, sent, ask } = setUp()
			const messages = `/api/code/sessions/${SESSION}/messages`
			assert.strictEqual(yield* ask(ADA, "POST", messages, { text: "hello" }), 409)
			board.code.attach(SESSION, "cf_1", person(ADA, 3), "k2")
			assert.deepStrictEqual(
				[
					yield* ask(ADA, "POST", messages, { text: "hello" }),
					yield* ask(ADA, "POST", messages, { text: "" }),
					yield* ask(BEN, "POST", messages, { text: "mine now" }),
					yield* ask(ADA, "POST", `/api/code/sessions/${SESSION}/interrupt`),
				],
				[204, 400, 404, 204],
			)
			assert.deepStrictEqual(sent, ["cf_1: hello", "cf_1: stop"])
		}),
	)

	it.effect(
		"let another member act on none of a session: no message, no stop, no end, no answer; it stays as it was and the host is asked nothing",
		() =>
			Effect.gen(function* () {
				const { board, sent, ask, waiting } = setUp()
				board.code.attach(SESSION, "cf_1", person(ADA, 3), "k2")
				board.code.stood(SESSION, "working", 4)
				waiting.push({ id: "sevt_1", tool: "bash", input: '{\n  "command": "ls"\n}' })
				const before = [board.code.get(SESSION), board.history("code_session", SESSION)]
				const path = `/api/code/sessions/${SESSION}`
				assert.deepStrictEqual(
					[
						yield* ask(BEN, "POST", `${path}/messages`, { text: "mine now" }),
						yield* ask(BEN, "POST", `${path}/interrupt`),
						yield* ask(BEN, "POST", `${path}/end`),
						yield* ask(BEN, "POST", `${path}/asks/sevt_1`, { allow: true }),
					],
					[404, 404, 404, 404],
				)
				assert.deepStrictEqual(sent, [])
				assert.deepStrictEqual(
					[board.code.get(SESSION), board.history("code_session", SESSION)],
					before,
				)
				assert.strictEqual(waiting.length, 1)
			}),
	)

	it.effect(
		"say a message could not go to a session the host no longer has, and keep that it ended",
		() =>
			Effect.gen(function* () {
				const { board, ask } = setUp()
				board.code.attach(SESSION, "cf_gone", person(ADA, 3), "k2")
				const messages = `/api/code/sessions/${SESSION}/messages`
				assert.strictEqual(yield* ask(ADA, "POST", messages, { text: "wake up" }), 410)
				// ended, so its page offers a new session to carry on in rather than staying on Working
				assert.deepStrictEqual(
					[board.code.get(SESSION)?.life._tag, board.code.get(SESSION)?.endedWhy],
					["Ended", "failed"],
				)
			}),
	)

	it.effect("send pictures to a running session's agent, with words or alone", () =>
		Effect.gen(function* () {
			const { board, sent, pictured, ask } = setUp()
			board.code.attach(SESSION, "cf_1", person(ADA, 3), "k2")
			const messages = `/api/code/sessions/${SESSION}/messages`
			const picture = { mediaType: "image/png", data: DOT } as const
			assert.deepStrictEqual(
				[
					yield* ask(ADA, "POST", messages, { text: "What's wrong here?", pictures: [picture] }),
					yield* ask(ADA, "POST", messages, { text: "", pictures: [picture, picture] }),
					// a page from before pictures sends words alone, as it did
					yield* ask(ADA, "POST", messages, { text: "and this" }),
				],
				[204, 204, 204],
			)
			assert.deepStrictEqual(sent, ["cf_1: What's wrong here?", "cf_1: ", "cf_1: and this"])
			assert.deepStrictEqual(pictured, [[picture], [picture, picture], []])
		}),
	)

	it.effect("tells the agent of an archived session nothing until it is restored", () =>
		Effect.gen(function* () {
			const { board, ask, sent } = setUp()
			const messages = `/api/code/sessions/${SESSION}/messages`
			board.code.attach(SESSION, "cf_1", person(ADA, 3), "k2")
			board.code.stood(SESSION, "idle", 4)
			board.code.edit(SESSION, "archived", false, true, person(ADA, 5), "k3")
			assert.strictEqual(yield* ask(ADA, "POST", messages, { text: "carry on" }), 409)
			assert.deepStrictEqual(sent, [])
			board.code.edit(SESSION, "archived", true, false, person(ADA, 6), "k4")
			yield* ask(ADA, "POST", messages, { text: "carry on" })
			assert.deepStrictEqual(sent, ["cf_1: carry on"])
		}),
	)

	it.effect("keeps what is sent to a session stopped at its spending limit, and says why", () =>
		Effect.gen(function* () {
			const { board, ask, read, sent } = setUp()
			board.code.attach(SESSION, "cf_1", person(ADA, 3), "k2")
			board.code.edit(SESSION, "spend_limit", null, 5_000_000, person(ADA, 3), "k3")
			board.code.stood(SESSION, "working", 4)
			board.code.stood(SESSION, "idle", 5, "host", { stop: "reached", at: 5 })
			// sent as any message is, not asked to wait: its agent would read none of it
			assert.strictEqual(
				yield* ask(ADA, "POST", `/api/code/sessions/${SESSION}/messages`, { text: "carry on" }),
				202,
			)
			assert.deepStrictEqual(sent, [])
			const { waiting } = yield* read(ADA, `/api/code/sessions/${SESSION}/waiting`)
			assert.deepStrictEqual(
				[waiting.length, waiting[0].text, waiting[0].note],
				[1, "carry on", HELD_AT_LIMIT.reached],
			)
			// and nothing else is said to it either: its comments stay unsent
			assert.strictEqual(
				yield* ask(ADA, "POST", `/api/code/sessions/${SESSION}/waiting/${waiting[0].id}/send`),
				409,
			)
			assert.deepStrictEqual(sent, [])
		}),
	)

	it.effect("tells the host whether a message sent while the agent works steers it or waits", () =>
		Effect.gen(function* () {
			const { board, modes, ask } = setUp()
			board.code.attach(SESSION, "cf_1", person(ADA, 3), "k2")
			// at rest, where one to queue goes now (while it works, kira holds it: see below)
			board.code.stood(SESSION, "idle", 4)
			const messages = `/api/code/sessions/${SESSION}/messages`
			assert.deepStrictEqual(
				[
					yield* ask(ADA, "POST", messages, { text: "now", mode: "steer" }),
					yield* ask(ADA, "POST", messages, { text: "later", mode: "queue" }),
					// a page from before it could say, as it was
					yield* ask(ADA, "POST", messages, { text: "as before" }),
					yield* ask(ADA, "POST", messages, { text: "odd", mode: "shout" }),
				],
				[204, 204, 204, 400],
			)
			assert.deepStrictEqual(modes, ["steer", "queue", null])
		}),
	)

	it.effect("says a message waited its turn when the host's release can't steer", () =>
		Effect.gen(function* () {
			const { board, post } = setUp()
			board.code.attach(SESSION, "cf_1", person(ADA, 3), "k2")
			const messages = `/api/code/sessions/${SESSION}/messages`
			const answered = yield* post(ADA, messages, { text: "old release", mode: "steer" })
			assert.strictEqual(answered.status, 200)
			assert.deepStrictEqual(answered.body, { note: WAITED_ITS_TURN })
			// a message it could send as asked is answered as ever
			const taken = yield* post(ADA, messages, { text: "plain", mode: "steer" })
			assert.deepStrictEqual([taken.status, taken.body], [204, null])
		}),
	)

	it.effect("keeps a message written while the agent works until it rests, and gives it back", () =>
		Effect.gen(function* () {
			const { board, sent, call } = setUp()
			board.code.attach(SESSION, "cf_1", person(ADA, 3), "k2")
			board.code.stood(SESSION, "working", 4)
			const messages = `/api/code/sessions/${SESSION}/messages`
			const waiting = `/api/code/sessions/${SESSION}/waiting`
			const held = yield* call(ADA, "POST", messages, { text: "when you are done", mode: "queue" })
			assert.strictEqual(held.status, 202)
			const listed = yield* call(ADA, "GET", waiting)
			const kept = yield* Schema.decodeUnknownEffect(WaitingListed)(listed.body)
			assert.deepStrictEqual(
				kept.waiting.map((each) => [each.text, each.state]),
				[["when you are done", "Waiting"]],
			)
			// the host was not asked: it would read it at once
			assert.deepStrictEqual(sent, [])
			// not Ben's to read or take back
			assert.strictEqual((yield* call(BEN, "GET", waiting)).status, 404)
			const id = listed.body.waiting[0].id
			assert.strictEqual((yield* call(BEN, "DELETE", `${waiting}/${id}`)).status, 404)
			assert.strictEqual((yield* call(ADA, "DELETE", `${waiting}/${id}`)).status, 204)
			// once taken back, it is gone: a second take-back finds nothing
			assert.strictEqual((yield* call(ADA, "DELETE", `${waiting}/${id}`)).status, 404)
			assert.deepStrictEqual((yield* call(ADA, "GET", waiting)).body, { waiting: [] })
		}),
	)

	it.effect(
		"sends a message to queue at once when the agent is at rest, and holds none that waits on a yes",
		() =>
			Effect.gen(function* () {
				const { board, sent, call, waiting } = setUp()
				board.code.attach(SESSION, "cf_1", person(ADA, 3), "k2")
				const messages = `/api/code/sessions/${SESSION}/messages`
				const list = `/api/code/sessions/${SESSION}/waiting`
				board.code.stood(SESSION, "idle", 4)
				assert.strictEqual(
					(yield* call(ADA, "POST", messages, { text: "now then", mode: "queue" })).status,
					204,
				)
				assert.deepStrictEqual(sent, ["cf_1: now then"])
				// its turn waits on a yes: it takes no message, and none is kept to be read as the answer
				board.code.stood(SESSION, "waiting", 5)
				assert.strictEqual(
					(yield* call(ADA, "POST", messages, { text: "later", mode: "queue" })).status,
					409,
				)
				assert.deepStrictEqual((yield* call(ADA, "GET", list)).body, { waiting: [] })
				assert.strictEqual(waiting.length, 0)
			}),
	)

	it.effect(
		"holds words only: a picture with a message to queue is refused, in words, and nothing is kept",
		() =>
			Effect.gen(function* () {
				const { board, call } = setUp()
				board.code.attach(SESSION, "cf_1", person(ADA, 3), "k2")
				board.code.stood(SESSION, "working", 4)
				const answered = yield* call(ADA, "POST", `/api/code/sessions/${SESSION}/messages`, {
					text: "see this",
					mode: "queue",
					pictures: [{ mediaType: "image/png", data: DOT }],
				})
				assert.strictEqual(answered.status, 400)
				assert.include(answered.body.error, "picture")
				assert.deepStrictEqual(
					(yield* call(ADA, "GET", `/api/code/sessions/${SESSION}/waiting`)).body,
					{ waiting: [] },
				)
			}),
	)

	it.effect("holds eight at most", () =>
		Effect.gen(function* () {
			const { board, call } = setUp()
			board.code.attach(SESSION, "cf_1", person(ADA, 3), "k2")
			board.code.stood(SESSION, "working", 4)
			const messages = `/api/code/sessions/${SESSION}/messages`
			const statuses: Array<number> = []
			for (let n = 1; n <= 9; n++) {
				statuses.push((yield* call(ADA, "POST", messages, { text: `m${n}`, mode: "queue" })).status)
			}
			assert.deepStrictEqual(statuses.slice(0, 8), Array(8).fill(202))
			assert.isTrue(statuses[8] !== undefined && statuses[8] >= 400)
			const listed = yield* call(ADA, "GET", `/api/code/sessions/${SESSION}/waiting`)
			assert.strictEqual(listed.body.waiting.length, 8)
		}),
	)

	it.effect(
		"sends again, at its person's word, one that may have been sent, under the same name",
		() =>
			Effect.gen(function* () {
				const { board, sent, call } = setUp()
				board.code.attach(SESSION, "cf_1", person(ADA, 3), "k2")
				board.code.stood(SESSION, "working", 4)
				board.codeWaiting.add({ id: "w1", session: SESSION, text: "maybe sent" }, person(ADA, 5))
				board.codeWaiting.claim("w1", 6, "pressed")
				const route = `/api/code/sessions/${SESSION}/waiting/w1/send`
				// on its way just now: not again yet
				yield* TestClock.setTime(10)
				assert.strictEqual((yield* call(ADA, "POST", route)).status, 409)
				yield* TestClock.setTime(6 + UNSURE_AFTER)
				assert.strictEqual((yield* call(BEN, "POST", route)).status, 404)
				assert.strictEqual((yield* call(ADA, "POST", route)).status, 204)
				assert.deepStrictEqual(sent, ["cf_1: maybe sent"])
				assert.deepStrictEqual(
					(yield* call(ADA, "GET", `/api/code/sessions/${SESSION}/waiting`)).body,
					{ waiting: [] },
				)
			}),
	)

	it.effect(
		"refuses too many or too big pictures, or ones of another kind, in a bot chat's words",
		() =>
			Effect.gen(function* () {
				const { board, sent, routes } = setUp()
				board.code.attach(SESSION, "cf_1", person(ADA, 3), "k2")
				const messages = `/api/code/sessions/${SESSION}/messages`
				const picture = { mediaType: "image/png", data: DOT }
				const said = (body: unknown) =>
					Effect.flatMap(
						answeredBy(
							routes,
							new Request(`http://kira${messages}`, {
								method: "POST",
								headers: { [ACTOR_HEADER]: ADA },
								body: JSON.stringify(body),
							}),
						),
						Option.match({
							onNone: () => Effect.die("no such route"),
							onSome: (response) => {
								const web = HttpServerResponse.toWeb(response)
								return Effect.promise(() => web.json()).pipe(
									Effect.flatMap(
										Schema.decodeUnknownEffect(Schema.Struct({ error: Schema.String })),
									),
									Effect.map(({ error }) => [web.status, error]),
								)
							},
						}),
					)
				assert.deepStrictEqual(
					[
						yield* said({
							text: "",
							pictures: Array.from({ length: SAID_PICTURES_MOST + 1 }, () => picture),
						}),
						yield* said({
							text: "",
							pictures: [{ mediaType: "image/png", data: "A".repeat(SAID_PICTURE_MOST + 4) }],
						}),
						yield* said({ text: "", pictures: [{ mediaType: "application/pdf", data: DOT }] }),
						yield* said({ text: "  " }),
					],
					[
						[400, "Send some text, or pictures (PNG, JPEG, GIF or WebP)."],
						[413, "Those pictures are too big together: send fewer, or smaller ones."],
						[400, "Send some text, or pictures (PNG, JPEG, GIF or WebP)."],
						[400, "Send some text, or a picture."],
					],
				)
				assert.deepStrictEqual(sent, [])
			}),
	)

	it.effect("says a message waits on the yes first, in words, while its turn asks", () =>
		Effect.gen(function* () {
			const { board, sent, ask, waiting } = setUp()
			board.code.attach(SESSION, "cf_1", person(ADA, 3), "k2")
			waiting.push({ id: "sevt_1", tool: "bash", input: "ls" })
			const messages = `/api/code/sessions/${SESSION}/messages`
			// the host's conflict, as kira's own: not a fault of the host's
			assert.strictEqual(yield* ask(ADA, "POST", messages, { text: "and also" }), 409)
			assert.deepStrictEqual(sent, [])
			waiting.length = 0
			assert.strictEqual(yield* ask(ADA, "POST", messages, { text: "and also" }), 204)
			assert.include(WAITS_ON_A_YES, "allow or deny")
		}),
	)

	it.effect("its person's own Stop rests it by their hand: they are not told it is ready", () =>
		Effect.gen(function* () {
			const { board, sql, ask } = setUp()
			board.code.attach(SESSION, "cf_1", person(ADA, 3), "k2")
			board.code.stood(SESSION, "working", 4)
			// what it told her, from the rows: the inbox holds a session at rest no more
			const told = () => toldTo(sql, ADA, "code_session")
			assert.strictEqual(yield* ask(ADA, "POST", `/api/code/sessions/${SESSION}/interrupt`), 204)
			// it rests at once, by her doing, and the host saying so after is no change
			assert.strictEqual(standingIn(board.code.get(SESSION)?.life ?? { _tag: "Starting" }), "idle")
			board.code.stood(SESSION, "idle", 5)
			assert.deepStrictEqual(told(), [])
			// what it does after she speaks again is news as ever
			board.code.stood(SESSION, "working", 6)
			board.code.stood(SESSION, "idle", 7)
			assert.strictEqual(told().length, 1)
		}),
	)

	it.effect(
		"keeps that a run has ended when the host says so, whoever reads: by its event, or the run gone",
		() =>
			Effect.gen(function* () {
				const { board } = setUp()
				board.code.attach(SESSION, "cf_1", person(ADA, 3), "k2")
				let told = 0
				const kept = keepingEnd(
					board,
					Effect.sync(() => void told++),
				)
				const ended = () => {
					const life = board.code.get(SESSION)?.life
					return life?._tag === "Ended"
				}
				// a turn that ends is not the run ending
				yield* Stream.runDrain(kept(SESSION, Stream.make(event(1, "session.status_idle"))))
				assert.deepStrictEqual([ended(), told], [false, 1])
				yield* Stream.runDrain(kept(SESSION, Stream.make(event(2, "session.status_terminated"))))
				assert.deepStrictEqual([ended(), told], [true, 2])
				assert.strictEqual(board.code.get(SESSION)?.endedWhy, "finished")
				// another session, whose run the host no longer has; a host that is only down says nothing
				board.code.host({ id: "code_b", title: "Go", prompt: "Build it" }, person(ADA, 4), "k3")
				board.code.attach("code_b", "cf_2", person(ADA, 5), "k4")
				const other = () => {
					const life = board.code.get("code_b")?.life
					return life?._tag === "Ended"
				}
				const failing = (status: number) =>
					Stream.runDrain(
						kept("code_b", Stream.fail(new CheckfuError({ status, message: "no" }))),
					).pipe(Effect.ignore)
				yield* failing(503)
				assert.strictEqual(other(), false)
				yield* failing(404)
				assert.strictEqual(other(), true)
				assert.strictEqual(board.code.get("code_b")?.endedWhy, "failed")
			}),
	)

	it.effect("keeps what its turns cost once one ends, and tells its page again", () =>
		Effect.gen(function* () {
			// the body is read as a browser reads it, outside the test's clock: these are of just now
			const at = DateTime.formatIso(yield* TestClock.withLive(DateTime.now))
			const { board, routes } = setUp(() =>
				Stream.make(
					event(1, "session.status_running", "", at),
					event(2, "session.status_idle", "end_turn", at),
				),
			)
			board.code.attach(SESSION, "cf_1", person(ADA, 3), "k2")
			const path = `/api/code/sessions/${SESSION}/feed`
			yield* Effect.flatMap(
				answeredBy(routes, new Request(`http://kira${path}`, { headers: { [ACTOR_HEADER]: ADA } })),
				Option.match({
					onNone: () => Effect.die("no such route"),
					onSome: (response) => Effect.promise(() => HttpServerResponse.toWeb(response).text()),
				}),
			)
			assert.deepStrictEqual(board.costs.of(SESSION), { _tag: "AtLeast", micros: 30_000 })
		}),
	)

	it.effect(
		"keeps how its agent stands as the feed says it now, not as a replay of its start says it",
		() =>
			Effect.gen(function* () {
				const { board } = setUp()
				board.code.attach(SESSION, "cf_1", person(ADA, 3), "k2")
				const kept = keepingEnd(board)
				const standing = () => {
					const life = board.code.get(SESSION)?.life
					return life === undefined || runIn(life) === null ? "not hosted" : standingIn(life)
				}
				const NOW = Date.parse("2026-01-01T00:10:00Z")
				yield* TestClock.setTime(NOW)
				const at = (secondsAgo: number) => new Date(NOW - secondsAgo * 1000).toISOString()
				// a page opening replays the session: its old turns say nothing of now
				yield* Stream.runDrain(
					kept(SESSION, Stream.make(event(1, "session.status_running", "", at(600)))),
				)
				assert.strictEqual(standing(), null)
				// nor does one whose time cannot be read
				yield* Stream.runDrain(
					kept(SESSION, Stream.make(event(1, "session.status_running", "", "soon"))),
				)
				assert.strictEqual(standing(), null)
				yield* Stream.runDrain(
					kept(SESSION, Stream.make(event(2, "session.status_running", "", at(5)))),
				)
				assert.strictEqual(standing(), "working")
				// its turn over: waiting on its person when the host says it needs them, otherwise idle
				yield* Stream.runDrain(
					kept(SESSION, Stream.make(event(3, "session.status_idle", "requires_action", at(1)))),
				)
				assert.strictEqual(standing(), "waiting")
				yield* Stream.runDrain(
					kept(SESSION, Stream.make(event(4, "session.status_idle", "end_turn", at(0)))),
				)
				assert.strictEqual(standing(), "idle")
				// ended, a late word of its standing is left, and the feed goes on
				board.code.finished(SESSION, NOW, "finished")
				yield* Stream.runDrain(
					kept(SESSION, Stream.make(event(5, "session.status_running", "", at(0)))),
				)
				const life = board.code.get(SESSION)?.life
				assert.strictEqual(life?._tag, "Ended")
			}),
	)
})

describe("what a session's turn waits on a yes for", () => {
	const asks = `/api/code/sessions/${SESSION}/asks`
	const shell = { id: "sevt_1", tool: "bash", input: '{\n  "command": "rm -rf build"\n}' }

	it.effect("is read by any member, said whose it is to answer, and nothing before a run", () =>
		Effect.gen(function* () {
			const { board, read, waiting } = setUp()
			waiting.push(shell)
			// still starting: nothing to wait on, and the host is not asked
			assert.deepStrictEqual(yield* read(ADA, asks), { asks: [], owner: ADA, answerable: true })
			board.code.attach(SESSION, "cf_1", person(ADA, 3), "k2")
			assert.deepStrictEqual(yield* read(ADA, asks), {
				asks: [shell],
				owner: ADA,
				answerable: true,
			})
			assert.deepStrictEqual(yield* read(BEN, asks), {
				asks: [shell],
				owner: ADA,
				answerable: false,
			})
			// one that ended waits on nothing
			board.code.finished(SESSION, 4, "stopped")
			assert.deepStrictEqual(yield* read(ADA, asks), { asks: [], owner: ADA, answerable: true })
		}),
	)

	it.effect("is answered by its owner alone: a yes, a no in their words, and once", () =>
		Effect.gen(function* () {
			const { board, ask, sent, waiting } = setUp()
			board.code.attach(SESSION, "cf_1", person(ADA, 3), "k2")
			waiting.push(shell, {
				id: "sevt_2",
				tool: "kira:IssueFile",
				input: '{\n  "title": "Go"\n}',
			})
			assert.deepStrictEqual(
				[
					yield* ask(BEN, "POST", `${asks}/sevt_1`, { allow: true }),
					yield* ask(ADA, "POST", `${asks}/sevt_1`, { yes: true }),
					yield* ask(ADA, "POST", `${asks}/sevt_1`, { allow: false, why: "  Not the build dir  " }),
					// answered already: the host is not asked again
					yield* ask(ADA, "POST", `${asks}/sevt_1`, { allow: true }),
					yield* ask(ADA, "POST", `${asks}/sevt_2`, { allow: true }),
					yield* ask(ADA, "POST", `${asks}/sevt_9`, { allow: true }),
				],
				[404, 400, 204, 409, 204, 409],
			)
			assert.deepStrictEqual(sent, ["cf_1: deny sevt_1 (Not the build dir)", "cf_1: allow sevt_2"])
			// its turn goes on: the board says it works again, as its owner's doing
			assert.strictEqual(
				standingIn(board.code.get(SESSION)?.life ?? { _tag: "Starting" }),
				"working",
			)
		}),
	)

	// a chat with a bot lives in the sessions' table too: never answered here, by anyone
	it.effect("answers 400 to a declared call whose query cannot be read", () =>
		Effect.gen(function* () {
			const { ask } = setUp()
			assert.strictEqual(yield* ask(ADA, "GET", `/api/code/sessions/${SESSION}/files-back`), 400)
			assert.strictEqual(
				yield* ask(ADA, "GET", `/api/code/sessions/${SESSION}/files-back?turn=soon`),
				400,
			)
		}),
	)

	it.effect("has no route for a chat with a bot, and finds no session for its id", () =>
		Effect.gen(function* () {
			const { board, ask, sent, waiting } = setUp()
			const bot = `agent_${"b".repeat(32)}`
			const chat = `chat_${"c".repeat(32)}`
			board.hosted.make(
				{ id: bot, name: "Max", emoji: "🦊", instructions: "" },
				person(ADA, 2),
				"https://kira-door-x.example.workers.dev",
			)
			board.hosted.startChat({ id: chat, bot, text: "Plan my week" }, person(ADA, 3))
			board.hosted.attach(chat, "cf_chat", 4)
			waiting.push(shell)
			assert.deepStrictEqual(
				[
					yield* ask(ADA, "GET", `/api/code/sessions/${chat}/asks`),
					yield* ask(ADA, "POST", `/api/code/sessions/${chat}/asks/sevt_1`, { allow: true }),
				],
				[0, 0],
			)
			assert.isUndefined(board.code.get(chat))
			assert.deepStrictEqual(sent, [])
		}),
	)

	it.effect("can't be answered before its run is attached", () =>
		Effect.gen(function* () {
			const { ask, sent } = setUp()
			assert.strictEqual(yield* ask(ADA, "POST", `${asks}/sevt_1`, { allow: true }), 409)
			assert.deepStrictEqual(sent, [])
		}),
	)
})

describe("what a session on the host changed in its workspace", () => {
	const work = `/api/code/sessions/${SESSION}/work`
	const PATH = "/workspace/shop/build.sh"
	// a command wrote it: the edit tool never touched it, and it is listed all the same
	const made: HostRunDiff = {
		files: [{ path: PATH, status: "added" }],
		file_count: 1,
		patch: ["--- /dev/null", `+++ b${PATH}`, "@@ -0,0 +1,1 @@", "+make all", ""].join("\n"),
		patch_truncated: false,
	}

	it.effect("is read by any member: each file its runs changed, by edit or by command", () =>
		Effect.gen(function* () {
			const { board, read, hostRuns, hostDiffs, hostFiles } = setUp()
			// still starting: nothing changed, and the host is not asked
			assert.deepStrictEqual(yield* read(BEN, work), { files: [], more: 0 })
			board.code.attach(SESSION, "cf_1", person(ADA, 3), "k2")
			hostRuns.push({ id: "run_1", status: "completed" })
			hostDiffs.set("run_1", made)
			hostFiles.set(PATH, { encoding: "utf8", content: "make all\n" })
			assert.deepStrictEqual(yield* read(BEN, work), {
				// marked by the run that left it so: a later run that changes it is another version
				files: [{ path: PATH, kind: "added", lines: { added: 1, removed: 0 }, mark: "run_1" }],
				more: 0,
			})
			assert.deepStrictEqual(yield* read(BEN, `${work}/file?path=${encodeURIComponent(PATH)}`), {
				_tag: "Shown",
				before: "",
				after: "make all\n",
			})
		}),
	)

	it.effect("says the agent service is too old to tell, never that nothing changed", () =>
		Effect.gen(function* () {
			const { board, ask, read, hostRuns } = setUp()
			board.code.attach(SESSION, "cf_old", person(ADA, 3), "k2")
			hostRuns.push({ id: "run_1", status: "completed" })
			for (const path of [work, `${work}/file?path=${encodeURIComponent(PATH)}`]) {
				assert.strictEqual(yield* ask(BEN, "GET", path), 501, path)
				// a declared call names the refusal beside its words
				assert.strictEqual((yield* read(BEN, path)).error, OLDER_HOST)
			}
		}),
	)

	it.effect("says a file waits for its turn to end, is too large, or was not changed", () =>
		Effect.gen(function* () {
			const { board, ask, read, hostRuns, hostDiffs, hostFiles } = setUp()
			board.code.attach(SESSION, "cf_1", person(ADA, 3), "k2")
			hostRuns.push({ id: "run_1", status: "completed" })
			hostDiffs.set("run_1", made)
			const file = `${work}/file?path=${encodeURIComponent(PATH)}`
			hostFiles.set(PATH, "large")
			assert.deepStrictEqual(yield* read(ADA, file), { _tag: "TooLarge" })
			hostRuns.push({ id: "run_2", status: "running" })
			assert.deepStrictEqual(yield* read(ADA, file), { _tag: "Failed", why: TURN_GOING })
			hostRuns.pop()
			assert.strictEqual(
				yield* ask(ADA, "GET", `${work}/file?path=${encodeURIComponent("/workspace/shop/other")}`),
				404,
			)
		}),
	)
})

describe("browsing a hosted session's saved files", () => {
	const files = `/api/code/sessions/${SESSION}/files`
	const entry = (
		name: string,
		type: "file" | "directory" | "symlink" = "file",
		size: number | null = 10,
	) => ({
		type,
		name,
		path: `/${name}`,
		size: type === "directory" ? null : size,
	})

	it.effect(
		"lists a folder a page at a time, any member reading it, and leaves out a secret by its name",
		() =>
			Effect.gen(function* () {
				const { board, ask, read, hostFolders, hostAsked } = setUp()
				board.code.attach(SESSION, "cf_1", person(ADA, 3), "k2")
				hostFolders.set("/", {
					data: [
						entry("src", "directory"),
						entry(".env"),
						entry("deploy.pem"),
						entry("README.md", "file", 40),
					],
					next_page: "2:abc",
				})
				hostFolders.set("/@2:abc", { data: [entry("zed.txt")], next_page: null })
				assert.deepStrictEqual(yield* read(BEN, files), {
					entries: [
						{ kind: "folder", name: "src", path: "/src", size: null },
						{ kind: "file", name: "README.md", path: "/README.md", size: 40 },
					],
					next: "2:abc",
					hidden: 2,
					saved: true,
				})
				assert.deepStrictEqual(yield* read(BEN, `${files}?page=2:abc`), {
					entries: [{ kind: "file", name: "zed.txt", path: "/zed.txt", size: 10 }],
					next: null,
					hidden: 0,
					saved: true,
				})
				assert.deepStrictEqual(hostAsked, ["folder / ", "folder / 2:abc"])
				// nothing saved where it is asked: said so, not a failure
				assert.deepStrictEqual(yield* read(ADA, `${files}?path=/nope`), {
					entries: [],
					next: null,
					hidden: 0,
					saved: false,
				})
				// not a path from the top
				assert.strictEqual(yield* ask(ADA, "GET", `${files}?path=src`), 400)
				// a person outside the board is not a member
				assert.strictEqual(yield* ask(null, "GET", files), 401)
			}),
	)

	it.effect(
		"reads a file's text, and never a secret by its name, a binary file, or one past the host's size",
		() =>
			Effect.gen(function* () {
				const { board, read, ask, hostFiles, hostAsked } = setUp()
				board.code.attach(SESSION, "cf_1", person(ADA, 3), "k2")
				const at = (path: string) => `${files}/content?path=${encodeURIComponent(path)}`
				hostFiles.set("/a.txt", { encoding: "utf8", content: "hi\n" })
				hostFiles.set("/logo.png", { encoding: "base64", content: "AAAA" })
				hostFiles.set("/big.log", "large")
				hostFiles.set("/.env", { encoding: "utf8", content: "KEY=never" })
				assert.deepStrictEqual(yield* read(BEN, at("/a.txt")), {
					_tag: "Text",
					path: "/a.txt",
					size: 3,
					text: "hi\n",
				})
				assert.deepStrictEqual(yield* read(BEN, at("/logo.png")), {
					_tag: "Binary",
					path: "/logo.png",
					size: 4,
				})
				assert.deepStrictEqual(yield* read(BEN, at("/big.log")), {
					_tag: "TooLarge",
					path: "/big.log",
				})
				assert.deepStrictEqual(yield* read(BEN, at("/gone")), { _tag: "Gone", path: "/gone" })
				assert.deepStrictEqual(yield* read(BEN, at("/.env")), { _tag: "Hidden", path: "/.env" })
				assert.deepStrictEqual(yield* read(BEN, at("/deep/id_rsa")), {
					_tag: "Hidden",
					path: "/deep/id_rsa",
				})
				assert.strictEqual(yield* ask(ADA, "GET", `${files}/content`), 400)
				// a secret's file is not even asked of the host
				assert.deepStrictEqual(hostAsked, [])
			}),
	)

	it.effect(
		"searches the saved files, drops lines of a secret's file, and wants some text to search for",
		() =>
			Effect.gen(function* () {
				const { board, read, ask, setSearch, hostAsked } = setUp()
				board.code.attach(SESSION, "cf_1", person(ADA, 3), "k2")
				setSearch({
					matches: [
						{ path: "/src/app.ts", line: 3, text: "const token = 1" },
						{ path: "/.env", line: 1, text: "TOKEN=never" },
					],
					truncated: true,
				})
				assert.deepStrictEqual(yield* read(BEN, `${files}/search?query=token`), {
					matches: [{ path: "/src/app.ts", line: 3, text: "const token = 1" }],
					truncated: true,
				})
				assert.deepStrictEqual(hostAsked, ["search token / 50"])
				assert.strictEqual(yield* ask(ADA, "GET", `${files}/search`), 400)
				assert.strictEqual(yield* ask(ADA, "GET", `${files}/search?query=${"x".repeat(501)}`), 400)
			}),
	)

	it.effect("says the agent service can't show them where its release has no such call", () =>
		Effect.gen(function* () {
			const { board, ask } = setUp()
			board.code.attach(SESSION, "cf_old", person(ADA, 3), "k2")
			for (const path of ["", "/content?path=/a.txt", "/search?query=token"]) {
				assert.strictEqual(yield* ask(BEN, "GET", `${files}${path}`), 501, path)
			}
		}),
	)
})

describe("a call of the plan tool, as the feed sees it", () => {
	const feed = `/api/code/sessions/${SESSION}/feed`
	const call = (id: string, tool: string, text = '{"steps":[]}'): CodeFeedItem => ({
		_tag: "Event",
		event: {
			seq: 2,
			id,
			type: "agent.custom_tool_use",
			at: "2026-01-01T00:00:00Z",
			text,
			tool,
			toolId: null,
			kind: null,
			isError: false,
			tokens: 0,
		},
	})
	let planned: () => ReadonlyArray<number | null | undefined> = () => []
	const play = (items: ReadonlyArray<CodeFeedItem>) =>
		Effect.gen(function* () {
			const { board, routes, plansAnswered } = setUp(() => Stream.fromIterable(items))
			planned = () => [board.code.get(SESSION)?.planDone, board.code.get(SESSION)?.planAll]
			board.code.attach(SESSION, "cf_1", person(ADA, 3), "k2")
			const response = Option.getOrThrow(
				yield* answeredBy(
					routes,
					new Request(`http://kira${feed}`, { headers: { [ACTOR_HEADER]: ADA } }),
				),
			)
			yield* Effect.promise(() => HttpServerResponse.toWeb(response).text())
			return plansAnswered
		})

	it.effect("is answered when it arrives, so the agent's turn goes on at once", () =>
		Effect.gen(function* () {
			assert.deepStrictEqual(yield* play([call("u1", "set_plan")]), ["cf_1"])
		}),
	)

	it.effect(
		"keeps how far its plan is for the session's row, and none for a plan with no steps",
		() =>
			Effect.gen(function* () {
				yield* play([
					call(
						"u1",
						"set_plan",
						JSON.stringify({
							steps: [
								{ text: "Read", state: "done" },
								{ text: "Fix", state: "todo" },
							],
						}),
					),
				])
				assert.deepStrictEqual(planned(), [1, 2])
				yield* play([call("u1", "set_plan")])
				assert.deepStrictEqual(planned(), [null, null])
			}),
	)

	it.effect("leaves a call of any other tool alone", () =>
		Effect.gen(function* () {
			assert.deepStrictEqual(yield* play([call("u1", "other")]), [])
		}),
	)
})

describe("a session's browser", () => {
	it.effect(
		"gives its owner alone a link to watch and use it, asked for afresh and kept by no cache",
		() =>
			Effect.gen(function* () {
				const { board, ask } = setUp()
				board.code.attach(SESSION, "cf_1", person(ADA, 3), "k2")
				const browser = `/api/code/sessions/${SESSION}/browser`
				assert.strictEqual(yield* ask(ADA, "POST", browser), 200)
				// a member who is not its owner reads the session but is not given a link that acts as them
				assert.strictEqual(yield* ask(BEN, "POST", browser), 404)
				assert.strictEqual(yield* ask(null, "POST", browser), 401)
				// a method that is not a post is not the route
				assert.strictEqual(yield* ask(ADA, "GET", browser), 0)
			}),
	)
})

describe("a project's cloud environment", () => {
	const CLOUD = { ...NO_CLOUD, apt: ["jq"], network: { _tag: "Default" } } as const
	const path = "/api/code/projects/p1/cloud"
	const put = (who: string | null, body: unknown, setUp_: ReturnType<typeof setUp>) =>
		Effect.flatMap(
			answeredBy(
				setUp_.routes,
				new Request(`http://kira${path}`, {
					method: "PUT",
					headers: who === null ? {} : { [ACTOR_HEADER]: who },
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
	const withProject = () => {
		const made = setUp()
		made.board.projects.create({ id: "p1", title: "Launch" }, person(ADA, 2), "pk")
		return made
	}

	it.effect(
		"is set by who may: the host's environment is made first, the field set after, in one change",
		() =>
			Effect.gen(function* () {
				const made = withProject()
				assert.strictEqual(
					(yield* put(ADA, { cloud: CLOUD, was: null, key: "c1" }, made)).status,
					204,
				)
				assert.deepStrictEqual(
					made.hostEnvironments.map((each) => [each.project, each.id]),
					[["p1", "env_1"]],
				)
				const held = cloudOf(made.board.projects.get("p1")?.cloud)
				assert.strictEqual(held._tag === "Set" ? held.stored.env : "none", "env_1")
				// the same settings again make no new environment
				const text = made.board.projects.get("p1")?.cloud ?? null
				assert.strictEqual(
					(yield* put(ADA, { cloud: CLOUD, was: text, key: "c2" }, made)).status,
					204,
				)
				assert.strictEqual(made.hostEnvironments.length, 1)
				// other settings make a new one: sessions running keep theirs
				assert.strictEqual(
					(yield* put(ADA, { cloud: { ...CLOUD, apt: ["jq", "git"] }, was: text, key: "c3" }, made))
						.status,
					204,
				)
				assert.strictEqual(made.hostEnvironments.length, 2)
				// taken away: none, and the host is not asked
				const now = made.board.projects.get("p1")?.cloud ?? null
				assert.strictEqual(
					(yield* put(ADA, { cloud: null, was: now, key: "c4" }, made)).status,
					204,
				)
				assert.isNull(made.board.projects.get("p1")?.cloud ?? null)
				assert.strictEqual(made.hostEnvironments.length, 2)
			}),
	)

	it.effect(
		"is refused to who may not, before the host is asked for anything, and over what another changed first",
		() =>
			Effect.gen(function* () {
				const made = withProject()
				// no one signed in; a member who is not the project's maker
				assert.strictEqual(
					(yield* put(null, { cloud: CLOUD, was: null, key: "x1" }, made)).status,
					401,
				)
				assert.strictEqual(
					(yield* put(BEN, { cloud: CLOUD, was: null, key: "x2" }, made)).status,
					403,
				)
				assert.strictEqual(made.hostEnvironments.length, 0)
				// the page read none, but it has been set since: not written over
				assert.strictEqual(
					(yield* put(ADA, { cloud: CLOUD, was: null, key: "x3" }, made)).status,
					204,
				)
				assert.strictEqual(
					(yield* put(ADA, { cloud: CLOUD, was: null, key: "x4" }, made)).status,
					409,
				)
				assert.strictEqual(made.hostEnvironments.length, 1)
				// a value past the service's limits is not taken
				assert.strictEqual(
					(yield* put(ADA, { cloud: { ...CLOUD, idleMinutes: 99 }, was: null, key: "x5" }, made))
						.status,
					400,
				)
				assert.strictEqual((yield* put(ADA, { cloud: CLOUD, was: null }, made)).status, 400)
			}),
	)

	it.effect("says so when the host will not make it, and the project keeps the one it had", () =>
		Effect.gen(function* () {
			const made = withProject()
			made.failCloud(true)
			const refused = yield* put(ADA, { cloud: CLOUD, was: null, key: "f1" }, made)
			assert.strictEqual(refused.status, 502)
			assert.include(refused.body, "keeps the one it had")
			assert.isNull(made.board.projects.get("p1")?.cloud ?? null)
		}),
	)

	it.effect("never keeps a machine's size the host did not set, and says when it can't tell", () =>
		Effect.gen(function* () {
			const made = withProject()
			const big: CloudEnvironment = { ...CLOUD, size: "standard-4", idleMinutes: 30 }
			made.setMachines(null)
			const unread = yield* put(ADA, { cloud: big, was: null, key: "m1" }, made)
			assert.strictEqual(unread.status, 502)
			assert.include(unread.body, "couldn't say whether it sets a machine's size")
			made.setMachines(false)
			assert.strictEqual((yield* put(ADA, { cloud: big, was: null, key: "m2" }, made)).status, 204)
			const held = cloudOf(made.board.projects.get("p1")?.cloud)
			assert.deepStrictEqual(held, { _tag: "Set", stored: { cloud: CLOUD, env: "env_1" } })
			// the release updated since, the size is asked for and kept
			made.setMachines(true)
			const was = made.board.projects.get("p1")?.cloud ?? null
			assert.strictEqual((yield* put(ADA, { cloud: big, was, key: "m3" }, made)).status, 204)
			assert.deepStrictEqual(cloudOf(made.board.projects.get("p1")?.cloud), {
				_tag: "Set",
				stored: { cloud: big, env: "env_2" },
			})
		}),
	)
})

describe("forking a session from a turn (CODE-26)", () => {
	const FORK = `code_${"f".repeat(32)}`
	const path = `/api/code/sessions/${SESSION}/fork`
	const body = { id: FORK, title: "Try tabs", prompt: "Try tabs instead", at: 7, key: "fork1" }

	it.effect("records the owner's fork, once, and offers it to nobody else", () =>
		Effect.gen(function* () {
			const { ask, board, read } = setUp()
			board.code.attach(SESSION, "cf_1", person(ADA, 3), "k2")
			assert.deepStrictEqual(yield* read(ADA, path), { offered: true })
			assert.strictEqual(yield* ask(BEN, "GET", path), 404)
			assert.strictEqual(yield* ask(BEN, "POST", path, body), 404)
			assert.strictEqual(yield* ask(null, "POST", path, body), 401)
			assert.isUndefined(board.code.get(FORK))
			assert.strictEqual(yield* ask(ADA, "POST", path, body), 200)
			assert.strictEqual(yield* ask(ADA, "POST", path, body), 200)
			assert.deepStrictEqual(board.code.get(FORK)?.forked, { session: SESSION, at: 7 })
			// nothing to do, or no turn named
			assert.strictEqual(yield* ask(ADA, "POST", path, { ...body, prompt: "" }), 400)
			assert.strictEqual(yield* ask(ADA, "POST", path, { ...body, at: 0 }), 400)
		}),
	)

	it.effect("is neither offered nor taken where a fork would remember none of its turns", () =>
		Effect.gen(function* () {
			const { ask, board, host, read } = setUp()
			board.code.attach(SESSION, "cf_1", person(ADA, 3), "k2")
			host.forks = false
			assert.deepStrictEqual(yield* read(ADA, path), { offered: false })
			assert.strictEqual(yield* ask(ADA, "POST", path, body), 409)
			assert.isUndefined(board.code.get(FORK))
		}),
	)
})

describe("putting a session's files back to before a turn (CODE-25)", () => {
	const path = `/api/code/sessions/${SESSION}/files-back`
	const A = "/workspace/a.ts"
	const B = "/workspace/b.ts"
	const changed = (
		from: string | null,
		to: string,
		file: string,
		status: "added" | "modified" | "deleted",
		...lines: ReadonlyArray<string>
	): HostRunDiff => ({
		base_commit_id: from,
		commit_id: to,
		files: [{ path: file, status }],
		file_count: 1,
		patch: [
			status === "added" ? "--- /dev/null" : `--- a${file}`,
			status === "deleted" ? "+++ /dev/null" : `+++ b${file}`,
			...lines,
			"",
		].join("\n"),
		patch_truncated: false,
	})
	/** Ada's session after three turns: the first made A, the second B, the third changed A. */
	const three = () => {
		const made = setUp()
		made.board.code.attach(SESSION, "cf_1", person(ADA, 3), "k2")
		made.hostRuns.push(
			{ id: "run_1", status: "completed", last_event_seq: 3 },
			{ id: "run_2", status: "completed", last_event_seq: 6 },
			{ id: "run_3", status: "stopped", last_event_seq: 9 },
		)
		made.hostDiffs.set("run_1", changed(null, "c1", A, "added", "@@ -0,0 +1,1 @@", "+one"))
		made.hostDiffs.set("run_2", changed("c1", "c2", B, "added", "@@ -0,0 +1,2 @@", "+x", "+y"))
		made.hostDiffs.set(
			"run_3",
			changed("c2", "c3", A, "modified", "@@ -1,1 +1,2 @@", "-one", "+1", "+2"),
		)
		return made
	}
	const body = { turn: 6, asked: "Add b", key: "b1" }

	it.effect("lists what that turn and those after it did, the other way round", () =>
		Effect.gen(function* () {
			const { ask, read } = three()
			assert.deepStrictEqual(yield* read(ADA, `${path}?turn=6`), {
				_tag: "Offered",
				work: {
					files: [
						{ path: B, kind: "removed", lines: { added: 0, removed: 2 } },
						{ path: A, kind: "changed", lines: { added: 1, removed: 2 } },
					],
					more: 0,
				},
			})
			assert.deepStrictEqual(yield* read(ADA, `${path}?turn=3`), {
				_tag: "Cannot",
				why: NOTHING_BEFORE,
			})
			assert.deepStrictEqual(yield* read(ADA, `${path}?turn=99`), {
				_tag: "Cannot",
				why: NO_SUCH_TURN,
			})
			assert.strictEqual(yield* ask(BEN, "GET", `${path}?turn=6`), 404)
		}),
	)

	it.effect("puts them back, keeps that its owner did, and tells the agent", () =>
		Effect.gen(function* () {
			const { ask, board, call, hostDiffs, hostRuns, sent } = three()
			assert.strictEqual(yield* ask(BEN, "POST", path, body), 404)
			assert.deepStrictEqual(sent, [])
			assert.deepStrictEqual(yield* call(ADA, "POST", path, body), {
				status: 200,
				body: { told: true },
			})
			assert.strictEqual(sent[0], "cf_1: files back to c1")
			assert.include(sent[1], 'before the turn that began "Add b"')
			assert.include(sent[1], "already pushed is still pushed")
			const [line] = filesBackIn(board.history("code_session", SESSION))
			assert.containSubset(line, {
				did: "back",
				turn: 6,
				after: 9,
				run: "run_3",
				was: "c3",
				by: ADA,
			})

			// undone: the save from before it, once, and only while no turn has begun since
			hostDiffs.set("run_3", changed("c2", "c4", A, "modified"))
			assert.strictEqual(yield* ask(BEN, "POST", `${path}/undo`, { key: "u0" }), 404)
			assert.strictEqual(yield* ask(ADA, "POST", `${path}/undo`, { key: "u1" }), 200)
			assert.include(sent, "cf_1: files back to c3")
			assert.strictEqual(yield* ask(ADA, "POST", `${path}/undo`, { key: "u2" }), 409)

			assert.strictEqual(yield* ask(ADA, "POST", path, { ...body, key: "b2" }), 200)
			hostRuns.push({ id: "run_4", status: "completed", last_event_seq: 14 })
			assert.strictEqual(yield* ask(ADA, "POST", `${path}/undo`, { key: "u3" }), 409)
		}),
	)

	it.effect("says to stop it first while a turn is going, seen before or only by the host", () =>
		Effect.gen(function* () {
			const { board, call, host, hostRuns, read, sent } = three()
			host.busy = true
			assert.deepStrictEqual(yield* call(ADA, "POST", path, body), {
				status: 409,
				body: { error: STOP_IT_FIRST },
			})
			hostRuns.push({ id: "run_4", status: "running", last_event_seq: 11 })
			assert.deepStrictEqual(yield* read(ADA, `${path}?turn=6`), {
				_tag: "Cannot",
				why: STOP_IT_FIRST,
			})
			assert.deepStrictEqual(sent, [])
			assert.deepStrictEqual(filesBackIn(board.history("code_session", SESSION)), [])
		}),
	)

	it.effect("says when the files went back and the agent could not be told", () =>
		Effect.gen(function* () {
			const { board, call, host } = three()
			host.deaf = true
			assert.deepStrictEqual(yield* call(ADA, "POST", path, body), {
				status: 200,
				body: { told: false },
			})
			assert.lengthOf(filesBackIn(board.history("code_session", SESSION)), 1)
		}),
	)
})
