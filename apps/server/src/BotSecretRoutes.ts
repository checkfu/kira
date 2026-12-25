import type { Board } from "@kira/board/Board"
import { BotId } from "@kira/board/Bots"
import { emailOf } from "@kira/board/People"
import { GivenSecret, ProjectSecretName } from "@kira/board/ProjectSecrets"
import type { Actor } from "@kira/board/Values"
import type { NewSecret } from "@kira/board/SecretRefs"
import { BotSecretApi } from "@kira/wire/BotSecretApi"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import { HttpApiBuilder } from "effect/http-api"
import * as HttpRouter from "effect/http/HttpRouter"
import * as HttpServer from "effect/http/HttpServer"
import * as Layer from "effect/Layer"
import type * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import * as Semaphore from "effect/Semaphore"
import { Answered } from "./Answered.ts"
import { memberCalling } from "./Callers.ts"
import type { Checkfu } from "./Checkfu.ts"
import { declared, unkeptAnswer } from "./CodeDeclared.ts"
import type { Secret } from "./MachineSecrets.ts"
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
 *
 * One the bot asked its person for comes by the ask's id instead (AutomationSecretRoutes.ts), and is
 * kept here as the ask named it (`keepFor`).
 */

type Service = Pick<Checkfu, "credentials" | "addSecret" | "replaceSecret" | "removeKey">

const OfBot = Schema.Struct({
	bot: BotId,
	name: Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_]{1,64}$/u)),
})

const FAULT = "bots: keeping a secret failed"
const answering = answeringWith(FAULT, "kira couldn't keep that.")
const KIND = { kira_key: "bot_secret" } as const

const ofSecret = (answer: (bot: string, name: string) => Answer) =>
	partsOf(OfBot).pipe(Effect.flatMap(({ bot, name }) => answering(answer(bot, name))))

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
		Effect.mapBoth(service.credentials(vault), {
			onFailure: unkept,
			onSuccess: (credentials) => secretsAmong(credentials, KIND),
		})

	/** What the bot holds after a change; the board is told whether that is anything at all. */
	const settled = (bot: string, on: { readonly service: Service; readonly vault: string }) =>
		Effect.gen(function* () {
			const secrets = yield* listed(on)
			board.hosted.holdsSecrets(bot, secrets.length > 0, yield* Clock.currentTimeMillis)
			return secrets
		})

	/** The list as the vault has it, which settles what a restored workspace says of it. */
	const read = (bot: string) =>
		Effect.gen(function* () {
			const on = yield* mineFor(yield* actorOf, bot)
			return { secrets: yield* one.withPermits(1)(settled(bot, on)) }
		})

	/** Keeps a secret in the vault of a bot of the caller's; answers all the bot then holds. */
	const keep = (actor: Actor, bot: string, secret: Omit<Secret, "by">, value: Redacted.Redacted) =>
		one.withPermits(1)(
			Effect.gen(function* () {
				const on = yield* mineFor(actor, bot)
				const by =
					board.people.list().find((each) => each.email === emailOf(actor.by))?.name ?? "A teammate"
				// said first: from here no conversation starts until the bot asks before what could send it
				board.hosted.holdsSecrets(bot, true, yield* Clock.currentTimeMillis)
				yield* keepSecret(
					on.service,
					on.vault,
					{ ...KIND, kira_bot: bot },
					{ ...secret, by },
					value,
				).pipe(Effect.tapError(() => Effect.ignore(settled(bot, on))))
				return yield* settled(bot, on)
			}),
		)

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
			const secret = { name, hosts: body.hosts, ...travels(body.header) }
			return shown({ secrets: yield* keep(actor, bot, secret, body.value) })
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

	const routes = Layer.mergeAll(
		HttpApiBuilder.layer(BotSecretApi).pipe(
			Layer.provide(group),
			Layer.provide(HttpServer.layerServices),
		),
		HttpRouter.add("PUT", "/api/bots/:bot/secrets/:name", ofSecret(give)),
		HttpRouter.add(
			"DELETE",
			"/api/bots/:bot/secrets/:name",
			ofSecret((bot, name) => one.withPermits(1)(take(bot, name))),
		),
	)

	return {
		/** Answers a bot secret's call, or None when it is not one. */
		calls: Effect.map(HttpRouter.toHttpEffect(routes), orNotOurs),
		/**
		 * Keeps a secret a bot asked its person for as its own: bound to the host the ask's card named and
		 * no other, in the ask's header. The caller has checked the ask is this person's and still open.
		 */
		keepFor: (actor: Actor, bot: string, asked: NewSecret, value: Redacted.Redacted) =>
			keep(
				actor,
				bot,
				{
					name: asked.name,
					hosts: [new URL(asked.site).host],
					header: asked.header,
					before: asked.before,
				},
				value,
			),
	}
}
