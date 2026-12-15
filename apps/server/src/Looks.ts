import type { Board } from "@kira/board/Board"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import { LOOK_BYTES, LOOK_PATH, LookTold } from "@kira/board/Looks"
import type { BoardLook, LayerDrawn, LayoutLook, LookAsked, PictureLook } from "@kira/board/Looks"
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
import * as Schema from "effect/Schema"
import { Answered } from "./Answered.ts"
import { answeringFault } from "./Recover.ts"
import type { Seat } from "./Room.ts"

/**
 * Looks at a design or a whiteboard, for agents. The server has no browser and starts none: it asks a page that
 * has it open, and waits for its answer. For a picture or a measure the pages are asked
 * one at a time, so a tab that is asleep costs its wait and not the look; what is selected is
 * each page's own to say, so all are asked at once.
 *
 *   GET    /api/looks/:id          what is asked, to the person whose page was asked
 *   PUT    /api/looks/:id?scale=   a picture: the PNG, and how many times its drawn size it is
 *   PUT    /api/looks/:id          anything else: what it found, as JSON
 *   DELETE /api/looks/:id          the page has no answer
 *
 * Nothing of a look is kept: it lives while the agent's call waits.
 */

/** How long one page has to draw a look before another is asked. */
export const LOOK_WAITS = "10 seconds"
/** How many pages are asked for one look. */
export const PAGES_ASKED = 3
/** How long a page has to say what is selected, and how many pages are asked it. */
export const SELECTION_WAITS = "3 seconds"
export const SELECTIONS_ASKED = 20

const NOBODY =
	"Nobody has this design open, and an open page is what draws it. Ask a person to open it, then try again, or read the design's html."
const UNDRAWN =
	"The pages that have this design open couldn't draw it just now. Try again in a moment, or ask for less of it."
const NOBODY_ON_BOARD =
	"Nobody has this whiteboard open, and an open page is what draws it. Ask a person to open it, then try again, or read its shapes."
const BOARD_UNDRAWN =
	"The pages that have this whiteboard open couldn't draw it just now. It may hold nothing to draw. Try again in a moment, or ask for fewer shapes."

/** Why a look has no answer, in words for what was looked at. */
const unseen = (asked: LookAsked, pages: number): string =>
	asked._tag === "Board"
		? pages === 0
			? NOBODY_ON_BOARD
			: BOARD_UNDRAWN
		: pages === 0
			? NOBODY
			: UNDRAWN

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
	Told: { readonly told: LookTold }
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

const readTold = Schema.decodeUnknownOption(Schema.fromJsonString(LookTold))
const ROUTE = new RegExp(`^${LOOK_PATH}([0-9a-z]{1,64})$`, "u")
const GONE = new Answered({ status: 404, message: "Nobody waits for that picture any more." })

export const makeLooks = (
	board: Pick<Board, "people">,
	/** Sends `said` to one page on the record that is not in `passed`; its seat, or none to ask. */
	ask: (here: string, said: string, passed: ReadonlySet<number>) => Seat | undefined,
) => {
	const waiting = new Map<string, Waiting>()

	/** One page asked, and its answer: none to ask, or no answer in time, is said as such. */
	const askOne = (
		design: string,
		asked: LookAsked,
		passed: Set<number>,
		wait: typeof LOOK_WAITS | typeof SELECTION_WAITS = LOOK_WAITS,
	) =>
		Effect.gen(function* () {
			const id = (yield* (yield* SecureRandom.SecureRandom).ulid).toLowerCase()
			const answer = yield* Deferred.make<LookAnswer>()
			const seat = ask(design, lookOf(design, id), passed)
			if (seat === undefined) {
				return undefined
			}
			passed.add(seat.tab)
			waiting.set(id, { person: seat.person, asked, answer })
			const heard = yield* Deferred.await(answer).pipe(
				Effect.timeoutOption(wait),
				Effect.map(Option.getOrElse(() => LookAnswer.Undrawn())),
				Effect.ensuring(Effect.sync(() => waiting.delete(id))),
			)
			return { person: seat.person, heard }
		}).pipe(Effect.provide(SecureRandom.layerWebCrypto))

	/** The first answer a page gives that `take` takes, asking one page after another. */
	const first = <A>(
		design: string,
		asked: LookAsked,
		take: (heard: LookAnswer) => A | undefined,
	): Effect.Effect<A, Refused> =>
		Effect.gen(function* () {
			const passed = new Set<number>()
			while (passed.size < PAGES_ASKED) {
				const answer = yield* askOne(design, asked, passed)
				if (answer === undefined) {
					break
				}
				const taken = take(answer.heard)
				if (taken !== undefined) {
					return taken
				}
			}
			return yield* Effect.fail(refusal("Unavailable", unseen(asked, passed.size)))
		})

	/** A layer of a design, or a whiteboard, as a picture. */
	const look = (
		design: string,
		asked: PictureLook | BoardLook,
	): Effect.Effect<LookDrawn, Refused> =>
		first(design, asked, (heard) => (heard._tag === "Drawn" ? heard.picture : undefined))

	/** Where layers of a design are drawn: those that are. */
	const measure = (
		design: string,
		asked: LayoutLook,
	): Effect.Effect<ReadonlyArray<LayerDrawn>, Refused> =>
		first(design, asked, (heard) =>
			heard._tag === "Told" && heard.told._tag === "Layout" ? heard.told.layers : undefined,
		)

	/** What each person with the design open has selected, in all their tabs; refused when nobody has. */
	const selections = (design: string) =>
		Effect.gen(function* () {
			const passed = new Set<number>()
			// a page is asked and marked as asked in one step, so none is asked twice
			const answers = yield* Effect.forEach(
				Array.from({ length: SELECTIONS_ASKED }),
				() => askOne(design, { _tag: "Selection" }, passed, SELECTION_WAITS),
				{ concurrency: "unbounded" },
			)
			if (passed.size === 0) {
				return yield* Effect.fail(refusal("Unavailable", NOBODY))
			}
			const picked = new Map<string, ReadonlyArray<string>>()
			for (const answer of answers) {
				if (
					answer !== undefined &&
					answer.heard._tag === "Told" &&
					answer.heard.told._tag === "Selection"
				) {
					const before = picked.get(answer.person) ?? []
					picked.set(answer.person, [...new Set([...before, ...answer.heard.told.layers])])
				}
			}
			return [...picked].map(([person, layers]) => ({ person, layers }))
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

	const answered = (id: string) =>
		Effect.gen(function* () {
			const found = yield* asked(id)
			const request = yield* HttpServerRequest
			const size = Number(
				Option.getOrElse(Headers.get(request.headers, "content-length"), () => "0"),
			)
			const tooBig = new Answered({ status: 413, message: "That is too large." })
			if (size > LOOK_BYTES) {
				return yield* tooBig
			}
			const bytes = new Uint8Array(
				yield* Effect.mapError(
					request.arrayBuffer,
					() => new Answered({ status: 400, message: "The answer didn't arrive whole." }),
				),
			)
			if (bytes.length > LOOK_BYTES) {
				return yield* tooBig
			}
			if (found.asked._tag !== "Picture" && found.asked._tag !== "Board") {
				const told = readTold(new TextDecoder().decode(bytes))
				if (Option.isNone(told) || told.value._tag !== found.asked._tag) {
					return yield* new Answered({ status: 400, message: "That isn't what was asked." })
				}
				yield* Deferred.succeed(found.answer, LookAnswer.Told({ told: told.value }))
				return HttpServerResponse.empty({ status: 204 })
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
		measure,
		selections,
		/** Answers a look's route, or None when the path is not one. */
		route: (path: string, method: string) => {
			const [, id] = ROUTE.exec(path) ?? []
			const answer =
				id === undefined
					? undefined
					: method === "GET"
						? told(id)
						: method === "PUT"
							? answered(id)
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
					answeringFault(`looks: ${method} failed`, "Kira couldn't take that answer."),
				),
			)
		},
	}
}
export type Looks = ReturnType<typeof makeLooks>
