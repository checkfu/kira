import type { Rpc } from "@kira/board/Gate"
import { Api } from "@kira/board/Api"
import { Refused } from "@kira/board/Refused"
import type { Value } from "@kira/board/Sql"
import {
	Cause,
	Context,
	Duration,
	Effect,
	Exit,
	Fiber,
	Layer,
	Option,
	Schedule,
	Schema,
} from "effect"
import { SecureRandom } from "effect/crypto"
import { HttpClientResponse } from "effect/http"
import { RpcClient, RpcSerialization } from "effect/rpc"
import { outlivingClient } from "../LeavingFetch.ts"
import type { RpcClientError, RpcMessage } from "effect/rpc"
import { UiRpc } from "effect/ui"
import type { Query } from "effect/ui"
import { readable } from "./Readable.ts"
import { Unsent, Waiting } from "./Waiting.ts"

/** What a server on the version before says of a call it does not have. */
const UNKNOWN_CALL = "Unknown request tag"

/** Whether an answer is the old server not knowing the call: it died saying so. */
export const unknownCall = (exit: RpcMessage.ExitEncoded<unknown, unknown>): boolean =>
	exit._tag === "Failure" &&
	exit.cause.some(
		(reason) =>
			reason._tag === "Die" &&
			(typeof reason.defect === "string"
				? reason.defect
				: (JSON.stringify(reason.defect) ?? "")
			).includes(UNKNOWN_CALL),
	)

/** What a page says of an ask that never came to the workspace, or whose answer never came back. */
export const UNREACHED = "Couldn't reach the workspace. Check your connection and try again."

/** What a page is told when the server failed a call for a reason of its own. */
export const SERVER_FAILED =
	"Something went wrong on the server. Try again in a moment, or reload the page if it keeps happening."

/**
 * What a page is told when the server still doesn't have what was asked of it: a deploy can take
 * minutes to reach a workspace, and nothing is broken meanwhile.
 */
export const MAYBE_UPDATING =
	"kira may still be updating: its server doesn't have this yet. Try again in a minute."

/**
 * An answer in which the server died, as the refusal every call is ready for; any other answer
 * as it is. Every call of the Api fails only with Refused, so a screen shows these words in
 * its place instead of a defect taking the whole page down.
 */
const refusedInstead = (
	exit: RpcMessage.ExitEncoded<unknown, unknown>,
): RpcMessage.ExitEncoded<unknown, unknown> =>
	exit._tag === "Failure" && exit.cause.some((reason) => reason._tag === "Die")
		? {
				_tag: "Failure",
				cause: [
					{
						_tag: "Fail",
						error: Schema.encodeSync(Refused)(
							new Refused({
								tag: "Unavailable",
								message: unknownCall(exit) ? MAYBE_UPDATING : SERVER_FAILED,
							}),
						),
					},
				],
			}
		: exit

/** How long to wait before asking again, the nth time: growing to four seconds. */
const waitBefore = (tries: number) => Duration.millis(Math.min(4000, 250 * 1.6 ** tries))

/**
 * How many times a call is asked again before its answer is taken as it is: about five minutes in
 * all. SEEN: an object kept its old code for minutes after a deploy, and after half a minute a page
 * said it couldn't load.
 */
const TRIES = 80

const requestKey = (client: number, id: string | number) => `${client}:${typeof id}:${id}`

/**
 * The transport, asking again while the server is still on the version before. For a while
 * after a deploy, a page already on the new version meets a Durable Object still running its
 * old code, which does not know a call this version added; asked again once the object is
 * replaced, the call is answered. Each call is sent again as it was, under its key, so a
 * command still runs at most once. A field an answer gained reads as its default instead
 * (see the Api group), so only this needs waiting out.
 *
 * An answer in which the server died is taken as a refusal (`refusedInstead`) and logged:
 * the call fails where a screen is ready for it, and the page stays.
 */
export const patient = <E, R>(http: Layer.Layer<RpcClient.Protocol, E, R>) =>
	Layer.effect(
		RpcClient.Protocol,
		Effect.gen(function* () {
			const inner = yield* Layer.build(http).pipe(Effect.map(Context.get(RpcClient.Protocol)))
			// said once for each call that has to be asked again, and once more when it has its answer
			const waiting = yield* Effect.service(Waiting)
			const scope = yield* Effect.scope
			type Pending = {
				readonly client: number
				readonly request: RpcMessage.RequestEncoded
				tries: number
				retry: Fiber.Fiber<void> | undefined
			}
			const sent = new Map<string, Pending>()
			const close = (held: Pending) =>
				Effect.gen(function* () {
					const id = requestKey(held.client, held.request.id)
					if (sent.get(id) !== held) {
						return
					}
					sent.delete(id)
					if (held.tries > 0) {
						waiting.ended()
					}
					if (held.retry !== undefined) {
						yield* Fiber.interrupt(held.retry)
					}
				})
			const clear = (client: number, ids?: ReadonlyArray<string | number>) =>
				Effect.suspend(() =>
					Effect.forEach(
						[...sent.values()].filter(
							(held) =>
								held.client === client && (ids === undefined || ids.includes(held.request.id)),
						),
						close,
						{ discard: true },
					),
				)
			yield* Effect.addFinalizer(() => Effect.forEach([...sent.values()], close, { discard: true }))
			const retry = (
				held: Pending,
				message: RpcMessage.ResponseExitEncoded,
				take: (reply: RpcMessage.FromServerEncoded) => Effect.Effect<void>,
			) =>
				Effect.gen(function* () {
					const { client, request } = held
					const id = requestKey(client, request.id)
					yield* Effect.sleep(waitBefore(held.tries))
					if (sent.get(id) !== held) {
						return
					}
					// The transport may deliver the next reply inside send.
					held.retry = undefined
					const result = yield* Effect.exit(Effect.suspend(() => inner.send(client, request)))
					if (Exit.isSuccess(result) || sent.get(id) !== held) {
						return
					}
					yield* close(held)
					if (Cause.hasInterruptsOnly(result.cause)) {
						return
					}
					const error = Cause.findErrorOption(result.cause)
					return yield* take(
						Option.isSome(error)
							? { _tag: "ClientProtocolError", requestIds: [request.id], error: error.value }
							: { ...message, exit: refusedInstead(message.exit) },
					)
				})
			return RpcClient.Protocol.of({
				...inner,
				send: (client, request, transferables) =>
					Effect.gen(function* () {
						if (request._tag === "Interrupt") {
							const held = sent.get(requestKey(client, request.requestId))
							if (held !== undefined) {
								yield* close(held)
							}
						}
						if (request._tag !== "Request" || request.isNotification === true) {
							return yield* inner.send(client, request, transferables)
						}
						const held: Pending = { client, request, tries: 0, retry: undefined }
						sent.set(requestKey(client, request.id), held)
						return yield* Effect.suspend(() => inner.send(client, request, transferables)).pipe(
							Effect.onError(() => close(held)),
						)
					}),
				run: (client, take) =>
					inner
						.run(client, (message) =>
							Effect.gen(function* () {
								if (message._tag === "Defect" || message._tag === "ClientProtocolError") {
									yield* clear(client, message._tag === "Defect" ? undefined : message.requestIds)
								}
								if (message._tag !== "Exit") {
									return yield* take(message)
								}
								const id = requestKey(client, message.requestId)
								const held = sent.get(id)
								if (held === undefined) {
									return
								}
								if (held.tries < TRIES && unknownCall(message.exit)) {
									if (held.retry !== undefined) {
										return
									}
									held.tries++
									if (held.tries === 1) {
										waiting.began()
									}
									held.retry = yield* Effect.forkIn(retry(held, message, take), scope)
									return
								}
								yield* close(held)
								const exit = refusedInstead(message.exit)
								if (exit !== message.exit) {
									yield* Effect.logError("The server failed a call", message.exit)
								}
								return yield* take({ ...message, exit })
							}),
						)
						.pipe(Effect.ensuring(clear(client))),
			})
		}),
	)

/** The one client of the board's contract. */
export class KiraClient extends Context.Service<
	KiraClient,
	RpcClient.FromGroup<typeof Api, RpcClientError.RpcClientError>
>()("kira/Client") {
	static readonly layer = Layer.effect(KiraClient, Effect.map(RpcClient.make(Api), readable)).pipe(
		Layer.provide(
			patient(RpcClient.layerProtocolHttp({ url: "/api/rpc", transformClient: outlivingClient })),
		),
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
type NewId = (prefix: string) => Effect.Effect<string>

/** Sends a command with a key made once per intent, so the board runs it once whatever happens on the way. */
export type Keyed = <A, E>(send: (key: string) => Effect.Effect<A, E>) => Effect.Effect<A, E>

/** How many issues a list asks for at a time. */
export const ISSUES_A_PAGE = 100

/** How many projects or sessions are read at a time when a screen needs them all. */
export const ALL_A_PAGE = 200

/** What a read or a change fails with: the board said no, or it could not be reached. */
export const Failure = Schema.Union([Refused, UiRpc.UiRpcError])

/** Whether a call never got its answer: the network, or the server ending it part way. */
const unreached = (failure: typeof Failure.Type): boolean =>
	failure._tag === "UiRpcError" &&
	(failure.kind === "StatusCodeError"
		? (failure.status ?? 500) >= 500 || failure.status === 429
		: ["TransportError", "DecodeError", "EmptyBodyError"].includes(failure.kind))

/**
 * Sends a call again until it is answered, soon at first and then every ten seconds. For a command
 * whose work is on this page alone until the board has it. The key stays the same: one that landed,
 * and whose answer was lost, is not run twice. From its second miss on it is counted as unsent,
 * which the app says (UpdatingNote).
 */
export const untilAnswered = <A, R>(
	call: Effect.Effect<A, typeof Failure.Type, R>,
): Effect.Effect<A, typeof Failure.Type, R> =>
	Effect.flatMap(Effect.service(Unsent), (unsent) =>
		Effect.suspend(() => {
			let misses = 0
			return call.pipe(
				Effect.tapError((failure) =>
					Effect.sync(() => {
						if (unreached(failure) && ++misses === 2) {
							unsent.began()
						}
					}),
				),
				Effect.retry({
					while: unreached,
					schedule: Schedule.min([
						Schedule.exponential("500 millis"),
						Schedule.spaced("10 seconds"),
					]),
				}),
				Effect.ensuring(
					Effect.sync(() => {
						if (misses >= 2) {
							unsent.ended()
						}
					}),
				),
			)
		}),
	)

/**
 * Makes something under an id and a key of its own, which the board makes once: with no answer it is
 * asked for again for some seconds, before its person is told. Pressed again it would be under
 * another id: a second issue, or a second session at work.
 */
export const madeOnce = <A, R>(
	call: Effect.Effect<A, typeof Failure.Type, R>,
): Effect.Effect<A, typeof Failure.Type, R> =>
	Effect.retry(call, {
		while: unreached,
		times: 4,
		schedule: Schedule.exponential("500 millis"),
	})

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
 * again by RefreshAll (Kira.ts), but for one whose calls all stand as they were
 * (`kept`). So a new query is refreshed unless it is listed with `held` on purpose.
 */
interface Domain<Provides, Fails, Needs> {
	readonly layer: Layer.Layer<Provides, Fails, Needs>
	readonly refresh: (kept: ReadonlySet<string>) => Effect.Effect<void, never, Query.Cache>
}

/**
 * A query a refresh reads again, with the calls to the board it is made of: every one of them, or a
 * page shows what one it left out answered before (test/RefreshedReads.test.ts holds it to that).
 */
export const refreshed = <Provides, Fails, Needs>(
	query: {
		readonly layer: Layer.Layer<Provides, Fails, Needs>
		readonly invalidate: () => Effect.Effect<void, never, Query.Cache>
	},
	...calls: readonly [Rpc, ...ReadonlyArray<Rpc>]
): Domain<Provides, Fails, Needs> => ({
	layer: query.layer,
	refresh: (kept) => (calls.every((call) => kept.has(call)) ? Effect.void : query.invalidate()),
})

/** A command, or a query a refresh leaves alone. */
export const held = <Provides, Fails, Needs>(service: {
	readonly layer: Layer.Layer<Provides, Fails, Needs>
}): Domain<Provides, Fails, Needs> => ({ layer: service.layer, refresh: () => Effect.void })

/** A domain of any services: what `together` takes a list of. */
type AnyDomain = Domain<never, unknown, unknown>

/**
 * Puts domains in one: a domain's file lists its own services through this, and Kira.ts every
 * domain. One list, as long as it needs to be: a pipe takes twenty steps and then loses every
 * type in it, and near twenty its types take minutes to check.
 */
export function together<const Each extends readonly [AnyDomain, ...ReadonlyArray<AnyDomain>]>(
	...each: Each
): Domain<
	Layer.Success<Each[number]["layer"]>,
	Layer.Error<Each[number]["layer"]>,
	Layer.Services<Each[number]["layer"]>
>
export function together<Fails, Needs>(
	first: Domain<never, Fails, Needs>,
	...rest: ReadonlyArray<Domain<never, Fails, Needs>>
): Domain<never, Fails, Needs> {
	return {
		layer: Layer.mergeAll(first.layer, ...rest.map((each) => each.layer)),
		refresh: (kept) =>
			Effect.forEach([first, ...rest], (each) => each.refresh(kept), { discard: true }),
	}
}

const Problem = Schema.Struct({ error: Schema.String })

/**
 * The server's own words for an answer it refused with, or null where it gave none. A 404 with no
 * words is an address the server does not have: one on the version before, for one this version added.
 */
export const problemOf = (response: HttpClientResponse.HttpClientResponse) =>
	HttpClientResponse.schemaBodyJson(Problem)(response).pipe(
		Effect.map((problem): string | null => problem.error),
		Effect.orElseSucceed(() => (response.status === 404 ? MAYBE_UPDATING : null)),
	)
