import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http"
import { Html } from "effect/ui/html"
import { HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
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
 * A session an agent runs on Studio, owned by `owner`; Studio has said it runs such sessions, and
 * its line is up when `up` says so (offline by default).
 */
const onStudio = (owner: string, then: (board: Board) => void = () => undefined, up = false) =>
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

describe("A session an agent runs on a machine, on the session page", () => {
	it("draws what its agent said as the conversation, from its feed", async () => {
		const { layer } = onStudio(BEA, placed("idle"), true)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Page, {})
			yield* page.expect(Locator.text("Fix the login bug")).toExist()
			yield* page.expect(Locator.text("Fixed it.")).toExist()
		}).pipe(Effect.scoped, Effect.provide([layer, serving(ONE_TURN)]), Effect.runPromise)
	})
})
