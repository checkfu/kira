import type { Board } from "@kira/board/Board"
import { emailOf } from "@kira/board/People"
import { PICTURE_MODEL, PICTURE_SERVICE } from "@kira/board/Pictures"
import { PictureKeyApi } from "@kira/wire/PictureKeyApi"
import * as Clock from "effect/Clock"
import { SecureRandom } from "effect/crypto"
import * as Effect from "effect/Effect"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientRequest from "effect/http/HttpClientRequest"
import * as HttpRouter from "effect/http/HttpRouter"
import * as HttpServer from "effect/http/HttpServer"
import { HttpApiBuilder } from "effect/http-api"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import { Answered, askBoard } from "./Answered.ts"
import { memberCalling } from "./Callers.ts"
import { declared, unkeptAnswer } from "./CodeDeclared.ts"
import { orNotOurs } from "./RouteCalls.ts"
import type { Sealing } from "./Sealing.ts"

/**
 * Where an admin keeps the key that pays for the pictures bots make:
 *
 *   GET    /api/pictures/key            whether there is one, by whom and since when
 *   PUT    /api/pictures/key { value }  tries a key, and keeps it in place of the one before
 *   DELETE /api/pictures/key            takes it away: no bot makes a picture from then on
 *
 * The one model key kira itself keeps, as the agent service makes no pictures: sealed with the
 * deployment's own key (Sealing.ts), in no backup, no answer and no log.
 */

/** Its name among the sealed secrets, and as history knows it. */
const NAME = "picture_key"
/** How history names what it is for, where a model key's line names its provider. */
const FOR = "pictures"

const Kept = Schema.Struct({ value: Schema.String, by: Schema.String, at: Schema.Int })
const KeptText = Schema.fromJsonString(Kept)

/** The key as it is kept: undefined where there is none, or this deployment can't open it. */
export const pictureKey = (sealing: Sealing | undefined) =>
	sealing === undefined
		? Effect.undefined
		: Effect.map(sealing.read(NAME), (text) =>
				text === undefined ? undefined : Option.getOrUndefined(Schema.decodeOption(KeptText)(text)),
			)

/** Whether the service takes a key for the model, before it is kept: a refusal in words, or nothing. */
const tried = (value: Redacted.Redacted) =>
	Effect.gen(function* () {
		const http = yield* HttpClient.HttpClient
		const { status } = yield* http.execute(
			HttpClientRequest.get(`https://api.openai.com/v1/models/${PICTURE_MODEL}`).pipe(
				HttpClientRequest.bearerToken(value),
			),
		)
		if (status === 401) {
			return yield* new Answered({
				status: 400,
				message: `${PICTURE_SERVICE} refused that key. Check it and paste it again.`,
			})
		}
		if (status === 403 || status === 404) {
			return yield* new Answered({
				status: 400,
				message: `That key can't use ${PICTURE_MODEL}. Give its project that model, or paste another key.`,
			})
		}
		if (status !== 200) {
			return yield* new Answered({
				status: 502,
				message: `${PICTURE_SERVICE} couldn't check that key just now, so nothing was saved: try again.`,
			})
		}
	}).pipe(
		Effect.timeout("20 seconds"),
		Effect.catchTags({
			HttpClientError: () => Effect.fail(UNREACHED),
			TimeoutError: () => Effect.fail(UNREACHED),
		}),
		// a redirect followed would take the key to another address
		Effect.provideService(FetchHttpClient.RequestInit, { redirect: "manual" }),
		Effect.provide(FetchHttpClient.layer),
	)
const UNREACHED = new Answered({
	status: 502,
	message: `${PICTURE_SERVICE} couldn't be reached, so nothing was saved: try again.`,
})

/** `sealing`: undefined where the deployment has no key of its own to seal with. */
export const makePictureKeyRoutes = (
	board: Pick<Board, "bots" | "people" | "sealed" | "modelKeys">,
	sealing: Sealing | undefined,
) => {
	const actorOf = memberCalling(board)
	const kept = pictureKey(sealing)

	const read = Effect.gen(function* () {
		yield* actorOf
		const found = yield* kept
		return {
			canKeep: sealing !== undefined,
			key: found === undefined ? null : { by: found.by, at: found.at },
		}
	})

	const set = (value: Redacted.Redacted) =>
		Effect.gen(function* () {
			const actor = yield* actorOf
			if (sealing === undefined) {
				return yield* new Answered({
					status: 409,
					message:
						"This kira has nothing to seal a key with, so it can't keep one: deploy it again.",
				})
			}
			yield* tried(value)
			const by =
				board.people.list().find((each) => each.email === emailOf(actor.by))?.name ?? "A teammate"
			const at = yield* Clock.currentTimeMillis
			yield* sealing.keep(NAME, JSON.stringify({ value: Redacted.value(value), by, at }))
			yield* askBoard(() =>
				board.modelKeys.kept(
					FOR,
					NAME,
					actor.by,
					actor,
					`picture-key-${SecureRandom.uuidV4Unsafe()}`,
				),
			)
		})

	const remove = Effect.gen(function* () {
		const actor = yield* actorOf
		if (board.sealed.read(NAME) === undefined) {
			return
		}
		yield* askBoard(() => {
			board.sealed.drop(NAME)
			board.modelKeys.dropped(FOR, NAME, actor, `picture-key-drop-${SecureRandom.uuidV4Unsafe()}`)
		})
	})

	const FAULT = "pictures: a call about the key failed"
	const group = HttpApiBuilder.group(PictureKeyApi, "pictureKey", (handlers) =>
		handlers
			.handle("read", () => Effect.andThen(unkeptAnswer, declared(read, FAULT)))
			.handle("set", ({ payload }) =>
				Effect.andThen(unkeptAnswer, declared(set(payload.value), FAULT)),
			)
			.handle("remove", () => Effect.andThen(unkeptAnswer, declared(remove, FAULT))),
	)
	const routes = HttpApiBuilder.layer(PictureKeyApi).pipe(
		Layer.provide(group),
		Layer.provide(HttpServer.layerServices),
	)
	/** Answers a call about the key, or None when it is not one. */
	return Effect.map(HttpRouter.toHttpEffect(routes), orNotOurs)
}
