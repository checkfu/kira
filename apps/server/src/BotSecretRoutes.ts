import type { Board } from "@kira/board/Board"
import { BotId } from "@kira/board/Bots"
import { emailOf } from "@kira/board/People"
import { GivenSecret, ProjectSecretName } from "@kira/board/ProjectSecrets"
import type { Actor } from "@kira/board/Values"
import { BotSecretApi } from "@kira/wire/BotSecretApi"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import { HttpApiBuilder } from "effect/http-api"
import * as HttpRouter from "effect/http/HttpRouter"
import * as HttpServer from "effect/http/HttpServer"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import * as Semaphore from "effect/Semaphore"
import { Answered } from "./Answered.ts"
import { memberCalling } from "./Callers.ts"
import type { Checkfu } from "./Checkfu.ts"
import { declared, unkeptAnswer } from "./CodeDeclared.ts"
import { keepSecret, secretsAmong, takeSecret, travels, unkept, UNREAD } from "./MachineSecrets.ts"
import { answeringWith, shown } from "./RouteAnswers.ts"
import type { Answer } from "./RouteAnswers.ts"
import { orNotOurs, partsOf } from "./RouteCalls.ts"

/**
 * Where a person gives a bot of theirs a secret, the one time kira sees its value:
 *
 *   GET    /api/bots/:bot/secrets          the names, the hosts each may be sent to, by whom, when
 *   PUT    /api/bots/:bot/secrets/:name { value, hosts, header? }   sets a secret, or replaces it
 *   DELETE /api/bots/:bot/secrets/:name    takes it away
 *
 * As a project's (ProjectSecretRoutes.ts), in the bot's own vault: the one its person's conversations
 * and automations run under. A teammate's conversation with the bot runs under that teammate's vault,
 * so none of these reach it. A conversation is given its secrets as it begins, so a new one reaches
 * those begun after it; one taken away goes from all of them at once.
 */

type Service = Pick<Checkfu, "credentials" | "addSecret" | "replaceSecret" | "removeKey">

const OfBot = Schema.Struct({
	bot: BotId,
	name: Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_]{1,64}$/u)),
})

const FAULT = "bots: keeping a secret failed"
const answering = answeringWith(FAULT, "kira couldn't keep that.")
const KIND = { kira_key: "bot_secret" } as const

/** `checkfu`: undefined where this workspace has no agent service, which is where a value would go. */
export const makeBotSecretRoutes = (board: Board, checkfu: Service | undefined) => {
	const actorOf = memberCalling(board)
	/** One change at a time: what a removal counted is not stale by the time the board is told. */
	const one = Semaphore.makeUnsafe(1)

	/** A bot of the caller's own, and its vault on the service: another's is not found. */
	const mineFor = (actor: Actor, id: string) =>
		Effect.gen(function* () {
			const bot = board.hosted.get(id)
			if (bot === undefined || bot.owner !== emailOf(actor.by)) {
				return yield* new Answered({ status: 404, message: "You have no such bot." })
			}
			if (checkfu === undefined) {
				return yield* new Answered({
					status: 409,
					message: "Secrets are kept on the agent service, and this workspace has none set up.",
				})
			}
			const on = board.hosted.onHost(id)
			if (on === null) {
				return yield* new Answered({
					status: 409,
					message: `${bot.name} isn't on the agent service yet, so it has no vault to keep a secret in.`,
				})
			}
			return { service: checkfu, vault: on.vault }
		})

	const listed = ({ service, vault }: { readonly service: Service; readonly vault: string }) =>
		Effect.map(Effect.mapError(service.credentials(vault), unkept), (credentials) =>
			secretsAmong(credentials, KIND),
		)

	/** What the bot holds after a change; the board is told whether that is anything at all. */
	const settled = (bot: string, on: { readonly service: Service; readonly vault: string }) =>
		Effect.gen(function* () {
			const secrets = yield* listed(on)
			board.hosted.holdsSecrets(bot, secrets.length > 0, yield* Clock.currentTimeMillis)
			return secrets
		})

	const read = (bot: string) =>
		Effect.gen(function* () {
			const on = yield* mineFor(yield* actorOf, bot)
			return { secrets: yield* listed(on) }
		})

	const give = (bot: string, name: string): Answer =>
		Effect.gen(function* () {
			const actor = yield* actorOf
			const request = yield* HttpServerRequest
			const body = yield* Effect.mapError(
				Effect.flatMap(request.json, Schema.decodeUnknownEffect(GivenSecret)),
				() => new Answered({ status: 400, message: UNREAD }),
			)
			if (!Schema.is(ProjectSecretName)(name)) {
				return yield* new Answered({ status: 400, message: UNREAD })
			}
			const on = yield* mineFor(actor, bot)
			// said first: from here no conversation starts until the bot asks before what could send it
			board.hosted.holdsSecrets(bot, true, yield* Clock.currentTimeMillis)
			yield* keepSecret(
				on.service,
				on.vault,
				{ ...KIND, kira_bot: bot },
				{
					name,
					hosts: body.hosts,
					...travels(body.header),
					by:
						board.people.list().find((each) => each.email === emailOf(actor.by))?.name ??
						"A teammate",
				},
				body.value,
			).pipe(Effect.tapError(() => Effect.ignore(settled(bot, on))))
			return shown({ secrets: yield* settled(bot, on) })
		})

	const take = (bot: string, name: string): Answer =>
		Effect.gen(function* () {
			const on = yield* mineFor(yield* actorOf, bot)
			yield* takeSecret(on.service, on.vault, KIND, name)
			return shown({ secrets: yield* settled(bot, on) })
		})

	const group = HttpApiBuilder.group(BotSecretApi, "botSecrets", (handlers) =>
		handlers.handle("secrets", ({ params }) =>
			Effect.andThen(unkeptAnswer, declared(read(params.bot), FAULT)),
		),
	)

	const ofSecret = (answer: (bot: string, name: string) => Answer) =>
		partsOf(OfBot).pipe(Effect.flatMap(({ bot, name }) => answering(answer(bot, name))))

	const routes = Layer.mergeAll(
		HttpApiBuilder.layer(BotSecretApi).pipe(
			Layer.provide(group),
			Layer.provide(HttpServer.layerServices),
		),
		HttpRouter.add(
			"PUT",
			"/api/bots/:bot/secrets/:name",
			ofSecret((bot, name) => one.withPermits(1)(give(bot, name))),
		),
		HttpRouter.add(
			"DELETE",
			"/api/bots/:bot/secrets/:name",
			ofSecret((bot, name) => one.withPermits(1)(take(bot, name))),
		),
	)

	/** Answers a bot secret's call, or None when it is not one. */
	return Effect.map(HttpRouter.toHttpEffect(routes), orNotOurs)
}
