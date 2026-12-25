import { NO_TOOLS } from "../src/HostedTools.ts"
import { makeBoard } from "@kira/board/Board"
import type { Board } from "@kira/board/Board"
import { runIn } from "@kira/board/CodeSessions"
import type { NewHostedSession } from "@kira/board/CodeSessions"
import { CloudText, NO_CLOUD } from "@kira/board/CloudEnvironment"
import { trustOf } from "@kira/board/SessionBase"
import type { Sql } from "@kira/board/Sql"
import { person } from "@kira/board/Values"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import { TestClock } from "effect/testing"
import * as Schema from "effect/Schema"
import { AFTER_A_YES, CantAsk, CheckfuError, failureOf } from "../src/Checkfu.ts"
import type { Checkfu } from "../src/Checkfu.ts"
import { BRIEF_MOST, briefOf, ASK_ONLY_BRIEF, PLAN_FIRST_BRIEF, startRun } from "../src/CodeRuns.ts"
import { nothingChanged } from "./host.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"

const ADA = "ada@example.com"
const ada = person(ADA, 1)

/** A Checkfu that answers each start with the next of `answers`, and keeps what it was asked. */
const checkfuAnswering = (
	answers: ReadonlyArray<string | number>,
	/** What the host has: its environments' and vaults' ids. */
	has: { readonly environments: ReadonlyArray<string>; readonly vaults: ReadonlyArray<string> } = {
		environments: [],
		vaults: [],
	},
) => {
	type Asked = {
		readonly attempt: string
		readonly text: string
		readonly about?: string | undefined
		readonly repo?: string | undefined
		readonly moreRepos?:
			| ReadonlyArray<{
					readonly repo: string
					readonly name: string
					readonly branch?: string | undefined
			  }>
			| undefined
		readonly environment?: string | undefined
		readonly project?: string | undefined
		readonly browser?: boolean | undefined
		readonly vaults?: ReadonlyArray<string> | undefined
		readonly branch?: string | undefined
		readonly bare?: true | undefined
	}
	const asked: Array<Asked> = []
	/** The runs kira asked the host to end. */
	const ended: Array<string> = []
	const start = (options: Asked) => {
		const answer = answers[asked.length]
		asked.push(options)
		return typeof answer === "string"
			? Effect.succeed(answer)
			: Effect.fail(new CheckfuError({ status: answer ?? 500, message: "no" }))
	}
	return {
		asked,
		ended,
		checkfu: {
			start,
			end: (run: string) => Effect.sync(() => void ended.push(run)),
			...nothingChanged,
			models: Effect.succeed(["first"]),
			environments: Effect.succeed(has.environments.map((id) => ({ id, name: id }))),
			vaults: Effect.succeed(has.vaults.map((id) => ({ id, name: id }))),
		},
	}
}

const started = (sql: Sql = memory()) => {
	const board = makeBoard(sql)
	board.people.join(ADA, "Ada", ada)
	board.projects.create({ id: "p", title: "Launch", description: "Ship it." }, ada, "k1")
	board.issues.file({ id: "t", title: "Write the page", project: "p" }, ada, "k2")
	const session = board.code.host(
		{ id: "s1", title: "Go", prompt: "Build it", project: "p", model: "m" },
		ada,
		"k3",
	)
	return { board, session }
}

/** A board's write that cannot be done: a fault of kira's own. */
const threw = () => {
	throw new TypeError("the disk is full")
}

/** The host's answer to a start it did not make: in its own words unless said otherwise. */
const hostSaid = (
	status: number,
	answer = '{"type":"error","error":{"type":"not_found_error","message":"no"}}',
) => failureOf(status, answer)

/** What a start tells the host, as much of it as a test keeps. */
type Told<Key extends keyof Parameters<Checkfu["start"]>[0]> = Pick<
	Parameters<Checkfu["start"]>[0],
	Key
>

describe("starting a fork's run (CODE-26)", () => {
	type Forked = Parameters<Checkfu["fork"]>[0]
	/** Ada's first session with a run, a fork of it, and a host that keeps what it is asked. */
	const forked = (
		first: Pick<NewHostedSession, "planFirst" | "askOnly" | "base"> = {},
		status?: number,
	) => {
		const board = makeBoard(memory())
		board.people.join(ADA, "Ada", ada)
		board.projects.create({ id: "p", title: "Launch" }, ada, "k1")
		board.projects.edit("p", "repo", null, "https://github.com/acme/web", ada, "k2")
		board.projects.edit("p", "vaults", null, "vlt_1", ada, "k3")
		board.pullRequests.seen(
			{
				repo: "acme/web",
				number: 7,
				title: "Fix it",
				url: "https://github.com/acme/web/pull/7",
				state: "open",
				body: "",
				branch: "patch-1",
				fork: true,
			},
			1,
		)
		board.code.host(
			{ id: "s1", title: "Go", prompt: "Build it", project: "p", model: "m", ...first },
			ada,
			"k4",
		)
		board.code.attach("s1", "cf_1", ada, "k5")
		const fork = board.code.fork(
			{ id: "f1", title: "Tabs", prompt: "Try tabs instead", from: { session: "s1", at: 7 } },
			ada,
			"k6",
		)
		const { asked, checkfu } = checkfuAnswering([], { environments: [], vaults: ["vlt_1"] })
		const forks: Array<Forked> = []
		const host = {
			...checkfu,
			fork: (options: Forked) => {
				forks.push(options)
				return status === undefined
					? Effect.succeed("cf_2")
					: Effect.fail(new CheckfuError({ status, message: "no" }))
			},
		}
		return { board, fork, asked, forks, host }
	}

	it.effect(
		"makes it from the first one's run at that turn, and sends it to a branch of its own",
		() =>
			Effect.gen(function* () {
				const { board, fork, asked, forks, host } = forked()
				yield* startRun(board, host, fork, ada)
				assert.deepStrictEqual(asked, [])
				assert.strictEqual(forks.length, 1)
				const [sent] = forks
				assert.deepStrictEqual(
					[sent?.kiraId, sent?.attempt, sent?.from, sent?.at, sent?.mode, sent?.text],
					["f1", "f1", "cf_1", 7, "works", "Try tabs instead"],
				)
				assert.include(sent?.context, "git switch -c kira/f1")
				assert.include(sent?.context, "not kira/s1")
				assert.deepStrictEqual(board.code.get("f1")?.life, { _tag: "Working", run: "cf_2" })
				assert.strictEqual(runIn(board.code.get("s1")?.life ?? fork.life), "cf_1")
			}),
	)

	it.effect("of an Ask session is an Ask session, and is told of no branch", () =>
		Effect.gen(function* () {
			const { board, fork, forks, host } = forked({ askOnly: true })
			yield* startRun(board, host, fork, ada)
			assert.strictEqual(forks[0]?.mode, "only_asks")
			assert.notInclude(forks[0]?.context, "git switch")
		}),
	)

	it.effect("of one that plans first moves to its branch only once its plan is approved", () =>
		Effect.gen(function* () {
			const { board, fork, forks, host } = forked({ planFirst: true })
			yield* startRun(board, host, fork, ada)
			assert.strictEqual(forks[0]?.mode, "plans_first")
			assert.include(forks[0]?.context, "Once your plan is approved")
		}),
	)

	it.effect("of someone else's code stays foreign: the project gives it nothing", () =>
		Effect.gen(function* () {
			const { board, fork, asked, forks, host } = forked({ base: { kind: "pull", number: 7 } })
			assert.strictEqual(trustOf(fork.base), "foreign")
			yield* startRun(board, host, fork, ada)
			assert.deepStrictEqual(asked, [])
			// all it is sent: no vault, no access, no project, and no branch to push
			assert.deepStrictEqual(Object.keys(forks[0] ?? {}).sort(), [
				"asks",
				"at",
				"attempt",
				"context",
				"from",
				"hosted",
				"kiraId",
				"mode",
				"text",
				"title",
			])
			assert.deepStrictEqual(forks[0]?.hosted, NO_TOOLS)
			assert.notInclude(forks[0]?.context, "kira/f1")
		}),
	)

	it.effect(
		"that the host would not make is not started, and is never started afresh instead",
		() =>
			Effect.gen(function* () {
				const { board, fork, asked, forks, host } = forked({}, 503)
				yield* startRun(board, host, fork, ada)
				assert.deepStrictEqual(board.code.get("f1")?.life, {
					_tag: "NotStarted",
					why: "unreachable",
				})
				// tried again, it is the same attempt: the host goes on with the one it may have made
				yield* startRun(board, host, board.code.retry("f1", ada, "r1"), ada)
				assert.deepStrictEqual(
					forks.map(({ attempt }) => attempt),
					["f1", "f1"],
				)
				assert.deepStrictEqual(asked, [])
			}),
	)
})

describe("starting a run", () => {
	// SEEN by reading: every 4xx read as "the model may not be available to your keys", with the service's reason dropped
	it.effect(
		"keeps the agent service's own words for a start it refused, and no value or address in them",
		() =>
			Effect.gen(function* () {
				const board = makeBoard(memory())
				board.people.join(ADA, "Ada", ada)
				const refusing = (message: string) => ({
					...nothingChanged,
					models: Effect.succeed(["m"]),
					environments: Effect.succeed([]),
					vaults: Effect.succeed([]),
					end: () => Effect.void,
					start: () =>
						Effect.fail(
							hostSaid(
								400,
								JSON.stringify({
									type: "error",
									error: { type: "invalid_request_error", message },
								}),
							),
						),
				})
				const session = board.code.host({ id: "s1", title: "Go", prompt: "Build it" }, ada, "k1")
				yield* startRun(
					board,
					refusing(
						"The environment's networking does not let the session's machine reach any target of credential vcrd_0123456789abcdef0123 (github.com, https://api.example.com/v1/some/long/path/that/goes/on). Add a host to its allowed_hosts for GH_TOKEN.",
					),
					session,
					ada,
				)
				const words = board.code.get("s1")?.startWords ?? ""
				// the name of a secret stays, an id and an address do not, and it still reads as a sentence
				assert.include(words, "GH_TOKEN")
				assert.include(words, "Add a host to its allowed_hosts")
				assert.notInclude(words, "vcrd_0123456789abcdef0123")
				assert.notInclude(words, "/v1/some/long/path")
				assert.strictEqual(board.code.get("s1")?.startWords, words)
				assert.deepStrictEqual(board.code.get("s1")?.life, { _tag: "NotStarted", why: "refused" })
				// tried again: what was kept goes, and the next refusal's words take its place
				yield* startRun(
					board,
					refusing("The model gpt-9 is not available."),
					board.code.retry("s1", ada, "r1"),
					ada,
				)
				assert.strictEqual(board.code.get("s1")?.startWords, "The model gpt-9 is not available.")
			}),
	)

	it.effect(
		"runs a session that names no model on the host's first, and fails in words when it lists none",
		() =>
			Effect.gen(function* () {
				const board = makeBoard(memory())
				board.people.join(ADA, "Ada", ada)
				const models: Array<string> = []
				const host = (listed: ReadonlyArray<string>) => ({
					...nothingChanged,
					models: Effect.succeed([...listed]),
					environments: Effect.succeed([]),
					vaults: Effect.succeed([]),
					end: () => Effect.void,
					start: (options: { readonly model: string }) => {
						models.push(options.model)
						return Effect.succeed("cf_1")
					},
				})
				const bare = board.code.host({ id: "s1", title: "Go", prompt: "Build it" }, ada, "k1")
				yield* startRun(board, host([]), bare, ada)
				assert.deepStrictEqual(board.code.get("s1")?.life, { _tag: "NotStarted", why: "refused" })
				yield* startRun(board, host(["first", "second"]), board.code.retry("s1", ada, "r1"), ada)
				assert.deepStrictEqual(models, ["first"])
				assert.deepStrictEqual(board.code.get("s1")?.life, {
					_tag: "Working",
					run: "cf_1",
				})
			}),
	)

	// CODE-24: a session started to plan first is started so every time (a start that did not take,
	// tried again, too) until its person approves the plan
	it.effect(
		"starts with the reading tools alone, and told to plan, on every start until approved",
		() =>
			Effect.gen(function* () {
				const board = makeBoard(memory())
				board.people.join(ADA, "Ada", ada)
				const starts: Array<Told<"plan" | "text" | "about">> = []
				const host = (fails: boolean) => ({
					...nothingChanged,
					models: Effect.succeed(["first"]),
					environments: Effect.succeed([]),
					vaults: Effect.succeed([]),
					end: () => Effect.void,
					start: (options: Told<"plan" | "text" | "about">) => {
						starts.push({ plan: options.plan, text: options.text, about: options.about })
						return fails
							? Effect.fail(new CheckfuError({ status: 500, message: "down" }))
							: Effect.succeed("cf_1")
					},
				})
				const made = board.code.host(
					{ id: "s1", title: "Go", prompt: "Fix the form", planFirst: true },
					ada,
					"k1",
				)
				yield* startRun(board, host(true), made, ada)
				// a restart after it did not start: still planning, so the reading tools alone again
				yield* startRun(board, host(false), board.code.retry("s1", ada, "r1"), ada)
				assert.deepStrictEqual(
					starts.map((each) => each.plan),
					[true, true],
				)
				for (const each of starts) {
					assert.isTrue(each.about?.startsWith(PLAN_FIRST_BRIEF))
					assert.include(each.about, AFTER_A_YES)
					assert.strictEqual(each.text, "Fix the form")
				}
				assert.strictEqual(board.code.get("s1")?.mode, "plans_first")
				// once approved, a session started again has its agent's own tools and no plan-first words
				board.code.planApproved("s1", 20)
				starts.length = 0
				const again = board.code.host({ id: "s2", title: "Go", prompt: "Next" }, ada, "k2")
				yield* startRun(board, host(false), again, ada)
				assert.deepStrictEqual(starts, [{ plan: undefined, text: "Next", about: undefined }])
			}),
	)

	// CODE-33: a session started to Ask is told it only answers, and no word of a branch or pull request
	it.effect(
		"starts to Ask with the reading tools, told to answer, and no branch or pull request in its words",
		() =>
			Effect.gen(function* () {
				const board = makeBoard(memory())
				board.people.join(ADA, "Ada", ada)
				board.projects.create({ id: "p", title: "Launch", description: "Ship it." }, ada, "kp")
				board.projects.edit("p", "repo", null, "https://github.com/acme/app", ada, "kr")
				const starts: Array<Told<"askOnly" | "text" | "about">> = []
				const host = {
					...nothingChanged,
					models: Effect.succeed(["first"]),
					environments: Effect.succeed([]),
					vaults: Effect.succeed([]),
					end: () => Effect.void,
					start: (options: Told<"askOnly" | "text" | "about">) => {
						starts.push({ askOnly: options.askOnly, text: options.text, about: options.about })
						return Effect.succeed("cf_1")
					},
				}
				const made = board.code.host(
					{ id: "s1", title: "Go", prompt: "How does login work?", project: "p", askOnly: true },
					ada,
					"k1",
				)
				yield* startRun(board, host, made, ada)
				assert.strictEqual(starts[0]?.askOnly, true)
				assert.strictEqual(starts[0]?.text, "How does login work?")
				const text = starts[0]?.about ?? ""
				assert.isTrue(text.startsWith(ASK_ONLY_BRIEF))
				assert.include(text, "cloned at")
				assert.notInclude(text, "branch named")
				assert.notInclude(text, "pull request for your branch")
				assert.notInclude(text, "push that branch")
			}),
	)

	// CODE-33: an Ask session started again (a start that did not take) is an Ask session again
	it.effect("starts to Ask again, with the reading tools, when its first start did not take", () =>
		Effect.gen(function* () {
			const board = makeBoard(memory())
			board.people.join(ADA, "Ada", ada)
			const starts: Array<Told<"askOnly" | "plan">> = []
			const host = (fails: boolean) => ({
				...nothingChanged,
				models: Effect.succeed(["first"]),
				environments: Effect.succeed([]),
				vaults: Effect.succeed([]),
				end: () => Effect.void,
				start: (options: Told<"askOnly" | "plan">) => {
					starts.push({ askOnly: options.askOnly, plan: options.plan })
					return fails
						? Effect.fail(new CheckfuError({ status: 500, message: "down" }))
						: Effect.succeed("cf_1")
				},
			})
			const made = board.code.host(
				{ id: "s1", title: "Go", prompt: "How?", askOnly: true },
				ada,
				"k1",
			)
			yield* startRun(board, host(true), made, ada)
			yield* startRun(board, host(false), board.code.retry("s1", ada, "r1"), ada)
			assert.deepStrictEqual(starts, [
				{ askOnly: true, plan: undefined },
				{ askOnly: true, plan: undefined },
			])
			assert.strictEqual(board.code.get("s1")?.mode, "only_asks")
		}),
	)

	// SEEN on a stage whose host address answered 404 with nothing: the start read as refused,
	// and its page blamed the model and the keys.
	it.effect(
		"keeps a failed start by how it failed: the host said no, or the host was not reached",
		() =>
			Effect.gen(function* () {
				/** How a session whose start the host answers like this stands: its page says so. */
				const standingAfter = (start: Checkfu["start"]) =>
					Effect.gen(function* () {
						const { board, session } = started()
						const checkfu = {
							...nothingChanged,
							models: Effect.succeed(["m"]),
							environments: Effect.succeed([]),
							vaults: Effect.succeed([]),
							end: () => Effect.void,
							start,
						}
						yield* startRun(board, checkfu, session, ada)
						return board.code.get("s1")?.life
					})
				const rows: ReadonlyArray<readonly [CheckfuError, "refused" | "unreachable"]> = [
					// the host's no, about the model or the keys
					[hostSaid(400), "refused"],
					[hostSaid(401), "refused"],
					[hostSaid(403), "refused"],
					[hostSaid(422), "refused"],
					// the model is not one of the host's, in the host's words
					[hostSaid(404), "refused"],
					// some other address answers where the host should be
					[hostSaid(404, ""), "unreachable"],
					[hostSaid(404, "<html>Not Found</html>"), "unreachable"],
					[hostSaid(404, '"no"'), "unreachable"],
					// it may take the start later
					[hostSaid(408), "unreachable"],
					[hostSaid(429), "unreachable"],
					[hostSaid(500), "unreachable"],
					[hostSaid(502, "Transport error"), "unreachable"],
					[hostSaid(503), "unreachable"],
					[hostSaid(504), "unreachable"],
				]
				for (const [failure, kept] of rows) {
					assert.deepStrictEqual(
						yield* standingAfter(() => Effect.fail(failure)),
						{ _tag: "NotStarted", why: kept },
						`${failure.status} ${failure.message}`,
					)
				}
				// no answer in time
				const silent = yield* Effect.forkChild(standingAfter(() => Effect.never))
				yield* TestClock.adjust("1 minute")
				assert.deepStrictEqual(yield* Fiber.join(silent), {
					_tag: "NotStarted",
					why: "unreachable",
				})
			}),
	)

	it.effect("says the host was not reached when another address answers 404 in its place", () =>
		Effect.gen(function* () {
			const { board, session } = started()
			const attempts: Array<string> = []
			const checkfu = {
				...nothingChanged,
				models: Effect.succeed(["m"]),
				environments: Effect.succeed([]),
				vaults: Effect.succeed([]),
				end: () => Effect.void,
				start: (told: { readonly attempt: string }) => {
					attempts.push(told.attempt)
					return Effect.fail(new CheckfuError({ status: 404, message: "" }))
				},
			}
			assert.isTrue(yield* startRun(board, checkfu, session, ada))
			assert.deepStrictEqual(board.code.get("s1")?.life, { _tag: "NotStarted", why: "unreachable" })
			// not a refusal: the same start is tried again, as the same run
			yield* startRun(board, checkfu, session, ada)
			assert.deepStrictEqual(attempts, ["s1", "s1"])
		}),
	)

	it.effect(
		"starts a session that asks on the agent that asks, and says so when the host can't",
		() =>
			Effect.gen(function* () {
				const board = makeBoard(memory())
				board.people.join(ADA, "Ada", ada)
				const asked: Array<string | undefined> = []
				const host = (fails: boolean) => ({
					...nothingChanged,
					models: Effect.succeed(["m"]),
					environments: Effect.succeed([]),
					vaults: Effect.succeed([]),
					end: () => Effect.void,
					start: (options: { readonly asks?: string | undefined }) => {
						asked.push(options.asks)
						return fails ? Effect.fail(new CantAsk({})) : Effect.succeed("cf_1")
					},
				})
				const plain = board.code.host({ id: "s0", title: "Go", prompt: "Build it" }, ada, "k0")
				yield* startRun(board, host(false), plain, ada)
				const asking = board.code.host(
					{ id: "s1", title: "Go", prompt: "Build it", asks: "commands_and_files" },
					ada,
					"k1",
				)
				yield* startRun(board, host(true), asking, ada)
				assert.deepStrictEqual(asked, [undefined, "commands_and_files"])
				assert.deepStrictEqual(board.code.get("s1")?.life, { _tag: "NotStarted", why: "asks" })
			}),
	)

	it.effect("takes up the run an earlier try began, though the project has changed since", () =>
		Effect.gen(function* () {
			const { board, session } = started()
			const { asked, checkfu } = checkfuAnswering([])
			/** as the host does: the start is made, its answer is lost, and the same key is another start later */
			const host = {
				...checkfu,
				start: (options: Parameters<typeof checkfu.start>[0]) => {
					asked.push(options)
					return Effect.fail(
						asked.length === 1
							? new CheckfuError({ status: 504, message: "no answer", unanswered: true })
							: hostSaid(
									409,
									JSON.stringify({
										type: "error",
										error: {
											type: "conflict_error",
											message: "The key was used for another request.",
											code: "idempotency_key_reused",
										},
									}),
								),
					)
				},
				startedFor: (id: string) => Effect.succeed(id === "s1" ? "cf_first" : null),
			}
			yield* startRun(board, host, session, ada)
			assert.deepStrictEqual(board.code.get("s1")?.life, { _tag: "NotStarted", why: "unreachable" })
			board.projects.edit("p", "description", "Ship it.", "Changed since", ada, "p-changed")
			yield* startRun(board, host, session, ada)
			assert.strictEqual(asked.length, 2)
			const after = board.code.get("s1")
			assert.strictEqual(after === undefined ? null : runIn(after.life), "cf_first")
		}),
	)

	it.effect("ends on the host a run it could not keep, and says the start failed", () =>
		Effect.gen(function* () {
			const { board, session } = started()
			const { checkfu, ended } = checkfuAnswering(["cf_1"])
			// the host starts the run; the board cannot write that it did
			const broken: Board = {
				...board,
				code: {
					...board.code,
					attach: threw,
				},
			}
			assert.isTrue(yield* startRun(broken, checkfu, session, ada))
			// not left going with nothing here knowing of it
			assert.deepStrictEqual(ended, ["cf_1"])
			// and its person sees a start that failed, to try again
			assert.deepStrictEqual(board.code.get("s1")?.life, { _tag: "NotStarted", why: "unreachable" })
		}),
	)

	it.effect("ends the run of a session archived while its start was in flight", () =>
		Effect.gen(function* () {
			const { board, session } = started()
			const { checkfu, ended } = checkfuAnswering(["cf_1"])
			board.code.edit("s1", "archived", false, true, ada, "gone")
			// the start was asked for before it was archived: `session` is as it was then
			yield* startRun(board, checkfu, { ...session, archived: false }, ada)
			assert.deepStrictEqual(ended, ["cf_1"])
			const after = board.code.get("s1")
			assert.isTrue(after !== undefined && runIn(after.life) === null)
		}),
	)

	it.effect(
		"says so when it could write nothing at all, so the session is not asked for again at once",
		() =>
			Effect.gen(function* () {
				const { board, session } = started()
				const { checkfu, ended } = checkfuAnswering(["cf_1"])
				const broken: Board = { ...board, code: { ...board.code, attach: threw, fail: threw } }
				assert.isFalse(yield* startRun(broken, checkfu, session, ada))
				assert.deepStrictEqual(ended, ["cf_1"])
			}),
	)

	it.effect("tells the agent about its project, and attaches the run Checkfu made", () =>
		Effect.gen(function* () {
			const { board, session } = started()
			const { asked, checkfu } = checkfuAnswering(["cf_1"])
			yield* startRun(board, checkfu, session, ada)
			assert.deepStrictEqual(board.code.get("s1")?.life, {
				_tag: "Working",
				run: "cf_1",
			})
			assert.strictEqual(asked[0]?.attempt, "s1")
			assert.include(asked[0]?.about ?? "", "Ship it.")
			assert.include(asked[0]?.about ?? "", "KIR-1 Write the page (backlog)")
			assert.strictEqual(asked[0]?.text, "Build it")
		}),
	)

	it("tells the agent no more of a project than it has room for, and says what it left out", () => {
		const { board } = started()
		for (let at = 0; at < 200; at += 1) {
			board.issues.file({ id: `long${at}`, title: "x".repeat(200), project: "p" }, ada, `l${at}`)
		}
		const many = briefOf(board, "p", "s1")
		assert.isAtMost(many.length, BRIEF_MOST)
		assert.isAbove(many.length, BRIEF_MOST - 1000)
		assert.include(many, "Ship it.")
		assert.match(many, /\d+ and more of its issues are not listed here\.$/u)
		// a long description leaves room for some of the issues
		board.projects.edit("p", "description", "Ship it.", "y".repeat(60_000), ada, "kd")
		const long = briefOf(board, "p", "s1")
		assert.isAtMost(long.length, BRIEF_MOST)
		assert.include(long, "The description goes on in kira.")
		assert.include(long, `- KIR-2 ${"x".repeat(200)}`)
	})

	it.effect(
		"tells a session with an issue of before only its project: nothing is built from the issue",
		() =>
			Effect.gen(function* () {
				const { board } = started()
				const issue = board.issues.list({ project: "p" }, { take: 1 }).entries[0]
				const session = board.code.host(
					{ id: "s3", title: "Go", prompt: "Fix it", project: "p", issue: issue?.id ?? "" },
					ada,
					"k6",
				)
				assert.strictEqual(session.issue, issue?.id)
				const { asked, checkfu } = checkfuAnswering(["cf_3"])
				yield* startRun(board, checkfu, session, ada)
				const text = asked[0]?.about ?? ""
				assert.include(text, "Ship it.")
				assert.notInclude(text, "works on the issue")
				assert.strictEqual(asked[0]?.text, "Fix it")
			}),
	)

	it.effect(
		"mounts its project's repository, and tells the agent where it is and which branch is its own",
		() =>
			Effect.gen(function* () {
				const { board, session } = started()
				const first = checkfuAnswering(["cf_1"])
				// a project with no repository: an empty workspace, and no word of one
				assert.notInclude(briefOf(board, "p", "s1"), "repository")
				board.projects.edit("p", "repo", null, "https://github.com/acme/api", ada, "k4")
				yield* startRun(board, first.checkfu, session, ada)
				assert.strictEqual(first.asked[0]?.repo, "https://github.com/acme/api")
				const text = first.asked[0]?.about ?? ""
				assert.include(text, "acme/api, is cloned at /workspace/api.")
				assert.include(text, "a branch named kira/s1")
				assert.include(text, "Never push to the repository's default branch")
				// a session with no project has none
				const bare = board.code.host({ id: "s2", title: "Go", prompt: "Hi" }, ada, "k5")
				const second = checkfuAnswering(["cf_2"])
				yield* startRun(board, second.checkfu, bare, ada)
				assert.strictEqual(second.asked[0]?.repo, undefined)
			}),
	)

	it.effect(
		"mounts each repository it was given as it was then, and tells the agent of a branch in each",
		() =>
			Effect.gen(function* () {
				const { board } = started()
				const web = "https://github.com/acme/web"
				const more = "https://github.com/acme/api next\nhttps://github.com/other/web"
				board.projects.edit("p", "repo", null, web, ada, "k4")
				board.projects.edit("p", "base_branch", null, "develop", ada, "k5")
				board.projects.edit("p", "more_repos", null, more, ada, "k6")
				const session = board.code.host(
					{ id: "s2", title: "Go", prompt: "Both", project: "p" },
					ada,
					"k7",
				)
				board.projects.edit("p", "more_repos", more, null, ada, "k8")
				const { asked, checkfu } = checkfuAnswering(["cf_1"])
				yield* startRun(board, checkfu, session, ada)
				assert.deepStrictEqual([asked[0]?.repo, asked[0]?.branch], [web, "develop"])
				assert.deepStrictEqual(asked[0]?.moreRepos, [
					{ repo: "https://github.com/acme/api", name: "api", branch: "next" },
					{ repo: "https://github.com/other/web", name: "other-web" },
				])
				const text = asked[0]?.about ?? ""
				assert.include(text, "acme/api at /workspace/api, other/web at /workspace/other-web.")
				assert.include(text, "In each one you change, do your work on a branch named kira/s2")
			}),
	)

	it.effect(
		"runs in its project's environment with its vaults' secrets, and never in another when the host lost one",
		() =>
			Effect.gen(function* () {
				const { board, session } = started()
				board.projects.edit("p", "repo", null, "https://github.com/acme/api", ada, "k4")
				board.projects.edit("p", "environment", null, "env_node", ada, "k5")
				board.projects.edit("p", "vaults", null, "vault_gh vault_npm", ada, "k6")
				// the host has lost one of the vaults: nothing starts, and the session says why
				const lost = checkfuAnswering(["cf_0"], {
					environments: ["env_node"],
					vaults: ["vault_gh"],
				})
				yield* startRun(board, lost.checkfu, session, ada)
				assert.deepStrictEqual(lost.asked, [])
				assert.deepStrictEqual(board.code.get("s1")?.life, { _tag: "NotStarted", why: "settings" })
				// all there again: the run is asked for in that environment, with those vaults
				const again = board.code.retry("s1", ada, "r1")
				const kept = checkfuAnswering(["cf_1"], {
					environments: ["env_node"],
					vaults: ["vault_gh", "vault_npm"],
				})
				yield* startRun(board, kept.checkfu, again, ada)
				assert.deepStrictEqual(
					[kept.asked[0]?.environment, kept.asked[0]?.vaults],
					["env_node", ["vault_gh", "vault_npm"]],
				)
				assert.include(kept.asked[0]?.about ?? "", "If `gh` is signed in, open a pull request")
				// a project with neither asks the host for neither, and says nothing of `gh`
				board.projects.edit("p", "vaults", "vault_gh vault_npm", null, ada, "k7")
				assert.notInclude(briefOf(board, "p", "s1"), "gh")
			}),
	)

	it.effect(
		"starts on the branch asked for, its project's base branch, or a pull request's own; one from a fork gets nothing of the project",
		() =>
			Effect.gen(function* () {
				const { board } = started()
				board.projects.edit("p", "repo", null, "https://github.com/acme/api", ada, "k4")
				board.projects.edit("p", "vaults", null, "vault_gh", ada, "k5")
				board.projects.edit("p", "base_branch", null, "develop", ada, "k6")
				const seen = (number: number, fork: boolean) =>
					board.pullRequests.seen(
						{
							repo: "acme/api",
							number,
							title: "Fix it",
							url: `https://github.com/acme/api/pull/${number}`,
							state: "open",
							body: "",
							branch: `fix/${number}`,
							fork,
						},
						5,
					)
				seen(7, false)
				seen(8, true)
				const run = (
					id: string,
					base?: { kind: "branch"; name: string } | { kind: "pull"; number: number },
				) =>
					Effect.gen(function* () {
						const session = board.code.host(
							{ id, title: "Go", prompt: "Build it", project: "p", model: "m", base },
							ada,
							`h-${id}`,
						)
						const host = checkfuAnswering([`cf_${id}`], { environments: [], vaults: ["vault_gh"] })
						yield* startRun(board, host.checkfu, session, ada)
						return host.asked[0]
					})
				const plain = yield* run("a1")
				assert.strictEqual(plain?.branch, "develop")
				assert.deepStrictEqual(plain?.vaults, ["vault_gh"])
				assert.isUndefined(plain?.bare)
				const named = yield* run("a2", { kind: "branch", name: "release/2" })
				assert.strictEqual(named?.branch, "release/2")
				assert.include(named?.about ?? "", "release/2")
				// a pull request of the team's own: its branch, with the project's access
				const own = yield* run("a3", { kind: "pull", number: 7 })
				assert.strictEqual(own?.branch, "fix/7")
				assert.deepStrictEqual(own?.vaults, ["vault_gh"])
				assert.include(own?.about ?? "", "pull request #7")
				// one from a fork: someone else's code. No secrets of the project, no project's access, no
				// branch of the fork's naming, and it is told whose code it is
				const foreign = yield* run("a4", { kind: "pull", number: 8 })
				assert.isUndefined(foreign?.vaults)
				assert.isUndefined(foreign?.project)
				assert.isUndefined(foreign?.branch)
				assert.strictEqual(foreign?.bare, true)
				assert.include(foreign?.about ?? "", "someone else's code")
				assert.include(foreign?.about ?? "", "refs/pull/8/head")
			}),
	)

	it.effect("runs in the environment made from its project's cloud settings", () =>
		Effect.gen(function* () {
			const { board, session } = started()
			const stored = yield* Schema.encodeEffect(CloudText)({ cloud: NO_CLOUD, env: "env_cloud" })
			board.projects.edit("p", "cloud", null, stored, ada, "c1")
			const made = checkfuAnswering(["cf_0"], { environments: ["env_cloud"], vaults: [] })
			yield* startRun(board, made.checkfu, session, ada)
			assert.strictEqual(made.asked[0]?.environment, "env_cloud")
			// told which project it is, so access another project's form made is not given to it
			assert.strictEqual(made.asked[0]?.project, "p")
		}),
	)

	it.effect("has a browser only where its project turned it on", () =>
		Effect.gen(function* () {
			const off = started()
			off.board.projects.edit(
				"p",
				"cloud",
				null,
				yield* Schema.encodeEffect(CloudText)({ cloud: NO_CLOUD, env: "env_cloud" }),
				ada,
				"c1",
			)
			const without = checkfuAnswering(["cf_0"], { environments: ["env_cloud"], vaults: [] })
			yield* startRun(off.board, without.checkfu, off.session, ada)
			assert.isUndefined(without.asked[0]?.browser)
			const on = started()
			on.board.projects.edit(
				"p",
				"cloud",
				null,
				yield* Schema.encodeEffect(CloudText)({
					cloud: { ...NO_CLOUD, browser: true },
					env: "env_cloud",
				}),
				ada,
				"c1",
			)
			const withOne = checkfuAnswering(["cf_0"], { environments: ["env_cloud"], vaults: [] })
			yield* startRun(on.board, withOne.checkfu, on.session, ada)
			assert.strictEqual(withOne.asked[0]?.browser, true)
		}),
	)

	// the service refuses a start whose agent has a browser and whose environment has none: a picked
	// environment is the one used, and the cloud settings are not, so their browser is not asked for
	it.effect("has no browser from its cloud settings while an environment is picked", () =>
		Effect.gen(function* () {
			const { board, session } = started()
			board.projects.edit(
				"p",
				"cloud",
				null,
				yield* Schema.encodeEffect(CloudText)({
					cloud: { ...NO_CLOUD, browser: true },
					env: "env_cloud",
				}),
				ada,
				"c1",
			)
			board.projects.edit("p", "environment", null, "env_picked", ada, "c2")
			const made = checkfuAnswering(["cf_0"], {
				environments: ["env_cloud", "env_picked"],
				vaults: [],
			})
			yield* startRun(board, made.checkfu, session, ada)
			assert.strictEqual(made.asked[0]?.environment, "env_picked")
			assert.isUndefined(made.asked[0]?.browser)
		}),
	)

	it.effect(
		"never starts in another environment when the host lost the one made for its cloud settings",
		() =>
			Effect.gen(function* () {
				const { board, session } = started()
				const stored = yield* Schema.encodeEffect(CloudText)({ cloud: NO_CLOUD, env: "env_cloud" })
				board.projects.edit("p", "cloud", null, stored, ada, "c1")
				const gone = checkfuAnswering(["cf_0"], { environments: [], vaults: [] })
				yield* startRun(board, gone.checkfu, session, ada)
				assert.deepStrictEqual(gone.asked, [])
				assert.deepStrictEqual(board.code.get("s1")?.life, { _tag: "NotStarted", why: "settings" })
			}),
	)

	it.effect(
		"uses the project's own environment id before the one made from its cloud settings",
		() =>
			Effect.gen(function* () {
				const { board, session } = started()
				const stored = yield* Schema.encodeEffect(CloudText)({ cloud: NO_CLOUD, env: "env_cloud" })
				board.projects.edit("p", "cloud", null, stored, ada, "c1")
				board.projects.edit("p", "environment", null, "env_own", ada, "c2")
				const named = checkfuAnswering(["cf_0"], {
					environments: ["env_own", "env_cloud"],
					vaults: [],
				})
				yield* startRun(board, named.checkfu, session, ada)
				assert.strictEqual(named.asked[0]?.environment, "env_own")
			}),
	)

	it.effect(
		"does not start on a cloud setting it cannot read: it says the settings need a look",
		() =>
			Effect.gen(function* () {
				const sql = memory()
				const { board, session } = started(sql)
				sql.run("UPDATE projects SET cloud = '{\"v\":2}' WHERE id = 'p'")
				const unread = checkfuAnswering(["cf_0"], { environments: ["env_cloud"], vaults: [] })
				yield* startRun(board, unread.checkfu, session, ada)
				assert.deepStrictEqual(unread.asked, [])
				assert.deepStrictEqual(board.code.get("s1")?.life, { _tag: "NotStarted", why: "settings" })
			}),
	)

	it.effect(
		"tries the same run again after Checkfu was unreachable, a new one after it said no",
		() =>
			Effect.gen(function* () {
				const { board, session } = started()
				const { asked, checkfu } = checkfuAnswering([503, 400, 400, "cf_9"])
				yield* startRun(board, checkfu, session, ada)
				assert.deepStrictEqual(board.code.get("s1")?.life, {
					_tag: "NotStarted",
					why: "unreachable",
				})
				yield* startRun(board, checkfu, session, ada)
				assert.deepStrictEqual(board.code.get("s1")?.life, { _tag: "NotStarted", why: "refused" })
				yield* startRun(board, checkfu, session, ada)
				yield* startRun(board, checkfu, session, ada)
				assert.deepStrictEqual(
					asked.map((each) => each.attempt),
					["s1", "s1", "s1:1", "s1:2"],
				)
				assert.deepStrictEqual(board.code.get("s1")?.life, {
					_tag: "Working",
					run: "cf_9",
				})
			}),
	)
})
