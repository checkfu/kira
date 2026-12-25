import type { Board } from "@kira/board/Board"
import { DOOR_URL_HEADER } from "@kira/board/Handlers"
import { digestOf, newHookSecret } from "@kira/board/HookSecret"
import { GUEST_MARK_HEADER, GUEST_PATH } from "@kira/board/PublicLinks"
import { GUEST_HEADER, GUEST_ROUTE, LinksApi } from "@kira/wire/LinksApi"
import type { LinkGiven, LinkRefreshed } from "@kira/wire/LinksApi"
import * as Clock from "effect/Clock"
import { SecureRandom } from "effect/crypto"
import * as Effect from "effect/Effect"
import { HttpApiBuilder } from "effect/http-api"
import * as Headers from "effect/http/Headers"
import * as HttpRouter from "effect/http/HttpRouter"
import * as HttpServer from "effect/http/HttpServer"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import type * as Stream from "effect/Stream"
import { Answered, askBoard } from "./Answered.ts"
import { memberCalling } from "./Callers.ts"
import { declared, unkeptAnswer } from "./CodeDeclared.ts"
import { orNotOurs } from "./RouteCalls.ts"

/** What the routes need of the board. */
type Linked = {
	readonly bots: Board["bots"]
	readonly publicLinks: Board["publicLinks"]
}

/** The app's own address, which the member's browser says of every change it asks for. */
const siteOf = (headers: Headers.Headers): string | null =>
	Option.getOrNull(Headers.get(headers, "origin"))

/** Where a member makes public links, sees which are open, and turns them off (`LinksApi`). */
export const makeLinkRoutes = (board: Linked) => {
	const list = Effect.gen(function* () {
		yield* memberCalling(board)
		const now = yield* Clock.currentTimeMillis
		return yield* askBoard(() => ({
			on: board.publicLinks.on(),
			offers: board.publicLinks.offers(),
			links: board.publicLinks.list(now),
		}))
	})
	const hides = (design: string, version: string | null) =>
		Effect.gen(function* () {
			yield* memberCalling(board)
			return yield* askBoard(() => board.publicLinks.hides({ kind: "design", id: design }, version))
		})
	const make = (given: LinkGiven) =>
		Effect.gen(function* () {
			const actor = yield* memberCalling(board)
			const { headers } = yield* HttpServerRequest
			const door = Option.getOrUndefined(Headers.get(headers, DOOR_URL_HEADER))
			if (door === undefined) {
				return yield* new Answered({
					status: 501,
					message: "This deployment doesn't know its door's address, where public links open.",
				})
			}
			const id = (yield* (yield* SecureRandom.SecureRandom).ulid).toLowerCase()
			const { secret, digest } = yield* newHookSecret
			yield* askBoard(() => {
				board.publicLinks.make({ ...given, id, digest, site: siteOf(headers) }, actor)
			})
			return { id, address: `${door}${GUEST_PATH}${secret}` }
		}).pipe(Effect.provide(SecureRandom.layerWebCrypto))
	const refresh = (id: string, lets: LinkRefreshed) =>
		Effect.gen(function* () {
			const actor = yield* memberCalling(board)
			const { headers } = yield* HttpServerRequest
			yield* askBoard(() => {
				board.publicLinks.refresh(id, { ...lets, site: siteOf(headers) }, actor)
			})
		})
	const revoke = (id: string) =>
		Effect.gen(function* () {
			const actor = yield* memberCalling(board)
			yield* askBoard(() => {
				board.publicLinks.revoke(id, actor)
			})
		})
	const turn = (on: boolean) =>
		Effect.gen(function* () {
			yield* memberCalling(board)
			yield* askBoard(() => {
				board.publicLinks.turn(on)
			})
		})
	const group = HttpApiBuilder.group(LinksApi, "links", (handlers) =>
		handlers
			.handle("list", () =>
				Effect.andThen(unkeptAnswer, declared(list, "links: reading public links failed")),
			)
			.handle("hides", ({ query }) =>
				Effect.andThen(
					unkeptAnswer,
					declared(
						hides(query.design, query.version ?? null),
						"links: reading what a guest is not shown failed",
					),
				),
			)
			.handle("make", ({ payload }) =>
				Effect.andThen(unkeptAnswer, declared(make(payload), "links: making a link failed")),
			)
			.handle("revoke", ({ params }) =>
				declared(revoke(params.id), "links: turning a link off failed"),
			)
			.handle("refresh", ({ params, payload }) =>
				declared(refresh(params.id, payload), "links: bringing a link up to date failed"),
			)
			.handle("turn", ({ payload }) =>
				declared(turn(payload.on), "links: turning public links on or off failed"),
			),
	)
	const routes = HttpApiBuilder.layer(LinksApi).pipe(
		Layer.provide(group),
		Layer.provide(HttpServer.layerServices),
	)
	return Effect.map(HttpRouter.toHttpEffect(routes), orNotOurs)
}

/** What a read of the board answers for a link's secret, now. */
const asked = <A>(secret: string, read: (digest: string, now: number) => Option.Option<A>) =>
	Effect.gen(function* () {
		const digest = yield* digestOf(secret)
		const now = yield* Clock.currentTimeMillis
		return Option.getOrNull(read(digest, now))
	})

/** A mark as a guest may have it: whether it moved, and nothing of what moved. */
const hidden = (mark: string) => Effect.map(digestOf(mark), (digest) => digest.slice(0, 32))

/** What the server's Worker asks of the workspace for a guest. The link's secret is all a guest has. */
export const makeGuestGate = ({ publicLinks }: Pick<Linked, "publicLinks">) => ({
	page: (secret: string) =>
		Effect.gen(function* () {
			const page = yield* asked(secret, (digest, now) =>
				publicLinks.view(digest, now, (file) => `${GUEST_PATH}${secret}/files/${file}`),
			)
			return page === null ? null : { ...page, mark: yield* hidden(page.mark) }
		}),
	mark: (secret: string) =>
		Effect.gen(function* () {
			const mark = yield* asked(secret, publicLinks.mark)
			return mark === null ? null : yield* hidden(mark)
		}),
	file: (secret: string, id: string) =>
		asked(secret, (digest, now) => publicLinks.file(digest, id, now)),
})
type GuestGate = ReturnType<typeof makeGuestGate>

const nothing = HttpServerResponse.jsonUnsafe({ error: "Not Found" }, { status: 404 })
const GUEST_FILE = new RegExp(`^${GUEST_ROUTE}/files/([A-Za-z0-9_-]{1,64})$`, "u")

/**
 * A guest's page and its files, as the door asks for them. Which link it is comes in a header only the
 * door can set, so nobody reaches this through the app, and every link that opens nothing is answered
 * alike: turned off, ended, or never made.
 */
export const makeGuestRoutes = <E, R, E2, R2, BodyE>(
	gate: {
		readonly page: (
			secret: string,
		) => Effect.Effect<Effect.Success<ReturnType<GuestGate["page"]>>, E, R>
		readonly mark: (
			secret: string,
		) => Effect.Effect<Effect.Success<ReturnType<GuestGate["mark"]>>, E, R>
		readonly file: (
			secret: string,
			id: string,
		) => Effect.Effect<Effect.Success<ReturnType<GuestGate["file"]>>, E, R>
	},
	read: (
		key: string,
	) => Effect.Effect<{ readonly body: Stream.Stream<Uint8Array, BodyE> } | null, E2, R2>,
) => {
	const secretOf = Effect.map(HttpServerRequest, ({ headers }) =>
		Headers.get(headers, GUEST_HEADER),
	)
	const page = Effect.gen(function* () {
		const secret = yield* secretOf
		const found = Option.isNone(secret) ? null : yield* gate.page(secret.value)
		return found === null ? nothing : HttpServerResponse.jsonUnsafe(found)
	})
	const mark = Effect.gen(function* () {
		const secret = yield* secretOf
		const found = Option.isNone(secret) ? null : yield* gate.mark(secret.value)
		return found === null
			? HttpServerResponse.empty({ status: 404 })
			: HttpServerResponse.empty({ status: 200, headers: { [GUEST_MARK_HEADER]: found } })
	})
	const file = (id: string) =>
		Effect.gen(function* () {
			const secret = yield* secretOf
			const found = Option.isNone(secret) ? null : yield* gate.file(secret.value, id)
			const object = found === null ? null : yield* read(found.blob)
			return found === null || object === null
				? nothing
				: HttpServerResponse.stream(object.body, {
						contentType: found.kind,
						headers: { "content-length": String(found.size) },
					})
		})
	return {
		/** Answers a guest's route, or None when the path is not one. */
		route: (path: string, method: string) => {
			const [, id] = GUEST_FILE.exec(path) ?? []
			return method !== "GET"
				? method === "HEAD" && path === GUEST_ROUTE
					? Option.some(mark)
					: Option.none()
				: path === GUEST_ROUTE
					? Option.some(page)
					: id === undefined
						? Option.none()
						: Option.some(file(id))
		},
	}
}
