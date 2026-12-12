import { Backup } from "@kira/board/Backup"
import { asking, REFUSAL_STATUS } from "@kira/board/Refused"
import * as Cloudflare from "@alchemy.run/cloudflare"
import { Api } from "@kira/board/Api"
import { actorOf } from "@kira/board/Agents"
import { makeBoard } from "@kira/board/Board"
import { answering } from "@kira/board/Door"
import {
	ACTOR_HEADER,
	AGENT_HEADER,
	SIGNED_OUT_HEADER,
	callerHeaders,
	handlers,
} from "@kira/board/Handlers"
import type { Bind, Sql } from "@kira/board/Sql"
import * as Alchemy from "alchemy"
import type { RuntimeContext } from "alchemy/RuntimeContext"
import * as Clock from "effect/Clock"
import * as Config from "effect/Config"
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
import { CONFIRM_WITHIN, makeImportJob } from "./ImportJob.ts"
import type { JobStore, SourceFor } from "./ImportJob.ts"
import { IMPORT_START_PATH, makeImportRoutes } from "./ImportRoutes.ts"
import { trackerApi } from "./TrackerApi.ts"
import { Machine } from "./Machine.ts"
import { makeMachineRoutes } from "./MachineRoutes.ts"

/** Where files' bytes are kept. It has no public address: only the workspace reads it. */
export const Files = Cloudflare.R2.Bucket("Files")

export const RPC_PATH = "/api/rpc"
export const MCP_PATH = "/mcp"
export const CONNECT_PATH = "/door/connect"
export const LIVE_PATH = "/api/live"
/**
 * Asks an empty workspace to take the backup its deployer left in its bucket.
 * Anyone may ask; it does something only when the board holds nothing and the
 * bucket, which only the deployment's owner can write to, holds a backup under
 * this key. The backup is deleted once taken.
 */
export const SEED_PATH = "/api/seed"
export const SEED_KEY = "seed/backup.json"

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
			// where imports from the tracker read; unset, this workspace imports none
			Effect.orDie(Config.option(Config.String("TRACKER_API_URL"))),
			Machine,
		]),
		([checkfu, state, bucket, trackerUrl, machines]) =>
			Effect.gen(function* () {
				const board = makeBoard(sqlOf(state.raw.storage))
				const code = makeCodeRoutes(board, checkfu)
				const files = makeFileRoutes(board, bucket)
				const gate = makeMachineRoutes(board)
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
				const tracker = Option.flatMap(trackerUrl, (url) =>
					URL.canParse(url) ? Option.some(trackerApi(new URL(url))) : Option.none(),
				)
				const sourceFor: SourceFor = (source, key) =>
					source === "tracker"
						? Option.flatMap(tracker, (api) => Option.fromNullishOr(api(key)))
						: Option.none()
				// the job's own storage: the object's key-value store, never a table a backup reads
				const store: JobStore = {
					get: (key) => Effect.promise(() => state.raw.storage.get(key)),
					put: (key, value) => Effect.promise(() => state.raw.storage.put(key, value)),
					delete: (key) => Effect.asVoid(Effect.promise(() => state.raw.storage.delete(key))),
				}
				const job = makeImportJob(board, store, sourceFor)
				const made: StepHolder = {}
				const again = (id: string, after: number, at: number) =>
					made.step === undefined
						? Effect.void
						: made.step
								.schedule(id, { after: `${after} millis`, payload: { id }, progress: at })
								.pipe(Effect.ignore)
				// One step of an import per delivery, at least once; each step is idempotent.
				made.step = yield* Alchemy.makeCallback("import-step", (payload: { id: string }) =>
					Effect.gen(function* () {
						const at = yield* Clock.currentTimeMillis
						const next = yield* job.step(payload.id, at)
						yield* tell
						if (next._tag !== "Idle") {
							yield* again(payload.id, next._tag === "Now" ? 0 : next.ms, at)
						}
					}),
				)
				// A day after a start, an import nobody confirmed ends and lets its key go.
				const expiry = yield* Alchemy.makeCallback("import-expire", (payload: { id: string }) =>
					Effect.flatMap(Clock.currentTimeMillis, (at) => job.expire(payload.id, at)).pipe(
						Effect.andThen(tell),
					),
				)
				const runtime = yield* Effect.context<RuntimeContext>()
				/** Something an import's job waits on happened: its next step, now. */
				const nudge = (id: string) =>
					Effect.flatMap(Clock.currentTimeMillis, (at) =>
						again(id, 0, at).pipe(Effect.provideContext(runtime)),
					)
				const imports = makeImportRoutes(board, job, sourceFor, (id) =>
					Effect.andThen(
						nudge(id),
						expiry
							.schedule(id, { after: `${CONFIRM_WITHIN + 1000} millis`, payload: { id } })
							.pipe(Effect.ignore, Effect.provideContext(runtime)),
					),
				)
				/** Who is a member, and which sessions stand on which machines, as last looked. */
				const standing = () => ({
					members: new Set(
						board.people
							.list()
							.filter((each) => each.state === "active")
							.map((each) => each.email),
					),
					sessions: board.code.live(),
				})
				let stood = standing()
				/** The sessions whose machine has been told they wait for a terminal. */
				let poked = new Set<string>()
				/**
				 * Keeps the machines in step with the board, read after every change
				 * so it holds however the change was made.
				 *
				 * A new session that waits for its terminal: its machine is told. A
				 * machine that is away reads its sessions when it is back.
				 *
				 * A session archived, a machine revoked, a member removed: lines opened
				 * before may no longer be allowed, so the machines they touch drop
				 * theirs, and whoever still may comes back through the gate.
				 */
				const tendMachines = Effect.suspend(() => {
					const now = standing()
					const lostMember = [...stood.members].some((member) => !now.members.has(member))
					const still = new Set(now.sessions.map(({ session }) => session))
					const drops = new Set(
						stood.sessions
							.filter(({ session }) => lostMember || !still.has(session))
							.map(({ machine }) => machine),
					)
					const owed = now.sessions.filter(({ terminal }) => terminal === null)
					const fresh = new Set(
						owed.filter(({ session }) => !poked.has(session)).map(({ machine }) => machine),
					)
					stood = now
					poked = new Set(owed.map(({ session }) => session))
					return Effect.andThen(
						Effect.forEach(
							drops,
							(machine) =>
								Effect.ignore(machines.getByName(machine).drop("Access to this changed")),
							{ discard: true },
						),
						Effect.forEach(fresh, (machine) => Effect.ignore(machines.getByName(machine).poke()), {
							discard: true,
						}),
					)
				})
				/** After a change: pages hear the pulse, machines hear of sessions that wait for them. */
				const settle = Effect.andThen(tell, tendMachines)
				// a defect answers its own call only: by default it ends the whole protocol, and
				// every read in flight on the page fails with it
				const rpc = yield* RpcServer.toHttpEffect(Api, { disableFatalDefects: true }).pipe(
					Effect.provide([
						Api.toLayer(
							handlers(
								board,
								names,
								(session, actor) =>
									// The command answers at once; its run starts behind it.
									Effect.map(Effect.context<never>(), (context) => {
										state.raw.waitUntil(
											Effect.runPromiseWith(context)(
												Effect.andThen(startRun(board, checkfu, session, actor), tell),
											),
										)
									}),
								nudge,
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
				/** Takes the backup left in the bucket, if the board is empty and one is there. */
				const seed = Effect.gen(function* () {
					const left = yield* bucket.get(SEED_KEY)
					if (left === null) {
						return HttpServerResponse.text("Nothing to restore", { status: 404 })
					}
					const backup = Option.getOrUndefined(
						Schema.decodeOption(Schema.fromJsonString(Backup))(yield* left.text()),
					)
					if (backup === undefined) {
						return HttpServerResponse.text("That is not a backup", { status: 400 })
					}
					yield* asking(() => board.restore(backup))
					yield* bucket.delete([SEED_KEY])
					return HttpServerResponse.text("Restored", { status: 200 })
				}).pipe(
					Effect.catchTag("Refused", (refused) =>
						Effect.succeed(
							HttpServerResponse.text(refused.message, { status: REFUSAL_STATUS[refused.tag] }),
						),
					),
					Effect.orElseSucceed(() =>
						HttpServerResponse.text("The backup couldn't be read", { status: 502 }),
					),
				)
				return {
					fetch: Effect.gen(function* () {
						const request = yield* HttpServerRequest
						const path = pathOf(request.url)
						if (path === SEED_PATH && request.method === "POST") {
							return yield* Effect.ensuring(seed, tell)
						}
						if (path === LIVE_PATH) {
							if (Option.getOrUndefined(Headers.get(request.headers, "upgrade")) !== "websocket") {
								return HttpServerResponse.text("Expected a WebSocket", { status: 426 })
							}
							const [response, socket] = yield* Cloudflare.upgrade()
							yield* socket.send(String(board.pulse()))
							return response
						}
						if (path === MCP_PATH) {
							// The agent is read again on every call, never the token alone. One whose
							// sign-in has ended is answered 401, not a tool error, so its app signs in
							// again or stops; the door's worker ends its grant. Paused is not that.
							const person = Option.getOrUndefined(Headers.get(request.headers, ACTOR_HEADER))
							const agent = Option.getOrUndefined(Headers.get(request.headers, AGENT_HEADER))
							if (
								person === undefined ||
								agent === undefined ||
								!board.agents.signedIn(person, agent)
							) {
								return HttpServerResponse.text("This app's sign-in has ended.", {
									status: 401,
									headers: { [SIGNED_OUT_HEADER]: "agent" },
								})
							}
							return yield* Effect.ensuring(Effect.scoped(door), settle).pipe(
								Effect.provideService(
									HttpServerRequest,
									request.modify({ headers: trusted(request.headers) }),
								),
							)
						}
						if (path === CONNECT_PATH && request.method === "POST") {
							return yield* connect
						}
						if (path === IMPORT_START_PATH && request.method === "POST") {
							return yield* Effect.ensuring(imports, tell)
						}
						const machined = gate.route(path, request.method)
						if (Option.isSome(machined)) {
							return yield* Effect.ensuring(machined.value, settle)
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
							return yield* Effect.ensuring(rpc, Effect.andThen(settle, files.sweep)).pipe(
								Effect.provideService(
									HttpServerRequest,
									request.modify({ headers: trusted(request.headers) }),
								),
							)
						}
						return HttpServerResponse.text("Not Found", { status: 404 })
					}),
					/** The server's gates, asked before it hands a line to a machine's object. */
					reach: (session: string, email: string) =>
						Effect.map(Clock.currentTimeMillis, (at) => gate.reach(session, email, at)),
					admitMachine: (machine: string, owner: string, name: string) =>
						Effect.map(Clock.currentTimeMillis, (at) => gate.admit(machine, owner, name, at)),
					knownMachines: (email: string) =>
						Effect.map(Clock.currentTimeMillis, (at) => gate.known(email, at)),
					// Pages send nothing; a stray message is dropped.
					webSocketMessage: () => Effect.void,
					webSocketClose: (socket: Cloudflare.WebSocket, code: number, reason: string) =>
						Effect.try({ try: () => socket.ws.close(code, reason), catch: () => undefined }).pipe(
							Effect.ignore,
						),
				}
			}).pipe(Effect.provide([SecureRandom.layerWebCrypto, Cloudflare.DurableObjectCallbacks])),
	),
) {}

/** The import step's callback, once it is made: the callback schedules its own next step. */
interface StepHolder {
	step?: Alchemy.Callback<{ id: string }>
}

/** The one workspace this server holds. */
export const workspace = Effect.map(Workspace, (objects) => () => objects.getByName("workspace"))
