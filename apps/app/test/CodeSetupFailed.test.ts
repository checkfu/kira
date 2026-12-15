import { person } from "@kira/board/Values"
import type { Board } from "@kira/board/Board"
import { Effect, Layer, Schema } from "effect"
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http"
import { Html } from "effect/ui/html"
import { HtmlPlay } from "effect/ui/html/testing"
import { ToastProvider } from "effect/ui/kit"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { CodeSessionPage } from "../src/CodeSessionPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"
import { serverOf } from "./Hearing.ts"

// The agent service tells only the agent when its machine's setup failed, in front of the output of its first
// command: a session that went on "working" with half of what was asked for. Its page says it, to its person.

const SESSION = "code_one"

const event = (seq: number, type: string, text: string, tool: string | null = null) => ({
	seq,
	id: `e${seq}`,
	type,
	at: "2026-01-01T00:00:00Z",
	text,
	tool,
	toolId: tool === null ? null : `t${seq}`,
	kind: tool === null ? null : "execute",
	isError: false,
	tokens: 0,
})

const server = (events: ReadonlyArray<ReturnType<typeof event>>) => {
	const client = HttpClient.make((request) =>
		Effect.sync(() => {
			const url = new URL(request.url, "http://kira")
			const answer = (response: Response) => HttpClientResponse.fromWeb(request, response)
			if (url.pathname.endsWith("/feed")) {
				const after = Number(url.searchParams.get("after") ?? "0")
				return answer(
					new Response(
						events
							.flatMap((each) =>
								each.seq > after
									? [`data: ${JSON.stringify({ _tag: "Event", event: each })}\n\n`]
									: [],
							)
							.join(""),
						{ headers: { "content-type": "text/event-stream" } },
					),
				)
			}
			return answer(Response.json({ waiting: [] }))
		}),
	).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://kira")))
	return serverOf(Layer.succeed(HttpClient.HttpClient, client))
}

const stage = Html.component({
	name: "Stage",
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
					view: () =>
						ToastProvider(h, {
							props: {},
							view: () => CodeSessionPage(h, { key: "code", props: { id: SESSION } }),
						}),
				}),
		}),
})

const hosted = (board: Board): void => {
	board.code.host(
		{ id: SESSION, title: "Fix it", prompt: "Fix it", model: "sonnet" },
		person(BEA, 2),
		"s1",
	)
	board.code.attach(SESSION, "run_1", person(BEA, 3), "a1")
}

const SAID = "The machine's setup failed at the npm packages. Later steps did not run."

describe("a session whose machine's setup failed", { timeout: 60_000 }, () => {
	it("says so to its person, with what to do, though its agent went on", async () => {
		const events = [
			event(1, "user.message", "Fix it"),
			event(
				2,
				"agent.tool_result",
				`[${SAID} Its last output:]\nnpm ERR! 404 nope-pkg\nok`,
				"bash",
			),
			event(3, "agent.message", "Done, as far as I could."),
		]
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage, {})
			yield* page
				.expect(
					Locator.text(`${SAID} Fix the project's cloud environment, then start a new session.`),
				)
				.toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide([world(hosted, ["sonnet"]).layer, server(events)]),
			Effect.runPromise,
		)
	})

	it("says nothing of a setup that finished", async () => {
		const events = [
			event(1, "user.message", "Fix it"),
			event(2, "agent.tool_result", "[The machine's setup finished in 9 seconds.]\nok", "bash"),
			event(3, "agent.message", "Done."),
		]
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage, {})
			yield* page.expect(Locator.text("Done.")).toExist()
			yield* page.expect(Locator.text("setup failed", { exact: false })).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide([world(hosted, ["sonnet"]).layer, server(events)]),
			Effect.runPromise,
		)
	})
})
