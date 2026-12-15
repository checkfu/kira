import type { Board } from "@kira/board/Board"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import { LOOK_BYTES, LOOK_PATH } from "@kira/board/Looks"
import type { LookAsked } from "@kira/board/Looks"
import { refusal } from "@kira/board/Refused"
import type { Refused } from "@kira/board/Refused"
import { SecureRandom } from "effect/crypto"
import * as Data from "effect/Data"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Headers from "effect/http/Headers"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import { Answered } from "./Answered.ts"
import { answeringFault } from "./Recover.ts"
import type { Seat } from "./Room.ts"

/**
 * Looks at a design, for agents. The server has no browser and starts none: it asks a page that
 * has the design open to draw the layer, and waits for its picture. The pages are asked one at a
 * time, so a tab that is asleep costs its wait and not the look.
 *
 *   GET    /api/looks/:id          what to draw, to the person whose page was asked
 *   PUT    /api/looks/:id?scale=   the PNG it drew, and how many times its drawn size it is
 *   DELETE /api/looks/:id          the page could not draw it
 *
 * Nothing of a look is kept: it lives while the agent's call waits.
 */

/** How long one page has to draw a look before another is asked. */
export const LOOK_WAITS = "10 seconds"
/** How many pages are asked for one look. */
export const PAGES_ASKED = 3

const NOBODY =
	"Nobody has this design open, and an open page is what draws the picture. Ask a person to open it, then try again, or read the design's html."
const UNDRAWN =
	"The pages that have this design open couldn't draw it just now. Try again in a moment, or ask for a smaller part with region."

/** A picture a page drew. */
export interface LookDrawn {
	readonly bytes: Uint8Array
	readonly width: number
	readonly height: number
	readonly scale: number
}

/** How a page answered a look. */
type LookAnswer = Data.TaggedEnum<{
	Drawn: { readonly picture: LookDrawn }
	Undrawn: {}
}>
const LookAnswer = Data.taggedEnum<LookAnswer>()

/** A look a page was asked for and has not answered. */
interface Waiting {
	readonly person: string
	readonly asked: LookAsked
	readonly answer: Deferred.Deferred<LookAnswer>
}

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
/** A PNG's size, from its header; undefined when the bytes are not a PNG. */
export const pngSizeOf = (
	bytes: Uint8Array,
): { readonly width: number; readonly height: number } | undefined => {
	if (bytes.length < 24 || PNG.some((byte, at) => bytes[at] !== byte)) {
		return undefined
	}
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
	return { width: view.getUint32(16), height: view.getUint32(20) }
}

/** What a page is told on its live line: the design, and the look to read. Nothing of the design. */
export const lookOf = (here: string, look: string): string => JSON.stringify({ here, look })

const ROUTE = new RegExp(`^${LOOK_PATH}([0-9a-z]{1,64})$`, "u")
const GONE = new Answered({ status: 404, message: "Nobody waits for that picture any more." })

export const makeLooks = (
	board: Pick<Board, "people">,
	/** Sends `said` to one page on the record that is not in `passed`; its seat, or none to ask. */
	ask: (here: string, said: string, passed: ReadonlySet<number>) => Seat | undefined,
) => {
	const waiting = new Map<string, Waiting>()

	/** One page asked, and its answer: none to ask, or no answer in time, is said as such. */
	const askOne = (design: string, asked: LookAsked, passed: Set<number>) =>
		Effect.gen(function* () {
			const id = (yield* (yield* SecureRandom.SecureRandom).ulid).toLowerCase()
			const answer = yield* Deferred.make<LookAnswer>()
			const seat = ask(design, lookOf(design, id), passed)
			if (seat === undefined) {
				return undefined
			}
			passed.add(seat.tab)
			waiting.set(id, { person: seat.person, asked, answer })
			return yield* Deferred.await(answer).pipe(
				Effect.timeoutOption(LOOK_WAITS),
				Effect.map(Option.getOrElse(() => LookAnswer.Undrawn())),
				Effect.ensuring(Effect.sync(() => waiting.delete(id))),
			)
		}).pipe(Effect.provide(SecureRandom.layerWebCrypto))

	/** A layer of a design as a picture, drawn by a page that has the design open. */
	const look = (design: string, asked: LookAsked): Effect.Effect<LookDrawn, Refused> =>
		Effect.gen(function* () {
			const passed = new Set<number>()
			while (passed.size < PAGES_ASKED) {
				const answer = yield* askOne(design, asked, passed)
				if (answer === undefined) {
					break
				}
				if (answer._tag === "Drawn") {
					return answer.picture
				}
			}
			return yield* Effect.fail(refusal("Unavailable", passed.size === 0 ? NOBODY : UNDRAWN))
		})

	/** The look named, when the caller is the person whose page was asked for it. */
	const asked = (id: string) =>
		Effect.gen(function* () {
			const request = yield* HttpServerRequest
			const person = Option.getOrUndefined(Headers.get(request.headers, ACTOR_HEADER))
			const found = waiting.get(id)
			return found === undefined || found.person !== person || !board.people.member(person)
				? yield* GONE
				: found
		})

	const told = (id: string) =>
		Effect.map(asked(id), (found) =>
			HttpServerResponse.jsonUnsafe(found.asked, { headers: { "cache-control": "no-store" } }),
		)

	const drawn = (id: string) =>
		Effect.gen(function* () {
			const found = yield* asked(id)
			const request = yield* HttpServerRequest
			const size = Number(
				Option.getOrElse(Headers.get(request.headers, "content-length"), () => "0"),
			)
			const tooBig = new Answered({ status: 413, message: "That picture is too large." })
			if (size > LOOK_BYTES) {
				return yield* tooBig
			}
			const bytes = new Uint8Array(
				yield* Effect.mapError(
					request.arrayBuffer,
					() => new Answered({ status: 400, message: "The picture didn't arrive whole." }),
				),
			)
			if (bytes.length > LOOK_BYTES) {
				return yield* tooBig
			}
			const pixels = pngSizeOf(bytes)
			const scale = Number(new URL(request.url, "http://kira").searchParams.get("scale"))
			if (pixels === undefined || !(scale > 0)) {
				return yield* new Answered({ status: 400, message: "That isn't a PNG and its scale." })
			}
			yield* Deferred.succeed(
				found.answer,
				LookAnswer.Drawn({ picture: { bytes, ...pixels, scale } }),
			)
			return HttpServerResponse.empty({ status: 204 })
		})

	const undrawn = (id: string) =>
		Effect.gen(function* () {
			const found = yield* asked(id)
			yield* Deferred.succeed(found.answer, LookAnswer.Undrawn())
			return HttpServerResponse.empty({ status: 204 })
		})

	return {
		look,
		/** Answers a look's route, or None when the path is not one. */
		route: (path: string, method: string) => {
			const [, id] = ROUTE.exec(path) ?? []
			const answer =
				id === undefined
					? undefined
					: method === "GET"
						? told(id)
						: method === "PUT"
							? drawn(id)
							: method === "DELETE"
								? undrawn(id)
								: undefined
			return Option.map(Option.fromUndefinedOr(answer), (found) =>
				found.pipe(
					Effect.catchTag("Answered", (refused) =>
						Effect.succeed(
							HttpServerResponse.jsonUnsafe({ error: refused.message }, { status: refused.status }),
						),
					),
					answeringFault(`looks: ${method} failed`, "Kira couldn't take that picture."),
				),
			)
		},
	}
}
export type Looks = ReturnType<typeof makeLooks>
