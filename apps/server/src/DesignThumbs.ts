import type { Board } from "@kira/board/Board"
import { THUMB_PATH } from "@kira/board/DesignThumbs"
import type { Actor } from "@kira/board/Values"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as HttpRouter from "effect/http/HttpRouter"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Schema from "effect/Schema"
import { Answered } from "./Answered.ts"
import { memberCalling } from "./Callers.ts"
import type { Looks } from "./Looks.ts"
import { answeringFault } from "./Recover.ts"
import { orNotOurs, partsOf } from "./RouteCalls.ts"
import type { Clock as Timed } from "./Scheduler.ts"

/**
 * The small pictures of designs (@kira/board/DesignThumbs): the route a list reads them from, and
 * the clock that has them drawn. A design that has been quiet for a while and has none of its
 * canvas as it is now is drawn by a page that has it open or, with none open, by the server's own
 * browser where there is one. With neither it waits until somebody opens it.
 */

/** Whose drawing it is: nobody's. A file only some may read is not in it. */
const drawer = (at: number): Actor => ({
	by: "designs",
	kind: "system",
	for: null,
	door: "system",
	at,
})

/** How long one that couldn't be drawn is left alone, and how far apart the server's own drawings are. */
export const THUMB_AGAIN_AFTER = 10 * 60_000
export const THUMB_APART = 10_000

const OfDesign = Schema.Struct({ design: Schema.String })
const NONE = new Answered({ status: 404, message: "This design has no picture yet." })

export const makeDesignThumbRoute = (board: Pick<Board, "bots" | "designThumbs">) =>
	Effect.map(
		HttpRouter.toHttpEffect(
			HttpRouter.add(
				"GET",
				`${THUMB_PATH}:design`,
				Effect.gen(function* () {
					yield* memberCalling(board)
					const { design } = yield* partsOf(OfDesign)
					const kept = board.designThumbs.get(design)
					return kept === undefined
						? yield* NONE
						: HttpServerResponse.uint8Array(kept.bytes, {
								contentType: kept.kind,
								headers: {
									// its address names the canvas it is of, so a newer one is never this one
									"cache-control": "private, max-age=31536000, immutable",
									"x-content-type-options": "nosniff",
								},
							})
				}).pipe(
					Effect.catchTag("Answered", (refused) =>
						Effect.succeed(
							HttpServerResponse.jsonUnsafe({ error: refused.message }, { status: refused.status }),
						),
					),
					answeringFault("design pictures: a request failed", "kira couldn't read that picture."),
				),
			),
		),
		orNotOurs,
	)

export const makeDesignThumbsClock = (
	board: Pick<Board, "designThumbs">,
	looks: Pick<Looks, "thumb">,
	/** whether a page has the design open, and whether the server has a browser of its own */
	canDraw: { readonly open: (design: string) => boolean; readonly alone: boolean },
	/** runs work behind the ring, so no other clock waits for a page */
	behind: (work: Effect.Effect<void>) => Effect.Effect<void>,
	/** tells open pages, and has the clocks asked again when they are due */
	drawn: Effect.Effect<void>,
): Timed => {
	/** When each design may next be tried. In memory: after a restart each is due at once. */
	const waits = new Map<string, number>()
	let drawing = false
	let aloneAfter = 0
	const due = () =>
		board.designThumbs.due().flatMap(({ design, at }) => {
			const open = canDraw.open(design)
			return open || canDraw.alone
				? [{ design, at: Math.max(at, waits.get(design) ?? 0, open ? 0 : aloneAfter) }]
				: []
		})
	const draw = (design: string, now: number) =>
		Effect.gen(function* () {
			const asked = board.designThumbs.asked(design)
			if (asked === undefined) {
				return
			}
			const picture = yield* looks.thumb(design, asked.look, drawer(now))
			board.designThumbs.keep(design, asked.mark, picture.kind, picture.bytes)
			waits.delete(design)
		}).pipe(
			Effect.catch(() =>
				Effect.sync(() => {
					waits.set(design, now + THUMB_AGAIN_AFTER)
				}),
			),
			Effect.ensuring(
				Effect.sync(() => {
					drawing = false
				}),
			),
			Effect.andThen(drawn),
		)
	return {
		name: "design pictures",
		nextDue: () =>
			Effect.sync(() =>
				drawing
					? null
					: due().reduce<number | null>(
							(first, { at }) => (first === null ? at : Math.min(first, at)),
							null,
						),
			),
		tend: () =>
			Effect.gen(function* () {
				const now = yield* Clock.currentTimeMillis
				const next = due().find(({ at }) => at <= now)
				if (next === undefined || drawing) {
					return
				}
				drawing = true
				if (!canDraw.open(next.design)) {
					aloneAfter = now + THUMB_APART
				}
				yield* behind(draw(next.design, now))
			}),
	}
}
