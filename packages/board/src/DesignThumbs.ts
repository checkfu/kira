import { layersIn, pagesOf } from "./Canvas.ts"
import type { Canvas } from "./Canvas.ts"
import { QUIET_AFTER_MS } from "./AtWork.ts"
import { lookedAt } from "./Looks.ts"
import type { ThumbLook } from "./Looks.ts"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import { Result, Schema } from "effect"
import { Base64 } from "effect/encoding"

/**
 * A small picture of each design's first frame, for the list of designs. It is drawn once a design
 * has been quiet for a while, by a page that has it open or by the server's own browser, and kept
 * with the mark of the canvas it was drawn from: a design is due one while the two differ. Nobody
 * writes it and nothing is lost with it, so it has no history and is in no backup.
 */

/** Where a design's picture is: its id, and `?of=` the canvas it is of, so a newer one is another address. */
export const THUMB_PATH = "/api/design-thumbs/"
export const thumbAt = (design: string, mark: number): string =>
	`${THUMB_PATH}${design}?of=${mark}`

/** How wide a picture is, and its shape: the top of a frame, four across to three down. */
const WIDTH = 480
const TALL = 3 / 4
/** What a frame with no width of its own in pixels is taken to be. */
const FRAME_WIDTH = 1440
/** The most bytes one may have. They are small, and there is one a design. */
export const THUMB_BYTES = 120_000

const DueRow = Schema.Struct({ id: Schema.String, updatedAt: Schema.Int })
const KeptRow = Schema.Struct({ mark: Schema.Int, kind: Schema.String, picture: Schema.String })

/** The first frame of the first page that has one, and what draws the top of it. */
export const thumbLook = (canvas: Canvas): Omit<ThumbLook, "_tag"> | undefined => {
	const first = pagesOf(canvas)
		.flatMap((page) => layersIn(canvas, { page: page.id }))
		.find((layer) => !layer.hidden)
	if (first === undefined) {
		return undefined
	}
	const { name: _, ...look } = lookedAt(canvas, first.id)
	const width = Number(/^(\d+(?:\.\d+)?)px$/u.exec(first.styles.get("width") ?? "")?.[1] ?? 0)
	const drawn = width > 0 ? width : FRAME_WIDTH
	return {
		...look,
		scale: Math.min(1, WIDTH / drawn),
		region: { x: 0, y: 0, width: drawn, height: drawn * TALL },
	}
}

export const makeDesignThumbs = (
	sql: Sql,
	canvasOf: (design: string) => Canvas,
	/** open pages read their lists again */
	beat: () => void,
) => {
	const keep = (design: string, mark: number, kind: string, picture: string) => {
		sql.run(
			`INSERT INTO design_thumbs (design, mark, kind, picture) VALUES (?, ?, ?, ?)
			ON CONFLICT (design) DO UPDATE SET mark = excluded.mark, kind = excluded.kind, picture = excluded.picture`,
			design,
			mark,
			kind,
			picture,
		)
		beat()
	}
	return {
		/** The designs whose picture is of an older canvas, and when each has been quiet long enough. */
		due: (): ReadonlyArray<{ readonly design: string; readonly at: number }> =>
			rows(
				sql,
				DueRow,
				`SELECT docs.id, docs.updated_at AS updatedAt FROM docs
				LEFT JOIN design_thumbs ON design_thumbs.design = docs.id
				WHERE docs.kind = 'design' AND docs.archived = 0 AND docs.canvas > 0
					AND docs.canvas IS NOT design_thumbs.mark
				ORDER BY docs.updated_at DESC`,
			).map(({ id, updatedAt }) => ({ design: id, at: updatedAt + QUIET_AFTER_MS })),

		/** What to draw for a design now; one with nothing on it needs no drawing, and is kept as such. */
		asked: (
			design: string,
		): { readonly mark: number; readonly look: ThumbLook } | undefined => {
			const [row] = rows(
				sql,
				Schema.Struct({ canvas: Schema.Int }),
				"SELECT canvas FROM docs WHERE id = ? AND kind = 'design'",
				design,
			)
			if (row === undefined) {
				return undefined
			}
			const look = thumbLook(canvasOf(design))
			if (look === undefined) {
				keep(design, row.canvas, "", "")
				return undefined
			}
			return { mark: row.canvas, look: { _tag: "Thumb", ...look } }
		},

		keep: (design: string, mark: number, kind: string, bytes: Uint8Array): void =>
			keep(design, mark, kind, Base64.encode(bytes)),

		/** A design's picture as it is kept; undefined for one that has none. */
		get: (
			design: string,
		): { readonly mark: number; readonly kind: string; readonly bytes: Uint8Array } | undefined => {
			const [row] = rows(
				sql,
				KeptRow,
				"SELECT mark, kind, picture FROM design_thumbs WHERE design = ? AND picture <> ''",
				design,
			)
			const bytes = Result.getOrUndefined(Base64.decode(row?.picture ?? ""))
			return row === undefined || bytes === undefined
				? undefined
				: { mark: row.mark, kind: row.kind, bytes }
		},
	}
}
