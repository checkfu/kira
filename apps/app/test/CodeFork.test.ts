import { CodeClient } from "../src/CodeClient.ts"
import { person } from "@kira/board/Values"
import type { Board } from "@kira/board/Board"
import { Effect, Layer, Schema } from "effect"
import { SecureRandom } from "effect/crypto"
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { ToastProvider } from "effect/ui/kit"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { ForkCode, ForkOffered } from "../src/CodeRun.ts"
import { CodeSessionPage } from "../src/CodeSessionPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"
import { serverOf } from "./Hearing.ts"

// Forking a hosted session from one of its turns (CODE-26), on its page: the real commands, over a
// server that answers as kira's does.

const SESSION = "code_one"
const FORK = "code_two"
const ADA = "ada@example.com"

const event = (seq: number, type: string, text: string) => ({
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
})
/** Two turns that ended, at 3 and at 6, and one still going. */
const EVENTS = [
	event(1, "user.message", "Fix the login bug"),
	event(2, "agent.message", "Fixed it with a cookie."),
	event(3, "session.status_idle", "end_turn"),
	event(4, "user.message", "Add a test"),
	event(5, "agent.message", "Added one."),
	event(6, "session.status_idle", "end_turn"),
	event(7, "user.message", "Tidy up"),
	event(8, "session.status_running", ""),
]

/** kira's server: whether a fork is offered, what it answers one, and each fork asked of it. */
const server = (offered: boolean, refuses: string | null = null) => {
	const asked: Array<{ readonly path: string; readonly body: unknown }> = []
	const client = HttpClient.make((request) =>
		Effect.sync(() => {
			const url = new URL(request.url, "http://kira")
			const answer = (response: Response) => HttpClientResponse.fromWeb(request, response)
			if (url.pathname.endsWith("/fork")) {
				if (request.method === "GET") {
					return answer(Response.json({ offered }))
				}
				asked.push({
					path: url.pathname,
					body:
						request.body._tag === "Uint8Array"
							? JSON.parse(new TextDecoder().decode(request.body.body))
							: null,
				})
				return answer(
					refuses === null
						? Response.json({ id: FORK })
						: Response.json({ error: refuses }, { status: 409 }),
				)
			}
			if (url.pathname.endsWith("/feed")) {
				const after = Number(url.searchParams.get("after") ?? "0")
				return answer(
					new Response(
						EVENTS.flatMap((each) =>
							each.seq > after
								? [`data: ${JSON.stringify({ _tag: "Event", event: each })}\n\n`]
								: [],
						).join(""),
						{ headers: { "content-type": "text/event-stream" } },
					),
				)
			}
			return answer(Response.json({ waiting: [] }))
		}),
	).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://kira")))
	return { asked, layer: serverOf(Layer.succeed(HttpClient.HttpClient, client)) }
}

const stage = (id: string) =>
	Html.component({ name: "Stage", model: Schema.Struct({}), message: StageMessage }).make({
		init: () => ({}),
		update: ($) => $.model,
		view: (h) =>
			LocaleProvider(h, {
				props: { locale: "en", labels: KIRA_WORDS },
				view: () =>
					NowProvider(h, {
						view: () =>
							ToastProvider(h, {
								props: {},
								view: () => CodeSessionPage(h, { key: "code", props: { id } }),
							}),
					}),
			}),
	})

const hosted =
	(owner: string) =>
	(board: Board): void => {
		if (owner !== BEA) {
			board.people.invite(owner, person(BEA, 1))
			board.people.join(owner, "Ada", person(owner, 1))
		}
		board.code.host(
			{ id: SESSION, title: "Fix the login bug", prompt: "Fix the login bug", model: "sonnet" },
			person(owner, 2),
			"s1",
		)
		board.code.attach(SESSION, "run_1", person(owner, 3), "a1")
	}

/** The app's own commands over the stand-in server, in place of those beside the board in memory. */
const layers = (made: ReturnType<typeof server>, more: (board: Board) => void) =>
	Layer.mergeAll(
		world(more, ["sonnet"]).layer,
		Layer.fresh(
			Layer.mergeAll(ForkOffered.layer.pipe(Layer.provide(CodeClient.layer)), ForkCode.layer),
		).pipe(Layer.provide([made.layer, SecureRandom.layerWebCrypto])),
		made.layer,
	)

const FORKS = HtmlLocator.role("button", { name: "Fork from here" })
const UNDER_THE_FIRST = FORKS.pipe(
	Locator.inside(HtmlLocator.role("article", { name: "Turn: Fix the login bug" })),
)
const DRAFT = HtmlLocator.role("textbox", { name: "What to do from here" })
const START = HtmlLocator.role("button", { name: "Start the fork" })

describe("forking a session from a turn", { timeout: 60_000 }, () => {
	it("is under each turn that ended, and asks for a new session from that one", async () => {
		const made = server(true)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage(SESSION), {})
			// two ended, one is going
			yield* page.expect(FORKS).toHaveCount(2)
			yield* page.click(UNDER_THE_FIRST)
			yield* page.expect(START).toBeDisabled()
			yield* page.type(DRAFT, "Use a header instead")
			yield* page.expect(DRAFT).toHaveValue("Use a header instead")
			yield* page.click(START)
			yield* page.expect(DRAFT).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layers(made, hosted(BEA))), Effect.runPromise)
		assert.strictEqual(made.asked.length, 1)
		assert.strictEqual(made.asked[0]?.path, `/api/code/sessions/${SESSION}/fork`)
		assert.containSubset(made.asked[0]?.body, {
			at: 3,
			prompt: "Use a header instead",
			title: "Use a header instead",
		})
	})

	it("says why it was not made, and keeps what was written", async () => {
		const made = server(true, "The agent service can't fork a session yet.")
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage(SESSION), {})
			yield* page.click(UNDER_THE_FIRST)
			yield* page.type(DRAFT, "Use a header instead")
			yield* page.click(START)
			yield* page.expect(Locator.text("The agent service can't fork a session yet.")).toExist()
			yield* page.expect(DRAFT).toHaveValue("Use a header instead")
		}).pipe(Effect.scoped, Effect.provide(layers(made, hosted(BEA))), Effect.runPromise)
	})

	it("is not there where the agent service's forks forget, nor on someone else's session", async () => {
		for (const [offered, owner] of [
			[false, BEA],
			[true, ADA],
		] as const) {
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(stage(SESSION), {})
				yield* page.expect(Locator.text("Added one.")).toExist()
				yield* page.expect(FORKS).toBeAbsent()
			}).pipe(
				Effect.scoped,
				Effect.provide(layers(server(offered), hosted(owner))),
				Effect.runPromise,
			)
		}
	})

	it("a fork's page links to the session it was made from, and keeps that one's first words", async () => {
		const forked = (board: Board) => {
			hosted(BEA)(board)
			board.code.fork(
				{
					id: FORK,
					title: "Use a header",
					prompt: "Use a header instead",
					from: { session: SESSION, at: 3 },
				},
				person(BEA, 4),
				"f1",
			)
			board.code.attach(FORK, "run_2", person(BEA, 5), "a2")
		}
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage(FORK), {})
			yield* page
				.expect(HtmlLocator.role("link", { name: "Forked from Fix the login bug" }))
				.toHaveAttribute("href", `/code/${SESSION}`)
			yield* page.expect(HtmlLocator.role("article", { name: "Turn: Fix the login bug" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layers(server(true), forked)), Effect.runPromise)
	})
})
