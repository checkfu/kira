import { Schema } from "effect"
import { apply } from "./Canvas.ts"
import type { Op } from "./Canvas.ts"
import { canvasOf, dropUnnamed, keepVersion, layersOf, opened, pagesOf } from "./CanvasStore.ts"
import { docType, SITTING } from "./Docs.ts"
import type { Docs } from "./Docs.ts"
import type { Records } from "./Records.ts"
import { refusal } from "./Refused.ts"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import type { Actor } from "./Values.ts"

/**
 * Design files: a row of docs whose kind is "design", with a canvas for a body. The row is
 * placed, moved, put away and found by Docs.ts; this keeps the canvas (Canvas.ts is its
 * engine): its pages and layers in tables, changed by ops, each checked by the engine before
 * it is written.
 *
 * A screen sends the ops it made with the edit count it holds, and is answered the pages and
 * layers changed since, so two screens on one file stay in step by each asking after the
 * workspace's pulse moves.
 */

const Name = Schema.String.check(Schema.isMaxLength(256))
const Place = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(64))
const Part = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100))

/** Where a layer is: straight on a page, or in a frame. */
export const CanvasHome = Schema.Union([
	Schema.Struct({ page: Part }),
	Schema.Struct({ parent: Part }),
])

const strict = { strict: Schema.optional(Schema.Boolean) }

/** What each change says, without the id it is sent under. */
const CHANGES = {
	AddPage: { page: Part, name: Name, place: Place },
	SetPage: {
		page: Part,
		slot: Schema.Literals(["name", "place", "deleted"]),
		value: Schema.String,
		before: Schema.optional(Schema.String),
		...strict,
	},
	AddLayer: {
		layer: Part,
		kind: Schema.String.check(Schema.isMaxLength(40)),
		home: CanvasHome,
		place: Place,
		name: Schema.optional(Name),
		content: Schema.optional(Schema.String),
		styles: Schema.optional(Schema.Record(Schema.String, Schema.String)),
	},
	MoveLayer: {
		layer: Part,
		home: CanvasHome,
		place: Place,
		before: Schema.optional(Schema.Struct({ home: CanvasHome, place: Place })),
		...strict,
	},
	SetLayer: {
		layer: Part,
		slot: Schema.Literals(["name", "content", "deleted"]),
		value: Schema.String,
		before: Schema.optional(Schema.String),
		...strict,
	},
	SetStyle: {
		layer: Part,
		prop: Schema.String.check(Schema.isMaxLength(64)),
		value: Schema.NullOr(Schema.String),
		before: Schema.optional(Schema.NullOr(Schema.String)),
		...strict,
	},
} as const

/** One change to one part of a canvas, before it has an id: what a screen decides. See Canvas.ts. */
export const CanvasChange = Schema.Union([
	Schema.TaggedStruct("AddPage", CHANGES.AddPage),
	Schema.TaggedStruct("SetPage", CHANGES.SetPage),
	Schema.TaggedStruct("AddLayer", CHANGES.AddLayer),
	Schema.TaggedStruct("MoveLayer", CHANGES.MoveLayer),
	Schema.TaggedStruct("SetLayer", CHANGES.SetLayer),
	Schema.TaggedStruct("SetStyle", CHANGES.SetStyle),
])

/** A change as it is sent: under an id, so one sent again is applied once. */
export const CanvasOp = Schema.Union([
	Schema.TaggedStruct("AddPage", { id: Part, ...CHANGES.AddPage }),
	Schema.TaggedStruct("SetPage", { id: Part, ...CHANGES.SetPage }),
	Schema.TaggedStruct("AddLayer", { id: Part, ...CHANGES.AddLayer }),
	Schema.TaggedStruct("MoveLayer", { id: Part, ...CHANGES.MoveLayer }),
	Schema.TaggedStruct("SetLayer", { id: Part, ...CHANGES.SetLayer }),
	Schema.TaggedStruct("SetStyle", { id: Part, ...CHANGES.SetStyle }),
])

export const CanvasOutcome = Schema.Literals([
	"applied",
	"nothing",
	"Changed",
	"NotThere",
	"AlreadyThere",
	"BadKind",
	"InsideItself",
	"NotAFrame",
	"TopNotAFrame",
	"BadStyle",
	"BadValue",
])

export const PageTold = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	place: Schema.String,
	deleted: Schema.Boolean,
})

export const LayerTold = Schema.Struct({
	id: Schema.String,
	kind: Schema.Literals(["frame", "text", "image", "vector"]),
	page: Schema.NullOr(Schema.String),
	parent: Schema.NullOr(Schema.String),
	place: Schema.String,
	name: Schema.String,
	content: Schema.String,
	deleted: Schema.Boolean,
	styles: Schema.Record(Schema.String, Schema.String),
})

/** What an edit of a canvas answers: each op's outcome, and what the caller lacks. */
export const CanvasEdited = Schema.Struct({
	outcomes: Schema.Array(CanvasOutcome),
	/** the file's edit count now: what the caller holds from here */
	seq: Schema.Int,
	/** the pages and layers changed since the count the caller held; the deleted among them say so */
	pages: Schema.Array(PageTold),
	layers: Schema.Array(LayerTold),
})
export type CanvasEdited = typeof CanvasEdited.Type

/** The most ops one call carries: a pasted screen of layers fits, a whole file does not. */
export const CANVAS_OPS = 500

/** How many edits back an op's id is still known; an older one sent again is answered Changed. */
const KEPT = 1000

export { FIRST_PAGE } from "./CanvasStore.ts"

export const makeDesigns = (sql: Sql, records: Records, docs: Docs) => {
	const told = (file: string, since: number, seq: number) => ({
		seq,
		pages: pagesOf(sql, file, since)
			// a caller that holds nothing is not told of what is gone
			.filter((page) => since > 0 || page.deleted === 0)
			.map(({ seq: _, deleted, ...page }) => ({ ...page, deleted: deleted === 1 })),
		layers: layersOf(sql, file, since)
			.filter((layer) => since > 0 || layer.deleted === 0)
			.map(({ seq: _, deleted, ...layer }) => ({ ...layer, deleted: deleted === 1 })),
	})

	return {
		/**
		 * Changes a design file's canvas by ops, from a caller that held it at `since` (0: it
		 * holds nothing), and answers what that caller lacks. Each op has its own outcome: one
		 * sent again does nothing, one the engine will not take says why, and one too old to be
		 * recognised is Changed, for the caller to read again. With no ops it only reads.
		 */
		edit: (
			id: string,
			since: number,
			ops: ReadonlyArray<Op>,
			actor: Actor,
			key?: string,
		): CanvasEdited =>
			sql.atomically(() => {
				const file = docs.get(id)
				if (file === undefined) {
					throw refusal("NotFound")
				}
				if (file.kind !== "design") {
					throw refusal("NotAllowedHere", "Only a design file has a canvas.")
				}
				const head = opened(sql, id)
				if (ops.length === 0) {
					return { outcomes: [], ...told(id, since, head.seq) }
				}
				if (file.archived || file.hidden) {
					throw refusal("Archived")
				}
				docType(sql).mayChange?.({ id }, actor, "body")
				const before = canvasOf(sql, id)
				let canvas = before
				const done: Array<string> = []
				const outcomes = ops.map((op) => {
					// its id would be known if it had been applied since: older than that, nobody can say
					if (since < head.kept && !canvas.seen.has(op.id)) {
						return "Changed" as const
					}
					const result = apply(canvas, op)
					canvas = result.canvas
					if (result.outcome === "applied") {
						done.push(op.id)
					}
					return result.outcome
				})
				const [first] = done
				if (first === undefined) {
					return { outcomes, ...told(id, since, head.seq) }
				}
				// The edit is a line of the file's history, from the version shown to a new one.
				// Both are kept whole, so the line can be undone; a run of edits in one sitting
				// is one line. Setting the field shows the version: that writes the rows.
				// a mark is never used twice: above every edit count and every mark so far
				const mark = Math.max(head.seq, file.canvas) + 1
				keepVersion(sql, id, file.canvas, before)
				keepVersion(sql, id, mark, canvas)
				records.amend(
					"doc",
					id,
					"canvas",
					file.canvas,
					mark,
					actor,
					key ?? `canvas:${id}:${first}`,
					SITTING,
				)
				dropUnnamed(sql, id, mark)
				const seq = opened(sql, id).seq
				for (const op of done) {
					sql.run("INSERT INTO design_ops (file, id, seq) VALUES (?, ?, ?)", id, op, seq)
				}
				const kept = seq - head.kept > 2 * KEPT ? seq - KEPT : head.kept
				if (kept !== head.kept) {
					sql.run("DELETE FROM design_ops WHERE file = ? AND seq <= ?", id, kept)
					sql.run("UPDATE design_heads SET kept = ? WHERE file = ?", kept, id)
				}
				return { outcomes, ...told(id, since, seq) }
			}),
		/** How many versions of a file's canvas are kept. */
		versions: (id: string): number =>
			rows(
				sql,
				Schema.Struct({ mark: Schema.Int }),
				"SELECT mark FROM design_versions WHERE file = ?",
				id,
			).length,
	}
}
export type Designs = ReturnType<typeof makeDesigns>
