import type { Board } from "@kira/board/Board"
import { BOT_MESSAGE_MOST } from "@kira/board/HostedBots"
import type { BotChat } from "@kira/board/HostedBots"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Headers from "effect/http/Headers"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import { Answered, askBoard } from "./Answered.ts"
import { sseOf } from "./Checkfu.ts"
import type { CheckfuError, makeCheckfu } from "./Checkfu.ts"
import { standingAfter } from "./CodeRuns.ts"
import { answeringFault } from "./Recover.ts"

/**
 * What a chat with a bot that lives in Kira asks of its run on the host:
 *
 *   GET  /api/bots/chats/:id/feed        the chat's feed (server-sent events), after ?after=
 *   POST /api/bots/chats/:id/messages    { text, pictures? }: pictures as { mediaType, data } in base64
 *   POST /api/bots/chats/:id/interrupt   stops the bot's turn
 *   POST /api/bots/chats/:id/live        a link to watch and use the browser the bot drives: { url, expiresAt }
 *
 * A chat is its person's alone: anyone else's is not found. Starting one is a command on the
 * board; its run is started by the server (see BotTending).
 */

type Checkfu = Pick<
	Effect.Success<ReturnType<typeof makeCheckfu>>,
	"follow" | "message" | "interrupt" | "liveView"
>

/** The most pictures one message takes, and all their bytes together in base64: what the host takes. */
export const PICTURES_MOST = 8
export const PICTURE_BYTES_MOST = 1_400_000

const MessageRequest = Schema.Struct({
	text: Schema.String.check(Schema.isMaxLength(BOT_MESSAGE_MOST)),
	pictures: Schema.optional(
		Schema.Array(
			Schema.Struct({
				mediaType: Schema.Literals(["image/png", "image/jpeg", "image/gif", "image/webp"]),
				data: Schema.String.check(
					Schema.isMinLength(1),
					Schema.isPattern(/^[A-Za-z0-9+/]+={0,2}$/u),
				),
			}),
		).check(Schema.isMaxLength(PICTURES_MOST)),
	),
})
const CHAT_ROUTE = /^\/api\/bots\/chats\/(chat_[0-9a-z]{8,64})\/(feed|messages|interrupt|live)$/u

type Answer = Effect.Effect<
	HttpServerResponse.HttpServerResponse,
	Answered | CheckfuError,
	HttpServerRequest
>

/** How old an event may be and still say how a chat's bot stands now. */
const FRESH = 60_000

const runOf = (chat: BotChat) =>
	chat.run === null
		? Effect.fail(new Answered({ status: 409, message: "The chat is still starting" }))
		: Effect.succeed(chat.run)

export const makeBotRoutes = (
	board: Board,
	checkfu: Checkfu,
	told: Effect.Effect<void> = Effect.void,
) => {
	/** The member calling, and their own chat. */
	const chatOf = (id: string) =>
		Effect.gen(function* () {
			const request = yield* HttpServerRequest
			const email = yield* Effect.mapError(
				Effect.fromOption(Headers.get(request.headers, ACTOR_HEADER)),
				() => new Answered({ status: 401, message: "Signed out" }),
			)
			const at = yield* Clock.currentTimeMillis
			const actor = yield* askBoard(() => board.bots.admit(email, null, "screen", at))
			return yield* askBoard(() => board.hosted.ownChat(id, actor))
		})

	const feed = (id: string): Answer =>
		Effect.gen(function* () {
			const chat = yield* chatOf(id)
			if (chat.run === null) {
				// nothing to follow yet: the screen asks again shortly
				return HttpServerResponse.stream(Stream.empty, { contentType: "text/event-stream" })
			}
			const request = yield* HttpServerRequest
			const after = Number(new URL(request.url, "http://kira").searchParams.get("after") ?? "0")
			const items = checkfu.follow(chat.run, Number.isSafeInteger(after) ? after : 0).pipe(
				// how its bot stands, kept as it is seen, so its row says it without opening the chat
				Stream.tap((item) => {
					const standing = item._tag === "Event" ? standingAfter(item.event) : undefined
					if (item._tag !== "Event" || standing === undefined) {
						return Effect.void
					}
					return Effect.flatMap(Clock.currentTimeMillis, (at) =>
						!(Date.parse(item.event.at) >= at - FRESH)
							? Effect.void
							: Effect.andThen(
									Effect.sync(() => board.hosted.stood(id, standing, at)),
									told,
								),
					)
				}),
			)
			return HttpServerResponse.stream(
				items.pipe(
					Stream.map(sseOf),
					Stream.encodeText,
					// a stream that breaks ends the response; the screen reconnects after the last event
					Stream.catchCause((cause) =>
						Stream.fromEffect(Effect.logWarning(`bots: the feed of ${id} broke`, cause)).pipe(
							Stream.drain,
						),
					),
				),
				{
					contentType: "text/event-stream",
					headers: { "cache-control": "no-cache, no-transform" },
				},
			)
		})

	const message = (id: string): Answer =>
		Effect.gen(function* () {
			const chat = yield* chatOf(id)
			const run = yield* runOf(chat)
			const request = yield* HttpServerRequest
			const body = yield* Effect.mapError(
				Effect.flatMap(request.json, Schema.decodeUnknownEffect(MessageRequest)),
				() =>
					new Answered({
						status: 400,
						message: "Send some text, or pictures (PNG, JPEG, GIF or WebP).",
					}),
			)
			const pictures = body.pictures ?? []
			const text = body.text.trim()
			if (text === "" && pictures.length === 0) {
				return yield* new Answered({ status: 400, message: "Send some text, or a picture." })
			}
			if (pictures.reduce((sum, picture) => sum + picture.data.length, 0) > PICTURE_BYTES_MOST) {
				return yield* new Answered({
					status: 413,
					message: "Those pictures are too big together: send fewer, or smaller ones.",
				})
			}
			yield* checkfu.message(run, text, pictures)
			const at = yield* Clock.currentTimeMillis
			yield* askBoard(() => {
				board.hosted.touched(id, at)
				board.hosted.stood(id, "working", at)
			})
			yield* told
			return HttpServerResponse.empty({ status: 204 })
		})

	const interrupt = (id: string): Answer =>
		Effect.gen(function* () {
			yield* checkfu.interrupt(yield* Effect.flatMap(chatOf(id), runOf))
			return HttpServerResponse.empty({ status: 204 })
		})

	/** Its person only: the link lets whoever holds it use the browser, so it is never kept. */
	const live = (id: string): Answer =>
		Effect.gen(function* () {
			const view = yield* checkfu.liveView(yield* Effect.flatMap(chatOf(id), runOf))
			return HttpServerResponse.jsonUnsafe(view, { headers: { "cache-control": "no-store" } })
		})

	const route = (path: string, method: string): Answer | undefined => {
		const [, id = "", action] = CHAT_ROUTE.exec(path) ?? []
		if (action === "feed" && method === "GET") {
			return feed(id)
		}
		if (action === "messages" && method === "POST") {
			return message(id)
		}
		if (action === "live" && method === "POST") {
			return live(id)
		}
		if (action === "interrupt" && method === "POST") {
			return interrupt(id)
		}
		return undefined
	}

	/** Answers a chat route, or None when the path is not one. */
	return (path: string, method: string) =>
		Option.map(Option.fromUndefinedOr(route(path, method)), (answer) =>
			answer.pipe(
				Effect.catchTags({
					Answered: (refused) =>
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
				answeringFault(`bots: ${method} ${path} failed`, "The bot couldn't do that."),
			),
		)
}
