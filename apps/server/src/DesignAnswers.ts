import type { Board } from "@kira/board/Board"
import { infoOf, readDesign, unknownStyles } from "@kira/board/DesignReads"
import type { DesignAnswer, DesignAsked, LayerInfo } from "@kira/board/DesignReads"
import { framesOf } from "@kira/board/Looks"
import { asking, refusal } from "@kira/board/Refused"
import type { Refused } from "@kira/board/Refused"
import type { Actor } from "@kira/board/Values"
import * as Effect from "effect/Effect"
import type { Looks } from "./Looks.ts"

/**
 * A narrow read of a design for an agent (@kira/board/DesignReads). The board answers what it
 * holds; what only an open page knows, what is selected and how large a layer is drawn, is asked
 * of one. A read of layers that no page could measure still answers what they are, and says why
 * it has no sizes.
 */

/** What these layers are, each with its size, place and styles as an open page draws it. */
const measured = (
	board: Pick<Board, "designs">,
	looks: Pick<Looks, "measure">,
	design: string,
	by: Actor,
	ids: ReadonlyArray<string>,
	styles: ReadonlyArray<string>,
) =>
	Effect.gen(function* () {
		const canvas = yield* asking(() => board.designs.canvas(design))
		const { layers, missing } = infoOf(canvas, ids)
		if (layers.length === 0) {
			return { layers, missing }
		}
		const drawn = layers.map((layer) => layer.id)
		return yield* looks
			.measure(design, { _tag: "Layout", ...framesOf(canvas, drawn), layers: drawn, styles }, by)
			.pipe(
				Effect.map(({ layers: boxes, drawnBy }) => {
					const byId = new Map(boxes.map((box) => [box.id, box]))
					return {
						layers: layers.map((layer): LayerInfo => {
							const box = byId.get(layer.id)
							return box === undefined
								? layer
								: {
										...layer,
										box: { x: box.x, y: box.y, width: box.width, height: box.height },
										...(styles.length === 0 ? {} : { computed: box.computed }),
									}
						}),
						missing,
						drawnBy,
					}
				}),
				Effect.catch((error) => Effect.succeed({ layers, missing, unmeasured: error.message })),
			)
	})

/** Answers one read of a design. `origin` is where the design's pictures are read from. */
export const answerDesign = (
	board: Pick<Board, "designs" | "people" | "publicLinks">,
	looks: Pick<Looks, "measure" | "selections">,
	design: string,
	asked: DesignAsked,
	origin: string,
	by: Actor,
): Effect.Effect<DesignAnswer, Refused> =>
	Effect.gen(function* () {
		switch (asked.what) {
			case "overview":
			case "layer":
			case "find":
				return yield* asking(() =>
					readDesign(
						board.designs.canvas(design),
						asked,
						origin,
						board.publicLinks.open({ kind: "design", id: design }, by.at),
					),
				)
			case "info": {
				const styles = asked.styles ?? []
				const unknown = unknownStyles(styles)
				if (unknown.length > 0) {
					return yield* refusal("BadInput", `A layer has no such styles: ${unknown.join(", ")}.`)
				}
				return {
					what: "info" as const,
					...(yield* measured(board, looks, design, by, asked.layers, styles)),
				}
			}
			case "selection": {
				const picked = yield* looks.selections(design)
				const { layers, unmeasured } = yield* measured(
					board,
					looks,
					design,
					by,
					picked.flatMap((each) => each.layers),
					[],
				).pipe(Effect.map((read) => ({ unmeasured: undefined, ...read })))
				const byId = new Map(layers.map((layer) => [layer.id, layer]))
				return {
					what: "selection" as const,
					people: picked.map(({ person, layers: ids }) => ({
						person: board.people.get(person)?.name || person,
						layers: ids.flatMap((id) => byId.get(id) ?? []),
					})),
					...(unmeasured === undefined ? {} : { unmeasured }),
				}
			}
		}
	})
