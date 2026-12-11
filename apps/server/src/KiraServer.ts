import * as Cloudflare from "@alchemy.run/cloudflare"
import * as DomainCloudflare from "@alchemy.run/domain/Cloudflare"
import { Kira, KiraHandlers } from "@kira/domain/Kira.model"
import { MembershipLive } from "@kira/core/Person/Membership.live"
import { TextVault } from "@kira/kit/Text"
import { WorkspaceApi } from "@kira/domain/WorkspaceApi.api"
import * as Effect from "effect/Effect"
import * as HttpRouter from "effect/http/HttpRouter"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import { makeCode } from "./Code.ts"
import { makeImport } from "./Import.ts"
import { connectAgent, DoorMcp } from "./Door.ts"
import { actorOf, SessionLive } from "./Session.ts"
import { CardStoresD1 } from "./CardDatabase.ts"
import { HistoryStoreD1 } from "./HistoryDatabase.ts"
import { TextStoreD1 } from "./TextDatabase.ts"

/**
 * Traces: every span the model and the server open (a command, a view's
 * delivery, a query, a read of D1) shows in the Worker's trace next to the
 * platform's own, so a slow request says where its time went. Logs are on
 * by default.
 */
const Traces = Cloudflare.Telemetry()

const KiraLive = Layer.mergeAll(SessionLive, MembershipLive, Traces).pipe(
	Layer.provideMerge(Kira.layer(KiraHandlers)),
	Layer.provideMerge(TextVault),
	Layer.provide(Layer.mergeAll(CardStoresD1, HistoryStoreD1).pipe(Layer.provideMerge(TextStoreD1))),
	Layer.provide(
		Layer.mergeAll(DomainCloudflare.layerDurableObjects(), Cloudflare.D1.QueryDatabaseBinding),
	),
)

export default class KiraServer extends Cloudflare.Worker<KiraServer>()(
	"KiraServer",
	{
		main: import.meta.url,
		workersDev: false,
		// Checkfu runs on workers.dev in the same account: a plain fetch needs this flag to reach it.
		compatibility: { flags: ["global_fetch_strictly_public"] },
	},
	Effect.gen(function* () {
		const api = yield* WorkspaceApi
		const connect = yield* connectAgent
		const door = yield* HttpRouter.toHttpEffect(DoorMcp).pipe(Effect.orDie)
		const code = yield* makeCode
		const imports = yield* makeImport
		return {
			fetch: Effect.gen(function* () {
				const request = yield* HttpServerRequest
				const path = new URL(request.url, "http://localhost").pathname
				if (path === "/api/me") {
					return Option.match(actorOf(request.headers), {
						onNone: () => HttpServerResponse.text("Signed out", { status: 401 }),
						onSome: (email) => HttpServerResponse.jsonUnsafe({ email }),
					})
				}
				if (path === "/door/connect" && request.method === "POST") {
					return yield* connect
				}
				if (path === "/mcp") {
					return yield* Effect.scoped(door)
				}
				const imported = imports(path, request.method)
				if (Option.isSome(imported)) {
					return yield* imported.value
				}
				const coded = code(path, request.method)
				if (Option.isSome(coded)) {
					return yield* coded.value
				}
				if (path.startsWith("/api")) {
					return yield* api.fetch
				}
				return HttpServerResponse.text("Not Found", { status: 404 })
			}),
		}
	}).pipe(Effect.provide(KiraLive)),
) {}
