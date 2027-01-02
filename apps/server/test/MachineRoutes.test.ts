import { CodeConflict, CodeNotAllowed } from "@kira/wire/CodeApi"
import type { BotFolder } from "@kira/board/MachineArranging"
import { settingsIn } from "@kira/board/SettingChanged"
import { makeBoard } from "@kira/board/Board"
import type { Sql } from "@kira/board/Sql"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import { ACTOR_HEADER, AGENT_HEADER } from "@kira/board/Handlers"
import { MACHINE_HEADER } from "@kira/wire/Machine"
import {
	MachineArchiving,
	MachineProjectServers,
	MachineServer,
	MachineSession,
} from "@kira/wire/MachineApi"
import { CONNECTOR_OLDEST } from "@kira/wire/ConnectorInstall"
import type { PickTold, RunLog, RunLogTold, StartBranches } from "@kira/wire/MachineApi"
import type { MergeOutcome, PullPushOutcome, PushOutcome } from "@kira/wire/Machine"
import type { PullNow } from "@kira/board/PullMerge"
import { SecureRandom } from "effect/crypto"
import * as Effect from "effect/Effect"
import { flow } from "effect/Function"
import type { Scope } from "effect/Scope"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import { TestClock } from "effect/testing"
import { UNSURE_AFTER } from "@kira/board/CodeWaiting"
import { SHOWN_MOST, stateIn } from "@kira/board/CodeSessions"
import * as Option from "effect/Option"
import * as Redacted from "effect/Redacted"
import { SECRET_HIDDEN } from "@kira/board/MachineWords"
import { digestOf } from "@kira/board/HookSecret"
import { RunShown } from "@kira/board/RunWords"
import type { PatchAsked, SayAsked, ModeAsked, StopAsked } from "../src/Machine.ts"
import type {
	Arranging,
	BranchesOf,
	ConversationsOf,
	ForgetAnswer,
	LandAnswer,
} from "../src/Relay.ts"
import { SourceError } from "../src/ImportJob.ts"
import { makePreviewKeys } from "../src/PreviewKeys.ts"
import {
	makeMachineRoutes,
	PATCH_OFFLINE,
	PATCH_UNANSWERED,
	UNCLAIMED,
} from "../src/MachineRoutes.ts"
import { NOT_CONNECTED } from "./offlineMachine.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"

/** What a page or a machine sends, as JSON. */
type Said = Readonly<Record<string, Schema.Json>>

/** The sessions a machine is told of, whole. */
const startsOf = Schema.decodeSync(
	Schema.fromJsonString(Schema.Struct({ sessions: Schema.Array(MachineSession) })),
)

const reposOf = Schema.decodeSync(
	Schema.fromJsonString(
		Schema.Struct({
			sessions: Schema.Array(
				Schema.Struct({ id: Schema.String, repos: Schema.optionalKey(Schema.Json) }),
			),
		}),
	),
)
const runIn = Schema.decodeSync(Schema.fromJsonString(RunShown))

/**
 * The runs of its sessions as a connector of v0.0.2 reads them, in that version's own words, which
 * are frozen. It reads its sessions all together, so one run it can't read keeps every session from it.
 */
const runsReadBefore = flow(
	Schema.decodeSync(
		Schema.fromJsonString(
			Schema.Struct({
				sessions: Schema.Array(
					Schema.Struct({
						run: Schema.optionalKey(
							Schema.NullOr(
								Schema.Struct({
									id: Schema.String,
									script: Schema.NullOr(Schema.String),
									alone: Schema.Boolean,
									stopping: Schema.Boolean,
									state: Schema.Union([
										Schema.TaggedStruct("Sent", {}),
										Schema.TaggedStruct("Asks", {}),
										Schema.TaggedStruct("Going", {
											terminal: Schema.String.check(Schema.isPattern(/^[a-z0-9._-]{1,64}$/u)),
											port: Schema.Int,
											address: Schema.NullOr(
												Schema.String.check(
													Schema.isPattern(/^https?:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/u),
												),
											),
										}),
										Schema.TaggedStruct("Over", {
											why: Schema.Literals([
												"exited",
												"stopped",
												"replaced",
												"no_script",
												"no_ports",
												"not_started",
											]),
											code: Schema.NullOr(Schema.Int),
											output: Schema.String.check(Schema.isMaxLength(20_000)),
										}),
									]),
								}),
							),
						),
					}),
				),
			}),
		),
	),
	({ sessions }) => sessions.flatMap(({ run }) => run ?? []),
)
const RUNS_READ_UNTIL =
	"CONNECTOR_OLDEST has moved, so no connector of v0.0.2 is answered: take `terminal` and `address` out of runOf (MachineRoutes.ts) and RunWanted (RunWords.ts), and this reading of them."

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const MINI = `machine_${"a".repeat(32)}`
const OTHER = `machine_${"b".repeat(32)}`

/** A store that cannot mark a machine seen while `failing.on`: a passing fault, not a refusal. */
const failingMemory = () => {
	const sql = memory()
	const failing = { on: false }
	return {
		failing,
		sql: {
			...sql,
			run: (query, ...binds) => {
				if (failing.on && query.startsWith("UPDATE machines SET last_seen_at")) {
					throw new Error("disk is busy")
				}
				sql.run(query, ...binds)
			},
		} satisfies Sql,
	}
}

/** A bucket held in memory: what is kept under each key, and whether it answers at all. */
const bucketOf = () => {
	const kept = new Map<string, string | Uint8Array>()
	const state = { down: false }
	const reached = <A>(work: () => A): Effect.Effect<A, string> =>
		Effect.suspend(() => (state.down ? Effect.fail("the bucket is down") : Effect.sync(work)))
	return {
		kept,
		state,
		bucket: {
			put: (key: string, value: string | Uint8Array) => reached(() => void kept.set(key, value)),
			get: (key: string) =>
				reached(() => {
					const value = kept.get(key)
					return value === undefined
						? null
						: {
								body: Stream.make(
									typeof value === "string" ? new TextEncoder().encode(value) : value,
								),
							}
				}),
			delete: (keys: Array<string>) =>
				reached(() => {
					for (const key of keys) {
						kept.delete(key)
					}
				}),
		},
	}
}

const setUp = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BEN, person(ADA, 1))
	board.people.join(BEN, "Ben", person(BEN, 1))
	const { bucket, kept, state } = bucketOf()
	return {
		board,
		gate: makeMachineRoutes<string, never, never>(board, bucket),
		kept,
		bucket: state,
	}
}

/** An answer that went through. */
const ok = (answer: { readonly status: number }) => assert.strictEqual(answer.status, 200)

describe("the gates in front of a machine", () => {
	it("connects a machine the first time its sign-in is used, and marks it seen", () => {
		const { board, gate } = setUp()
		assert.deepStrictEqual(board.machines.all(person(ADA, 2)), [])
		assert.isTrue(gate.admit(MINI, ADA, "Studio Mac mini", 5))
		assert.isTrue(gate.admit(MINI, ADA, "Another name", 9))
		const [machine] = board.machines.all(person(BEN, 10))
		assert.deepStrictEqual(
			[machine?.id, machine?.owner, machine?.name, machine?.lastSeenAt],
			[MINI, ADA, "Studio Mac mini", 9],
		)
	})

	it("admits nobody but its owner, no stranger, and nothing once it is revoked", () => {
		const { board, gate } = setUp()
		assert.isFalse(gate.admit(MINI, "eve@example.com", "Eve's", 5))
		assert.isFalse(gate.admit("not a machine", ADA, "Odd", 5))
		assert.isTrue(gate.admit(MINI, ADA, "Studio Mac mini", 5))
		assert.isFalse(gate.admit(MINI, BEN, "Ben's now", 6))
		board.machines.revoke(MINI, person(ADA, 7))
		assert.isFalse(gate.admit(MINI, ADA, "Studio Mac mini", 8))
	})

	it.effect(
		"before anyone has claimed the workspace, tells a machine to claim it, and is no sign-out",
		() =>
			Effect.gen(function* () {
				const board = makeBoard(memory())
				const gate = makeMachineRoutes<string, never, never>(board, bucketOf().bucket)
				// nobody is a member yet: the machine is not admitted, and the reason is that nobody has started it
				assert.isFalse(gate.admit(MINI, ADA, "Studio Mac mini", 5))
				assert.isTrue(gate.unclaimed())
				const send = yield* sending(gate)
				const answer = yield* send("GET", "/machine/sessions", undefined, ADA)
				assert.strictEqual(answer.status, 403)
				assert.include(answer.text, UNCLAIMED)
				// once someone has claimed it, a stranger is a stranger and no longer one to tell to claim
				board.people.join(BEN, "Ben", person(BEN, 1))
				assert.isFalse(gate.unclaimed())
				assert.notInclude((yield* send("GET", "/machine/sessions", undefined, ADA)).text, UNCLAIMED)
			}),
	)

	it.effect("tells a machine its sign-in is over once its person has no work here", () =>
		Effect.gen(function* () {
			const { board, gate } = setUp()
			const send = yield* sending(gate)
			const asks = Effect.map(
				send("GET", "/machine/sessions", undefined, BEN),
				({ status }) => status,
			)
			assert.isTrue(gate.admit(MINI, BEN, "Ben's", 5))
			assert.strictEqual(yield* asks, 200)
			// 401 alone has a connector stop, and its agents with it: any other is asked again
			board.setRole(BEN, "viewer", person(ADA, 6))
			assert.strictEqual(yield* asks, 401)
			board.removePerson(BEN, person(ADA, 7), "gone")
			assert.strictEqual(yield* asks, 401)
		}),
	)

	it.effect("never takes a machine back under an id that was disconnected", () =>
		Effect.gen(function* () {
			const { board, gate } = setUp()
			const send = yield* sending(gate)
			assert.isTrue(gate.admit(MINI, BEN, "Ben's", 5))
			board.setRole(BEN, "viewer", person(ADA, 6))
			board.setRole(BEN, "member", person(ADA, 7))
			assert.strictEqual((yield* send("GET", "/machine/sessions", undefined, BEN)).status, 401)
		}),
	)

	it("a fault while admitting is no sign-out: it is thrown, and the machine stays connected", () => {
		const { sql, failing } = failingMemory()
		const board = makeBoard(sql)
		board.people.join(ADA, "Ada", person(ADA, 1))
		const gate = makeMachineRoutes<string, never, never>(board, bucketOf().bucket)
		assert.isTrue(gate.admit(MINI, ADA, "Studio Mac mini", 5))
		failing.on = true
		assert.throws(() => gate.admit(MINI, ADA, "Studio Mac mini", 6), /disk is busy/u)
		// the fault passed: it was never revoked, and no refusal was made of it
		failing.on = false
		assert.isTrue(gate.admit(MINI, ADA, "Studio Mac mini", 7))
	})

	it("lets a session's owner alone to a shell of it, on their own machine, until it is over", () => {
		const { board, gate } = setUp()
		gate.admit(MINI, ADA, "Studio Mac mini", 5)
		board.machines.saidAcp(MINI, true)
		board.code.start(
			{ id: "s1", title: "Fix login", machine: MINI, harness: "acp" },
			person(ADA, 6),
			"k1",
		)
		assert.include(gate.shellReach("s1", ADA, 7), { ok: false, status: 409 })
		board.code.placed("s1", "t7", person(ADA, 8), "k2")
		assert.deepStrictEqual(gate.shellReach("s1", ADA, 9), { ok: true, machine: MINI })
		// a teammate, someone nobody knows, someone who may only look, and a session there is none of
		assert.include(gate.shellReach("s1", BEN, 9), { ok: false, status: 403 })
		assert.isFalse(gate.shellReach("s1", "eve@example.com", 9).ok)
		assert.isFalse(gate.shellReach("s2", ADA, 9).ok)
		board.setRole(BEN, "viewer", person(ADA, 10))
		assert.include(gate.shellReach("s1", BEN, 11), { ok: false, status: 403 })
		assert.isFalse(gate.admit(OTHER, BEN, "Ben's", 12))
		// it ended: its shells are gone with it
		board.code.told("s1", "ended", person(ADA, 13), 13)
		assert.include(gate.shellReach("s1", ADA, 14), { ok: false, status: 403 })
	})

	it.effect(
		"tells a machine the project each of its sessions is filed under, and the id of one named to it",
		() =>
			Effect.gen(function* () {
				const { board, gate } = setUp()
				board.machines.connect({ id: MINI, name: "Studio" }, person(ADA, 2))
				board.machines.saidAcp(MINI, true)
				board.projects.create(
					{ id: "p1", title: "Billing", repo: "https://github.com/acme/billing" },
					person(ADA, 3),
					"p1",
				)
				board.projects.create({ id: "p2", title: "Billing v2" }, person(ADA, 3), "p2")
				board.code.start(
					{ id: "m1", title: "Fix login", machine: MINI, harness: "acp", project: "p1" },
					person(ADA, 4),
					"k1",
				)
				board.code.start(
					{ id: "m2", title: "No project", machine: MINI, harness: "acp" },
					person(ADA, 5),
					"k2",
				)
				const send = yield* sending(gate)
				const asked = (path: string, as = ADA) =>
					Effect.map(send("GET", path, undefined, as), ({ text }) => text)
				const sessions = yield* asked("/machine/sessions")
				assert.include(sessions, '"id":"m1"')
				// its repository too: the machine keeps a folder for it, and a workspace with a repo never
				// starts in the folder the connector was launched from
				assert.include(
					sessions,
					'"project":{"id":"p1","title":"Billing","repo":"https://github.com/acme/billing"}',
				)
				assert.include(sessions, '"project":null')
				// a name, any case, answers the id of the one live project that has it: not one that only starts so
				assert.strictEqual(
					yield* asked("/machine/projects?name=billing"),
					'{"projects":[{"id":"p1","title":"Billing"}]}',
				)
				assert.strictEqual(yield* asked("/machine/projects?name=Nothing"), '{"projects":[]}')
				assert.strictEqual(yield* asked("/machine/projects"), '{"projects":[]}')
				// an archived project is not one to keep a folder for
				board.projects.edit("p1", "archived", false, true, person(ADA, 6), "a1")
				assert.strictEqual(yield* asked("/machine/projects?name=Billing"), '{"projects":[]}')
				// and nobody but the machine's own sign-in is answered
				assert.notInclude(yield* asked("/machine/projects?name=Billing v2", BEN), "p2")
			}),
	)
})

/**
 * A connector built before these calls were declared in one place sends
 * exactly these requests and reads the answers with exactly these shapes.
 * They are written out here, not taken from the declaration, so a change to
 * the declaration that such a connector could not follow fails this.
 */
describe("a connector built before the calls were declared", () => {
	const Sessions = Schema.Struct({
		sessions: Schema.Array(
			Schema.Struct({
				id: Schema.String,
				title: Schema.String,
				harness: Schema.String,
				terminal: Schema.NullOr(Schema.String),
				state: Schema.optionalKey(Schema.NullOr(Schema.String)),
				prompt: Schema.optionalKey(Schema.NullOr(Schema.String)),
				project: Schema.optionalKey(
					Schema.NullOr(Schema.Struct({ id: Schema.String, title: Schema.String })),
				),
			}),
		),
	})
	const read = Schema.decodeSync(Schema.fromJsonString(Sessions))

	it.effect("starts a session, says where it is and how it stands, and is answered as before", () =>
		Effect.gen(function* () {
			const { board, gate } = setUp()
			const send = yield* sending(gate)
			// its first call connects it
			assert.deepStrictEqual(read((yield* send("GET", "/machine/sessions")).text), {
				sessions: [],
			})
			board.machines.saidAcp(MINI, true)
			board.code.start(
				{ id: "s1", title: "Fix login", machine: MINI, harness: "acp", prompt: "Fix it" },
				person(ADA, 6),
				"k1",
			)
			assert.deepStrictEqual(read((yield* send("GET", "/machine/sessions")).text), {
				sessions: [
					{
						id: "s1",
						title: "Fix login",
						harness: "acp",
						terminal: null,
						state: null,
						prompt: "Fix it",
						project: null,
					},
				],
			})
			assert.deepStrictEqual(
				yield* send("POST", "/machine/placed", { session: "s1", terminal: "t7" }),
				{ status: 200, text: '{"terminal":"s1"}' },
			)
			// with no `why`, as a connector older still sends it
			assert.deepStrictEqual(
				yield* send("POST", "/machine/told", { session: "s1", state: "working" }),
				{ status: 200, text: '{"state":"working"}' },
			)
			// what it waits on goes with it, for its owner; one said beside the wrong standing is refused
			const detail = { kind: "question" as const, since: 8, message: "Which one?" }
			const told = { session: "s1", state: "waiting", detail }
			assert.strictEqual((yield* send("POST", "/machine/told", told)).status, 200)
			const asks = board.code.get("s1")
			assert.deepStrictEqual(asks?.doing, { kind: "question", since: 8, message: null })
			assert.deepStrictEqual(
				asks === undefined ? null : board.code.asksTo(asks, person(ADA, 9)).doing,
				detail,
			)
			assert.strictEqual(
				(yield* send("POST", "/machine/told", { ...told, state: "working" })).status,
				400,
			)
			yield* send("POST", "/machine/told", { session: "s1", state: "working" })
			assert.deepStrictEqual(read((yield* send("GET", "/machine/sessions")).text).sessions[0], {
				id: "s1",
				title: "Fix login",
				harness: "acp",
				terminal: "s1",
				state: "working",
				prompt: null,
				project: null,
			})
			assert.deepStrictEqual(board.code.get("s1")?.life, {
				_tag: "Terminal",
				terminal: "s1",
				standing: "working",
			})
		}),
	)

	it.effect("tells a machine which conversation a session opens, also once it has started", () =>
		Effect.gen(function* () {
			const { board, gate } = setUp()
			const send = yield* sending(gate)
			yield* send("GET", "/machine/sessions")
			board.machines.saidAcp(MINI, true)
			board.projects.create({ id: "p1", title: "Web" }, person(ADA, 5), "p1")
			board.code.start(
				{
					id: "s1",
					title: "Fix login",
					machine: MINI,
					harness: "acp",
					project: "p1",
					agent: "codex",
					conversation: "one",
				},
				person(ADA, 6),
				"k1",
			)
			const Opened = Schema.Struct({
				sessions: Schema.Array(
					Schema.Struct({ conversation: Schema.String, inPlace: Schema.Literal(true) }),
				),
			})
			const told = Effect.map(send("GET", "/machine/sessions"), ({ text }) =>
				Schema.decodeSync(Schema.fromJsonString(Opened))(text),
			)
			const one: typeof Opened.Type = { sessions: [{ conversation: "one", inPlace: true }] }
			assert.deepStrictEqual(yield* told, one)
			yield* send("POST", "/machine/placed", { session: "s1", terminal: "t7" })
			assert.deepStrictEqual(yield* told, one)
		}),
	)

	it.effect(
		"tells a machine every project's tool servers, and each session its own project's",
		() =>
			Effect.gen(function* () {
				const { board, gate } = setUp()
				const send = yield* sending(gate)
				yield* send("GET", "/machine/sessions")
				const server = {
					_tag: "Program",
					name: "notes",
					command: "notes-mcp",
					args: [],
					values: [],
				} as const
				for (const id of ["p1", "p2"]) {
					board.projects.create(
						{ id, title: `Project ${id}`, repo: `https://github.com/acme/${id}` },
						person(ADA, 2),
						id,
					)
				}
				board.pullRequests.seen(
					{
						repo: "acme/p1",
						number: 7,
						title: "Fix it",
						url: "https://github.com/acme/p1/pull/7",
						state: "open",
						body: "",
						branch: "patch",
						fork: true,
					},
					5,
				)
				board.projects.edit(
					"p1",
					"tool_servers",
					null,
					JSON.stringify([{ ...server, on: true }]),
					person(ADA, 3),
					"t1",
				)
				for (const [id, project] of [
					["s1", "p1"],
					["s2", "p2"],
					["fork", "p1"],
				] as const) {
					board.machines.saidAcp(MINI, true)
					board.code.start(
						{
							id,
							title: id,
							machine: MINI,
							harness: "acp",
							project,
							...(id === "fork" ? { base: { kind: "pull", number: 7 } as const } : {}),
						},
						person(ADA, 6),
						`k-${id}`,
					)
				}
				const Told = Schema.Struct({
					sessions: Schema.Array(
						Schema.Struct({
							id: Schema.String,
							servers: Schema.optionalKey(Schema.Array(MachineServer)),
						}),
					),
					servers: Schema.Array(MachineProjectServers),
				})
				const { text } = yield* send("GET", "/machine/sessions")
				const told = yield* Schema.decodeEffect(Schema.fromJsonString(Told))(text)
				const given = [server]
				assert.deepStrictEqual(told.servers, [
					{ project: { id: "p1", title: "Project p1" }, servers: given },
				])
				assert.deepStrictEqual(
					Object.fromEntries(told.sessions.map(({ id, servers }) => [id, servers])),
					{ s1: given, s2: undefined, fork: undefined },
				)
			}),
	)

	it.effect(
		"tells a machine what the projects of its sessions say of archiving, and of no others",
		() =>
			Effect.gen(function* () {
				const { board, gate } = setUp()
				const send = yield* sending(gate)
				const Told = Schema.Struct({ archiving: Schema.Array(MachineArchiving) })
				const told = Effect.map(
					send("GET", "/machine/sessions"),
					({ text }) => Schema.decodeSync(Schema.fromJsonString(Told))(text).archiving,
				)
				assert.deepStrictEqual(yield* told, [])
				for (const id of ["p1", "p2", "p3"]) {
					board.projects.create({ id, title: `Project ${id}` }, person(ADA, 2), id)
				}
				board.projects.edit("p1", "archive_script", null, "stop it", person(ADA, 3), "a1")
				board.projects.edit("p3", "delete_branch", false, true, person(ADA, 3), "a3")
				for (const [id, project] of [
					["s1", "p1"],
					["s2", "p1"],
					["s3", "p2"],
				] as const) {
					board.machines.saidAcp(MINI, true)
					board.code.start(
						{ id, title: id, machine: MINI, harness: "acp", project },
						person(ADA, 6),
						`k-${id}`,
					)
				}
				board.code.placed("s1", "t1", person(ADA, 7), "placed")
				board.code.housed(
					"s1",
					{ _tag: "Worktree", path: "/w/s1", branch: "kira/s1", base: "0123456789abcdef" },
					person(ADA, 7),
				)
				board.code.edit("s1", "archived", false, true, person(ADA, 8), "archive")
				board.code.told("s1", "ended", person(ADA, 9), 9)
				assert.deepStrictEqual(yield* told, [
					{
						project: { id: "p1", title: "Project p1" },
						script: "stop it",
						deleteBranch: false,
						sessions: ["s2", "s1"],
					},
				])
			}),
	)

	// where a session starts from is told to its machine only until its terminal has started, and
	// only when there is something to tell: a session from the repository's default has no word of it
	it.effect(
		"tells its machine where a new session starts from, until its terminal has started",
		() =>
			Effect.gen(function* () {
				const { board, gate } = setUp()
				const send = yield* sending(gate)
				yield* send("GET", "/machine/sessions")
				board.projects.create({ id: "p1", title: "Web" }, person(ADA, 2), "p1")
				board.projects.edit(
					"p1",
					"repo",
					null,
					"https://github.com/acme/web",
					person(ADA, 2),
					"p1r",
				)
				board.projects.edit("p1", "base_branch", null, "develop", person(ADA, 2), "p1b")
				board.projects.edit("p1", "checkout_paths", null, "web/\ndocs", person(ADA, 2), "p1c")
				board.pullRequests.seen(
					{
						repo: "acme/web",
						number: 7,
						title: "Fix it",
						url: "https://github.com/acme/web/pull/7",
						state: "open",
						body: "",
						branch: "fix/login",
						fork: true,
					},
					5,
				)
				board.machines.saidAcp(MINI, true)
				board.code.start(
					{
						id: "s1",
						title: "Fix login",
						machine: MINI,
						harness: "acp",
						project: "p1",
						base: { kind: "pull", number: 7 },
					},
					person(ADA, 6),
					"k1",
				)
				board.machines.saidAcp(MINI, true)
				board.code.start(
					{ id: "s2", title: "Plain", machine: MINI, harness: "acp" },
					person(ADA, 6),
					"k2",
				)
				const first = yield* Effect.map(send("GET", "/machine/sessions"), (answer) =>
					startsOf(answer.text).sessions.map((each) => each.start),
				)
				assert.deepStrictEqual(first, [
					{
						base: { kind: "pull", number: 7, branch: "fix/login", fork: true },
						baseBranch: "develop",
						folders: ["web", "docs"],
					},
					undefined,
				])
				// once its terminal has started there is nothing more to start from
				yield* send("POST", "/machine/placed", { session: "s1", terminal: "t1" })
				const after = yield* Effect.map(send("GET", "/machine/sessions"), (answer) =>
					startsOf(answer.text).sessions.map((each) => each.start),
				)
				assert.deepStrictEqual(after, [undefined, undefined])
			}),
	)

	it.effect(
		"tells a machine each repository of a session that has several, as it was given them",
		() =>
			Effect.gen(function* () {
				const { board, gate } = setUp()
				const send = yield* sending(gate)
				yield* send("GET", "/machine/sessions")
				const [web, api] = ["https://github.com/acme/web", "https://github.com/acme/api"]
				const ada = (at: number) => person(ADA, at)
				board.projects.create({ id: "p1", title: "Shop", repo: web, code: true }, ada(2), "p1")
				board.projects.edit("p1", "base_branch", null, "develop", ada(3), "b")
				board.projects.edit("p1", "more_repos", null, `${api} next`, ada(3), "m")
				const start = (id: string, withoutRepos: ReadonlyArray<string> = []) =>
					board.code.start(
						{ id, title: "Go", machine: MINI, harness: "acp", project: "p1", withoutRepos },
						ada(6),
						id,
					)
				board.machines.saidAcp(MINI, true)
				// one from before it could: refused in words, and one repository starts there all the same
				board.machines.saidConnector(MINI, "0.2.1")
				assert.throws(() => start("s1"), /too old to work on several/u)
				start("s2", [api])
				board.machines.saidConnector(MINI, "0.2.2")
				start("s3")
				const told = Effect.map(
					send("GET", "/machine/sessions"),
					(answer) =>
						new Map(reposOf(answer.text).sessions.map(({ id, repos }) => [id, repos] as const)),
				)
				const first = yield* told
				assert.isUndefined(first.get("s2"))
				assert.deepStrictEqual(first.get("s3"), [
					{ repo: web, name: "web", start: { base: null, baseBranch: "develop" } },
					{ repo: api, name: "api", start: { base: null, baseBranch: "next" } },
				])
				// once it has started they are named still, for what is done there after
				yield* send("POST", "/machine/placed", { session: "s3", terminal: "t1" })
				assert.deepStrictEqual((yield* told).get("s3"), [
					{ repo: web, name: "web" },
					{ repo: api, name: "api" },
				])
			}),
	)

	// the whole loop, in the order a machine's connector says it (apps/connector Bridge.test has
	// the machine's half, with a stand-in tool): started on its first words, where it works, what
	// it changed, that it ended, then as it was left: what it changed and what it showed last
	it.effect(
		"takes a session's whole life on a machine, and keeps its work and last screen once it ended",
		() =>
			Effect.gen(function* () {
				const { board, gate, kept } = setUp()
				const send = yield* sending(gate)
				yield* send("GET", "/machine/sessions")
				board.machines.saidAcp(MINI, true)
				board.code.start(
					{ id: "s1", title: "Fix login", machine: MINI, harness: "acp", prompt: "Fix it" },
					person(ADA, 6),
					"k1",
				)
				assert.strictEqual(
					read((yield* send("GET", "/machine/sessions")).text).sessions[0]?.prompt,
					"Fix it",
				)
				ok(yield* send("POST", "/machine/placed", { session: "s1", terminal: "t7" }))
				const place = {
					_tag: "Worktree" as const,
					path: "/Users/ada/.config/kira/worktrees/shop-s1",
					branch: "kira/s1",
					base: "0123456789abcdef0123456789abcdef01234567",
				}
				ok(yield* send("POST", "/machine/housed", { session: "s1", place }))
				const first = { path: "first.txt", kind: "added" as const, lines: { added: 1, removed: 0 } }
				ok(
					yield* send("POST", "/machine/worked", {
						session: "s1",
						work: { files: [first], more: 0 },
					}),
				)
				ok(yield* send("POST", "/machine/told", { session: "s1", state: "working" }))
				ok(yield* send("POST", "/machine/told", { session: "s1", state: "ended" }))
				assert.deepStrictEqual(board.code.get("s1")?.life, { _tag: "Closed", terminal: "s1" })
				// once it ended: still in what its machine reads, so its last readings are taken
				assert.strictEqual(
					read((yield* send("GET", "/machine/sessions")).text).sessions[0]?.state,
					"ended",
				)
				const said = { path: "said.txt", kind: "added" as const, lines: { added: 1, removed: 0 } }
				const left = { files: [first, said], more: 0 }
				ok(yield* send("POST", "/machine/worked", { session: "s1", work: left }))
				const last = "stand-in heard: and the logout one\nstand-in done\n"
				ok(yield* send("POST", "/machine/shown", { session: "s1", text: last }))
				assert.deepStrictEqual(board.code.work("s1"), left)
				assert.deepStrictEqual(board.code.get("s1")?.place, place)
				assert.deepStrictEqual([...kept], [["terminals/s1", last]])
				assert.strictEqual(board.code.shown("s1")?.size, last.length)
				assert.deepStrictEqual(board.code.get("s1")?.life, { _tag: "Closed", terminal: "s1" })
			}),
	)

	it.effect(
		"makes a key to kira's door for a session given kira's tools, each ask a new one, and none once it ends (KIR-841)",
		() =>
			Effect.gen(function* () {
				const { board, gate } = setUp()
				const send = yield* sending(gate)
				yield* send("GET", "/machine/sessions")
				board.machines.saidAcp(MINI, true)
				board.code.start(
					{ id: "s1", title: "Fix login", machine: MINI, harness: "acp", tools: true },
					person(ADA, 6),
					"k1",
				)
				board.code.start(
					{ id: "s2", title: "Other", machine: MINI, harness: "acp" },
					person(ADA, 6),
					"k2",
				)
				const payload = {
					session: "s1",
					events: [
						{
							seq: 1,
							id: "s1-1",
							type: "user.message",
							at: "2026-01-01T00:00:00.000Z",
							text: "hi",
							tool: null,
							toolId: null,
							kind: null,
							isError: false,
							tokens: 0,
						},
					],
				}
				for (let i = 0; i < 2; i++) {
					assert.strictEqual((yield* send("POST", "/machine/said", payload)).status, 200)
				}
				// a turn's end says what it used and how full its context is: kept once, however often it is said
				const spent = { input: 70, output: 30, cached: 900, model: "big" }
				const end = {
					...payload.events[0],
					seq: 2,
					id: "s2-2",
					type: "session.status_idle",
					text: "end_turn",
					tokens: 1000,
					spent,
					context: { used: 48_000, size: 200_000 },
				}
				for (let i = 0; i < 2; i++) {
					const said = { session: "s2", events: [end] }
					assert.strictEqual((yield* send("POST", "/machine/said", said)).status, 200)
				}
				assert.deepStrictEqual(board.costs.context("s2"), { used: 48_000, size: 200_000 })
				assert.deepStrictEqual(board.costs.turns("s2"), [
					{ turn: 2, at: Date.parse(end.at ?? ""), cost: { _tag: "NotKnown" } },
				])
				assert.isNull(board.costs.context("s1"))
				const told = startsOf((yield* send("GET", "/machine/sessions")).text).sessions
				assert.deepStrictEqual(
					told.map((session) => [session.id, session.tools, session.lastSeq]),
					[
						["s1", true, 1],
						["s2", undefined, 2],
					],
				)
				const keyOf = (answer: { readonly text: string }) =>
					Schema.decodeSync(Schema.fromJsonString(Schema.Struct({ key: Schema.String })))(
						answer.text,
					).key
				const first = keyOf(yield* send("POST", "/machine/key", { session: "s1" }))
				assert.match(first, /^kbt_[0-9a-f]{64}$/u)
				const opens = (key: string) =>
					Effect.map(digestOf(key), (digest) => board.codeKeys.byKey(digest)?.person)
				assert.strictEqual(yield* opens(first), ADA)
				const second = keyOf(yield* send("POST", "/machine/key", { session: "s1" }))
				assert.isUndefined(yield* opens(first))
				assert.strictEqual(yield* opens(second), ADA)
				// one not given them has none, and neither has one on another machine
				assert.strictEqual((yield* send("POST", "/machine/key", { session: "s2" })).status, 404)
				board.code.told("s1", "ended", person(ADA, 9), 9)
				assert.isUndefined(yield* opens(second))
				assert.strictEqual((yield* send("POST", "/machine/key", { session: "s1" })).status, 404)
			}),
	)

	it.effect("takes where a session works, and still answers a connector that never says", () =>
		Effect.gen(function* () {
			const { board, gate } = setUp()
			const send = yield* sending(gate)
			yield* send("GET", "/machine/sessions")
			board.machines.saidAcp(MINI, true)
			board.code.start(
				{ id: "s1", title: "Fix login", machine: MINI, harness: "acp" },
				person(ADA, 6),
				"k1",
			)
			// a connector built before places says where the terminal is and how it stands, no more
			assert.strictEqual(
				(yield* send("POST", "/machine/placed", { session: "s1", terminal: "t7" })).status,
				200,
			)
			assert.strictEqual(board.code.get("s1")?.place, null)
			const place = {
				_tag: "Worktree",
				path: "/Users/ada/.config/kira/worktrees/repo-s1",
				branch: "kira/s1",
				base: "0123456789abcdef0123456789abcdef01234567",
			} as const
			assert.deepStrictEqual(yield* send("POST", "/machine/housed", { session: "s1", place }), {
				status: 200,
				text: JSON.stringify({ place }),
			})
			assert.deepStrictEqual(board.code.get("s1")?.place, place)
			// a worktree that did not begin where it was asked to keeps why, and the page says it
			const fellBack = { ...place, fellBack: { why: "origin_unreachable", name: "release/2" } }
			assert.strictEqual(
				(yield* send("POST", "/machine/housed", { session: "s1", place: fellBack })).status,
				200,
			)
			assert.deepStrictEqual(board.code.get("s1")?.place, fellBack)
			// a reason that is no word of this server's is not taken
			assert.strictEqual(
				(yield* send("POST", "/machine/housed", {
					session: "s1",
					place: { ...place, fellBack: { why: "because I felt like it" } },
				})).status,
				400,
			)
			yield* send("POST", "/machine/housed", { session: "s1", place })
			// what its agent lets its person choose is the page's to read, and none of a list's
			assert.isNull(board.code.agentOptions("s1", ADA))
			const options = {
				modes: { current: "plan", offered: [{ id: "plan", name: "Plan" }] },
				options: [
					{
						id: "model",
						name: "Model",
						kind: "model" as const,
						current: "small",
						choices: [
							{ id: "small", name: "Small 5" },
							{ id: "large", name: "Large 5" },
						],
					},
				],
				commands: [{ name: "team:review", description: "Review the changes", hint: "[what]" }],
			}
			assert.strictEqual(
				(yield* send("POST", "/machine/offers", { session: "s1", options })).status,
				200,
			)
			assert.deepStrictEqual(board.code.agentOptions("s1", ADA), options)
			// the commands may name what is on its person's own computer
			assert.deepStrictEqual(board.code.agentOptions("s1", "someone@example.com"), {
				...options,
				commands: [],
			})
			assert.strictEqual(
				(yield* send("POST", "/machine/offers", { session: "s1", options: { modes: "plan" } }))
					.status,
				400,
			)
			// moved to another model there, the session's history says which, and once
			const large = { ...options, options: [{ ...options.options[0], current: "large" }] }
			yield* send("POST", "/machine/offers", { session: "s1", options: large })
			yield* send("POST", "/machine/offers", { session: "s1", options: large })
			assert.deepStrictEqual(
				settingsIn(board.history("code_session", "s1")).map(({ set }) => set),
				[{ _tag: "Option", name: "Model", to: "Large 5" }],
			)
			// one built before it says what else can be set still says its ways of working
			yield* send("POST", "/machine/offers", { session: "s1", options: { modes: options.modes } })
			assert.deepStrictEqual(board.code.agentOptions("s1", ADA), {
				modes: options.modes,
				options: [],
				commands: [],
			})
			// what the machine is told of its sessions is what it always was: nothing new to read
			assert.deepStrictEqual(
				Object.keys(JSON.parse((yield* send("GET", "/machine/sessions")).text).sessions[0]),
				[
					"lastSeq",
					"id",
					"title",
					"harness",
					"terminal",
					"state",
					"prompt",
					"project",
					"ending",
					"terminals",
					"run",
				],
			)
			// what is no place is not taken
			assert.strictEqual(
				(yield* send("POST", "/machine/housed", { session: "s1", place: { _tag: "Shed" } })).status,
				400,
			)
		}),
	)

	it.effect(
		"takes what a session's work changed, and gives it with the session, never in what a machine reads",
		() =>
			Effect.gen(function* () {
				const { board, gate } = setUp()
				const send = yield* sending(gate)
				yield* send("GET", "/machine/sessions")
				board.machines.saidAcp(MINI, true)
				board.code.start(
					{ id: "s1", title: "Fix login", machine: MINI, harness: "acp" },
					person(ADA, 6),
					"k1",
				)
				// a connector built before this never says, and nothing is known
				assert.strictEqual(board.code.work("s1"), null)
				const work = {
					files: [{ path: "src/login.ts", kind: "changed", lines: { added: 3, removed: 1 } }],
					more: 0,
				} as const
				assert.deepStrictEqual(yield* send("POST", "/machine/worked", { session: "s1", work }), {
					status: 200,
					text: JSON.stringify({ files: 1 }),
				})
				assert.deepStrictEqual(board.code.work("s1"), work)
				assert.deepStrictEqual(
					Object.keys(JSON.parse((yield* send("GET", "/machine/sessions")).text).sessions[0]),
					[
						"lastSeq",
						"id",
						"title",
						"harness",
						"terminal",
						"state",
						"prompt",
						"project",
						"ending",
						"terminals",
						"setup",
						"run",
					],
				)
				// what a file holds is no part of it, and is not taken
				assert.strictEqual(
					(yield* send("POST", "/machine/worked", {
						session: "s1",
						work: { files: [{ path: "a", kind: "edited", lines: null }], more: 0 },
					})).status,
					400,
				)
				// nor is another machine's session
				assert.strictEqual(
					(yield* send("POST", "/machine/worked", { session: "none", work })).status,
					403,
				)
			}),
	)

	it.effect(
		"keeps what a session's terminal showed in the bucket, and on the board only how much",
		() =>
			Effect.gen(function* () {
				const { board, gate, kept, bucket } = setUp()
				const send = yield* sending(gate)
				yield* send("GET", "/machine/sessions")
				board.machines.saidAcp(MINI, true)
				board.code.start(
					{ id: "s1", title: "Fix login", machine: MINI, harness: "acp" },
					person(ADA, 6),
					"k1",
				)
				// a connector built before this never sends, and nothing is kept
				assert.strictEqual(board.code.shown("s1"), null)
				const first = "$ bun test\n12 pass\n"
				assert.deepStrictEqual(
					yield* send("POST", "/machine/shown", { session: "s1", text: first }),
					{ status: 200, text: JSON.stringify({ size: first.length }) },
				)
				assert.deepStrictEqual([...kept], [["terminals/s1", first]])
				assert.strictEqual(board.code.shown("s1")?.size, first.length)
				// the board never holds the text: not on the session, not in a backup
				assert.isFalse(JSON.stringify(board.backup()).includes("12 pass"))
				// a later reading replaces it; its size is its bytes, not its letters
				const later = `${first}é done\n`
				assert.strictEqual(
					(yield* send("POST", "/machine/shown", { session: "s1", text: later })).text,
					JSON.stringify({ size: later.length + 1 }),
				)
				assert.deepStrictEqual([...kept], [["terminals/s1", later]])
				// what a machine reads of its sessions is as it was
				assert.deepStrictEqual(
					Object.keys(JSON.parse((yield* send("GET", "/machine/sessions")).text).sessions[0]),
					[
						"lastSeq",
						"id",
						"title",
						"harness",
						"terminal",
						"state",
						"prompt",
						"project",
						"ending",
						"terminals",
						"setup",
						"run",
					],
				)
				// more than is kept of one is not taken, nor nothing, and what was kept stays
				assert.strictEqual(
					(yield* send("POST", "/machine/shown", {
						session: "s1",
						text: "x".repeat(SHOWN_MOST + 1),
					})).status,
					400,
				)
				assert.strictEqual(
					(yield* send("POST", "/machine/shown", { session: "s1", text: "" })).status,
					400,
				)
				assert.deepStrictEqual([...kept], [["terminals/s1", later]])
				// nor another machine's session
				assert.strictEqual(
					(yield* send("POST", "/machine/shown", { session: "none", text: first })).status,
					403,
				)
				// a call this kira does not know is a 404: what a machine built after it reads to stop asking
				assert.strictEqual((yield* send("POST", "/machine/later", { session: "s1" })).status, 404)
				// a bucket that cannot be reached is a fault to try again after, and the board is not told
				bucket.down = true
				const before = board.code.shown("s1")
				assert.isAtLeast(
					(yield* send("POST", "/machine/shown", { session: "s1", text: "newer\n" })).status,
					500,
				)
				assert.deepStrictEqual(board.code.shown("s1"), before)
			}),
	)

	it.effect("takes what an archived session's terminal showed, and keeps nothing of it", () =>
		Effect.gen(function* () {
			const { board, gate, kept } = setUp()
			const send = yield* sending(gate)
			yield* send("GET", "/machine/sessions")
			board.machines.saidAcp(MINI, true)
			board.code.start(
				{ id: "s1", title: "Fix login", machine: MINI, harness: "acp" },
				person(ADA, 5),
				"k1",
			)
			board.code.edit("s1", "archived", false, true, person(ADA, 6), "k9")
			const told = yield* send("POST", "/machine/shown", { session: "s1", text: "the end\n" })
			assert.deepStrictEqual([told.status, told.text], [200, '{"size":0}'])
			assert.strictEqual(kept.size, 0)
			assert.strictEqual(board.code.shown("s1"), null)
		}),
	)

	it.effect(
		"gives what a terminal showed to whoever may watch it, and deletes it when its session is archived",
		() =>
			Effect.gen(function* () {
				const { board, gate, kept, bucket } = setUp()
				const send = yield* sending(gate)
				yield* send("GET", "/machine/sessions")
				board.machines.saidAcp(MINI, true)
				board.code.start(
					{ id: "s1", title: "Fix login", machine: MINI, harness: "acp" },
					person(ADA, 6),
					"k1",
				)
				const read = (path: string, as: string) =>
					Option.getOrThrow(gate.shown(path, "GET")).pipe(
						Effect.provideService(
							HttpServerRequest.HttpServerRequest,
							HttpServerRequest.fromWeb(
								new Request(`http://kira${path}`, { headers: { [ACTOR_HEADER]: as } }),
							),
						),
						Effect.flatMap((response) => {
							const web = HttpServerResponse.toWeb(response)
							return Effect.promise(async () => ({
								status: web.status,
								kind: web.headers.get("content-type"),
								text: await web.text(),
							}))
						}),
					)
				const path = "/api/code/sessions/s1/shown"
				// not a route of this kind: left to the others
				assert.isTrue(Option.isNone(gate.shown("/api/code/sessions/s1/terminal", "GET")))
				assert.isTrue(Option.isNone(gate.shown(path, "POST")))
				// nothing kept yet
				assert.strictEqual((yield* read(path, ADA)).status, 404)
				const text = "$ bun test\n\u001b[32m12 pass\u001b[0m\n"
				yield* send("POST", "/machine/shown", { session: "s1", text })
				// its owner, and anyone else in the workspace: as with the terminal while it was live
				assert.deepStrictEqual(yield* read(path, ADA), {
					status: 200,
					kind: "text/plain; charset=utf-8",
					text,
				})
				assert.strictEqual((yield* read(path, BEN)).text, text)
				// nobody outside it, and no session that is not there
				assert.strictEqual((yield* read(path, "eve@example.com")).status, 403)
				assert.strictEqual((yield* read("/api/code/sessions/none/shown", ADA)).status, 404)
				// archived: nobody reads it, and its bytes go at the next sweep
				board.code.edit("s1", "archived", false, true, person(ADA, 9), "k9")
				assert.strictEqual((yield* read(path, ADA)).status, 404)
				bucket.down = true
				yield* gate.sweepShown
				// a delete that failed leaves it for the next sweep
				assert.deepStrictEqual(board.code.shownGone(), [{ id: "s1", key: "terminals/s1" }])
				bucket.down = false
				yield* gate.sweepShown
				assert.deepStrictEqual([...kept], [])
				assert.deepStrictEqual(board.code.shownGone(), [])
				assert.strictEqual(board.code.shown("s1"), null)
			}),
	)

	it.effect("says why a session could not start", () =>
		Effect.gen(function* () {
			const { board, gate } = setUp()
			const send = yield* sending(gate)
			yield* send("GET", "/machine/sessions")
			board.machines.saidAcp(MINI, true)
			board.code.start(
				{ id: "s1", title: "Fix login", machine: MINI, harness: "acp" },
				person(ADA, 6),
				"k1",
			)
			assert.strictEqual(
				(yield* send("POST", "/machine/told", {
					session: "s1",
					state: "ended",
					why: "tool_missing",
				})).status,
				200,
			)
			assert.deepStrictEqual(board.code.get("s1")?.life, {
				_tag: "NotStarted",
				why: "tool_missing",
			})
		}),
	)

	it.effect("is refused with the statuses it reads", () =>
		Effect.gen(function* () {
			const { board, gate } = setUp()
			const send = yield* sending(gate)
			yield* send("GET", "/machine/sessions")
			board.machines.connect({ id: OTHER, name: "Laptop" }, person(ADA, 3))
			board.machines.saidAcp(OTHER, true)
			board.code.start(
				{ id: "s2", title: "Elsewhere", machine: OTHER, harness: "acp" },
				person(ADA, 6),
				"k1",
			)
			const status = (method: "GET" | "POST", path: string, body?: unknown, as = ADA) =>
				Effect.map(send(method, path, body, as), (answered) => answered.status)
			// another machine's session is not this one's to speak of
			assert.strictEqual(
				yield* status("POST", "/machine/told", { session: "s2", state: "idle" }),
				403,
			)
			assert.strictEqual(
				yield* status("POST", "/machine/placed", { session: "s2", terminal: "t1" }),
				403,
			)
			// nor is a session there is none of
			assert.strictEqual(
				yield* status("POST", "/machine/told", { session: "none", state: "idle" }),
				403,
			)
			// what cannot be read is not taken
			assert.strictEqual(yield* status("POST", "/machine/told", { session: "s2" }), 400)
			assert.strictEqual(
				yield* status("POST", "/machine/placed", { session: "s2", terminal: "No Such" }),
				400,
			)
			// a sign-in made for one person is no machine of another's
			assert.strictEqual(yield* status("GET", "/machine/sessions", undefined, BEN), 404)
			// a call there is none of
			assert.strictEqual(yield* status("GET", "/machine/nothing"), 404)
			// and once its person disconnects it, its sign-in is over
			board.machines.revoke(MINI, person(ADA, 9))
			assert.strictEqual(yield* status("GET", "/machine/sessions"), 401)
			assert.strictEqual(
				yield* status("POST", "/machine/told", { session: "s2", state: "idle" }),
				401,
			)
		}),
	)
})

describe("one changed file, read from its machine for its person", () => {
	const BASE = "a".repeat(40)
	/** A session on Ada's machine with a worktree and three changed files; the machine answers as `answer` says. */
	const worked = (answer: () => PatchAsked, hand = NOT_CONNECTED) => {
		const board = makeBoard(memory())
		board.people.join(ADA, "Ada", person(ADA, 1))
		board.people.invite(BEN, person(ADA, 1))
		board.people.join(BEN, "Ben", person(BEN, 1))
		const asked: Array<readonly [machine: string, session: string, path: string]> = []
		const gate = makeMachineRoutes<string, never, never>(
			board,
			bucketOf().bucket,
			(machine, session, path) =>
				Effect.sync(() => {
					asked.push([machine, session, path])
					return answer()
				}),
			hand,
		)
		gate.admit(MINI, ADA, "Studio Mac mini", 5)
		board.machines.saidAcp(MINI, true)
		board.code.start(
			{ id: "s1", title: "Fix login", machine: MINI, harness: "acp" },
			person(ADA, 6),
			"k1",
		)
		board.code.housed(
			"s1",
			{ _tag: "Worktree", path: "/w/repo-s1", branch: "kira/s1", base: BASE },
			person(ADA, 7),
		)
		board.code.worked(
			"s1",
			{
				files: [
					{ path: "src/a.ts", kind: "changed", lines: { added: 1, removed: 1 } },
					{ path: ".env", kind: "changed", lines: null },
					{ path: "notes.txt", kind: "renamed", from: "deploy.pem", lines: null },
				],
				more: 0,
			},
			person(ADA, 8),
		)
		const read = (id: string, path: string | null, as: string, method = "GET", names = false) => {
			const route = `/api/code/sessions/${id}/${names ? "names" : "patch"}`
			return Option.getOrThrow(gate.patch(route, method)).pipe(
				Effect.provideService(
					HttpServerRequest.HttpServerRequest,
					HttpServerRequest.fromWeb(
						new Request(
							`http://kira${route}${path === null ? "" : `?${names ? "query" : "path"}=${encodeURIComponent(path)}`}`,
							{ headers: { [ACTOR_HEADER]: as } },
						),
					),
				),
				Effect.flatMap((response) => {
					const web = HttpServerResponse.toWeb(response)
					return Effect.promise(async () => ({
						status: web.status,
						cache: web.headers.get("cache-control"),
						body: (await web.json()) as unknown,
					}))
				}),
			)
		}
		return { board, gate, asked, read }
	}
	it.effect("answers machine file reads with the refusals the Code client decodes", () =>
		Effect.gen(function* () {
			const { board, gate } = worked(() => SHOWN)
			const read = (path: string, as = ADA) =>
				Effect.gen(function* () {
					const url = new URL(`http://kira/api/code/sessions/s1/${path}`)
					const response = yield* Effect.provideService(
						Option.getOrThrow(gate.act(url.pathname, "GET")),
						HttpServerRequest.HttpServerRequest,
						HttpServerRequest.fromWeb(new Request(url, { headers: { [ACTOR_HEADER]: as } })),
					)
					const web = HttpServerResponse.toWeb(response)
					const body = yield* Effect.promise(() => web.json())
					return { status: web.status, body }
				})
			const conflict = Schema.decodeUnknownEffect(CodeConflict)
			const starting = yield* read("files")
			assert.strictEqual(starting.status, 409)
			assert.include((yield* conflict(starting.body)).error, "has not started yet")
			board.code.placed("s1", "t1", person(ADA, 9), "placed")
			for (const path of ["files", "files/content?path=/a.txt", "files/search?query=word"]) {
				const offline = yield* read(path)
				assert.strictEqual(offline.status, 409)
				assert.include((yield* conflict(offline.body)).error, "not connected")
				const other = yield* read(path, BEN)
				assert.strictEqual(other.status, 403)
				yield* Schema.decodeUnknownEffect(CodeNotAllowed)(other.body)
			}
		}).pipe(Effect.provide(SecureRandom.layerWebCrypto)),
	)
	it.effect(
		"asks only the worktree owner’s machine for matching tracked names and grants no additional patch access",
		() =>
			Effect.gen(function* () {
				const asked: Array<string> = []
				const { read } = worked(() => SHOWN, {
					...NOT_CONNECTED,
					names: (machine, session, query) =>
						Effect.sync(() => {
							asked.push([machine, session, query].join("/"))
							return ["src/login.ts", "../login", "login.key", "private.ts"]
						}),
				})
				const names = (query: string, as = ADA) => read("s1", query, as, "GET", true)
				assert.strictEqual((yield* names("login", BEN)).status, 403)
				yield* names("a".repeat(97))
				assert.deepStrictEqual(asked, [])
				const result = yield* names("login")
				assert.deepStrictEqual(result.body, {
					machine: MINI,
					id: "s1",
					query: "login",
					paths: ["src/login.ts"],
				})
				assert.strictEqual(result.cache, "private, no-store")
				assert.deepStrictEqual(asked, [MINI + "/s1/login"])
				assert.strictEqual((yield* read("s1", "src/login.ts", ADA)).status, 404)
			}),
	)
	const SHOWN: PatchAsked = {
		_tag: "Answered",
		patch: { _tag: "Shown", before: "one\n", after: "two\n" },
	}

	it.effect("answers its owner with what the machine said, kept by nobody", () =>
		Effect.gen(function* () {
			const { gate, asked, read } = worked(() => SHOWN)
			// not a route of this kind: left to the others
			assert.isTrue(Option.isNone(gate.patch("/api/code/sessions/s1/shown", "GET")))
			assert.isTrue(Option.isNone(gate.patch("/api/code/sessions/s1/patch", "POST")))
			assert.deepStrictEqual(yield* read("s1", "src/a.ts", ADA), {
				status: 200,
				cache: "private, no-store",
				body: { _tag: "Shown", before: "one\n", after: "two\n" },
			})
			assert.deepStrictEqual(asked, [[MINI, "s1", "src/a.ts"]])
		}),
	)

	it.effect(
		"only the person whose session and machine it is: nobody else is answered, and the machine is never asked",
		() =>
			Effect.gen(function* () {
				const { board, asked, read } = worked(() => SHOWN)
				// another member may watch its terminal, and may not read a file off Ada's computer
				const ben = yield* read("s1", "src/a.ts", BEN)
				assert.strictEqual(ben.status, 403)
				assert.deepStrictEqual(ben.body, {
					error:
						"Only the person whose session and machine this is reads a file from that machine.",
				})
				assert.strictEqual((yield* read("s1", "src/a.ts", "eve@example.com")).status, 403)
				// no session like that, and a session on the host has no machine to ask
				assert.strictEqual((yield* read("none", "src/a.ts", ADA)).status, 404)
				board.code.host({ id: "h1", title: "On the host", prompt: "Do it" }, person(ADA, 9), "k3")
				assert.strictEqual((yield* read("h1", "src/a.ts", ADA)).status, 404)
				assert.deepStrictEqual(asked, [])
			}),
	)

	it.effect(
		"only a file its machine said its work changed: a path is no way to anything else",
		() =>
			Effect.gen(function* () {
				const { asked, read } = worked(() => SHOWN)
				for (const path of ["src/b.ts", "../../etc/hosts", "/etc/hosts", "", null]) {
					const answer = yield* read("s1", path, ADA)
					assert.strictEqual(answer.status, 404, String(path))
					assert.deepStrictEqual(answer.body, {
						error: "That file is not among what this session's work changed.",
					})
				}
				assert.deepStrictEqual(asked, [])
			}),
	)

	it.effect(
		"a file whose name says it holds a secret is never asked for, by its new name or its old",
		() =>
			Effect.gen(function* () {
				const { asked, read } = worked(() => SHOWN)
				const hidden = { _tag: "Hidden", why: SECRET_HIDDEN }
				assert.deepStrictEqual((yield* read("s1", ".env", ADA)).body, hidden)
				assert.deepStrictEqual((yield* read("s1", "notes.txt", ADA)).body, hidden)
				assert.deepStrictEqual(asked, [])
			}),
	)

	it.effect(
		"a machine that says nothing is one to update, and one whose line is down is said so",
		() =>
			Effect.gen(function* () {
				let answer: PatchAsked = { _tag: "Unanswered" }
				const { read } = worked(() => answer)
				assert.deepStrictEqual((yield* read("s1", "src/a.ts", ADA)).body, {
					_tag: "Failed",
					why: PATCH_UNANSWERED,
				})
				assert.include(PATCH_UNANSWERED, "Update the connector on that machine to read patches")
				answer = { _tag: "Offline" }
				assert.deepStrictEqual((yield* read("s1", "src/a.ts", ADA)).body, {
					_tag: "Failed",
					why: PATCH_OFFLINE,
				})
				// what the machine itself could not show is passed on as it said it
				answer = { _tag: "Answered", patch: { _tag: "TooLarge" } }
				assert.deepStrictEqual((yield* read("s1", "src/a.ts", ADA)).body, { _tag: "TooLarge" })
			}),
	)

	it.effect(
		"nothing once its worktree is gone, its session is put away, or its machine is revoked",
		() =>
			Effect.gen(function* () {
				const { board, asked, read } = worked(() => SHOWN)
				board.code.housed("s1", { _tag: "Cleared", branch: "kira/s1" }, person(ADA, 9))
				// a worktree that is gone won't come back by asking again: not allowed here, not unavailable
				assert.strictEqual((yield* read("s1", "src/a.ts", ADA)).status, 403)
				board.code.housed(
					"s1",
					{ _tag: "Worktree", path: "/w/repo-s1", branch: "kira/s1", base: BASE },
					person(ADA, 10),
				)
				assert.strictEqual((yield* read("s1", "src/a.ts", ADA)).status, 200)
				board.machines.revoke(MINI, person(ADA, 11))
				assert.strictEqual((yield* read("s1", "src/a.ts", ADA)).status, 404)
				board.code.edit("s1", "archived", false, true, person(ADA, 12), "k9")
				assert.strictEqual((yield* read("s1", "src/a.ts", ADA)).status, 404)
				assert.strictEqual(asked.length, 1)
			}),
	)
})

/** Sends what the door passes on for a machine: the method, path and JSON body; answers the status and the body. */
const sending = (gate: ReturnType<typeof makeMachineRoutes<string, never, never>>) =>
	Effect.map(
		gate.calls,
		(calls) =>
			(method: "GET" | "POST", path: string, body?: unknown, as = ADA) =>
				calls.pipe(
					Effect.provideService(
						HttpServerRequest.HttpServerRequest,
						HttpServerRequest.fromWeb(
							new Request(`http://kira${path}`, {
								method,
								headers: {
									[ACTOR_HEADER]: as,
									[MACHINE_HEADER]: MINI,
									...(body === undefined ? {} : { "content-type": "application/json" }),
								},
								...(body === undefined ? {} : { body: JSON.stringify(body) }),
							}),
						),
					),
					Effect.flatMap((response) => {
						const web = HttpServerResponse.toWeb(response)
						return Effect.promise(async () => ({ status: web.status, text: await web.text() }))
					}),
				),
	)

describe("a session on a machine, stopped and ended from kira", () => {
	const STOPPED: StopAsked = { _tag: "Answered", outcome: "stopped" }
	const SAID: SayAsked = { _tag: "Answered", outcome: "sent" }
	/** Ada's working session on her machine, which answers a stop as `answer` says. */
	const working = (
		answer: StopAsked = STOPPED,
		said: SayAsked = SAID,
		/** what each message is answered before `said`, in order */
		first: Array<SayAsked> = [],
		/** the domain running apps are shown at, where there is one */
		domain?: string,
	) => {
		const names: Array<string | undefined> = []
		/** whether its machine's line is up, and the work it left running behind its answers */
		const line = { up: true, outdated: false }
		/** where what its run started answers */
		const ports: Array<RunLog["ports"][number]> = []
		const keys = makePreviewKeys(Redacted.make("ab".repeat(32)))
		const behind: Array<Effect.Effect<void>> = []
		const board = makeBoard(memory())
		board.people.join(ADA, "Ada", person(ADA, 1))
		board.people.invite(BEN, person(ADA, 1))
		board.people.join(BEN, "Ben", person(BEN, 1))
		const heard: Array<string> = []
		const gate = makeMachineRoutes<string, never, never>(
			board,
			bucketOf().bucket,
			undefined,
			{
				...NOT_CONNECTED,
				stop: (machine, session) =>
					Effect.sync(() => {
						heard.push(`stop ${machine} ${session}`)
						return answer
					}),
				setting: (machine, session, asked) =>
					Effect.sync((): ModeAsked => {
						const what =
							asked._tag === "mode" ? `mode ${asked.mode}` : `${asked.option} ${asked.value}`
						heard.push(`${what} on ${machine} ${session}`)
						return line.outdated ? { _tag: "Outdated" } : { _tag: "Answered", outcome: "set" }
					}),
				say: (machine, session, { text, pictures, mode, id, byItself, attached, kira }) =>
					Effect.sync(() => {
						names.push(id)
						heard.push(
							[
								`say ${machine} ${session} ${text}`,
								...(attached === undefined
									? []
									: [`with ${attached.map((item) => item.name).join(",")}`]),
								...(pictures ?? []).map((each) => each.kind),
								...(kira === undefined ? [] : [`shown as ${kira.line}`]),
								...(mode === undefined ? [] : [mode]),
								...(byItself === undefined ? [] : ["by itself"]),
							].join(" "),
						)
						return first.shift() ?? said
					}),
				online: () => Effect.sync(() => line.up),
				outdated: () => Effect.sync(() => line.outdated),
				runs: () => Effect.sync(() => line.up && !line.outdated),
				runLog: (machine, session, { run, after }) =>
					Effect.sync((): LandAnswer<RunLogTold> => {
						if (!line.up) {
							return { _tag: "Offline" }
						}
						heard.push(`log ${machine} ${session} ${run} ${after}`)
						const log = { from: after, lines: ["ready"], more: false, going: true, ports }
						return { _tag: "Answered", outcome: { _tag: "Log", log } }
					}),
				pick: (machine, session, { run, port, to }) =>
					Effect.sync((): LandAnswer<PickTold> => {
						heard.push(`pick ${machine} ${session} ${run} ${port} ${to}`)
						return port === 20_000
							? {
									_tag: "Answered",
									outcome: { _tag: "Picking", port: 50_001, token: "t", relayed: true },
								}
							: { _tag: "Answered", outcome: { _tag: "Gone" } }
					}),
				takesFiles: () => Effect.sync(() => line.up && !line.outdated),
				poke: (machine) => Effect.sync(() => void heard.push(`poke ${machine}`)),
			},
			(work) => Effect.sync(() => void behind.push(work)),
			undefined,
			undefined,
			undefined,
			domain === undefined || keys === undefined ? undefined : { domain, keys },
		)
		board.machines.connect({ id: MINI, name: "Studio" }, person(ADA, 2))
		board.machines.saidAcp(MINI, true)
		board.code.start(
			{ id: "s1", title: "Fix login", machine: MINI, harness: "acp" },
			person(ADA, 3),
			"k1",
		)
		const placed = () => {
			board.code.placed("s1", "t1", person(ADA, 4), "k2")
			board.code.told("s1", "working", person(ADA, 5), 5)
		}
		const route = (
			action: string,
			as: string,
			id = "s1",
			body?: Said | { readonly mode: string },
			method = "POST",
		) => {
			const path = `/api/code/sessions/${id}/${action}`
			return Option.getOrThrow(gate.act(path, method)).pipe(
				Effect.provideService(
					HttpServerRequest.HttpServerRequest,
					HttpServerRequest.fromWeb(
						new Request(`http://kira${path}`, {
							method,
							headers: { [ACTOR_HEADER]: as },
							...(body === undefined ? {} : { body: JSON.stringify(body) }),
						}),
					),
				),
				Effect.provide(SecureRandom.layerWebCrypto),
				Effect.flatMap((response) => {
					const web = HttpServerResponse.toWeb(response)
					return Effect.promise(async () => ({ status: web.status, said: await web.text() }))
				}),
			)
		}
		/** What the machine reads of its sessions: whether each is to end. */
		const read = gate.calls.pipe(
			Effect.flatMap((calls) =>
				calls.pipe(
					Effect.provideService(
						HttpServerRequest.HttpServerRequest,
						HttpServerRequest.fromWeb(
							new Request("http://kira/machine/sessions", {
								headers: { [ACTOR_HEADER]: ADA, [MACHINE_HEADER]: MINI },
							}),
						),
					),
				),
			),
			Effect.flatMap((response) => Effect.promise(() => HttpServerResponse.toWeb(response).json())),
			Effect.flatMap(
				Schema.decodeUnknownEffect(
					Schema.Struct({
						sessions: Schema.Array(Schema.Struct({ id: Schema.String, ending: Schema.Boolean })),
					}),
				),
			),
			Effect.map(({ sessions }) => sessions),
			Effect.scoped,
		)
		/** One of the routes of what waits, and what it left behind its answer, done. */
		const waits = (
			method: string,
			as: string,
			message?: string,
			body?: { was: string; text?: string },
		) => {
			const path = `/api/code/sessions/s1/waiting${message === undefined ? "" : `/${message}`}`
			return Option.getOrThrow(gate.act(path, method)).pipe(
				Effect.provideService(
					HttpServerRequest.HttpServerRequest,
					HttpServerRequest.fromWeb(
						new Request(`http://kira${path}`, {
							method,
							headers: { [ACTOR_HEADER]: as },
							body: JSON.stringify(body),
						}),
					),
				),
				Effect.provide(SecureRandom.layerWebCrypto),
				Effect.flatMap((response) => {
					const web = HttpServerResponse.toWeb(response)
					return Effect.promise(async () => ({ status: web.status, said: await web.text() }))
				}),
			)
		}
		const settled = Effect.suspend(() =>
			Effect.forEach(behind.splice(0), (work) => work, { discard: true }),
		)
		/** Its machine says how it stands now, and what that set going is done. */
		const stands = (state: "idle" | "working" | "waiting", restarted?: true) =>
			gate.calls.pipe(
				Effect.flatMap((calls) =>
					calls.pipe(
						Effect.provideService(
							HttpServerRequest.HttpServerRequest,
							HttpServerRequest.fromWeb(
								new Request("http://kira/machine/told", {
									method: "POST",
									headers: {
										[ACTOR_HEADER]: ADA,
										[MACHINE_HEADER]: MINI,
										"content-type": "application/json",
									},
									body: JSON.stringify({ session: "s1", state, restarted }),
								}),
							),
						),
					),
				),
				Effect.scoped,
				Effect.andThen(settled),
			)
		return { board, gate, heard, line, names, placed, ports, read, route, settled, stands, waits }
	}

	it.effect("works as its owner picks, and nobody else's pick reaches its machine", () =>
		Effect.gen(function* () {
			const { board, heard, line, placed, route } = working()
			placed()
			assert.strictEqual((yield* route("mode", BEN, "s1", { mode: "plan" })).status, 403)
			assert.deepStrictEqual(heard, [])
			assert.strictEqual((yield* route("mode", ADA, "s1", { mode: "plan" })).status, 204)
			const model = { option: "model", value: "large" }
			assert.strictEqual((yield* route("option", BEN, "s1", model)).status, 403)
			assert.strictEqual((yield* route("option", ADA, "s1", model)).status, 204)
			assert.deepStrictEqual(heard, [`mode plan on ${MINI} s1`, `model large on ${MINI} s1`])
			line.outdated = true
			const old = yield* route("mode", ADA, "s1", { mode: "plan" })
			assert.strictEqual(old.status, 409)
			assert.match(old.said, /run git pull and bun install/u)
			board.code.told("s1", "ended", person(ADA, 6), 6)
			assert.strictEqual((yield* route("mode", ADA, "s1", { mode: "plan" })).status, 409)
		}),
	)

	it.effect("is stopped by its owner alone, and nobody is told of what they did themselves", () =>
		Effect.gen(function* () {
			const { board, gate, heard, placed, route } = working()
			placed()
			// a session that is not on a machine, and every other path, is left to the others
			assert.isTrue(Option.isNone(gate.act("/api/code/sessions/s2/end", "POST")))
			assert.isTrue(Option.isNone(gate.act("/api/code/sessions/s1/asks", "POST")))
			assert.strictEqual((yield* route("interrupt", BEN)).status, 403)
			assert.strictEqual((yield* route("interrupt", "eve@example.com")).status, 403)
			assert.deepStrictEqual(heard, [])
			assert.strictEqual((yield* route("interrupt", ADA)).status, 204)
			assert.deepStrictEqual(heard, [`stop ${MINI} s1`])
			assert.deepStrictEqual(board.code.get("s1")?.life, {
				_tag: "Terminal",
				terminal: "s1",
				standing: "idle",
			})
			// its machine says the same a moment later: still nothing to tell
			board.code.told("s1", "idle", person(ADA, 9), 9)
			assert.strictEqual(board.notices.inbox(ADA).entries.length, 0)
		}),
	)

	it.effect("rejects unsupported or unwritable follow-up pictures with a retry action", () =>
		Effect.gen(function* () {
			const { route, placed } = working(STOPPED, SAID, [
				{ _tag: "Outdated" },
				{ _tag: "Answered", outcome: "failed" },
			])
			placed()
			const send = () =>
				route("messages", ADA, "s1", {
					text: "",
					pictures: [{ mediaType: "image/png", data: "AQID" }],
				})
			const old = yield* send()
			assert.strictEqual(old.status, 409)
			assert.include(old.said, "Update the connector")
			const failed = yield* send()
			assert.strictEqual(failed.status, 409)
			assert.include(failed.said, "pictures folder")
		}),
	)
	it.effect("is spoken to by its owner alone, once it has a terminal and until it ends", () =>
		Effect.gen(function* () {
			const { board, heard, placed, route } = working()
			const say = (as: string, body?: Said) => route("messages", as, "s1", body)
			const early = yield* say(ADA, { text: "fix it" })
			assert.deepStrictEqual([early.status, early.said.includes("not open yet")], [409, true])
			placed()
			assert.strictEqual((yield* say(BEN, { text: "fix it" })).status, 403)
			assert.strictEqual((yield* say("eve@example.com", { text: "fix it" })).status, 403)
			for (const body of [{}, { text: "  " }, { text: "a".repeat(100_001) }]) {
				assert.strictEqual((yield* say(ADA, body)).status, 400)
			}
			const picture = { mediaType: "image/jpeg", data: "aGk=" }
			const many = Array.from({ length: 9 }, () => picture)
			assert.strictEqual((yield* say(ADA, { text: "look", pictures: [{}] })).status, 400)
			assert.strictEqual((yield* say(ADA, { text: "look", pictures: many })).status, 400)
			const big = [{ ...picture, data: "a".repeat(1_400_001) }]
			assert.strictEqual((yield* say(ADA, { text: "look", pictures: big })).status, 413)
			assert.deepStrictEqual(heard, [])
			const sent = yield* say(ADA, { text: " fix it " })
			assert.deepStrictEqual([sent.status, sent.said], [200, '{"outcome":"sent"}'])
			assert.deepStrictEqual(heard, [`say ${MINI} s1 fix it rest`])
			// a picture may go without a word
			assert.strictEqual((yield* say(ADA, { text: "", pictures: [picture] })).status, 200)
			assert.strictEqual(heard.at(-1), `say ${MINI} s1  jpg rest`)
			// into its work, where it says so
			assert.strictEqual((yield* say(ADA, { text: "now", mode: "steer" })).status, 200)
			assert.strictEqual(heard.at(-1), `say ${MINI} s1 now steer`)
			assert.strictEqual((yield* say(BEN, { text: "now", mode: "steer" })).status, 403)
			assert.strictEqual((yield* say(ADA, { text: "now", mode: "shout" })).status, 400)
			// what was said is kept nowhere
			assert.notInclude(JSON.stringify(board.backup()), "fix it")
			board.code.told("s1", "ended", person(ADA, 9), 9)
			assert.strictEqual((yield* say(ADA, { text: "more" })).status, 409)
		}),
	)

	it.effect(
		"brings what its words name of kira, read for its owner, and stops at what is not there",
		() =>
			Effect.gen(function* () {
				const { board, heard, placed, route } = working()
				board.issues.file({ id: "i1", title: "Login breaks" }, person(ADA, 2), "i1")
				placed()
				const say = (text: string) => route("messages", ADA, "s1", { text })
				assert.strictEqual((yield* say("Fix KIR-1 first")).status, 200)
				assert.deepStrictEqual(heard, [`say ${MINI} s1 Fix KIR-1 first with KIR-1 rest`])
				// what is not there is said before anything is sent
				const missing = yield* say("Fix KIR-1 and KIR-42")
				assert.strictEqual(missing.status, 409)
				assert.include(missing.said, "KIR-42 isn't here")
				assert.strictEqual(heard.length, 1)
				// words that name nothing go as they always did
				assert.strictEqual((yield* say("Use UTF-8")).status, 200)
				assert.strictEqual(heard.at(-1), `say ${MINI} s1 Use UTF-8 rest`)
			}),
	)

	it.effect(
		"holds a message while its agent works, for its owner alone, and sends it as the agent rests",
		() =>
			Effect.gen(function* () {
				const { board, heard, names, placed, route, settled, stands, waits } = working(
					STOPPED,
					SAID,
					[{ _tag: "Answered", outcome: "busy" }],
				)
				placed()
				const queue = (as: string, text: string, more?: Said) =>
					route("messages", as, "s1", { text, mode: "queue", ...more })
				assert.strictEqual((yield* queue(BEN, "later")).status, 403)
				const pictures = [{ mediaType: "image/jpeg", data: "aGk=" }]
				assert.strictEqual((yield* queue(ADA, "look", { pictures })).status, 400)
				const first = yield* queue(ADA, "first")
				assert.deepStrictEqual([first.status, first.said.includes('"queued"')], [200, true])
				yield* queue(ADA, "second")
				yield* settled
				assert.deepStrictEqual(heard, [])
				const texts = () => board.codeWaiting.list("s1", person(ADA, 9)).map(({ text }) => text)
				assert.deepStrictEqual(texts(), ["first", "second"])
				assert.strictEqual((yield* waits("GET", BEN)).status, 403)
				assert.include((yield* waits("GET", ADA)).said, '{"waiting":[{"id":"wait')
				// one that asks is never typed to
				yield* stands("waiting")
				assert.deepStrictEqual(heard, [])
				// the machine saw it go to work again first: it goes the next time, and the second after it
				yield* stands("idle")
				assert.deepStrictEqual([heard.length, texts()], [1, ["first", "second"]])
				yield* stands("idle")
				assert.deepStrictEqual(heard, Array(2).fill(`say ${MINI} s1 first rest by itself`))
				assert.strictEqual(names[0], names[1])
				assert.deepStrictEqual(texts(), ["second"])
				const [second] = board.codeWaiting.list("s1", person(ADA, 9))
				const correction = { was: "second", text: "corrected" }
				assert.strictEqual((yield* waits("PATCH", BEN, second?.id, correction)).status, 403)
				assert.strictEqual((yield* waits("PATCH", ADA, second?.id, correction)).status, 204)
				assert.strictEqual((yield* waits("DELETE", ADA, second?.id, { was: "second" })).status, 409)
				assert.deepStrictEqual(texts(), ["corrected"])
				assert.strictEqual((yield* waits("DELETE", BEN, second?.id)).status, 403)
				assert.strictEqual((yield* waits("DELETE", ADA, second?.id)).status, 204)
				assert.strictEqual((yield* waits("DELETE", ADA, second?.id)).status, 404)
				yield* stands("idle")
				assert.strictEqual(heard.length, 2)
			}),
	)

	it.effect("says to update a connector that takes no words, and keeps what waits for it", () =>
		Effect.gen(function* () {
			const { board, line, placed, route, stands, waits } = working(STOPPED, { _tag: "Outdated" })
			const update = "Update the connector on this machine to send messages from here."
			placed()
			yield* route("messages", ADA, "s1", { text: "later", mode: "queue" })
			assert.notInclude((yield* waits("GET", ADA)).said, update)
			line.outdated = true
			// one that waits goes nowhere as the agent rests, and waits as it did
			yield* stands("idle")
			const [kept] = board.codeWaiting.list("s1", person(ADA, 9))
			assert.deepStrictEqual([kept?.text, kept?.state], ["later", "Waiting"])
			assert.include((yield* waits("GET", ADA)).said, update)
			// nor does it when its person presses Send, nor one that steers
			const pressed = yield* waits("POST", ADA, `${kept?.id}/send`)
			const steered = yield* route("messages", ADA, "s1", { text: "now", mode: "steer" })
			for (const { status, said } of [pressed, steered]) {
				assert.strictEqual(status, 409)
				assert.include(said, update)
			}
			const after = board.codeWaiting.list("s1", person(ADA, 9))
			assert.deepStrictEqual(
				after.map(({ text, state }) => [text, state]),
				[["later", "Waiting"]],
			)
			// with nothing before it, what is said at rest is turned away too, and kept nowhere
			yield* waits("DELETE", ADA, kept?.id)
			const asked = yield* route("messages", ADA, "s1", { text: "look" })
			assert.deepStrictEqual([asked.status, asked.said.includes(update)], [409, true])
			assert.deepStrictEqual(board.codeWaiting.list("s1", person(ADA, 9)), [])
		}),
	)

	it.effect("keeps what was written while its machine was away until its owner sends it", () =>
		Effect.gen(function* () {
			const { board, heard, line, placed, route, stands, waits } = working(STOPPED, SAID, [
				{ _tag: "Offline" },
			])
			placed()
			const states = () =>
				board.codeWaiting.list("s1", person(ADA, 9)).map(({ text, state }) => [text, state])
			line.up = false
			yield* route("messages", ADA, "s1", { text: "while away", mode: "queue" })
			const [away] = board.codeWaiting.list("s1", person(ADA, 9))
			// pressed while it is still away: it stays its owner's to send
			assert.strictEqual((yield* waits("POST", ADA, `${away?.id}/send`)).status, 409)
			assert.deepStrictEqual(states(), [["while away", "Offline"]])
			line.up = true
			yield* stands("idle")
			assert.strictEqual(heard.length, 1)
			assert.strictEqual((yield* waits("POST", BEN, `${away?.id}/send`)).status, 403)
			assert.strictEqual((yield* waits("POST", ADA, `${away?.id}/send`)).said, '{"outcome":"sent"}')
			assert.deepStrictEqual(states(), [])
		}),
	)

	it.effect("goes by itself after a short drop, as the same agent next rests", () =>
		Effect.gen(function* () {
			const { board, heard, line, placed, route, stands, waits } = working(STOPPED, SAID, [
				{ _tag: "Offline" },
			])
			placed()
			const states = () =>
				board.codeWaiting.list("s1", person(ADA, 9)).map(({ text, state }) => [text, state])
			yield* route("messages", ADA, "s1", { text: "before", mode: "queue" })
			line.up = false
			// looked at, and tried, while the line is down: nothing was handed over, so it waits on
			yield* waits("GET", ADA)
			yield* stands("idle")
			assert.deepStrictEqual(states(), [["before", "Waiting"]])
			line.up = true
			yield* stands("idle")
			assert.deepStrictEqual(heard, Array(2).fill(`say ${MINI} s1 before rest by itself`))
			assert.deepStrictEqual(states(), [])
		}),
	)

	it.effect("takes its owner's no to its setup, tells its machine to look, and takes no yes", () =>
		Effect.gen(function* () {
			const { board, heard, route } = working()
			board.projects.create({ id: "p1", title: "Launch" }, person(ADA, 4), "p1")
			board.projects.edit("p1", "setup_script", null, "bun install", person(BEN, 5), "p2")
			board.code.edit("s1", "project", null, "p1", person(ADA, 6), "p3")
			assert.deepStrictEqual(board.codeSetup.wanted("s1"), {
				plan: { script: "bun install", copy: null },
				answer: null,
				state: null,
			})
			board.codeSetup.told("s1", { _tag: "Asks" }, 6)
			const no = { _tag: "No", plan: { script: "bun install", copy: null } }
			assert.strictEqual((yield* route("setup", BEN, "s1", no)).status, 403)
			// a page from before this still offers it
			const yes = yield* route("setup", ADA, "s1", { ...no, _tag: "Yes" })
			assert.deepStrictEqual([yes.status, yes.said.includes("on the machine itself")], [400, true])
			const other = { _tag: "No", plan: { script: "bun install ", copy: null } }
			assert.strictEqual((yield* route("setup", ADA, "s1", other)).status, 409)
			assert.deepStrictEqual(heard, [])
			assert.strictEqual((yield* route("setup", ADA, "s1", no)).status, 204)
			assert.deepStrictEqual(heard, [`poke ${MINI}`])
			assert.strictEqual(board.codeSetup.wanted("s1").answer?._tag, "No")
		}),
	)

	it.effect("is its owner's to send once another agent runs there", () =>
		Effect.gen(function* () {
			const { board, heard, placed, route, stands, waits } = working()
			placed()
			const states = () => board.codeWaiting.list("s1", person(ADA, 9)).map(({ state }) => state)
			yield* route("messages", ADA, "s1", { text: "before", mode: "queue" })
			yield* stands("idle", true)
			yield* stands("idle")
			assert.deepStrictEqual(heard, [])
			assert.deepStrictEqual(states(), ["Offline"])
			// one written since goes by itself; the one before goes as its owner presses Send
			const [before] = board.codeWaiting.list("s1", person(ADA, 9))
			yield* waits("POST", ADA, `${before?.id}/send`)
			yield* route("messages", ADA, "s1", { text: "since", mode: "queue" })
			yield* stands("idle")
			assert.deepStrictEqual(heard, [
				`say ${MINI} s1 before rest`,
				`say ${MINI} s1 since rest by itself`,
			])
		}),
	)

	it.effect(
		"is its owner's to send once its agent is gone, or nobody can say it did not arrive",
		() =>
			Effect.gen(function* () {
				for (const [answer, state] of [
					// the machine has no such agent running any more
					[{ _tag: "Answered", outcome: "no_terminal" }, "Offline"],
					// it could not say, or the line was lost with the message on it
					[{ _tag: "Answered", outcome: "failed" }, "Sending"],
					[{ _tag: "Unanswered" }, "Sending"],
				] as const) {
					const { board, heard, placed, route, stands } = working(STOPPED, SAID, [answer])
					placed()
					yield* route("messages", ADA, "s1", { text: "before", mode: "queue" })
					yield* stands("idle")
					yield* stands("idle")
					assert.strictEqual(heard.length, 1)
					assert.strictEqual(board.codeWaiting.list("s1", person(ADA, 9))[0]?.state, state)
				}
				const { board, heard, placed, route, stands, waits } = working()
				placed()
				yield* route("messages", ADA, "s1", { text: "before", mode: "queue" })
				board.code.told("s1", "ended", person(ADA, 9), 9)
				yield* stands("idle")
				assert.deepStrictEqual(heard, [])
				const [left] = board.codeWaiting.list("s1", person(ADA, 9))
				assert.strictEqual((yield* waits("POST", ADA, `${left?.id}/send`)).status, 409)
			}),
	)

	it.effect(
		"keeps a message its agent could not take just then, when nobody said how it goes",
		() =>
			Effect.gen(function* () {
				const { board, heard, line, placed, route } = working(STOPPED, SAID, [
					{ _tag: "Answered", outcome: "busy" },
					{ _tag: "Offline" },
					{ _tag: "Answered", outcome: "busy" },
				])
				placed()
				const say = (body: Said) => route("messages", ADA, "s1", body)
				assert.include((yield* say({ text: "busy" })).said, '"outcome":"queued"')
				assert.strictEqual(heard.at(-1), `say ${MINI} s1 busy rest`)
				line.up = false
				board.codeWaiting.remove(
					board.codeWaiting.list("s1", person(ADA, 9))[0]?.id ?? "",
					person(ADA, 9),
				)
				assert.include((yield* say({ text: "away" })).said, '"outcome":"queued"')
				assert.deepStrictEqual(
					board.codeWaiting.list("s1", person(ADA, 9)).map(({ text, state }) => [text, state]),
					[["away", "Offline"]],
				)
				// a picture can't wait: its person has it back, with why
				const pictures = [{ mediaType: "image/jpeg", data: "aGk=" }]
				assert.strictEqual((yield* say({ text: "look", pictures })).status, 409)
			}),
	)

	it.effect("never sends one again by itself when its end is not known", () =>
		Effect.gen(function* () {
			const { board, heard, names, placed, route, stands, waits } = working(STOPPED, SAID, [
				{ _tag: "Unanswered" },
				{ _tag: "Answered", outcome: "busy" },
			])
			placed()
			yield* route("messages", ADA, "s1", { text: "once", mode: "queue" })
			yield* stands("idle")
			yield* stands("idle")
			assert.strictEqual(heard.length, 1)
			const [one] = board.codeWaiting.list("s1", person(ADA, 9))
			assert.strictEqual(one?.state, "Sending")
			assert.strictEqual((yield* waits("POST", ADA, `${one?.id}/send`)).status, 409)
			assert.strictEqual(heard.length, 1)
			// a while on its owner sends it again: turned away, it is still not known to have arrived
			yield* TestClock.adjust(UNSURE_AFTER)
			assert.strictEqual((yield* waits("POST", ADA, `${one?.id}/send`)).status, 409)
			yield* stands("idle")
			assert.strictEqual(heard.length, 2)
			assert.strictEqual((yield* waits("POST", ADA, `${one?.id}/send`)).said, '{"outcome":"sent"}')
			assert.strictEqual(new Set(names).size, 1)
			assert.deepStrictEqual(board.codeWaiting.list("s1", person(ADA, 9)), [])
		}),
	)

	it.effect(
		"runs its project's run script at its owner's press alone, and stops it at another",
		() =>
			Effect.gen(function* () {
				const { board, gate, heard, line, placed } = working()
				placed()
				board.projects.create({ id: "p1", title: "Kiosk" }, person(ADA, 6), "r0")
				board.projects.edit("p1", "run_script", null, "bun dev", person(ADA, 6), "r1")
				board.code.edit("s1", "project", null, "p1", person(ADA, 6), "r2")
				const KIRAS = { origin: "https://kira.example" }
				const request = (
					path: string,
					method: string,
					as: string,
					body?: Said,
					more: Record<string, string> = {},
				) =>
					HttpServerRequest.fromWeb(
						new Request(`http://kira${path}`, {
							method,
							headers: {
								[ACTOR_HEADER]: as,
								[MACHINE_HEADER]: MINI,
								"content-type": "application/json",
								...more,
							},
							...(body === undefined ? {} : { body: JSON.stringify(body) }),
						}),
					)
				const asks = (
					method: string,
					as: string,
					body?: Said,
					run = "",
					more: Record<string, string> = {},
				) => {
					const path = `/api/code/sessions/s1/run${run}`
					return Option.getOrThrow(gate.act(path.replace(/\?.*$/u, ""), method)).pipe(
						Effect.provideService(
							HttpServerRequest.HttpServerRequest,
							request(path, method, as, body, more),
						),
						Effect.map(({ status }) => status),
					)
				}
				const told = (body: Said) =>
					gate.calls.pipe(
						Effect.flatMap((calls) =>
							calls.pipe(
								Effect.provideService(
									HttpServerRequest.HttpServerRequest,
									request("/machine/run", "POST", ADA, body),
								),
							),
						),
						Effect.map(({ status }) => status),
						Effect.scoped,
					)
				assert.strictEqual(yield* asks("POST", BEN, { id: "r1" }), 403)
				// a connector that knows of no runs is asked for none
				line.outdated = true
				assert.strictEqual(yield* asks("POST", ADA, { id: "r1" }), 409)
				line.outdated = false
				assert.deepStrictEqual(heard, [])
				assert.strictEqual(yield* asks("POST", ADA, { id: "r1" }), 204)
				assert.deepStrictEqual(heard, [`poke ${MINI}`])
				const said = { session: "s1", id: "r1", state: { _tag: "Going", port: 20_000 } }
				assert.strictEqual(yield* told({ ...said, session: "none" }), 403)
				assert.strictEqual(yield* told(said), 200)
				const send = yield* sending(gate)
				const { text } = yield* send("GET", "/machine/sessions")
				const [run] = runsReadBefore(text)
				assert.deepStrictEqual(run?.state, {
					_tag: "Going",
					terminal: "none",
					port: 20_000,
					address: null,
				})
				assert.throws(() => runsReadBefore(text.replace('"terminal":"none",', "")))
				assert.throws(() => runsReadBefore(text.replace(/,"address":null|"address":null,/u, "")))
				assert.strictEqual(CONNECTOR_OLDEST, "0.0.0", RUNS_READ_UNTIL)
				assert.strictEqual(yield* asks("GET", BEN), 200)
				// what it wrote is its owner's alone to read, from a line it names
				assert.strictEqual(yield* asks("GET", BEN, undefined, "/r1/log"), 403)
				assert.strictEqual(yield* asks("GET", ADA, undefined, "/r1/log?after=x"), 400)
				assert.deepStrictEqual(heard, [`poke ${MINI}`])
				assert.strictEqual(yield* asks("GET", ADA, undefined, "/r1/log?after=3"), 200)
				assert.strictEqual(heard.at(-1), `log ${MINI} s1 r1 3`)
				line.up = false
				assert.strictEqual(yield* asks("GET", ADA, undefined, "/r1/log"), 409)
				line.up = true
				// who may look at the app it started, once it has a domain to be shown at: here it has none
				assert.strictEqual(yield* asks("GET", ADA, undefined, "/r1/preview?port=20000"), 409)
				assert.strictEqual(yield* asks("POST", BEN, { shared: true }, "/r1/shared"), 403)
				assert.strictEqual(yield* asks("POST", ADA, { shared: true }, "/r1/shared"), 204)
				assert.isTrue(board.codeScriptRuns.shown("s1", person(BEN, 9), true).run?.shared)
				assert.strictEqual(yield* asks("POST", ADA, { shared: false }, "/r1/shared"), 204)
				// its owner alone points at what it runs, from kira's own page
				assert.strictEqual(yield* asks("POST", BEN, { port: 20_000 }, "/r1/pick"), 403)
				assert.strictEqual(yield* asks("POST", ADA, { port: 20_000 }, "/r1/pick"), 400)
				assert.strictEqual(yield* asks("POST", ADA, { port: 20_000 }, "/r1/pick", KIRAS), 200)
				assert.strictEqual(heard.at(-1), `pick ${MINI} s1 r1 20000 https://kira.example`)
				assert.strictEqual(yield* asks("POST", ADA, { port: 1 }, "/r1/pick", KIRAS), 409)
				// nor from another device, where kira has no domain to show it at
				const away = { port: 20_000, away: true }
				assert.strictEqual(yield* asks("POST", ADA, away, "/r1/pick", KIRAS), 409)
				assert.strictEqual(yield* asks("DELETE", BEN, undefined, "/r1"), 403)
				assert.isFalse(board.codeScriptRuns.wanted("s1")?.stopping)
				assert.strictEqual(yield* asks("DELETE", ADA, undefined, "/r1"), 204)
				assert.isTrue(board.codeScriptRuns.wanted("s1")?.stopping)
			}).pipe(Effect.provide(SecureRandom.layerWebCrypto)),
	)

	it.effect("tells a member it is shared with which ports kept for it answer, and no other", () =>
		Effect.gen(function* () {
			const { board, heard, line, placed, ports, route } = working(
				STOPPED,
				SAID,
				[],
				"previews.example",
			)
			placed()
			board.projects.create({ id: "p1", title: "Kiosk" }, person(ADA, 6), "r0")
			board.projects.edit("p1", "run_script", null, "bun dev", person(ADA, 6), "r1")
			board.code.edit("s1", "project", null, "p1", person(ADA, 6), "r2")
			board.codeScriptRuns.start("s1", "r1", person(ADA, 7), 7, true)
			board.codeScriptRuns.told("s1", "r1", { _tag: "Going", port: 20_000 })
			ports.push(
				{ port: 5432, kept: false },
				{ port: 20_001, kept: true },
				{ port: 20_004, kept: true },
				// whatever its machine calls it
				{ port: 20_010, kept: true },
			)
			const runFor = (as: string) =>
				Effect.map(route("run", as, "s1", undefined, "GET"), ({ said }) => runIn(said).run)
			assert.notProperty(yield* runFor(BEN), "answers")
			board.codeScriptRuns.share("s1", "r1", true, person(ADA, 8))
			// its owner reads them with its log
			assert.notProperty(yield* runFor(ADA), "answers")
			assert.deepStrictEqual(heard, [])
			const { said } = yield* route("run", BEN, "s1", undefined, "GET")
			assert.deepStrictEqual(runIn(said).run?.answers, [20_001, 20_004])
			assert.notInclude(said, "ready")
			assert.notInclude(said, "5432")
			line.up = false
			assert.notProperty(yield* runFor(BEN), "answers")
			line.up = true
			heard.length = 0
			board.people.setRole(BEN, "viewer", person(ADA, 9))
			assert.notProperty(yield* runFor(BEN), "answers")
			assert.deepStrictEqual(heard, [])
		}),
	)

	it.effect(
		"is sent comments on its changes by its owner alone, once it rests, and each once",
		() =>
			Effect.gen(function* () {
				const { board, heard, names, placed, route } = working(STOPPED, SAID, [
					{ _tag: "Answered", outcome: "busy" },
					{ _tag: "Unanswered" },
				])
				placed()
				board.codeComments.add(
					{
						id: "comment_1",
						session: "s1",
						path: "src/a.ts",
						side: "after",
						from: 3,
						to: 3,
						quoted: "const a = 1",
						text: "Why one?",
					},
					person(ADA, 6),
					"c1",
				)
				const send = (as: string, more: Said = {}) =>
					route("comments", as, "s1", { ids: ["comment_1"], ...more })
				const state = () => board.codeComments.of("s1", person(ADA, 9)).comments.at(0)?.state._tag
				assert.strictEqual((yield* send(BEN)).status, 403)
				assert.deepStrictEqual(heard, [])
				// at work: turned away whole, so it is still unsent
				const busy = yield* send(ADA)
				assert.deepStrictEqual([busy.status, busy.said.includes("once it rests")], [409, true])
				assert.include(heard.at(0) ?? "", "Why one?")
				assert.match(heard.at(0) ?? "", / rest$/u)
				assert.strictEqual(state(), "Draft")
				// no answer: nobody knows, so the same message goes again under the same name
				assert.strictEqual((yield* send(ADA)).status, 409)
				assert.strictEqual(state(), "Sending")
				assert.strictEqual((yield* send(ADA)).status, 204)
				assert.strictEqual(state(), "Sent")
				assert.strictEqual(names.length, 3)
				assert.strictEqual(names.at(1), names.at(2))
				assert.notStrictEqual(names.at(0), names.at(1))
				// sent is sent: pressed again nothing is said
				assert.strictEqual((yield* send(ADA)).status, 204)
				assert.strictEqual(heard.length, 3)
			}),
	)

	it.effect("is sent what was written on its pull request by its owner alone, quoted, once", () =>
		Effect.gen(function* () {
			const { board, heard, placed, route } = working(STOPPED, SAID, [{ _tag: "Unanswered" }])
			placed()
			board.projects.create({ id: "p1", title: "Web" }, person(ADA, 5), "p1")
			board.projects.edit("p1", "repo", null, "https://github.com/acme/web", person(ADA, 5), "p1r")
			const pull = { repo: "acme/web", number: 7, url: null }
			board.pullRequests.seen(
				{
					...pull,
					title: "Go",
					url: "https://github.com/acme/web/pull/7",
					state: "open",
					body: "",
					branch: "kira/s1",
				},
				5,
			)
			board.pullComments.heard(
				{
					...pull,
					id: "comment:1",
					author: "mallory",
					writer: "other",
					verdict: null,
					body: "Rename this",
					path: null,
					line: null,
					did: "written",
				},
				6,
			)
			const send = (as: string) =>
				route("pull-comments", as, "s1", { ids: ["acme/web#7/comment:1"] })
			assert.strictEqual((yield* send(BEN)).status, 403)
			assert.deepStrictEqual(heard, [])
			assert.strictEqual((yield* send(ADA)).status, 409)
			assert.strictEqual((yield* send(ADA)).status, 204)
			assert.strictEqual((yield* send(ADA)).status, 204)
			assert.strictEqual(heard.length, 2)
			assert.strictEqual(heard.at(0), heard.at(1))
			assert.include(heard.at(1) ?? "", "mallory wrote:\n> Rename this")
			// its conversation shows it as kira's, never as its person's own words
			assert.include(heard.at(1) ?? "", "shown as Comments on pull request #7")
		}),
	)

	it.effect("has comments nobody knows the end of settled by its owner's own word", () =>
		Effect.gen(function* () {
			const { board, heard, placed, route } = working(STOPPED, {
				_tag: "Answered",
				outcome: "failed",
			})
			placed()
			board.codeComments.add(
				{
					id: "comment_1",
					session: "s1",
					path: "src/a.ts",
					side: "after",
					from: 3,
					to: 3,
					quoted: "const a = 1",
					text: "Why one?",
				},
				person(ADA, 6),
				"c1",
			)
			const send = (as: string, more: Said = {}) =>
				route("comments", as, "s1", { ids: ["comment_1"], ...more })
			const state = () => board.codeComments.of("s1", person(ADA, 9)).comments.at(0)?.state._tag
			assert.strictEqual((yield* send(ADA)).status, 409)
			assert.strictEqual(state(), "Sending")
			assert.strictEqual((yield* send(BEN, { settle: "arrived" })).status, 403)
			assert.strictEqual((yield* send(ADA, { settle: "not_arrived" })).status, 204)
			assert.strictEqual(state(), "Draft")
			assert.strictEqual((yield* send(ADA)).status, 409)
			assert.strictEqual((yield* send(ADA, { settle: "arrived" })).status, 204)
			assert.strictEqual(state(), "Sent")
			assert.strictEqual(heard.length, 2)
		}),
	)

	it.effect(
		"says an answer to an ask was taken only where it was, and what is not known as that",
		() =>
			Effect.gen(function* () {
				const pick = { ask: "9001", option: "allow_once" }
				for (const [answer, words] of [
					[{ _tag: "Offline" }, "did not reach the machine"],
					[{ _tag: "Unanswered" }, "did not say whether it took your answer"],
					[{ _tag: "Answered", outcome: "failed" }, "no longer asks this"],
					[{ _tag: "Answered", outcome: "no_terminal" }, "no longer running there"],
				] as const) {
					const { placed, route } = working(STOPPED, answer)
					placed()
					const { status, said } = yield* route("messages", ADA, "s1", { text: "", pick })
					assert.strictEqual(status, 409)
					assert.include(said, words)
				}
				const { placed, route } = working()
				placed()
				assert.strictEqual((yield* route("messages", ADA, "s1", { text: "", pick })).status, 204)
			}),
	)

	it.effect("says why a message did not reach its agent", () =>
		Effect.gen(function* () {
			for (const [answer, words] of [
				[{ _tag: "Offline" }, "not connected"],
				[{ _tag: "Unanswered" }, "may have this all the same"],
				[{ _tag: "Answered", outcome: "asks" }, "Answer in the terminal first"],
				[{ _tag: "Answered", outcome: "busy" }, "once it rests"],
				[{ _tag: "Answered", outcome: "full" }, "Too many"],
				[{ _tag: "Answered", outcome: "failed" }, "Look there"],
				[{ _tag: "Answered", outcome: "no_terminal", why: "Its disk is full." }, "disk is full"],
				[{ _tag: "Answered", outcome: "no_terminal" }, "no longer running there"],
			] as const) {
				const { placed, route } = working(STOPPED, answer)
				placed()
				const { status, said } = yield* route("messages", ADA, "s1", {
					text: "fix it",
					mode: "steer",
				})
				assert.strictEqual(status, 409)
				assert.include(said, words)
			}
		}),
	)

	it.effect("says why when its machine is away, does not know the word, or could not stop it", () =>
		Effect.gen(function* () {
			for (const [answer, words] of [
				[{ _tag: "Offline" }, "not connected"],
				[{ _tag: "Unanswered" }, "Update the connector"],
				[{ _tag: "Answered", outcome: "still_working" }, "still working"],
				[{ _tag: "Answered", outcome: "unknown" }, "doesn't say"],
				[{ _tag: "Answered", outcome: "no_terminal" }, "no longer there"],
			] as const) {
				const { board, placed, route } = working(answer)
				placed()
				const { status, said } = yield* route("interrupt", ADA)
				assert.strictEqual(status, 409)
				assert.include(said, words)
				assert.strictEqual(stateIn(board.code.get("s1")?.life ?? { _tag: "Starting" }), "working")
			}
		}),
	)

	it.effect(
		"is ended by its owner alone: kept until its machine says it is over, however late it hears",
		() =>
			Effect.gen(function* () {
				const { board, heard, placed, route, read } = working()
				// before it has a terminal there is nothing to end
				assert.strictEqual((yield* route("end", ADA)).status, 409)
				placed()
				assert.strictEqual((yield* route("end", BEN)).status, 403)
				assert.deepStrictEqual(yield* read, [{ id: "s1", ending: false }])
				assert.strictEqual((yield* route("end", ADA)).status, 204)
				assert.deepStrictEqual(heard, [`poke ${MINI}`])
				const asked = board.code.get("s1")?.endAskedAt
				assert.isNumber(asked)
				// its machine was away: what it reads when it is back says to end it
				assert.deepStrictEqual(yield* read, [{ id: "s1", ending: true }])
				// asked again it stands as first asked
				assert.strictEqual((yield* route("end", ADA)).status, 204)
				assert.strictEqual(board.code.get("s1")?.endAskedAt, asked)
				board.code.told("s1", "ended", person(ADA, 9), 9)
				assert.strictEqual(board.code.get("s1")?.life._tag, "Closed")
				assert.strictEqual(board.code.get("s1")?.endedWhy, "stopped")
				assert.strictEqual(board.notices.inbox(ADA).entries.length, 0)
				assert.strictEqual((yield* route("end", ADA)).status, 204)
			}),
	)
})

describe("landing a session's work from its machine", () => {
	const ID = "code_land"
	const PULL = "acme/web#7"
	const HEAD = "b".repeat(40)
	const OPENED: LandAnswer<PushOutcome> = {
		_tag: "Answered",
		outcome: { _tag: "Opened", url: "https://github.com/acme/web/pull/7", left: 2 },
	}

	interface Answers {
		push: LandAnswer<PushOutcome>
		pushTo: LandAnswer<PullPushOutcome>
		merge: LandAnswer<MergeOutcome>
	}
	interface CodeHost {
		now: PullNow | null
	}
	/** A session on Ada's machine on an issue, with its pull request; the code host says `host.now`. */
	const setUpLanding = () => {
		const board = makeBoard(memory())
		board.people.join(ADA, "Ada", person(ADA, 1))
		board.people.invite(BEN, person(ADA, 1))
		board.people.join(BEN, "Ben", person(BEN, 1))
		const asked: Array<string> = []
		const answers: Answers = {
			push: OPENED,
			pushTo: { _tag: "Answered", outcome: { _tag: "Pushed", left: 1 } },
			merge: { _tag: "Answered", outcome: { _tag: "Taken" } },
		}
		const host: CodeHost = {
			now: {
				repo: "acme/web",
				number: 7,
				stands: "open",
				into: "main",
				head: HEAD,
				checks: "passing",
				later: "unknown",
			},
		}
		const gate = makeMachineRoutes<string, never, never>(
			board,
			bucketOf().bucket,
			undefined,
			{
				...NOT_CONNECTED,
				online: () => Effect.succeed(true),
				commit: (_machine, session, _request, atRest) =>
					Effect.sync(() => {
						asked.push(`commit ${session}${atRest ? " at rest" : ""}`)
						return { _tag: "Answered", outcome: { _tag: "Committed", head: HEAD } } as const
					}),
				push: (machine, session, fixes, _snapshot, as, repo) =>
					Effect.sync(() => {
						asked.push(
							`push ${machine} ${session} ${fixes}${as === undefined ? "" : ` ${JSON.stringify(as)}`}${repo === undefined ? "" : ` in ${repo}`}`,
						)
						return answers.push
					}),
				pushTo: (machine, session, number, branch) =>
					Effect.sync(() => {
						asked.push(`pushTo ${machine} ${session} ${number} ${branch}`)
						return answers.pushTo
					}),
				merge: (machine, session, { repo, number, method, head, later }) =>
					Effect.sync(() => {
						asked.push(
							`merge ${machine} ${session} ${repo} ${number} ${method} ${head}${later ? " later" : ""}`,
						)
						return answers.merge
					}),
			},
			undefined,
			() =>
				Effect.suspend(() =>
					host.now === null
						? Effect.fail(new SourceError({ why: "GitHub couldn't be read just now." }))
						: Effect.succeed(host.now),
				),
		)
		board.machines.connect({ id: MINI, name: "Studio" }, person(ADA, 2))
		board.machines.saidAcp(MINI, true)
		board.projects.create({ id: "p1", title: "Web" }, person(ADA, 3), "p1")
		board.projects.edit("p1", "repo", null, "https://github.com/acme/web", person(ADA, 3), "p1r")
		const issue = board.issues.file({ id: "i1", title: "Login loops" }, person(ADA, 3), "i1")
		board.code.start(
			{ id: ID, title: "Fix login", machine: MINI, harness: "acp", project: "p1", issue: "i1" },
			person(ADA, 3),
			"k1",
		)
		board.code.placed(ID, "t1", person(ADA, 4), "k2")
		board.pullRequests.seen(
			{
				repo: "acme/web",
				number: 7,
				title: "Go",
				url: "https://github.com/acme/web/pull/7",
				state: "open",
				body: "",
				branch: `kira/${ID}`,
				head: "a".repeat(40),
			},
			5,
		)
		const ask = (
			method: string,
			action: string,
			as: string,
			body?:
				| { readonly pull: string; readonly head: string; readonly later?: boolean }
				| { readonly title: string; readonly draft?: boolean }
				| {
						readonly message: string
						readonly snapshot: string
						readonly paths: ReadonlyArray<string>
				  },
			headers: Record<string, string> = {},
		) => {
			const path = `/api/code/sessions/${ID}/${action}`
			return Option.getOrThrow(gate.act(path.split("?")[0] ?? "", method)).pipe(
				Effect.provideService(
					HttpServerRequest.HttpServerRequest,
					HttpServerRequest.fromWeb(
						new Request(`http://kira${path}`, {
							method,
							headers: { [ACTOR_HEADER]: as, ...headers },
							...(body === undefined ? {} : { body: JSON.stringify(body) }),
						}),
					),
				),
				Effect.provide(SecureRandom.layerWebCrypto),
				Effect.flatMap((response) => {
					const web = HttpServerResponse.toWeb(response)
					return Effect.promise(async () => ({ status: web.status, said: await web.text() }))
				}),
			)
		}
		/** The same, for the session named. */
		const askOf = (
			id: string,
			method: string,
			action: string,
			as: string,
			headers: Record<string, string> = {},
		) => {
			const path = `/api/code/sessions/${id}/${action}`
			return Option.getOrThrow(gate.act(path, method)).pipe(
				Effect.provideService(
					HttpServerRequest.HttpServerRequest,
					HttpServerRequest.fromWeb(
						new Request(`http://kira${path}`, {
							method,
							headers: { [ACTOR_HEADER]: as, ...headers },
						}),
					),
				),
				Effect.provide(SecureRandom.layerWebCrypto),
				Effect.flatMap((response) => {
					const web = HttpServerResponse.toWeb(response)
					return Effect.promise(async () => ({ status: web.status, said: await web.text() }))
				}),
			)
		}
		return {
			answers,
			ask,
			askOf,
			asked,
			board,
			host,
			key: `${board.settings.prefix()}-${issue.number}`,
		}
	}
	const AN_APP = { [AGENT_HEADER]: "agent_1" }

	it.effect("commits between two turns of its agent, and never in one", () =>
		Effect.gen(function* () {
			const { ask, board, asked } = setUpLanding()
			const request = { message: "selected", paths: ["a"], snapshot: "a".repeat(64) }
			board.code.housed(
				ID,
				{ _tag: "Worktree", path: "/work", branch: "kira/" + ID, base: "a".repeat(40) },
				person(ADA, 5),
			)
			for (const standing of ["working", "waiting"] as const) {
				board.code.told(ID, standing, person(ADA, 6), 6)
				assert.strictEqual((yield* ask("POST", "commit", ADA, request)).status, 409)
			}
			assert.deepStrictEqual(asked, [])
			board.code.told(ID, "idle", person(ADA, 7), 7)
			assert.strictEqual((yield* ask("POST", "commit", ADA, request)).status, 200)
			assert.deepStrictEqual(asked, [`commit ${ID} at rest`])
		}),
	)

	it.effect("opens a pull request in its owner's words, and as it would where they gave none", () =>
		Effect.gen(function* () {
			const { ask, asked, key } = setUpLanding()
			const as = { title: "Stop the login loop", draft: true }
			yield* ask("POST", "push", ADA, as)
			yield* ask("POST", "push", ADA)
			assert.deepStrictEqual(asked, [
				`push ${MINI} ${ID} ${key} ${JSON.stringify(as)}`,
				`push ${MINI} ${ID} ${key}`,
			])
			assert.strictEqual((yield* ask("POST", "push", ADA, { title: "two\nlines" })).status, 400)
		}),
	)

	it.effect("lands the one of its several repositories that is named, and no other", () =>
		Effect.gen(function* () {
			const { ask, asked, board, key } = setUpLanding()
			const branch = `kira/${ID}`
			board.code.housed(
				ID,
				{
					_tag: "Worktree",
					path: "/work",
					branch,
					base: "a".repeat(40),
					repos: [
						{ name: "api", branch },
						{ name: "web", branch },
					],
				},
				person(ADA, 5),
			)
			assert.strictEqual((yield* ask("POST", "push?repo=web", ADA)).status, 200)
			assert.deepStrictEqual(asked, [`push ${MINI} ${ID} ${key} in web`])
			assert.strictEqual((yield* ask("POST", "push?repo=docs", ADA)).status, 404)
			assert.strictEqual((yield* ask("GET", "review?repo=docs", ADA)).status, 404)
			assert.strictEqual(asked.length, 1)
		}),
	)

	it.effect("commits only for the owner after End in a session worktree", () =>
		Effect.gen(function* () {
			const { ask, board, asked } = setUpLanding()
			const request = { message: "selected", paths: ["a"], snapshot: "a".repeat(64) }
			assert.strictEqual((yield* ask("POST", "commit", BEN, request)).status, 403)
			assert.strictEqual((yield* ask("POST", "commit", ADA, request, AN_APP)).status, 403)
			assert.strictEqual((yield* ask("POST", "commit", ADA, request)).status, 409)
			board.code.told(ID, "ended", person(ADA, 6), 6)
			assert.strictEqual((yield* ask("POST", "commit", ADA, request)).status, 409)
			assert.deepStrictEqual(asked, [])
			board.code.housed(
				ID,
				{ _tag: "Worktree", path: "/work", branch: "kira/" + ID, base: "a".repeat(40) },
				person(ADA, 7),
			)
			assert.strictEqual((yield* ask("POST", "commit", ADA, request)).status, 200)
			assert.deepStrictEqual(asked, ["commit " + ID])
		}),
	)

	it.effect("allows only the owner to request a fresh branch review, including after End", () =>
		Effect.gen(function* () {
			const { ask, board } = setUpLanding()
			assert.strictEqual((yield* ask("GET", "review", BEN)).status, 403)
			assert.strictEqual((yield* ask("GET", "review", ADA, undefined, AN_APP)).status, 403)
			board.code.told(ID, "ended", person(ADA, 6), 6)
			const response = yield* ask("GET", "review", ADA)
			assert.strictEqual(response.status, 409)
			assert.include(response.said, "not connected")
		}),
	)

	it.effect("pushes at its owner's press alone, naming its issue, over or not", () =>
		Effect.gen(function* () {
			const { ask, asked, board, key } = setUpLanding()
			assert.strictEqual((yield* ask("POST", "push", BEN)).status, 403)
			assert.strictEqual((yield* ask("POST", "push", ADA, undefined, AN_APP)).status, 403)
			assert.deepStrictEqual(asked, [])
			board.code.told(ID, "ended", person(ADA, 6), 6)
			const { status, said } = yield* ask("POST", "push", ADA)
			assert.strictEqual(status, 200)
			assert.deepStrictEqual(JSON.parse(said), {
				url: "https://github.com/acme/web/pull/7",
				left: 2,
			})
			assert.deepStrictEqual(asked, [`push ${MINI} ${ID} ${key}`])
		}),
	)

	describe("onto the pull request it started from", () => {
		/** Pull request 8 of the project, from `fix/login` in the repository itself or from a fork, and a session from it. */
		const fromPull = (fork: boolean | undefined, id = "code_pull") => {
			const made = setUpLanding()
			made.board.pullRequests.seen(
				{
					repo: "acme/web",
					number: 8,
					title: "Fix it",
					url: "https://github.com/acme/web/pull/8",
					state: "open",
					body: "",
					branch: "fix/login",
					...(fork === undefined ? {} : { fork }),
				},
				5,
			)
			made.board.code.start(
				{
					id,
					title: "From it",
					machine: MINI,
					harness: "acp",
					project: "p1",
					base: { kind: "pull", number: 8 },
				},
				person(ADA, 3),
				`k-${id}`,
			)
			made.board.code.placed(id, "t2", person(ADA, 4), `p-${id}`)
			const press = (as: string, headers: Record<string, string> = {}) =>
				made.askOf(id, "POST", "push-to-pull", as, headers)
			return { ...made, press }
		}

		it.effect(
			"is its owner's press alone, a person's, and goes to the pull request's own branch",
			() =>
				Effect.gen(function* () {
					const { asked, press } = fromPull(false)
					assert.strictEqual((yield* press(BEN)).status, 403)
					assert.strictEqual((yield* press(ADA, AN_APP)).status, 403)
					assert.deepStrictEqual(asked, [])
					const { status, said } = yield* press(ADA)
					assert.strictEqual(status, 200)
					assert.deepStrictEqual(JSON.parse(said), { left: 1 })
					assert.deepStrictEqual(asked, [`pushTo ${MINI} code_pull 8 fix/login`])
				}),
		)

		it.effect("is never asked for a fork's pull request, nor one the host never said was not", () =>
			Effect.gen(function* () {
				for (const fork of [true, undefined]) {
					const { asked, press } = fromPull(fork)
					const { status, said } = yield* press(ADA)
					assert.strictEqual(status, 409)
					assert.include(said, "someone else's code")
					assert.deepStrictEqual(asked, [])
				}
			}),
		)

		it.effect("is not offered for a session that did not start from a pull request", () =>
			Effect.gen(function* () {
				const { asked, ask } = setUpLanding()
				const { status, said } = yield* ask("POST", "push-to-pull", ADA)
				assert.strictEqual(status, 409)
				assert.include(said, "did not start from a pull request")
				assert.deepStrictEqual(asked, [])
			}),
		)

		it.effect("says what its machine refused, in words of its own", () =>
			Effect.gen(function* () {
				const { answers, press } = fromPull(false)
				const refused = (why: "not_its_pull" | "default_branch" | "push_failed", said = "") =>
					({ _tag: "Answered", outcome: { _tag: "Refused", why, said } }) as const
				answers.pushTo = refused("not_its_pull")
				assert.include((yield* press(ADA)).said, "to have started from that pull request")
				answers.pushTo = refused("push_failed", "! [rejected] (non-fast-forward)")
				assert.include((yield* press(ADA)).said, "non-fast-forward")
				answers.pushTo = { _tag: "Outdated" }
				assert.include((yield* press(ADA)).said, "Update the connector")
			}),
		)
	})

	it.effect("says why a push did not happen, with what git said", () =>
		Effect.gen(function* () {
			const { answers, ask } = setUpLanding()
			const words = Effect.map(ask("POST", "push", ADA), ({ status, said }) => `${status} ${said}`)
			answers.push = {
				_tag: "Answered",
				outcome: { _tag: "Refused", why: "push_failed", said: "! [rejected] (fetch first)" },
			}
			assert.match(yield* words, /^409 .*git didn't push its branch\. It said: ! \[rejected\]/u)
			answers.push = { _tag: "Answered", outcome: { _tag: "Refused", why: "no_gh", said: "" } }
			assert.match(yield* words, /^409 .*gh command isn't on that machine/u)
			answers.push = { _tag: "Outdated" }
			assert.match(yield* words, /^409 .*Update the connector/u)
			answers.push = { _tag: "Unanswered" }
			assert.match(yield* words, /^409 .*may be done all the same/u)
		}),
	)

	it.effect("merges at the commit its owner was shown, as its project merges", () =>
		Effect.gen(function* () {
			const { ask, asked, board } = setUpLanding()
			const look = yield* ask("GET", "merge?pull=acme%2Fweb%237", ADA)
			assert.deepStrictEqual([look.status, JSON.parse(look.said).head], [200, HEAD])
			assert.strictEqual((yield* ask("GET", "merge?pull=acme%2Fweb%237", BEN)).status, 403)
			board.projects.edit("p1", "merge_method", null, "rebase", person(ADA, 8), "p1m")
			assert.strictEqual((yield* ask("POST", "merge", BEN, { pull: PULL, head: HEAD })).status, 403)
			assert.strictEqual((yield* ask("POST", "merge", ADA, { pull: PULL, head: HEAD })).status, 204)
			assert.deepStrictEqual(asked, [`merge ${MINI} ${ID} acme/web 7 rebase ${HEAD}`])
		}),
	)

	it.effect("has its machine leave it to the code host while the checks it requires run", () =>
		Effect.gen(function* () {
			const { ask, asked, host } = setUpLanding()
			const body = { pull: PULL, head: HEAD, later: true }
			assert.strictEqual((yield* ask("POST", "merge", ADA, body)).status, 409)
			assert.deepStrictEqual(asked, [])
			host.now = host.now === null ? null : { ...host.now, checks: "running", later: "can" }
			assert.strictEqual((yield* ask("POST", "merge", ADA, body)).status, 204)
			assert.deepStrictEqual(asked, [`merge ${MINI} ${ID} acme/web 7 squash ${HEAD} later`])
		}),
	)

	it.effect("merges nothing that moved, for an app, unread, or that the host refuses", () =>
		Effect.gen(function* () {
			const { answers, ask, asked, host } = setUpLanding()
			const press = (head: string, headers?: Record<string, string>) =>
				Effect.map(ask("POST", "merge", ADA, { pull: PULL, head }, headers), ({ status }) => status)
			// the commit kira remembers, which is not the one there now
			assert.strictEqual(yield* press("a".repeat(40)), 409)
			assert.strictEqual(yield* press(HEAD, AN_APP), 403)
			host.now = null
			assert.strictEqual(yield* press(HEAD), 502)
			assert.deepStrictEqual(asked, [])
			host.now = {
				repo: "acme/web",
				number: 7,
				stands: "open",
				into: "main",
				head: HEAD,
				checks: "none",
				later: "unknown",
			}
			answers.merge = {
				_tag: "Answered",
				outcome: { _tag: "Refused", why: "merge_failed", said: "Head branch was modified." },
			}
			assert.strictEqual(yield* press(HEAD), 409)
		}),
	)
})

describe("setting a machine up", () => {
	const defaults = {
		folder: "/work/web",
		revision: "c".repeat(40),
		scripts: { setup_script: "echo hello" },
	}
	const arrangement = {
		start: "/work",
		folders: [],
		offered: [],
		tools: [],
		agents: [
			{ id: "claude", name: "Claude", command: "claude-agent-acp" },
			{ id: "codex", name: "Codex", command: "codex-acp" },
		],
		forBots: ["claude"],
		plans: {},
	}
	const setUpArranging = (botFolders?: ReadonlyArray<BotFolder>) => {
		const { board } = setUp()
		board.machines.connect({ id: MINI, name: "Studio" }, person(ADA, 2))
		board.machines.saidAcp(MINI, true)
		board.projects.create({ id: "p1", title: "Launch" }, person(ADA, 3), "p1")
		const asked: Array<Arranging> = []
		const gate = makeMachineRoutes<string, never, never>(board, bucketOf().bucket, undefined, {
			...NOT_CONNECTED,
			online: () => Effect.succeed(true),
			arrange: (_, asking) =>
				Effect.sync(() => {
					asked.push(asking)
					if (asking.change?._tag === "Defaults") {
						return { _tag: "Answered", arranged: { _tag: "Defaults", source: defaults } } as const
					}
					return asking.change === null || asking.change._tag === "DeleteBotFolder"
						? ({
								_tag: "Answered",
								arranged: {
									_tag: "Stands",
									arrangement: {
										...arrangement,
										...(botFolders === undefined ? {} : { botFolders }),
									},
								},
							} as const)
						: ({ _tag: "Answered", arranged: { _tag: "Refused", why: "missing" } } as const)
				}),
		})
		const ask = (as: string, change?: Said, headers: Record<string, string> = {}) => {
			const path = `/api/code/machines/${MINI}/setup`
			const method = change === undefined ? "GET" : "POST"
			return Option.getOrThrow(gate.act(path, method)).pipe(
				Effect.provideService(
					HttpServerRequest.HttpServerRequest,
					HttpServerRequest.fromWeb(
						new Request(`http://kira${path}`, {
							method,
							headers: { [ACTOR_HEADER]: as, ...headers },
							...(change === undefined ? {} : { body: JSON.stringify({ change }) }),
						}),
					),
				),
				Effect.provide(SecureRandom.layerWebCrypto),
				Effect.map(({ status }) => status),
			)
		}
		return { board, ask, asked }
	}

	it.effect("rechecks the owner and source before importing project scripts", () =>
		Effect.gen(function* () {
			const { ask, board } = setUpArranging()
			const read = { _tag: "Defaults", project: "p1" }
			const before = { setup_script: null, archive_script: null, run_script: null }
			const apply = { ...read, confirm: { source: defaults, before } }
			assert.strictEqual(yield* ask(BEN, apply), 403)
			assert.strictEqual(yield* ask(ADA, read), 200)
			assert.strictEqual(
				yield* ask(ADA, {
					...read,
					confirm: { source: { ...defaults, revision: "a".repeat(40) }, before },
				}),
				409,
			)
			assert.isNull(board.projects.get("p1")?.setup_script ?? null)
			assert.strictEqual(yield* ask(ADA, apply), 200)
			assert.strictEqual(board.projects.get("p1")?.setup_script, "echo hello")
			assert.strictEqual(yield* ask(ADA, apply), 409)
		}),
	)
	it.effect("keeps which of its tools can run a bot, and refuses one on any other", () =>
		Effect.gen(function* () {
			const { ask, board } = setUpArranging()
			const bot = `agent_${"a".repeat(32)}`
			board.machines.saidRunsBots(MINI, true)
			board.hosted.make(
				{ id: bot, name: "Max", emoji: "M", instructions: "" },
				person(ADA, 4),
				null,
			)
			board.hosted.made(bot, { agent: "agent_1", vault: "vlt_1", keyDigest: "d1" }, 4)
			const on = (tool: string, name: string) =>
				board.hosted.edit(bot, { engine: { machine: MINI, tool, name } }, person(ADA, 5))
			assert.strictEqual(yield* ask(ADA), 200)
			assert.throws(() => on("codex", "Codex"), "Codex can't run a bot")
			on("claude", "Claude")
			assert.strictEqual(board.hosted.get(bot)?.engine?.tool, "claude")
		}),
	)
	it.effect(
		"deletes a bot's folder only once the bot is off that machine, and only for its owner",
		() =>
			Effect.gen(function* () {
				const bot = `agent_${"a".repeat(32)}`
				const change = { _tag: "DeleteBotFolder", bot }
				const deleted = (asked: ReadonlyArray<Arranging>) =>
					asked.filter((each) => each.change?._tag === "DeleteBotFolder").length
				// a connector that lists none doesn't know the words, and is never sent them
				const old = setUpArranging()
				assert.strictEqual(yield* old.ask(ADA, change), 409)
				assert.strictEqual(deleted(old.asked), 0)

				const { ask, asked, board } = setUpArranging([{ bot, path: `/home/ada/bots/${bot}` }])
				board.machines.saidRunsBots(MINI, true)
				board.hosted.make(
					{ id: bot, name: "Max", emoji: "M", instructions: "" },
					person(ADA, 4),
					null,
				)
				board.hosted.made(bot, { agent: "agent_1", vault: "vlt_1", keyDigest: "d1" }, 4)
				const engine = { machine: MINI, tool: "claude", name: "Claude" }
				board.hosted.edit(bot, { engine }, person(ADA, 5))
				assert.deepStrictEqual(board.botMachines.folderOf(bot, MINI, ADA), {
					name: "Max",
					here: true,
				})
				assert.strictEqual(yield* ask(ADA, change), 409)
				board.hosted.edit(bot, { engine: null }, person(ADA, 6))
				assert.deepStrictEqual(board.botMachines.folderOf(bot, MINI, ADA), { name: "Max" })
				// a bot of someone else's is not named to this one
				assert.deepStrictEqual(board.botMachines.folderOf(bot, MINI, BEN), {})
				assert.strictEqual(yield* ask(BEN, change), 403)
				// nor for an app acting for its owner
				assert.strictEqual(yield* ask(ADA, change, { [AGENT_HEADER]: "agent_1" }), 403)
				assert.strictEqual(deleted(asked), 0)
				assert.strictEqual(yield* ask(ADA, change), 200)
				assert.strictEqual(deleted(asked), 1)
				// one that isn't there is as good as deleted, and nothing is sent
				const other = { ...change, bot: `agent_${"b".repeat(32)}` }
				assert.strictEqual(yield* ask(ADA, other), 200)
				assert.strictEqual(deleted(asked), 1)
			}),
	)
	it.effect("is its owner's alone, to read and to change, until it is revoked", () =>
		Effect.gen(function* () {
			const { board, ask, asked } = setUpArranging()
			const change = { _tag: "Folder", project: "p1", path: "/work/web" }
			assert.strictEqual(yield* ask(BEN), 403)
			assert.strictEqual(yield* ask(BEN, change), 403)
			// nor an app acting for its owner
			assert.strictEqual(yield* ask(ADA, change, { [AGENT_HEADER]: "agent_1" }), 403)
			assert.deepStrictEqual(asked, [])
			assert.strictEqual(yield* ask(ADA), 200)
			assert.strictEqual(yield* ask(ADA, change), 200)
			assert.deepStrictEqual(asked, [
				{ change: null, title: null },
				{ change: { _tag: "Folder", project: "p1", path: "/work/web" }, title: "Launch" },
			])
			board.machines.revoke(MINI, person(ADA, 9))
			assert.strictEqual(yield* ask(ADA), 404)
		}),
	)

	it.effect("asks the machine for no project that isn't here and no loose path", () =>
		Effect.gen(function* () {
			const { ask, asked } = setUpArranging()
			assert.strictEqual(yield* ask(ADA, { _tag: "Folder", project: "p9", path: "/work" }), 404)
			assert.strictEqual(yield* ask(ADA, { _tag: "Folder", project: "p1", path: "../x" }), 400)
			assert.deepStrictEqual(asked, [])
			// a folder kept for a project that went can still be taken away
			assert.strictEqual(yield* ask(ADA, { _tag: "Folder", project: "p9", path: null }), 200)
		}),
	)
})

describe("a deleted session, its machine told of it", () => {
	/**
	 * Ada's machine with two deleted sessions in workspace p1 that it is still to be told of. It
	 * answers a forget of a session as `answer` says; what goes behind an answer is kept for the test.
	 */
	const deleted = (answer: (session: string) => ForgetAnswer) => {
		const board = makeBoard(memory())
		board.people.join(ADA, "Ada", person(ADA, 1))
		board.machines.connect({ id: MINI, name: "Studio" }, person(ADA, 2))
		board.machines.saidAcp(MINI, true)
		board.projects.create({ id: "p1", title: "Web" }, person(ADA, 3), "p1")
		const heard: Array<string> = []
		const behind: Array<Effect.Effect<void>> = []
		const gate = makeMachineRoutes<string, never, never>(
			board,
			bucketOf().bucket,
			undefined,
			{
				...NOT_CONNECTED,
				forget: (machine, session) =>
					Effect.sync(() => {
						heard.push(`forget ${machine} ${session}`)
						return answer(session)
					}),
			},
			(work) => Effect.sync(() => void behind.push(work)),
		)
		for (const [id, title] of [
			["s1", "Old"],
			["s2", "Older"],
		] as const) {
			board.machines.saidAcp(MINI, true)
			board.code.start(
				{ id, title, project: "p1", machine: MINI, harness: "acp" },
				person(ADA, 4),
				id,
			)
			board.code.edit(id, "archived", false, true, person(ADA, 5), `a-${id}`)
			board.code.purge(id, person(ADA, 6), `p-${id}`)
		}
		/** Reads the sessions, then runs what went behind the answer: what the machine was told. */
		const look = (
			send: (
				method: "GET",
				path: string,
			) => Effect.Effect<{ readonly status: number }, never, Scope>,
		) =>
			Effect.gen(function* () {
				ok(yield* send("GET", "/machine/sessions"))
				yield* Effect.forEach(behind.splice(0), (work) => work)
			})
		return { board, heard, behind, gate, look }
	}

	it.effect("a machine reading its sessions is told of each, behind the answer", () =>
		Effect.gen(function* () {
			const { heard, gate, look } = deleted(() => ({ _tag: "Forgotten" }))
			const send = yield* sending(gate)
			yield* look(send)
			assert.deepStrictEqual(heard, [`forget ${MINI} s1`, `forget ${MINI} s2`])
			// it said each is gone: it is told again of neither
			yield* look(send)
			assert.lengthOf(heard, 2)
		}),
	)

	it.effect(
		"keeps what the machine said stayed for its person to see, and does not ask again at once",
		() =>
			Effect.gen(function* () {
				const left = [{ _tag: "Branch", name: "kira/s1", at: "/Users/ada/code/web" }] as const
				const { board, heard, gate, look } = deleted((session) =>
					session === "s1" ? { _tag: "Left", left } : { _tag: "Forgotten" },
				)
				const send = yield* sending(gate)
				yield* look(send)
				assert.deepStrictEqual(board.code.leftOn("p1"), [
					{ machine: MINI, session: "s1", title: "A deleted session", left },
				])
				// its person has to let the branch go first: it is not asked again at its next look
				yield* look(send)
				assert.lengthOf(heard, 2)
			}),
	)

	it.effect("a machine that was not reached is asked again as soon as it looks again", () =>
		Effect.gen(function* () {
			const line = { up: false }
			const { heard, gate, look } = deleted(() =>
				line.up ? { _tag: "Forgotten" } : { _tag: "Offline" },
			)
			const send = yield* sending(gate)
			yield* look(send)
			yield* look(send)
			assert.lengthOf(heard, 4)
			line.up = true
			yield* look(send)
			assert.lengthOf(heard, 6)
			yield* look(send)
			assert.lengthOf(heard, 6)
		}),
	)

	it.effect(
		"a machine that says nothing of what it removed is asked again later, and nothing is said of it",
		() =>
			Effect.gen(function* () {
				const { board, heard, gate, look } = deleted(() => ({ _tag: "Outdated" }))
				const send = yield* sending(gate)
				yield* look(send)
				assert.deepStrictEqual(board.code.leftOn("p1"), [])
				yield* look(send)
				assert.lengthOf(heard, 2)
			}),
	)
})

describe("the files a session's first words can name", () => {
	it.effect("are asked of the machine for its owner alone, in a project's repository there", () =>
		Effect.gen(function* () {
			const { board } = setUp()
			board.machines.connect({ id: MINI, name: "Studio" }, person(ADA, 2))
			board.machines.saidAcp(MINI, true)
			board.projects.create({ id: "p1", title: "Web" }, person(ADA, 3), "p1")
			board.projects.edit("p1", "repo", null, "https://github.com/acme/web", person(ADA, 3), "p1r")
			const asked: Array<string> = []
			const gate = makeMachineRoutes<string, never, never>(board, bucketOf().bucket, undefined, {
				...NOT_CONNECTED,
				folderNames: (_, { project, repo }, query) =>
					Effect.sync(() => {
						asked.push(`${project} ${repo} ${query}`)
						return ["app/login.ts", "app/other.ts", ".env.login"]
					}),
			})
			const read = (as: string, params: string) => {
				const path = `/api/code/machines/${MINI}/names`
				return Option.getOrThrow(gate.act(path, "GET")).pipe(
					Effect.provideService(
						HttpServerRequest.HttpServerRequest,
						HttpServerRequest.fromWeb(
							new Request(`http://kira${path}?${params}`, { headers: { [ACTOR_HEADER]: as } }),
						),
					),
					Effect.provide(SecureRandom.layerWebCrypto),
					Effect.map(HttpServerResponse.toWeb),
				)
			}
			assert.strictEqual((yield* read(BEN, "project=p1&query=log")).status, 403)
			assert.strictEqual((yield* read(ADA, "project=nosuch&query=log")).status, 404)
			assert.deepStrictEqual(asked, [])
			// what the machine says is held to what was asked, and to what may be named
			const answered = yield* read(ADA, "project=p1&query=log")
			assert.deepStrictEqual(yield* Effect.promise(() => answered.json()), {
				id: "p1",
				machine: MINI,
				query: "log",
				paths: ["app/login.ts"],
			})
			assert.deepStrictEqual(asked, ["p1 https://github.com/acme/web log"])
		}),
	)
})

describe("the branches a session can start from", () => {
	it.effect("are read for the machine's owner alone, of a project with a repository", () =>
		Effect.gen(function* () {
			const { board } = setUp()
			board.machines.connect({ id: MINI, name: "Studio" }, person(ADA, 2))
			board.machines.saidAcp(MINI, true)
			board.projects.create({ id: "p1", title: "Web" }, person(ADA, 3), "p1")
			board.projects.edit("p1", "repo", null, "https://github.com/acme/web", person(ADA, 3), "p1r")
			board.projects.create({ id: "p2", title: "Bare" }, person(ADA, 3), "p2")
			const asked: Array<BranchesOf> = []
			const told: StartBranches = {
				_tag: "Listed",
				branches: [{ name: "release/2.1", at: 100, here: false }],
				fresh: true,
			}
			const gateOver = (answer: LandAnswer<StartBranches>) =>
				makeMachineRoutes<string, never, never>(board, bucketOf().bucket, undefined, {
					...NOT_CONNECTED,
					branches: (_, of) =>
						Effect.sync(() => {
							asked.push(of)
							return answer
						}),
				})
			const read = (
				as: string,
				project: string,
				answer: LandAnswer<StartBranches> = { _tag: "Answered", outcome: told },
			) => {
				const path = `/api/code/machines/${MINI}/branches`
				return Option.getOrThrow(gateOver(answer).act(path, "GET")).pipe(
					Effect.provideService(
						HttpServerRequest.HttpServerRequest,
						HttpServerRequest.fromWeb(
							new Request(`http://kira${path}?project=${project}`, {
								headers: { [ACTOR_HEADER]: as },
							}),
						),
					),
					Effect.provide(SecureRandom.layerWebCrypto),
					Effect.map(HttpServerResponse.toWeb),
				)
			}
			assert.strictEqual((yield* read(BEN, "p1")).status, 403)
			assert.strictEqual((yield* read(ADA, "p2")).status, 404)
			assert.strictEqual((yield* read(ADA, "nosuch")).status, 404)
			assert.deepStrictEqual(asked, [])
			const answered = yield* read(ADA, "p1")
			assert.strictEqual(answered.status, 200)
			assert.deepStrictEqual(yield* Effect.promise(() => answered.json()), told)
			assert.deepStrictEqual(asked, [{ project: "p1", repo: "https://github.com/acme/web" }])
			// one that can't say is said, never an empty list
			assert.strictEqual((yield* read(ADA, "p1", { _tag: "Outdated" })).status, 409)
			assert.strictEqual((yield* read(ADA, "p1", { _tag: "Offline" })).status, 409)
			assert.isTrue(
				Option.isNone(
					gateOver({ _tag: "Offline" }).act(`/api/code/machines/${MINI}/branches`, "POST"),
				),
			)
		}),
	)
})

describe("the conversations a person had with an agent on their machine", () => {
	it.effect("are read for the machine's owner alone, of one agent in a project's folder", () =>
		Effect.gen(function* () {
			const { board } = setUp()
			board.machines.connect({ id: MINI, name: "Studio" }, person(ADA, 2))
			board.projects.create({ id: "p1", title: "Web" }, person(ADA, 3), "p1")
			board.projects.edit("p1", "repo", null, "https://github.com/acme/web", person(ADA, 3), "p1r")
			const asked: Array<ConversationsOf> = []
			const told = {
				_tag: "Listed",
				folder: "/work/web",
				conversations: [{ id: "one", title: "Fix the login", at: 100 }],
			} as const
			const gate = makeMachineRoutes<string, never, never>(board, bucketOf().bucket, undefined, {
				...NOT_CONNECTED,
				conversations: (_, of) =>
					Effect.sync(() => {
						asked.push(of)
						return { _tag: "Answered", outcome: told } as const
					}),
			})
			const read = (as: string, query: string) => {
				const path = `/api/code/machines/${MINI}/conversations`
				return Option.getOrThrow(gate.act(path, "GET")).pipe(
					Effect.provideService(
						HttpServerRequest.HttpServerRequest,
						HttpServerRequest.fromWeb(
							new Request(`http://kira${path}?${query}`, { headers: { [ACTOR_HEADER]: as } }),
						),
					),
					Effect.provide(SecureRandom.layerWebCrypto),
					Effect.map(HttpServerResponse.toWeb),
				)
			}
			assert.strictEqual((yield* read(BEN, "project=p1&agent=codex")).status, 403)
			assert.strictEqual((yield* read(ADA, "project=nosuch&agent=codex")).status, 404)
			assert.strictEqual((yield* read(ADA, "project=p1")).status, 400)
			assert.deepStrictEqual(asked, [])
			const answered = yield* read(ADA, "project=p1&agent=codex")
			assert.deepStrictEqual(yield* Effect.promise(() => answered.json()), told)
			assert.deepStrictEqual(asked, [
				{ project: "p1", repo: "https://github.com/acme/web", agent: "codex" },
			])
		}),
	)
})
