import { Schema } from "effect"
import { wordsFromOutside } from "./CopiedWords.ts"
import { personOnly } from "./People.ts"
import { refusal } from "./Refused.ts"
import { any, Flag, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import { Id } from "./Values.ts"
import type { Actor } from "./Values.ts"
import { Shape } from "./Whiteboards.ts"

/**
 * The whiteboard library: shapes a person put aside to use again, one library for the workspace,
 * on every whiteboard. An item is a copy: what is later done to the shapes it was made of, or to
 * what is made of it, changes neither. One taken out can be put back.
 */

/** The most one item holds, in bytes of its shapes' JSON: the library is read whole. */
export const ITEM_BYTES = 128 * 1024

/** The most items the library holds. */
export const ITEMS = 200

export const ItemName = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(80))

export const WhiteboardItem = Schema.Struct({
	id: Id,
	name: Schema.String,
	/** its shapes as a whiteboard keeps them, each after the one it is inside */
	shapes: Schema.Array(Shape),
	createdBy: Schema.String,
	createdAt: Schema.Int,
})
export type WhiteboardItem = typeof WhiteboardItem.Type

/** An item as it is added. */
export const NewWhiteboardItem = Schema.Struct({
	id: Id,
	name: ItemName,
	shapes: Schema.Array(Shape),
})
export type NewWhiteboardItem = typeof NewWhiteboardItem.Type

const Row = Schema.Struct({
	...WhiteboardItem.fields,
	shapes: Schema.fromJsonString(Schema.Array(Shape)),
})
const Count = Schema.Struct({ count: Schema.Int })
const bytes = new TextEncoder()

/** `told`: the library changed, which no line of history says, so the open pages are to read again. */
export const makeWhiteboardItems = (sql: Sql, told: () => void) => {
	/** Refused when the library is full. */
	const room = (): void => {
		const count =
			rows(sql, Count, "SELECT COUNT(*) AS count FROM whiteboard_items WHERE archived = 0")[0]
				?.count ?? 0
		if (count >= ITEMS) {
			throw refusal("TooMany", `The library holds at most ${ITEMS} items: take one out first.`)
		}
	}
	return {
		/** Every item in the library, the newest first. */
		list: (): ReadonlyArray<WhiteboardItem> =>
			rows(
				sql,
				Row,
				`SELECT id, name, shapes, created_by AS createdBy, created_at AS createdAt
				FROM whiteboard_items WHERE archived = 0 ORDER BY created_at DESC, rowid DESC`,
			),

		/** One item in the library. */
		get: (id: string): WhiteboardItem => {
			const found = rows(
				sql,
				Row,
				`SELECT id, name, shapes, created_by AS createdBy, created_at AS createdAt
				FROM whiteboard_items WHERE id = ? AND archived = 0`,
				id,
			)[0]
			if (found === undefined) {
				throw refusal("NotFound", "There is no such item in the library.")
			}
			return found
		},

		/** Whether an item was made of a whiteboard with something from outside drawn on it. */
		outside: ({ shapes }: WhiteboardItem): boolean =>
			[
				...new Set(
					shapes.flatMap(({ copiedFrom }) => (typeof copiedFrom === "string" ? [copiedFrom] : [])),
				),
			].some((board) => wordsFromOutside(sql, "doc", board, ["canvas"]).length > 0),

		/** Adds an item. Sent again with the same id it does nothing. */
		add: (item: NewWhiteboardItem, actor: Actor): void => {
			personOnly("LibraryItem", actor)
			if (any(sql, "SELECT 1 FROM whiteboard_items WHERE id = ?", item.id)) {
				return
			}
			if (item.shapes.length === 0) {
				throw refusal("BadInput", "There is nothing in that item.")
			}
			// a picture's bytes belong to the whiteboard it is on, and go with it
			if (item.shapes.some((shape) => shape["kind"] === "image")) {
				throw refusal("BadInput", "A picture can't go in the library.")
			}
			const shapes = JSON.stringify(item.shapes)
			if (bytes.encode(shapes).length > ITEM_BYTES) {
				throw refusal(
					"BadInput",
					`That is too large for the library: an item holds at most ${ITEM_BYTES / 1024} KB.`,
				)
			}
			room()
			sql.run(
				"INSERT INTO whiteboard_items (id, name, shapes, created_by, created_at) VALUES (?, ?, ?, ?, ?)",
				item.id,
				item.name,
				shapes,
				actor.by,
				actor.at,
			)
			told()
		},

		/** Gives an item another name. */
		rename: (id: string, name: string, actor: Actor): void => {
			personOnly("LibraryItem", actor)
			if (!any(sql, "SELECT 1 FROM whiteboard_items WHERE id = ? AND archived = 0", id)) {
				throw refusal("NotFound", "There is no such item in the library.")
			}
			sql.run("UPDATE whiteboard_items SET name = ? WHERE id = ?", name, id)
			told()
		},

		/** Takes an item out of the library, or puts it back. */
		archive: (id: string, archived: boolean, actor: Actor): void => {
			personOnly("LibraryItem", actor)
			const found = rows(
				sql,
				Schema.Struct({ archived: Flag }),
				"SELECT archived FROM whiteboard_items WHERE id = ?",
				id,
			)[0]
			if (found === undefined) {
				throw refusal("NotFound", "There is no such item in the library.")
			}
			if ((found.archived === 1) === archived) {
				return
			}
			if (!archived) {
				room()
			}
			sql.run("UPDATE whiteboard_items SET archived = ? WHERE id = ?", archived ? 1 : 0, id)
			told()
		},
	}
}
