import type { Board } from "@kira/board/Board"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import { emailOf } from "@kira/board/People"
import { SecretValue, SigningSecret, WRONG_SIGNING } from "@kira/board/SecretRefs"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Headers from "effect/http/Headers"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import { HttpApiBuilder } from "effect/http-api"
import * as HttpRouter from "effect/http/HttpRouter"
import * as HttpServer from "effect/http/HttpServer"
import * as Layer from "effect/Layer"
import * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import { ChatAppApi } from "@kira/wire/ChatAppApi"
import { Answered, askBoard } from "./Answered.ts"
import { declared, unkeptAnswer } from "./CodeDeclared.ts"
import type { CheckfuError, makeCheckfu } from "./Checkfu.ts"
import { answeringFault } from "./Recover.ts"
import { orNotOurs, partsOf } from "./RouteCalls.ts"

/**
 * Where a member links their private conversation in their team's chat app to a bot, the one time
 * Kira sees the app's token and signing secret:
 *
 *   GET    /api/chat-apps                             the chat apps the agent service can bind
 *   GET    /api/bots/:bot/chat-app                    their link, if they have one
 *   POST   /api/bots/:bot/chat-app { app, application, team, space, token, signing }   links it
 *   DELETE /api/bots/:bot/chat-app                    takes it away
 *
 * One channel on the agent service for each linked member, bound to their one private conversation: what
 * they write there starts the bot under their own vault, the app's token kept in that vault, and never
 * under anyone else's, the bot's person included. The token goes to the vault and the signing secret
 * to the service; neither is kept here, in a row, an answer or a log line, nor is what the service
 * said of a request that carried them. A group conversation in the app is not linked.
 */

type Checkfu = Pick<
	Effect.Success<ReturnType<typeof makeCheckfu>>,
	| "addCatalogCredential"
	| "removeKey"
	| "bindChannel"
	| "revokeChannel"
	| "channelConversations"
	| "catalogEntries"
	| "catalogEntry"
>

const Id = Schema.String.check(Schema.isPattern(/^[A-Za-z0-9][A-Za-z0-9._-]{0,255}$/u))
const Given = Schema.Struct({
	/** which chat app, as the agent service's catalogue names it */
	app: Schema.String.check(Schema.isPattern(/^[a-z][a-z0-9_-]{0,79}$/u)),
	application: Id,
	team: Id,
	/** their own private conversation with the app's bot */
	space: Id,
	token: SecretValue,
	/** read by `signingOf`, which says what is wrong with one */
	signing: Schema.String,
})

const UNREAD =
	"That isn't a link. Give the app's ID, the workspace's ID, your own private conversation's ID, the bot's token and the app's signing secret."

/** The app's signing secret as it was sent, or what is wrong with it: the service's own rule. */
export const signingOf = (sent: string): Effect.Effect<Redacted.Redacted, Answered> =>
	Schema.is(SigningSecret)(sent)
		? Effect.succeed(Redacted.make(sent))
		: Effect.fail(new Answered({ status: 400, message: WRONG_SIGNING }))

const unkept = (failed: CheckfuError): Answered =>
	new Answered({
		status: 502,
		message:
			failed.status >= 400 && failed.status < 500
				? `The agent service wouldn't link it (${failed.status}).`
				: `The agent service couldn't be reached (${failed.status}), so nothing was linked: try again.`,
	})

type Answer = Effect.Effect<HttpServerResponse.HttpServerResponse, Answered, HttpServerRequest>

const shown = (body: unknown, status = 200) =>
	HttpServerResponse.jsonUnsafe(body, { status, headers: { "cache-control": "no-store" } })

/** What the part of a route's path must look like: a path that does not is not this file's. */
const OfBot = Schema.Struct({
	bot: Schema.String.check(Schema.isPattern(/^agent_[0-9a-z]{8,64}$/u)),
})

/** What a route answers with: a refusal in its words, any other fault plainly. */
const answering = (answer: Answer) =>
	answer.pipe(
		Effect.catchTag("Answered", (refused) =>
			Effect.succeed(
				HttpServerResponse.jsonUnsafe({ error: refused.message }, { status: refused.status }),
			),
		),
		answeringFault("chat app: linking failed", "Kira couldn't link that."),
	)
const ofBot = (answer: (bot: string) => Answer) =>
	partsOf(OfBot).pipe(Effect.flatMap(({ bot }) => answering(answer(bot))))

export const makeChatAppRoutes = (board: Board, checkfu: Checkfu | undefined) => {
	const actorOf = Effect.gen(function* () {
		const request = yield* HttpServerRequest
		const email = yield* Effect.mapError(
			Effect.fromOption(Headers.get(request.headers, ACTOR_HEADER)),
			() => new Answered({ status: 401, message: "Signed out" }),
		)
		const at = yield* Clock.currentTimeMillis
		return yield* askBoard(() => board.bots.admit(email, null, "screen", at))
	})

	/** Where the member's link stands, said for the card: group conversations are never linked. */
	const linkOf = (bot: string, person: string) => {
		const link = board.chatChannels.of(bot, person)
		return {
			link:
				link === undefined
					? null
					: { type: link.type, space: link.space, path: link.path, at: link.createdAt },
			conversations: [] as ReadonlyArray<{ readonly at: string }>,
			groups: false,
		}
	}

	/** The bot, and the member's own vault for it: a bot they may chat with, made on the host. */
	const mineFor = (bot: string, person: string) =>
		Effect.gen(function* () {
			const found = board.hosted.get(bot)
			if (found === undefined || (found.owner !== emailOf(person) && !found.shared)) {
				return yield* new Answered({ status: 404, message: "There is no such bot." })
			}
			const where = board.hosted.vaultFor(bot, person)
			if (where === null) {
				return yield* new Answered({
					status: 409,
					message: `${found.name} isn't on the agent service for you yet: start a chat with it first.`,
				})
			}
			return { bot: found, ...where }
		})

	const host =
		checkfu === undefined
			? Effect.fail(
					new Answered({
						status: 409,
						message:
							"A chat app is linked on the agent service, and this workspace has none set up.",
					}),
				)
			: Effect.succeed(checkfu)

	const linkRead = (bot: string) =>
		Effect.gen(function* () {
			const actor = yield* actorOf
			const state = linkOf(bot, actor.by)
			const link = board.chatChannels.of(bot, actor.by)
			// when messages last came in by the app: not read where the service can't say
			const said =
				link === undefined || checkfu === undefined
					? []
					: yield* checkfu.channelConversations(link.id).pipe(
							Effect.map((all) => all.map((each) => ({ at: each.last_activity_at }))),
							Effect.orElseSucceed(() => []),
						)
			return { ...state, conversations: said }
		})

	const give = (bot: string): Answer =>
		Effect.gen(function* () {
			const actor = yield* actorOf
			const service = yield* host
			const found = yield* mineFor(bot, actor.by)
			const request = yield* HttpServerRequest
			const body = yield* Effect.mapError(
				Effect.flatMap(request.json, Schema.decodeUnknownEffect(Given)),
				() => new Answered({ status: 400, message: UNREAD }),
			)
			const signing = yield* signingOf(body.signing)
			if (board.chatChannels.of(bot, actor.by) !== undefined) {
				return yield* new Answered({
					status: 409,
					message: "You have a chat app linked to this bot: take it away first.",
				})
			}
			// the app is one the agent service lists as a chat app, and takes a token it can keep itself
			const entry = yield* Effect.mapError(service.catalogEntry(body.app), unkept)
			const credential = entry.kinds.includes("channel")
				? entry.api?.credentials.find((each) => each.checkable)
				: undefined
			if (credential === undefined) {
				return yield* new Answered({
					status: 409,
					message: "The agent service can't link that app from here.",
				})
			}
			const name = board.people.list().find((each) => each.email === emailOf(actor.by))?.name
			// the app's token goes into the member's own vault, the service binding it to that app's addresses
			const pressedAt = yield* Clock.currentTimeMillis
			const kept = yield* Effect.mapError(
				service.addCatalogCredential(
					found.vault,
					{
						service: body.app,
						credential: credential.id,
						by: name ?? "A member",
						attempt: `kira-chat-app-token-${bot}-${pressedAt}`,
					},
					Redacted.make(body.token),
				),
				unkept,
			)
			const bound = yield* Effect.mapError(
				service.bindChannel({
					type: body.app,
					agent: found.agent,
					vault: found.vault,
					credential: kept,
					space: body.space,
					application: body.application,
					team: body.team,
					signing,
				}),
				unkept,
			).pipe(
				// nothing is left holding a token that links nothing
				Effect.tapError(() => Effect.ignore(service.removeKey(found.vault, kept))),
			)
			const at = yield* Clock.currentTimeMillis
			yield* askBoard(() =>
				board.chatChannels.made(
					{
						id: bound.id,
						bot,
						person: actor.by,
						type: body.app,
						space: body.space,
						path: bound.path,
						application: body.application,
						team: body.team,
					},
					at,
				),
			).pipe(
				// the board refused it (the member pressed twice): the channel just made on the service is let
				// go, with the token it holds, so none is left that nothing of Kira's names
				Effect.tapError(() =>
					Effect.andThen(
						Effect.ignore(service.revokeChannel(bound.id)),
						Effect.ignore(service.removeKey(found.vault, kept)),
					),
				),
			)
			return shown(linkOf(bot, actor.by), 201)
		})

	const remove = (bot: string): Answer =>
		Effect.gen(function* () {
			const actor = yield* actorOf
			const service = yield* host
			const link = board.chatChannels.of(bot, actor.by)
			if (link !== undefined) {
				yield* Effect.mapError(service.revokeChannel(link.id), unkept)
				yield* askBoard(() => board.chatChannels.revoked(link.id, actor.at))
			}
			return shown(linkOf(bot, actor.by))
		})

	/** The chat apps the agent service can bind, as its catalogue lists them: by id and name. */
	const appsRead = Effect.gen(function* () {
		yield* actorOf
		const service = yield* host
		const page = yield* Effect.mapError(service.catalogEntries({ kind: "channel" }), unkept)
		return { apps: page.data.map((each) => ({ id: each.id, name: each.name })) }
	})

	const chatAppsGroup = HttpApiBuilder.group(ChatAppApi, "chatApps", (handlers) =>
		handlers
			.handle("list", () =>
				Effect.andThen(unkeptAnswer, declared(appsRead, "chat app: linking failed")),
			)
			.handle("bot", ({ params }) =>
				Effect.andThen(unkeptAnswer, declared(linkRead(params.bot), "chat app: linking failed")),
			),
	)

	const routes = Layer.mergeAll(
		HttpApiBuilder.layer(ChatAppApi).pipe(
			Layer.provide(chatAppsGroup),
			Layer.provide(HttpServer.layerServices),
		),
		HttpRouter.add("POST", "/api/bots/:bot/chat-app", ofBot(give)),
		HttpRouter.add("DELETE", "/api/bots/:bot/chat-app", ofBot(remove)),
	)

	/** Answers a chat app route, or None when the path is not one. */
	return Effect.map(HttpRouter.toHttpEffect(routes), orNotOurs)
}
