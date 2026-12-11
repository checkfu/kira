import * as Cloudflare from "@alchemy.run/cloudflare"
import { Api } from "@kira/board/Api"
import { actorOf } from "@kira/board/Agents"
import { makeBoard } from "@kira/board/Board"
import { answering } from "@kira/board/Door"
import { ACTOR_HEADER, AGENT_HEADER, callerHeaders, handlers } from "@kira/board/Handlers"
import type { Bind, Sql } from "@kira/board/Sql"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as HttpRouter from "effect/http/HttpRouter"
import * as Schema from "effect/Schema"
import * as Headers from "effect/http/Headers"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import { SecureRandom } from "effect/crypto"
import { RpcSerialization, RpcServer } from "effect/rpc"
import { makeCheckfu } from "./Checkfu.ts"
import { makeCodeRoutes } from "./CodeRoutes.ts"
import { startRun } from "./CodeRuns.ts"
import { doorMcp } from "./DoorTools.ts"
import { makeFileRoutes } from "./FileRoutes.ts"

/** Where files' bytes are kept. It has no public address: only the workspace reads it. */
export const Files = Cloudflare.R2.Bucket("Files")

export const RPC_PATH = "/api/rpc"
export const MCP_PATH = "/mcp"
export const CONNECT_PATH = "/door/connect"
export const LIVE_PATH = "/api/live"

const ConnectRequest = Schema.Struct({
	agent: Schema.String,
	client: Schema.String,
	/** The person's choices on the consent page; left out, it may write and isn't trusted. */
	mayWrite: Schema.optional(Schema.Boolean),
	trusted: Schema.optional(Schema.Boolean),
})

/** A request's path. The RPC client asks for its address with a slash on the end. */
export const pathOf = (url: string) =>
	new URL(url, "http://localhost").pathname.replace(/(?<=.)\/$/u, "")

/** What the board needs of a Durable Object's storage. */
interface Storage {
	readonly sql: {
		readonly exec: (
			query: string,
			...binds: Array<Bind>
		) => { readonly toArray: () => ReadonlyArray<unknown> }
	}
	readonly transactionSync: <A>(work: () => A) => A
}

/** The board's database: the object's own SQLite. */
const sqlOf = (storage: Storage): Sql => {
	let depth = 0
	return {
		all: (query, ...binds) => storage.sql.exec(query, ...binds).toArray(),
		run: (query, ...binds) => {
			storage.sql.exec(query, ...binds)
		},
		atomically: (work) => {
			if (depth > 0) {
				return work()
			}
			depth += 1
			try {
				return storage.transactionSync(work)
			} finally {
				depth -= 1
			}
		},
	}
}

/**
 * The workspace: one Durable Object that holds the board in its own SQLite
 * and answers everything about it. One writer at a time, so a command reads,
 * checks and writes with nothing able to come between.
 *
 * Only the server reaches it, after its gate has fixed who is calling in the
 * request's headers. Open pages hold a WebSocket here and are sent the
 * board's pulse whenever it moves; a page that hears a newer pulse than it
 * holds reads its lists again. The sockets sleep with the object.
 */
export class Workspace extends Cloudflare.DurableObject<Workspace>()(
	"Workspace",
	Effect.map(
		Effect.all([
			Effect.orDie(makeCheckfu),
			Effect.service(Cloudflare.DurableObjectState),
			Cloudflare.R2.ReadWriteBucket(Files).pipe(
				Effect.provide(Cloudflare.R2.ReadWriteBucketBinding),
			),
		]),
		([checkfu, state, bucket]) =>
			Effect.gen(function* () {
				const board = makeBoard(sqlOf(state.raw.storage))
				const code = makeCodeRoutes(board, checkfu)
				const files = makeFileRoutes(board, bucket)
				// Who is calling reaches the handlers under names made up here, so nothing a
				// caller puts in an RPC message can pass for the gate's word.
				const names = callerHeaders(yield* (yield* SecureRandom.SecureRandom).ulid)
				const trusted = (headers: Headers.Headers) =>
					[
						[ACTOR_HEADER, names.actor],
						[AGENT_HEADER, names.agent],
					].reduce(
						(kept, [from, to]) =>
							Option.match(Headers.get(headers, from ?? ""), {
								onNone: () => kept,
								onSome: (value) => Headers.set(kept, to ?? "", value),
							}),
						headers,
					)
				let sent = board.pulse()
				/** Tells every open page the pulse, if it moved since they were last told. */
				const tell = Effect.sync(() => {
					const pulse = board.pulse()
					if (pulse === sent) {
						return
					}
					sent = pulse
					for (const socket of state.raw.getWebSockets()) {
						try {
							socket.send(String(pulse))
						} catch {
							// A page that has gone is told nothing; its socket closes on its own.
						}
					}
				})
				// a defect answers its own call only: by default it ends the whole protocol, and
				// every read in flight on the page fails with it
				const rpc = yield* RpcServer.toHttpEffect(Api, { disableFatalDefects: true }).pipe(
					Effect.provide([
						Api.toLayer(
							handlers(board, names, (session, actor) =>
								// The command answers at once; its run starts behind it.
								Effect.map(Effect.context<never>(), (context) => {
									state.raw.waitUntil(
										Effect.runPromiseWith(context)(
											Effect.andThen(startRun(board, checkfu, session, actor), tell),
										),
									)
								}),
							),
						),
						RpcSerialization.layerNdjson,
					]),
				)
				const door = yield* HttpRouter.toHttpEffect(doorMcp(board, names)).pipe(Effect.orDie)
				/**
				 * The person allowed an app on the consent page, so connect a new agent
				 * for them. From the door's worker only, which names the person.
				 */
				const connect = Effect.gen(function* () {
					const request = yield* HttpServerRequest
					const person = yield* Effect.fromOption(Headers.get(request.headers, ACTOR_HEADER))
					const body = yield* Effect.flatMap(
						request.json,
						Schema.decodeUnknownEffect(ConnectRequest),
					)
					const at = yield* Clock.currentTimeMillis
					const connected = yield* Effect.fromResult(
						answering(() =>
							board.agents.connect(body.agent, body.client, actorOf(person, null, "screen", at), {
								...(body.mayWrite === undefined ? {} : { mayWrite: body.mayWrite }),
								...(body.trusted === undefined ? {} : { trusted: body.trusted }),
							}),
						),
					)
					return HttpServerResponse.jsonUnsafe({ agent: connected.id })
				}).pipe(Effect.orElseSucceed(() => HttpServerResponse.text("Refused", { status: 403 })))
				return {
					fetch: Effect.gen(function* () {
						const request = yield* HttpServerRequest
						const path = pathOf(request.url)
						if (path === LIVE_PATH) {
							if (Option.getOrUndefined(Headers.get(request.headers, "upgrade")) !== "websocket") {
								return HttpServerResponse.text("Expected a WebSocket", { status: 426 })
							}
							const [response, socket] = yield* Cloudflare.upgrade()
							yield* socket.send(String(board.pulse()))
							return response
						}
						if (path === MCP_PATH) {
							return yield* Effect.ensuring(Effect.scoped(door), tell).pipe(
								Effect.provideService(
									HttpServerRequest,
									request.modify({ headers: trusted(request.headers) }),
								),
							)
						}
						if (path === CONNECT_PATH && request.method === "POST") {
							return yield* connect
						}
						const filed = files.route(path, request.method)
						if (Option.isSome(filed)) {
							return yield* filed.value
						}
						const coded = code(path, request.method)
						if (Option.isSome(coded)) {
							return yield* coded.value
						}
						if (path === RPC_PATH) {
							// a purge leaves bytes behind: they are deleted before the call is over
							return yield* Effect.ensuring(rpc, Effect.andThen(tell, files.sweep)).pipe(
								Effect.provideService(
									HttpServerRequest,
									request.modify({ headers: trusted(request.headers) }),
								),
							)
						}
						return HttpServerResponse.text("Not Found", { status: 404 })
					}),
					// Pages send nothing; a stray message is dropped.
					webSocketMessage: () => Effect.void,
					webSocketClose: (socket: Cloudflare.WebSocket, code: number, reason: string) =>
						Effect.try({ try: () => socket.ws.close(code, reason), catch: () => undefined }).pipe(
							Effect.ignore,
						),
				}
			}).pipe(Effect.provide(SecureRandom.layerWebCrypto)),
	),
) {}

/** The one workspace this server holds. */
export const workspace = Effect.map(Workspace, (objects) => () => objects.getByName("workspace"))
