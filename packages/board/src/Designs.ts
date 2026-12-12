import { Schema } from "effect"
import { apply } from "./Canvas.ts"
import type { Canvas, Kind, Layer, Op, Page } from "./Canvas.ts"
import { docType } from "./Docs.ts"
import type { Docs } from "./Docs.ts"
import type { Records } from "./Records.ts"
import { refusal } from "./Refused.ts"
import { Flag, rows } from "./Sql.ts"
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

const HeadRow = Schema.Struct({ seq: Schema.Int, kept: Schema.Int })
const PageRow = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	place: Schema.String,
	deleted: Flag,
	seq: Schema.Int,
})
const LayerRow = Schema.Struct({
	id: Schema.String,
	kind: Schema.Literals(["frame", "text", "image", "vector"]),
	page: Schema.NullOr(Schema.String),
	parent: Schema.NullOr(Schema.String),
	place: Schema.String,
	name: Schema.String,
	content: Schema.String,
	deleted: Flag,
	styles: Schema.fromJsonString(Schema.Record(Schema.String, Schema.String)),
	seq: Schema.Int,
})
const Seen = Schema.Struct({ id: Schema.String })

const pagesOf = (sql: Sql, file: string, after: number) =>
	rows(
		sql,
		PageRow,
		"SELECT page AS id, name, place, deleted, seq FROM design_pages WHERE file = ? AND seq > ?",
		file,
		after,
	)

const layersOf = (sql: Sql, file: string, after: number) =>
	rows(
		sql,
		LayerRow,
		`SELECT layer AS id, kind, page, parent, place, name, content, deleted, styles, seq
		FROM design_layers WHERE file = ? AND seq > ?`,
		file,
		after,
	)

const canvasOf = (sql: Sql, file: string): Canvas => ({
	pages: new Map(
		pagesOf(sql, file, 0).map(({ seq: _, deleted, ...page }): [string, Page] => [
			page.id,
			{ ...page, deleted: deleted === 1 },
		]),
	),
	layers: new Map(
		layersOf(sql, file, 0).map(({ seq: _, deleted, styles, ...layer }): [string, Layer] => [
			layer.id,
			{ ...layer, deleted: deleted === 1, styles: new Map(Object.entries(styles)) },
		]),
	),
	seen: new Set(
		rows(sql, Seen, "SELECT id FROM design_ops WHERE file = ?", file).map((op) => op.id),
	),
})

const writePage = (sql: Sql, file: string, page: Page, seq: number) =>
	sql.run(
		`INSERT INTO design_pages (file, page, name, place, deleted, seq) VALUES (?, ?, ?, ?, ?, ?)
		ON CONFLICT (file, page) DO UPDATE SET name = excluded.name, place = excluded.place,
			deleted = excluded.deleted, seq = excluded.seq`,
		file,
		page.id,
		page.name,
		page.place,
		page.deleted ? 1 : 0,
		seq,
	)

const writeLayer = (sql: Sql, file: string, layer: Layer, kind: Kind, seq: number) =>
	sql.run(
		`INSERT INTO design_layers (file, layer, kind, page, parent, place, name, content, deleted, styles, seq)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT (file, layer) DO UPDATE SET page = excluded.page, parent = excluded.parent,
			place = excluded.place, name = excluded.name, content = excluded.content,
			deleted = excluded.deleted, styles = excluded.styles, seq = excluded.seq`,
		file,
		layer.id,
		kind,
		layer.page,
		layer.parent,
		layer.place,
		layer.name,
		layer.content,
		layer.deleted ? 1 : 0,
		JSON.stringify(Object.fromEntries(layer.styles)),
		seq,
	)

/** The id of the page every design file starts with. */
export const FIRST_PAGE = "page-1"

/** The file's counters; a file opened for the first time gets its first page. */
const opened = (sql: Sql, file: string) => {
	const [head] = rows(sql, HeadRow, "SELECT seq, kept FROM design_heads WHERE file = ?", file)
	if (head !== undefined) {
		return head
	}
	writePage(sql, file, { id: FIRST_PAGE, name: "Page 1", place: "i", deleted: false }, 1)
	sql.run("INSERT INTO design_heads (file, seq, kept) VALUES (?, 1, 0)", file)
	return { seq: 1, kept: 0 }
}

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
		edit: (id: string, since: number, ops: ReadonlyArray<Op>, actor: Actor): CanvasEdited =>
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
				if (done.length === 0) {
					return { outcomes, ...told(id, since, head.seq) }
				}
				const seq = head.seq + 1
				for (const page of canvas.pages.values()) {
					if (before.pages.get(page.id) !== page) {
						writePage(sql, id, page, seq)
					}
				}
				for (const layer of canvas.layers.values()) {
					if (before.layers.get(layer.id) !== layer) {
						writeLayer(sql, id, layer, layer.kind, seq)
					}
				}
				for (const op of done) {
					sql.run("INSERT INTO design_ops (file, id, seq) VALUES (?, ?, ?)", id, op, seq)
				}
				const kept = seq - head.kept > 2 * KEPT ? seq - KEPT : head.kept
				if (kept !== head.kept) {
					sql.run("DELETE FROM design_ops WHERE file = ? AND seq <= ?", id, kept)
				}
				sql.run("UPDATE design_heads SET seq = ?, kept = ? WHERE file = ?", seq, kept, id)
				sql.run("UPDATE docs SET updated_at = ? WHERE id = ?", actor.at, id)
				// open screens of this file read again; the canvas's lines of history come with its versions
				records.beat()
				return { outcomes, ...told(id, since, seq) }
			}),
	}
}
export type Designs = ReturnType<typeof makeDesigns>
