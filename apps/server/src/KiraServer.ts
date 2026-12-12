import * as Cloudflare from "@alchemy.run/cloudflare"
import { ACTOR_HEADER, SIGNED_OUT_HEADER } from "@kira/board/Handlers"
import { MACHINE_HEADER } from "@kira/wire/Machine"
import * as Effect from "effect/Effect"
import * as Headers from "effect/http/Headers"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import {
	LINE_HEADER,
	Machine,
	MACHINE_LINE,
	PAGE_LINE,
	STEER_HEADER,
	TERMINAL_HEADER,
} from "./Machine.ts"
import { nameIn } from "./MachineRoutes.ts"
import { CONNECT_PATH, MCP_PATH, pathOf, workspace } from "./Workspace.ts"

/** A page's line to a session's terminal. */
const TERMINAL_ROUTE = /^\/api\/code\/sessions\/([0-9a-z_]{1,64})\/terminal$/u
/** Which machines' lines are up. */
const ONLINE_PATH = "/api/machines/online"
/** A machine's own line. */
const MACHINE_SOCKET = "/machine/socket"

const refused = (status: number, error: string) =>
	HttpServerResponse.jsonUnsafe({ error }, { status })

/**
 * The server: the one way in to the workspace object and to the machines'
 * objects. It has no public address. The app's worker and the door's worker
 * reach it, each after its own gate has named the caller in the request's
 * headers.
 *
 * Everything about the board goes to the workspace, which holds it. A line
 * to a machine is asked of the board first: a page's line to a terminal only
 * through its session, a machine's own line only while its sign-in stands.
 * Then the line is handed to that machine's object, which passes bytes and
 * keeps none.
 */
export default class KiraServer extends Cloudflare.Worker<KiraServer>()(
	"KiraServer",
	{
		main: import.meta.url,
		workersDev: false,
		compatibility: { flags: ["global_fetch_strictly_public"] },
	},
	Effect.gen(function* () {
		const board = yield* workspace
		const machines = yield* Machine
		return {
			fetch: Effect.gen(function* () {
				const request = yield* HttpServerRequest
				const path = pathOf(request.url)
				const caller = Option.getOrUndefined(Headers.get(request.headers, ACTOR_HEADER))
				const [, session] = TERMINAL_ROUTE.exec(path) ?? []
				if (session !== undefined) {
					if (caller === undefined) {
						return refused(401, "Signed out")
					}
					const reach = yield* board().reach(session, caller).pipe(Effect.orDie)
					if (!reach.ok) {
						return refused(reach.status, reach.error)
					}
					return yield* machines
						.getByName(reach.machine)
						.fetch(
							request.modify({
								headers: Headers.setAll(request.headers, {
									[LINE_HEADER]: PAGE_LINE,
									[TERMINAL_HEADER]: reach.terminal,
									[STEER_HEADER]: reach.steer ? "yes" : "no",
								}),
							}),
						)
						.pipe(Effect.orDie)
				}
				if (path === ONLINE_PATH && request.method === "GET") {
					if (caller === undefined) {
						return refused(401, "Signed out")
					}
					const known = yield* board().knownMachines(caller).pipe(Effect.orDie)
					if (!known.ok) {
						return refused(known.status, known.error)
					}
					const online = yield* Effect.forEach(
						known.machines,
						(id) =>
							machines
								.getByName(id)
								.online()
								.pipe(
									Effect.map((up) => (up ? [id] : [])),
									Effect.orElseSucceed(() => []),
								),
						{ concurrency: 8 },
					)
					return HttpServerResponse.jsonUnsafe({ online: online.flat() })
				}
				if (path === MACHINE_SOCKET) {
					const machine = Option.getOrUndefined(Headers.get(request.headers, MACHINE_HEADER))
					if (caller === undefined || machine === undefined) {
						return refused(401, "Signed out")
					}
					if (
						!(yield* board()
							.admitMachine(machine, caller, nameIn(request.headers))
							.pipe(Effect.orDie))
					) {
						// its sign-in has ended: the door's worker ends its grant on this answer
						return HttpServerResponse.jsonUnsafe(
							{ error: "This machine is no longer connected to Kira" },
							{ status: 401, headers: { [SIGNED_OUT_HEADER]: "machine" } },
						)
					}
					return yield* machines
						.getByName(machine)
						.fetch(
							request.modify({ headers: Headers.set(request.headers, LINE_HEADER, MACHINE_LINE) }),
						)
						.pipe(Effect.orDie)
				}
				if (
					path.startsWith("/api/") ||
					path.startsWith("/machine/") ||
					path === MCP_PATH ||
					path === CONNECT_PATH
				) {
					return yield* board().fetch(request).pipe(Effect.orDie)
				}
				return HttpServerResponse.text("Not Found", { status: 404 })
			}),
		}
	}).pipe(Effect.provide(Cloudflare.Telemetry())),
) {}
