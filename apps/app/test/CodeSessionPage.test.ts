import { CodeHostOlder } from "@kira/wire/CodeApi"
import { OLDER_HOST } from "@kira/board/MachineWords"
import { COMMANDS_LATER } from "../src/TurnNotes.ts"
import { promptsText } from "@kira/board/SavedPrompts"
import { person } from "@kira/board/Values"
import { Deferred, Effect, Layer, Schema } from "effect"
import { Command } from "effect/ui"
import { TestClock } from "effect/testing"
import { makeBoard } from "@kira/board/Board"
import { runIn, startFailedWords } from "@kira/board/CodeSessions"
import { BrowserLink } from "../src/BrowserPane.ts"
import { FileOf, FolderOf, FoundIn, HostOffers } from "../src/SavedFiles.ts"
import { ReadEnter } from "../src/EnterKept.ts"
import {
	footerState,
	AnswerCodeAsk,
	CodeAsks,
	EndCode,
	HostWork,
	ReadPatch,
	RetryCode,
	saidBy,
	SessionModels,
	LookAtPull,
	MergePull,
	PickCodeAsk,
	turnsOf,
	workedFor,
} from "../src/CodeRun.ts"
import { SendCode } from "../src/CodeSend.ts"
import { MoveLeeway, PickAgentMode } from "../src/SessionLeeway.ts"
import { CodeClient } from "../src/CodeClient.ts"
import { ContextMeter } from "../src/ui/uicontext/components/ContextMeter.ts"
import { CompactSession, MoveModel, PickAgentOption } from "../src/SessionModel.ts"
import type { AgentOptions } from "@kira/board/MachineWords"
import { DialogFrame } from "../src/ui/uicontext/components/Dialog.ts"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { toldTo } from "../../../packages/board/test/Told.ts"
import { FetchHttpClient, HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http"
import { Html } from "effect/ui/html"
import { Refused } from "@kira/board/Refused"
import { HtmlLocator, HtmlPlay, HtmlScene } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it, vi } from "vitest"
import { ABOUT_SESSION } from "@kira/board/CodeFeed"
import type { CodeChange, CodeEvent } from "@kira/board/CodeFeed"
import { SESSION_OUTSIDE_TITLE } from "../src/Outside.ts"
import { ASKS_CHIP, CodeSessionPage, OLDER_CONNECTOR } from "../src/CodeSessionPage.ts"
import { FEED_BROKEN, FEED_GONE, feedPlan, retryOf, stateWord } from "../src/CodeSessionState.ts"
import { NowProvider } from "../src/Now.ts"
import { CARRY_ON } from "../src/SessionLimit.ts"
import { LIMIT_LABEL, LIMIT_NOTE } from "../src/SpendWords.ts"
import { CodeWaitingList, SendWaitingNow, TakeBackWaiting } from "../src/WaitingMessages.ts"
import type { WaitingOne } from "../src/WaitingMessages.ts"
import { UNSURE_AFTER } from "@kira/board/CodeWaiting"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { ToastProvider } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import type { Board } from "@kira/board/Board"
import type { TurnCost } from "@kira/board/Costs"
import type { CodeLife, EndedWhy } from "@kira/board/CodeSessions"
import { BEA, inTerminal, StageMessage, world } from "./world.ts"
import { hearing, serverOf } from "./Hearing.ts"

// A hosted session's page on a real board in memory. The host is not here, so no feed
// arrives: what is read is how the page says a session is starting, or did not start.

const ADA = "ada@example.com"

/** The end, with what comes back from it left aside: a scene matches it by its arguments. */
const ended = Command.match({ onSuccess: () => "ended", onFailure: () => "failed" })

/** A session started on the host, asking as said. */
const asking = (asks: "never" | "commands_and_files") =>
	world(
		(board) =>
			void board.code.host(
				{ id: "code_one", title: "Fix it", prompt: "Fix it", model: "sonnet", asks },
				person(BEA, Date.now()),
				"s1",
			),
		["sonnet"],
	).layer

const Page = Html.component({
	name: "Page",
	props: Schema.Struct({ turn: Schema.optional(Schema.String) }),
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () =>
				NowProvider(h, {
					key: "now",
					view: () =>
						ToastProvider(h, {
							props: {},
							view: () =>
								CodeSessionPage(h, { key: "page", props: { id: "code_one", turn: h.props.turn } }),
						}),
				}),
		}),
})

const hosted = (
	owner: string,
	failed: boolean,
	run: "none" | "running" | "ended" = "none",
	/** more on the board before the page opens */
	more: (board: Board) => void = () => undefined,
) =>
	world(
		(board) => {
			// started just now: a start long unanswered is offered another try instead
			const who = person(owner, Date.now())
			if (owner !== BEA) {
				board.people.invite(owner, person(BEA, 1))
				board.people.join(owner, "Ada", person(owner, 1))
			}
			board.code.host(
				{
					id: "code_one",
					title: "Fix the login bug",
					prompt: "Fix the login bug",
					model: "sonnet",
				},
				who,
				"s1",
			)
			if (failed) {
				board.code.fail("code_one", "refused", who, "f1")
			}
			if (run !== "none") {
				board.code.attach("code_one", "cf_1", who, "a1")
			}
			if (run === "ended") {
				board.code.finished("code_one", Date.now(), "finished")
			}
			more(board)
		},
		["sonnet"],
	)

/** A feed that is open and has said nothing yet. */
const silent = HttpClient.make(() => Effect.never).pipe(
	// the page asks by path, as a browser does on its own origin: without one the ask fails
	// before it is made, which is a feed that broke, not one that is quiet
	HttpClient.mapRequest(HttpClientRequest.prependUrl("http://kira")),
)

const feeding = (changes: ReadonlyArray<CodeChange>) => {
	const events = [
		{ type: "user.message", text: "Fix the login bug", change: null },
		...changes.map((change) => ({
			type: "agent.tool_use",
			text: change.path,
			change,
		})),
	].map((each, n) => ({
		seq: n + 1,
		id: `e${n + 1}`,
		at: "2026-01-01T00:00:00Z",
		tool: each.type === "agent.tool_use" ? "edit" : null,
		toolId: null,
		kind: each.type === "agent.tool_use" ? "write" : null,
		isError: false,
		tokens: 0,
		...each,
	}))
	return serving(events)
}

/** A server whose feed for the session sends these events once, then nothing new. */
const serving = (
	events: ReadonlyArray<{ readonly seq: number } & Readonly<Record<string, Schema.Json>>>,
) => {
	return HttpClient.make((request) => {
		const after = Number(new URL(request.url, "http://kira").searchParams.get("after") ?? "0")
		const body = events
			.flatMap((event) =>
				event.seq > after ? [`data: ${JSON.stringify({ _tag: "Event", event })}\n\n`] : [],
			)
			.join("")
		return Effect.succeed(
			HttpClientResponse.fromWeb(
				request,
				new Response(body, { headers: { "content-type": "text/event-stream" } }),
			),
		)
		// the page asks by path, as a browser does on its own origin
	}).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://kira")))
}

// The feed asks the server, which is not here: it fails, and the page stands without it.

/** The agent ids of the child components a view places: each composer and panel names itself. */
const childAgents = (view: unknown): ReadonlyArray<string> => {
	const found: Array<string> = []
	const seen = new Set<unknown>()
	const walk = (node: unknown): void => {
		if (node === null || typeof node !== "object" || seen.has(node)) {
			return
		}
		seen.add(node)
		if ("_tag" in node && node._tag === "Child" && "props" in node) {
			const props = node.props
			if (
				props !== null &&
				typeof props === "object" &&
				"agentId" in props &&
				typeof props.agentId === "string"
			) {
				found.push(props.agentId)
			}
		}
		for (const value of Object.values(node)) {
			walk(value)
		}
	}
	walk(view)
	return found
}

/** What the session's message field asks of the caret as it is drawn. */
const caretAsks = Effect.gen(function* () {
	const { host } = yield* TestHost.TestHost
	return host
		.mounts()
		.filter((m) => m.mount.name === "Composer.FocusDraft")
		.map((m) => m.mount.args)
})

describe("A session that could not be read", () => {
	it("says there is no such session, with a way to start one, and offers no field to write in", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text("There's no such session")).toExist()
			yield* page
				.expect(HtmlLocator.role("link", { name: "Start a new session" }))
				.toHaveAttribute("href", "/code")
			yield* page.expect(HtmlLocator.role("textbox")).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide([world().layer, serverOf(FetchHttpClient.layer)]),
			Effect.runPromise,
		)
	})

	it("while it is read, offers no field to write in: it may have ended, or be someone else's", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(CodeSessionPage, { id: "code_one" }), (s) => {
					s.resolve(ReadEnter, "steer")
						.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
						.expectMount(DialogFrame({}))
						.keepPending("detail")
						.loaded("projects", [])
						.loaded("bots", [])
						.loaded("named", [])
						.loaded("people", [])
						.expect(Locator.text("Loading the session…"))
						.toExist()
					// the scene draws no child: the composer is looked for among the children it was given
					assert.notInclude(childAgents(s.view), "code-composer:code_one")
				}),
			),
		)
	})

	it("says it could not be read, in its place, with a way to try again", () => {
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(CodeSessionPage, { id: "code_one" }), (s) => {
					s.resolve(ReadEnter, "steer")
						.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
						// while it is read, the page stands with its end dialog closed
						.expectMount(DialogFrame({}))
						.loadFailed("detail", new Refused({ tag: "Unavailable", message: "Not now." }))
						.loaded("projects", [])
						.loaded("bots", [])
						.loaded("named", [])
						.loaded("people", [])
						// in its place the page's own "couldn't load" (NotLoaded), never a wait on nothing
						.expect(HtmlLocator.role("heading", { name: "Session" }))
						.toHaveCount(1)
						.expect(Locator.text("Loading the session…"))
						.toBeAbsent()
						.expect(HtmlLocator.role("textbox"))
						.toBeAbsent()
				}),
			),
		)
	})
})

/** A session as the byline reads it: its life, why it ended, and whether it is queued. */
const of = (life: CodeLife, endedWhy: EndedWhy | null = null, waitsForSlot = false) => ({
	life,
	endedWhy,
	waitsForSlot,
})

describe("A hosted session's page", () => {
	it("says the agent is starting, shows what was asked, and names its model", async () => {
		const { layer } = hosted(BEA, false)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(HtmlLocator.role("heading", { name: "Fix the login bug" })).toExist()
			yield* page.expect(HtmlLocator.role("status", { name: "Starting the agent" })).toExist()
			yield* page.expect(HtmlLocator.role("article", { name: "Your prompt" })).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, serverOf(FetchHttpClient.layer)]),
			Effect.runPromise,
		)
	})

	it("tells its person it did not start in the words the page itself says", async () => {
		const { sql, layer } = hosted(BEA, true)
		const why = startFailedWords("refused", { tool: "Pi", machine: "its machine" })
		// the inbox holds only what waits on its person, so the words are read from the notice's rows
		assert.deepStrictEqual(toldTo(sql, BEA, "code_session"), [`Didn't start. ${why}`])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			// one function words it: the page and the notice say the same
			yield* page.expect(Locator.text(why)).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, serverOf(FetchHttpClient.layer)]),
			Effect.runPromise,
		)
	})

	it("names what it runs on in its header: its project, the repository and its own branch, and its model", async () => {
		const { layer } = hosted(BEA, false, "running", (board) => {
			const bea = person(BEA, Date.now())
			board.projects.create({ id: "p1", title: "Web", code: true }, bea, "p1")
			board.projects.edit("p1", "repo", null, "https://github.com/acme/web", bea, "p1r")
			board.code.edit("code_one", "project", null, "p1", bea, "e1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(HtmlLocator.role("link", { name: "Web" })).toExist()
			const where = HtmlLocator.role("link", {
				name: "acme/web · kira/code_one on GitHub",
			})
			yield* page.expect(where).toHaveAttribute("href", "https://github.com/acme/web")
			yield* page.expect(where).toHaveText("acme/web")
			// its repository is named once in its header
			yield* page.expect(HtmlLocator.role("link", { name: /acme\/web/u })).toHaveCount(1)
			yield* page.expect(Locator.text("Sonnet")).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, serverOf(Layer.succeed(HttpClient.HttpClient, silent))]),
			Effect.runPromise,
		)
	})

	it("names no repository or branch for a session whose project has none", async () => {
		const { layer } = hosted(BEA, false, "running")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(HtmlLocator.role("heading", { name: "Fix the login bug" })).toExist()
			yield* page.expect(HtmlLocator.role("link", { name: /Works in/u })).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, serverOf(Layer.succeed(HttpClient.HttpClient, silent))]),
			Effect.runPromise,
		)
	})

	it("says in the header that a session that ran in a terminal on a machine is over, not ready for its person", () => {
		const machine = `machine_${"a".repeat(32)}`
		const terminal = {
			life: { _tag: "Terminal", terminal: "t7", standing: "idle" } as const,
			endedWhy: null,
			waitsForSlot: false,
			agentOptions: null,
			context: null,
		}
		// an agent on a machine still says how its machine last said it stood
		assert.notStrictEqual(
			stateWord({ ...terminal, harness: "acp", machine }, false, false, false),
			"ended",
		)
		// one that ran in a terminal is over, whatever its machine last said, to its person and to others
		assert.strictEqual(
			stateWord({ ...terminal, harness: "codex", machine }, false, false, false),
			"ended",
		)
		assert.strictEqual(
			stateWord({ ...terminal, harness: "codex", machine }, true, false, false),
			"ended",
		)
	})

	it("says in the header that a session at rest for an hour is asleep, and working once its feed says so", () => {
		const idle = of({ _tag: "Idle", run: "r1" })
		assert.deepStrictEqual(
			[
				stateWord(idle, false, false, false, true),
				stateWord(idle, true, false, false, true),
				// a message woke it: its feed says its agent is at work
				stateWord(idle, false, true, false, true),
				// not an hour yet
				stateWord(idle, false, false, false, false),
				// before its turns are read, the server's word is that it rests, and for how long
				stateWord(idle, false, false, true, true),
			],
			[
				"ready for you, asleep",
				"idle, asleep",
				"working",
				"ready for you",
				"ready for you, asleep",
			],
		)
	})

	it("says how it stands in the list's own words, with what the page knows of its feed", () => {
		const idle = of({ _tag: "Idle", run: "r1" })
		const waiting = of({ _tag: "Waiting", run: "r1" })
		assert.deepStrictEqual(
			[
				// over: why, as the list says it
				stateWord(of({ _tag: "Ended", run: "r1" }, "failed"), false, false, true),
				stateWord(of({ _tag: "Ended", run: "r1" }, "finished"), false, false, false),
				stateWord(of({ _tag: "Closed", terminal: "t1" }), false, false, true),
				// not begun
				stateWord(of({ _tag: "Starting" }), false, true, true),
				stateWord(of({ _tag: "Starting" }, null, true), false, true, true),
				stateWord(of({ _tag: "NotStarted", why: "refused" }), false, false, true),
				// a start being tried again is work
				stateWord(of({ _tag: "NotStarted", why: "refused" }), false, true, true),
				// the feed says it is at work, whatever the server last heard
				stateWord(idle, false, true, false),
				// before its turns are read, the server's word; once read and quiet, it rests
				stateWord(waiting, false, false, true),
				stateWord(waiting, false, false, false),
				// someone else's waits on them, and rests for them
				stateWord(waiting, true, false, true),
				stateWord(idle, true, false, false),
				// on a machine: what its machine last said
				stateWord(of({ _tag: "Terminal", terminal: "t1", standing: null }), false, false, true),
				stateWord(of({ _tag: "Terminal", terminal: "t1", standing: "idle" }), false, false, true),
			],
			[
				"failed",
				"finished",
				"ended",
				"starting",
				"queued",
				"didn't start",
				"working",
				"working",
				"needs you",
				"ready for you",
				"waiting on its person",
				"idle",
				"terminal open",
				"ready for you",
			],
		)
	})

	it("says it waits for one of its person's running sessions to end, not that it is stuck", async () => {
		const { layer } = hosted(BEA, false, "none", (board) => {
			for (const id of ["code_x1", "code_x2", "code_x3"]) {
				board.code.host({ id, title: id, prompt: "Go" }, person(BEA, 2), `k${id}`)
				board.code.attach(id, `run_${id}`, person(BEA, 2), `a${id}`)
			}
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page
				.expect(HtmlLocator.role("status", { name: "Waiting for a slot" }))
				.toHaveText(/Waiting for one of your 3 running sessions to end/u)
			yield* page.expect(HtmlLocator.role("status", { name: "Starting the agent" })).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, serverOf(Layer.succeed(HttpClient.HttpClient, silent))]),
			Effect.runPromise,
		)
	})

	it("says it is reading one the server has heard from, not that it is starting, while its turns load", async () => {
		const { board, layer } = hosted(BEA, false, "running")
		board.code.stood("code_one", "working", Date.now())
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(HtmlLocator.role("status", { name: "Reading the session" })).toExist()
			yield* page.expect(HtmlLocator.role("status", { name: "Starting the agent" })).toBeAbsent()
			// who and how it stands; the model beside it says what runs, not the host's runtime
			yield* page.expect(Locator.text(", working")).toExist()
			yield* page.expect(Locator.text(", ready for you")).toBeAbsent()
			yield* page.expect(Locator.text(" via Pi, working")).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, serverOf(Layer.succeed(HttpClient.HttpClient, silent))]),
			Effect.runPromise,
		)
	})

	it("lets its person mark it looked over once it ended, and take that back; nobody else", async () => {
		const { board, layer } = hosted(BEA, false, "ended")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.click(HtmlLocator.role("button", { name: "Mark reviewed" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Undo" })).toExist()
			yield* page
				.expect(HtmlLocator.role("status", { name: "Ended" }))
				.toHaveText(/stays here\. Go on in a new session · Start a new sessionReviewedUndo$/u)
			assert.isTrue(board.code.get("code_one")?.reviewed)
			yield* page.click(HtmlLocator.role("button", { name: "Undo" }))
			yield* page.expect(HtmlLocator.role("button", { name: "Mark reviewed" })).toExist()
			assert.isFalse(board.code.get("code_one")?.reviewed)
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, serverOf(Layer.succeed(HttpClient.HttpClient, silent))]),
			Effect.runPromise,
		)
		const theirs = hosted(ADA, false, "ended")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(HtmlLocator.role("status", { name: "Ended" })).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Mark reviewed" })).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide([theirs.layer, serverOf(Layer.succeed(HttpClient.HttpClient, silent))]),
			Effect.runPromise,
		)
	})

	it("offers its owner a way to carry an ended session on, and nobody else; and links back from one that carries on", async () => {
		const carry = HtmlLocator.role("link", { name: "Go on in a new session" })
		for (const owner of [BEA, ADA]) {
			const { layer } = hosted(owner, false, "ended")
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Page, {})
				yield* page.expect(HtmlLocator.role("status", { name: "Ended" })).toExist()
				if (owner === BEA) {
					yield* page.expect(carry).toHaveAttribute("href", "/code/after/code_one")
				} else {
					yield* page.expect(carry).toBeAbsent()
				}
				yield* page.expect(HtmlLocator.role("link", { name: /^Goes on from/u })).toBeAbsent()
			}).pipe(
				Effect.scoped,
				Effect.provide([layer, serverOf(Layer.succeed(HttpClient.HttpClient, silent))]),
				Effect.runPromise,
			)
		}
		// one still going is not carried on; one that carries another on says which
		const { layer } = world(
			(board) => {
				board.code.host(
					{
						id: "code_one",
						title: "Fix the login bug",
						// as one begun before kira kept which session it goes on from
						prompt:
							'Fix the login bug\n\n---\nThis carries on from an earlier session, "Fix the login bug" (code_zero), which failed before it finished.\nIt had no repository, so nothing of its work was kept: begin again from what is asked above.',
						model: "sonnet",
					},
					person(BEA, Date.now()),
					"s1",
				)
				board.code.attach("code_one", "cf_1", person(BEA, Date.now()), "a1")
			},
			["sonnet"],
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page
				.expect(HtmlLocator.role("link", { name: "Goes on from Fix the login bug" }))
				.toHaveAttribute("href", "/code/code_zero")
			// its prompt is what its person asked: not the lines kira told it of the earlier one
			yield* page.expect(Locator.text("Fix the login bug")).toExist()
			yield* page.expect(Locator.text("This carries on from an earlier session")).toBeAbsent()
			yield* page.expect(carry).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, serverOf(Layer.succeed(HttpClient.HttpClient, silent))]),
			Effect.runPromise,
		)
	})

	describe("where a session started from", () => {
		const startedFrom = (
			base: { kind: "branch"; name: string } | { kind: "pull"; number: number } | undefined,
		) =>
			world(
				(board) => {
					board.projects.create({ id: "p1", title: "Web", code: true }, person(BEA, 2), "k1")
					board.projects.edit(
						"p1",
						"repo",
						null,
						"https://github.com/acme/web",
						person(BEA, 3),
						"k2",
					)
					board.pullRequests.seen(
						{
							repo: "acme/web",
							number: 8,
							title: "Fix it",
							url: "https://github.com/acme/web/pull/8",
							state: "open",
							body: "",
							branch: "fix/8",
							fork: true,
						},
						5,
					)
					board.code.host(
						{
							id: "code_one",
							title: "Fix the login bug",
							prompt: "Fix the login bug",
							model: "sonnet",
							project: "p1",
							...(base === undefined ? {} : { base }),
						},
						person(BEA, Date.now()),
						"s1",
					)
					board.code.attach("code_one", "cf_1", person(BEA, Date.now()), "a1")
				},
				["sonnet"],
			)
		const chip = HtmlLocator.role("note", { name: /^Started from/u })
		const looks = (made: ReturnType<typeof startedFrom>) =>
			Effect.provide([made.layer, serverOf(Layer.succeed(HttpClient.HttpClient, silent))])
		it("is not said when it is its project's own base", async () => {
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Page, {})
				yield* page.expect(chip).toBeAbsent()
			}).pipe(Effect.scoped, looks(startedFrom(undefined)), Effect.runPromise)
		})
		it("is a branch's name", async () => {
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Page, {})
				yield* page.expect(chip).toHaveText("From release/2")
			}).pipe(
				Effect.scoped,
				looks(startedFrom({ kind: "branch", name: "release/2" })),
				Effect.runPromise,
			)
		})
		it("says a fork's pull request is someone else's code", async () => {
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Page, {})
				yield* page.expect(chip).toHaveText("From pull request #8 (fix/8, from a fork)")
				yield* page.expect(chip).toHaveAttribute("title", /Someone else's code/u)
			}).pipe(Effect.scoped, looks(startedFrom({ kind: "pull", number: 8 })), Effect.runPromise)
		})
	})

	it("offers no box to type in once it has ended, and a way to go on instead", async () => {
		const { layer } = hosted(BEA, false, "ended")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(HtmlLocator.role("status", { name: "Reading the session" })).toExist()
			yield* page
				.expect(HtmlLocator.role("status", { name: "Ended" }))
				.toHaveText(/This session finished\. What it said and changed stays here\./u)
			yield* page
				.expect(HtmlLocator.role("link", { name: "Start a new session" }))
				.toHaveAttribute("href", "/code")
			yield* page.expect(HtmlLocator.role("combobox", { name: "Message the agent" })).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, serverOf(Layer.succeed(HttpClient.HttpClient, silent))]),
			Effect.runPromise,
		)
	})

	it("says a start that failed, and offers its owner another try", async () => {
		const { layer } = hosted(BEA, true)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(HtmlLocator.role("button", { name: "Try again" })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Try again" }))
			// asked again, it is being tried again
			yield* page.expect(HtmlLocator.role("status", { name: "Trying again" })).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, serverOf(FetchHttpClient.layer)]),
			Effect.runPromise,
		)
	})

	it("links to the issue it works on, by its key", async () => {
		const { layer } = world(
			(board) => {
				board.issues.file({ id: "i1", title: "Login fails" }, person(BEA, 2), "i1")
				board.code.host(
					{ id: "code_one", title: "Fix it", prompt: "Fix it", model: "sonnet", issue: "i1" },
					person(BEA, Date.now()),
					"s1",
				)
			},
			["sonnet"],
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page
				.expect(HtmlLocator.role("link", { name: "Works on KIR-1 Login fails" }))
				.toHaveAttribute("href", "/issue/KIR-1/login-fails")
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, serverOf(FetchHttpClient.layer)]),
			Effect.runPromise,
		)
	})

	it("says in its header that it asks first, and only when it does", async () => {
		const chip = Locator.text(ASKS_CHIP)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(HtmlLocator.role("heading", { name: "Fix it" })).toExist()
			yield* page.expect(chip).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide([asking("commands_and_files"), serverOf(FetchHttpClient.layer)]),
			Effect.runPromise,
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(HtmlLocator.role("heading", { name: "Fix it" })).toExist()
			yield* page.expect(chip).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide([asking("never"), serverOf(FetchHttpClient.layer)]),
			Effect.runPromise,
		)
	})

	it("lets its owner alone move it to another model, and says when that holds", async () => {
		const asked = Deferred.makeUnsafe<string>()
		const http = HttpClient.make((request) =>
			request.url.endsWith("/models")
				? Effect.succeed(
						HttpClientResponse.fromWeb(
							request,
							Response.json({ models: ["gpt-6.2-sol", "gpt-6"] }),
						),
					)
				: request.url.endsWith("/model") && request.body._tag === "Uint8Array"
					? Deferred.succeed(asked, new TextDecoder().decode(request.body.body)).pipe(
							Effect.as(HttpClientResponse.fromWeb(request, Response.json({}))),
						)
					: Effect.never,
		).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://kira")))
		const over = (next: string | null, owner = BEA) =>
			Effect.provide([
				world(
					(board) => {
						board.code.host(
							{ id: "code_one", title: "Fix it", prompt: "Fix it", model: "gpt-6" },
							person(owner, Date.now()),
							"s1",
						)
						board.code.attach("code_one", "cf_1", person(owner, Date.now()), "s2")
						board.code.modelNext("code_one", next)
					},
					["gpt-6"],
				).layer,
				Layer.provideMerge(
					Layer.fresh(
						Layer.merge(
							MoveModel.layer,
							SessionModels.layer.pipe(
								Layer.provide(CodeClient.layer),
								Layer.provide(Layer.succeed(HttpClient.HttpClient, http)),
							),
						),
					),
					serverOf(Layer.succeed(HttpClient.HttpClient, http)),
				),
			])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.click(HtmlLocator.role("button", { name: "GPT-6" }))
			yield* page.click(HtmlLocator.role("menuitemradio", { name: "GPT-6.2 Sol" }))
			assert.strictEqual(yield* Deferred.await(asked), '{"model":"gpt-6.2-sol"}')
		}).pipe(Effect.scoped, over(null), Effect.runPromise)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page
				.expect(HtmlLocator.role("button", { name: "GPT-6.2 Sol, after this turn" }))
				.toExist()
		}).pipe(Effect.scoped, over("gpt-6.2-sol"), Effect.runPromise)
		// a teammate reads it, and is offered nothing to change
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(HtmlLocator.role("heading", { name: "Fix it" })).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "GPT-6" })).toBeAbsent()
		}).pipe(Effect.scoped, over(null, "ada@example.com"), Effect.runPromise)
	})

	it("lets its owner alone have the conversation compacted, from how full its context is", async () => {
		const http = HttpClient.make((request) =>
			request.url.endsWith("/compact")
				? Effect.succeed(
						HttpClientResponse.fromWeb(
							request,
							Response.json({ error: "There is nothing to compact yet." }, { status: 409 }),
						),
					)
				: Effect.never,
		).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://kira")))
		const over = (owner = BEA) =>
			Effect.provide([
				world(
					(board) => {
						board.code.host(
							{ id: "code_one", title: "Fix it", prompt: "Fix it", model: "sonnet" },
							person(owner, Date.now()),
							"s1",
						)
						board.code.attach("code_one", "cf_1", person(owner, Date.now()), "s2")
						board.code.stood("code_one", "idle", Date.now())
						board.costs.fills("code_one", { used: 170_000, size: 200_000 })
					},
					["sonnet"],
				).layer,
				Layer.provideMerge(
					Layer.fresh(CompactSession.layer),
					serverOf(Layer.succeed(HttpClient.HttpClient, http)),
				),
			])
		const meter = HtmlLocator.role("button", { name: /^Context: 85% used/u })
		const compact = HtmlLocator.role("button", { name: "Compact the conversation" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.click(meter)
			yield* page.click(compact)
			yield* page.expect(Locator.text("There is nothing to compact yet.")).toExist()
		}).pipe(Effect.scoped, over(), Effect.runPromise)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.click(meter)
			yield* page.expect(compact).toBeAbsent()
		}).pipe(Effect.scoped, over("ada@example.com"), Effect.runPromise)
		// while its agent works there is nothing to press
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ContextMeter, { used: 85, size: 100, compact: "waits" })
			yield* page.click(meter)
			yield* page.expect(compact).toBeDisabled()
		}).pipe(Effect.scoped, over(), Effect.runPromise)
	})

	it("lets its owner alone say how much it may do by itself, and says when that holds", async () => {
		const asked = Deferred.makeUnsafe<string>()
		const http = HttpClient.make((request) =>
			request.url.endsWith("/leeway") && request.body._tag === "Uint8Array"
				? Deferred.succeed(asked, new TextDecoder().decode(request.body.body)).pipe(
						Effect.as(HttpClientResponse.fromWeb(request, Response.json({}))),
					)
				: Effect.never,
		).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://kira")))
		const over = (next: "plans_first" | null, owner = BEA) =>
			Effect.provide([
				world(
					(board) => {
						board.code.host(
							{ id: "code_one", title: "Fix it", prompt: "Fix it", model: "sonnet" },
							person(owner, Date.now()),
							"s1",
						)
						board.code.attach("code_one", "cf_1", person(owner, Date.now()), "s2")
						board.code.moveNext("code_one", next)
					},
					["sonnet"],
				).layer,
				// the world has the app's own, on its own server: this one asks the server above
				Layer.provideMerge(
					Layer.fresh(MoveLeeway.layer),
					serverOf(Layer.succeed(HttpClient.HttpClient, http)),
				),
			])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.click(HtmlLocator.role("button", { name: "Do the work" }))
			yield* page.expect(HtmlLocator.role("menuitemradio", { name: /Only answer/u })).toBeAbsent()
			yield* page.click(HtmlLocator.role("menuitemradio", { name: /Plan first/u }))
			assert.strictEqual(yield* Deferred.await(asked), '{"to":"plans_first"}')
		}).pipe(Effect.scoped, over(null), Effect.runPromise)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page
				.expect(HtmlLocator.role("button", { name: "Plan first, after this turn" }))
				.toExist()
		}).pipe(Effect.scoped, over("plans_first"), Effect.runPromise)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(HtmlLocator.role("heading", { name: "Fix it" })).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Do the work" })).toBeAbsent()
		}).pipe(Effect.scoped, over(null, ADA), Effect.runPromise)
	})

	it("holds to the last of two quick picks, sent one after the other", async () => {
		const sent: Array<string> = []
		const answered = Deferred.makeUnsafe<void>()
		const http = HttpClient.make((request) => {
			if (!request.url.endsWith("/leeway") || request.body._tag !== "Uint8Array") {
				return Effect.never
			}
			sent.push(new TextDecoder().decode(request.body.body))
			return Effect.as(
				Deferred.await(answered),
				HttpClientResponse.fromWeb(request, Response.json({})),
			)
		}).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://kira")))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.click(HtmlLocator.role("button", { name: "Do the work" }))
			yield* page.click(HtmlLocator.role("menuitemradio", { name: /Plan first/u }))
			// the first is not answered yet, and what it was before is picked again
			yield* page.click(HtmlLocator.role("button", { name: /^Plan first/u }))
			yield* page.click(HtmlLocator.role("menuitemradio", { name: /Do the work/u }))
			yield* page.expect(HtmlLocator.role("button", { name: /^Do the work/u })).toExist()
			assert.deepStrictEqual(sent, ['{"to":"plans_first"}'])
			yield* Deferred.succeed(answered, undefined)
			yield* TestHost.settle
			assert.deepStrictEqual(sent, ['{"to":"plans_first"}', '{"to":"works"}'])
		}).pipe(
			Effect.scoped,
			Effect.provide([
				world(
					(board) => {
						board.code.host(
							{ id: "code_one", title: "Fix it", prompt: "Fix it", model: "sonnet" },
							person(BEA, Date.now()),
							"s1",
						)
						board.code.attach("code_one", "cf_1", person(BEA, Date.now()), "s2")
					},
					["sonnet"],
				).layer,
				Layer.provideMerge(
					Layer.fresh(MoveLeeway.layer),
					serverOf(Layer.succeed(HttpClient.HttpClient, http)),
				),
			]),
			Effect.runPromise,
		)
	})

	describe("an agent on its owner's machine", () => {
		const MINI = `machine_${"a".repeat(32)}`
		const asked: Array<string> = []
		const http = HttpClient.make((request) => {
			const { body } = request
			return /\/(mode|option)$/u.test(request.url) && body._tag === "Uint8Array"
				? Effect.sync(() => {
						asked.push(new TextDecoder().decode(body.body))
						return HttpClientResponse.fromWeb(request, Response.json({}))
					})
				: Effect.never
		}).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://kira")))
		const over = (
			options: AgentOptions | null,
			up = true,
			start: "starting" | "failed" | "running" = "running",
			more: (board: Board) => void = () => undefined,
		) =>
			Effect.provide([
				world(
					(board) => {
						board.machines.connect({ id: MINI, name: "Studio" }, person(BEA, 1))
						board.machines.saidAcp(MINI, true)
						board.code.start(
							{
								id: "code_one",
								title: "Fix it",
								machine: MINI,
								harness: "acp",
								agent: "helper",
								agentName: "Helper",
								prompt: "Fix it",
							},
							person(BEA, 2),
							"s1",
						)
						if (start === "failed") {
							board.code.told("code_one", "ended", person(BEA, 3), 3, "other")
						} else if (start === "running") {
							board.code.placed("code_one", "acp", person(BEA, 3), "s2")
							board.code.told("code_one", "idle", person(BEA, 4), 4)
						}
						if (options !== null) {
							board.code.offers("code_one", options, person(BEA, 5))
							board.costs.fills("code_one", { used: 170_000, size: 200_000 })
						}
						more(board)
					},
					[],
					undefined,
					null,
					up ? [MINI] : [],
				).layer,
				Layer.provideMerge(
					Layer.fresh(Layer.merge(PickAgentMode.layer, PickAgentOption.layer)),
					serverOf(Layer.succeed(HttpClient.HttpClient, http)),
				),
			])
		for (const online of [true, false]) {
			it(`explains a failed start without offering a retry while the machine is ${online ? "online" : "offline"}`, async () => {
				await Effect.gen(function* () {
					const page = yield* HtmlPlay.make(Page, {})
					yield* page
						.expect(Locator.text("This session didn't start. Start a new session."))
						.toExist()
					yield* page.expect(HtmlLocator.role("button", { name: "Try again" })).toBeAbsent()
					yield* page
						.expect(Locator.text("Helper could not start on Studio.", { exact: false }))
						.toExist()
					yield* page.expect(Locator.text("Studio is offline.", { exact: false })).toBeAbsent()
				}).pipe(Effect.scoped, over(null, online, "failed"), Effect.runPromise)
			})
		}

		const options: AgentOptions = {
			modes: {
				current: "edit",
				offered: [
					{ id: "edit", name: "Accept edits" },
					{ id: "plan", name: "Plan mode", description: "Reads and proposes" },
				],
			},
			options: [
				{
					id: "model",
					name: "Model",
					kind: "model",
					current: "small",
					choices: [
						{ id: "small", name: "Small 5" },
						{ id: "large", name: "Large 5" },
					],
				},
				{
					id: "reasoning",
					name: "Reasoning effort",
					kind: "effort",
					current: "low",
					choices: [
						{ id: "low", name: "Low" },
						{ id: "high", name: "High" },
					],
				},
			],
			commands: [
				{ name: "compact", description: "Shorten the conversation so far" },
				{ name: "team:review", description: "Review the changes", hint: "[what to look at]" },
			],
		}
		const older = Locator.text(OLDER_CONNECTOR("Studio"))

		it("offers the commands its agent takes, found by any part of their name, and writes the one picked", async () => {
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Page, {})
				const box = HtmlLocator.role("combobox", { name: "Message the agent" })
				yield* page.type(box, "/")
				yield* page.expect(Locator.text("The agent's own")).toExist()
				yield* page.expect(HtmlLocator.role("option", { name: /\/compact/u })).toExist()
				yield* page.type(box, "/rev")
				yield* page.expect(HtmlLocator.role("option", { name: /\/compact/u })).toBeAbsent()
				yield* page
					.expect(HtmlLocator.role("option", { name: /\/team:review.*what to look at/u }))
					.toExist()
				yield* page.keydown(box, "Enter")
				yield* page.expect(box).toHaveValue("/team:review ")
			}).pipe(Effect.scoped, over(options), Effect.runPromise)
		})

		it("opens pull request comments even when there is no local diff", async () => {
			const reviewed = (board: Board) => {
				inProject(null)(board)
				const pull = { repo: "acme/web", number: 7, url: "https://github.com/acme/web/pull/7" }
				board.pullRequests.seen(
					{ ...pull, title: "Go", state: "open", body: "", branch: "kira/code_one" },
					6,
				)
				board.pullComments.heard(
					{
						...pull,
						id: "comment:1",
						writer: "member",
						author: "grace",
						body: "Change the endpoint",
						verdict: null,
						path: null,
						line: null,
						did: "written",
					},
					7,
				)
			}
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Page, {})
				yield* page.click(HtmlLocator.role("button", { name: "Changes" }))
				yield* page.expect(Locator.text("Change the endpoint")).toExist()
			}).pipe(Effect.scoped, over(null, false, "running", reviewed), Effect.runPromise)
		})

		it("offers the project's saved prompts alongside the agent's commands", async () => {
			const project = (board: Board) => {
				const who = person(BEA, 6)
				board.projects.create({ id: "p1", title: "Launch", code: true }, who, "p1")
				const prompts = promptsText([{ name: "Tidy up", text: "Remove what is unused." }])
				board.projects.edit("p1", "prompts", null, prompts, who, "p2")
				board.code.edit("code_one", "project", null, "p1", who, "e1")
			}
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Page, {})
				const box = HtmlLocator.role("combobox", { name: "Message the agent" })
				yield* page.type(box, "/")
				yield* page.expect(HtmlLocator.role("option", { name: /\/compact/u })).toExist()
				yield* page.expect(HtmlLocator.role("option", { name: /Tidy up/u })).toExist()
				yield* page.type(box, "/ti")
				yield* page.keydown(box, "Enter")
				yield* page.expect(box).toHaveValue("Remove what is unused.")
			}).pipe(Effect.scoped, over(options, true, "running", project), Effect.runPromise)
		})

		it("offers its own ways by its own names, and says how full its context is", async () => {
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Page, {})
				yield* page.click(HtmlLocator.role("button", { name: "Accept edits" }))
				yield* page.click(HtmlLocator.role("menuitemradio", { name: /Plan mode/u }))
				yield* page.expect(older).toBeAbsent()
				yield* Effect.promise(() =>
					vi.waitFor(() => assert.deepStrictEqual(asked, ['{"mode":"plan"}'])),
				)
				// how full its context is, by its numbers; and what that means once it is nearly full
				const meter = HtmlLocator.role("button", {
					name: "Context: 85% used, 170K of 200K tokens",
				})
				yield* page.click(meter)
				yield* page.expect(meter).toExist()
				yield* page
					.expect(
						Locator.text(
							"It is nearly full. Soon the agent will leave out or shorten the oldest messages.",
						),
					)
					.toExist()
			}).pipe(Effect.scoped, over(options), Effect.runPromise)
		})

		it("offers its models and how hard it thinks, by its own names, from one button", async () => {
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Page, {})
				yield* page.click(HtmlLocator.role("button", { name: "Small 5 · Low" }))
				yield* page.expect(HtmlLocator.role("menuitemradio", { name: "Large 5" })).toExist()
				yield* page.click(HtmlLocator.role("menuitemradio", { name: "High" }))
				yield* Effect.promise(() =>
					vi.waitFor(() =>
						assert.strictEqual(asked.at(-1), '{"option":"reasoning","value":"high"}'),
					),
				)
			}).pipe(Effect.scoped, over(options), Effect.runPromise)
		})

		it("says how it works while its machine is away, with nothing to pick", async () => {
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Page, {})
				yield* page.expect(HtmlLocator.role("button", { name: "Accept edits" })).toBeDisabled()
			}).pipe(Effect.scoped, over(options, false), Effect.runPromise)
		})

		it("says how to update a connector that cannot say how it works", async () => {
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Page, {})
				yield* page.expect(older).toExist()
				// nothing said how full it is: no ring, and no number made up
				yield* page.expect(HtmlLocator.role("button", { name: /^Context/u })).toBeAbsent()
			}).pipe(Effect.scoped, over(null), Effect.runPromise)
		})

		it("with nothing to choose is no old connector", async () => {
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Page, {})
				yield* page.expect(HtmlLocator.role("heading", { name: "Fix it" })).toExist()
				yield* page.expect(older).toBeAbsent()
			}).pipe(Effect.scoped, over({ modes: null, options: [], commands: [] }), Effect.runPromise)
		})

		it("still starting has not had the time to say, so its connector is not called old", async () => {
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Page, {})
				yield* page.expect(HtmlLocator.role("heading", { name: "Fix it" })).toExist()
				yield* page.expect(older).toBeAbsent()
			}).pipe(Effect.scoped, over(null, true, "starting"), Effect.runPromise)
		})
	})

	// CODE-33: a question about the code says so in its header, and shows no landing; one that plans says Planning
	it("says in its header that it only answers, or that it plans first, and only when it does", async () => {
		const modeLayer = (extra: { readonly askOnly?: true; readonly planFirst?: true }) =>
			world(
				(board) =>
					void board.code.host(
						{ id: "code_one", title: "Fix it", prompt: "Fix it", model: "sonnet", ...extra },
						person(BEA, Date.now()),
						"s1",
					),
				["sonnet"],
			).layer
		const seen = (layer: ReturnType<typeof modeLayer>, ask: boolean, plan: boolean) =>
			Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Page, {})
				yield* page.expect(HtmlLocator.role("heading", { name: "Fix it" })).toExist()
				yield* ask
					? page.expect(Locator.text("Ask")).toExist()
					: page.expect(Locator.text("Ask")).toBeAbsent()
				yield* plan
					? page.expect(Locator.text("Planning")).toExist()
					: page.expect(Locator.text("Planning")).toBeAbsent()
			}).pipe(
				Effect.scoped,
				Effect.provide([layer, serverOf(FetchHttpClient.layer)]),
				Effect.runPromise,
			)
		await seen(modeLayer({ askOnly: true }), true, false)
		await seen(modeLayer({ planFirst: true }), false, true)
		await seen(modeLayer({}), false, false)
	})

	const turn = { turn: 1, micros: 420_000, unpriced: 0, at: 1 }
	const stories: ReadonlyArray<
		readonly ["working" | "idle", ReadonlyArray<TurnCost>, string | null]
	> = [
		["idle", [turn], "Cost $0.42"],
		["idle", [{ ...turn, unpriced: 1 }], "Cost at least $0.42"],
		["idle", [{ ...turn, micros: null, unpriced: 1 }], "Cost not known"],
		["working", [], null],
		// at work again, what its turns before cost still stands
		["working", [turn], "Cost $0.42"],
	]
	// a page each: five of them take longer than one test may
	for (const [standing, turns, says] of stories) {
		it(`says what it cost so far, ${standing}: ${says ?? "nothing before a turn ends"}`, async () => {
			const { layer } = hosted(BEA, false, "running", (board) => {
				board.code.stood("code_one", standing, Date.now())
				board.costs.keep("code_one", turns)
			})
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Page, {})
				yield* page.expect(HtmlLocator.role("heading", { name: "Fix the login bug" })).toExist()
				yield* says === null
					? page.expect(Locator.text("Cost ", { exact: false })).toBeAbsent()
					: says === "Cost not known"
						? // no amount to read: its chip's name says so, and the chip only what it is for
							page
								.expect(HtmlLocator.role("button", { name: "Cost not known · Set a limit" }))
								.toHaveText("Set a limit")
						: page.expect(Locator.text(says, { exact: false })).toExist()
			}).pipe(
				Effect.scoped,
				Effect.provide([layer, serverOf(Layer.succeed(HttpClient.HttpClient, silent))]),
				Effect.runPromise,
			)
		})
	}

	it("says what it cost to everyone who can open it, not only its own person", async () => {
		const { layer } = hosted(ADA, false, "running", (board) => {
			board.code.stood("code_one", "idle", Date.now())
			board.costs.keep("code_one", [{ turn: 1, micros: 420_000, unpriced: 0, at: 1 }])
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(HtmlLocator.role("heading", { name: "Fix the login bug" })).toExist()
			yield* page.expect(Locator.text("Cost $0.42")).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, serverOf(Layer.succeed(HttpClient.HttpClient, silent))]),
			Effect.runPromise,
		)
	})

	// SEEN at 390 wide: four ragged lines, the facts right-aligned under the title and End session
	// alone on a line. One header serves both widths (a phone's two lines are its styles): its title
	// and End session first, then the facts in one order: whose and how it stands, the model, that
	// it asks first. Scenes draw no layout, so End session is found by its role, at either width.
	it("says its title and End session first, then its facts in one order", async () => {
		const { layer } = world(
			(board) => {
				board.code.host(
					{
						id: "code_one",
						title: "Fix it",
						prompt: "Fix it",
						model: "sonnet",
						asks: "commands_and_files",
					},
					person(BEA, Date.now()),
					"s1",
				)
				board.code.attach("code_one", "cf_1", person(BEA, 3), "a1")
			},
			["sonnet"],
		)
		// the page's header, not the closed End dialog's
		const header = Locator.and(
			Locator.tag("header"),
			Locator.not(Locator.inside(Locator.attr("role", "dialog"), Locator.tag("header"))),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page
				.expect(header)
				.toHaveText(/^Fix it\s*End session\s*Bea, [^]*Sonnet[^]*Asks first/u)
			yield* page
				.expect(Locator.inside(header, HtmlLocator.role("button", { name: "End session" })))
				.toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, serverOf(FetchHttpClient.layer)]),
			Effect.runPromise,
		)
	})

	it("offers someone else's failed session no try, and no way to message it", async () => {
		const { layer } = hosted(ADA, true)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(HtmlLocator.role("heading", { name: "Fix the login bug" })).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Try again" })).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, serverOf(FetchHttpClient.layer)]),
			Effect.runPromise,
		)
	})

	it("marks a session told words from outside, and only such a session", () => {
		const board = makeBoard(memory())
		board.people.join(BEA, "Bea", person(BEA, 1))
		board.code.host(
			{ id: "code_one", title: "Fix the login bug", prompt: "Fix the login bug", model: "sonnet" },
			person(BEA, 2),
			"s1",
		)
		const session = board.code.get("code_one")
		if (session === undefined) {
			throw new Error("The session was not made.")
		}
		const mark = HtmlLocator.label(`From outside. ${SESSION_OUTSIDE_TITLE}`)
		for (const [outside, shown] of [
			[["created"], true],
			[[], false],
		] as const) {
			Effect.runSync(
				Effect.scoped(
					Effect.map(HtmlScene.make(CodeSessionPage, { id: "code_one" }), (s) => {
						const page = s
							.resolve(ReadEnter, "steer")
							.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
							.loaded("detail", {
								session,
								history: [],
								asked: null,
								discussed: [],
								issue: null,
								pullRequests: [],
								work: null,
								shown: null,
								waitsForSlot: false,
								agentOptions: null,
								context: null,
								cost: { _tag: "NotKnown" },
								outside,
								wentOnFrom: null,
								wentOnIn: null,
							})
							.loaded("projects", [])
							.loaded("bots", [])
							.loaded("named", [])
							.loaded("people", [])
							.keepPending("feed")
							.keepPending("work")
							.expectMount(DialogFrame({}))
							.expect(mark)
						void (shown ? page.toHaveText("from outside") : page.toBeAbsent())
					}),
				),
			)
		}
	})

	it("lets its owner end a running session, after saying in a dialog what is lost", () => {
		const board = makeBoard(memory())
		board.people.join(BEA, "Bea", person(BEA, 1))
		board.code.host(
			{ id: "code_one", title: "Fix the login bug", prompt: "Fix the login bug", model: "sonnet" },
			person(BEA, 2),
			"s1",
		)
		board.code.attach("code_one", "cf_1", person(BEA, 3), "a1")
		const session = board.code.get("code_one")
		if (session === undefined) {
			throw new Error("The session was not made.")
		}
		const dialog = HtmlLocator.role("dialog", { name: "End this session?" })
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(CodeSessionPage, { id: "code_one" }), (s) => {
					s.resolve(ReadEnter, "steer")
						.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
						.loaded("detail", {
							session,
							history: [],
							asked: null,
							discussed: [],
							issue: null,
							pullRequests: [],
							work: null,
							shown: null,
							waitsForSlot: false,
							agentOptions: null,
							context: null,
							cost: { _tag: "NotKnown" },
							outside: [],
							wentOnFrom: null,
							wentOnIn: null,
						})
						.loaded("projects", [])
						.loaded("bots", [])
						.loaded("named", [])
						.loaded("people", [])
						.keepPending("feed")
						.keepPending("work")
						.keepPending("waiting")
						.keepPending("forkable")
						.keepPending("models")
						.expectMount(DialogFrame({}))
						.click(HtmlLocator.role("button", { name: "End session" }))
						.expect(dialog)
						.toHaveText(/thrown away with anything not pushed\. .*can't be undone/u)
						// cancelled, nothing is asked; confirmed, the end is
						.click(HtmlLocator.role("button", { name: "Cancel" }))
						.expectNone()
						.click(HtmlLocator.role("button", { name: "End session" }))
						.click(HtmlLocator.role("button", { name: "End for good" }))
						.expectExact(EndCode.make({ id: "code_one" }).pipe(ended))
						.resolve(EndCode, undefined)
				}),
			),
		)
	})

	// SEEN: "ben" in its header and its box, beside "Ben" on its ask
	it("names someone else's session's person as every screen does", () => {
		const BEN = "ben@example.com"
		const board = makeBoard(memory())
		board.people.join(BEA, "Bea", person(BEA, 1))
		board.people.invite(BEN, person(BEA, 2))
		board.code.host(
			{ id: "code_one", title: "Fix the login bug", prompt: "Fix the login bug", model: "sonnet" },
			person(BEN, 3),
			"s1",
		)
		const session = board.code.get("code_one")
		if (session === undefined) {
			throw new Error("The session was not made.")
		}
		const people = [
			{
				email: BEA,
				name: "Bea",
				state: "active",
				joinedAt: 1,
				invitedBy: null,
				invitedAt: null,
				role: "member" as const,
				owner: false,
			},
			{
				email: BEN,
				name: "Ben",
				state: "active",
				joinedAt: 2,
				invitedBy: BEA,
				invitedAt: 2,
				role: "member" as const,
				owner: false,
			},
		] as const
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(CodeSessionPage, { id: "code_one" }), (s) => {
					s.resolve(ReadEnter, "steer")
						.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
						.loaded("detail", {
							session,
							history: [],
							asked: null,
							discussed: [],
							issue: null,
							pullRequests: [],
							work: null,
							shown: null,
							waitsForSlot: false,
							agentOptions: null,
							context: null,
							cost: { _tag: "NotKnown" },
							outside: [],
							wentOnFrom: null,
							wentOnIn: null,
						})
						.loaded("projects", [])
						.loaded("bots", [])
						.loaded("named", [])
						.loaded("people", people)
						.keepPending("feed")
						.keepPending("work")
						.expectMount(DialogFrame({}))
						.expect(HtmlLocator.role("banner"))
						.toHaveText(/Ben, starting/u)
				}),
			),
		)
	})

	it("shows its newest pull request beside it, a link out with how it stands", () => {
		const board = makeBoard(memory())
		board.people.join(BEA, "Bea", person(BEA, 1))
		board.code.host(
			{ id: "code_one", title: "Fix the login bug", prompt: "Fix the login bug", model: "sonnet" },
			person(BEA, 2),
			"s1",
		)
		const session = board.code.get("code_one")
		if (session === undefined) {
			throw new Error("The session was not made.")
		}
		const chip = HtmlLocator.role("link", {
			name: "Pull request #7, open, checks failing, on GitHub",
		})
		Effect.runSync(
			Effect.scoped(
				Effect.map(HtmlScene.make(CodeSessionPage, { id: "code_one" }), (s) => {
					s.resolve(ReadEnter, "steer")
						.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
						.loaded("detail", {
							session,
							history: [],
							asked: null,
							discussed: [],
							issue: null,
							work: null,
							shown: null,
							pullRequests: [
								{
									id: "acme/web#7",
									repo: "acme/web",
									number: 7,
									title: "Make login work",
									url: "https://github.com/acme/web/pull/7",
									state: "open",
									session: "code_one",
									checks: {
										state: "failing",
										runs: [{ name: "lint", state: "failed", url: null }],
									},
									outside: true,
								},
							],
							waitsForSlot: false,
							agentOptions: null,
							context: null,
							cost: { _tag: "NotKnown" },
							outside: [],
							wentOnFrom: null,
							wentOnIn: null,
						})
						.loaded("projects", [])
						.loaded("bots", [])
						.loaded("named", [])
						.loaded("people", [])
						.keepPending("feed")
						.keepPending("work")
						.expectMount(DialogFrame({}))
						.expect(chip)
						.toHaveAttribute("href", "https://github.com/acme/web/pull/7")
						.expect(chip)
						.toHaveText("#7 open, checks failing")
				}),
			),
		)
	})

	it("offers no end to someone else's session, to one still starting, or to one that has ended", async () => {
		const end = HtmlLocator.role("button", { name: "End session" })
		for (const [owner, run] of [
			[ADA, "running"],
			[BEA, "none"],
			[BEA, "ended"],
		] as const) {
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Page, {})
				yield* page.expect(HtmlLocator.role("heading", { name: "Fix the login bug" })).toExist()
				yield* page.expect(end).toBeAbsent()
				// nor does its field take the caret: it is not theirs to write in, or not yet
				assert.notDeepInclude(yield* caretAsks, { focus: true, fine: true })
				// one that has ended says why where it says how it stands
				if (run === "ended") {
					yield* page.expect(Locator.text("finished")).toExist()
					yield* page.expect(Locator.text("ready for you")).toBeAbsent()
				}
			}).pipe(
				Effect.scoped,
				Effect.provide([hosted(owner, false, run).layer, serverOf(FetchHttpClient.layer)]),
				Effect.runPromise,
			)
		}
	}, 30_000)

	it("says when something a bot said to it was not sent, and never what", async () => {
		const { board, layer } = hosted(ADA, false, "running")
		board.code.say(
			"code_one",
			{ id: "say_1", text: "the secret plan" },
			person(ADA, Date.now()),
			"k",
		)
		board.code.dropped("say_1", person(ADA, Date.now()))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(HtmlLocator.role("heading", { name: "Fix the login bug" })).toExist()
			yield* page
				.expect(
					Locator.text(
						"Something a bot said to this session just now was not sent: the agent service did not take it within an hour, or the session could no longer hear it.",
					),
				)
				.toExist()
			yield* page.expect(Locator.text("the secret plan")).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, serverOf(FetchHttpClient.layer)]),
			Effect.runPromise,
		)
	})
})

/** A history line's time, from the host's ISO words. */
const at = (iso: string) => Date.parse(iso)

describe("which turns a bot asked for", () => {
	const turns = [
		{ id: "t1", startedAt: "2027-01-15T08:00:00.000Z" },
		{ id: "t2", startedAt: "2027-01-15T08:05:00.000Z" },
		{ id: "t3", startedAt: "2027-01-15T08:10:00.000Z" },
	]

	it("is each line's next turn after it, never the first, never one twice", () => {
		assert.deepStrictEqual(
			[
				...saidBy(turns, [
					{ field: "said", by: "agent_b", at: at("2027-01-15T08:09:59.000Z") },
					// a little after the host's own clock still finds its turn
					{ field: "said", by: "agent_a", at: at("2027-01-15T08:05:03.000Z") },
					{ field: "title", by: "agent_c", at: at("2027-01-15T07:00:00.000Z") },
				]),
			],
			[
				["t2", "agent_a"],
				["t3", "agent_b"],
			],
		)
		// the first turn is the start: a line before it is matched to none
		assert.deepStrictEqual(
			[...saidBy(turns.slice(0, 1), [{ field: "said", by: "agent_a", at: 0 }])],
			[],
		)
	})

	it("shows its owner the agent's browser, and its request to take it over: take control, then give it back", async () => {
		const { layer } = hosted(BEA, false, "running")
		const stored = (seq: number, type: string, more: Readonly<Record<string, Schema.Json>>) => ({
			seq,
			id: `e${seq}`,
			type,
			at: "2026-01-01T00:00:00Z",
			text: "",
			tool: null,
			toolId: null,
			kind: null,
			isError: false,
			tokens: 0,
			...more,
		})
		const client = serving([
			stored(1, "user.message", { text: "Log in and read the report" }),
			stored(2, "agent.tool_use", { tool: "browser", text: "open the dashboard" }),
			stored(3, "agent.tool_use", {
				tool: "request_browser_handoff",
				text: JSON.stringify({ instructions: "Sign in to the dashboard" }),
				gate: "asked",
			}),
			stored(4, "session.status_idle", { text: "requires_action" }),
		])
		const sent: Array<string> = []
		const reads = Layer.mergeAll(
			BrowserLink.toLayer(
				Effect.succeed(() => Effect.succeed({ url: "https://live.example/view", expiresAt: "x" })),
			),
			CodeAsks.toLayer(
				Effect.succeed(() =>
					Effect.succeed({
						asks: [{ id: "e3", tool: "request_browser_handoff", input: "{}" }],
						owner: BEA,
						answerable: true,
					}),
				),
			),
			AnswerCodeAsk.toLayer(
				Effect.succeed(({ ask, allow }) => Effect.sync(() => void sent.push(`${ask} ${allow}`))),
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			// the request has a card of its own: the page's general card for a held call leaves it out
			yield* page
				.expect(Locator.text("The agent needs you in its browser: Sign in to the dashboard"))
				.toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Allow" })).toBeAbsent()
			yield* page.expect(HtmlLocator.role("complementary", { name: "Browser" })).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Take control" }))
			// it opens large beside the conversation, and the person has it until they say
			const panel = HtmlLocator.role("complementary", { name: "Browser" })
			yield* page.expect(panel).toExist()
			yield* page
				.expect(Locator.attr("title", "The browser its agent drives"))
				.toHaveAttribute("src", "https://live.example/view")
			yield* page.expect(Locator.text("You have The agent's browser.", { exact: false })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "I'm done" }))
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, reads, serverOf(Layer.succeed(HttpClient.HttpClient, client))]),
			Effect.runPromise,
		)
		assert.deepStrictEqual(sent, ["e3 true"])
	})

	it("shows the agent's plan as Progress beside the conversation: its steps, and how many are done", async () => {
		const { layer } = hosted(BEA, false, "running")
		const stored = (seq: number, type: string, more: Readonly<Record<string, Schema.Json>>) => ({
			seq,
			id: `e${seq}`,
			type,
			at: "2026-01-01T00:00:00Z",
			text: "",
			tool: null,
			toolId: null,
			kind: null,
			isError: false,
			tokens: 0,
			...more,
		})
		const plan = (seq: number, steps: ReadonlyArray<readonly [string, string]>) =>
			stored(seq, "agent.custom_tool_use", {
				tool: "set_plan",
				text: JSON.stringify({ steps: steps.map(([text, state]) => ({ text, state })) }),
			})
		const client = serving([
			stored(1, "user.message", { text: "Fix the login bug" }),
			plan(2, [
				["Read the code", "doing"],
				["Fix it", "todo"],
			]),
			// the latest call is the plan: it replaces the one before
			plan(3, [
				["Read the code", "done"],
				["Fix it", "doing"],
				["Test it", "todo"],
			]),
		])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			const button = HtmlLocator.role("button", { name: "Progress, 1 of 3" })
			yield* page.click(button)
			const panel = HtmlLocator.role("complementary", { name: "Progress" })
			yield* page.expect(panel).toExist()
			yield* page.expect(Locator.inside(panel, Locator.text("1 of 3 done"))).toExist()
			yield* page.expect(HtmlLocator.role("listitem", { name: "Fix it, doing" })).toExist()
			// the call itself is a line in the conversation, not a plan to read there
			yield* page.click(button)
			yield* page.expect(panel).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, serverOf(Layer.succeed(HttpClient.HttpClient, client))]),
			Effect.runPromise,
		)
	})

	it("offers its project's saved prompts with /, and puts the words of one in the box", async () => {
		const { layer } = world(
			(board) => {
				const who = person(BEA, Date.now())
				board.projects.create({ id: "p1", title: "Launch", code: true }, who, "p1")
				const prompts = promptsText([
					{ name: "Tidy up", text: "Remove what is unused.\nThen run the tests." },
					{ name: "Review", text: "Read it again." },
				])
				board.projects.edit("p1", "prompts", null, prompts, who, "p2")
				board.code.host(
					{ id: "code_one", title: "Fix it", prompt: "Fix it", model: "sonnet", project: "p1" },
					who,
					"s1",
				)
				board.code.attach("code_one", "cf_1", who, "a1")
			},
			["sonnet"],
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			const box = HtmlLocator.role("combobox", { name: "Message the agent" })
			yield* page.type(box, "/")
			yield* page.expect(HtmlLocator.role("option", { name: /Review/u })).toExist()
			yield* page.type(box, "/ti")
			yield* page.expect(HtmlLocator.role("option", { name: /Review/u })).toBeAbsent()
			yield* page.keydown(box, "Enter")
			yield* page.expect(box).toHaveValue("Remove what is unused.\nThen run the tests.")
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, serverOf(Layer.succeed(HttpClient.HttpClient, silent))]),
			Effect.runPromise,
		)
	})

	it("names its files with @: those its agent changed, a folder at a time, and those with the words", async () => {
		const { layer } = hosted(BEA, false, "running")
		const entry = (kind: "file" | "folder", path: string) => ({
			kind,
			name: path.slice(path.lastIndexOf("/") + 1),
			path,
			size: null,
		})
		const folders = new Map([
			["/workspace", [entry("folder", "/workspace/src"), entry("file", "/workspace/README.md")]],
			["/workspace/src", [entry("file", "/workspace/src/app.ts")]],
		])
		const searched: Array<string> = []
		const reads = Layer.mergeAll(
			HostWork.toLayer(
				Effect.succeed(() =>
					Effect.succeed({
						files: [
							{ path: "/workspace/src/login.ts", kind: "changed" as const, lines: null },
							{ path: "/workspace/src/old.ts", kind: "removed" as const, lines: null },
							{ path: "/workspace/.env", kind: "changed" as const, lines: null },
						],
						more: 0,
					}),
				),
			),
			FolderOf.toLayer(
				Effect.succeed(({ path }) =>
					Effect.succeed({
						entries: folders.get(path) ?? [],
						next: null,
						hidden: 0,
						saved: true,
					}),
				),
			),
			FoundIn.toLayer(
				Effect.succeed(({ query }) =>
					Effect.sync(() => {
						searched.push(query)
						return {
							matches: [{ path: "/workspace/lib/session.ts", line: 3, text: "  const token = 1" }],
							truncated: false,
						}
					}),
				),
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			const box = HtmlLocator.role("combobox", { name: "Message the agent" })
			const option = (name: RegExp) => HtmlLocator.role("option", { name })
			yield* page.type(box, "Look at @")
			yield* page.expect(option(/^src\/login\.ts/u)).toExist()
			yield* page.expect(option(/^README\.md/u)).toExist()
			yield* page.expect(option(/old\.ts/u)).toBeAbsent()
			yield* page.expect(option(/\.env/u)).toBeAbsent()
			// a folder picked is still being named: what is in it comes next
			yield* page.type(box, "Look at @sr")
			yield* page.keydown(box, "ArrowDown")
			yield* page.keydown(box, "Enter")
			yield* page.expect(box).toHaveValue("Look at @src/")
			yield* page.expect(option(/^README\.md/u)).toBeAbsent()
			yield* page.type(box, "Look at @src/ap")
			yield* page.keydown(box, "Enter")
			yield* page.expect(box).toHaveValue("Look at /workspace/src/app.ts ")
			// the words a file holds find it too
			yield* page.type(box, "Look at @token")
			yield* page.expect(option(/^lib\/session\.ts/u)).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, reads, serverOf(Layer.succeed(HttpClient.HttpClient, silent))]),
			Effect.runPromise,
		)
		// one or two letters, and a path, are not searched for inside files
		assert.deepStrictEqual(searched, ["token"])
	})

	it("opens its saved files or its commands beside the conversation in place of its changes, one panel at a time, for a hosted session only", async () => {
		const { layer } = hosted(BEA, false, "running")
		const reads = Layer.mergeAll(
			HostOffers.toLayer(Effect.succeed(() => Effect.succeed({ savedFiles: true }))),
			FolderOf.toLayer(
				Effect.succeed(() =>
					Effect.succeed({
						entries: [{ kind: "file" as const, name: "a.txt", path: "/a.txt", size: 3 }],
						next: null,
						hidden: 0,
						saved: true,
					}),
				),
			),
			FileOf.toLayer(Effect.succeed(({ path }) => Effect.succeed({ _tag: "Gone" as const, path }))),
			FoundIn.toLayer(Effect.succeed(() => Effect.succeed({ matches: [], truncated: false }))),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			const files = HtmlLocator.role("button", { name: "Files" })
			const shell = HtmlLocator.role("button", { name: "Commands" })
			yield* page.click(files)
			yield* page.expect(HtmlLocator.role("complementary", { name: "Files" })).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "a.txt, 3 B" })).toExist()
			yield* page.expect(files).toHaveAttribute("aria-pressed", "true")
			// the commands take its place, and says it is a record with no commands yet
			yield* page.click(shell)
			yield* page.expect(HtmlLocator.role("complementary", { name: "Files" })).toBeAbsent()
			yield* page.expect(HtmlLocator.role("complementary", { name: "Commands" })).toExist()
			yield* page.expect(Locator.text("No commands yet")).toExist()
			yield* page.click(shell)
			yield* page.expect(HtmlLocator.role("complementary", { name: "Commands" })).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, reads, serverOf(Layer.succeed(HttpClient.HttpClient, silent))]),
			Effect.runPromise,
		)
	})

	it("shows what its agent changed beside the conversation: a write, an edit placed in it, and one that is not", async () => {
		const { layer } = hosted(BEA, false, "running")
		const client = feeding([
			{
				path: "src/login.ts",
				edits: [{ before: "", after: "one\ntwo\n" }],
				whole: true,
				cut: false,
			},
			{ path: "src/login.ts", edits: [{ before: "two", after: "TWO" }], whole: false, cut: false },
			{
				path: "src/login.ts",
				edits: [{ before: "nine", after: "NINE" }],
				whole: false,
				cut: false,
			},
		])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			const button = HtmlLocator.role("button", { name: /Changes, 1 file/u })
			yield* page.expect(button).toHaveAttribute("aria-pressed", "false")
			yield* page.click(button)
			const panel = HtmlLocator.role("complementary", { name: "Changes" })
			yield* page.expect(panel).toExist()
			// what its commands changed is not in it, and it says so plainly
			yield* page
				.expect(panel)
				.toHaveText(
					/What its agent changed with its edit tool in this session\. Changes made by its commands are not shown here\./u,
				)
			// the edit is placed in the written text; the one whose text is not there stands on its own
			yield* page.expect(Locator.text("TWO")).toExist()
			yield* page.expect(Locator.text("NINE")).toExist()
			yield* page.expect(Locator.text("two")).toBeAbsent()
			yield* page.click(button)
			yield* page.expect(panel).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, serverOf(Layer.succeed(HttpClient.HttpClient, client))]),
			Effect.runPromise,
		)
	})

	it("shows every file its workspace changed on the host, by a command too, and any member opens one", async () => {
		const { layer } = hosted(ADA, false, "running")
		// its agent used no edit tool: a command wrote the file, and the host saved it
		const client = feeding([])
		const saved = HostWork.toLayer(
			Effect.succeed(() =>
				Effect.succeed({
					files: [
						{ path: "/workspace/shop/build.sh", kind: "added", lines: { added: 1, removed: 0 } },
					],
					more: 0,
				} as const),
			),
		)
		const asked: Array<unknown> = []
		const read = ReadPatch.toLayer(
			Effect.succeed(
				(args: {
					readonly id: string
					readonly path: string
					readonly hosted?: boolean | undefined
				}) =>
					Effect.sync(() => {
						asked.push(args)
						return { _tag: "Shown", before: "", after: "make all\n" } as const
					}),
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			const button = HtmlLocator.role("button", { name: /Changes, 1 file/u })
			yield* page.click(button)
			const panel = HtmlLocator.role("complementary", { name: "Changes" })
			yield* page
				.expect(panel)
				.toHaveText(
					/Every file its agent changed in this session, with its edit tool or its commands/u,
				)
			yield* page.expect(Locator.inside(panel, Locator.text("not shown here"))).toBeAbsent()
			// Ada's session, and Bea opens a file all the same: read from what the host saved
			yield* page.click(Locator.inside(panel, Locator.text("/workspace/shop/build.sh")))
			yield* page.expect(Locator.text("make all")).toExist()
			assert.deepStrictEqual(asked, [
				{ id: "code_one", path: "/workspace/shop/build.sh", hosted: true },
			])
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, serverOf(Layer.succeed(HttpClient.HttpClient, client)), saved, read]),
			Effect.runPromise,
		)
	})

	it("closes its changes from their own head, where on a phone they cover the conversation", async () => {
		const { layer } = hosted(BEA, false, "running")
		const client = feeding([
			{ path: "src/login.ts", edits: [{ before: "", after: "one\n" }], whole: true, cut: false },
		])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			const button = HtmlLocator.role("button", { name: /Changes, 1 file/u })
			yield* page.click(button)
			const panel = HtmlLocator.role("complementary", { name: "Changes" })
			yield* page.expect(panel).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Close changes" }))
			yield* page.expect(panel).toBeAbsent()
			yield* page.expect(button).toHaveAttribute("aria-pressed", "false")
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, serverOf(Layer.succeed(HttpClient.HttpClient, client))]),
			Effect.runPromise,
		)
	})

	it("lists its pull request's checks above its changes, each by GitHub's name for it", async () => {
		const head = "d".repeat(40)
		const { layer } = hosted(BEA, false, "running", (board) => {
			board.projects.create({ id: "p1", title: "Web", code: true }, person(BEA, 2), "p1")
			board.projects.edit("p1", "repo", null, "https://github.com/acme/web", person(BEA, 2), "p1r")
			board.pullRequests.seen(
				{
					repo: "acme/web",
					number: 7,
					title: "Make login work",
					url: "https://github.com/acme/web/pull/7",
					state: "open",
					body: "",
					branch: "kira/code_one",
					head,
				},
				3,
			)
			board.pullRequests.checked(
				{
					repo: "acme/web",
					sha: head,
					name: "lint",
					status: "completed",
					conclusion: "failure",
					url: "https://github.com/acme/web/runs/1",
				},
				4,
			)
		})
		const client = feeding([
			{ path: "src/login.ts", edits: [{ before: "", after: "one\n" }], whole: true, cut: false },
		])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page
				.expect(
					HtmlLocator.role("link", { name: "Pull request #7, open, checks failing, on GitHub" }),
				)
				.toExist()
			yield* page.click(HtmlLocator.role("button", { name: /Changes, 1 file/u }))
			const checks = HtmlLocator.role("region", { name: "Checks on #7" })
			yield* page.expect(checks).toExist()
			yield* page.expect(checks).toHaveText(/Checks on #7, failing.*lint.*failed/su)
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, serverOf(Layer.succeed(HttpClient.HttpClient, client))]),
			Effect.runPromise,
		)
	})
})

/** One of a session's events as its feed sends it, with only what a test says. */
const raw = (seq: number, type: string, text: string, tool: string | null) => ({
	seq,
	id: `e${seq}`,
	at: "2026-01-01T00:00:00Z",
	type,
	text,
	tool,
	toolId: null,
	kind: null,
	isError: false,
	tokens: 0,
})

/** A turn that stopped to ask before it runs a command, as its feed says it. */
const ASKED = [
	raw(1, "user.message", "Fix the login bug", null),
	raw(2, "session.status_running", "", null),
	raw(3, "agent.tool_use", "rm -rf build", "bash"),
	raw(4, "session.status_idle", "requires_action", null),
]
const shell = { id: "sevt_1", tool: "bash", input: '{"command":"rm -rf build"}' }

/** One of a session's events as its feed sends it, this many minutes past ten on a day. */
const minutesIn = (
	seq: number,
	minutes: number,
	type: string,
	text = "",
	tool: string | null = null,
) => ({
	...raw(seq, type, text, tool),
	at: new Date(Date.UTC(2026, 11, 13, 10, minutes)).toISOString(),
})

/** The agents' host as the card asks it: what waits, whose yes it is, and each answer given. */
const asksOf = (owner: string, answerable: boolean, waiting = [shell]) => {
	const reads: Array<string> = []
	const answers: Array<{ ask: string; allow: boolean; why: string | null }> = []
	const host = Layer.mergeAll(
		CodeAsks.toLayer(
			Effect.succeed(({ id }: { readonly id: string }) => {
				reads.push(id)
				return Effect.succeed({ asks: waiting, owner, answerable })
			}),
		),
		AnswerCodeAsk.toLayer(
			Effect.succeed(
				({
					ask,
					allow,
					why,
				}: {
					readonly ask: string
					readonly allow: boolean
					readonly why: string | null
				}) => Effect.sync(() => void answers.push({ ask, allow, why })),
			),
		),
	)
	return { host, reads, answers }
}

/** Two turns: the first writes a file, the second changes nothing. */
const TWO_TURNS = [
	raw(1, "user.message", "Fix the login bug", null),
	raw(2, "session.status_running", "", null),
	{
		...raw(3, "agent.tool_use", "src/login.ts", "edit"),
		kind: "write",
		change: {
			path: "src/login.ts",
			edits: [{ before: "", after: "one\n" }],
			whole: true,
			cut: false,
		},
	},
	raw(4, "agent.message", "Fixed it.", null),
	raw(5, "session.status_idle", "end_turn", null),
	raw(6, "user.message", "And the logout one", null),
	raw(7, "session.status_running", "", null),
	raw(8, "agent.message", "Nothing to change there.", null),
	raw(9, "session.status_idle", "end_turn", null),
]

describe("A hosted session with no branch for its work", () => {
	it("says once that its project has no repository, under the turn that first changed a file, not under each answer after", async () => {
		const { layer } = hosted(BEA, false, "running", (board) => {
			const bea = person(BEA, Date.now())
			board.projects.create({ id: "p1", title: "Web", code: true }, bea, "p1")
			board.code.edit("code_one", "project", null, "p1", bea, "e1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text("Nothing to change there.")).toExist()
			yield* page.expect(HtmlLocator.role("status", { name: "How it lands" })).toHaveCount(1)
			// in the conversation, before the later turn: not under the newest answer
			yield* page
				.expect(HtmlLocator.role("region", { name: "Conversation with the agent" }))
				.toHaveText(/Fixed it\..*no branch for this work to land on.*And the logout one/su)
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, serverOf(Layer.succeed(HttpClient.HttpClient, serving(TWO_TURNS)))]),
			Effect.runPromise,
		)
	})

	// SEEN on a fresh stage: a project made from a repository's address is a project the Issues list
	// leaves out, so the page did not find it and said it had no repository, and said so again on a reload
	it("says nothing of a missing repository for a session on a project that has one", async () => {
		const { layer } = hosted(BEA, false, "running", (board) => {
			const bea = person(BEA, Date.now())
			board.projects.create(
				{
					id: "p1",
					title: "octocat/Hello-World",
					repo: "https://github.com/octocat/Hello-World",
					code: true,
				},
				bea,
				"p1",
			)
			board.code.edit("code_one", "project", null, "p1", bea, "e1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text("Nothing to change there.")).toExist()
			yield* page.expect(Locator.text("has no repository")).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, serverOf(Layer.succeed(HttpClient.HttpClient, serving(TWO_TURNS)))]),
			Effect.runPromise,
		)
	})

	it("says nothing of a missing repository for a session on a project that was archived: its sessions stay readable", async () => {
		const { layer } = hosted(BEA, false, "running", (board) => {
			const bea = person(BEA, Date.now())
			board.projects.create(
				{
					id: "p1",
					title: "octocat/Hello-World",
					repo: "https://github.com/octocat/Hello-World",
					code: true,
				},
				bea,
				"p1",
			)
			board.code.edit("code_one", "project", null, "p1", bea, "e1")
			board.projects.edit("p1", "archived", false, true, bea, "p1a")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text("Nothing to change there.")).toExist()
			yield* page.expect(Locator.text("has no repository")).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, serverOf(Layer.succeed(HttpClient.HttpClient, serving(TWO_TURNS)))]),
			Effect.runPromise,
		)
	})

	it("says nothing of a repository for a session started with no project: there is no project's page to give one on", async () => {
		const { layer } = hosted(BEA, false, "running")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text("Nothing to change there.")).toExist()
			yield* page.expect(HtmlLocator.role("status", { name: "How it lands" })).toBeAbsent()
			yield* page.expect(Locator.text("has no repository")).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, serverOf(Layer.succeed(HttpClient.HttpClient, serving(TWO_TURNS)))]),
			Effect.runPromise,
		)
	})
})

describe("A hosted session whose turn stopped to ask for a yes", () => {
	it("shows its person what it asks where they act, to allow or deny: Allow is sent once, and nothing else on the page says another thing to do", async () => {
		const { layer } = hosted(BEA, false, "running")
		const { host, answers } = asksOf(BEA, true)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page
				.expect(HtmlLocator.role("region", { name: "Waiting for your approval" }))
				.toExist()
			yield* page.expect(Locator.text("The agent wants to run a command")).toExist()
			yield* page.expect(Locator.text("rm -rf build")).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Deny" })).toExist()
			// one truth: the turn waits, the header says it needs its person, and the box
			// under the card sends them to the card
			// said once in the conversation, over the card: not again as a sentence of the agent's
			yield* page.expect(Locator.text("Waiting for your approval")).toExist()
			yield* page.expect(Locator.text("It stopped to ask for approval")).toBeAbsent()
			yield* page.expect(Locator.text("Asked by", { exact: false })).toBeAbsent()
			yield* page.expect(Locator.text("nobody here can give")).toBeAbsent()
			yield* page.expect(Locator.text(", needs you")).toExist()
			yield* page.expect(Locator.text(", ready for you")).toBeAbsent()
			yield* page.expect(Locator.text("Working ·")).toBeAbsent()
			yield* page
				.expect(Locator.text("Allow or deny what it asks, above. A Deny can say why."))
				.toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Allow" }))
			// the card stays, and a second look at the page sends nothing more
			yield* page.expect(Locator.text("The agent wants to run a command")).toExist()
			assert.deepStrictEqual(answers, [{ ask: "sevt_1", allow: true, why: null }])
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, host, serverOf(Layer.succeed(HttpClient.HttpClient, serving(ASKED)))]),
			Effect.runPromise,
		)
	})

	it("says under the turn that it waits for its person's yes, not that it stopped, while nobody has answered", async () => {
		const { layer } = hosted(BEA, false, "running")
		const { host } = asksOf(BEA, true)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			const turn = HtmlLocator.role("article", { name: "Turn: Fix the login bug" })
			yield* page.expect(turn).toHaveText(/Waiting for your approval/u)
			yield* page.expect(Locator.text("Stopped after")).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, host, serverOf(Layer.succeed(HttpClient.HttpClient, serving(ASKED)))]),
			Effect.runPromise,
		)
	})

	it("says under the turn whose yes it waits for, to anyone else", async () => {
		const { layer } = hosted(ADA, false, "running")
		const { host } = asksOf(ADA, false)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			const turn = HtmlLocator.role("article", { name: "Turn: Fix the login bug" })
			yield* page.expect(turn).toHaveText(/Waiting for Ada's approval/u)
			yield* page.expect(Locator.text("Stopped after")).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, host, serverOf(Layer.succeed(HttpClient.HttpClient, serving(ASKED)))]),
			Effect.runPromise,
		)
	})

	it("shows anyone else what it waits on and whose yes it is, with nothing to answer", async () => {
		const { layer } = hosted(ADA, false, "running")
		const { host, answers } = asksOf(ADA, false)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page
				.expect(HtmlLocator.role("region", { name: "Waiting for Ada's approval" }))
				.toExist()
			yield* page.expect(Locator.text("The agent wants to run a command")).toExist()
			yield* page.expect(Locator.text("Only Ada: it's their session")).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Allow" })).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "Deny" })).toBeAbsent()
			// the box says whose session it is, and nothing of answering: that is not theirs to do
			yield* page.expect(Locator.text("Allow or deny what it asks")).toBeAbsent()
			yield* page
				.expect(HtmlLocator.role("combobox", { name: "Message the agent" }))
				.toHaveAttribute("placeholder", "")
			assert.deepStrictEqual(answers, [])
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, host, serverOf(Layer.succeed(HttpClient.HttpClient, serving(ASKED)))]),
			Effect.runPromise,
		)
	})

	it("sends a Deny once, with the reason, on the first press after the reason is typed", async () => {
		const { layer } = hosted(BEA, false, "running")
		const { host, answers } = asksOf(BEA, true)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.type(
				HtmlLocator.label("Why not, told to the agent with a Deny"),
				"Not the build dir",
			)
			yield* page.click(HtmlLocator.role("button", { name: "Deny" }))
			yield* page.expect(Locator.text("The agent wants to run a command")).toExist()
			assert.deepStrictEqual(answers, [{ ask: "sevt_1", allow: false, why: "Not the build dir" }])
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, host, serverOf(Layer.succeed(HttpClient.HttpClient, serving(ASKED)))]),
			Effect.runPromise,
		)
	})

	it("keeps the card until its answer is back, though the feed says the turn moved on first: a refusal's words are read", async () => {
		const { layer } = hosted(BEA, false, "running")
		// the feed and what waits, as the host has them now: both move on while the answer travels
		const events = [...ASKED]
		const waiting = [shell]
		const REFUSED = "It is no longer waiting on this: it was answered, or its turn moved on."
		const host = Layer.mergeAll(
			CodeAsks.toLayer(
				Effect.succeed(() => Effect.succeed({ asks: [...waiting], owner: BEA, answerable: true })),
			),
			// slow, and refused: someone else's answer got there first
			AnswerCodeAsk.toLayer(
				Effect.succeed(() => Effect.andThen(Effect.sleep("30 seconds"), Effect.fail(REFUSED))),
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.click(HtmlLocator.role("button", { name: "Allow" }))
			// the turn goes on and ends before the answer is back
			waiting.length = 0
			events.push(
				raw(5, "session.status_running", "", null),
				raw(6, "agent.message", "All done", null),
				raw(7, "session.status_idle", "end_turn", null),
			)
			yield* TestClock.adjust("10 seconds")
			yield* page.expect(Locator.text("All done")).toExist()
			yield* page.expect(Locator.text(REFUSED)).toBeAbsent()
			yield* TestClock.adjust("30 seconds")
			yield* page.expect(Locator.text(REFUSED)).toExist()
			// and the box is its person's again: nothing waits
			yield* page.expect(Locator.text("Allow or deny what it asks")).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide([
				layer,
				host,
				serverOf(Layer.succeed(HttpClient.HttpClient, serving(events))),
				TestClock.layer(),
			]),
			Effect.runPromise,
		)
	})

	it("draws no card, and asks the host for none, when its turn ended on its own", async () => {
		const { layer } = hosted(BEA, false, "running")
		const { host, reads } = asksOf(BEA, true)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text("All done")).toExist()
			// an issue it names by its key opens that issue; a key of another kind stays words
			yield* page.expect(HtmlLocator.role("link", { name: "KIR-7" })).toExist()
			yield* page.expect(HtmlLocator.role("link", { name: /ISO/u })).toBeAbsent()
			yield* page.expect(Locator.text("wants to use")).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "Allow" })).toBeAbsent()
			// the box is its person's to type in: nothing sends them elsewhere
			yield* page.expect(Locator.text("Allow or deny what it asks")).toBeAbsent()
			assert.deepStrictEqual(reads, [])
			// and its field is asked to take the caret, where the pointer is fine (the host records
			// mounts instead of running them)
			assert.deepStrictEqual(yield* caretAsks, [{ focus: true, fine: true }])
		}).pipe(
			Effect.scoped,
			Effect.provide([
				layer,
				host,
				serverOf(
					Layer.succeed(
						HttpClient.HttpClient,
						serving([
							raw(1, "user.message", "Fix the login bug", null),
							raw(2, "session.status_running", "", null),
							raw(3, "agent.message", "All done", null),
							raw(4, "agent.message", "Filed KIR-7 for it. ISO-8601 stays words.", null),
							raw(5, "session.status_idle", "end_turn", null),
						]),
					),
				),
			]),
			Effect.runPromise,
		)
	})

	it("says how long a turn took and when, and nothing after it, where the host never said its model", async () => {
		const { layer } = world((board) => {
			const who = person(BEA, Date.now())
			board.code.host({ id: "code_one", title: "Fix it", prompt: "Fix it" }, who, "s1")
			board.code.attach("code_one", "cf_1", who, "a1")
		}, [])
		const { host } = asksOf(BEA, true)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text("All done")).toExist()
			// one between the two, and none left hanging for a model nobody named
			yield* page.expect(Locator.text("·")).toHaveCount(1)
		}).pipe(
			Effect.scoped,
			Effect.provide([
				layer,
				host,
				serverOf(
					Layer.succeed(
						HttpClient.HttpClient,
						serving([
							raw(1, "user.message", "Fix it", null),
							raw(2, "session.status_running", "", null),
							raw(3, "agent.message", "All done", null),
							raw(4, "session.status_idle", "end_turn", null),
						]),
					),
				),
			]),
			Effect.runPromise,
		)
	})

	it("draws what an agent thought as one folded line, and its ask under its call with the agent's own ways", async () => {
		const { layer } = hosted(BEA, false, "running")
		const { host } = asksOf(BEA, true, [])
		const picks: Array<{ ask: string; option: string | null }> = []
		const picked = PickCodeAsk.toLayer(
			Effect.succeed(({ ask, option }: { readonly ask: string; readonly option: string | null }) =>
				Effect.sync(() => void picks.push({ ask, option })),
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text("Thinking…")).toExist()
			// the card itself holds what a yes would run, not only the name the agent gives the call
			yield* page
				.expect(
					Locator.inside(
						HtmlLocator.role("group", { name: "Approval for Run" }),
						Locator.text("rm -rf build"),
					),
				)
				.toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Allow once" }))
			assert.deepStrictEqual(picks, [{ ask: "7", option: "once" }])
		}).pipe(
			Effect.scoped,
			Effect.provide([
				layer,
				host,
				picked,
				serverOf(
					Layer.succeed(
						HttpClient.HttpClient,
						serving([
							raw(1, "user.message", "Fix the login bug", null),
							raw(2, "session.status_running", "", null),
							raw(3, "agent.thinking", "Weighing the two ways", null),
							{
								...raw(4, "agent.tool_use", "rm -rf build", "Run"),
								toolId: "t9",
								kind: "execute",
								gate: "asked",
								ask: {
									id: "7",
									choices: [
										{ id: "once", name: "Allow", kind: "allow_once" },
										{ id: "reject", name: "Reject", kind: "reject_once" },
									],
								},
							},
							raw(5, "session.status_idle", "requires_action", null),
						]),
					),
				),
			]),
			Effect.runPromise,
		)
	})

	// SEEN on a dev stage: a session whose agent asked for a yes to write a file, and never got
	// one, read "Finished" in its header and "This session finished." at its foot, and its turn
	// "Stopped after 1h 1m": a minute of work, then the hour the agent service waited on the yes
	// before it stopped the turn, and the session ended as one at rest an hour after that.
	it("says a session over with no yes ever given stopped waiting for one, and counts none of the wait as work", async () => {
		const { layer } = hosted(BEA, false, "ended")
		const { host } = asksOf(BEA, true, [])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text("It stopped to ask for approval")).toExist()
			yield* page.expect(Locator.text("Stopped after 1m")).toExist()
			yield* page.expect(Locator.text("Stopped after 1h")).toBeAbsent()
			yield* page.expect(Locator.text("stopped waiting for approval")).toExist()
			yield* page
				.expect(HtmlLocator.role("status", { name: "Ended" }))
				.toHaveText(/This session stopped waiting for approval that never came\./u)
			yield* page.expect(Locator.text("finished")).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide([
				layer,
				host,
				serverOf(
					Layer.succeed(
						HttpClient.HttpClient,
						serving([
							minutesIn(1, 0, "user.message", "Fix the login bug"),
							minutesIn(2, 0, "session.status_running"),
							minutesIn(3, 1, "agent.tool_use", "src/login.ts", "write"),
							minutesIn(4, 1, "session.status_idle", "requires_action"),
							// no yes came: the agent service stopped it an hour on, and ended it an hour after
							minutesIn(5, 61, "user.interrupt"),
							minutesIn(6, 61, "session.status_idle", "end_turn"),
							minutesIn(7, 121, "session.status_terminated"),
						]),
					),
				),
			]),
			Effect.runPromise,
		)
	})
})

describe("a turn's calls", () => {
	const at = "2027-01-15T08:00:00.000Z"
	const event = (
		seq: number,
		type: string,
		text: string,
		tool: string | null,
		kind: string | null,
	) => ({
		seq,
		id: `e${seq}`,
		type,
		at,
		text,
		tool,
		toolId: null,
		kind,
		isError: false,
		tokens: 0,
	})

	it("keeps a later message whole when its person wrote a rule in it: only the first carries a brief", () => {
		const turns = turnsOf(
			[
				event(1, "user.message", "The project is kira.\n\n---\n\nFix the login page", null, null),
				event(2, "session.status_idle", "end_turn", null, null),
				event(3, "user.message", "Two things:\n\n---\n\nfirst the tests", null, null),
				event(4, "session.status_idle", "end_turn", null, null),
			],
			null,
		)
		assert.deepStrictEqual(
			turns.map((turn) => turn.prompt),
			["Fix the login page", "Two things:\n\n---\n\nfirst the tests"],
		)
	})

	it("shows what was asked as one turn, without what kira told its agent or the pieces it went in", () => {
		const turns = turnsOf(
			[
				event(1, "user.message", `${ABOUT_SESSION}The project is kira.`, null, null),
				event(2, "user.message", "Fix the login page.\n\n", null, null),
				event(3, "user.message", "Then the tests.", null, null),
				event(4, "session.status_running", "", null, null),
				event(5, "session.status_idle", "end_turn", null, null),
				event(6, "user.message", "Thanks", null, null),
			],
			null,
		)
		assert.deepStrictEqual(
			turns.map((turn) => [turn.id, turn.prompt]),
			[
				["e2", "Fix the login page.\n\nThen the tests."],
				["e6", "Thanks"],
			],
		)
	})

	const ends = (reason: string) =>
		turnsOf(
			[
				event(1, "user.message", "Build it", null, null),
				event(2, "session.status_running", "", null, null),
				event(3, "session.status_idle", reason, null, null),
			],
			null,
		)[0]

	it("says why a turn stopped short when the host names a limit or a refusal, never just that it is done", () => {
		const said = (reason: string) =>
			ends(reason)?.items.flatMap((item) => (item._tag === "Text" ? [item.body] : [])) ?? []
		assert.strictEqual(ends("budget_reached")?.state, "stopped")
		assert.match(said("budget_reached")[0] ?? "", /spending limit/u)
		assert.strictEqual(ends("budget_unavailable")?.state, "stopped")
		assert.match(
			said("budget_unavailable")[0] ?? "",
			/had no price, so its spending limit can't be checked/u,
		)
		assert.strictEqual(ends("refusal")?.state, "done")
		assert.match(said("refusal")[0] ?? "", /declined/u)
		// the ordinary end, and a reason from a newer host, say nothing more
		assert.deepStrictEqual(said("end_turn"), [])
		assert.strictEqual(ends("something_new")?.state, "done")
		assert.deepStrictEqual(said("something_new"), [])
	})

	it("says an answer that had ended was not stopped, when the stop came after it", () => {
		const [turn, next] = turnsOf(
			[
				event(1, "user.message", "Count to three", null, null),
				event(2, "session.status_running", "", null, null),
				event(3, "agent.message", "One, two, three.", null, null),
				event(4, "session.status_idle", "end_turn", null, null),
				event(5, "user.interrupt", "", null, null),
				event(6, "session.status_idle", "interrupted", null, null),
				event(7, "user.message", "Thanks", null, null),
				event(8, "session.status_idle", "end_turn", null, null),
			],
			null,
		)
		assert.deepStrictEqual([turn?.state, turn?.endSeq, next?.state], ["done", 4, "done"])
	})

	it("says words that waited as the session ended were never begun, and leaves the turn before as it ended", () => {
		const turns = turnsOf(
			[
				event(1, "user.message", "Count to ninety", null, null),
				event(2, "session.status_idle", "interrupted", null, null),
				event(3, "user.message", "And then this", null, null),
				event(4, "session.error", "The agent never read this.", null, "never_begun"),
				event(5, "session.status_idle", "interrupted", null, null),
			],
			null,
		)
		assert.deepStrictEqual(turns.map(footerState), ["stopped", "notBegun"])
		assert.deepStrictEqual(
			turns[1]?.items.map((item) => (item._tag === "Text" ? item.body : item._tag)),
			["The agent never read this."],
		)
	})

	it("says a turn an agent on a computer calls cancelled was stopped", () => {
		const [turn] = turnsOf(
			[
				event(1, "user.message", "Count to ninety", null, null),
				event(2, "session.status_idle", "cancelled", null, null),
			],
			null,
		)
		assert.strictEqual(turn?.state, "stopped")
	})

	it("times a turn at work up to now, without what it waited on its person", () => {
		const from = "2027-01-15T08:00:"
		const turn = { startedAt: `${from}00Z`, lastAt: `${from}03Z`, endedAt: null, waited: 2000 }
		const now = Date.parse(`${from}11Z`)
		assert.deepStrictEqual([workedFor(turn, null), workedFor(turn, now)], [1000, 9000])
	})

	it("says a turn was stopped when its person stopped it, however the host says it ended", () => {
		const turns = turnsOf(
			[
				event(1, "user.message", "Count to ninety", null, null),
				event(2, "session.status_running", "", null, null),
				event(3, "user.interrupt", "", null, null),
				event(4, "session.status_idle", "end_turn", null, null),
				event(5, "user.message", "Thanks", null, null),
				event(6, "session.status_idle", "end_turn", null, null),
			],
			null,
		)
		assert.deepStrictEqual(
			turns.map((turn) => turn.state),
			["stopped", "done"],
		)
	})

	it("says a bot's chat rests on its person's yes, and which tool for, not that nobody can give it", () => {
		const asked = [
			event(1, "user.message", "Tell the team", null, null),
			event(2, "session.status_running", "", null, null),
			event(3, "agent.tool_use", "#general", "send_channel_message", null),
			event(4, "session.status_idle", "requires_action", null, null),
		]
		// a bot's chat is answered under the conversation, as a coding session's page is: it asked, so
		// its Allow card shows (ChatCards' `asked`); it was drawn as stopped by nobody, and the card never came
		const [waiting] = turnsOf(asked, null, undefined, "a bot's chat")
		assert.strictEqual(waiting?.state, "asked")
		assert.deepStrictEqual(
			waiting?.items.filter((item) => item._tag === "Text").map((item) => item.body),
			["**It stopped to ask for approval** (to use send_channel_message)."],
		)
		// SEEN: a call named by its whole script made a heading of the script's comment
		const [script] = turnsOf(
			[
				event(1, "user.message", "Tidy", null, null),
				event(2, "agent.tool_use", "set -e", "set -e\n# tidy the site", null),
				event(3, "session.status_idle", "requires_action", null, null),
			],
			null,
			undefined,
			"a bot's chat",
		)
		assert.deepStrictEqual(
			script?.items.filter((item) => item._tag === "Text").map((item) => item.body),
			["**It stopped to ask for approval**."],
		)
		// with no tool the host names, it still says it asked
		const [bare] = turnsOf(
			[
				event(1, "user.message", "Go", null, null),
				event(2, "session.status_idle", "requires_action", null, null),
			],
			null,
			undefined,
			"a bot's chat",
		)
		assert.deepStrictEqual(
			bare?.items.filter((item) => item._tag === "Text").map((item) => item.body),
			["**It stopped to ask for approval**."],
		)
	})

	it("says a turn rests on a yes where its person can give one: asked, not stopped, until it goes on or its run is over", () => {
		const asked = [
			event(1, "user.message", "Clean the build", null, null),
			event(2, "session.status_running", "", null, null),
			event(3, "agent.tool_use", "rm -rf build", "bash", null),
			event(4, "session.status_idle", "requires_action", null, null),
		]
		const [waiting] = turnsOf(asked, null, undefined, "a coding session")
		assert.strictEqual(waiting?.state, "asked")
		assert.deepStrictEqual(
			waiting?.items.filter((item) => item._tag === "Text").map((item) => item.body),
			["**It stopped to ask for approval** (to use bash)."],
		)
		// a question or a plan is not a tool to allow. SEEN on live: "(to use ask)"
		for (const [tool, says] of [
			["ask", "**It has a question for you.**"],
			["propose_plan", "**It proposes a plan.**"],
		] as const) {
			const [resting] = turnsOf(
				asked.map((each) =>
					each.seq === 3 ? event(3, "agent.custom_tool_use", "{}", tool, null) : each,
				),
				null,
				undefined,
				"a coding session",
			)
			assert.include(
				(resting?.items ?? []).filter((item) => item._tag === "Text").map((item) => item.body),
				says,
			)
		}
		// what it asks is read in its line too, as words. SEEN: the call's JSON
		const [asks] = turnsOf(
			asked.map((each) =>
				each.seq === 3
					? event(
							3,
							"agent.custom_tool_use",
							JSON.stringify({ question: "Which day?", choices: ["Monday"] }),
							"ask",
							null,
						)
					: each,
			),
			null,
			undefined,
			"a coding session",
		)
		assert.deepStrictEqual(
			(asks?.items ?? [])
				.flatMap((item) => (item._tag === "Tools" ? item.calls : []))
				.map(({ label, target }) => `${label} ${target}`),
			["Asked you: Which day?"],
		)
		// answered: it is at work again, and no longer says it stopped to ask. SEEN: a finished
		// answer kept "It stopped to ask for a yes" between "Ran 1 command" and what it printed.
		const [allowed] = turnsOf(
			[...asked, event(5, "session.status_running", "", null, null)],
			null,
			undefined,
			"a coding session",
		)
		assert.strictEqual(allowed?.state, "running")
		assert.deepStrictEqual(
			allowed?.items.filter((item) => item._tag === "Text").map((item) => item.body),
			[],
		)
		// it asks a second time in the same turn: said once, for the one it rests on now
		const [again] = turnsOf(
			[
				...asked,
				event(5, "session.status_running", "", null, null),
				event(6, "agent.tool_use", "rm -rf dist", "bash", null),
				event(7, "session.status_idle", "requires_action", null, null),
			],
			null,
			undefined,
			"a coding session",
		)
		assert.deepStrictEqual(
			again?.items.filter((item) => item._tag === "Text").map((item) => item.body),
			["**It stopped to ask for approval** (to use bash)."],
		)
		// no answer came and it was stopped on the host, or its run went: none came
		const [stopped] = turnsOf(
			[...asked, event(5, "session.status_idle", "end_turn", null, null)],
			null,
			undefined,
			"a coding session",
		)
		assert.strictEqual(stopped?.state, "unanswered")
		const [over] = turnsOf(
			[...asked, event(5, "session.status_terminated", "", null, null)],
			null,
			undefined,
			"a coding session",
		)
		assert.strictEqual(over?.state, "unanswered")
		// a bot's chat waits on its person's yes the same way
		assert.strictEqual(turnsOf(asked, null, undefined, "a bot's chat")[0]?.state, "asked")
	})

	it("shows what an agent says after one yes while its turn still rests on another, before what it asks", () => {
		const asked = [
			event(1, "user.message", "Change both files", null, null),
			event(2, "session.status_running", "", null, null),
			event(3, "agent.tool_use", "left.txt", "edit", null),
			event(4, "agent.tool_use", "right.txt", "edit", null),
			event(5, "session.status_idle", "requires_action", null, null),
		]
		const asks = "**It stopped to ask for approval** (to use edit)."
		const texts = (...given: Parameters<typeof turnsOf>) =>
			turnsOf(...given).map((turn) => ({
				state: turn.state,
				says: turn.items.flatMap((item) => (item._tag === "Text" ? [item.body] : [])),
				last: turn.items.at(-1)?.id,
			}))
		const rests = [{ state: "asked" as const, says: ["I changed right.txt.", asks], last: "e5" }]
		// while it is being written, and once it is said
		assert.deepStrictEqual(
			texts(asked, { id: "reply", text: "I changed right.txt." }, undefined, "a coding session"),
			rests,
		)
		assert.deepStrictEqual(
			texts(
				[...asked, event(6, "agent.message", "I changed right.txt.", null, null)],
				null,
				undefined,
				"a coding session",
			),
			rests,
		)
	})

	/** An event at a second past the hour: what a turn's times are counted from. */
	const timed = (
		seq: number,
		second: number,
		type: string,
		text = "",
		tool: string | null = null,
	) => ({
		...event(seq, type, text, tool, null),
		at: `2026-12-13T10:00:${String(second).padStart(2, "0")}.000Z`,
	})

	// SEEN: a turn that worked for nine seconds and waited a minute for its person's yes read
	// "1m 2s", and "Working · 53s" the moment it was allowed.
	it("does not count the time a turn rested on its person's yes as time it worked", () => {
		const [turn] = turnsOf(
			[
				timed(1, 0, "user.message", "Clean the build"),
				timed(2, 0, "session.status_running"),
				timed(3, 4, "agent.tool_use", "rm -rf build", "bash"),
				timed(4, 5, "session.status_idle", "requires_action"),
				timed(5, 45, "session.status_running"),
				timed(6, 48, "session.status_idle", "end_turn"),
			],
			null,
			undefined,
			"a coding session",
		)
		assert.strictEqual(turn?.waited, 40_000)
		// one that still rests on it has waited nothing yet that is over
		const [resting] = turnsOf(
			[
				timed(1, 0, "user.message", "Clean the build"),
				timed(2, 0, "session.status_running"),
				timed(3, 5, "session.status_idle", "requires_action"),
			],
			null,
			undefined,
			"a coding session",
		)
		assert.strictEqual(resting?.waited, 0)
		// one stopped where it rested, no yes having come, worked until it asked: its end is then
		for (const stop of [
			[timed(4, 50, "user.interrupt"), timed(5, 50, "session.status_idle", "end_turn")],
			[timed(4, 50, "user.interrupt"), timed(5, 50, "session.status_idle", "interrupted")],
			[timed(4, 50, "session.status_terminated")],
		]) {
			const [unanswered] = turnsOf(
				[
					timed(1, 0, "user.message", "Clean the build"),
					timed(2, 0, "session.status_running"),
					timed(3, 5, "session.status_idle", "requires_action"),
					...stop,
				],
				null,
				undefined,
				"a coding session",
			)
			assert.deepStrictEqual(
				[unanswered?.state, unanswered?.endedAt, unanswered?.waited],
				["unanswered", "2026-12-13T10:00:05.000Z", 0],
			)
		}
	})

	// SEEN: a session ended while its agent ran a command said "stopped" in its header, and
	// "Working · 14m 45s" under its turn, counting: the host never said how that turn ended
	it("says a turn its session ended in the middle of was stopped, when the host never did", () => {
		const cut = [
			timed(1, 0, "user.message", "Clean the build"),
			timed(2, 0, "session.status_running"),
			timed(3, 4, "agent.tool_use", "rm -rf build", "bash"),
		]
		const [turn] = turnsOf(cut, null, undefined, "a coding session", true)
		assert.deepStrictEqual([turn?.state, turn?.endedAt], ["stopped", "2026-12-13T10:00:04.000Z"])
		const [tools] = turn?.items ?? []
		assert.strictEqual(tools?._tag === "Tools" ? tools.calls[0]?.status : null, "stopped")
		assert.strictEqual(turnsOf(cut, null, undefined, "a coding session")[0]?.state, "running")
	})

	it("says a turn failed, with what the host said went wrong, when the host gave up on it", () => {
		const [turn] = turnsOf(
			[
				event(1, "user.message", "Summarise the week", null, null),
				event(2, "session.status_running", "", null, null),
				event(3, "session.error", "The model could not be reached.", null, null),
				event(4, "session.status_idle", "retries_exhausted", null, null),
			],
			null,
		)
		assert.strictEqual(turn?.state, "failed")
		assert.deepStrictEqual(
			turn?.items.filter((item) => item._tag === "Text").map((item) => item.body),
			["**Something went wrong.** The model could not be reached."],
		)
	})

	it("says a turn was stopped, not still running, when its session ended under it", () => {
		const [turn] = turnsOf(
			[
				event(1, "user.message", "Summarise the week", null, null),
				event(2, "session.status_running", "", null, null),
				event(3, "session.status_terminated", "", null, null),
			],
			null,
		)
		assert.strictEqual(turn?.state, "stopped")
	})

	it("names a file it read or wrote from the repository's top, and a command as it ran", () => {
		const [turn] = turnsOf(
			[
				event(1, "user.message", "Fix it", null, null),
				event(2, "agent.tool_use", "/workspace/web/README.md", "read", "read"),
				event(3, "agent.tool_use", "/workspace/web/src/a.ts", "edit", "write"),
				event(4, "agent.tool_use", "cd /workspace/web && git diff", "bash", "execute"),
				event(5, "agent.tool_use", "/etc/hosts", "read", "read"),
			],
			null,
			"/workspace/web",
		)
		const tools = turn?.items.find((item) => item._tag === "Tools")
		assert.deepStrictEqual(tools?._tag === "Tools" ? tools.calls.map((call) => call.target) : [], [
			"README.md",
			"src/a.ts",
			"cd /workspace/web && git diff",
			"/etc/hosts",
		])
	})
})

// What its person is doing with the session from its page, one thing at a time, and the feed's
// own state beside it: driven as a person drives it.

const LOST = FEED_BROKEN

/** A session on a board of Bea's, as its page reads it. */
const detailAt = (seed: (board: Board) => void) => {
	const board = makeBoard(memory())
	board.people.join(BEA, "Bea", person(BEA, 1))
	board.code.host(
		{ id: "code_one", title: "Fix the login bug", prompt: "Fix the login bug", model: "sonnet" },
		person(BEA, 2),
		"s1",
	)
	seed(board)
	const session = board.code.get("code_one")
	if (session === undefined) {
		throw new Error("The session was not made.")
	}
	return {
		session,
		history: [],
		asked: null,
		discussed: [],
		issue: null,
		pullRequests: [],
		work: null,
		shown: null,
		waitsForSlot: false,
		agentOptions: null,
		context: null,
		cost: { _tag: "NotKnown" as const },
		outside: [],
		wentOnFrom: null,
		wentOnIn: null,
	}
}

/** What was said in it, as its feed tells it. */
const line = (seq: number, type: string, text: string) =>
	({
		_tag: "Event",
		event: {
			seq,
			id: `e${seq}`,
			type,
			at: "2026-01-01T00:00:00Z",
			text,
			tool: null,
			toolId: null,
			kind: null,
			isError: false,
			tokens: 0,
			change: null,
		},
	}) as const

/** The page of a session on a board of Bea's, read, with its end dialog closed. */
const read = (seed: (board: Board) => void = () => undefined) => {
	const detail = detailAt(seed)
	return Effect.map(HtmlScene.make(CodeSessionPage, { id: "code_one" }), (s) => {
		const page = s
			.resolve(ReadEnter, "steer")
			.loaded("me", { email: BEA, name: "Bea", prefix: "KIR" })
			.loaded("detail", detail)
			.loaded("projects", [])
			.loaded("bots", [])
			.loaded("named", [])
			.loaded("people", [])
			.keepPending("feed")
			.keepPending("work")
			.expectMount(DialogFrame({}))
		// whether it may be forked is asked once it has a run, and not before
		const { life } = detail.session
		if (runIn(life) === null) {
			return page
		}
		page.keepPending("forkable").keepPending("waiting")
		return life._tag === "Ended" ? page : page.keepPending("models")
	})
}
const driven = (
	seed: (board: Board) => void,
	work: (s: Effect.Success<ReturnType<typeof read>>) => void,
) => Effect.runSync(Effect.scoped(Effect.map(read(seed), work)))

const running = (board: Board) => {
	board.code.attach("code_one", "cf_1", person(BEA, 3), "a1")
}

describe("a session its reader may not open any more", () => {
	const gone = Locator.text("There's no such session")

	it("goes from a page left open, as from one opened now", () => {
		driven(running, (s) => {
			s.expect(gone)
				.toBeAbsent()
				.loadFailed("detail", new Refused({ tag: "NotFound", message: "There's no such session." }))
				.expect(gone)
				.toExist()
		})
	})

	it("stays while kira only can't be reached", () => {
		driven(running, (s) => {
			s.loadFailed("detail", new Refused({ tag: "Unavailable", message: "Not now." }))
				.expect(gone)
				.toBeAbsent()
				.expect(Locator.text("Loading the session…"))
				.toBeAbsent()
		})
	})
})

const failed = (board: Board) => {
	board.code.fail("code_one", "refused", person(BEA, 3), "f1")
}

describe("what its person is doing with a session", () => {
	const dialog = HtmlLocator.role("dialog", { name: "End this session?" })
	const end = HtmlLocator.role("button", { name: "End session" })
	const forGood = HtmlLocator.role("button", { name: "End for good" })
	const again = HtmlLocator.role("button", { name: "Try again" })
	// another try at a start says it is one, for as long as it takes
	const startingNote = HtmlLocator.role("status", { name: "Trying again" })

	it("offers Changes to say why they can't be read, though none is known", () => {
		const changes = HtmlLocator.role("button", { name: /^Changes$/u })
		driven(running, (s) => {
			s.expect(changes)
				.toBeAbsent()
				.loadFailed("work", new CodeHostOlder({ error: OLDER_HOST }))
				.click(changes)
				.expect(Locator.text(`Couldn't read all it changed. ${OLDER_HOST}`))
				.toExist()
		})
	})

	it("says why an end failed, under the conversation, until the next thing is asked", () => {
		driven(running, (s) => {
			s.click(end)
				.click(forGood)
				.expectExact(EndCode.make({ id: "code_one" }).pipe(ended))
				.fail(EndCode, "The host is away.")
				.expect(dialog)
				.toBeAbsent()
				.expect(Locator.text("The host is away."))
				.toExist()
				// asked again and cancelled: nothing was asked, so what the last end said stays
				.click(end)
				.expect(dialog)
				.toExist()
				.click(HtmlLocator.role("button", { name: "Cancel" }))
				.expectNone()
				.expect(dialog)
				.toBeAbsent()
				.expect(Locator.text("The host is away."))
				.toExist()
				// confirmed: the end is asked again, and the old reason is gone
				.click(end)
				.click(forGood)
				.expect(Locator.text("The host is away."))
				.toBeAbsent()
				.resolve(EndCode, undefined)
				.expect(dialog)
				.toBeAbsent()
		})
	})

	it("shows another try at a failed start as a start, and the failure again with why if it is refused", () => {
		driven(failed, (s) => {
			s.expect(again)
				.toExist()
				.expect(Locator.text(", didn't start"))
				.toExist()
				.expect(startingNote)
				.toBeAbsent()
				.click(again)
				.expectExact(RetryCode.make({ id: "code_one" }).pipe(ended))
				// on its way: the failure is off the page, and it reads as a start
				.expect(startingNote)
				.toExist()
				.expect(Locator.text(", working"))
				.toExist()
				.expect(again)
				.toBeAbsent()
				.fail(RetryCode, new Refused({ tag: "Unavailable", message: "Not now." }))
				// refused: the failure is back, with why
				.expect(again)
				.toExist()
				.expect(startingNote)
				.toBeAbsent()
				.expect(Locator.text("Not now."))
				.toExist()
				.expect(Locator.text(", didn't start"))
				.toExist()
				// tried again: the reason is cleared, and once taken it stays a start until a run attaches
				.click(again)
				.expect(Locator.text("Not now."))
				.toBeAbsent()
				.resolve(RetryCode, undefined)
				.expect(startingNote)
				.toExist()
				.expect(again)
				.toBeAbsent()
		})
	})

	it("says so when a try that was taken fails too, and offers another", () => {
		// the session as the board holds it after each move, read as the page reads it
		const board = makeBoard(memory())
		board.people.join(BEA, "Bea", person(BEA, 1))
		board.code.host(
			{ id: "code_one", title: "Fix the login bug", prompt: "Fix the login bug", model: "sonnet" },
			person(BEA, 2),
			"s1",
		)
		const now = () => {
			const session = board.code.get("code_one")
			if (session === undefined) {
				throw new Error("The session was not made.")
			}
			return {
				session,
				history: [],
				asked: null,
				discussed: [],
				issue: null,
				pullRequests: [],
				work: null,
				shown: null,
				waitsForSlot: false,
				agentOptions: null,
				context: null,
				cost: board.costs.of("code_one"),
				outside: [],
				wentOnFrom: null,
				wentOnIn: null,
			}
		}
		driven(failed, (s) => {
			s.expect(again).toExist().click(again).resolve(RetryCode, undefined)
			// taken: the board cleared the failure, and the page reads it as a start
			board.code.fail("code_one", "refused", person(BEA, 3), "f1")
			board.code.retry("code_one", person(BEA, 4), "r1")
			s.loaded("detail", now()).expect(startingNote).toExist().expect(again).toBeAbsent()
			// the host would not start it this time either: the failure is on the page again
			board.code.fail("code_one", "unreachable", person(BEA, 5), "f2")
			s.loaded("detail", now())
				.expect(startingNote)
				.toBeAbsent()
				.expect(Locator.text(", didn't start"))
				.toExist()
				.expect(again)
				.toExist()
				// and that try can be tried again: a start once more
				.click(again)
				.expectExact(RetryCode.make({ id: "code_one" }).pipe(ended))
				.expect(startingNote)
				.toExist()
				.resolve(RetryCode, undefined)
		})
	})

	it("goes on showing a start when the failure is read again before the retry lands", () => {
		const board = makeBoard(memory())
		board.people.join(BEA, "Bea", person(BEA, 1))
		board.code.host(
			{ id: "code_one", title: "Fix the login bug", prompt: "Fix the login bug", model: "sonnet" },
			person(BEA, 2),
			"s1",
		)
		failed(board)
		const session = board.code.get("code_one")
		if (session === undefined) {
			throw new Error("The session was not made.")
		}
		driven(failed, (s) => {
			// the same failure, read once more while the retry is on its way: still a start
			s.click(again)
				.expectExact(RetryCode.make({ id: "code_one" }).pipe(ended))
				.loaded("detail", {
					session,
					history: [],
					asked: null,
					discussed: [],
					issue: null,
					pullRequests: [],
					work: null,
					shown: null,
					waitsForSlot: false,
					agentOptions: null,
					context: null,
					cost: { _tag: "NotKnown" },
					outside: [],
					wentOnFrom: null,
					wentOnIn: null,
				})
				.expect(startingNote)
				.toExist()
				.expect(again)
				.toBeAbsent()
				.resolve(RetryCode, undefined)
		})
	})

	it("says its feed is lost in place of the wait, and stops once the feed speaks again", () => {
		driven(running, (s) => {
			const hears = hearing()
			s.expect(Locator.text(LOST))
				.toBeAbsent()
				.loaded("feed", hears({ _tag: "Broken" }))
				.expect(Locator.text(LOST))
				.toExist()
				.expect(HtmlLocator.role("status", { name: "Reading the session" }))
				.toBeAbsent()
				.expect(startingNote)
				.toBeAbsent()
				.loaded(
					"feed",
					hears({
						_tag: "Event",
						event: {
							seq: 1,
							id: "e1",
							type: "user.message",
							at: "2026-01-01T00:00:00Z",
							text: "Fix the login bug",
							tool: null,
							toolId: null,
							kind: null,
							isError: false,
							tokens: 0,
							change: null,
						},
					}),
				)
				.expect(Locator.text(LOST))
				.toBeAbsent()
		})
	})
})

// SEEN on a stage whose host answered 404, each of these.
const gone = (board: Board) => {
	board.code.attach("code_one", "cf_1", person(BEA, 3), "a1")
	board.code.finished("code_one", 4, "failed")
}
const finished = (board: Board) => {
	board.code.attach("code_one", "cf_1", person(BEA, 3), "a1")
	board.code.finished("code_one", 4, "finished")
}
const unreachable = (board: Board) => {
	board.code.fail("code_one", "unreachable", person(BEA, 3), "f1")
}

const planOf = (seed: (board: Board) => void) => {
	const board = makeBoard(memory())
	board.people.join(BEA, "Bea", person(BEA, 1))
	board.code.host(
		{ id: "code_one", title: "Go", prompt: "Go", model: "sonnet" },
		person(BEA, 2),
		"s1",
	)
	seed(board)
	return feedPlan(board.code.get("code_one"))
}
const sessionAt = (life: "NotStarted" | "Starting", updatedAt: number) => ({
	life:
		life === "Starting"
			? ({ _tag: "Starting" } as const)
			: ({ _tag: "NotStarted", why: "unreachable" } as const),
	updatedAt,
})

describe("a session the host cannot say more of", () => {
	const reading = HtmlLocator.role("status", { name: "Reading the session" })
	const again = HtmlLocator.role("button", { name: "Try again" })
	it("reads a feed by how its run on the host stands: one row for each", () => {
		assert.deepStrictEqual(
			[
				feedPlan(undefined),
				// no run yet, and none coming: nothing to ask for
				planOf(() => undefined),
				planOf(unreachable),
				// its run goes: followed as it goes
				planOf((board) => void board.code.attach("code_one", "cf_1", person(BEA, 3), "a1")),
				// over and still on the host: read once
				planOf(finished),
				// went away on the host: not asked for
				planOf(gone),
			],
			["none", "none", "none", "live", "whole", "gone"],
		)
	})

	it("reads a feed of a session on a machine by what runs there: one row for each", () => {
		// on a machine, one board and four sessions: a terminal's line is its terminal; an agent's
		// session says a feed kira keeps, followed while it goes and read once its machine says so
		const sql = memory()
		const machine = makeBoard(sql)
		machine.people.join(BEA, "Bea", person(BEA, 1))
		const studio = `machine_${"a".repeat(32)}`
		machine.machines.connect({ id: studio, name: "Studio" }, person(BEA, 1))
		machine.machines.saidAcp(studio, true)
		const onMachine = (id: string, harness: "codex" | "acp", placed = false, over = false) => {
			machine.code.start(
				{ id, title: "Go", machine: studio, harness: "acp" },
				person(BEA, 2),
				`s-${id}`,
			)
			if (harness === "codex") {
				inTerminal(sql, id)
			}
			if (placed) {
				machine.code.placed(id, `t-${id}`, person(BEA, 3), `p-${id}`)
			}
			if (over) {
				machine.code.told(id, "ended", person(BEA, 4), 4)
			}
			return feedPlan(machine.code.get(id))
		}
		assert.deepStrictEqual(
			[
				// a terminal on a machine: no feed, before and once it is placed
				onMachine("code_unplaced", "codex"),
				onMachine("code_placed", "codex", true),
				// an agent on a machine: followed while it goes, read once its machine says it is over
				onMachine("code_agent", "acp", true),
				onMachine("code_over", "acp", true, true),
			],
			["none", "none", "live", "whole"],
		)
	})

	it("reads only the searched turn when its original feed is gone", async () => {
		const { layer } = hosted(BEA, false, "running", (board) => {
			board.code.stood("code_one", "idle", 5)
			const due = board.said.due(5).find((line) => line.session === "code_one")
			assert.isDefined(due)
			const line = (seq: number, type: string, text: string) => ({
				id: "e" + seq,
				seq,
				type,
				text,
				at: "2026-12-14T08:00:00Z",
				tool: null,
				toolId: null,
				kind: null,
				isError: false,
				tokens: 0,
				change: null,
			})
			board.said.keep(due, [
				line(1, "user.message", "Fix the login bug"),
				line(2, "agent.message", "Earlier diagnosis"),
				line(3, "user.message", "Check the fix"),
				line(4, "agent.tool_result", "Raw output"),
				line(5, "agent.message", "All checks passed"),
			])
			board.code.finished("code_one", 6, "failed")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, { turn: "e3" })
			yield* page.expect(Locator.text("Check the fix")).toExist()
			yield* page.expect(Locator.text("All checks passed")).toExist()
			yield* page.expect(Locator.text("Earlier diagnosis")).toBeAbsent()
			yield* page.expect(Locator.text("Raw output")).toBeAbsent()
			yield* page.expect(Locator.text(FEED_GONE)).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, serverOf(Layer.succeed(HttpClient.HttpClient, silent))]),
			Effect.runPromise,
		)
	})

	it("shows what kira kept of a session whose run went away, and waits for nothing", () => {
		driven(gone, (s) => {
			s.expect(Locator.text("Fix the login bug"))
				.toExist()
				.expect(Locator.text(FEED_GONE))
				.toExist()
				.expect(reading)
				.toBeAbsent()
				.expect(
					Locator.text(
						"This session failed: it stopped running on the agent service before it finished.",
					),
				)
				.toExist()
		})
	})

	it("says once that a going session's feed broke, and stops saying so when it is back", () => {
		driven(
			(board) => void board.code.attach("code_one", "cf_1", person(BEA, 3), "a1"),
			(s) => {
				const hears = hearing()
				s.loaded("feed", hears({ _tag: "Broken" }))
					.expect(Locator.text(FEED_BROKEN))
					.toExist()
					.loaded("feed", hears({ _tag: "Mended" }))
					.expect(Locator.text(FEED_BROKEN))
					.toBeAbsent()
			},
		)
	})

	it("says a turn's commands come later, until the first is here", () => {
		driven(running, (s) => {
			const hears = hearing()
			const got = (seq: number, type: string, tool: string | null) => ({
				_tag: "Event" as const,
				event: {
					seq,
					id: `e${seq}`,
					type,
					at: "2026-01-01T00:00:01Z",
					text: "Run the tests",
					tool,
					toolId: tool,
					kind: null,
					isError: false,
					tokens: 0,
				},
			})
			s.loaded("feed", hears(got(1, "user.message", null)))
				.expect(Locator.text(COMMANDS_LATER))
				.toExist()
				.loaded("feed", hears(got(2, "agent.tool_use", "bash")))
				.expect(Locator.text(COMMANDS_LATER))
				.toBeAbsent()
		})
	})

	it("shows what kira wrote by itself as a line that opens, and its person's words as theirs", () => {
		driven(running, (s) => {
			const hears = hearing()
			const said = (seq: number, text: string, kira: CodeEvent["kira"]) => ({
				_tag: "Event" as const,
				event: {
					seq,
					id: `e${seq}`,
					type: "user.message",
					at: "2026-01-01T00:00:01Z",
					text,
					tool: null,
					toolId: null,
					kind: null,
					isError: false,
					tokens: 0,
					kira,
				},
			})
			s.loaded("feed", hears(said(1, "Build it", null)))
				.loaded(
					"feed",
					hears(said(2, "The test check failed.", { kind: "pull", line: "Failed checks on #7" })),
				)
				.expect(HtmlLocator.role("article", { name: "Turn: Failed checks on #7" }))
				.toExist()
				.expect(Locator.tag("summary"))
				.toHaveText("Failed checks on #7")
				.expect(Locator.inside(Locator.tag("details"), Locator.tag("p")))
				.toHaveText("The test check failed.")
		})
	})

	it("says under a message what kira attached for it, and names each", () => {
		driven(running, (s) => {
			const hears = hearing()
			s.loaded(
				"feed",
				hears(line(1, "user.message", "Fix the login bug"), {
					_tag: "Event" as const,
					event: {
						seq: 2,
						id: "e2",
						type: "user.message",
						at: "2026-01-01T00:00:02Z",
						text: "Fix KIR-834 and read the plan",
						tool: null,
						toolId: null,
						kind: null,
						isError: false,
						tokens: 0,
						attached: [
							{ name: "KIR-834", title: "Bots paste" },
							{ name: "doc_plan", title: "The plan" },
						],
					},
				}),
			)
				.expect(Locator.text("Fix KIR-834 and read the plan"))
				.toExist()
				.expect(Locator.tag("summary"))
				.toHaveText("Attached KIR-834, doc_plan from kira")
				.expect(Locator.inside(Locator.tag("details"), Locator.tag("p")))
				.toHaveText(/KIR-834: Bots paste/u)
		})
	})

	// KIR-835: a picture sent to a session shows itself, small, and opens whole
	it("shows a picture its person sent as the picture, with no placeholder", () => {
		driven(running, (s) => {
			const hears = hearing()
			const path = "/mnt/session/uploads/a/shot.png"
			s.loaded(
				"feed",
				hears(line(1, "user.message", "Fix the login bug"), {
					_tag: "Event" as const,
					event: {
						seq: 2,
						id: "e2",
						type: "user.message",
						at: "2026-01-01T00:00:02Z",
						text: "What is wrong here?",
						tool: null,
						toolId: null,
						kind: null,
						isError: false,
						tokens: 0,
						files: [{ name: "shot.png", size: 9, path }],
					},
				}),
			)
				.expect(Locator.text("What is wrong here?"))
				.toExist()
				.expect(HtmlLocator.role("img", { name: "shot.png" }))
				.toHaveAttribute(
					"src",
					`/api/code/sessions/code_one/attached?path=${encodeURIComponent(path)}`,
				)
				.expect(Locator.text("(a picture)", { exact: false }))
				.toBeAbsent()
		})
	})

	it("says in plain words that the model did not answer, the service's own words behind a line", () => {
		driven(running, (s) => {
			const hears = hearing()
			s.loaded(
				"feed",
				hears(line(1, "user.message", "Fix the login bug"), {
					_tag: "Event" as const,
					event: {
						seq: 2,
						id: "e2",
						type: "session.error",
						at: "2026-01-01T00:00:02Z",
						text: "Anthropic returned 404: Connection error.",
						tool: null,
						toolId: null,
						kind: "model_request_failed_error",
						isError: false,
						tokens: 0,
					},
				}),
			)
				.expect(Locator.text("The model service didn't answer. Try again."))
				.toExist()
				.expect(Locator.text("Anthropic returned 404: Connection error."))
				.toExist()
				.expect(HtmlLocator.role("button", { name: "Try again" }))
				.toBeAbsent()
		})
	})

	it("keeps the conversation on the page when its run goes away while it is open", () => {
		driven(running, (s) => {
			const hears = hearing()
			s.loaded(
				"feed",
				hears(
					line(1, "user.message", "Fix the login bug"),
					line(2, "agent.message", "Found the bug."),
				),
			)
				.expect(Locator.text("Found the bug."))
				.toExist()
				.loaded("detail", detailAt(gone))
				// nothing more is asked for, and what was heard stays
				.keepPending("feed")
				.expect(Locator.text("Found the bug."))
				.toExist()
		})
	})

	it("still reads a session that finished, and says so when the agent service has it no more", () => {
		driven(finished, (s) => {
			s.expect(reading).toExist().expect(Locator.text(FEED_GONE)).toBeAbsent()
			s.loaded("feed", hearing()({ _tag: "Gone" }))
				.expect(Locator.text(FEED_GONE))
				.toExist()
				.expect(reading)
				.toBeAbsent()
		})
	})

	it("blames the host, not the model or the keys, for a start the host was not reached for", () => {
		driven(unreachable, (s) => {
			s.expect(Locator.text("The agent service could not be reached. Try again in a moment."))
				.toExist()
				.expect(Locator.text("The model may not be available to your keys."))
				.toBeAbsent()
		})
	})

	it("says how a retry stands: one row for each", () => {
		const retrying = { _tag: "Retrying", from: 3 } as const
		assert.deepStrictEqual(
			[
				retryOf({ _tag: "Idle" }, sessionAt("NotStarted", 3)),
				retryOf({ _tag: "ConfirmingEnd" }, sessionAt("NotStarted", 3)),
				// asked, and the failure being retried is still what is read
				retryOf(retrying, sessionAt("NotStarted", 3)),
				// taken: the failure is cleared
				retryOf(retrying, sessionAt("Starting", 4)),
				// a new failure since: that try is over
				retryOf(retrying, sessionAt("NotStarted", 5)),
			],
			["none", "none", "under way", "under way", "failed again"],
		)
	})

	it("shows a retry as tried: trying while it is, and tried again when it fails again", () => {
		const board = makeBoard(memory())
		board.people.join(BEA, "Bea", person(BEA, 1))
		board.code.host(
			{ id: "code_one", title: "Fix the login bug", prompt: "Fix the login bug", model: "sonnet" },
			person(BEA, 2),
			"s1",
		)
		unreachable(board)
		board.code.retry("code_one", person(BEA, 4), "r1")
		board.code.fail("code_one", "unreachable", person(BEA, 5), "f2")
		const session = board.code.get("code_one")
		if (session === undefined) {
			throw new Error("The session was not made.")
		}
		const words = "The agent service could not be reached. Try again in a moment."
		driven(unreachable, (s) => {
			s.expect(Locator.text(words))
				.toExist()
				.click(again)
				.expect(HtmlLocator.role("status", { name: "Trying again" }))
				.toExist()
				.expect(Locator.text(words))
				.toBeAbsent()
				.resolve(RetryCode, undefined)
				// the host was not reached this time either
				.loaded("detail", {
					session,
					history: [],
					asked: null,
					discussed: [],
					issue: null,
					pullRequests: [],
					work: null,
					shown: null,
					waitsForSlot: false,
					agentOptions: null,
					context: null,
					cost: { _tag: "NotKnown" },
					outside: [],
					wentOnFrom: null,
					wentOnIn: null,
				})
				.expect(HtmlLocator.role("status", { name: "Trying again" }))
				.toBeAbsent()
				.expect(Locator.text(`Tried again just now: ${words}`))
				.toExist()
				.expect(again)
				.toExist()
		})
	})

	it("does not tell its person to wait for an agent that is not coming", async () => {
		const { layer } = hosted(BEA, true)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page
				.expect(Locator.text("This session didn't start. Try again above, or start a new session."))
				.toExist()
			yield* page.expect(again).toExist()
			yield* page.expect(Locator.text("Wait for the agent to start.")).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, serverOf(FetchHttpClient.layer)]),
			Effect.runPromise,
		)
	})
})

const LANDING_HEAD = "d".repeat(40)
/** A feed of one turn that changed a file and came to rest, and what was posted to the server. */
const rested = () => {
	const posted: Array<{ readonly id: string; readonly text: string | null }> = []
	const events = [
		raw(1, "user.message", "Fix the login bug", null),
		raw(2, "session.status_running", "", null),
		{
			...raw(3, "agent.tool_use", "src/login.ts", "edit"),
			kind: "write",
			change: {
				path: "src/login.ts",
				edits: [{ before: "", after: "one\n" }],
				whole: true,
				cut: false,
			},
		},
		raw(4, "session.status_idle", "end_turn", null),
	]
	const client = HttpClient.make((request) => {
		const url = new URL(request.url, "http://kira")
		const after = Number(url.searchParams.get("after") ?? "0")
		const body = events
			.flatMap((event) =>
				event.seq > after ? [`data: ${JSON.stringify({ _tag: "Event", event })}\n\n`] : [],
			)
			.join("")
		return Effect.succeed(
			HttpClientResponse.fromWeb(
				request,
				new Response(body, { headers: { "content-type": "text/event-stream" } }),
			),
		)
	}).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://kira")))
	// what the page sends its agent, as the server would be asked it
	const sends = SendCode.toLayer(
		Effect.succeed((asked: { readonly id: string; readonly text: string | null }) =>
			Effect.sync(() => {
				posted.push(asked)
				return null
			}),
		),
	)
	return { client, posted, sends }
}
/** Its project, with a repository; with a vault or without. */
const inProject =
	(vaults: string | null, owner: string = BEA) =>
	(board: Board) => {
		const bea = person(BEA, 2)
		board.projects.create({ id: "p1", title: "Web", code: true }, bea, "p1")
		board.projects.edit("p1", "repo", null, "https://github.com/acme/web", bea, "p1r")
		if (vaults !== null) {
			board.projects.edit("p1", "vaults", null, vaults, bea, "p1v")
		}
		board.code.edit("code_one", "project", null, "p1", person(owner, 3), "e1")
	}
describe("what a session may spend", () => {
	const FIVE = 5_000_000
	const button = (name: string) => HtmlLocator.role("button", { name })
	const amount = HtmlLocator.role("textbox", { name: LIMIT_LABEL })
	/** A session with a $5 limit the service knows, that cost $4.90 and was stopped for it. */
	const stopped = (stop: "reached" | "unpriced" | null, owner = BEA) =>
		hosted(owner, false, "running", (board) => {
			const at = Date.now()
			board.code.edit("code_one", "spend_limit", null, FIVE, person(owner, at), "l1")
			board.spendLimits.told("code_one", FIVE, at)
			board.code.stood("code_one", "working", at + 1)
			board.code.stood("code_one", "idle", at + 2, "host", { stop, at: at + 2 })
			board.costs.keep("code_one", [{ turn: 1, micros: 4_900_000, unpriced: 0, at }])
		})
	/** What the page sent the agent, and a list of what waits. */
	const sending = (waiting: ReadonlyArray<WaitingOne> = []) => {
		const said: Array<string | null> = []
		const layer = Layer.mergeAll(
			SendCode.toLayer(
				Effect.succeed(({ text }: { readonly text: string | null }) =>
					Effect.sync(() => {
						said.push(text)
						return null
					}),
				),
			),
			CodeWaitingList.toLayer(Effect.succeed(() => Effect.succeed(waiting))),
			serverOf(Layer.succeed(HttpClient.HttpClient, silent)),
		)
		return { said, layer }
	}
	it("keeps the previous limit until a valid amount is saved", async () => {
		const { board, layer } = stopped(null)
		const { layer: sends } = sending()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.click(button("Cost $4.90 of $5.00"))
			for (const text of ["1,50", "$", ","]) {
				yield* page.type(amount, text)
				yield* page.click(button("Save"))
				yield* page.expect(amount).toHaveValue(text)
				yield* page.expect(Locator.text("Use a period for cents", { exact: false })).toExist()
				assert.strictEqual(board.code.get("code_one")?.spend_limit, FIVE)
			}
			yield* page.type(amount, "1.50")
			yield* page.click(button("Save"))
			assert.strictEqual(board.code.get("code_one")?.spend_limit, 1_500_000)
			yield* page.click(button("Cost $4.90 of $1.50"))
			yield* page.type(amount, "1,234.56")
			yield* page.click(button("Save"))
			assert.strictEqual(board.code.get("code_one")?.spend_limit, 1_234_560_000)
		}).pipe(Effect.scoped, Effect.provide([layer, sends]), Effect.runPromise)
	})

	it("is beside its cost, and its person sets and removes it there", async () => {
		const { board, layer } = stopped(null)
		const { said, layer: sends } = sending()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.click(button("Cost $4.90 of $5.00"))
			yield* page.expect(amount).toHaveValue("5")
			yield* page.expect(Locator.text(LIMIT_NOTE)).toExist()
			yield* page.type(amount, "12.50")
			yield* page.click(button("Save"))
			yield* page.expect(button("Cost $4.90 of $12.50")).toExist()
			yield* page.expect(amount).toBeAbsent()
			assert.strictEqual(board.code.get("code_one")?.spend_limit, 12_500_000)
			yield* page.click(button("Cost $4.90 of $12.50"))
			yield* page.click(button("Remove the limit"))
			yield* page.expect(button("Cost $4.90 · Set a limit")).toExist()
			assert.isNull(board.code.get("code_one")?.spend_limit)
			// setting one is no message to the agent
			assert.deepStrictEqual(said, [])
		}).pipe(Effect.scoped, Effect.provide([layer, sends]), Effect.runPromise)
	})

	it("reached, says so, and is raised to carry on: with a message, as nothing waits", async () => {
		const { board, layer } = stopped("reached")
		const { said, layer: sends } = sending()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page
				.expect(Locator.text("It stopped at its spending limit of $5.00.", { exact: false }))
				.toExist()
			yield* page.expect(Locator.text("Bea, needs you")).toExist()
			// twice it is offered; no more than it was would stop it at once
			yield* page.expect(amount).toHaveValue("10")
			yield* page.type(amount, "4")
			yield* page.click(button("Raise the limit and carry on"))
			yield* page.expect(Locator.text("more than $5.00", { exact: false })).toExist()
			yield* page.type(amount, "10")
			yield* page.click(button("Raise the limit and carry on"))
			yield* TestHost.settle
			assert.strictEqual(board.code.get("code_one")?.spend_limit, 2 * FIVE)
			assert.deepStrictEqual(said, [CARRY_ON])
			yield* page.expect(Locator.text("The limit is now $10.00.", { exact: false })).toExist()
		}).pipe(Effect.scoped, Effect.provide([layer, sends]), Effect.runPromise)
	})

	it("reached, is raised with no message of its own where one waits: that one carries it on", async () => {
		const { layer } = stopped("reached")
		const { said, layer: sends } = sending([
			{ id: "wait_1", text: "and the tests", at: 1, state: "Waiting", sendingAt: null },
		])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text("and the tests")).toExist()
			yield* page.click(button("Raise the limit and carry on"))
			yield* TestHost.settle
			assert.deepStrictEqual(said, [])
		}).pipe(Effect.scoped, Effect.provide([layer, sends]), Effect.runPromise)
	})

	it("that can't be checked is only removed: raising it would not help", async () => {
		const { board, layer } = stopped("unpriced")
		const { said, layer: sends } = sending()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page
				.expect(
					Locator.text("A request had no price, so the limit can't be checked.", {
						exact: false,
					}),
				)
				.toExist()
			yield* page.expect(button("Raise the limit and carry on")).toBeAbsent()
			yield* page.click(button("Remove the limit and carry on"))
			yield* TestHost.settle
			assert.isNull(board.code.get("code_one")?.spend_limit)
			assert.deepStrictEqual(said, [CARRY_ON])
		}).pipe(Effect.scoped, Effect.provide([layer, sends]), Effect.runPromise)
	})

	it("is everyone's to read and its person's alone to change", async () => {
		const { layer } = stopped("reached", ADA)
		const { layer: sends } = sending()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text("Cost $4.90 of $5.00")).toExist()
			yield* page.expect(Locator.text("Only Ada can raise the limit.", { exact: false })).toExist()
			yield* page.expect(button("Raise the limit and carry on")).toBeAbsent()
			yield* page.expect(button("Cost $4.90 of $5.00")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide([layer, sends]), Effect.runPromise)
	})
})

describe("a message that could not be sent", () => {
	it("stays in the field with why, and goes once a send is taken", async () => {
		const { layer } = hosted(BEA, false, "running", inProject("vault_1"))
		const { client } = rested()
		const field = HtmlLocator.role("combobox", { name: "Message the agent" })
		// refused the first time (the connection dropped), taken the second
		let asked = 0
		const sends = SendCode.toLayer(
			Effect.succeed(() =>
				Effect.suspend(() => {
					asked += 1
					return asked === 1 ? Effect.fail("Couldn't reach the server.") : Effect.succeed(null)
				}),
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.type(field, "Rename the helper and keep its tests green")
			yield* page.keydown(field, "Enter")
			// the words are still the person's to send again, and the page says why they did not go
			yield* page.expect(field).toHaveValue("Rename the helper and keep its tests green")
			yield* page.expect(Locator.text("Couldn't reach the server.", { exact: false })).toExist()
			yield* page.keydown(field, "Enter")
			yield* page.expect(field).toHaveValue("")
			assert.strictEqual(asked, 2)
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, sends, serverOf(Layer.succeed(HttpClient.HttpClient, client))]),
			Effect.runPromise,
		)
	})
})

describe("a message sent while the agent works", () => {
	/** What the page sent, with how: each message's words and whether it steers or waits. */
	const sendsOf = (note: string | null = null) => {
		const posted: Array<{ readonly text: string | null; readonly how: string | null }> = []
		const layer = SendCode.toLayer(
			Effect.succeed(({ text, how }) =>
				Effect.sync(() => {
					posted.push({ text, how: how ?? null })
					return note
				}),
			),
		)
		return { posted, layer }
	}
	const field = HtmlLocator.role("combobox", { name: "Message the agent" })
	/** A feed of a turn begun and not over: the agent works. */
	const working = () =>
		serving([
			raw(1, "user.message", "Fix the login bug", null),
			raw(2, "session.status_running", "", null),
		])

	it("steers it on Enter and waits its turn on Cmd or Ctrl+Enter, and says which in the box", async () => {
		const { layer } = hosted(BEA, false, "running", inProject("vault_1"))
		const client = working()
		const { posted, layer: sends } = sendsOf()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(HtmlLocator.placeholder("Tell it something now…")).toExist()
			yield* page.expect(Locator.text("Cmd or Ctrl+Enter queues it")).toExist()
			yield* page.type(field, "Use the other helper")
			yield* page.keydown(field, "Enter")
			yield* page.type(field, "Then update the docs")
			yield* page.keydown(field, "Enter", { meta: true })
			yield* page.type(field, "And the changelog")
			yield* page.keydown(field, "Enter", { ctrl: true })
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, sends, serverOf(Layer.succeed(HttpClient.HttpClient, client))]),
			Effect.runPromise,
		)
		assert.deepStrictEqual(posted, [
			{ text: "Use the other helper", how: "steer" },
			{ text: "Then update the docs", how: "queue" },
			{ text: "And the changelog", how: "queue" },
		])
	})

	it("has a button for each, for a screen with no such keys", async () => {
		const { layer } = hosted(BEA, false, "running", inProject("vault_1"))
		const client = working()
		const { posted, layer: sends } = sendsOf()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.type(field, "Use the other helper")
			yield* page.click(HtmlLocator.role("button", { name: "Steer" }))
			yield* page.type(field, "Then update the docs")
			yield* page.click(HtmlLocator.role("button", { name: "Queue" }))
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, sends, serverOf(Layer.succeed(HttpClient.HttpClient, client))]),
			Effect.runPromise,
		)
		assert.deepStrictEqual(posted, [
			{ text: "Use the other helper", how: "steer" },
			{ text: "Then update the docs", how: "queue" },
		])
	})

	// SEEN: a turn seven minutes into one long command read "Working · 7s" after a reload: it was
	// timed to the last thing the agent did, and counted on from there
	it("times a turn at work to now, not to the last thing it did", async () => {
		const { layer } = hosted(BEA, false, "running", inProject("vault_1"))
		await Effect.gen(function* () {
			yield* TestClock.setTime(Date.parse("2026-01-01T00:07:00Z"))
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text("Working · 7m", { exact: false })).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide([
				layer,
				serverOf(Layer.succeed(HttpClient.HttpClient, working())),
				TestClock.layer(),
			]),
			Effect.runPromise,
		)
	})

	it("swaps the two for a person who chose it, and keeps the choice", async () => {
		const { layer } = hosted(BEA, false, "running", inProject("vault_1"))
		const client = working()
		const { posted, layer: sends } = sendsOf()
		// what this browser kept from an earlier visit, and what it keeps now
		const kept = new Map<string, string>([["code-enter", "queue"]])
		Object.defineProperty(globalThis, "localStorage", {
			configurable: true,
			value: {
				getItem: (key: string) => kept.get(key) ?? null,
				setItem: (key: string, value: string) => void kept.set(key, value),
			},
		})
		try {
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Page, {})
				yield* page.expect(HtmlLocator.placeholder("Queue another message…")).toExist()
				yield* page.type(field, "When you are done, add a test")
				yield* page.keydown(field, "Enter")
				yield* page.type(field, "Stop, do this instead")
				yield* page.keydown(field, "Enter", { meta: true })
				// the person swaps them again from the page
				yield* page.click(HtmlLocator.role("button", { name: "Enter steers instead" }))
				yield* page.type(field, "Now Enter steers")
				yield* page.keydown(field, "Enter")
			}).pipe(
				Effect.scoped,
				Effect.provide([layer, sends, serverOf(Layer.succeed(HttpClient.HttpClient, client))]),
				Effect.runPromise,
			)
		} finally {
			Reflect.deleteProperty(globalThis, "localStorage")
		}
		assert.deepStrictEqual(posted, [
			{ text: "When you are done, add a test", how: "queue" },
			{ text: "Stop, do this instead", how: "steer" },
			{ text: "Now Enter steers", how: "steer" },
		])
		assert.strictEqual(kept.get("code-enter"), "steer")
	})

	it("keeps the words and the picture in the box when a picture is sent to wait, and says why", async () => {
		const { layer } = hosted(BEA, false, "running", inProject("vault_1"))
		const client = working()
		const why =
			"A picture can't wait for its turn. Send it with Steer, or once the agent has finished."
		const sends = SendCode.toLayer(
			Effect.succeed(({ how, files = [] }) =>
				how === "queue" && files.length > 0 ? Effect.fail(why) : Effect.succeed(null),
			),
		)
		const shot = new File([Uint8Array.from([137, 80, 78, 71])], "shot.png", { type: "image/png" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.change(HtmlLocator.label("Attach files"), { files: [shot] })
			yield* page.type(field, "Look at this when you are done")
			yield* page.keydown(field, "Enter", { meta: true })
			yield* page.expect(Locator.text(why)).toExist()
			// nothing lost: the words are still there, and so is the picture
			yield* page.expect(field).toHaveValue("Look at this when you are done")
			yield* page.expect(Locator.text("shot.png", { exact: false })).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, sends, serverOf(Layer.succeed(HttpClient.HttpClient, client))]),
			Effect.runPromise,
		)
	})

	it("says so when the agent service could only queue it", async () => {
		const { layer } = hosted(BEA, false, "running", inProject("vault_1"))
		const client = working()
		const { layer: sends } = sendsOf(
			"The agent service can't steer a turn yet, so your message waits.",
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.type(field, "Use the other helper")
			yield* page.keydown(field, "Enter")
			yield* page
				.expect(Locator.text("The agent service can't steer a turn yet, so your message waits."))
				.toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, sends, serverOf(Layer.succeed(HttpClient.HttpClient, client))]),
			Effect.runPromise,
		)
	})
})

describe("what waits for the agent, above the box", () => {
	const field = HtmlLocator.role("combobox", { name: "Message the agent" })
	const waiting = (more: Partial<WaitingOne> = {}): WaitingOne => ({
		id: "wait_1",
		text: "when you are done, add a test",
		at: 1,
		state: "Waiting",
		sendingAt: null,
		...more,
	})
	/** The page's reads and commands of what waits, as a server would answer them. */
	const served = (
		list: ReadonlyArray<WaitingOne>,
		takeBack: (id: string) => Effect.Effect<void, string>,
	) => {
		const taken: Array<string> = []
		const sent: Array<string> = []
		const layer = Layer.mergeAll(
			CodeWaitingList.toLayer(Effect.succeed(() => Effect.succeed(list))),
			TakeBackWaiting.toLayer(
				Effect.succeed(({ waiting: id }: { readonly waiting: string }) =>
					Effect.andThen(
						Effect.sync(() => void taken.push(id)),
						takeBack(id),
					),
				),
			),
			SendWaitingNow.toLayer(
				Effect.succeed(({ waiting: id }: { readonly waiting: string }) =>
					Effect.sync(() => void sent.push(id)),
				),
			),
		)
		return { layer, taken, sent }
	}

	it("lists each message in order, with a way to take it back", async () => {
		const { layer } = hosted(BEA, false, "running", inProject("vault_1"))
		const { client } = rested()
		const waits = served(
			[waiting(), waiting({ id: "wait_2", text: "and update the docs" })],
			() => Effect.void,
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text("2 waiting for the agent to finish:")).toExist()
			yield* page.expect(Locator.text("when you are done, add a test")).toExist()
			yield* page.click(
				HtmlLocator.role("button", { name: "Take back: when you are done, add a test" }),
			)
			yield* TestHost.settle
			yield* page.expect(field).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, waits.layer, serverOf(Layer.succeed(HttpClient.HttpClient, client))]),
			Effect.runPromise,
		)
		assert.deepStrictEqual(waits.taken, ["wait_1"])
	})

	it("says, when it is gone, that the agent has it", async () => {
		const { layer } = hosted(BEA, false, "running", inProject("vault_1"))
		const { client } = rested()
		const waits = served([waiting()], () =>
			Effect.fail("It isn't waiting any more: the agent has it."),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.click(
				HtmlLocator.role("button", { name: "Take back: when you are done, add a test" }),
			)
			yield* TestHost.settle
			yield* page.expect(Locator.text("It isn't waiting any more: the agent has it.")).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, waits.layer, serverOf(Layer.succeed(HttpClient.HttpClient, client))]),
			Effect.runPromise,
		)
	})

	it("says one that may have been sent, and sends it again or deletes it, as its person says", async () => {
		const { layer } = hosted(BEA, false, "running", inProject("vault_1"))
		const { client } = rested()
		// claimed long ago and never heard of: the clock of these tests stands at 0
		const waits = served(
			[waiting({ state: "Sending", sendingAt: -(UNSURE_AFTER + 1) })],
			() => Effect.void,
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text("It may have been sent already.", { exact: false })).toExist()
			yield* page.click(
				HtmlLocator.role("button", { name: "Send again: when you are done, add a test" }),
			)
			yield* TestHost.settle
			yield* page.click(
				HtmlLocator.role("button", { name: "Delete: when you are done, add a test" }),
			)
			yield* TestHost.settle
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, waits.layer, serverOf(Layer.succeed(HttpClient.HttpClient, client))]),
			Effect.runPromise,
		)
		assert.deepStrictEqual([waits.sent, waits.taken], [["wait_1"], ["wait_1"]])
	})

	it("stays on the page, unsent, to copy, when the session is over", async () => {
		const { layer } = hosted(BEA, false, "ended", inProject("vault_1"))
		const waits = served([waiting()], () => Effect.void)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text("These were written for the agent and not sent:")).toExist()
			yield* page.expect(Locator.text("when you are done, add a test")).toExist()
			yield* page
				.expect(HtmlLocator.role("button", { name: "Copy: when you are done, add a test" }))
				.toExist()
			yield* page
				.expect(HtmlLocator.role("button", { name: "Take back: when you are done, add a test" }))
				.toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, waits.layer, serverOf(Layer.succeed(HttpClient.HttpClient, silent))]),
			Effect.runPromise,
		)
	})
})

describe("pictures with a message to its running agent", () => {
	/** A one-pixel PNG. */
	const DOT =
		"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYPgPAAEDAQAIicLsAAAAAElFTkSuQmCC"
	const shot = () =>
		new File([Uint8Array.from(atob(DOT), (char) => char.charCodeAt(0))], "shot.png", {
			type: "image/png",
		})
	/** What a message is sent as, and nothing else. */
	const SentBody = Schema.Struct({
		text: Schema.String,
		pictures: Schema.optional(
			Schema.Array(Schema.Struct({ mediaType: Schema.String, data: Schema.String })),
		),
		attached: Schema.optional(
			Schema.Array(Schema.Struct({ name: Schema.String, size: Schema.Int, path: Schema.String })),
		),
		said: Schema.String,
	})
	const readSent = Schema.decodeUnknownSync(Schema.fromJsonString(SentBody), {
		onExcessProperty: "error",
	})

	it("sends the next picture after a delayed send with or without its own picture", async () => {
		for (const first of [[], [shot()]]) {
			const { layer } = hosted(BEA, false, "running", inProject("vault_1"))
			const { client } = rested()
			const field = HtmlLocator.role("combobox", { name: "Message the agent" })
			const attach = HtmlLocator.label("Attach files")
			const posted: Array<ReadonlyArray<File>> = []
			const gate = Deferred.makeUnsafe<null>()
			const sends = SendCode.toLayer(
				Effect.succeed(({ files = [] }) => {
					posted.push(files)
					return Deferred.await(gate)
				}),
			)
			const second = shot()
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Page, {})
				if (first.length > 0) {
					yield* page.change(attach, { files: first })
				}
				yield* page.type(field, "First")
				yield* page.keydown(field, "Enter")
				yield* page.change(attach, { files: [second] })
				yield* Deferred.succeed(gate, null)
				yield* TestHost.settle
				yield* page.keydown(field, "Enter")
				yield* TestHost.settle
			}).pipe(
				Effect.scoped,
				Effect.provide([layer, sends, serverOf(Layer.succeed(HttpClient.HttpClient, client))]),
				Effect.runPromise,
			)
			assert.lengthOf(posted, 2)
			assert.strictEqual(posted[0]?.[0], first[0])
			assert.strictEqual(posted[1]?.[0], second)
		}
	})

	it("puts a refused picture back without resurrecting a removed next picture", async () => {
		const { layer } = hosted(BEA, false, "running", inProject("vault_1"))
		const { client } = rested()
		const field = HtmlLocator.role("combobox", { name: "Message the agent" })
		const attach = HtmlLocator.label("Attach files")
		const posted: Array<ReadonlyArray<File>> = []
		const gate = Deferred.makeUnsafe<null, string>()
		const sends = SendCode.toLayer(
			Effect.succeed(({ files = [] }) => {
				posted.push(files)
				return posted.length === 1 ? Deferred.await(gate) : Effect.succeed(null)
			}),
		)
		const first = shot()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.change(attach, { files: [first] })
			yield* page.keydown(field, "Enter")
			yield* page.change(attach, { files: [shot()] })
			yield* page.click(HtmlLocator.role("button", { name: "Remove shot.png" }))
			yield* Deferred.fail(gate, "Try again")
			yield* TestHost.settle
			yield* page.keydown(field, "Enter")
			yield* TestHost.settle
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, sends, serverOf(Layer.succeed(HttpClient.HttpClient, client))]),
			Effect.runPromise,
		)
		assert.lengthOf(posted, 2)
		assert.lengthOf(posted[1] ?? [], 1)
		assert.strictEqual(posted[1]?.[0], first)
	})

	it("go with the words, or alone, and are let go of once the message is taken", async () => {
		const { layer } = hosted(BEA, false, "running", inProject("vault_1"))
		const { client } = rested()
		const field = HtmlLocator.role("combobox", { name: "Message the agent" })
		const posted: Array<{ readonly text: string | null; readonly files: ReadonlyArray<string> }> =
			[]
		const sends = SendCode.toLayer(
			Effect.succeed(({ text, files = [] }) =>
				Effect.sync(() => {
					posted.push({ text, files: files.map((file) => file.name) })
					return null
				}),
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.change(HtmlLocator.label("Attach files"), { files: [shot()] })
			yield* page.type(field, "Why does the button sit here?")
			yield* page.keydown(field, "Enter")
			yield* page.change(HtmlLocator.label("Attach files"), { files: [shot()] })
			yield* page.keydown(field, "Enter")
			// a message with no picture picked goes as words alone
			yield* page.type(field, "and now?")
			yield* page.keydown(field, "Enter")
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, sends, serverOf(Layer.succeed(HttpClient.HttpClient, client))]),
			Effect.runPromise,
		)
		assert.deepStrictEqual(posted, [
			{ text: "Why does the button sit here?", files: ["shot.png"] },
			{ text: "", files: ["shot.png"] },
			{ text: "and now?", files: [] },
		])
	})

	it("are sent to the server as the bot chat sends them; words alone as before", async () => {
		const { layer } = hosted(BEA, false, "running", inProject("vault_1"))
		const { client } = rested()
		const field = HtmlLocator.role("combobox", { name: "Message the agent" })
		const bodies: Array<typeof SentBody.Type> = []
		// the server as the page's sends meet it: each message's body kept, each taken
		const server = HttpClient.make((request) =>
			Effect.sync(() => {
				// a picture is given to the session as a file first, and then named in the message
				if (request.url.endsWith("/uploads")) {
					return HttpClientResponse.fromWeb(
						request,
						Response.json({ path: "/mnt/session/uploads/a/shot.png", size: 4 }),
					)
				}
				if (request.body._tag === "Uint8Array") {
					bodies.push(readSent(new TextDecoder().decode(request.body.body)))
				}
				return HttpClientResponse.fromWeb(request, new Response(null, { status: 204 }))
			}),
		).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://kira")))
		// fresh: the world's own is built on its client, and a layer is otherwise built once
		const sends = Layer.fresh(SendCode.layer).pipe(
			Layer.provide(serverOf(Layer.succeed(HttpClient.HttpClient, server))),
			Layer.provide(layer),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.change(HtmlLocator.label("Attach files"), { files: [shot()] })
			yield* page.type(field, "Look")
			yield* page.keydown(field, "Enter")
			yield* page.type(field, "and this")
			yield* page.keydown(field, "Enter")
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, sends, serverOf(Layer.succeed(HttpClient.HttpClient, client))]),
			Effect.runPromise,
		)
		const [look, and] = bodies
		assert.deepStrictEqual(bodies, [
			{
				text: "Look",
				pictures: [{ mediaType: "image/png", data: DOT }],
				attached: [{ name: "shot.png", size: 4, path: "/mnt/session/uploads/a/shot.png" }],
				said: look?.said ?? "",
			},
			{ text: "and this", said: and?.said ?? "" },
		])
		// each has a name of its own, by which one that arrives twice is taken once
		assert.notStrictEqual(look?.said, and?.said)
	})
})

describe("How a hosted session's work lands", () => {
	const lands = HtmlLocator.role("status", { name: "How it lands" })

	it("says its work is on its branch with no pull request, and one press asks its agent for one", async () => {
		const { layer } = hosted(BEA, false, "running", inProject("vault_1"))
		const { client, posted, sends } = rested()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page
				.expect(lands)
				.toHaveText(/Its work is on its own branch\. No pull request is open for it\./u)
			yield* page
				.expect(HtmlLocator.role("link", { name: "Open it yourself on acme/web" }))
				.toHaveAttribute("href", "https://github.com/acme/web/compare/kira/code_one?expand=1")
			// the next step has a place of its own, so that on a phone the title keeps its line: End
			// session stays with the title, and the panels' buttons are their own row
			yield* page
				.expect(
					Locator.inside(
						HtmlLocator.role("group", { name: "Next step" }),
						HtmlLocator.role("button", { name: "Open a pull request" }),
					),
				)
				.toExist()
			yield* page
				.expect(
					Locator.inside(
						HtmlLocator.role("group", { name: "Next step" }),
						HtmlLocator.role("button", { name: "End session" }),
					),
				)
				.toBeAbsent()
			yield* page
				.expect(
					Locator.inside(
						HtmlLocator.role("group", { name: "Panels" }),
						HtmlLocator.role("button", { name: /^Changes/u }),
					),
				)
				.toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Open a pull request" }))
			yield* page.type(HtmlLocator.role("textbox", { name: "Title" }), "Stop the login loop")
			yield* page.click(HtmlLocator.role("checkbox", { name: "Open it as a draft" }))
			yield* page.click(HtmlLocator.role("button", { name: "Ask its agent" }))
			assert.deepStrictEqual(
				posted.map((each) => each.id),
				["code_one"],
			)
			assert.match(
				posted[0]?.text ?? "",
				/^Open a draft pull request for your branch kira\/code_one .* Use this title exactly: "Stop the login loop"\./u,
			)
			// asked, and not yet answered: nothing to press twice
			yield* page.expect(HtmlLocator.role("button", { name: "Open a pull request" })).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide([
				Layer.merge(layer, sends),
				serverOf(Layer.succeed(HttpClient.HttpClient, client)),
			]),
			Effect.runPromise,
		)
	})

	it("offers no press that cannot work: no vault, someone else's session", async () => {
		for (const [owner, vaults, words] of [
			[
				BEA,
				null,
				/its agent can't open a pull request: this project gives its sessions no access to its repository/u,
			],
			[ADA, "vault_1", /No pull request is open for it\./u],
		] as const) {
			const { layer } = hosted(owner, false, "running", inProject(vaults, owner))
			const { client, sends } = rested()
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Page, {})
				yield* page.expect(lands).toHaveText(words)
				yield* page.expect(HtmlLocator.role("button", { name: "Open a pull request" })).toBeAbsent()
				// the code host's own page is there for whoever may use it
				yield* page
					.expect(HtmlLocator.role("link", { name: "Open it yourself on acme/web" }))
					.toExist()
			}).pipe(
				Effect.scoped,
				Effect.provide([
					Layer.merge(layer, sends),
					serverOf(Layer.succeed(HttpClient.HttpClient, client)),
				]),
				Effect.runPromise,
			)
		}
	})

	it("shows its pull request once one is open, and asks its agent to fix the checks that fail by name", async () => {
		const { layer } = hosted(BEA, false, "running", (board) => {
			inProject("vault_1")(board)
			board.pullRequests.seen(
				{
					repo: "acme/web",
					number: 7,
					title: "Make login work",
					url: "https://github.com/acme/web/pull/7",
					state: "open",
					body: "",
					branch: "kira/code_one",
					head: LANDING_HEAD,
				},
				3,
			)
			board.pullRequests.checked(
				{
					repo: "acme/web",
					sha: LANDING_HEAD,
					name: "lint",
					status: "completed",
					conclusion: "failure",
					url: "https://github.com/acme/web/runs/1",
				},
				4,
			)
		})
		const { client, posted, sends } = rested()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(lands).toHaveText(/Pull request #7 is open, checks failing\./u)
			yield* page.expect(HtmlLocator.role("button", { name: "Open a pull request" })).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Fix the checks" }))
			assert.deepStrictEqual(
				posted.map((each) => each.text),
				[
					"These checks are failing on your pull request #7: lint. Find out why, fix it on your branch kira/code_one, and push.",
				],
			)
		}).pipe(
			Effect.scoped,
			Effect.provide([
				Layer.merge(layer, sends),
				serverOf(Layer.succeed(HttpClient.HttpClient, client)),
			]),
			Effect.runPromise,
		)
	})

	/** Its pull request, going into main, with one check as given. */
	const opened = (check: "passed" | "running") => (board: Board) => {
		inProject("vault_1")(board)
		board.pullRequests.seen(
			{
				repo: "acme/web",
				number: 7,
				title: "Make login work",
				url: "https://github.com/acme/web/pull/7",
				state: "open",
				body: "",
				branch: "kira/code_one",
				head: LANDING_HEAD,
			},
			3,
		)
		board.pullRequests.checked(
			{
				repo: "acme/web",
				sha: LANDING_HEAD,
				name: "lint",
				status: check === "passed" ? "completed" : "in_progress",
				conclusion: check === "passed" ? "success" : null,
				url: null,
			},
			4,
		)
	}
	const NOW = {
		repo: "acme/web",
		number: 7,
		stands: "open",
		into: "release",
		head: "e".repeat(40),
		checks: "passing",
	}
	/** The page with its reads and presses of Merge caught: the code host says `now`, or can't be read. */
	const merging = (
		now: (typeof NOW & { readonly later?: string }) | null,
		pressed = new Response(null, { status: 204 }),
		waitForRead: () => Effect.Effect<void> = () => Effect.void,
	) => {
		const { layer } = hosted(BEA, false, "running", opened("passed"))
		const { client } = rested()
		const bodies: Array<unknown> = []
		const server = HttpClient.make((request) =>
			Effect.sync(() => {
				if (request.method === "GET") {
					return HttpClientResponse.fromWeb(
						request,
						now === null
							? Response.json(
									{ error: "GitHub couldn't be read. It can't be merged from here." },
									{ status: 502 },
								)
							: Response.json(now),
					)
				}
				if (request.body._tag === "Uint8Array") {
					bodies.push(JSON.parse(new TextDecoder().decode(request.body.body)))
				}
				return HttpClientResponse.fromWeb(request, pressed)
			}),
		).pipe(
			HttpClient.tap(({ request }) => (request.method === "GET" ? waitForRead() : Effect.void)),
			HttpClient.mapRequest(HttpClientRequest.prependUrl("http://kira")),
		)
		const merges = Layer.fresh(Layer.merge(MergePull.layer, LookAtPull.layer)).pipe(
			Layer.provide(serverOf(Layer.succeed(HttpClient.HttpClient, server))),
			Layer.provide(layer),
		)
		return {
			bodies,
			layers: Layer.mergeAll(layer, merges, serverOf(Layer.succeed(HttpClient.HttpClient, client))),
		}
	}
	const press = (name: string) => HtmlLocator.role("button", { name })
	/** the button of that name in the open question, not the header's */
	const answered = (name: string) =>
		Locator.inside(HtmlLocator.role("dialog", { name: /^Merge/u }), press(name))

	it("ignores the canceled lookup when Merge is opened again", async () => {
		const first = Deferred.makeUnsafe<void>()
		const second = Deferred.makeUnsafe<void>()
		let reads = 0
		const waitForRead = () => Deferred.await(++reads === 1 ? first : second)
		const { bodies, layers } = merging(NOW, undefined, waitForRead)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.click(press("Merge"))
			yield* page.click(press("Cancel"))
			yield* page.click(press("Merge"))
			yield* Deferred.succeed(first, undefined)
			yield* TestHost.settle
			yield* page.expect(Locator.text("Reading it from GitHub…")).toExist()
			yield* Deferred.succeed(second, undefined)
			yield* TestHost.settle
			yield* page.expect(Locator.text("at commit", { exact: false })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layers), Effect.runPromise)
		assert.deepStrictEqual(bodies, [])
	})

	it("merges at the commit and into the branch the code host says at that moment", async () => {
		const { bodies, layers } = merging(NOW)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.click(press("Merge"))
			yield* page
				.expect(HtmlLocator.role("dialog", { name: "Merge pull request #7 into release?" }))
				.toHaveText(/acme\/web at commit eeeeeeeeee\. Its checks pass\./u)
			assert.deepStrictEqual(bodies, [])
			yield* page.click(answered("Merge"))
			assert.deepStrictEqual(bodies, [
				{ pull: "acme/web#7", head: NOW.head, into: NOW.into, method: "squash", anyway: null },
			])
			// asked, and not yet answered: nothing to press twice
			yield* page.expect(press("Merge")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layers), Effect.runPromise)
	})

	it("asks once more when the host says its checks have not passed, whatever kira had heard", async () => {
		const { bodies, layers } = merging({ ...NOW, checks: "failing" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.click(press("Merge"))
			yield* page.click(answered("Merge"))
			assert.deepStrictEqual(bodies, [])
			yield* page
				.expect(HtmlLocator.role("dialog", { name: "Merge #7 anyway?" }))
				.toHaveText(/Its checks are failing\./u)
			yield* page.click(answered("Merge anyway"))
			assert.deepStrictEqual(bodies, [
				{ pull: "acme/web#7", head: NOW.head, into: NOW.into, method: "squash", anyway: "failing" },
			])
		}).pipe(Effect.scoped, Effect.provide(layers), Effect.runPromise)
	})

	it("has its agent leave it to the code host while its checks run, at one press", async () => {
		const { bodies, layers } = merging({ ...NOW, checks: "running", later: "can" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.click(press("Merge"))
			yield* page.click(answered("Merge when checks pass"))
			assert.deepStrictEqual(bodies, [
				{
					pull: "acme/web#7",
					head: NOW.head,
					into: NOW.into,
					method: "squash",
					anyway: null,
					later: true,
				},
			])
		}).pipe(Effect.scoped, Effect.provide(layers), Effect.runPromise)
	})

	it("has nothing that merges when it can't be read, or isn't ready: only a link to it", async () => {
		for (const [now, words] of [
			[null, /GitHub couldn't be read\. It can't be merged from here\./u],
			[{ ...NOW, stands: "draft" }, /It is still a draft\./u],
		] as const) {
			const { bodies, layers } = merging(now)
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Page, {})
				yield* page.click(press("Merge"))
				const dialog = HtmlLocator.role("dialog", { name: "Merge pull request #7?" })
				yield* page.expect(dialog).toHaveText(words)
				yield* page.expect(answered("Merge")).toBeAbsent()
				yield* page
					.expect(Locator.inside(dialog, HtmlLocator.role("link", { name: "Open it on GitHub" })))
					.toHaveAttribute("href", "https://github.com/acme/web/pull/7")
				yield* page.click(answered("Close"))
				yield* page.expect(dialog).toBeAbsent()
			}).pipe(Effect.scoped, Effect.provide(layers), Effect.runPromise)
			assert.deepStrictEqual(bodies, [])
		}
	})

	it("says so when somebody pushed between the question and the press", async () => {
		const { layers } = merging(
			NOW,
			Response.json(
				{ error: "Somebody pushed to it since you looked, so it was not merged." },
				{
					status: 409,
				},
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.click(press("Merge"))
			yield* page.click(answered("Merge"))
			yield* page
				.expect(Locator.text("Somebody pushed to it since you looked", { exact: false }))
				.toExist()
			yield* page.expect(press("Merge")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layers), Effect.runPromise)
	})

	it("once merged and over, is marked reviewed from its header, then archived", async () => {
		const { board, layer } = hosted(BEA, false, "ended", (made) => {
			opened("passed")(made)
			made.pullRequests.seen(
				{
					repo: "acme/web",
					number: 7,
					title: "Make login work",
					url: "https://github.com/acme/web/pull/7",
					state: "merged",
					body: "",
					branch: "kira/code_one",
				},
				5,
			)
		})
		const { client } = rested()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.click(press("Mark reviewed"))
			yield* page.click(press("Archive session"))
			yield* page.expect(press("Archive session")).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, serverOf(Layer.succeed(HttpClient.HttpClient, client))]),
			Effect.runPromise,
		)
		assert.deepInclude(board.code.get("code_one"), { reviewed: true, archived: true })
	})

	it("an archived session on the agents' host says so, and its owner restores it", async () => {
		const { board, layer } = hosted(BEA, false, "ended", (made) => {
			opened("passed")(made)
			made.code.edit("code_one", "archived", false, true, person(BEA, Date.now() + 1), "arch1")
		})
		const { client } = rested()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.click(press("Restore"))
			yield* page.expect(press("Restore")).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, serverOf(Layer.succeed(HttpClient.HttpClient, client))]),
			Effect.runPromise,
		)
		assert.isFalse(board.code.get("code_one")?.archived)
	})

	it("an archived session whose run is kept says that its agent is stopped, or is being stopped", async () => {
		for (const [standing, says] of [
			["idle", "Its agent is stopped, and its work is kept."],
			["working", "Its agent is being stopped."],
		] as const) {
			const { layer } = hosted(BEA, false, "running", (made) => {
				made.code.stood("code_one", standing, Date.now())
				made.code.edit("code_one", "archived", false, true, person(BEA, Date.now() + 1), "arch1")
			})
			const { client } = rested()
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Page, {})
				yield* page.expect(press("Restore")).toExist()
				yield* page.expect(Locator.text(says, { exact: false })).toExist()
			}).pipe(
				Effect.scoped,
				Effect.provide([layer, serverOf(Layer.succeed(HttpClient.HttpClient, client))]),
				Effect.runPromise,
			)
		}
	})

	it("an ended session of its owner can be archived from its page at once, without a review first", async () => {
		const { board, layer } = hosted(BEA, false, "ended")
		const { client } = rested()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.click(press("Archive session"))
			yield* page.expect(press("Archive session")).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, serverOf(Layer.succeed(HttpClient.HttpClient, client))]),
			Effect.runPromise,
		)
		assert.isTrue(board.code.get("code_one")?.archived)
	})

	it("says in the header where a hosted session runs and on which model", async () => {
		const { layer } = hosted(BEA, false, "ended")
		const { client } = rested()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text("Cloud · ", { exact: false })).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, serverOf(Layer.succeed(HttpClient.HttpClient, client))]),
			Effect.runPromise,
		)
	})
})
