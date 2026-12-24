import type { Board } from "@kira/board/Board"
import { ACTOR_HEADER } from "@kira/board/Handlers"
import { THUMB_BYTES } from "@kira/board/DesignThumbs"
import { kindOfBytes } from "@kira/board/FromWeb"
import { LOOK_BYTES, LOOK_PATH, LookTold } from "@kira/board/Looks"
import type {
	BoardLook,
	LayerDrawn,
	LayoutLook,
	LookAsked,
	PictureLook,
	ThumbLook,
} from "@kira/board/Looks"
import { refusal } from "@kira/board/Refused"
import type { Refused } from "@kira/board/Refused"
import type { Actor } from "@kira/board/Values"
import { SecureRandom } from "effect/crypto"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Headers from "effect/http/Headers"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as HttpRouter from "effect/http/HttpRouter"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { Answered } from "./Answered.ts"
import { sentBytes } from "./BodyCap.ts"
import { answeringFault } from "./Recover.ts"
import { orNotOurs, partsOf } from "./RouteCalls.ts"
import type { LookBrowser, SavedAs } from "./LookBrowser.ts"
import type { Seat } from "./Room.ts"

/**
 * Looks at a design or a whiteboard, for agents. A page that has it open is asked, and its answer
 * waited for: that costs nothing and is exactly what its person sees. With none open, or none that
 * answers, a design is drawn by the server's own browser where the deployment has one
 * (LookBrowser.ts). For a picture or a measure the pages are asked one at a time, so a tab that is
 * asleep costs its wait and not the look; what is selected is each page's own to say, so all are
 * asked at once.
 *
 *   GET    /api/looks/:id          what is asked, to the person whose page was asked
 *   PUT    /api/looks/:id?scale=   a picture: the PNG, and how many times its drawn size it is
 *   PUT    /api/looks/:id          anything else: what it found, as JSON
 *   DELETE /api/looks/:id          the page has no answer
 *
 * Nothing of a look is kept: it lives while the agent's call waits.
 */

/** How long one page has to draw a look before another is asked. */
const LOOK_WAITS = "10 seconds"
/** How many pages are asked for one look. */
const PAGES_ASKED = 3
/** How long a page has to say what is selected, and how many pages are asked it. */
const SELECTION_WAITS = "3 seconds"
const SELECTIONS_ASKED = 20

const NOBODY =
	"Nobody has this design open, and an open page is what draws it. Ask a person to open it, then try again, or read the design's html."
const UNDRAWN =
	"The pages that have this design open couldn't draw it just now. Try again in a moment, or ask for less of it."
const STILL_UNDRAWN =
	"No open page drew this design, and kira's own browser couldn't draw it just now. Try again in a moment, ask for less of it, or read the design's html."
const TOO_LARGE =
	"The layer is too large to save at that scale. Ask for a smaller one, or for a layer inside it."
const ONLY_PNG =
	"This kira has no browser of its own, and an open page draws a png alone. Ask for a png."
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

/** A picture that was drawn. */
export interface LookDrawn {
	readonly bytes: Uint8Array
	readonly width: number
	readonly height: number
	readonly scale: number
}
/** What drew a look. */
interface By {
	readonly drawnBy: "page" | "server"
}

/** A small picture of a design, as it is kept. */
interface Thumb {
	readonly bytes: Uint8Array
	readonly kind: string
}
/** Bytes as that, when they are a picture and few enough. */
export const thumbOf = (bytes: Uint8Array): LookAnswer => {
	const kind = kindOfBytes(bytes, "picture")
	return kind === undefined || bytes.length > THUMB_BYTES
		? NOT_DRAWN
		: { _tag: "Thumb", picture: { bytes, kind } }
}

/** How a look was answered. */
export type LookAnswer =
	| { readonly _tag: "Drawn"; readonly picture: LookDrawn }
	| { readonly _tag: "Thumb"; readonly picture: Thumb }
	| { readonly _tag: "Told"; readonly told: LookTold }
	| { readonly _tag: "Undrawn" }
export const NOT_DRAWN: LookAnswer = { _tag: "Undrawn" }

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
/** What the part of a look's path must look like: a path that does not is not this file's. */
const OfLook = Schema.Struct({ id: Schema.String.check(Schema.isPattern(/^[0-9a-z]{1,64}$/u)) })

/** A look's call, answered: a refusal in its words, any other fault plainly. */
const ofLook = (
	method: string,
	answer: (
		id: string,
	) => Effect.Effect<HttpServerResponse.HttpServerResponse, Answered, HttpServerRequest>,
) =>
	partsOf(OfLook).pipe(
		Effect.flatMap(({ id }) =>
			answer(id).pipe(
				Effect.catchTag("Answered", (refused) =>
					Effect.succeed(
						HttpServerResponse.jsonUnsafe({ error: refused.message }, { status: refused.status }),
					),
				),
				answeringFault("looks: a request failed", "kira couldn't take that answer.", { method }),
			),
		),
	)
const GONE = new Answered({ status: 404, message: "Nobody waits for that picture any more." })

export const makeLooks = (
	board: Pick<Board, "people">,
	/** Sends `said` to one page on the record that is not in `passed`; its seat, or none to ask. */
	ask: (here: string, said: string, passed: ReadonlySet<number>) => Seat | undefined,
	/** the server's own browser; a deployment has none unless it asks for one */
	still?: LookBrowser,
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
				Effect.map(Option.getOrElse(() => NOT_DRAWN)),
				Effect.ensuring(Effect.sync(() => waiting.delete(id))),
			)
			return { person: seat.person, heard }
		}).pipe(Effect.provide(SecureRandom.layerWebCrypto))

	/** The first answer a page gives that `take` takes, asking one page after another. */
	const first = <A>(
		design: string,
		asked: LookAsked,
		by: Actor,
		take: (heard: LookAnswer, drawnBy: By["drawnBy"]) => A | undefined,
	): Effect.Effect<A, Refused> =>
		Effect.gen(function* () {
			const passed = new Set<number>()
			while (passed.size < PAGES_ASKED) {
				const answer = yield* askOne(design, asked, passed)
				if (answer === undefined) {
					break
				}
				const taken = take(answer.heard, "page")
				if (taken !== undefined) {
					return taken
				}
			}
			if (still !== undefined && asked._tag !== "Board" && asked._tag !== "Selection") {
				const taken = take(yield* still.look(asked, by), "server")
				return taken ?? (yield* refusal("Unavailable", STILL_UNDRAWN))
			}
			return yield* refusal("Unavailable", unseen(asked, passed.size))
		})

	/** A layer of a design, or a whiteboard, as a picture. */
	const look = (
		design: string,
		asked: PictureLook | BoardLook,
		by: Actor,
	): Effect.Effect<LookDrawn & By, Refused> =>
		first(design, asked, by, (heard, drawnBy) =>
			heard._tag === "Drawn" ? { ...heard.picture, drawnBy } : undefined,
		)

	/**
	 * A layer as a file, at the scale asked. A page is asked for a PNG; every other kind, and a PNG
	 * with no page there, is the server's browser's to make.
	 */
	const save = (design: string, asked: PictureLook, as: SavedAs, by: Actor) =>
		Effect.gen(function* () {
			if (as === "png") {
				const { bytes, scale } = yield* look(design, asked, by)
				return scale === asked.scale ? bytes : yield* refusal("BadInput", TOO_LARGE)
			}
			if (still === undefined) {
				return yield* refusal("BadInput", ONLY_PNG)
			}
			return (yield* still.save(asked, as, by)) ?? (yield* refusal("Unavailable", STILL_UNDRAWN))
		})

	/** A small picture of a design, from a page that has it open or the server's own browser. */
	const thumb = (design: string, asked: ThumbLook, by: Actor) =>
		first(design, asked, by, (heard) => (heard._tag === "Thumb" ? heard.picture : undefined))

	/** Where layers of a design are drawn: those that are. */
	const measure = (
		design: string,
		asked: LayoutLook,
		by: Actor,
	): Effect.Effect<{ readonly layers: ReadonlyArray<LayerDrawn> } & By, Refused> =>
		first(design, asked, by, (heard, drawnBy) =>
			heard._tag === "Told" && heard.told._tag === "Layout"
				? { layers: heard.told.layers, drawnBy }
				: undefined,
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
				return yield* refusal("Unavailable", NOBODY)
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
			const bytes = yield* sentBytes(request, LOOK_BYTES, {
				tooBig: "That is too large.",
				unread: "The answer didn't arrive whole.",
			})
			if (found.asked._tag === "Layout" || found.asked._tag === "Selection") {
				const told = readTold(new TextDecoder().decode(bytes))
				if (Option.isNone(told) || told.value._tag !== found.asked._tag) {
					return yield* new Answered({ status: 400, message: "That isn't what was asked." })
				}
				yield* Deferred.succeed(found.answer, { _tag: "Told", told: told.value })
				return HttpServerResponse.empty({ status: 204 })
			}
			if (found.asked._tag === "Thumb") {
				yield* Deferred.succeed(found.answer, thumbOf(bytes))
				return HttpServerResponse.empty({ status: 204 })
			}
			const pixels = pngSizeOf(bytes)
			const scale = Number(new URL(request.url, "http://kira").searchParams.get("scale"))
			if (pixels === undefined || !(scale > 0)) {
				return yield* new Answered({ status: 400, message: "That isn't a PNG and its scale." })
			}
			yield* Deferred.succeed(found.answer, { _tag: "Drawn", picture: { bytes, ...pixels, scale } })
			return HttpServerResponse.empty({ status: 204 })
		})

	const undrawn = (id: string) =>
		Effect.gen(function* () {
			const found = yield* asked(id)
			yield* Deferred.succeed(found.answer, NOT_DRAWN)
			return HttpServerResponse.empty({ status: 204 })
		})

	return {
		look,
		save,
		thumb,
		measure,
		selections,
		/** Answers a look's route, or None when the path is not one. */
		calls: Effect.map(
			HttpRouter.toHttpEffect(
				Layer.mergeAll(
					HttpRouter.add("GET", `${LOOK_PATH}:id`, ofLook("GET", told)),
					HttpRouter.add("PUT", `${LOOK_PATH}:id`, ofLook("PUT", answered)),
					HttpRouter.add("DELETE", `${LOOK_PATH}:id`, ofLook("DELETE", undrawn)),
				),
			),
			orNotOurs,
		),
	}
}
export type Looks = ReturnType<typeof makeLooks>
