import type { Board } from "@kira/board/Board"
import { pictureSaid } from "@kira/board/BotPictures"
import type { BotPicture } from "@kira/board/BotPictures"
import { PICTURE_SERVICE } from "@kira/board/Pictures"
import type { PictureShape } from "@kira/board/Pictures"
import * as Clock from "effect/Clock"
import { SecureRandom } from "effect/crypto"
import * as Effect from "effect/Effect"
import { Base64 } from "effect/encoding"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientRequest from "effect/http/HttpClientRequest"
import * as Redacted from "effect/Redacted"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import { pictureKey } from "./PictureKeyRoutes.ts"
import { recovering } from "./Recover.ts"
import type { Clock as Timed } from "./Scheduler.ts"
import type { Sealing } from "./Sealing.ts"

/**
 * Makes the pictures bots ask for: asks the image service for each with the workspace's key, once, and
 * keeps its bytes in the bucket. The board holds how each stands and what it costs (BotPictures.ts);
 * this carries out what it says is asked for, whether the bot's call still waits for it or not.
 */

const ADDRESS = "https://api.openai.com/v1/images/generations"
/** How long the service may take over one. */
const MAKING_MOST = "230 seconds"
/** How many seconds a bot's call waits for its picture: less than the agent service waits for the call. */
const WAITS = 240
const SIZES: Readonly<Record<PictureShape, string>> = {
	square: "1024x1024",
	wide: "1536x1024",
	tall: "1024x1536",
}
/** What a million tokens cost in dollars, so one costs as many millionths: words in, pictures in, picture out. */
const PRICE = { text: 5, image: 8, out: 30 } as const
/** The most of the service's own words a bot is told. */
const WHY_MOST = 300

const Tokens = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))
const Answer = Schema.Struct({
	data: Schema.NonEmptyArray(Schema.Struct({ b64_json: Schema.String })),
	usage: Schema.optional(
		Schema.Struct({
			input_tokens_details: Schema.Struct({ text_tokens: Tokens, image_tokens: Tokens }),
			output_tokens: Tokens,
		}),
	),
})
const Refusal = Schema.Struct({ error: Schema.Struct({ message: Schema.String }) })

/** How the bytes of a PNG begin: what is kept is shown as one, whatever the service called it. */
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

const costOf = (usage: NonNullable<(typeof Answer.Type)["usage"]>): number =>
	usage.input_tokens_details.text_tokens * PRICE.text +
	usage.input_tokens_details.image_tokens * PRICE.image +
	usage.output_tokens * PRICE.out

/** What came of asking the service for one. */
type Asked =
	| { readonly _tag: "Made"; readonly bytes: Uint8Array; readonly micros: number | null }
	/** it made none, and takes nothing for it */
	| { readonly _tag: "Refused"; readonly why: string }
	/** it may have made one, and been paid for it */
	| { readonly _tag: "Unsure"; readonly why: string }

const LOST: Asked = { _tag: "Unsure", why: "the image service's answer was lost." }

const askFor = (picture: BotPicture, key: string) =>
	Effect.gen(function* () {
		const http = yield* HttpClient.HttpClient
		const response = yield* http.execute(
			HttpClientRequest.post(ADDRESS).pipe(
				HttpClientRequest.bearerToken(Redacted.make(key)),
				HttpClientRequest.bodyJsonUnsafe({
					model: picture.model,
					prompt: picture.prompt,
					n: 1,
					size: SIZES[picture.shape],
					quality: picture.quality,
					output_format: "png",
				}),
			),
		)
		const { status } = response
		if (status === 401 || status === 403) {
			return {
				_tag: "Refused",
				why: `${PICTURE_SERVICE} refused the workspace's key: an admin replaces it in Settings, under AI models.`,
			} satisfies Asked
		}
		if (status === 429) {
			return {
				_tag: "Refused",
				why: `${PICTURE_SERVICE} takes no more for now: the key's account is out of credit, or asked too often. Try once more later, and tell your person if it goes on.`,
			} satisfies Asked
		}
		if (status >= 400 && status < 500) {
			const said = yield* Effect.option(
				Effect.flatMap(response.json, Schema.decodeUnknownEffect(Refusal)),
			)
			return {
				_tag: "Refused",
				why:
					said._tag === "Some"
						? `${PICTURE_SERVICE} said: ${said.value.error.message.slice(0, WHY_MOST)}`
						: `${PICTURE_SERVICE} refused to make it.`,
			} satisfies Asked
		}
		if (status !== 200) {
			return LOST
		}
		const answer = yield* Effect.flatMap(response.json, Schema.decodeUnknownEffect(Answer))
		const bytes = Result.getOrElse(Base64.decode(answer.data[0].b64_json), () => new Uint8Array())
		return PNG.every((byte, at) => bytes[at] === byte)
			? ({
					_tag: "Made",
					bytes,
					micros: answer.usage === undefined ? null : costOf(answer.usage),
				} satisfies Asked)
			: ({ _tag: "Unsure", why: "what the image service sent is no picture." } satisfies Asked)
	}).pipe(
		Effect.timeout(MAKING_MOST),
		Effect.catch((error) =>
			Effect.as(Effect.logWarning("pictures: an answer was lost", { tag: error._tag }), LOST),
		),
		// a redirect followed would take the key to another address
		Effect.provideService(FetchHttpClient.RequestInit, { redirect: "manual" }),
		Effect.provide(FetchHttpClient.layer),
	)

export const makePictureMaking = (
	board: Pick<Board, "pictures">,
	sealing: Sealing | undefined,
	/** keeps bytes in the bucket under a key: whether they are there */
	keep: (key: string, bytes: Uint8Array, kind: string) => Effect.Effect<boolean>,
	/** runs work that outlives the call that began it */
	behind: (work: Effect.Effect<void>) => Effect.Effect<void>,
	/** tells every open page the pulse, if it moved */
	told: Effect.Effect<void>,
) => {
	const { pictures } = board
	const make = (id: string): Effect.Effect<void> =>
		Effect.gen(function* () {
			const picture = pictures.begin(id, yield* Clock.currentTimeMillis)
			if (picture === undefined) {
				return
			}
			const key = yield* pictureKey(sealing)
			if (key === undefined) {
				pictures.refused(id, "The workspace has no key for pictures any more.")
				return
			}
			const came = yield* askFor(picture, key.value)
			switch (came._tag) {
				case "Refused":
					pictures.refused(id, came.why)
					return
				case "Unsure":
					pictures.unsure(id, came.why)
					return
				case "Made": {
					const random = yield* SecureRandom.SecureRandom
					const blob = `pictures/${(yield* random.ulid).toLowerCase()}`
					if (yield* keep(blob, came.bytes, "image/png")) {
						pictures.made(id, { blob, size: came.bytes.length, micros: came.micros })
					} else {
						pictures.unsure(id, "it was made and couldn't be kept.")
					}
				}
			}
		}).pipe(
			Effect.provide(SecureRandom.layerWebCrypto),
			recovering("pictures: one could not be made", undefined),
			Effect.andThen(told),
		)

	/** Starts every picture that is asked for, each behind the call: one that is taken is taken once. */
	const tend = Effect.suspend(() =>
		Effect.forEach(pictures.wanted(), (id) => behind(make(id)), { discard: true }),
	)

	const clock: Timed = {
		name: "pictures",
		nextDue: (now) => Effect.sync(() => pictures.nextDue(now)),
		tend: (now) =>
			Effect.andThen(
				Effect.sync(() => pictures.giveUp(now)),
				Effect.andThen(tend, told),
			),
	}

	return {
		tend,
		clock,
		/** Waits for one to be made, as long as a bot's call may, and says how it stands in words for the bot. */
		said: (id: string): Effect.Effect<string | undefined> =>
			Effect.gen(function* () {
				yield* tend
				for (let waited = 0; waited < WAITS; waited++) {
					const state = pictures.get(id)?.state
					if (state !== "asked" && state !== "making") {
						break
					}
					yield* Effect.sleep("1 second")
				}
				const picture = pictures.get(id)
				return picture === undefined ? undefined : pictureSaid(picture)
			}),
	}
}
export type PictureMaking = ReturnType<typeof makePictureMaking>
