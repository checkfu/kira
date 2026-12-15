import { Schema } from "effect"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import type { Shape, WhiteboardChange } from "./Whiteboards.ts"

/**
 * Changes from a page older than the shapes it changes. A page left open through a deploy leaves
 * out a shape it can't read and every field it doesn't know, so what it sends can take those away
 * without meaning to: when it takes a group apart, draws again what it removed, or moves an end of
 * an arrow. Here what it left out is put back into its changes. A page says which shapes it reads;
 * one that says nothing is from before it was asked.
 */

/** What this build's page reads of shapes: one more each time a shape gains a field or a value. */
export const SHAPES_READ = 2

/** What a page reads that doesn't say. */
export const SHAPES_READ_UNSAID = 1

interface Placed {
	readonly id: string
	readonly parent: string | null
}

/** What is asked of the board to put back what a page left out. */
interface Kept {
	/** every shape there, and what it is inside, bottom to top */
	readonly placed: ReadonlyArray<Placed>
	/** a shape as it is there */
	readonly shape: (id: string) => Shape | undefined
	/** what the newest kept step that removed this shape took off, the shape holding others first */
	readonly removedWith: (id: string) => ReadonlyArray<Shape>
}

const isRecord = Schema.is(Schema.Record(Schema.String, Schema.Json))

/** An arrow's end with its place on the shape, when the page left that out and it is on the same shape. */
const withPlace = (end: Schema.Json, was: Schema.Json | undefined): Schema.Json =>
	isRecord(end) && was !== undefined && isRecord(was) && end["shape"] === was["shape"]
		? {
				...("fixed" in was && { fixed: was["fixed"] }),
				...("mode" in was && { mode: was["mode"] }),
				...end,
			}
		: end

const patched = (kept: Kept, id: string, patch: Shape): Shape => {
	const ends = ["from", "to"].filter((field) => field in patch)
	const was = ends.length === 0 ? undefined : kept.shape(id)
	return was === undefined
		? patch
		: {
				...patch,
				...Object.fromEntries(
					ends.map((field) => [field, withPlace(patch[field] ?? null, was[field])]),
				),
			}
}

/** Shapes drawn again with the fields they had, and with those inside them that the page left out. */
const drawnAgain = (
	kept: Kept,
	shapes: ReadonlyArray<Shape>,
	here: ReadonlySet<string>,
): ReadonlyArray<Shape> => {
	const named = new Set(shapes.map((shape) => shape["id"]))
	const again = shapes.map((shape) => {
		const id = shape["id"]
		const removed = typeof id === "string" && !here.has(id) ? kept.removedWith(id) : []
		return { shape, removed, was: removed.find((each) => each["id"] === id) }
	})
	const back = new Map<Schema.Json | undefined, Shape>()
	const holding = new Set(again.flatMap(({ was }) => (was === undefined ? [] : [was["id"]])))
	for (const each of again.flatMap(({ removed }) => removed)) {
		const id = each["id"]
		if (typeof id === "string" && !named.has(id) && !here.has(id) && holding.has(each["parent"])) {
			back.set(id, each)
			holding.add(id)
		}
	}
	return [...again.map(({ shape, was }) => ({ ...was, ...shape })), ...back.values()]
}

/** An older page's changes, with what it could not read kept. */
export const keepUnread = (
	kept: Kept,
	changes: ReadonlyArray<WhiteboardChange>,
): ReadonlyArray<WhiteboardChange> => {
	const here = new Set(kept.placed.map((row) => row.id))
	/** where each shape moved by this call went */
	const moved = new Map<string, string | null>()
	return changes.flatMap((change): ReadonlyArray<WhiteboardChange> => {
		switch (change._tag) {
			case "Create":
				return [{ ...change, shapes: drawnAgain(kept, change.shapes, here) }]
			case "Patch":
				return [
					{
						...change,
						patches: change.patches.map(({ id, patch }) => ({
							id,
							patch: patched(kept, id, patch),
						})),
					},
				]
			case "Reparent":
				for (const id of change.ids) {
					moved.set(id, change.parent)
				}
				return [change]
			case "Remove": {
				// taken apart, not deleted: what was inside was moved out first, so the rest goes there too
				const out = change.ids.flatMap((id) => {
					const inside = kept.placed.filter((row) => row.parent === id)
					const left = inside.find((row) => moved.has(row.id) && moved.get(row.id) !== id)
					const rest = inside.filter((row) => !moved.has(row.id)).map((row) => row.id)
					return left === undefined || rest.length === 0
						? []
						: [
								{
									_tag: "Reparent" as const,
									ids: rest,
									parent: moved.get(left.id) ?? null,
									before: null,
								},
							]
				})
				return [...out, change]
			}
		}
	})
}

const Removed = Schema.fromJsonString(
	Schema.Array(Schema.Struct({ did: Schema.String, shape: Schema.optionalKey(Schema.String) })),
)
const parseRemoved = Schema.decodeUnknownSync(Removed)
const parseShape = Schema.decodeUnknownSync(
	Schema.fromJsonString(Schema.Record(Schema.String, Schema.Json)),
)

/** The shapes taken off with this one by the newest kept step that removed it; none when none did. */
export const removedWith = (sql: Sql, doc: string, id: string): ReadonlyArray<Shape> => {
	for (const { was } of rows(
		sql,
		Schema.Struct({ was: Schema.String }),
		"SELECT was FROM whiteboard_steps WHERE doc = ?1 AND was IS NOT NULL AND instr(touched, ?2) > 0 ORDER BY mark DESC",
		doc,
		JSON.stringify(id),
	)) {
		const shapes = parseRemoved(was).flatMap((each) =>
			each.did === "removed" && each.shape !== undefined ? [parseShape(each.shape)] : [],
		)
		if (shapes.some((shape) => shape["id"] === id)) {
			return shapes
		}
	}
	return []
}
