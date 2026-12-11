import { CodeSessionId } from "@kira/code/CodeSession.id"
import * as Id from "@kira/kit/Id"
import * as Cloudflare from "@alchemy.run/cloudflare"
import type { CodeSessionCard } from "@kira/code/CodeSessions.view"
import { CodeHarness, CodeModel, CodePrompt, CodeTitle } from "@kira/code/CodeSession.values"
import { Email } from "@kira/core/Email"
import { ACTOR_HEADER } from "@kira/core/Session.middleware"
import { keyOfTask, WORKSPACE } from "@kira/core/Workspace"
import { prefixOf } from "@kira/core/Workspace/WorkspaceProfile.view"
import { WorkspaceApi } from "@kira/domain/WorkspaceApi.api"
import { ProjectId } from "@kira/core/Project/Project.id"
import * as SecureRandom from "effect/crypto/SecureRandom"
import * as Effect from "effect/Effect"
import * as Headers from "effect/http/Headers"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import type { CheckfuError } from "./Checkfu.ts"
import { makeCheckfu, Refused, sseOf } from "./Checkfu.ts"

/**
 * Code: coding sessions whose agents run on Checkfu. Kira keeps what each session is for (the
 * CodeSession record: who owns it, its project, its agent); Checkfu keeps the machine, the run and
 * the transcript. The screen never talks to Checkfu: every call comes through here, where the
 * person is checked against the session's owner.
 *
 *   GET  /api/code/models?harness=pi       the models that harness can run → { models }
 *   POST /api/code/sessions                { prompt, project, harness, model } → { id }, at once:
 *                                          the run starts on Checkfu after the answer
 *   POST /api/code/sessions/:id/retry      start the run again after a failed start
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

/** Its run, once one is attached: messages and stops wait for it. */
const runOf = (card: CodeSessionCard) =>
	card.checkfu === null
		? Effect.fail(new Refused({ status: 409, message: "The session is still starting" }))
		: Effect.succeed(card.checkfu)

/** Every route may answer with a refusal or a Checkfu failure, which the router turns into JSON. */
const handler = <E, R>(
	effect: Effect.Effect<HttpServerResponse.HttpServerResponse, E, R>,
): Effect.Effect<HttpServerResponse.HttpServerResponse, E | Refused | CheckfuError, R> => effect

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

	/** What the agent should know about the project it works for: its brief and its tasks. */
	const BRIEF_TASKS = 200
	const projectBrief = (headers: Headers.Headers, project: ProjectId) =>
		Effect.gen(function* () {
			const detail = yield* client.ProjectDetail.get(project, { headers })
			// The project's first tasks, oldest first: enough to say what the work is.
			const found = yield* client.TaskSearch({ project }, { headers, take: BRIEF_TASKS })
			if (detail?.project === undefined || detail.project === null) {
				return ""
			}
			const cards = found.entries.toSorted((a, b) => a.number - b.number)
			const sealed = [detail.project.title, detail.project.description].map(({ subject, box }) => ({
				subject,
				box,
			}))
			const texts = yield* client.OpenTexts({ texts: sealed }, { headers })
			const open = (text: { readonly box: string }) => texts[text.box] ?? ""
			const prefix = prefixOf(yield* client.WorkspaceProfile.get(WORKSPACE, { headers }))
			const tasks = cards.map(
				(card) => `- ${keyOfTask(prefix, card.number)} ${card.titleText} (${card.status})`,
			)
			return [
				`This session is for the project "${open(detail.project.title)}" in Kira, the team's tracker.`,
				open(detail.project.description) === ""
					? ""
					: `Project description:\n${open(detail.project.description)}`,
				tasks.length === 0 ? "" : `Its tasks:\n${tasks.join("\n")}`,
			]
				.filter((part) => part !== "")
				.join("\n\n")
		}).pipe(Effect.orElseSucceed(() => ""))

	/**
	 * Starts a recorded session's run on Checkfu and attaches it, or records why it could not. Runs
	 * after the screen has its answer, so it reports through the session, never by failing.
	 */
	const run = (
		headers: Headers.Headers,
		session: {
			readonly id: CodeSessionId
			readonly project: ProjectId | null
			readonly harness: CodeHarness
			readonly model: CodeModel
		},
		prompt: string,
		attempt: string,
	) =>
		Effect.gen(function* () {
			const brief = session.project === null ? "" : yield* projectBrief(headers, session.project)
			const started = yield* checkfu
				.start({
					kiraId: session.id,
					attempt,
					harness: session.harness,
					model: session.model,
					title: titleOf(prompt),
					text: brief === "" ? prompt : `${brief}${BRIEF_END}${prompt}`,
				})
				.pipe(Effect.result)
			if (started._tag === "Success") {
				yield* client.CodeSessionAttach(
					{ sessionId: session.id, checkfu: started.success },
					{ headers },
				)
				return
			}
			yield* Effect.logWarning("Code: Checkfu did not start a run", started.failure)
			yield* client.CodeSessionFail(
				{
					sessionId: session.id,
					// a 4xx other than a timeout or a rate limit is Checkfu saying no; the rest it may take later
					reason:
						started.failure.status >= 400 &&
						started.failure.status < 500 &&
						started.failure.status !== 408 &&
						started.failure.status !== 429
							? "refused"
							: "unreachable",
				},
				{ headers },
			)
		}).pipe(Effect.catchCause((cause) => Effect.logError("Code: starting a run failed", cause)))

	const start = Effect.gen(function* () {
		const { headers } = yield* HttpServerRequest
		yield* personOf(headers)
		const body = yield* bodyOf(StartRequest, "Send a prompt, a project or null, and an agent")
		const project = body.project === null ? null : ProjectId.make(body.project)
		const sessionId = CodeSessionId.make(Id.picked("code"))
		yield* client.CodeSessionStart(
			{
				sessionId,
				title: CodeTitle.plain(sessionId, titleOf(body.prompt)),
				prompt: CodePrompt.plain(sessionId, body.prompt),
				project,
				harness: body.harness,
				model: body.model,
			},
			{ headers, consistency: "strong" },
		)
		const session = { id: sessionId, project, harness: body.harness, model: body.model }
		yield* Cloudflare.waitUntil(run(headers, session, body.prompt, sessionId))
		return HttpServerResponse.jsonUnsafe({ id: sessionId })
	})

	const retry = (id: string) =>
		Effect.gen(function* () {
			const { headers } = yield* HttpServerRequest
			const card = yield* sessionOf(headers, id)
			if (card.checkfu !== null) {
				return HttpServerResponse.empty({ status: 204 })
			}
			if (card.prompt === null) {
				return yield* new Refused({
					status: 409,
					message: "This session has no prompt to start from",
				})
			}
			const texts = yield* client.OpenTexts(
				{ texts: [{ subject: card.prompt.subject, box: card.prompt.box }] },
				{ headers },
			)
			const prompt = texts[card.prompt.box] ?? ""
			if (prompt === "") {
				return yield* new Refused({ status: 409, message: "This session's prompt can't be read" })
			}
			const attempt = `${card.id}.${(yield* random.uuidV4()).replaceAll("-", "")}`
			yield* Cloudflare.waitUntil(run(headers, card, prompt, attempt))
			return HttpServerResponse.empty({ status: 202 })
		})

	const feed = (id: string) =>
		Effect.gen(function* () {
			const request = yield* HttpServerRequest
			const card = yield* sessionOf(request.headers, id)
			if (card.checkfu === null) {
				// Nothing to follow yet: the screen asks again shortly.
				return HttpServerResponse.stream(Stream.empty, { contentType: "text/event-stream" })
			}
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
			yield* checkfu.message(yield* runOf(card), body.text)
			return HttpServerResponse.empty({ status: 204 })
		})

	const interrupt = (id: string) =>
		Effect.gen(function* () {
			const { headers } = yield* HttpServerRequest
			const card = yield* sessionOf(headers, id)
			yield* checkfu.interrupt(yield* runOf(card))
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
			return handler(models)
		}
		if (path === "/api/code/sessions" && method === "POST") {
			return handler(start)
		}
		const match =
			/^\/api\/code\/sessions\/(code_[0-9a-f]{32})\/(feed|messages|interrupt|retry)$/u.exec(path)
		const [, id = "", action] = match ?? []
		if (action === "feed" && method === "GET") {
			return handler(feed(id))
		}
		if (action === "messages" && method === "POST") {
			return handler(message(id))
		}
		if (action === "interrupt" && method === "POST") {
			return handler(interrupt(id))
		}
		if (action === "retry" && method === "POST") {
			return handler(retry(id))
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
