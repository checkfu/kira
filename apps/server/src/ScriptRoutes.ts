import type { Board } from "@kira/board/Board"
import { SCRIPT_BOTS_PATH } from "@kira/board/Connect"
import { makeDoor } from "@kira/board/Door"
import { ASKED_WAIT_MOST, askedAfter } from "@kira/board/DoorAsked"
import type { DoorCall } from "@kira/board/DoorSchemas"
import { APP_URL_HEADER, BOT_KEY_HEADER } from "@kira/board/Handlers"
import { digestOf } from "@kira/board/HookSecret"
import { asking, REFUSAL_STATUS, refusal } from "@kira/board/Refused"
import type { Refused } from "@kira/board/Refused"
import * as Clock from "effect/Clock"
import { SecureRandom } from "effect/crypto"
import * as Effect from "effect/Effect"
import * as Headers from "effect/http/Headers"
import * as HttpRouter from "effect/http/HttpRouter"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { askedReading } from "./AskedReading.ts"
import type { Checkfu } from "./Checkfu.ts"
import { answeringFault } from "./Recover.ts"
import { orNotOurs } from "./RouteCalls.ts"
import type { Calls } from "./RouteCalls.ts"

/**
 * Bots, for a person's own script on a key they made for it (ScriptKeys.ts). The public door passes
 * these on, with the key unread, from the same paths under /api:
 *
 *   GET  /api/bots                                  the bots it may talk to
 *   POST /api/bots/:bot/messages      { message }   starts a conversation with one, by name or id
 *   POST /api/bots/chats/:id/messages { message }   says more in one it started
 *   GET  /api/bots/chats/:id?after=&wait=           how it stands and what the bot said, waited for
 *
 * They are the door's own BotAsk, BotSay and get, through the door's own gate, so a script may do here
 * exactly what it may do as a connected app. `Idempotency-Key` is the act's key: sent again with the
 * same words, nothing new starts.
 */

const Said = Schema.Struct({ message: Schema.String })
/** An idempotency key as a caller may write one. */
const isKey = Schema.is(Schema.String.check(Schema.isPattern(/^[\u0021-\u007E]{1,200}$/u)))

const waitOf = (words: string): number => {
	if (!/^\d{1,2}$/u.test(words) || Number(words) > ASKED_WAIT_MOST) {
		throw refusal("BadInput", `wait is a number of seconds, up to ${ASKED_WAIT_MOST}.`)
	}
	return Number(words)
}

/** A script's answer: JSON nothing keeps a copy of, a refusal by its name and in its words. */
const answered = <A, R>(answer: Effect.Effect<A, Refused, R>) =>
	answer.pipe(
		Effect.map((body) =>
			HttpServerResponse.jsonUnsafe(body, { headers: { "cache-control": "no-store" } }),
		),
		Effect.catch((refused) =>
			Effect.succeed(
				HttpServerResponse.jsonUnsafe(
					{ error: refused.message, refused: refused.tag },
					{ status: REFUSAL_STATUS[refused.tag] },
				),
			),
		),
		answeringFault("scripts: a call failed", "kira couldn't do that."),
	)

export const makeScriptRoutes = (
	board: Board,
	/** the agent service, which holds what bots say; without one there is nothing to talk to */
	host: Pick<Checkfu, "askedSince"> | undefined,
) => {
	const door = makeDoor(board, host !== undefined)
	/** The script calling, admitted anew at each look: its person may have turned it off. */
	const caller = Effect.gen(function* () {
		const { headers } = yield* HttpServerRequest
		const digest = yield* digestOf(Option.getOrElse(Headers.get(headers, BOT_KEY_HEADER), () => ""))
		const origin = Option.getOrUndefined(Headers.get(headers, APP_URL_HEADER))
		const seed = (yield* (yield* SecureRandom.SecureRandom).ulid).toLowerCase()
		const at = yield* Clock.currentTimeMillis
		return yield* asking((): DoorCall => {
			const keyed = board.scriptKeys.byKey(digest)
			if (keyed === undefined || !board.bots.signedIn(keyed.person, keyed.bot)) {
				throw refusal("SignedOut", "That key opens nothing here: make another in kira's settings.")
			}
			return {
				actor: board.bots.admit(keyed.person, keyed.bot, "mcp", at),
				link: (path) => (origin === undefined ? path : new URL(path, origin).toString()),
				newId: (type) => `${type}_${seed}`,
			}
		})
	}).pipe(Effect.provide(SecureRandom.layerWebCrypto))

	/** A part of the path, as the router read it. */
	const part = (name: string) => Effect.map(HttpRouter.params, (params) => params[name] ?? "")

	/** A message to a bot, by the act that sends it: its conversation's id, and where its person opens it. */
	const sent = (command: "BotAsk" | "BotSay", to: "bot" | "chat", name: string) =>
		Effect.gen(function* () {
			const call = yield* caller
			const request = yield* HttpServerRequest
			const { message } = yield* Effect.mapError(
				Effect.flatMap(request.json, Schema.decodeUnknownEffect(Said)),
				() => refusal("BadInput", 'Send {"message": "what to say to the bot"} as JSON.'),
			)
			const key = Option.getOrUndefined(Headers.get(request.headers, "idempotency-key"))
			const named = yield* part(name)
			return yield* asking(() => {
				if (key !== undefined && !isKey(key)) {
					throw refusal("BadInput", "An Idempotency-Key is 1 to 200 plain characters.")
				}
				const { chat } = door.act(
					{
						command,
						input: { [to]: named, message },
						...(key === undefined ? {} : { key }),
					},
					call,
				)
				if (chat === undefined) {
					// its key was this app's before, for something that was no message to a bot
					throw refusal(
						"IdTaken",
						"That key was used for something else. Give each message its own.",
					)
				}
				return { chat, url: call.link(`/bots/chats/${chat}`) }
			})
		})

	const routes = Layer.mergeAll(
		HttpRouter.add(
			"GET",
			SCRIPT_BOTS_PATH,
			answered(
				Effect.flatMap(caller, ({ actor }) => asking(() => ({ bots: board.botAsks.bots(actor) }))),
			),
		),
		HttpRouter.add(
			"POST",
			`${SCRIPT_BOTS_PATH}/:bot/messages`,
			answered(sent("BotAsk", "bot", "bot")),
		),
		HttpRouter.add(
			"POST",
			`${SCRIPT_BOTS_PATH}/chats/:id/messages`,
			answered(sent("BotSay", "chat", "id")),
		),
		HttpRouter.add(
			"GET",
			`${SCRIPT_BOTS_PATH}/chats/:id`,
			answered(
				Effect.gen(function* () {
					const chat = yield* part("id")
					const { searchParams } = new URL((yield* HttpServerRequest).url, "http://kira")
					const after = searchParams.get("after") ?? undefined
					const wait = yield* asking(() => waitOf(searchParams.get("wait") ?? "0"))
					const reading =
						host === undefined
							? undefined
							: yield* askedReading(
									host.askedSince,
									Effect.flatMap(caller, ({ actor }) =>
										asking(() => ({
											life: board.botAsks.get(chat, actor).life,
											after: askedAfter(after),
										})),
									),
									wait,
								)
					const call = yield* caller
					return yield* asking(
						() => door.get({ chat, after }, call, undefined, undefined, undefined, reading).chat,
					)
				}),
			),
		),
	)
	return Effect.map(HttpRouter.toHttpEffect(routes), (router): Calls => orNotOurs(router))
}
