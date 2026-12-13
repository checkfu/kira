import { Schema } from "effect"
import type { Docs } from "./Docs.ts"
import { docType } from "./Docs.ts"
import type { Records } from "./Records.ts"
import { refusal } from "./Refused.ts"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import type { Actor } from "./Values.ts"

/**
 * Whiteboards: a row of docs whose kind is "whiteboard", with shapes for a body. The row is
 * placed, moved, put away and found exactly as a doc is; this holds what is drawn on it.
 *
 * A shape is the screen's to describe: the board keeps it as it was given and reads only its
 * id, its kind and the shape it is inside (`parent`, or null on the board itself). Shapes
 * inside one parent are in paint order, bottom to top.
 *
 * One call is one step: all of its changes or none, once for a key however often it is sent,
 * and one line in the doc's history, so the board's activity says who changed it and when. The
 * doc's `canvas` number counts the steps: a reader that holds an older count reads again.
 * Steps are undone on the screen for now, not from history: a shape's fields are not the
 * board's to put back part by part.
 */

/** The most one shape holds, in bytes of its JSON: pen ink is long. */
export const SHAPE_BYTES = 256 * 1024

/** The most shapes one whiteboard holds. */
export const SHAPES = 5000

/** The most an id or a kind runs to. */
const NAME_LENGTH = 64

/** A shape as the screen describes it: fields by name, and nothing of them checked but three. */
export const Shape = Schema.Record(Schema.String, Schema.Json)
export type Shape = typeof Shape.Type

/** One change to a whiteboard's shapes. */
export const WhiteboardChange = Schema.Union([
	/** new shapes, on top of what their parent holds, in the order given */
	Schema.TaggedStruct("Create", { shapes: Schema.Array(Shape) }),
	/** fields set on shapes: each named field replaces the shape's; one given as null is removed */
	Schema.TaggedStruct("Patch", {
		patches: Schema.Array(Schema.Struct({ id: Schema.String, patch: Shape })),
	}),
	/** shapes taken off, with everything inside them */
	Schema.TaggedStruct("Remove", { ids: Schema.Array(Schema.String) }),
	/** shapes moved into a parent (null: the board itself), under `before` or on top */
	Schema.TaggedStruct("Reparent", {
		ids: Schema.Array(Schema.String),
		parent: Schema.NullOr(Schema.String),
		before: Schema.NullOr(Schema.String),
	}),
])
export type WhiteboardChange = typeof WhiteboardChange.Type

/** A whiteboard as it is read: its shapes in paint order, and the count of its steps. */
export const WhiteboardRead = Schema.Struct({
	/** each shape after the one it is inside, the shapes inside one parent bottom to top */
	shapes: Schema.Array(Shape),
	mark: Schema.Int,
	/** true when the reader holds this count already: no shapes are sent, and what it holds stands */
	same: Schema.optionalKey(Schema.Boolean),
})
export type WhiteboardRead = typeof WhiteboardRead.Type

const Row = Schema.Struct({
	id: Schema.String,
	parent: Schema.NullOr(Schema.String),
	place: Schema.Int,
	shape: Schema.String,
})

/** Where a shape sits, without what it is: all a step reads of the shapes it leaves alone. */
const Placed = Row.mapFields(({ shape: _, ...fields }) => fields)

const parseShape = Schema.decodeUnknownSync(Schema.fromJsonString(Shape))
const bytes = new TextEncoder()

/** The board itself, as the key of what sits straight on it. */
const TOP = ""

/**
 * A whiteboard's shapes while a step is worked out: where each sits, and what the ones the
 * step touches are. A shape the step leaves alone is never read: a board of long pen strokes
 * costs a step no more than the strokes it changes.
 */
interface Held {
	/** the parent of every shape here (null: the board itself) */
	readonly parents: Map<string, string | null>
	/** ids inside each parent (TOP: the board itself), bottom to top */
	readonly inside: Map<string, Array<string>>
	/** the shapes this step made or changed, as they are to be written */
	readonly written: Map<string, Shape>
	/** a shape as it is kept, read when a step first needs it */
	readonly kept: (id: string) => Shape
}

const within = (held: Held, parent: string | null): Array<string> => {
	const key = parent ?? TOP
	const found = held.inside.get(key)
	if (found !== undefined) {
		return found
	}
	const made: Array<string> = []
	held.inside.set(key, made)
	return made
}

/** A shape and everything inside it, however deep. */
const withInside = (held: Held, id: string): ReadonlyArray<string> => [
	id,
	...(held.inside.get(id) ?? []).flatMap((each) => withInside(held, each)),
]

/** A shape as the step has it so far. */
const shapeOf = (held: Held, id: string): Shape => held.written.get(id) ?? held.kept(id)

/** Whether a name is one an id or a kind may be. */
const named = (value: unknown): value is string =>
	typeof value === "string" && value.length >= 1 && value.length <= NAME_LENGTH

/** Refuses a shape too long to keep. */
const fits = (id: string, shape: Shape): string => {
	const written = JSON.stringify(shape)
	if (bytes.encode(written).length > SHAPE_BYTES) {
		throw refusal(
			"BadInput",
			`The shape ${id} is too large to keep: a shape holds at most ${SHAPE_BYTES / 1024} KB.`,
		)
	}
	return written
}

const apply = (held: Held, change: WhiteboardChange): void => {
	switch (change._tag) {
		case "Create": {
			for (const shape of change.shapes) {
				const id = shape["id"]
				if (!named(id) || !named(shape["kind"])) {
					throw refusal(
						"BadInput",
						`A shape has an id and a kind, each 1 to ${NAME_LENGTH} characters long.`,
					)
				}
				const parent = shape["parent"] ?? null
				if (parent !== null && typeof parent !== "string") {
					throw refusal("BadInput", `The shape ${id} names its parent by id, or null.`)
				}
				if (held.parents.has(id)) {
					throw refusal("IdTaken", `There is a shape ${id} on this whiteboard already.`)
				}
				if (parent !== null && !held.parents.has(parent)) {
					throw refusal("NotFound", `The shape ${id} goes inside ${parent}, which is not here.`)
				}
				if (held.parents.size >= SHAPES) {
					throw refusal("TooMany", `A whiteboard holds at most ${SHAPES} shapes.`)
				}
				held.parents.set(id, parent)
				held.written.set(id, { ...shape, parent })
				within(held, parent).push(id)
			}
			return
		}
		case "Patch": {
			for (const { id, patch } of change.patches) {
				if (!held.parents.has(id)) {
					throw refusal("NotFound", `There is no shape ${id} on this whiteboard.`)
				}
				if ("id" in patch || "kind" in patch || "parent" in patch) {
					throw refusal(
						"BadInput",
						"A shape's id and kind are never changed, and Reparent moves it into another.",
					)
				}
				// a field given as null is taken off the shape; the rest of the shape stays as it is
				held.written.set(
					id,
					Object.fromEntries([
						...Object.entries(shapeOf(held, id)).filter(([field]) => !(field in patch)),
						...Object.entries(patch).filter(([, value]) => value !== null),
					]),
				)
			}
			return
		}
		case "Remove": {
			// one already gone is left out: someone else may have removed it first
			for (const id of change.ids) {
				const parent = held.parents.get(id)
				if (parent !== undefined) {
					const home = within(held, parent)
					home.splice(home.indexOf(id), 1)
					for (const each of withInside(held, id)) {
						held.parents.delete(each)
						held.written.delete(each)
						held.inside.delete(each)
					}
				}
			}
			return
		}
		case "Reparent": {
			if (change.parent !== null && !held.parents.has(change.parent)) {
				throw refusal("NotFound", `There is no shape ${change.parent} to move into.`)
			}
			for (const id of change.ids) {
				const parent = held.parents.get(id)
				if (parent === undefined) {
					throw refusal("NotFound", `There is no shape ${id} on this whiteboard.`)
				}
				if (change.parent !== null && withInside(held, id).includes(change.parent)) {
					throw refusal("BadInput", `The shape ${id} cannot go inside itself.`)
				}
				const from = within(held, parent)
				from.splice(from.indexOf(id), 1)
				const into = within(held, change.parent)
				const at = change.before === null ? -1 : into.indexOf(change.before)
				if (change.before !== null && at < 0) {
					throw refusal("NotFound", `There is no shape ${change.before} there to go under.`)
				}
				into.splice(at < 0 ? into.length : at, 0, id)
				held.parents.set(id, change.parent)
				// the shape says where it is too
				if (parent !== change.parent) {
					held.written.set(id, { ...shapeOf(held, id), parent: change.parent })
				}
			}
		}
	}
}

export const makeWhiteboards = (sql: Sql, records: Records, docs: Docs) => {
	const file = (id: string) => {
		const found = docs.get(id)
		if (found === undefined) {
			throw refusal("NotFound")
		}
		if (found.kind !== "whiteboard") {
			throw refusal("NotAllowedHere", "Only a whiteboard has shapes.")
		}
		return found
	}
	const placed = (id: string) =>
		rows(
			sql,
			Placed,
			"SELECT id, parent, place FROM whiteboard_shapes WHERE doc = ? ORDER BY place",
			id,
		)
	const whiteboards = {
		/**
		 * A whiteboard's shapes in paint order, and the count of its steps. A reader that says
		 * the count it holds is sent no shapes when that is still the count.
		 */
		read: (id: string, since?: number): WhiteboardRead => {
			const found = file(id)
			if (since === found.canvas) {
				return { shapes: [], mark: found.canvas, same: true }
			}
			const shapes = new Map<string, Shape>()
			const inside = new Map<string, Array<string>>()
			for (const row of rows(
				sql,
				Row,
				"SELECT id, parent, place, shape FROM whiteboard_shapes WHERE doc = ? ORDER BY place",
				id,
			)) {
				shapes.set(row.id, parseShape(row.shape))
				inside.set(row.parent ?? TOP, [...(inside.get(row.parent ?? TOP) ?? []), row.id])
			}
			const under = (parent: string): ReadonlyArray<Shape> =>
				(inside.get(parent) ?? []).flatMap((each): ReadonlyArray<Shape> => {
					const shape = shapes.get(each)
					return shape === undefined ? [] : [shape, ...under(each)]
				})
			return { shapes: under(TOP), mark: found.canvas }
		},

		/** The ids of a shape and of everything inside it, however deep; none when it is not there. */
		inside: (id: string, shape: string): ReadonlyArray<string> => {
			file(id)
			const under = new Map<string, Array<string>>()
			const here = new Set<string>()
			for (const row of placed(id)) {
				here.add(row.id)
				under.set(row.parent ?? TOP, [...(under.get(row.parent ?? TOP) ?? []), row.id])
			}
			const all = (each: string): ReadonlyArray<string> => [
				each,
				...(under.get(each) ?? []).flatMap(all),
			]
			return here.has(shape) ? all(shape) : []
		},

		/** One shape of a whiteboard as it is kept, if it is there. */
		shape: (id: string, shape: string): Shape | undefined => {
			file(id)
			const kept = rows(
				sql,
				Schema.Struct({ shape: Schema.String }),
				"SELECT shape FROM whiteboard_shapes WHERE doc = ? AND id = ?",
				id,
				shape,
			)[0]
			return kept === undefined ? undefined : parseShape(kept.shape)
		},

		/**
		 * Changes a whiteboard's shapes: every change of the call, in order, or none of them.
		 * Sent again with the same key it does nothing. Answers the count of its steps after.
		 */
		change: (
			id: string,
			changes: ReadonlyArray<WhiteboardChange>,
			actor: Actor,
			key: string,
		): { readonly mark: number } =>
			sql.atomically(() => {
				const found = file(id)
				if (records.ran(key) !== undefined || changes.length === 0) {
					return { mark: file(id).canvas }
				}
				if (found.archived || found.hidden) {
					throw refusal("Archived")
				}
				docType(sql).mayChange?.({ id }, actor, "body")
				const before = new Map(placed(id).map((row) => [row.id, row]))
				const held: Held = {
					parents: new Map(),
					inside: new Map(),
					written: new Map(),
					kept: (shape) =>
						parseShape(
							rows(
								sql,
								Schema.Struct({ shape: Schema.String }),
								"SELECT shape FROM whiteboard_shapes WHERE doc = ? AND id = ?",
								id,
								shape,
							)[0]?.shape ?? "{}",
						),
				}
				for (const row of before.values()) {
					held.parents.set(row.id, row.parent)
					within(held, row.parent).push(row.id)
				}
				for (const change of changes) {
					apply(held, change)
				}
				// only what differs is written: a step of many small patches touches few rows
				for (const gone of before.keys()) {
					if (!held.parents.has(gone)) {
						sql.run("DELETE FROM whiteboard_shapes WHERE doc = ? AND id = ?", id, gone)
					}
				}
				for (const [parent, ids] of held.inside) {
					const home = parent === TOP ? null : parent
					ids.forEach((each, place) => {
						const shape = held.written.get(each)
						const was = before.get(each)
						if (shape !== undefined) {
							sql.run(
								`INSERT INTO whiteboard_shapes (doc, id, parent, place, shape) VALUES (?, ?, ?, ?, ?)
								ON CONFLICT (doc, id) DO UPDATE SET parent = excluded.parent, place = excluded.place, shape = excluded.shape`,
								id,
								each,
								home,
								place,
								fits(each, shape),
							)
						} else if (was !== undefined && (was.place !== place || was.parent !== home)) {
							sql.run(
								"UPDATE whiteboard_shapes SET parent = ?, place = ? WHERE doc = ? AND id = ?",
								home,
								place,
								id,
								each,
							)
						}
					})
				}
				const mark = found.canvas + 1
				records.edit("doc", id, "canvas", found.canvas, mark, actor, key)
				return { mark }
			}),
	}
	return whiteboards
}

export type Whiteboards = ReturnType<typeof makeWhiteboards>
