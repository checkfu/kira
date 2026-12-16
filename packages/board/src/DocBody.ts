import { Schema } from "effect"
import { apply, empty, fromMarkdown, keepingNote, settled, toMarkdown } from "./Body.ts"
import type { Applied, Body, Item, Op, Outcome } from "./Body.ts"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"

// Where a doc's Body is kept: its items in doc_items, the ops of its open sitting in doc_ops,
// and its counters in doc_heads. All three are derived from the doc's text, which stays in
// `docs.text` and is rewritten with every edit: a doc with no rows here gets them from its
// text the first time it is edited, and a backup carries none of them.
//
// `seq` counts the doc's edits. An item carries the seq of its last change, so a screen asks
// for what changed since the seq it holds. `began` is the seq the open sitting started after:
// ops and deleted items older than it are gone, so a caller that holds less is told the whole
// body, and an op it sends is answered Changed rather than applied a second time.

const HeadRow = Schema.Struct({
	seq: Schema.Int,
	began: Schema.Int,
	ops: Schema.Int,
	closed: Schema.Literals([0, 1]),
})
export type Head = typeof HeadRow.Type

const ItemRow = Schema.Struct({
	id: Schema.String,
	kind: Schema.String,
	place: Schema.String,
	content: Schema.String,
	deleted: Schema.String,
	gap: Schema.String,
	seq: Schema.Int,
})
/** An item as a screen is told it: with the seq of its last change. */
export type ItemTold = typeof ItemRow.Type

const OpRow = Schema.Struct({
	id: Schema.String,
	item: Schema.String,
	action: Schema.Literals(["add", "set"]),
	slot: Schema.Literals(["place", "content", "deleted", "gap"]),
	before: Schema.NullOr(Schema.String),
	after: Schema.String,
	kind: Schema.NullOr(Schema.String),
	strict: Schema.Literals([0, 1]),
	was: Schema.NullOr(Schema.String),
	seen: Schema.NullOr(Schema.String),
})

/** The most ops one sitting holds: the next edit starts a new line of history. */
export const SITTING_OPS = 500

const headOf = (sql: Sql, doc: string): Head | undefined =>
	rows(sql, HeadRow, "SELECT seq, began, ops, closed FROM doc_heads WHERE doc = ?", doc)[0]

const itemsOf = (sql: Sql, doc: string): ReadonlyArray<ItemTold> =>
	rows(
		sql,
		ItemRow,
		"SELECT item AS id, kind, place, content, deleted, gap, seq FROM doc_items WHERE doc = ?",
		doc,
	)

const logOf = (sql: Sql, doc: string): ReadonlyArray<Applied> =>
	rows(
		sql,
		OpRow,
		`SELECT id, item, action, slot, before, after, kind, strict, was, seen
		FROM doc_ops WHERE doc = ? ORDER BY rowid`,
		doc,
	).map(({ was, kind, strict, seen, ...op }) => ({
		op: {
			...op,
			...(kind === null ? {} : { kind }),
			...(strict === 1 ? { strict: true } : {}),
			...(seen === null ? {} : { seen }),
		},
		was,
	}))

const bodyOf = (sql: Sql, doc: string): Body => ({
	items: new Map(itemsOf(sql, doc).map(({ seq: _, ...item }): [string, Item] => [item.id, item])),
	log: logOf(sql, doc),
})

/** Writes what an edit changed: the items that differ, at `seq`, and the ops it applied. */
const write = (sql: Sql, doc: string, before: Body, after: Body, seq: number) => {
	for (const item of after.items.values()) {
		if (before.items.get(item.id) !== item) {
			sql.run(
				`INSERT INTO doc_items (doc, item, kind, place, content, deleted, gap, seq) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
				ON CONFLICT (doc, item) DO UPDATE SET place = excluded.place, content = excluded.content,
					deleted = excluded.deleted, gap = excluded.gap, seq = excluded.seq`,
				doc,
				item.id,
				item.kind,
				item.place,
				item.content,
				item.deleted,
				item.gap,
				seq,
			)
		}
	}
	for (const { op, was } of after.log.slice(before.log.length)) {
		sql.run(
			`INSERT INTO doc_ops (doc, id, item, action, slot, before, after, kind, strict, was, seen, seq)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			doc,
			op.id,
			op.item,
			op.action,
			op.slot,
			op.before,
			op.after,
			op.kind ?? null,
			op.strict === true ? 1 : 0,
			was,
			op.seen ?? null,
			seq,
		)
	}
}

/** Ids for the ops and items the board makes itself, never one a screen's id can be. */
const boardIds = (seq: number) => {
	let made = 0
	return () => `board:${seq}:${(made += 1)}`
}

/** The doc's counters, with its items made from its text if it has none yet. */
const opened = (sql: Sql, doc: string, text: string): Head => {
	const head = headOf(sql, doc)
	if (head !== undefined) {
		return head
	}
	let body = empty
	for (const op of fromMarkdown(empty, text, boardIds(1))) {
		body = apply(body, op).body
	}
	// made, not edited: the items are written and the ops that made them are not kept
	write(sql, doc, empty, { items: body.items, log: [] }, 1)
	sql.run("INSERT INTO doc_heads (doc, seq, began, ops, closed) VALUES (?, 1, 0, 0, 0)", doc)
	return { seq: 1, began: 0, ops: 0, closed: 0 }
}

/**
 * A sitting ends: its ops and the items it deleted go, and whoever holds a seq from before
 * it is told the whole body next. `closed` makes the next edit begin a new line of history.
 */
const endSitting = (sql: Sql, doc: string, began: number, closed: boolean) => {
	sql.run("DELETE FROM doc_ops WHERE doc = ? AND seq <= ?", doc, began)
	sql.run("DELETE FROM doc_items WHERE doc = ? AND deleted <> '' AND seq <= ?", doc, began)
	sql.run(
		`UPDATE doc_heads SET began = ?2, closed = ?3,
			ops = (SELECT COUNT(*) FROM doc_ops WHERE doc = ?1) WHERE doc = ?1`,
		doc,
		began,
		closed ? 1 : 0,
	)
}

export interface Edited {
	readonly outcomes: ReadonlyArray<Outcome>
	/** how many of the ops changed the body */
	readonly applied: number
	/** the text the body shows after them */
	readonly text: string
	readonly head: Head
}

export const makeDocBody = (sql: Sql) => ({
	/**
	 * Applies ops sent by a caller that held the doc at `since`. An op from a sitting that has
	 * ended (the caller holds less than `began`, and the op is not one of this sitting's) is
	 * answered Changed and not applied: its retry is no longer recognised, and it was written
	 * against a body the caller must read again.
	 */
	apply: (doc: string, text: string, since: number, ops: ReadonlyArray<Op>): Edited => {
		const head = opened(sql, doc, text)
		const before = bodyOf(sql, doc)
		let body = before
		const outcomes = ops.map((op): Outcome => {
			if (since < head.began && !body.log.some((each) => each.op.id === op.id)) {
				return "Changed"
			}
			const had = op.slot === "content" ? body.items.get(op.item)?.content : undefined
			const result = apply(
				body,
				had === undefined ? op : { ...op, after: keepingNote(had, op.after) },
			)
			body = result.body
			return result.outcome
		})
		const applied = outcomes.filter((outcome) => outcome === "applied").length
		if (applied === 0) {
			return { outcomes, applied, text, head }
		}
		const seq = head.seq + 1
		write(sql, doc, before, body, seq)
		sql.run("UPDATE doc_heads SET seq = ?, ops = ops + ? WHERE doc = ?", seq, applied, doc)
		return {
			outcomes,
			applied,
			text: toMarkdown(body),
			head: { ...head, seq, ops: head.ops + applied },
		}
	},

	/** The sitting before the edit at `seq` has ended: only that edit's ops are the open one's. */
	began: (doc: string, seq: number) => endSitting(sql, doc, seq - 1, false),

	/** The next edit begins a new line of history, whoever makes it. */
	close: (doc: string) => {
		const head = headOf(sql, doc)
		if (head !== undefined) {
			endSitting(sql, doc, head.seq, true)
		}
	},

	/**
	 * The doc's text was set whole (a save of the text, an undo, a version brought back): the
	 * items follow it, the blocks that did not change keeping theirs, and the sitting ends.
	 * Nothing to do when the items already say that text, or the doc has none yet. Said, not
	 * written: an edit's own text (an empty line an editor keeps writes as a blank one) follows
	 * every edit here, and is no text set whole. Taken for one, it took the empty line out behind
	 * the editor's back, and the page that made the edit was never told.
	 */
	retext: (doc: string, text: string) => {
		const head = headOf(sql, doc)
		if (head === undefined) {
			return
		}
		const before = bodyOf(sql, doc)
		if (settled(toMarkdown(before)) === settled(text)) {
			return
		}
		const seq = head.seq + 1
		let body = before
		for (const op of fromMarkdown(before, text, boardIds(seq))) {
			body = apply(body, op).body
		}
		write(sql, doc, before, { items: body.items, log: before.log }, seq)
		sql.run("UPDATE doc_heads SET seq = ? WHERE doc = ?", seq, doc)
		endSitting(sql, doc, seq, true)
	},

	head: (doc: string) => headOf(sql, doc),

	/** The doc's body as it stands, its items made from its text if it has none yet. */
	read: (doc: string, text: string): Body => {
		opened(sql, doc, text)
		return bodyOf(sql, doc)
	},

	/** What a caller holding `since` lacks: the items changed after it, or every item shown when its sitting has ended. */
	since: (doc: string, text: string, since: number) => {
		const head = opened(sql, doc, text)
		const whole = since < head.began
		const items = itemsOf(sql, doc).filter((item) =>
			whole ? item.deleted === "" : item.seq > since,
		)
		return { seq: head.seq, whole, items }
	},
})
export type DocBody = ReturnType<typeof makeDocBody>
