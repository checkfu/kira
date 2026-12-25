import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { ForkCode, SessionNames } from "../src/CodeRun.ts"
import type { Turns as TurnsKept } from "@kira/board/SessionTurns"
import { FilesBackLook, PutFilesBack } from "../src/CodeFilesBack.ts"
import { SessionTurns } from "../src/CodeTurns.ts"
import { SendCode } from "../src/CodeSend.ts"
import { assert, describe, it } from "vitest"
import { CodeSessionPage } from "../src/CodeSessionPage.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { ToastProvider } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { NowProvider } from "../src/Now.ts"
import type { Board } from "@kira/board/Board"
import { BEA, StageMessage, world } from "./world.ts"
import { serverOf } from "./Hearing.ts"

// A session an agent runs on a person's machine, not in a terminal: the same page as one on the
// agents' host. What the agent said is its feed, drawn as the conversation, and its person writes
// in one box under it. Its machine's line is up or down as each test says.

const STUDIO = `machine_${"a".repeat(32)}`

const Page = Html.component({
	name: "Page",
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
							view: () => CodeSessionPage(h, { key: "page", props: { id: "code_one" } }),
						}),
				}),
		}),
})

/** One of a session's events as its feed sends it, with only what a test says. */
const raw = (seq: number, type: string, text: string, tool: string | null = null) => ({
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

/** One turn: asked, at work, its reply, at rest. */
const ONE_TURN = [
	raw(1, "user.message", "Fix the login bug"),
	raw(2, "session.status_running", ""),
	raw(3, "agent.message", "Fixed it."),
	raw(4, "session.status_idle", "end_turn"),
]

/** Session code_one placed on its machine's agent, standing this way. */
const placed =
	(state: "working" | "waiting" | "idle", owner = BEA) =>
	(board: Board) => {
		board.code.placed("code_one", "acp", person(owner, 3), "p1")
		board.code.told("code_one", state, person(owner, 4), 4)
	}

/** An event as a feed sends it, with its place in the session. */
type Fed = { readonly seq: number } & Readonly<Record<string, Schema.Json>>

/** A server whose feed for the session sends these events once, then nothing new. */
const serving = (events: ReadonlyArray<Fed>) =>
	serverOf(
		Layer.succeed(
			HttpClient.HttpClient,
			HttpClient.make((request) => {
				const after = Number(new URL(request.url, "http://kira").searchParams.get("after") ?? "0")
				const said = events.filter((event) => event.seq > after)
				const body = said
					.map((event) => `data: ${JSON.stringify({ _tag: "Event", event })}\n\n`)
					.join("")
				return Effect.succeed(
					HttpClientResponse.fromWeb(
						request,
						new Response(body, { headers: { "content-type": "text/event-stream" } }),
					),
				)
				// the page asks by path, as a browser does on its own origin
			}).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://kira"))),
		),
	)

/**
 * A session an agent runs on Studio, owned by `owner`, started with the agent named "Codex" unless
 * `named` says otherwise; Studio has said it runs such sessions, and its line is up when `up` says
 * so (offline by default).
 */
const onStudio = (
	owner: string,
	then: (board: Board) => void = () => undefined,
	up = false,
	named: string | null = "Codex",
) =>
	world(
		(board) => {
			const who = person(owner, 2)
			if (owner !== BEA) {
				board.people.invite(owner, person(BEA, 1))
				board.people.join(owner, "Ada", person(owner, 1))
			}
			board.machines.connect({ id: STUDIO, name: "Studio" }, who)
			board.machines.saidAcp(STUDIO, true)
			board.code.start(
				{
					id: "code_one",
					title: "Fix the login bug",
					machine: STUDIO,
					harness: "acp",
					agent: "codex",
					...(named === null ? {} : { agentName: named }),
				},
				who,
				"s1",
			)
			then(board)
		},
		[],
		{ environments: [], vaults: [] },
		null,
		up ? [STUDIO] : [],
	)

const box = HtmlLocator.role("combobox", { name: "Message the agent" })
const OFFLINE =
	"Studio is offline. The agent can't answer until it is back. A message you send now is kept here, for you to send once it is."
const END_WORDS =
	"Its agent stops on Studio. If it changed anything, its own copy of the folder and its branch are kept there. This can't be undone."

describe("A session an agent runs on a machine, on the session page", () => {
	it("names an unchanged tracked file only from the active worktree and sends the relative path", async () => {
		const { layer } = onStudio(
			BEA,
			(board) => {
				board.code.housed(
					"code_one",
					{ _tag: "Worktree", path: "/session", branch: "kira/code_one", base: "a".repeat(40) },
					person(BEA, 2),
				)
				placed("idle")(board)
			},
			true,
		)
		const posted: Array<string | null> = []
		const names = SessionNames.toLayer(
			Effect.succeed(({ id, machine, query }) =>
				Effect.succeed({
					id: query === "other" ? "else" : id,
					machine,
					query,
					paths: ["src/login.ts", "src/login.ts", "src/login.key", "other.ts"],
				}),
			),
		)
		const sends = SendCode.toLayer(
			Effect.succeed(({ text }) =>
				Effect.sync(() => {
					posted.push(text)
					return null
				}),
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			const option = (name: RegExp) => HtmlLocator.role("option", { name })
			yield* page.type(box, "Fix @other")
			yield* page.expect(option(/other\.ts/u)).toBeAbsent()
			yield* page.type(box, "Fix @login")
			yield* page.expect(option(/src\/login\.ts/u)).toHaveCount(1)
			yield* page.expect(option(/login\.key/u)).toBeAbsent()
			yield* page.keydown(box, "Enter")
			yield* page.expect(box).toHaveValue("Fix src/login.ts ")
			yield* page.keydown(box, "Enter")
		}).pipe(
			Effect.scoped,
			Effect.provide([layer, names, sends, serving(ONE_TURN)]),
			Effect.runPromise,
		)
		assert.deepStrictEqual(
			posted.map((text) => text?.trim()),
			["Fix src/login.ts"],
		)
	})
	it("puts files back to before a turn its machine keeps, at the state its owner was shown, and offers it for no other", async () => {
		const now = "c".repeat(40)
		const two = [
			...ONE_TURN,
			raw(5, "user.message", "Add a test"),
			raw(6, "agent.message", "Added one."),
			raw(7, "session.status_idle", "end_turn"),
		]
		const at = (keeps: Effect.Effect<typeof TurnsKept.Type, string>) => {
			const asked: Array<unknown> = []
			const { layer } = onStudio(
				BEA,
				(board) => {
					board.code.housed(
						"code_one",
						{ _tag: "Worktree", path: "/session", branch: "kira/code_one", base: "a".repeat(40) },
						person(BEA, 2),
					)
					placed("idle")(board)
				},
				true,
			)
			const kept = Layer.mergeAll(
				SessionTurns.toLayer(Effect.succeed(() => keeps)),
				FilesBackLook.toLayer(
					Effect.succeed(() =>
						Effect.succeed({
							_tag: "Offered" as const,
							work: {
								files: [{ path: "login.ts", kind: "changed" as const, lines: null }],
								more: 0,
							},
							now,
						}),
					),
				),
				PutFilesBack.toLayer(
					Effect.succeed((args) =>
						Effect.sync(() => {
							asked.push(args)
							return { told: true }
						}),
					),
				),
			)
			return { asked, layers: Layer.mergeAll(layer, kept, serving(two)) }
		}
		const backs = HtmlLocator.role("button", { name: "Put files back to before this turn" })
		const under = (turn: string) =>
			backs.pipe(Locator.inside(HtmlLocator.role("article", { name: `Turn: ${turn}` })))
		const keeping = at(Effect.succeed({ turns: [{ number: 2, at: 2000, why: "turn", said: 5 }] }))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(under("Add a test")).toExist()
			yield* page.expect(under("Fix the login bug")).toBeAbsent()
			yield* page.click(under("Add a test"))
			yield* page.expect(Locator.text("Commits stay")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Put files back" }))
			yield* page.expect(HtmlLocator.role("dialog")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(keeping.layers), Effect.runPromise)
		assert.deepStrictEqual(keeping.asked, [{ id: "code_one", turn: 7, asked: "Add a test", now }])

		// a connector from before it keeps any
		const old = at(Effect.fail("Update the connector on that machine to see a session's turns."))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text("Added one.")).toExist()
			yield* page.expect(backs).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(old.layers), Effect.runPromise)
	})
	it("is forked from a turn whose files its machine keeps, and a message is edited by it", async () => {
		const events = [
			...ONE_TURN,
			raw(5, "user.message", "Add a test"),
			raw(6, "agent.message", "Added one."),
			raw(7, "session.status_idle", "end_turn"),
		]
		const at = (kept: typeof TurnsKept.Type) => {
			const asked: Array<unknown> = []
			const { layer } = onStudio(
				BEA,
				(board) => {
					board.code.housed(
						"code_one",
						{ _tag: "Worktree", path: "/session", branch: "kira/code_one", base: "a".repeat(40) },
						person(BEA, 2),
					)
					placed("idle")(board)
				},
				true,
			)
			const layers = Layer.mergeAll(
				layer,
				SessionTurns.toLayer(Effect.succeed(() => Effect.succeed(kept))),
				ForkCode.toLayer(
					Effect.succeed((args) =>
						Effect.sync(() => {
							asked.push(args)
							return { id: "code_one" }
						}),
					),
				),
				serving(events),
			)
			return { asked, layers }
		}
		const forks = HtmlLocator.role("button", { name: "Fork from here" })
		const edits = HtmlLocator.role("button", { name: "Edit and send again" })
		const under = (turn: string) =>
			Locator.inside(HtmlLocator.role("article", { name: `Turn: ${turn}` }))
		const turns = [{ number: 2, at: 2000, why: "turn" as const, said: 5 }]
		const made = at({ turns, forks: true })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(forks).toHaveCount(2)
			// nothing comes before the first message, so there is no turn to begin from
			yield* page.expect(edits).toHaveCount(1)
			yield* page.click(edits.pipe(under("Add a test")))
			const draft = HtmlLocator.role("textbox", { name: "Your message" })
			yield* page.expect(draft).toHaveValue("Add a test")
			yield* page.type(draft, "Add two tests")
			yield* page.click(HtmlLocator.role("button", { name: "Send in a new session" }))
			yield* page.expect(HtmlLocator.role("dialog")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(made.layers), Effect.runPromise)
		assert.strictEqual(made.asked.length, 1)
		assert.containSubset(made.asked[0], { from: "code_one", at: 4 })

		// the files from the end of the first are gone: only the last turn can be gone on from
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(forks.pipe(under("Add a test"))).toExist()
			yield* page.expect(forks).toHaveCount(1)
			yield* page.expect(edits).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(at({ turns: [], forks: true }).layers), Effect.runPromise)
		// a connector from before it could
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text("Added one.")).toExist()
			yield* page.expect(forks).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(at({ turns }).layers), Effect.runPromise)
	})
	it("draws what its agent said as the conversation, from its feed", async () => {
		const { layer } = onStudio(BEA, placed("idle"), true)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text("Fix the login bug")).toExist()
			yield* page.expect(Locator.text("Fixed it.")).toExist()
		}).pipe(Effect.scoped, Effect.provide([layer, serving(ONE_TURN)]), Effect.runPromise)
	})

	// KIR-840: its agent has none of kira's tools, said once over the conversation
	it("says once, over its conversation, that it can read what is pasted and change nothing of kira", async () => {
		const { layer } = onStudio(BEA, placed("idle"), true)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page
				.expect(Locator.text("This session can read what you paste, but can't change kira."))
				.toHaveCount(1)
		}).pipe(Effect.scoped, Effect.provide([layer, serving(ONE_TURN)]), Effect.runPromise)
	})

	it("says what kira read for its first words was not given to an agent whose connector is too old", async () => {
		const { layer } = onStudio(
			BEA,
			(board) => {
				placed("idle")(board)
				board.code.keepAttached("code_one", [
					{ name: "KIR-1", title: "Login breaks", text: "KIR-1: Login breaks" },
				])
			},
			true,
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			// the first message came back from the machine with nothing attached to it
			yield* page
				.expect(
					Locator.text(
						"kira read KIR-1 for this message, but the connector on this machine is too old to give it to the agent. Update the connector.",
					),
				)
				.toExist()
		}).pipe(Effect.scoped, Effect.provide([layer, serving(ONE_TURN)]), Effect.runPromise)
	})

	it("offers one box to write in, and sends its person to no terminal", async () => {
		const { layer } = onStudio(BEA, placed("idle"), true)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(box).toHaveCount(1)
			yield* page.expect(Locator.text("Answer in the terminal first")).toHaveCount(0)
		}).pipe(Effect.scoped, Effect.provide([layer, serving(ONE_TURN)]), Effect.runPromise)
	})

	it("says in its header where it runs in one chip: Local, the agent it started with, and its machine", async () => {
		const { layer } = onStudio(BEA, placed("idle"), true)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			// one chip, the link to the machine, and its dot says on hover how the machine stands
			const machine = HtmlLocator.role("link", { name: "Runs on Studio, online" })
			yield* page.expect(machine).toHaveText("Local · Codex · Studio")
			yield* page.expect(machine).toHaveAttribute("title", "Studio is online")
			// not said again beside it
			yield* page.expect(Locator.text("Local · Codex", { exact: true })).toHaveCount(0)
			yield* page.expect(Locator.text("Agent (ACP)")).toHaveCount(0)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says the plain word for a session that kept no agent's name", async () => {
		const { layer } = onStudio(BEA, placed("idle"), true, null)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page
				.expect(HtmlLocator.role("link", { name: "Runs on Studio, online" }))
				.toHaveText("Local · an agent · Studio")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// KIR-839: where its work is, in the header: the branch it works on, and its folder on hover
	it("says its branch in its header, and its folder on the machine, where its work is kept", async () => {
		const { layer } = onStudio(
			BEA,
			(board) => {
				placed("idle")(board)
				board.code.housed(
					"code_one",
					{
						_tag: "Worktree",
						path: "/Users/bea/kira-work/web",
						branch: "kira/code_one",
						base: "0123456789abcdef",
					},
					person(BEA, 5),
				)
			},
			true,
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			const where = HtmlLocator.role("note", {
				name: "Works on branch kira/code_one in /Users/bea/kira-work/web on Studio",
			})
			yield* page.expect(where).toHaveText("kira/code_one")
			yield* page.expect(where).toHaveAttribute("title", "/Users/bea/kira-work/web on Studio")
			// KIR-813: a page can't open the folder, so its path is one press from the clipboard
			yield* page
				.expect(HtmlLocator.role("button", { name: "Copy the folder's path" }))
				.toHaveCount(1)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// KIR-1476: a branch that is nowhere was told to the connector's log alone
	it("says in its header when it began where its folder stands, not where it was asked to", async () => {
		const { layer } = onStudio(
			BEA,
			(board) => {
				placed("idle")(board)
				board.code.housed(
					"code_one",
					{
						_tag: "Worktree",
						path: "/Users/bea/kira-work/web",
						branch: "kira/code_one",
						base: "0123456789abcdef",
						fellBack: { why: "not_found", name: "release/2" },
					},
					person(BEA, 5),
				)
			},
			true,
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page
				.expect(
					Locator.text(
						"Started from where its folder stands: release/2 is nowhere on origin or on that machine.",
					),
				)
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says over its conversation that its machine is offline, and what becomes of a message", async () => {
		const away = onStudio(BEA, placed("working"))
		const home = onStudio(BEA, placed("working"), true)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text(OFFLINE)).toExist()
			// how it last stood is not how it stands while its machine is away
			yield* page
				.expect(box)
				.toHaveAttribute(
					"placeholder",
					"Studio is offline. Write a message to send when it is back…",
				)
		}).pipe(Effect.scoped, Effect.provide(away.layer), Effect.runPromise)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text("Studio is offline")).toHaveCount(0)
		}).pipe(Effect.scoped, Effect.provide(home.layer), Effect.runPromise)
	})

	it("asks before ending it in plain words, with what stays on its machine", async () => {
		const { layer } = onStudio(BEA, placed("idle"), true)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.click(HtmlLocator.role("button", { name: "End session" }))
			yield* page.expect(Locator.text(END_WORDS)).toExist()
			yield* page.expect(Locator.text("worktree")).toHaveCount(0)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
