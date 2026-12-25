import type { Board } from "@kira/board/Board"
import { emailOf } from "@kira/board/People"
import { SecretValue, SigningSecret, WRONG_SIGNING } from "@kira/board/SecretRefs"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import { HttpApiBuilder } from "effect/http-api"
import * as HttpRouter from "effect/http/HttpRouter"
import * as HttpServer from "effect/http/HttpServer"
import * as Layer from "effect/Layer"
import * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import { ChatAppApi } from "@kira/wire/ChatAppApi"
import type { LinkState } from "@kira/wire/ChatAppApi"
import { Answered, askBoard } from "./Answered.ts"
import { declared, unkeptAnswer } from "./CodeDeclared.ts"
import type { CatalogEntryRead, makeCheckfu } from "./Checkfu.ts"
import { answeringWith, shown, stillLinked, unlinked } from "./RouteAnswers.ts"
import type { Answer } from "./RouteAnswers.ts"
import { orNotOurs, partsOf } from "./RouteCalls.ts"
import { memberCalling } from "./Callers.ts"

/**
 * Where a member links their private conversation in their team's chat app to a bot, the one time
 * kira sees the app's token and signing secret:
 *
 *   GET    /api/chat-apps                             the chat apps the agent service can bind
 *   GET    /api/bots/:bot/chat-app                    their link, if they have one
 *   POST   /api/bots/:bot/chat-app { app, application, team, sender, token, signing }   links it
 *   DELETE /api/bots/:bot/chat-app                    takes it away
 *
 * One channel on the agent service for each linked member, which hears that member alone, by their own
 * ID in the app: what they write to it starts the bot under their own vault, the app's token kept in
 * that vault, and never under anyone else's, the bot's person included. The token goes to the vault and the signing secret
 * to the service; neither is kept here, in a row, an answer or a log line, nor is what the service
 * said of a request that carried them. A group conversation in the app is not linked. That the ID is the
 * member's own is their word: nothing here can check it.
 */

type Checkfu = Pick<
	Effect.Success<ReturnType<typeof makeCheckfu>>,
	| "addCatalogCredential"
	| "removeKey"
	| "bindChannel"
	| "revokeChannel"
	| "channelConversations"
	| "channelSteps"
	| "catalogEntries"
	| "catalogEntry"
>

const Id = Schema.String.check(Schema.isPattern(/^[A-Za-z0-9][A-Za-z0-9._-]{0,255}$/u))
const Given = Schema.Struct({
	/** which chat app, as the agent service's catalogue names it */
	app: Schema.String.check(Schema.isPattern(/^[a-z][a-z0-9_-]{0,79}$/u)),
	application: Id,
	team: Id,
	/** their own ID in the app: what it writes to the app's bot is all that is heard */
	sender: Id,
	token: SecretValue,
	/** read by `signingOf`, which says what is wrong with one */
	signing: Schema.String,
})

const UNREAD =
	"That isn't a link. Give the app's ID, the workspace's ID, your own user ID in the app, the bot's token and the app's signing secret."

/** The app's signing secret as it was sent, or what is wrong with it: the service's own rule. */
export const signingOf = (sent: string): Effect.Effect<Redacted.Redacted, Answered> =>
	Schema.is(SigningSecret)(sent)
		? Effect.succeed(Redacted.make(sent))
		: Effect.fail(new Answered({ status: 400, message: WRONG_SIGNING }))

/** What a chat app linked here is asked for beside its token: another asks for what the form has not. */
const ASKED = new Set(["application_id", "signing_secret"])
/** The token a chat app answers with, when it is one that can be linked from here. */
export const botTokenOf = ({ kinds, api, channel }: CatalogEntryRead) =>
	!kinds.includes("channel") ||
	(channel !== undefined &&
		(channel.inputs.length !== ASKED.size || !channel.inputs.every((each) => ASKED.has(each))))
		? undefined
		: api?.credentials.find(
				({ id, checkable }) => checkable && (channel === undefined || id === channel.credential),
			)

/** What a link is said to have heard before the service is asked. */
export const UNHEARD: Pick<LinkState, "conversations" | "steps" | "groups"> = {
	conversations: [],
	steps: [],
	groups: false,
}
/**
 * When messages last came in by a link, and until one has, what is left to do in the app's settings
 * for any to: nothing where the service can't say.
 */
export const heardBy = (
	service: Pick<Checkfu, "channelConversations" | "channelSteps">,
	channel: string,
) =>
	service.channelConversations(channel).pipe(
		Effect.flatMap((all) =>
			all.length > 0
				? Effect.succeed({
						...UNHEARD,
						conversations: all.map((each) => ({ at: each.last_activity_at })),
					})
				: Effect.map(service.channelSteps(channel), (steps) => ({ ...UNHEARD, steps })),
		),
		Effect.orElseSucceed(() => UNHEARD),
	)

/** What the part of a route's path must look like: a path that does not is not this file's. */
const OfBot = Schema.Struct({
	bot: Schema.String.check(Schema.isPattern(/^agent_[0-9a-z]{8,64}$/u)),
})

const answering = answeringWith("chat app: linking failed", "kira couldn't link that.")
const ofBot = (answer: (bot: string) => Answer) =>
	partsOf(OfBot).pipe(Effect.flatMap(({ bot }) => answering(answer(bot))))

export const makeChatAppRoutes = (board: Board, checkfu: Checkfu | undefined) => {
	const actorOf = memberCalling(board)

	/** Where the member's link stands, said for the card: group conversations are never linked. */
	const linkOf = (bot: string, person: string, now: number) => {
		const link = board.chatChannels.of(bot, person)
		if (link === undefined) {
			return { link: null, ...UNHEARD }
		}
		const { rests, untold } = board.chatChannels.standingOf(link, now)
		return {
			link: { type: link.type, sender: link.sender, path: link.path, at: link.createdAt },
			...UNHEARD,
			...(rests === null ? {} : { rests }),
			...(untold ? { untold } : {}),
		}
	}

	/** The bot, and the member's own vault for it: a bot they may chat with, made on the host. */
	const mineFor = (bot: string, person: string) =>
		Effect.gen(function* () {
			const found = board.hosted.get(bot)
			if (found === undefined || !board.hosted.reaches(bot, emailOf(person))) {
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
			const state = linkOf(bot, actor.by, actor.at)
			const link = board.chatChannels.of(bot, actor.by)
			return link === undefined || checkfu === undefined
				? state
				: { ...state, ...(yield* heardBy(checkfu, link.id)) }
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
			const entry = yield* Effect.mapError(service.catalogEntry(body.app), unlinked)
			const credential = botTokenOf(entry)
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
				unlinked,
			)
			const bound = yield* Effect.mapError(
				service.bindChannel({
					type: body.app,
					agent: found.agent,
					vault: found.vault,
					credential: kept,
					sender: body.sender,
					application: body.application,
					team: body.team,
					signing,
				}),
				unlinked,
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
						sender: body.sender,
						path: bound.path,
						application: body.application,
						team: body.team,
					},
					at,
				),
			).pipe(
				// the board refused it (the member pressed twice): the channel just made on the service is let
				// go, with the token it holds, so none is left that nothing of kira's names
				Effect.tapError(() =>
					Effect.andThen(
						Effect.ignore(service.revokeChannel(bound.id)),
						Effect.ignore(service.removeKey(found.vault, kept)),
					),
				),
			)
			return shown(linkOf(bot, actor.by, at), 201)
		})

	const remove = (bot: string): Answer =>
		Effect.gen(function* () {
			const actor = yield* actorOf
			const service = yield* host
			const link = board.chatChannels.of(bot, actor.by)
			if (link !== undefined) {
				yield* Effect.mapError(service.revokeChannel(link.id), stillLinked)
				yield* askBoard(() => board.chatChannels.revoked(link.id, actor.at))
			}
			return shown(linkOf(bot, actor.by, actor.at))
		})

	/** The chat apps the agent service can bind, as its catalogue lists them: by id and name. */
	const appsRead = Effect.gen(function* () {
		yield* actorOf
		const service = yield* host
		const page = yield* Effect.mapError(service.catalogEntries({ kind: "channel" }), unlinked)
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
