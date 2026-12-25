import type { Board } from "@kira/board/Board"
import { WORKSPACE } from "@kira/board/Connections"
import type { Connection } from "@kira/board/Connections"
import { emailOf } from "@kira/board/People"
import { NewSecret, SentSecret } from "@kira/board/SecretRefs"
import type { Actor } from "@kira/board/Values"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import type * as HttpClient from "effect/http/HttpClient"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import { HttpApiBuilder } from "effect/http-api"
import * as HttpRouter from "effect/http/HttpRouter"
import * as HttpServer from "effect/http/HttpServer"
import * as Layer from "effect/Layer"
import * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import { ConnectionApi } from "@kira/wire/ConnectionApi"
import { Answered, askBoard } from "./Answered.ts"
import { declared, unkeptAnswer } from "./CodeDeclared.ts"
import type { CheckfuError, makeCheckfu } from "./Checkfu.ts"
import { answeringWith, ofConnectionWith, shown } from "./RouteAnswers.ts"
import type { Answer } from "./RouteAnswers.ts"
import { listSignedIn } from "./McpTools.ts"
import { orNotOurs } from "./RouteCalls.ts"
import { credentialsOf } from "./ToolCredentials.ts"
import { memberCalling } from "./Callers.ts"

/**
 * Where a person gives a connection a key, the one time kira sees it. A connection is an outside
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

const KEY_PATH = "/api/connections"

const Given = Schema.Struct({
	value: SentSecret,
	/** how it is sent: Authorization as a bearer by default, or a header of its own, the value alone */
	header: Schema.optional(NewSecret.fields.header),
})

const UNREAD =
	"That can't be a key. Its value is 8 characters or more with no spaces, and a header is a name such as X-Api-Key."

/** The agent service's own reason, kept short: said beside what kira could not do for it. */
const reasonOf = (failed: CheckfuError): string => {
	const said = failed.message.trim().replaceAll(/\s+/gu, " ").slice(0, 200)
	return said === "" ? "" : ` It said: ${said}`
}

export const unkept = (failed: CheckfuError): Answered =>
	new Answered({
		status: 502,
		message:
			failed.status >= 400 && failed.status < 500
				? `The agent service refused it (${failed.status}).${reasonOf(failed)}`
				: `The agent service couldn't be reached (${failed.status}), so nothing was saved: try again.`,
	})

const answering = answeringWith("connections: keeping a key failed", "kira couldn't keep that key.")
const ofConnection = ofConnectionWith(answering)

/** A connection's sign-in changed: each bot that holds it is looked at again. */
export const tellBots = (
	board: Pick<Board, "hosted">,
	{ owner, attached }: Pick<Connection, "owner" | "attached">,
	at: number,
): void => {
	for (const bot of owner === WORKSPACE ? attached : [owner]) {
		board.hosted.nudge(bot, at)
	}
}

/** Nothing is kept for a connection that ended: its key would be one nobody uses or sees. */
export const stillConnected = ({ state }: Pick<Connection, "state">) =>
	state === "disconnected"
		? Effect.fail(
				new Answered({
					status: 409,
					message: "This connection is disconnected: connect the server again instead.",
				}),
			)
		: Effect.void

/**
 * `checkfu`: undefined where this workspace has no agent service, which is where a key would go. `web`: asks
 * the connection's own server for its tools with the key it was given.
 */
export const makeConnectionKeyRoutes = (
	board: Board,
	checkfu: Checkfu | undefined,
	web: HttpClient.HttpClient,
) => {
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
	const actorOf = memberCalling(board)

	/**
	 * The connection, its bot's vault on the host, and the person: only the person whose bot it is
	 * (as for the bot's other settings), and only for a bot that lives on the agent service.
	 */
	const mineFor = (actor: Actor, id: string) =>
		Effect.gen(function* () {
			const connection = board.connections.get(id)
			if (connection === undefined) {
				return yield* new Answered({ status: 404, message: "There is no such connection." })
			}
			// the workspace's own connection keeps its key in the workspace's vault
			if (connection.owner === "workspace") {
				const vault = board.settings.workspaceVaultId()
				if (vault === null) {
					return yield* new Answered({
						status: 409,
						message:
							"The workspace has no vault on the agent service yet, so it has nowhere to keep a key.",
					})
				}
				const name = board.people.list().find((each) => each.email === emailOf(actor.by))?.name
				return { connection, vault, by: name ?? "A teammate", bot: null }
			}
			const bot = board.hosted.get(connection.owner)
			if (bot === undefined || bot.owner !== emailOf(actor.by)) {
				return yield* new Answered({ status: 404, message: "There is no such connection." })
			}
			const on = board.hosted.onHost(bot.id)
			if (on === null) {
				return yield* new Answered({
					status: 409,
					message: `${bot.name} isn't on the agent service yet, so it has no vault to keep a key in.`,
				})
			}
			const name = board.people.list().find((each) => each.email === emailOf(actor.by))?.name
			return { connection, vault: on.vault, by: name ?? "A teammate", bot: bot.id }
		})

	const mine = (id: string) => Effect.flatMap(actorOf, (actor) => mineFor(actor, id))
	/** The same, for a change: the workspace's own key is an admin's. */
	const toChange = (actor: Actor, id: string) =>
		Effect.gen(function* () {
			const found = yield* mineFor(actor, id)
			yield* stillConnected(found.connection)
			if (found.bot === null && found.connection.ownAccount !== emailOf(actor.by)) {
				yield* askBoard(() => board.people.needs("admin", actor))
			}
			return found
		})

	/** The keys the bot's vault holds for the connection's address, and what the page says of them. */
	const state = (vault: string, connection: Connection) =>
		Effect.gen(function* () {
			const service = yield* host
			const held = credentialsOf(
				yield* Effect.mapError(service.credentials(vault), unkept),
				connection,
				board.connections.list(connection.owner),
			)
			const [first] = held
			return {
				held,
				shown: {
					address: connection.server,
					set: first !== undefined,
					by: first?.metadata?.["kira_set_by"] ?? null,
					at: first?.created_at ?? null,
				},
			}
		})

	const readState = (id: string) =>
		Effect.gen(function* () {
			const found = yield* mine(id)
			return (yield* state(found.vault, found.connection)).shown
		})

	const keyGroup = HttpApiBuilder.group(ConnectionApi, "key", (handlers) =>
		handlers.handle("state", ({ params }) =>
			Effect.andThen(
				unkeptAnswer,
				declared(readState(params.id), "connections: keeping a key failed"),
			),
		),
	)

	/**
	 * Sets a connection's key, or a new value for the one it has: in its bot's own vault, bound to
	 * the connection's address (read here, never given). `found` is `mineFor`'s answer.
	 */
	const keep = (
		actor: Actor,
		found: Effect.Success<ReturnType<typeof mineFor>>,
		value: Redacted.Redacted,
		header: string,
		before: string,
	) =>
		Effect.gen(function* () {
			const service = yield* host
			const { held } = yield* state(found.vault, found.connection)
			const [only] = held
			if (held.length > 1 || (only !== undefined && only.auth.type !== "static_secret")) {
				return yield* new Answered({
					status: 409,
					message:
						"The agent service holds a sign-in, or more than one key, for this server: remove it first.",
				})
			}
			if (only === undefined) {
				yield* Effect.mapError(
					service.addKey(
						found.vault,
						{ connection: found.connection, header, before, by: found.by },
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
							{ connection: found.connection, header, before, by: found.by },
							value,
						),
						unkept,
					)
				}
			}
			// disconnected while the service was asked: this key goes too
			board.hostKeys.kept(found.connection.id)
			yield* listSignedIn(
				board,
				web,
				found.connection,
				{ header, value: Redacted.make(`${before}${Redacted.value(value)}`) },
				actor,
			)
			// the agents that hold it are told at the next look: it may now be used, or no longer
			tellBots(board, found.connection, yield* Clock.currentTimeMillis)
			return (yield* state(found.vault, found.connection)).shown
		})

	const give = (id: string): Answer =>
		Effect.gen(function* () {
			const actor = yield* actorOf
			const found = yield* toChange(actor, id)
			const request = yield* HttpServerRequest
			const body = yield* Effect.mapError(
				Effect.flatMap(request.json, Schema.decodeUnknownEffect(Given)),
				() => new Answered({ status: 400, message: UNREAD }),
			)
			const header = body.header ?? "Authorization"
			return shown(
				yield* keep(actor, found, body.value, header, header === "Authorization" ? "Bearer " : ""),
			)
		})

	const remove = (id: string): Answer =>
		Effect.gen(function* () {
			const found = yield* Effect.flatMap(actorOf, (actor) => toChange(actor, id))
			const service = yield* host
			const { held } = yield* state(found.vault, found.connection)
			yield* Effect.forEach(
				held.filter((each) => each.auth.type === "static_secret"),
				(each) => Effect.mapError(service.removeKey(found.vault, each.id), unkept),
				{ discard: true },
			)
			tellBots(board, found.connection, yield* Clock.currentTimeMillis)
			return shown((yield* state(found.vault, found.connection)).shown)
		})

	const routes = Layer.mergeAll(
		HttpApiBuilder.layer(ConnectionApi).pipe(
			Layer.provide(keyGroup),
			Layer.provide(HttpServer.layerServices),
		),
		HttpRouter.add("POST", `${KEY_PATH}/:id/key`, ofConnection(give)),
		HttpRouter.add("DELETE", `${KEY_PATH}/:id/key`, ofConnection(remove)),
	)
	return {
		/** Answers a connection key's call, or None when it is not one. */
		calls: Effect.map(HttpRouter.toHttpEffect(routes), orNotOurs),
		/**
		 * Gives a connection the key a person gave a card for (a bot's ask): the connection as it is
		 * now, its bot's vault, its address; the header and its prefix are the ask's. The caller has
		 * checked the ask is still good.
		 */
		keepFor: (
			actor: Actor,
			connection: string,
			value: Redacted.Redacted,
			header: string,
			before: string,
		) =>
			Effect.flatMap(toChange(actor, connection), (found) =>
				keep(actor, found, value, header, before),
			),
	}
}
