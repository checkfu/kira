import type { Board } from "@kira/board/Board"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import { AskId } from "@kira/board/SecretAsks"
import { NewSecret, SecretName, SentSecret } from "@kira/board/SecretRefs"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Headers from "effect/http/Headers"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as HttpRouter from "effect/http/HttpRouter"
import * as Layer from "effect/Layer"
import * as Schema from "effect/Schema"
import { Answered, askBoard } from "./Answered.ts"
import type { CheckfuError, makeCheckfu } from "./Checkfu.ts"
import { makeConnectionKeyRoutes } from "./ConnectionKeyRoutes.ts"
import { answeringFault } from "./Recover.ts"
import { orNotOurs, partsOf } from "./RouteCalls.ts"

/**
 * Where a person gives a secret's value, the one time Kira sees it:
 *
 *   POST /api/automations/secrets          { name, site, header, before, value }: adds one
 *   POST /api/automations/secrets/:name    { value }: replaces its value
 *   POST /api/automations/secrets/asked/:id { value }: gives what a bot asked for, by its ask's id.
 *       What is kept is what the ask named (its name, site and header), never what is sent here
 *
 * The value goes straight to the agent service and is kept nowhere here. No answer and no log line
 * holds it, nor what the service said of a request that carried it: a refusal there can repeat
 * what it was sent.
 */

type Checkfu = Pick<
	Effect.Success<ReturnType<typeof makeCheckfu>>,
	"makeSecret" | "replaceSecret" | "credentials" | "addKey" | "removeKey"
>

export const SECRETS_PATH = "/api/automations/secrets"

const Added = Schema.Struct({ ...NewSecret.fields, value: SentSecret })
const Replaced = Schema.Struct({ value: SentSecret })

const UNREAD =
	"That can't be a secret. Its name is capital letters, digits and _, and its value is 8 characters or more with no spaces."

/** What its person is told when the agent service didn't keep a value: its status, not its words. */
const unkept = (failed: CheckfuError): Answered =>
	new Answered({
		status: 502,
		message:
			failed.status >= 400 && failed.status < 500
				? `The agent service wouldn't keep it (${failed.status}): check the address and the header.`
				: `The agent service couldn't be reached (${failed.status}), so nothing was saved: try again.`,
	})

type Answer = Effect.Effect<HttpServerResponse.HttpServerResponse, Answered, HttpServerRequest>

/** What was sent, read; what could not be is never quoted. */
const bodyOf = <S extends Schema.Top & { readonly DecodingServices: never }>(schema: S) =>
	Effect.gen(function* () {
		const request = yield* HttpServerRequest
		return yield* Effect.mapError(
			Effect.flatMap(request.json, Schema.decodeUnknownEffect(schema)),
			() => new Answered({ status: 400, message: UNREAD }),
		)
	})
/** What the parts of a route's path must look like: one that does not is not this file's. */
const OfAsk = Schema.Struct({ id: AskId })
const OfName = Schema.Struct({ name: SecretName })

/** What a route answers with: a refusal in its words, any other fault plainly. */
const answering = (answer: Answer) =>
	answer.pipe(
		Effect.catchTag("Answered", (refused) =>
			Effect.succeed(
				HttpServerResponse.jsonUnsafe({ error: refused.message }, { status: refused.status }),
			),
		),
		answeringFault("automations: keeping a secret failed", "Kira couldn't keep that secret."),
	)
const ofAsk = (answer: (id: string) => Answer) =>
	partsOf(OfAsk).pipe(Effect.flatMap(({ id }) => answering(answer(id))))
const ofName = (answer: (name: string) => Answer) =>
	partsOf(OfName).pipe(Effect.flatMap(({ name }) => answering(answer(name))))

const shown = (secret: unknown) =>
	HttpServerResponse.jsonUnsafe(secret, { headers: { "cache-control": "no-store" } })

/** `checkfu`: undefined where this workspace has no agent service, which is where a value would go. */
export const makeAutomationSecretRoutes = (board: Board, checkfu: Checkfu | undefined) => {
	const host =
		checkfu === undefined
			? Effect.fail(
					new Answered({
						status: 409,
						message: "Secrets are kept on the agent service, and this workspace has none set up.",
					}),
				)
			: Effect.succeed(checkfu)
	/** The member calling, on a screen: no bot comes this way. */
	const actorOf = Effect.gen(function* () {
		const request = yield* HttpServerRequest
		const email = yield* Effect.mapError(
			Effect.fromOption(Headers.get(request.headers, ACTOR_HEADER)),
			() => new Answered({ status: 401, message: "Signed out" }),
		)
		const at = yield* Clock.currentTimeMillis
		return yield* askBoard(() => board.bots.admit(email, null, "screen", at))
	})

	const add: Answer = Effect.gen(function* () {
		const actor = yield* actorOf
		const { value, ...given } = yield* bodyOf(Added)
		const service = yield* host
		const secret = yield* askBoard(() => board.secrets.mayAdd(given, actor))
		const held = yield* Effect.mapError(service.makeSecret(secret, value), unkept)
		return shown(yield* askBoard(() => board.secrets.added(secret, held, actor)))
	})

	const replace = (name: string): Answer =>
		Effect.gen(function* () {
			const actor = yield* actorOf
			const { value } = yield* bodyOf(Replaced)
			const service = yield* host
			const kept = yield* askBoard(() => board.secrets.mayReplace(name, actor))
			const there = yield* Effect.mapError(service.replaceSecret(kept, value), unkept)
			// a service that no longer knows it (one replaced by another) is given it anew
			const held = there ? kept : yield* Effect.mapError(service.makeSecret(kept, value), unkept)
			return shown(yield* askBoard(() => board.secrets.replaced(name, held, actor)))
		})

	/** What a bot asked its person for, kept: the ask's own words decide where it goes. */
	const give = (id: string): Answer =>
		Effect.gen(function* () {
			const actor = yield* actorOf
			const { value } = yield* bodyOf(Replaced)
			const service = yield* host
			const { secret: asked, connection } = yield* askBoard(() =>
				board.secretAsks.toSave(id, actor),
			)
			// a key for one of the bot's own connections goes into the bot's vault as that connection's,
			// the connection as it is now: nothing is sent if it is not the one the card showed
			if (connection !== null) {
				const keeper = makeConnectionKeyRoutes(board, checkfu)
				yield* keeper.keepFor(actor, connection, value, asked.header, asked.before)
				yield* askBoard(() => board.secretAsks.saved(id, actor))
				return shown({ saved: true })
			}
			const secret = yield* askBoard(() => board.secrets.mayAdd(asked, actor))
			const held = yield* Effect.mapError(service.makeSecret(secret, value), unkept)
			const kept = yield* askBoard(() => board.secrets.added(secret, held, actor))
			yield* askBoard(() => board.secretAsks.saved(id, actor))
			return shown(kept)
		})

	const routes = Layer.mergeAll(
		HttpRouter.add("POST", SECRETS_PATH, answering(add)),
		HttpRouter.add("POST", `${SECRETS_PATH}/asked/:id`, ofAsk(give)),
		HttpRouter.add("POST", `${SECRETS_PATH}/:name`, ofName(replace)),
	)

	/** Answers a secret's call, or None when it is not one. */
	return Effect.map(HttpRouter.toHttpEffect(routes), orNotOurs)
}
