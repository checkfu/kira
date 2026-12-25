import { SecureRandom } from "effect/crypto"
import { Effect } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import * as HttpRouter from "effect/http/HttpRouter"
import * as HttpServer from "effect/http/HttpServer"
import * as Layer from "effect/Layer"
import { NO_HOST } from "@kira/board/CodeSessions"
import { emailOf } from "@kira/board/People"
import {
	idsOf,
	isListed,
	labelOf,
	MODEL_PROVIDERS,
	rowOf as listedRowOf,
} from "@kira/board/ModelProviders"
import type { Board } from "@kira/board/Board"
import type { Actor } from "@kira/board/Values"
import { ModelKeysApi, NOT_KEPT_HERE } from "@kira/wire/ModelKeysApi"
import type { GivenModelKey, ModelKeyShown, ModelProviderShown } from "@kira/wire/ModelKeysApi"
import { Answered, askBoard } from "./Answered.ts"
import { memberCalling } from "./Callers.ts"
import { declared, unkeptAnswer } from "./CodeDeclared.ts"
import type { CheckfuError, makeCheckfu } from "./Checkfu.ts"
import { orNotOurs } from "./RouteCalls.ts"

/**
 * Where a member keeps this workspace's model keys, which live on the agent service and pass
 * through kira once, as they are saved:
 *
 *   GET    /api/models/keys                      how the service stands, and every provider's keys
 *   PUT    /api/models/keys/:provider { value }  saves a key, or replaces this workspace's own
 *   DELETE /api/models/keys/:provider/:id        takes one key away
 *
 * A refusal is answered in kira's own words: the service's own can say again what it was sent,
 * so none of them passes through. Who set what is history's to keep (board.modelKeys), and
 * never a value. Where the workspace has no agent service, the list says so and asks for
 * nothing; the changes are refused.
 */

type Checkfu = Pick<
	Effect.Success<ReturnType<typeof makeCheckfu>>,
	| "modelKeys"
	| "addModelKey"
	| "replaceModelKey"
	| "removeModelKey"
	| "modelsByProvider"
	| "forgetModels"
	| "lacksRoute"
>

/** A key as the service lists it, with what kira said of the ones it saved. */
interface Saved {
	readonly id: string
	readonly provider: string
	readonly label: string
	readonly source: string | null
	readonly baseUrl: string | null
	readonly format: string | null
	readonly createdAt: string | null
	readonly ours: boolean
	readonly setBy: string | null
}
/** A key as a page shows it: where it applies, who set it and when, never a value. */
/** What a service that could not be asked is told: nothing was kept. */
const UNREACHED = "The agent service couldn't be reached, so nothing was saved: try again."
const WOULDN_T_TAKE_PROVIDER =
	"The agent service wouldn't take that provider: check the ID isn't one it already knows and the address is public HTTPS."
const shownOf = (saved: Saved): ModelKeyShown => ({
	id: saved.id,
	label: saved.label,
	provider: saved.provider,
	ours: saved.ours,
	by: saved.setBy,
	at: saved.createdAt,
})

/** Said on a save that failed: the sheet let the key go, so it is typed again. */
const NOT_KEPT = " Nothing was kept: paste the key again."
/** An address as compared: without any trailing slash. */
const addressOf = (url: string) => url.replace(/\/+$/u, "")

/**
 * The service's refusals of a key, in kira's words: one the provider didn't take is said as
 * that; a description of a provider's own the service wouldn't take is said as that (its words
 * could name the address); any other answer that wasn't a success is the service's to have, and
 * is said so; a service that couldn't be asked says nothing was saved. Never the host's own
 * words, which can say again what was sent.
 */
const refusedAnswer = (
	error: CheckfuError,
	provider: string,
	options?: { readonly forSave?: boolean; readonly described?: boolean },
): Answered => {
	const paste = options?.forSave === true ? NOT_KEPT : ""
	if (error.status >= 500) {
		return new Answered({ status: 502, message: `${UNREACHED}${paste}` })
	}
	if (error.status === 400 || error.status === 422) {
		if (options?.described === true) {
			return new Answered({
				status: 400,
				message: `${WOULDN_T_TAKE_PROVIDER}${paste}`,
			})
		}
		return new Answered({
			status: 400,
			message: `${labelOf(provider)} refused that key. Check it and try again.${paste}`,
		})
	}
	return new Answered({
		status: 502,
		message: `The agent service wouldn't do that. Whoever runs this workspace can see why in kira's log.${paste}`,
		hostStatus: error.status,
	})
}

/** What a provider's row says: whose keys it has and what runs on them. */
const rowOf = (
	id: string,
	label: string,
	saved: ReadonlyArray<Saved>,
	models: number,
	baseUrl?: string,
): ModelProviderShown => {
	const ours = saved.find((key) => key.ours)
	return {
		id,
		label,
		state: ours !== undefined ? "key" : saved.length === 0 && models > 0 ? "service_key" : "none",
		models,
		...(ours === undefined ? {} : { key: shownOf(ours) }),
		others: saved.flatMap((key) => (key === ours ? [] : [shownOf(key)])),
		...(ours === undefined || ours.source === null ? {} : { source: ours.source }),
		...(baseUrl === undefined ? {} : { baseUrl }),
	}
}

/** Every provider's row: the ones the page lists, then each provider of the workspace's own. */
const providersOf = (
	saved: ReadonlyArray<Saved>,
	models: ReadonlyArray<{ readonly id: string; readonly provider: string }>,
): ReadonlyArray<ModelProviderShown> => {
	const counts: Record<string, number> = {}
	for (const { provider } of models) {
		counts[provider] = (counts[provider] ?? 0) + 1
	}
	const byProvider: Record<string, Array<Saved>> = {}
	for (const key of saved) {
		;(byProvider[key.provider] ??= []).push(key)
	}
	const listed = MODEL_PROVIDERS.map((provider) => {
		const ids = idsOf(provider)
		const keys = ids.flatMap((id) => byProvider[id] ?? [])
		return rowOf(
			provider.id,
			provider.label,
			keys,
			ids.reduce((sum, id) => sum + (counts[id] ?? 0), 0),
		)
	})
	const known = new Set(MODEL_PROVIDERS.flatMap(idsOf))
	const own = Object.entries(byProvider)
		.filter(([provider]) => !known.has(provider))
		.map(([provider, keys]) =>
			rowOf(
				provider,
				keys[0]?.baseUrl ?? labelOf(provider),
				keys,
				counts[provider] ?? 0,
				keys[0]?.baseUrl ?? undefined,
			),
		)
	return [...listed, ...own]
}

/** `checkfu`: undefined where this workspace has no agent service, which is where a key would go. */
export const makeModelKeyRoutes = (board: Board, checkfu: Checkfu | undefined) => {
	const host =
		checkfu === undefined
			? Effect.fail(new Answered({ status: 409, message: NO_HOST }))
			: Effect.succeed(checkfu)

	/** The member calling, on a screen: no bot comes this way. */
	const actorOf = memberCalling(board)

	/** Who set a value, as a name: never an address. */
	const nameOf = (actor: Actor) =>
		board.people.list().find((each) => each.email === emailOf(actor.by))?.name ?? "A teammate"

	const listRead = Effect.gen(function* () {
		yield* actorOf
		if (checkfu === undefined) {
			return {
				service: { connected: false, canKeepKeys: false },
				providers: MODEL_PROVIDERS.map((provider) => rowOf(provider.id, provider.label, [], 0)),
			}
		}
		// a release that takes no keys from kira says so, and its lists are not asked: the page
		// renders read-only. A document that could not be read is taken for a current one.
		const canKeepKeys = !(yield* checkfu.lacksRoute("POST", "/v1/provider_credentials"))
		if (!canKeepKeys) {
			return {
				service: { connected: true, canKeepKeys },
				providers: MODEL_PROVIDERS.map((provider) => rowOf(provider.id, provider.label, [], 0)),
			}
		}
		const saved = yield* Effect.mapError(
			checkfu.modelKeys,
			() => new Answered({ status: 502, message: UNREACHED }),
		)
		const models = yield* Effect.mapError(
			checkfu.modelsByProvider,
			() => new Answered({ status: 502, message: UNREACHED }),
		)
		return { service: { connected: true, canKeepKeys }, providers: providersOf(saved, models) }
	})

	const setRead = (provider: string, given: GivenModelKey) =>
		Effect.gen(function* () {
			const actor = yield* actorOf
			const service = yield* host
			const by = nameOf(actor)
			const { value, definition } = given
			// an older release takes no keys from kira at all; said before anything is sent on
			if ((yield* service.lacksRoute("POST", "/v1/provider_credentials")) === true) {
				return yield* new Answered({ status: 501, message: NOT_KEPT_HERE })
			}
			if (definition !== undefined) {
				// a provider of the workspace's own: its id must not be one the service already knows
				if (isListed(provider)) {
					return yield* new Answered({
						status: 400,
						message: `${labelOf(provider)} is one the agent service knows. A provider of your own needs an id of its own.`,
					})
				}
			}
			const saved = yield* Effect.mapError(
				service.modelKeys,
				() => new Answered({ status: 502, message: UNREACHED }),
			)
			if (definition === undefined && isListed(provider) === false) {
				// a key saved before under this id of the workspace's own may be replaced; a first
				// save under an unknown id needs the provider described
				if (saved.some((key) => key.ours && key.provider === provider) === false) {
					return yield* new Answered({
						status: 400,
						message: `No key goes under ${provider}: it isn't a provider the agent service knows. Describe it as a provider of your own.`,
					})
				}
			}
			const same = saved.find((key) => key.ours && key.provider === provider)
			// the service fixes a provider of the workspace's own once saved: a description that
			// moves its address or format is refused, not quietly ignored. The address is compared
			// without any trailing slash, since the service may store the one it kept trimmed.
			if (same !== undefined && definition !== undefined) {
				const moved =
					(same.baseUrl !== null && addressOf(same.baseUrl) !== addressOf(definition.base_url)) ||
					(same.format !== null && same.format !== definition.format)
				if (moved) {
					return yield* new Answered({
						status: 409,
						message: `This provider's address is fixed once saved. Remove it and add it again.`,
					})
				}
			}
			const forSave = (error: CheckfuError) =>
				refusedAnswer(error, provider, {
					forSave: true,
					described: definition !== undefined,
				})
			const kept = yield* Effect.mapError(
				same === undefined
					? service.addModelKey(provider, value, by, definition?.name, definition)
					: // the id the service no longer has is made anew: a key saved twice is said once
						service.replaceModelKey(same.id, value, by).pipe(
							Effect.catchIf(
								(error) => error.status === 404,
								() => service.addModelKey(provider, value, by, definition?.name, definition),
							),
						),
				forSave,
			)
			// the key of it is new each time: every turn of one key is a line of history of its own,
			// and a send the server answers twice still says once
			const once = SecureRandom.uuidV4Unsafe()
			yield* askBoard(() =>
				board.modelKeys.kept(
					provider,
					kept.id,
					by,
					actor,
					`model-key-${provider}-${kept.id}-${once}`,
				),
			)
			// one key of kira's per row: saving the coding plan's takes the general API's back, and
			// the other way round. Best effort: the new key stands either way, and a sibling that
			// couldn't go still shows on the page under "Saved from kira" with its own Remove. What
			// is logged names the provider and the credential, never the value.
			const row = listedRowOf(provider)
			if (row !== undefined) {
				const siblings = new Set(idsOf(row).filter((id) => id !== provider))
				const cleaned = yield* Effect.result(
					Effect.mapError(
						Effect.gen(function* () {
							const fresh = yield* service.modelKeys
							const extras = fresh.filter((key) => key.ours && siblings.has(key.provider))
							for (const extra of extras) {
								const dropped = SecureRandom.uuidV4Unsafe()
								yield* service.removeModelKey(extra.id)
								yield* askBoard(() =>
									board.modelKeys.dropped(
										extra.provider,
										extra.id,
										actor,
										`model-key-drop-${extra.id}-${dropped}`,
									),
								)
							}
						}),
						(error) => new Answered({ status: 502, message: `${error.message}` }),
					),
				)
				if (cleaned._tag === "Failure") {
					yield* Effect.logWarning(
						"model keys: a sibling variant's key couldn't be taken back; it is said on the page",
						{ provider, credential: kept.id },
					)
				}
			}
			// whether the cleanup worked or not, what the pickers hold is stale by now
			yield* service.forgetModels
		})

	const removeRead = ({ provider, id }: { readonly provider: string; readonly id: string }) =>
		Effect.gen(function* () {
			const actor = yield* actorOf
			const service = yield* host
			const saved = yield* Effect.mapError(service.modelKeys, (error) =>
				refusedAnswer(error, provider),
			)
			// a row stands for a variant's keys too (Z.ai's general API and coding plan's), so the
			// id is matched against what the row names, not the row's id alone
			const ids = listedRowOf(provider)
			const key = saved.find(
				(each) =>
					each.id === id &&
					(each.provider === provider || ids?.variants.includes(each.provider) === true),
			)
			if (key === undefined) {
				return yield* new Answered({
					status: 404,
					message: `No key of ${labelOf(provider)}'s is saved under that id.`,
				})
			}
			yield* Effect.mapError(service.removeModelKey(id), (error) => refusedAnswer(error, provider))
			const once = SecureRandom.uuidV4Unsafe()
			yield* askBoard(() =>
				board.modelKeys.dropped(key.provider, id, actor, `model-key-drop-${id}-${once}`),
			)
			yield* service.forgetModels
		})

	const modelKeysGroup = HttpApiBuilder.group(ModelKeysApi, "modelKeys", (handlers) =>
		handlers
			.handle("list", () =>
				Effect.andThen(unkeptAnswer, declared(listRead, "model keys: reading the keys failed")),
			)
			.handle("set", ({ params, payload }) =>
				Effect.andThen(
					unkeptAnswer,
					declared(setRead(params.provider, payload), "model keys: saving a key failed"),
				),
			)
			.handle("remove", ({ params }) =>
				Effect.andThen(
					unkeptAnswer,
					declared(removeRead(params), "model keys: taking a key away failed"),
				),
			),
	)

	const routes = HttpApiBuilder.layer(ModelKeysApi).pipe(
		Layer.provide(modelKeysGroup),
		Layer.provide(HttpServer.layerServices),
	)

	/** Answers a model key's call, or None when it is not one. */
	return Effect.map(HttpRouter.toHttpEffect(routes), orNotOurs)
}
