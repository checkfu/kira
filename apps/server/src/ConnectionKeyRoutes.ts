import type { Board } from "@kira/board/Board"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import { emailOf } from "@kira/board/People"
import { NewSecret, SecretValue } from "@kira/board/SecretRefs"
import type { Actor } from "@kira/board/Values"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Headers from "effect/http/Headers"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import { Answered, askBoard } from "./Answered.ts"
import type { CheckfuError, makeCheckfu } from "./Checkfu.ts"
import { answeringFault } from "./Recover.ts"
import { credentialCovers } from "./ToolCredentials.ts"

/**
 * Where a person gives a connection a key, the one time Kira sees it. A connection is an outside
 * server given to one of their bots; its key goes straight to the agent service, into that bot's
 * own vault, bound to that server's address alone:
 *
 *   GET    /api/connections/:id/key              whether one is set, for which address, by whom, when
 *   POST   /api/connections/:id/key { value, header? }   sets it, or replaces its value
 *   DELETE /api/connections/:id/key              takes it away
 *
 * The address is the connection's, read here: nothing a form sends can name another. The value is
 * kept nowhere here: no row, answer or log line holds it, nor what the service said of a request
 * that carried it (a refusal there can repeat what it was sent).
 */

type Checkfu = Pick<
	Effect.Success<ReturnType<typeof makeCheckfu>>,
	"credentials" | "addKey" | "removeKey" | "replaceSecret"
>

export const KEY_PATH = "/api/connections"

const Given = Schema.Struct({
	value: SecretValue,
	/** how it is sent: Authorization as a bearer by default, or a header of its own, the value alone */
	header: Schema.optional(NewSecret.fields.header),
})

const UNREAD =
	"That can't be a key. Its value is 8 characters or more with no spaces, and a header is a name such as X-Api-Key."

const unkept = (failed: CheckfuError): Answered =>
	new Answered({
		status: 502,
		message:
			failed.status >= 400 && failed.status < 500
				? `The agent service wouldn't keep it (${failed.status}).`
				: `The agent service couldn't be reached (${failed.status}), so nothing was saved: try again.`,
	})

type Answer = Effect.Effect<HttpServerResponse.HttpServerResponse, Answered, HttpServerRequest>

const shown = (key: unknown) =>
	HttpServerResponse.jsonUnsafe(key, { headers: { "cache-control": "no-store" } })

/** `checkfu`: undefined where this workspace has no agent service, which is where a key would go. */
export const makeConnectionKeyRoutes = (board: Board, checkfu: Checkfu | undefined) => {
	const host =
		checkfu === undefined
			? Effect.fail(
					new Answered({
						status: 409,
						message: "Keys are kept on the agent service, and this workspace has none set up.",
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

	/**
	 * The connection, its bot's vault on the host, and the person: only the person whose bot it is
	 * (as for the bot's other settings), and only for a bot that lives on the agent service.
	 */
	const mineFor = (actor: Actor, id: string) =>
		Effect.gen(function* () {
			const connection = board.connections.get(id)
			const bot = connection === undefined ? undefined : board.hosted.get(connection.owner)
			if (connection === undefined || bot === undefined || bot.owner !== emailOf(actor.by)) {
				return yield* Effect.fail(
					new Answered({ status: 404, message: "There is no such connection." }),
				)
			}
			const on = board.hosted.onHost(bot.id)
			if (on === null) {
				return yield* Effect.fail(
					new Answered({
						status: 409,
						message: `${bot.name} isn't on the agent service yet, so it has no vault to keep a key in.`,
					}),
				)
			}
			const name = board.people.list().find((each) => each.email === emailOf(actor.by))?.name
			return { connection, vault: on.vault, by: name ?? "A teammate", bot: bot.id }
		})

	const mine = (id: string) => Effect.flatMap(actorOf, (actor) => mineFor(actor, id))

	/** The keys the bot's vault holds for the connection's address, and what the page says of them. */
	const state = (vault: string, server: string) =>
		Effect.gen(function* () {
			const service = yield* host
			const held = (yield* Effect.mapError(service.credentials(vault), unkept)).filter((each) =>
				credentialCovers(each.auth, server),
			)
			const [first] = held
			return {
				held,
				shown: {
					address: server,
					set: first !== undefined,
					by: first?.metadata?.["kira_set_by"] ?? null,
					at: first?.created_at ?? null,
				},
			}
		})

	const read = (id: string): Answer =>
		Effect.gen(function* () {
			const found = yield* mine(id)
			return shown((yield* state(found.vault, found.connection.server)).shown)
		})

	/**
	 * Sets a connection's key, or a new value for the one it has: in its bot's own vault, bound to
	 * the connection's address (read here, never given). `found` is `mineFor`'s answer.
	 */
	const keep = (
		found: Effect.Success<ReturnType<typeof mineFor>>,
		secret: string,
		header: string,
		before: string,
	) =>
		Effect.gen(function* () {
			const service = yield* host
			const { held } = yield* state(found.vault, found.connection.server)
			const value = Redacted.make(secret)
			const [only] = held
			if (held.length > 1 || (only !== undefined && only.auth.type !== "static_secret")) {
				return yield* Effect.fail(
					new Answered({
						status: 409,
						message:
							"The agent service holds a sign-in, or more than one key, for this server: remove it first.",
					}),
				)
			}
			if (only === undefined) {
				yield* Effect.mapError(
					service.addKey(
						found.vault,
						{ server: found.connection.server, header, before, by: found.by },
						value,
					),
					unkept,
				)
			} else {
				const replaced = yield* Effect.mapError(
					service.replaceSecret({ vault: found.vault, credential: only.id }, value),
					unkept,
				)
				// a service that no longer knows it is given it anew
				if (!replaced) {
					yield* Effect.mapError(
						service.addKey(
							found.vault,
							{ server: found.connection.server, header, before, by: found.by },
							value,
						),
						unkept,
					)
				}
			}
			// the bot's agent is told at the next look: its connection may now be used, or no longer
			board.hosted.nudge(found.bot, yield* Clock.currentTimeMillis)
			return (yield* state(found.vault, found.connection.server)).shown
		})

	const give = (id: string): Answer =>
		Effect.gen(function* () {
			const found = yield* mine(id)
			const request = yield* HttpServerRequest
			const body = yield* Effect.mapError(
				Effect.flatMap(request.json, Schema.decodeUnknownEffect(Given)),
				() => new Answered({ status: 400, message: UNREAD }),
			)
			const header = body.header ?? "Authorization"
			return shown(
				yield* keep(found, body.value, header, header === "Authorization" ? "Bearer " : ""),
			)
		})

	const remove = (id: string): Answer =>
		Effect.gen(function* () {
			const found = yield* mine(id)
			const service = yield* host
			const { held } = yield* state(found.vault, found.connection.server)
			yield* Effect.forEach(
				held.filter((each) => each.auth.type === "static_secret"),
				(each) => Effect.mapError(service.removeKey(found.vault, each.id), unkept),
				{ discard: true },
			)
			// the bot's agent is told at the next look: its connection may now be used, or no longer
			board.hosted.nudge(found.bot, yield* Clock.currentTimeMillis)
			return shown((yield* state(found.vault, found.connection.server)).shown)
		})

	const route = (path: string, method: string): Answer | undefined => {
		if (!path.startsWith(`${KEY_PATH}/`) || !path.endsWith("/key")) {
			return undefined
		}
		const id = path.slice(KEY_PATH.length + 1, -"/key".length)
		if (!Schema.is(Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{1,200}$/u)))(id)) {
			return undefined
		}
		return method === "GET"
			? read(id)
			: method === "POST"
				? give(id)
				: method === "DELETE"
					? remove(id)
					: undefined
	}

	/** Answers a connection key's route, or None when the path is not one. */
	const routes = (path: string, method: string) =>
		Option.map(Option.fromUndefinedOr(route(path, method)), (answer) =>
			answer.pipe(
				Effect.catchTag("Answered", (refused) =>
					Effect.succeed(
						HttpServerResponse.jsonUnsafe({ error: refused.message }, { status: refused.status }),
					),
				),
				answeringFault("connections: keeping a key failed", "Kira couldn't keep that key."),
			),
		)
	return Object.assign(routes, {
		/**
		 * Gives a connection the key a person gave a card for (a bot's ask): the connection as it is
		 * now, its bot's vault, its address; the header and its prefix are the ask's. The caller has
		 * checked the ask is still good.
		 */
		keepFor: (actor: Actor, connection: string, value: string, header: string, before: string) =>
			Effect.flatMap(mineFor(actor, connection), (found) => keep(found, value, header, before)),
	})
}
