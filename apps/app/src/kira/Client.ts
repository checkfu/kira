import { Api } from "@kira/board/Api"
import { Refused } from "@kira/board/Refused"
import type { Value } from "@kira/board/Sql"
import { Context, Effect, Layer, Schema } from "effect"
import { SecureRandom } from "effect/crypto"
import { HttpClientResponse } from "effect/http"
import { RpcClient, RpcSerialization } from "effect/rpc"
import type { RpcClientError } from "effect/rpc"
import { UiRpc } from "effect/ui"
import type { Query } from "effect/ui"

/** The one client of the board's contract. */
export class KiraClient extends Context.Service<
	KiraClient,
	RpcClient.FromGroup<typeof Api, RpcClientError.RpcClientError>
>()("kira/Client") {
	static readonly layer = Layer.effect(KiraClient, RpcClient.make(Api)).pipe(
		Layer.provide(RpcClient.layerProtocolHttp({ url: "/api/rpc" })),
		Layer.provide(RpcSerialization.layerNdjson),
	)
}

/** Builds something from the client, as a layer's build step. */
export const withClient = <A>(
	build: (
		client: RpcClient.FromGroup<typeof Api, RpcClientError.RpcClientError>,
		keyed: Keyed,
		newId: NewId,
	) => A,
) =>
	Effect.gen(function* () {
		const random = yield* SecureRandom.SecureRandom
		const keyed: Keyed = (send) => Effect.flatMap(random.uuidV4(), send)
		const newId: NewId = (prefix) =>
			Effect.map(random.uuidV4(), (uuid) => `${prefix}_${uuid.replaceAll("-", "")}`)
		return build(yield* KiraClient, keyed, newId)
	})

/**
 * The id of a record about to be made: "issue_…", "doc_…". Made here, inside
 * the command and from the secure random source, never in a screen: a screen
 * says what to make, and reads the id off the answer.
 */
export type NewId = (prefix: string) => Effect.Effect<string>

/** Sends a command with a key made once per intent, so the board runs it once whatever happens on the way. */
export type Keyed = <A, E>(send: (key: string) => Effect.Effect<A, E>) => Effect.Effect<A, E>

/** How many issues a list asks for at a time. */
export const ISSUES_A_PAGE = 100

/** How many projects or sessions are read at a time when a screen needs them all. */
export const ALL_A_PAGE = 200

/** What a read or a change fails with: the board said no, or it could not be reached. */
export const Failure = Schema.Union([Refused, UiRpc.UiRpcError])

export const Settled = Schema.Struct({ error: Schema.NullOr(Schema.String) })

export const reload = Effect.sync(() => location.reload())

export const settledBy = <E>(
	effect: Effect.Effect<void, E>,
	words: (error: E) => string,
): Effect.Effect<typeof Settled.Type> =>
	effect.pipe(
		Effect.as({ error: null }),
		Effect.catch((error: E) => Effect.succeed({ error: words(error) })),
	)

export const refusalWords = (error: unknown, otherwise: string) =>
	Schema.is(Refused)(error) ? error.message : otherwise

/** Every page of a list, for the lists a screen needs whole: a workspace has few projects and sessions. */
export const allPages = <A>(
	read: (
		after: string | undefined,
	) => Effect.Effect<
		{ readonly entries: ReadonlyArray<A>; readonly cursor: string | null },
		RpcClientError.RpcClientError | Refused
	>,
) =>
	Effect.gen(function* () {
		const all: Array<A> = []
		let after: string | undefined
		do {
			const page = yield* read(after)
			all.push(...page.entries)
			after = page.cursor ?? undefined
		} while (after !== undefined)
		return all
	}).pipe(UiRpc.wrap)

export const changeOf = <S extends { readonly entries: ReadonlyArray<{ readonly id: string }> }>(
	page: S,
	id: string,
	change: Readonly<Record<string, Value>>,
): S => ({
	...page,
	entries: page.entries.map((entry) => (entry.id === id ? { ...entry, ...change } : entry)),
})

/**
 * One domain's services, listed once in its file: a service is in the app's
 * layer because it is listed, and a query listed with `refreshed` is read
 * again by RefreshAll (Kira.ts). So a new query is refreshed unless it is
 * listed with `held` on purpose.
 */
interface Domain<Provides, Fails, Needs> {
	readonly layer: Layer.Layer<Provides, Fails, Needs>
	readonly refresh: Effect.Effect<void, never, Query.Cache>
}

/** A query a refresh reads again. */
export const refreshed = <Provides, Fails, Needs>(query: {
	readonly layer: Layer.Layer<Provides, Fails, Needs>
	readonly invalidate: () => Effect.Effect<void, never, Query.Cache>
}): Domain<Provides, Fails, Needs> => ({ layer: query.layer, refresh: query.invalidate() })

/** A command, or a query a refresh leaves alone. */
export const held = <Provides, Fails, Needs>(service: {
	readonly layer: Layer.Layer<Provides, Fails, Needs>
}): Domain<Provides, Fails, Needs> => ({ layer: service.layer, refresh: Effect.void })

/** Adds services to the ones before them: a domain's file pipes its own through this, and Kira.ts every domain. */
export const and =
	<Provides, Fails, Needs>(next: Domain<Provides, Fails, Needs>) =>
	<Provided, Failed, Needed>(
		before: Domain<Provided, Failed, Needed>,
	): Domain<Provides | Provided, Fails | Failed, Needs | Needed> => ({
		layer: Layer.merge(before.layer, next.layer),
		refresh: Effect.all([before.refresh, next.refresh], { discard: true }),
	})

const Problem = Schema.Struct({ error: Schema.String })

/** The server's own words for an answer it refused with, or null where it gave none. */
export const problemOf = (response: HttpClientResponse.HttpClientResponse) =>
	HttpClientResponse.schemaBodyJson(Problem)(response).pipe(
		Effect.map((problem): string | null => problem.error),
		Effect.orElseSucceed(() => null),
	)
