import * as Cloudflare from "@alchemy.run/cloudflare"
import { Api } from "@kira/board/Api"
import { makeBoard } from "@kira/board/Board"
import { ACTOR_HEADER, AGENT_HEADER, callerHeaders, handlers } from "@kira/board/Handlers"
import type { Bind, Sql } from "@kira/board/Sql"
import * as Effect from "effect/Effect"
import * as Headers from "effect/http/Headers"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import { SecureRandom } from "effect/crypto"
import { RpcSerialization, RpcServer } from "effect/rpc"

export const RPC_PATH = "/api/rpc"
export const LIVE_PATH = "/api/live"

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
	Effect.map(Effect.service(Cloudflare.DurableObjectState), (state) =>
		Effect.gen(function* () {
			const board = makeBoard(sqlOf(state.raw.storage))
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
			const rpc = yield* RpcServer.toHttpEffect(Api).pipe(
				Effect.provide([Api.toLayer(handlers(board, names)), RpcSerialization.layerNdjson]),
			)
			let sent = board.pulse()
			/** Tells every open page the pulse, if it moved since they were last told. */
			const tell = Effect.gen(function* () {
				const pulse = board.pulse()
				if (pulse === sent) {
					return
				}
				sent = pulse
				for (const socket of yield* state.getWebSockets()) {
					yield* Effect.ignoreCause(socket.send(String(pulse)))
				}
			})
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
					if (path === RPC_PATH) {
						return yield* Effect.ensuring(rpc, tell).pipe(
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
