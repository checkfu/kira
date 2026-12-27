import type { CatalogDetail } from "@kira/board/Catalog"
import { ApprovalState } from "@kira/board/Approvals"
import { makeBoard } from "@kira/board/Board"
import { PLAIN_HEADERS } from "@kira/board/Handlers"
import { ranStep } from "@kira/board/AutomationTrace"
import { refusal } from "@kira/board/Refused"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as Logger from "effect/Logger"
import * as Stream from "effect/Stream"
import { TestClock } from "effect/testing"
import type { CodeEvent } from "@kira/board/CodeFeed"
import type { AskedReading } from "@kira/board/DoorAsked"
import { Answered } from "../src/Answered.ts"
import { designGuideOf, DoorTools, doorHandlers } from "../src/DoorTools.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"

/** What another agent is asked for its reading, and how often it was. */
interface Asked {
	reading: AskedReading
	asked: number
}

const ADA = "ada@example.com"
const AGENT = `agent_${"c".repeat(32)}`

/** A three-byte file named for its id. */
const picture = (id: string, kind: string) => ({
	id,
	name: `${id}.png`,
	kind,
	size: 3,
	digest: "a".repeat(64),
})

describe("the door's tools", () => {
	// SEEN (KIR-1383): an approval read as state "failed", which the tool's words never named
	it("the approvals tool names every state an approval reads as", () => {
		const said = DoorTools.tools.approvals.description ?? ""
		for (const state of ApprovalState.literals) {
			assert.include(said, state)
		}
	})

	it("an external agent gets these eight and no way out: no open, call, ask or finish", () => {
		assert.deepStrictEqual(Object.keys(DoorTools.tools).toSorted(), [
			"act",
			"act_many",
			"activity",
			"approvals",
			"describe",
			"get",
			"search",
			"whoami",
		])
	})

	it("the design guide comes with the commands for designs and no others", () => {
		const commands = [{ name: "IssueFile" }, { name: "DesignDraw" }]
		const answer = designGuideOf({ commands })
		assert.deepStrictEqual(answer.commands, [{ name: "DesignDraw" }])
		assert.include(answer.guide, "# Designing in kira")
	})

	it.effect(
		"a read the database can't answer is Unavailable, worded as any refusal, and logged by name",
		() =>
			Effect.gen(function* () {
				const sql = memory()
				const board = makeBoard(sql)
				board.people.join(ADA, "Ada", person(ADA, 1))
				board.bots.connect(AGENT, "Claude", person(ADA, 2))
				sql.run("DROP TABLE issue_words")
				const logged: Array<unknown> = []
				const tools = yield* DoorTools.pipe(Effect.provide(doorHandlers(board, PLAIN_HEADERS)))
				const results = yield* tools.handle("search", { text: "login" }).pipe(
					Effect.flatMap(Stream.runCollect),
					Effect.provideService(
						HttpServerRequest.HttpServerRequest,
						HttpServerRequest.fromWeb(
							new Request("http://kira/mcp", {
								headers: { [PLAIN_HEADERS.actor]: ADA, [PLAIN_HEADERS.bot]: AGENT },
							}),
						),
					),
					Effect.provide(
						Logger.layer([Logger.make(({ message, fiber }) => logged.push([message, fiber]))]),
					),
				)
				const last = [...results].at(-1)
				assert.isTrue(last?.isFailure)
				assert.deepStrictEqual(last?.result, {
					refused: "Unavailable",
					reason: "This couldn't be read just now. Try again in a moment.",
				})
				assert.isTrue(JSON.stringify(logged).includes("search could not be read"))
			}),
	)

	it.effect(
		"an answer says when messages name the agent, until it has read them; whoami counts them",
		() =>
			Effect.gen(function* () {
				const board = makeBoard(memory())
				board.people.join(ADA, "Ada", person(ADA, 1))
				board.bots.connect(AGENT, "Claude", person(ADA, 2))
				board.channels.create({ id: "c1", title: "general" }, person(ADA, 3), "c1")
				const tools = yield* DoorTools.pipe(Effect.provide(doorHandlers(board, PLAIN_HEADERS)))
				const request = HttpServerRequest.fromWeb(
					new Request("http://kira/mcp", {
						headers: { [PLAIN_HEADERS.actor]: ADA, [PLAIN_HEADERS.bot]: AGENT },
					}),
				)
				/** A tool's last answer, as the JSON an agent is sent. */
				const said = <E, R>(
					handled: Effect.Effect<Stream.Stream<{ readonly result: unknown }, E>, E, R>,
				) =>
					handled.pipe(
						Effect.flatMap(Stream.runCollect),
						Effect.map((results) => JSON.stringify([...results].at(-1)?.result)),
						Effect.provideService(HttpServerRequest.HttpServerRequest, request),
					)
				const sentence = '"waiting":"1 message names you and is unread: get with mentions: true."'
				assert.notInclude(yield* said(tools.handle("approvals", {})), '"waiting"')
				board.messages.post(
					{ id: "m1", homeType: "channel", home: "c1", body: `@${AGENT} hello` },
					person(ADA, 4),
					"k1",
				)
				assert.include(yield* said(tools.handle("approvals", {})), sentence)
				assert.include(yield* said(tools.handle("search", {})), sentence)
				assert.include(yield* said(tools.handle("whoami", {})), '"mentions":1')
				// reading them is the answer that no longer says so
				const read = yield* said(tools.handle("get", { mentions: true }))
				assert.include(read, '"id":"m1"')
				assert.notInclude(read, '"waiting"')
				assert.include(yield* said(tools.handle("whoami", {})), '"mentions":0')
			}),
	)

	it.effect(
		"whoami tells a bot that lives in kira its tasks and its person's time zone: the tool's answer keeps both",
		() =>
			Effect.gen(function* () {
				const board = makeBoard(memory())
				board.people.join(ADA, "Ada", person(ADA, 1))
				board.hosted.make(
					{ id: AGENT, name: "Max", emoji: "🦊", instructions: "" },
					person(ADA, 2),
					"https://kira-door-x.example.workers.dev",
				)
				board.hosted.startChat(
					{ id: "chat_00000001", bot: AGENT, text: "Hi", zone: "Europe/Lisbon" },
					person(ADA, 3),
				)
				// what the bot made with TaskAdd: an automation of its own, not a task row
				board.automations.create(
					{ id: "auto_look", title: "What is due?", description: "", madeByBot: AGENT },
					person(ADA, 4),
					"look-made",
				)
				board.automations.saveDraft(
					"auto_look",
					0,
					{
						trigger: { kind: "schedule", cron: "0 9 * * 1-5", timezone: "Europe/Lisbon" },
						start: "chat",
						steps: {
							chat: { kind: "chat", prompt: "What is due?", bot: AGENT, next: null },
						},
						bot: "",
						budget: 0,
					},
					person(ADA, 5),
					"look-made-draft",
				)
				const tools = yield* DoorTools.pipe(Effect.provide(doorHandlers(board, PLAIN_HEADERS)))
				const results = yield* tools.handle("whoami", {}).pipe(
					Effect.flatMap(Stream.runCollect),
					Effect.provideService(
						HttpServerRequest.HttpServerRequest,
						HttpServerRequest.fromWeb(
							new Request("http://kira/mcp", {
								headers: { [PLAIN_HEADERS.actor]: ADA, [PLAIN_HEADERS.bot]: AGENT },
							}),
						),
					),
				)
				// as the agent is sent it: what the tool's answer doesn't name would be dropped here
				const said = JSON.stringify([...results].at(-1)?.encodedResult)
				assert.include(said, '"timezone":"Europe/Lisbon"')
				assert.include(said, '"id":"auto_look"')
				assert.include(said, '"cron":"0 9 * * 1-5"')
				// and what it starts on when someone says something
				board.watches.add(
					{ id: `watch_${"1".repeat(26)}`, bot: AGENT, prompt: "Look into it.", phrase: "outage" },
					person(ADA, 5),
				)
				const asked = (
					tool: "whoami" | "describe",
					given: { readonly command?: string; readonly full?: boolean },
				) =>
					tools.handle(tool, given).pipe(
						Effect.flatMap(Stream.runCollect),
						Effect.provideService(
							HttpServerRequest.HttpServerRequest,
							HttpServerRequest.fromWeb(
								new Request("http://kira/mcp", {
									headers: { [PLAIN_HEADERS.actor]: ADA, [PLAIN_HEADERS.bot]: AGENT },
								}),
							),
						),
						Effect.map((answered) => JSON.stringify([...answered].at(-1)?.encodedResult)),
					)
				assert.include(yield* asked("whoami", {}), '"phrase":"outage"')
				// describe names one command when asked for it, in any case, and all of them otherwise
				const one = yield* asked("describe", { command: "watchadd" })
				assert.include(one, '"name":"WatchAdd"')
				assert.notInclude(one, '"name":"IssueFile"')
				assert.include(one, '"input"')
				// with none named, an index: every command and what it does, small enough for a first call.
				// A command is a line of about 150 characters in it
				const index = yield* asked("describe", {})
				assert.include(index, '"name":"IssueFile"')
				assert.isBelow(index.length, 24_000)
				// no schema in it, but every command keeps its `input` key (as null): a client that was
				// connected before the index holds the old output schema, which requires one
				assert.notInclude(index, '"input":{')
				const listed: ReadonlyArray<{ readonly input?: unknown }> = JSON.parse(index).commands
				assert.isAbove(listed.length, 50)
				assert.isTrue(listed.every((each) => "input" in each && each.input === null))
				assert.include(yield* asked("describe", { command: "NoSuchCommand" }), '"name":"IssueFile"')
				// and all of them with what each takes, for whoever asks for the whole list
				const full = yield* asked("describe", { full: true })
				assert.include(full, '"input"')
				assert.isAbove(full.length, index.length)
			}),
	)

	it.effect("whoami includes the last day of a temporary note", () =>
		Effect.gen(function* () {
			const board = makeBoard(memory())
			board.people.join(ADA, "Ada", person(ADA, 1))
			board.bots.connect(AGENT, "Claude", person(ADA, 2))
			const actor = { by: AGENT, kind: "agent", for: ADA, door: "mcp", at: 3 } as const
			board.botNotes.remember("trip.md", "Away this week", actor, "2099-02-01")
			const tools = yield* DoorTools.pipe(Effect.provide(doorHandlers(board, PLAIN_HEADERS)))
			const results = yield* tools.handle("whoami", {}).pipe(
				Effect.flatMap(Stream.runCollect),
				Effect.provideService(
					HttpServerRequest.HttpServerRequest,
					HttpServerRequest.fromWeb(
						new Request("http://kira/mcp", {
							headers: { [PLAIN_HEADERS.actor]: ADA, [PLAIN_HEADERS.bot]: AGENT },
						}),
					),
				),
			)
			const said = JSON.stringify([...results].at(-1)?.encodedResult)
			assert.include(said, '"path":"trip.md"')
			assert.include(said, '"until":"2099-02-01"')
		}),
	)

	it.effect(
		"whoami tells an agent connected from outside the bots an automation may run as: the tool's answer keeps them",
		() =>
			Effect.gen(function* () {
				const board = makeBoard(memory())
				board.people.join(ADA, "Ada", person(ADA, 1))
				board.bots.connect(AGENT, "Claude", person(ADA, 2))
				const max = `agent_${"a".repeat(32)}`
				board.hosted.make(
					{ id: max, name: "Max", emoji: "🦊", instructions: "" },
					person(ADA, 3),
					null,
				)
				board.hosted.made(max, { agent: "agt_max", vault: "vlt_max", keyDigest: "k" }, 4)
				const tools = yield* DoorTools.pipe(Effect.provide(doorHandlers(board, PLAIN_HEADERS)))
				const results = yield* tools.handle("whoami", {}).pipe(
					Effect.flatMap(Stream.runCollect),
					Effect.provideService(
						HttpServerRequest.HttpServerRequest,
						HttpServerRequest.fromWeb(
							new Request("http://kira/mcp", {
								headers: { [PLAIN_HEADERS.actor]: ADA, [PLAIN_HEADERS.bot]: AGENT },
							}),
						),
					),
				)
				const said = JSON.stringify([...results].at(-1)?.encodedResult)
				assert.include(said, `{"id":"${max}","name":"Max","inKira":true,"runs":true}`)
				assert.include(said, `{"id":"${AGENT}","name":"Claude","inKira":false,"runs":true}`)
			}),
	)

	it.effect(
		"get reads a run's steps from the agent service, and the run without them when it can't",
		() =>
			Effect.gen(function* () {
				const board = makeBoard(memory())
				board.people.join(ADA, "Ada", person(ADA, 1))
				board.bots.connect(AGENT, "Claude", person(ADA, 2))
				board.automations.create({ id: "a1", title: "Look" }, person(ADA, 3), "a1")
				const saved = board.automations.saveDraft(
					"a1",
					0,
					{
						trigger: { kind: "manual" },
						start: "look",
						steps: { look: { kind: "web", method: "GET", url: "https://example.com", next: null } },
						bot: AGENT,
						budget: 0,
					},
					person(ADA, 4),
					"d1",
				)
				board.automations.turnOn("a1", 1, saved.digest, {}, person(ADA, 5), "on")
				board.automations.runNow("a1", person(ADA, 6), "r1")
				board.automations.sent("a1", "wf_1", board.automations.work().send[0]?.digest ?? "")
				board.automations.started("a1.1", "host_1", 7)
				let up = true
				const host = {
					latest: () => Effect.succeed({ turn: "ready" as const, said: null, asks: false }),
					calls: () => Effect.succeed({ events: [], more: false }),
					stepsOf: (run: string) =>
						up
							? Effect.succeed([ranStep({ step: "look", output: `${run} said hello` })])
							: Effect.fail(refusal("Unavailable", "The agent service couldn't be read just now.")),
				}
				const tools = yield* DoorTools.pipe(
					Effect.provide(doorHandlers(board, PLAIN_HEADERS, true, host)),
				)
				const read = tools.handle("get", { run: "a1.1" }).pipe(
					Effect.flatMap(Stream.runCollect),
					Effect.map((results) => JSON.stringify([...results].at(-1)?.result)),
					Effect.provideService(
						HttpServerRequest.HttpServerRequest,
						HttpServerRequest.fromWeb(
							new Request("http://kira/mcp", {
								headers: { [PLAIN_HEADERS.actor]: ADA, [PLAIN_HEADERS.bot]: AGENT },
							}),
						),
					),
				)
				assert.include(yield* read, '"output":"host_1 said hello"')
				up = false
				const without = yield* read
				assert.include(without, '"state":"running"')
				assert.include(without, '"stepsUnread":"The agent service couldn\'t be read just now."')
			}),
	)

	it.effect(
		"get reads the last a run wrote from its person's machine, and says when it can't",
		() =>
			Effect.gen(function* () {
				const board = makeBoard(memory())
				const machine = `machine_${"a".repeat(32)}`
				board.people.join(ADA, "Ada", person(ADA, 1))
				board.bots.connect(AGENT, "Claude", person(ADA, 2))
				board.machines.connect({ id: machine, name: "Studio" }, person(ADA, 2))
				board.machines.saidAcp(machine, true)
				board.projects.create({ id: "p1", title: "Web", code: true }, person(ADA, 2), "p")
				board.projects.edit("p1", "run_script", null, "bun dev", person(ADA, 2), "p-run")
				board.code.start(
					{ id: "code_s", title: "Fix it", machine, harness: "acp", project: "p1" },
					person(ADA, 3),
					"s",
				)
				board.code.placed("code_s", "agent", person(ADA, 4), "a")
				board.codeScriptRuns.start("code_s", "run_1", person(ADA, 5), 5, true)
				board.codeScriptRuns.told("code_s", "run_1", { _tag: "Going", port: 39_400 })
				let up = true
				const runs = {
					runs: () => Effect.succeed(up),
					runLog: (_machine: string, _session: string, want: { readonly run: string }) =>
						Effect.succeed(
							up
								? ({
										_tag: "Answered",
										outcome: {
											_tag: "Log",
											log: {
												from: 0,
												lines: [`${want.run} is ready`],
												more: false,
												going: true,
												ports: [{ port: 39_400, kept: true }],
											},
										},
									} as const)
								: ({ _tag: "Unanswered" } as const),
						),
				}
				const tools = yield* DoorTools.pipe(
					Effect.provide(
						doorHandlers(
							board,
							PLAIN_HEADERS,
							false,
							undefined,
							undefined,
							undefined,
							undefined,
							undefined,
							runs,
						),
					),
				)
				const read = tools.handle("get", { code: "code_s" }).pipe(
					Effect.flatMap(Stream.runCollect),
					Effect.map((results) => JSON.stringify([...results].at(-1)?.result)),
					Effect.provideService(
						HttpServerRequest.HttpServerRequest,
						HttpServerRequest.fromWeb(
							new Request("http://kira/mcp", {
								headers: { [PLAIN_HEADERS.actor]: ADA, [PLAIN_HEADERS.bot]: AGENT },
							}),
						),
					),
				)
				const first = yield* read
				assert.include(first, '"state":"running"')
				assert.include(first, '"ports":[39400]')
				assert.include(first, '"lines":"run_1 is ready"')
				assert.include(first, '"outside":true')
				up = false
				assert.include(yield* read, '"unread":"Its machine didn\'t answer just now."')
			}),
	)

	it.effect(
		"get reads a hosted session's turn and latest reply from the host, at most once in ten seconds",
		() =>
			Effect.gen(function* () {
				const board = makeBoard(memory())
				board.people.join(ADA, "Ada", person(ADA, 1))
				board.bots.connect(AGENT, "Claude", person(ADA, 2))
				board.code.host(
					{ id: "code_s", title: "Fix it", project: null, prompt: "Fix it" },
					person(ADA, 3),
					"h",
					null,
				)
				board.code.attach("code_s", "run_s", person(ADA, 4), "a")
				let reads = 0
				const host = {
					latest: (run: string) =>
						Effect.sync(() => {
							reads += 1
							return { turn: "ready" as const, said: `${run} is done (${reads})`, asks: false }
						}),
					calls: () => Effect.succeed({ events: [], more: false }),
				}
				const tools = yield* DoorTools.pipe(
					Effect.provide(doorHandlers(board, PLAIN_HEADERS, true, host)),
				)
				const request = HttpServerRequest.fromWeb(
					new Request("http://kira/mcp", {
						headers: { [PLAIN_HEADERS.actor]: ADA, [PLAIN_HEADERS.bot]: AGENT },
					}),
				)
				const read = tools.handle("get", { code: "code_s" }).pipe(
					Effect.flatMap(Stream.runCollect),
					Effect.map((results) => JSON.stringify([...results].at(-1)?.result)),
					Effect.provideService(HttpServerRequest.HttpServerRequest, request),
				)
				const first = yield* read
				assert.include(first, '"turn":"ready"')
				assert.include(first, '"said":"run_s is done (1)"')
				assert.include(first, '"outside":true')
				// what the host said is kept as how it stands, so rows say it too
				assert.deepStrictEqual(board.code.get("code_s")?.life, {
					_tag: "Idle",
					run: "run_s",
				})
				// within ten seconds: the same reading, the host not asked again
				yield* TestClock.adjust("5 seconds")
				assert.include(yield* read, "(1)")
				yield* TestClock.adjust("6 seconds")
				assert.include(yield* read, "(2)")
				assert.strictEqual(reads, 2)
			}),
	)

	it.effect("an agent stops the session it started, by its machine, and not its person's own", () =>
		Effect.gen(function* () {
			const board = makeBoard(memory())
			const machine = `machine_${"a".repeat(32)}`
			board.people.join(ADA, "Ada", person(ADA, 1))
			board.bots.connect(AGENT, "Claude", person(ADA, 2))
			board.machines.connect({ id: machine, name: "Studio" }, person(ADA, 2))
			board.machines.saidAcp(machine, true)
			board.projects.create({ id: "p1", title: "Web", code: true }, person(ADA, 2), "p")
			for (const [id, by] of [
				["code_its", { by: AGENT, kind: "agent", for: ADA, door: "mcp", at: 3 }],
				["code_own", person(ADA, 3)],
			] as const) {
				board.code.start({ id, title: "Fix it", machine, harness: "acp", project: "p1" }, by, id)
				board.code.placed(id, "agent", person(ADA, 4), `${id}-placed`)
				board.code.told(id, "working", person(ADA, 5), 5)
			}
			const stopped: Array<string> = []
			let up = false
			const tools = yield* DoorTools.pipe(
				Effect.provide(
					doorHandlers(
						board,
						PLAIN_HEADERS,
						false,
						undefined,
						undefined,
						undefined,
						undefined,
						undefined,
						{
							runs: () => Effect.succeed(false),
							runLog: () => Effect.succeed({ _tag: "Unanswered" } as const),
							stop: (_machine: string, session: string) =>
								Effect.sync(() => {
									if (!up) {
										return { _tag: "Offline" } as const
									}
									stopped.push(session)
									return { _tag: "Answered", outcome: "stopped" } as const
								}),
						},
					),
				),
			)
			const stop = (code: string) =>
				tools.handle("act", { command: "CodeStop", input: { code }, key: `stop-${code}` }).pipe(
					Effect.flatMap(Stream.runCollect),
					Effect.map((results) => JSON.stringify([...results].at(-1)?.result)),
					Effect.provideService(
						HttpServerRequest.HttpServerRequest,
						HttpServerRequest.fromWeb(
							new Request("http://kira/mcp", {
								headers: { [PLAIN_HEADERS.actor]: ADA, [PLAIN_HEADERS.bot]: AGENT },
							}),
						),
					),
				)
			const standing = (code: string) => board.code.get(code)?.life
			const working = standing("code_its")
			assert.include(yield* stop("code_its"), "not connected right now")
			assert.deepStrictEqual(standing("code_its"), working)
			up = true
			assert.include(yield* stop("code_own"), "started yourself")
			assert.include(yield* stop("code_its"), "Stopped the agent")
			assert.notDeepEqual(standing("code_its"), working)
			// the same key again asks its machine nothing
			yield* stop("code_its")
			assert.deepStrictEqual(stopped, ["code_its"])
		}),
	)

	it.effect("a bot changes to a model the host lists, the list read only when one is named", () =>
		Effect.gen(function* () {
			const board = makeBoard(memory())
			board.people.join(ADA, "Ada", person(ADA, 1))
			board.hosted.make(
				{ id: AGENT, name: "Max", emoji: "blob-orange", instructions: "" },
				person(ADA, 2),
				null,
			)
			let reads = 0
			const tools = yield* DoorTools.pipe(
				Effect.provide(
					doorHandlers(board, PLAIN_HEADERS, true, {
						latest: () => Effect.succeed({ turn: "ready", said: null, asks: false }),
						calls: () => Effect.succeed({ events: [], more: false }),
						prices: Effect.sync(() => {
							reads += 1
							return new Map([["house/fast", 2]])
						}),
					}),
				),
			)
			const request = HttpServerRequest.fromWeb(
				new Request("http://kira/mcp", {
					headers: { [PLAIN_HEADERS.actor]: ADA, [PLAIN_HEADERS.bot]: AGENT },
				}),
			)
			const set = (input: Record<string, string>) =>
				tools.handle("act", { command: "SelfSet", input }).pipe(
					Effect.flatMap(Stream.runCollect),
					Effect.map((results) => JSON.stringify([...results].at(-1)?.result)),
					Effect.provideService(HttpServerRequest.HttpServerRequest, request),
				)
			yield* set({ name: "Scout" })
			assert.strictEqual(reads, 0)
			yield* set({ model: "house/fast" })
			assert.strictEqual(reads, 1)
			assert.strictEqual(board.hosted.get(AGENT)?.name, "Scout")
			assert.strictEqual(board.hosted.get(AGENT)?.model, "house/fast")
		}),
	)

	it.effect(
		"get says which files a hosted session's agent changed, from the repository's top, leaving out a call that failed",
		() =>
			Effect.gen(function* () {
				const board = makeBoard(memory())
				board.people.join(ADA, "Ada", person(ADA, 1))
				board.bots.connect(AGENT, "Claude", person(ADA, 2))
				board.projects.create({ id: "p1", title: "Web" }, person(ADA, 2), "p1")
				board.projects.edit(
					"p1",
					"repo",
					null,
					"https://github.com/acme/web",
					person(ADA, 2),
					"p1r",
				)
				board.code.host(
					{ id: "code_s", title: "Fix it", project: "p1", prompt: "Fix it" },
					person(ADA, 3),
					"h",
					null,
				)
				board.code.attach("code_s", "run_s", person(ADA, 4), "a")
				let seq = 0
				const call = (path: string, id: string): CodeEvent => ({
					seq: (seq += 1),
					id,
					type: "agent.tool_use",
					at: "",
					text: path,
					tool: "edit",
					toolId: null,
					kind: "write",
					isError: false,
					tokens: 0,
					change: { path, edits: [{ before: "a", after: "b" }], whole: false, cut: false },
				})
				const failed = (of: string): CodeEvent => ({
					seq: (seq += 1),
					id: `r${seq}`,
					type: "agent.tool_result",
					at: "",
					text: "",
					tool: null,
					toolId: of,
					kind: null,
					isError: true,
					tokens: 0,
				})
				const host = {
					latest: () => Effect.succeed({ turn: "working" as const, said: null, asks: false }),
					calls: () =>
						Effect.succeed({
							events: [
								call("/workspace/web/README.md", "e1"),
								call("/workspace/web/src/a.ts", "e2"),
								call("/workspace/web/README.md", "e3"),
								call("/workspace/web/src/b.ts", "e4"),
								failed("e4"),
							],
							more: false,
						}),
				}
				const tools = yield* DoorTools.pipe(
					Effect.provide(doorHandlers(board, PLAIN_HEADERS, true, host)),
				)
				const request = HttpServerRequest.fromWeb(
					new Request("http://kira/mcp", {
						headers: { [PLAIN_HEADERS.actor]: ADA, [PLAIN_HEADERS.bot]: AGENT },
					}),
				)
				const answer = yield* tools.handle("get", { code: "code_s" }).pipe(
					Effect.flatMap(Stream.runCollect),
					Effect.map((results) => JSON.stringify([...results].at(-1)?.result)),
					Effect.provideService(HttpServerRequest.HttpServerRequest, request),
				)
				assert.include(
					answer,
					'"changed":[{"path":"README.md","edits":2},{"path":"src/a.ts","edits":1}]',
				)
				assert.notInclude(answer, "changedMore")
				// paths an agent wrote to are data from outside, even with nothing said
				assert.include(answer, '"outside":true')
			}),
	)

	it.effect(
		"get shows an issue's pictures to the agent as images, and leaves out one whose bytes are gone",
		() =>
			Effect.gen(function* () {
				const board = makeBoard(memory())
				board.people.join(ADA, "Ada", person(ADA, 1))
				board.bots.connect(AGENT, "Claude", person(ADA, 2))
				board.issues.file({ id: "i1", title: "Pills look wrong" }, person(ADA, 3), "f1")
				board.files.begin(picture("now", "image/png"), "blob-now", person(ADA, 4))
				board.files.attach("now", "issue", "i1", person(ADA, 5), "a1")
				board.files.begin(picture("gone", "image/png"), "blob-gone", person(ADA, 6))
				board.files.attach("gone", "issue", "i1", person(ADA, 7), "a2")
				board.files.begin(picture("notes", "text/plain"), "blob-notes", person(ADA, 8))
				board.files.attach("notes", "issue", "i1", person(ADA, 9), "a3")
				const bytes = new Map([
					["blob-now", new Uint8Array([1, 2, 3])],
					["blob-notes", new Uint8Array([4, 5, 6])],
				])
				const tools = yield* DoorTools.pipe(
					Effect.provide(
						doorHandlers(board, PLAIN_HEADERS, false, undefined, (blob) =>
							Effect.succeed(bytes.get(blob) ?? null),
						),
					),
				)
				const results = yield* tools.handle("get", { issue: "KIR-1" }).pipe(
					Effect.flatMap(Stream.runCollect),
					Effect.provideService(
						HttpServerRequest.HttpServerRequest,
						HttpServerRequest.fromWeb(
							new Request("http://kira/mcp", {
								headers: { [PLAIN_HEADERS.actor]: ADA, [PLAIN_HEADERS.bot]: AGENT },
							}),
						),
					),
				)
				const last = [...results].at(-1)
				// the agent is sent the answer as text, then the picture with bytes as an image; not the
				// one whose bytes are gone, nor the text file
				const [words, ...shown] = last?.modelOutput ?? []
				assert.deepStrictEqual(
					shown.map((part) =>
						part.type === "file" ? [part.fileName, part.mediaType, part.data] : part.type,
					),
					[["now.png", "image/png", "AQID"]],
				)
				// and no picture's bytes are among the words, in either form they are sent
				const said = JSON.stringify(last?.encodedResult)
				assert.include(said, '"KIR-1"')
				assert.notInclude(said, "AQID")
				assert.strictEqual(words?.type === "text" ? words.text : null, said)
			}),
	)
})

describe("a bot looking for an app to offer", () => {
	const MAX = `agent_${"d".repeat(32)}`
	const NOTES: CatalogDetail = {
		id: "notes",
		name: "Notes App",
		domain: "notes.example",
		categories: [],
		how: "key",
		url: "https://notes.example/mcp",
		settings: [],
		header: null,
		permissions: null,
	}

	it.effect("reads the service's list by a word, and offers one by the id it gave", () =>
		Effect.gen(function* () {
			const board = makeBoard(memory())
			board.people.join(ADA, "Ada", person(ADA, 1))
			board.hosted.make(
				{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
				person(ADA, 2),
				null,
			)
			board.hosted.made(MAX, { agent: "agent_h", vault: "vlt", keyDigest: "d" }, 3)
			const gone = new Answered({ status: 404, message: "none" })
			const tools = yield* DoorTools.pipe(
				Effect.provide(
					doorHandlers(board, PLAIN_HEADERS, true, {
						latest: () => Effect.succeed({ turn: "ready", said: null, asks: false }),
						calls: () => Effect.succeed({ events: [], more: false }),
						catalog: {
							list: ({ query }) =>
								query === "notes"
									? Effect.succeed({ _tag: "Listed", rows: [NOTES], next: null, popular: [] })
									: Effect.fail(gone),
							one: (id) => (id === "notes" ? Effect.succeed(NOTES) : Effect.fail(gone)),
						},
					}),
				),
			)
			const last = <E, R>(
				handled: Effect.Effect<Stream.Stream<{ readonly result: unknown }, E>, E, R>,
			) =>
				handled.pipe(
					Effect.flatMap(Stream.runCollect),
					Effect.map((results) => JSON.stringify([...results].at(-1)?.result)),
					Effect.provideService(
						HttpServerRequest.HttpServerRequest,
						HttpServerRequest.fromWeb(
							new Request("http://kira/mcp", {
								headers: { [PLAIN_HEADERS.actor]: ADA, [PLAIN_HEADERS.bot]: MAX },
							}),
						),
					),
				)
			const offer = (app: string) =>
				last(
					tools.handle("act", {
						command: "ConnectionOffer",
						input: { app, why: "To read your notes" },
						key: `offer-${app}`,
					}),
				)
			const found = yield* last(tools.handle("get", { catalog: "notes" }))
			assert.include(found, '"id":"notes"')
			assert.include(found, '"signsIn":"Key"')
			// a list that can't be read is said to be that, not empty
			assert.include(yield* last(tools.handle("get", { catalog: "mail" })), "Unavailable")
			assert.include(yield* offer("mail"), "NotFound")
			assert.include(yield* offer("notes"), "Notes App")
			assert.deepStrictEqual(
				board.connectionOffers.of(MAX, person(ADA, 9)).map((each) => each.address),
				["notes.example"],
			)
		}),
	)
})

describe("an app waiting for a bot's answer", () => {
	const MAX = `agent_${"d".repeat(32)}`
	/** Ada's bot Max, her connected app, and a bot that answers as a test says. */
	const setUp = Effect.gen(function* () {
		const board = makeBoard(memory())
		board.people.join(ADA, "Ada", person(ADA, 1))
		board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(ADA, 2), null)
		board.hosted.made(MAX, { agent: "agent_h", vault: "vlt", keyDigest: "d" }, 3)
		board.bots.connect(AGENT, "Claude", person(ADA, 2))
		const now: Asked = {
			reading: { turn: "working", asks: false, said: [] },
			asked: 0,
		}
		const tools = yield* DoorTools.pipe(
			Effect.provide(
				doorHandlers(board, PLAIN_HEADERS, true, {
					latest: () => Effect.succeed({ turn: "ready", said: null, asks: false }),
					calls: () => Effect.succeed({ events: [], more: false }),
					askedSince: () =>
						Effect.sync(() => {
							now.asked += 1
							return now.reading
						}),
				}),
			),
		)
		const last = <E, R>(
			handled: Effect.Effect<Stream.Stream<{ readonly result: unknown }, E>, E, R>,
		) =>
			handled.pipe(
				Effect.flatMap(Stream.runCollect),
				Effect.map((results) => [...results].at(-1)?.result),
				Effect.provideService(
					HttpServerRequest.HttpServerRequest,
					HttpServerRequest.fromWeb(
						new Request("http://kira/mcp", {
							headers: { [PLAIN_HEADERS.actor]: ADA, [PLAIN_HEADERS.bot]: AGENT },
						}),
					),
				),
			)
		yield* last(
			tools.handle("act", {
				command: "BotAsk",
				input: { bot: "Max", message: "Is it ready?" },
				key: "k1",
			}),
		)
		const chat = board.hosted.unstarted(1)[0]?.chat.id ?? ""
		board.hosted.attach(chat, "run_1", 5)
		const read = (wait: number) => last(tools.handle("get", { chat, wait }))
		return { board, now, read }
	})

	it.effect("hears it as soon as the bot is done, and no later than it said it would wait", () =>
		Effect.gen(function* () {
			const { now, read } = yield* setUp
			const early = yield* Effect.forkChild(read(50))
			yield* TestClock.adjust("9 seconds")
			assert.isUndefined(early.pollUnsafe())
			now.reading = {
				turn: "ready",
				asks: false,
				said: [{ seq: 7, text: "It is ready.", at: null }],
			}
			yield* TestClock.adjust("2 seconds")
			assert.include(JSON.stringify(yield* Fiber.join(early)), "It is ready.")
			// one that never is done answers that it is at work, once the time is over
			now.reading = { turn: "working", asks: false, said: [] }
			const late = yield* Effect.forkChild(read(10))
			yield* TestClock.adjust("10 seconds")
			assert.include(JSON.stringify(yield* Fiber.join(late)), '"state":"working"')
		}),
	)

	it.effect("is answered no more once its person pauses it, in the middle of a wait", () =>
		Effect.gen(function* () {
			const { board, now, read } = yield* setUp
			const waits = yield* Effect.forkChild(read(50))
			yield* TestClock.adjust("3 seconds")
			board.bots.set(AGENT, "paused", true, person(ADA, 9))
			now.reading = { turn: "ready", asks: false, said: [{ seq: 7, text: "Secret", at: null }] }
			yield* TestClock.adjust("2 seconds")
			const answer = JSON.stringify(yield* Fiber.join(waits))
			assert.include(answer, "Paused")
			assert.notInclude(answer, "Secret")
		}),
	)
})
