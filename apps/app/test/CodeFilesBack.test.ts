import { CodeClient } from "../src/CodeClient.ts"
import { person } from "@kira/board/Values"
import type { Board } from "@kira/board/Board"
import type { FilesBackOffer } from "@kira/board/FilesBack"
import { Effect, Layer, Schema } from "effect"
import { SecureRandom } from "effect/crypto"
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { ToastProvider } from "effect/ui/kit"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { FilesBackLook, PutFilesBack, UndoFilesBack } from "../src/CodeFilesBack.ts"
import { ForkOffered } from "../src/CodeRun.ts"
import { CodeSessionPage } from "../src/CodeSessionPage.ts"
import { FileOf, FolderOf, HostOffers } from "../src/SavedFiles.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"
import { serverOf } from "./Hearing.ts"

// Putting a hosted session's files back to before one of its turns (CODE-25), on its page: the real
// commands, over a server that answers as kira's does.

const SESSION = "code_one"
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
/** Two turns that ended, at 3 and at 6. */
const EVENTS = [
	event(1, "user.message", "Fix the login bug"),
	event(2, "agent.message", "Fixed it with a cookie."),
	event(3, "session.status_idle", "end_turn"),
	event(4, "user.message", "Add a test"),
	event(5, "agent.message", "Added one."),
	event(6, "session.status_idle", "end_turn"),
]

const OFFER: FilesBackOffer = {
	_tag: "Offered",
	work: {
		files: [
			{ path: "/workspace/login.test.ts", kind: "removed", lines: { added: 0, removed: 12 } },
			{ path: "/workspace/login.ts", kind: "changed", lines: { added: 1, removed: 3 } },
		],
		more: 0,
	},
}

/** kira's server: what putting back would change, what doing it answers, and each time it was asked. */
const server = (
	offer: FilesBackOffer = OFFER,
	does: { readonly told: boolean } | { readonly error: string } = { told: true },
) => {
	const asked: Array<{ readonly path: string; readonly body: unknown }> = []
	const client = HttpClient.make((request) =>
		Effect.sync(() => {
			const url = new URL(request.url, "http://kira")
			const answer = (response: Response) => HttpClientResponse.fromWeb(request, response)
			if (url.pathname.endsWith("/fork")) {
				return answer(Response.json({ offered: true }))
			}
			if (url.pathname.includes("/files-back")) {
				if (request.method === "GET") {
					return answer(Response.json(offer))
				}
				asked.push({
					path: url.pathname,
					body:
						request.body._tag === "Uint8Array"
							? JSON.parse(new TextDecoder().decode(request.body.body))
							: null,
				})
				return answer(Response.json(does, { status: "error" in does ? 409 : 200 }))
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
			Layer.mergeAll(
				ForkOffered.layer.pipe(Layer.provide(CodeClient.layer)),
				FilesBackLook.layer.pipe(Layer.provide(CodeClient.layer)),
				PutFilesBack.layer,
				UndoFilesBack.layer,
			),
		).pipe(Layer.provide([made.layer, SecureRandom.layerWebCrypto])),
		made.layer,
	)

const BACKS = HtmlLocator.role("button", { name: "Put files back to before this turn" })
const UNDER_THE_SECOND = BACKS.pipe(
	Locator.inside(HtmlLocator.role("article", { name: "Turn: Add a test" })),
)
const FILES = HtmlLocator.role("list", { name: "Files this changes" })
const DO_IT = HtmlLocator.role("button", { name: "Put files back" })
const UNDO = HtmlLocator.role("button", { name: "Undo" })

/** The session once its person put the files back to before the second turn, which was its newest. */
const putBack = (board: Board) => {
	hosted(BEA)(board)
	board.code.filesPutBack(
		SESSION,
		{ did: "back", turn: 6, after: 6, run: "run_2", was: "c2" },
		person(BEA, 6),
		"b1",
	)
}

describe("putting a session's files back to before a turn", { timeout: 60_000 }, () => {
	it("lists the files it changes, then asks for that turn", async () => {
		const made = server()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage(SESSION), {})
			yield* page.expect(BACKS).toHaveCount(2)
			yield* page.click(UNDER_THE_SECOND)
			yield* page.expect(FILES).toExist()
			yield* page
				.expect(HtmlLocator.role("listitem", { name: "/workspace/login.test.ts, removed" }))
				.toExist()
			yield* page.click(DO_IT)
			yield* page.expect(FILES).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layers(made, hosted(BEA))), Effect.runPromise)
		assert.strictEqual(made.asked.length, 1)
		assert.strictEqual(made.asked[0]?.path, `/api/code/sessions/${SESSION}/files-back`)
		assert.containSubset(made.asked[0]?.body, { turn: 6, asked: "Add a test" })
	})

	it("refreshes a file left open when files are put back or the change is undone", async () => {
		for (const [start, before, after] of [
			[hosted(BEA), "new", "old"],
			[putBack, "old", "new"],
		] as const) {
			const made = server()
			const reads = Layer.mergeAll(
				HostOffers.toLayer(Effect.succeed(() => Effect.succeed({ savedFiles: true }))),
				FolderOf.toLayer(
					Effect.succeed(() =>
						Effect.succeed({
							entries: [{ kind: "file" as const, name: "login.ts", path: "/login.ts", size: 3 }],
							next: null,
							hidden: 0,
							saved: true,
						}),
					),
				),
				FileOf.toLayer(
					Effect.succeed(({ path }) =>
						Effect.sync(() => ({
							_tag: "Text" as const,
							path,
							text: made.asked.length === 0 ? before : after,
							size: 3,
						})),
					),
				),
			)
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(stage(SESSION), {})
				yield* page.click(HtmlLocator.role("button", { name: "Files" }))
				yield* page.click(HtmlLocator.role("button", { name: "login.ts, 3 B" }))
				const text = HtmlLocator.label("The text of /login.ts")
				yield* page.expect(text).toHaveText(before)
				if (start === putBack) {
					yield* page.click(UNDO)
				} else {
					yield* page.click(UNDER_THE_SECOND)
					yield* page.click(DO_IT)
				}
				yield* page.expect(text).toHaveText(after)
			}).pipe(
				Effect.scoped,
				Effect.provide(Layer.merge(layers(made, start), reads)),
				Effect.runPromise,
			)
		}
	})

	it("says why it can't be done, and when the agent could not be told", async () => {
		const going = "A turn is still going. Stop it first, then put the files back."
		for (const [made, says, tries] of [
			[server({ _tag: "Cannot", why: going }), going, false],
			[server(OFFER, { error: going }), going, true],
			[
				server(OFFER, { told: false }),
				"The files were put back, but the agent could not be told. Say so in your next message.",
				true,
			],
		] as const) {
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(stage(SESSION), {})
				yield* page.click(UNDER_THE_SECOND)
				if (tries) {
					yield* page.click(DO_IT)
				}
				yield* page.expect(Locator.text(says)).toExist()
			}).pipe(Effect.scoped, Effect.provide(layers(made, hosted(BEA))), Effect.runPromise)
		}
	})

	it("says under the turn that it was done, with Undo", async () => {
		const made = server()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage(SESSION), {})
			yield* page.expect(Locator.text("Put the files back to before “Add a test”")).toExist()
			yield* page.click(UNDO)
			yield* page.expect(UNDO).toHaveText("Undo")
		}).pipe(Effect.scoped, Effect.provide(layers(made, putBack)), Effect.runPromise)
		assert.strictEqual(made.asked[0]?.path, `/api/code/sessions/${SESSION}/files-back/undo`)
	})

	it("is not on someone else's session", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage(SESSION), {})
			yield* page.expect(Locator.text("Added one.")).toExist()
			yield* page.expect(BACKS).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layers(server(), hosted(ADA))), Effect.runPromise)
	})
})
