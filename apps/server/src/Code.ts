import { CodeSessionId } from "@kira/code/CodeSession.id"
import { CodeHarness, CodeModel, CodeTitle } from "@kira/code/CodeSession.values"
import { Email } from "@kira/core/Email"
import { ACTOR_HEADER } from "@kira/core/Session.middleware"
import { ISSUE_PREFIX, WORKSPACE } from "@kira/core/Workspace"
import { WorkspaceApi } from "@kira/domain/WorkspaceApi.api"
import { ProjectId } from "@kira/issues/Project.id"
import * as SecureRandom from "effect/crypto/SecureRandom"
import * as Effect from "effect/Effect"
import * as Headers from "effect/http/Headers"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import { makeCheckfu, Refused, sseOf } from "./Checkfu.ts"

/**
 * Code: coding sessions whose agents run on Checkfu. Kira keeps what each session is for (the
 * CodeSession record: who owns it, its project, its agent); Checkfu keeps the machine, the run and
 * the transcript. The screen never talks to Checkfu: every call comes through here, where the
 * person is checked against the session's owner.
 *
 *   GET  /api/code/models?harness=pi       the models that harness can run → { models }
 *   POST /api/code/sessions                { prompt, project, harness, model } → { id }
 *   GET  /api/code/sessions/:id/feed       the session's feed (server-sent events), after ?after=
 *   POST /api/code/sessions/:id/messages   { text }
 *   POST /api/code/sessions/:id/interrupt
 */

const decodeEmail = Schema.decodeUnknownOption(Email)

const Text = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(16_000))
const StartRequest = Schema.Struct({
	prompt: Text,
	project: Schema.NullOr(Schema.String),
	harness: CodeHarness,
	model: CodeModel,
})
const MessageRequest = Schema.Struct({ text: Text })

/** Put before the first message, after what Kira tells the agent about the project. */
export const BRIEF_END = "\n\n---\n\n"

/** A title from the first line of the prompt. */
const titleOf = (prompt: string) => {
	const line = prompt.trim().split("\n")[0]?.trim() ?? ""
	return line.length > 80 ? `${line.slice(0, 77).trimEnd()}…` : line || "New session"
}

const personOf = (headers: Headers.Headers) =>
	Effect.mapError(
		Effect.fromOption(Option.flatMap(Headers.get(headers, ACTOR_HEADER), decodeEmail)),
		() => new Refused({ status: 401, message: "Signed out" }),
	)

const bodyOf = <S extends Schema.Top & { readonly DecodingServices: never }>(
	schema: S,
	problem: string,
) =>
	Effect.flatMap(HttpServerRequest, (request) =>
		Effect.mapError(
			Effect.flatMap(request.json, Schema.decodeUnknownEffect(schema)),
			() => new Refused({ status: 400, message: problem }),
		),
	)

export const makeCode = Effect.gen(function* () {
	const checkfu = yield* makeCheckfu
	const client = yield* WorkspaceApi.clientInProcess
	const random = yield* SecureRandom.SecureRandom

	/** The caller's own session, by its Kira id: anyone else's is not found. */
	const sessionOf = (headers: Headers.Headers, id: string) =>
		Effect.gen(function* () {
			const person = yield* personOf(headers)
			const list = yield* client.CodeSessions.get(WORKSPACE, { headers })
			const card = list?.sessions[CodeSessionId.make(id)]
			if (card === undefined || card.owner !== person) {
				return yield* new Refused({ status: 404, message: "No such session" })
			}
			return card
		})

	/** What the agent should know about the project it works for: its brief and its issues. */
	const projectBrief = (headers: Headers.Headers, project: ProjectId) =>
		Effect.gen(function* () {
			const detail = yield* client.IssueProjectDetail.get(project, { headers })
			const board = yield* client.IssueBoard.get(WORKSPACE, { headers })
			if (detail?.project === undefined || detail.project === null) {
				return ""
			}
			const cards = Object.values(board?.issues ?? {})
				.filter((card) => card.project === project)
				.toSorted((a, b) => a.number - b.number)
			const sealed = [
				detail.project.title,
				detail.project.description,
				...cards.map((card) => card.title),
			].map(({ subject, box }) => ({ subject, box }))
			const texts = yield* client.OpenTexts({ texts: sealed }, { headers })
			const open = (text: { readonly box: string }) => texts[text.box] ?? ""
			const issues = cards.map(
				(card) => `- ${ISSUE_PREFIX}-${card.number} ${open(card.title)} (${card.status})`,
			)
			return [
				`This session is for the project "${open(detail.project.title)}" in Kira, the team's tracker.`,
				open(detail.project.description) === ""
					? ""
					: `Project description:\n${open(detail.project.description)}`,
				issues.length === 0 ? "" : `Its issues:\n${issues.join("\n")}`,
			]
				.filter((part) => part !== "")
				.join("\n\n")
		}).pipe(Effect.orElseSucceed(() => ""))

	const start = Effect.gen(function* () {
		const { headers } = yield* HttpServerRequest
		yield* personOf(headers)
		const body = yield* bodyOf(StartRequest, "Send a prompt, a project or null, and an agent")
		const project = body.project === null ? null : ProjectId.make(body.project)
		const sessionId = CodeSessionId.make(`code_${(yield* random.uuidV4()).replaceAll("-", "")}`)
		const title = titleOf(body.prompt)
		const brief = project === null ? "" : yield* projectBrief(headers, project)
		const checkfuId = yield* checkfu.start({
			kiraId: sessionId,
			harness: body.harness,
			model: body.model,
			title,
			text: brief === "" ? body.prompt : `${brief}${BRIEF_END}${body.prompt}`,
		})
		yield* client.CodeSessionStart(
			{
				sessionId,
				title: CodeTitle.plain(sessionId, title),
				project,
				harness: body.harness,
				model: body.model,
				checkfu: checkfuId,
			},
			{ headers, consistency: "strong" },
		)
		return HttpServerResponse.jsonUnsafe({ id: sessionId })
	})

	const feed = (id: string) =>
		Effect.gen(function* () {
			const request = yield* HttpServerRequest
			const card = yield* sessionOf(request.headers, id)
			const after = Number(new URL(request.url, "http://kira").searchParams.get("after") ?? "0")
			const items = checkfu.follow(card.checkfu, Number.isSafeInteger(after) ? after : 0)
			return HttpServerResponse.stream(
				items.pipe(
					Stream.map(sseOf),
					Stream.encodeText,
					// a stream that breaks ends the response; the screen reconnects after the last event
					Stream.catchCause(() => Stream.empty),
				),
				{
					contentType: "text/event-stream",
					headers: { "cache-control": "no-cache, no-transform" },
				},
			)
		})

	const message = (id: string) =>
		Effect.gen(function* () {
			const { headers } = yield* HttpServerRequest
			const card = yield* sessionOf(headers, id)
			const body = yield* bodyOf(MessageRequest, "Send some text")
			yield* checkfu.message(card.checkfu, body.text)
			return HttpServerResponse.empty({ status: 204 })
		})

	const interrupt = (id: string) =>
		Effect.gen(function* () {
			const { headers } = yield* HttpServerRequest
			const card = yield* sessionOf(headers, id)
			yield* checkfu.interrupt(card.checkfu)
			return HttpServerResponse.empty({ status: 204 })
		})

	const decodeHarness = Schema.decodeUnknownOption(CodeHarness)
	const models = Effect.gen(function* () {
		const request = yield* HttpServerRequest
		yield* personOf(request.headers)
		const asked = new URL(request.url, "http://kira").searchParams.get("harness")
		const harness = yield* Effect.mapError(
			Effect.fromOption(decodeHarness(asked)),
			() => new Refused({ status: 400, message: "Name a harness: pi, claude-code or codex" }),
		)
		return HttpServerResponse.jsonUnsafe({ models: yield* checkfu.models(harness) })
	})

	const route = (path: string, method: string) => {
		if (path === "/api/code/models" && method === "GET") {
			return models
		}
		if (path === "/api/code/sessions" && method === "POST") {
			return start
		}
		const match = /^\/api\/code\/sessions\/(code_[0-9a-f]{32})\/(feed|messages|interrupt)$/u.exec(
			path,
		)
		const [, id = "", action] = match ?? []
		if (action === "feed" && method === "GET") {
			return feed(id)
		}
		if (action === "messages" && method === "POST") {
			return message(id)
		}
		if (action === "interrupt" && method === "POST") {
			return interrupt(id)
		}
		return undefined
	}

	/** Answers a Code route, or None when the path is not one. */
	return (path: string, method: string) =>
		Option.map(Option.fromUndefinedOr(route(path, method)), (handle) =>
			handle.pipe(
				Effect.catchTags({
					Refused: (refused) =>
						Effect.succeed(
							HttpServerResponse.jsonUnsafe({ error: refused.message }, { status: refused.status }),
						),
					CheckfuError: (failed) =>
						Effect.succeed(
							HttpServerResponse.jsonUnsafe(
								{ error: `The agent host answered ${failed.status}: ${failed.message}` },
								{ status: 502 },
							),
						),
				}),
				Effect.catchCause((cause) =>
					Effect.succeed(
						HttpServerResponse.jsonUnsafe(
							{ error: "Code couldn't do that.", detail: String(cause).slice(0, 300) },
							{ status: 500 },
						),
					),
				),
			),
		)
}).pipe(Effect.provide(SecureRandom.layerWebCrypto))
