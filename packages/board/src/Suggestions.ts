import { Schema } from "effect"
import type { AsRead, Edit, Edits } from "./Body.ts"
import type { Docs } from "./Docs.ts"
import { personOnly } from "./People.ts"
import type { RecordType, Records } from "./Records.ts"
import { refusal } from "./Refused.ts"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import { ownWork } from "./Values.ts"
import type { Actor } from "./Values.ts"

// A suggestion is a batch of block edits held instead of applied: a bot says what it would
// change in a doc, and a person takes each change or leaves it. Each change is a hunk: one
// block rewritten, removed, or new blocks put under one. Suggesting changes nothing in the
// doc. Accepting a hunk is the person's own edit of the doc as it is then, so it is a line of
// the doc's history like any other and the words are the person's.

/** The most hunks one suggestion holds. */
export const HUNKS_LIMIT = 60

const HunkAction = Schema.Literals(["replace", "insert", "delete"])
const HunkState = Schema.Literals(["open", "accepted", "rejected"])
const SuggestionState = Schema.Literals(["open", "settled", "withdrawn"])

/** One change a suggestion proposes, to one block. */
export const Hunk = Schema.Struct({
	/** its place in the suggestion, from 0 */
	i: Schema.Int,
	action: HunkAction,
	/** the block it changes; for an insert, the block it goes under, null for the top */
	block: Schema.NullOr(Schema.String),
	/** the block's markdown when this was suggested, as the doc's blocks gave it; null for an insert */
	was: Schema.NullOr(Schema.String),
	/** what the block becomes, or the new blocks; null for a delete */
	markdown: Schema.NullOr(Schema.String),
	state: HunkState,
	decidedBy: Schema.NullOr(Schema.String),
	decidedAt: Schema.NullOr(Schema.Int),
})
export type Hunk = typeof Hunk.Type

export const Suggestion = Schema.Struct({
	id: Schema.String,
	doc: Schema.String,
	/** who made it: a bot's id, or a person */
	by: Schema.String,
	/** the person a bot made it for; null when a person made it */
	author: Schema.NullOr(Schema.String),
	summary: Schema.String,
	state: SuggestionState,
	createdAt: Schema.Int,
	hunks: Schema.Array(Hunk),
})
export type Suggestion = typeof Suggestion.Type

/** A change to suggest: an edit by block, without a move. */
export type Proposed = Exclude<Edit, { readonly _tag: "Move" }>

const Markdown = Schema.String.check(Schema.isMaxLength(100_000))
/** A change to suggest, as a caller sends it. */
export const ProposedEdit = Schema.Union([
	Schema.TaggedStruct("Replace", {
		block: Schema.String,
		markdown: Markdown,
		was: Schema.optional(Markdown),
	}),
	Schema.TaggedStruct("Insert", { markdown: Markdown, after: Schema.NullOr(Schema.String) }),
	Schema.TaggedStruct("Delete", { block: Schema.String, was: Schema.optional(Markdown) }),
])

interface NewSuggestion {
	readonly id: string
	readonly doc: string
	readonly summary: string
	readonly edits: ReadonlyArray<Proposed>
}

const SuggestionRow = Schema.Struct({
	id: Schema.String,
	doc: Schema.String,
	by: Schema.String,
	author: Schema.NullOr(Schema.String),
	summary: Schema.String,
	state: SuggestionState,
	createdAt: Schema.Int,
})
const HunkRow = Schema.Struct({ suggestion: Schema.String, ...Hunk.fields })
const SELECT =
	"SELECT id, doc, by, author, summary, state, created_at AS createdAt FROM suggestions"
const HUNKS = `SELECT suggestion, i, action, block, was, markdown, state, decided_by AS decidedBy,
	decided_at AS decidedAt FROM suggestion_hunks`

/** A hunk as the edit that makes it. `guarded` keeps the block's words then as what it must still read. */
const editOf = (hunk: Hunk, guarded: boolean): Edit => {
	const was = guarded && hunk.was !== null ? { was: hunk.was } : {}
	return hunk.action === "insert"
		? { _tag: "Insert", markdown: hunk.markdown ?? "", after: hunk.block }
		: hunk.action === "delete"
			? { _tag: "Delete", block: hunk.block ?? "", ...was }
			: { _tag: "Replace", block: hunk.block ?? "", markdown: hunk.markdown ?? "", ...was }
}

/** An open hunk of an open suggestion, or the refusal that says why it is not one. */
const openHunk = (suggestion: Suggestion, i: number): Hunk => {
	const hunk = suggestion.hunks[i]
	if (hunk === undefined) {
		throw refusal("NotFound", `That suggestion has no hunk ${i + 1}.`)
	}
	if (suggestion.state === "withdrawn") {
		throw refusal("NotAllowedHere", "This suggestion was withdrawn.")
	}
	if (hunk.state !== "open") {
		throw refusal("NotAllowedHere", `This hunk was already ${hunk.state}: a hunk is decided once.`)
	}
	return hunk
}

/**
 * A suggestion in history: a record of its own, as a message is. Only its making is a line
 * (who suggested what, for which doc); it has no field a caller changes.
 */
export const suggestionType = (sql: Sql): RecordType => ({
	name: "suggestion",
	table: "suggestions",
	fields: {},
	// undoing its making withdraws it, and undoing that opens what was not yet decided
	follow: (record, field, to) => {
		if (field === "archived") {
			sql.run(
				`UPDATE suggestions SET state = CASE
					WHEN ?2 = 1 THEN CASE state WHEN 'open' THEN 'withdrawn' ELSE state END
					WHEN state = 'withdrawn' THEN 'open' ELSE state END
				WHERE id = ?1`,
				String(record["id"]),
				to === true ? 1 : 0,
			)
		}
	},
	// its maker takes it back, or a person does for them
	mayChange: (record, actor) => {
		if (
			actor.kind !== "person" &&
			!ownWork(
				{
					by: String(record["by"]),
					for: typeof record["author"] === "string" ? record["author"] : null,
				},
				actor,
			)
		) {
			throw refusal("NotYours", "Only a person, or whoever made the suggestion, takes it back.")
		}
	},
	// a purged doc takes its suggestions' lines with it
	belongingTo: (typeName, id) =>
		typeName === "doc"
			? rows(
					sql,
					Schema.Struct({ id: Schema.String }),
					"SELECT id FROM suggestions WHERE doc = ?",
					id,
				).map((row) => row.id)
			: [],
})

export const makeSuggestions = (
	sql: Sql,
	docs: Docs,
	records: Records,
	/** Tells the inbox whether something of a suggestion waits to be decided. */
	stands: (id: string, waits: boolean) => void = () => undefined,
) => {
	const withHunks = (found: ReadonlyArray<typeof SuggestionRow.Type>): ReadonlyArray<Suggestion> =>
		found.map((row) => ({
			...row,
			hunks: rows(sql, HunkRow, `${HUNKS} WHERE suggestion = ? ORDER BY i`, row.id).map(
				({ suggestion: _, ...hunk }) => hunk,
			),
		}))
	const get = (id: string): Suggestion | undefined =>
		withHunks(rows(sql, SuggestionRow, `${SELECT} WHERE id = ?`, id))[0]
	const existing = (id: string): Suggestion => {
		const found = get(id)
		if (found === undefined) {
			throw refusal("NotFound", "There is no suggestion like that.")
		}
		return found
	}
	const decide = (
		suggestion: Suggestion,
		i: number,
		state: "accepted" | "rejected",
		actor: Pick<Actor, "by" | "at">,
	) => {
		sql.run(
			"UPDATE suggestion_hunks SET state = ?, decided_by = ?, decided_at = ? WHERE suggestion = ? AND i = ?",
			state,
			actor.by,
			actor.at,
			suggestion.id,
			i,
		)
		// settled once every hunk is decided
		sql.run(
			`UPDATE suggestions SET state = 'settled' WHERE id = ?1 AND NOT EXISTS
				(SELECT 1 FROM suggestion_hunks WHERE suggestion = ?1 AND state = 'open')`,
			suggestion.id,
		)
		const now = existing(suggestion.id)
		if (now.state !== "open") {
			stands(suggestion.id, false)
		}
		return now
	}

	return {
		get,

		/** A doc's suggestions, the oldest first. */
		forDoc: (doc: string): ReadonlyArray<Suggestion> =>
			withHunks(rows(sql, SuggestionRow, `${SELECT} WHERE doc = ? ORDER BY created_at, id`, doc)),

		/**
		 * Holds a batch of changes to a doc for a person to decide. Each is checked against
		 * the doc as it is now, on its own, and must change something; the doc is not changed.
		 * Sent again with the same id by the same maker, it answers the one there is.
		 */
		suggest: (given: NewSuggestion, actor: Actor, asRead?: AsRead): Suggestion =>
			sql.atomically(() => {
				const before = get(given.id)
				if (before !== undefined) {
					if (ownWork({ by: before.by, for: before.author }, actor) && before.doc === given.doc) {
						return before
					}
					throw refusal("IdTaken")
				}
				const doc = docs.get(given.doc)
				if (doc === undefined) {
					throw refusal("NotFound", "There is no doc like that to suggest a change to.")
				}
				if (doc.archived) {
					throw refusal("Archived")
				}
				if (given.edits.length === 0) {
					throw refusal("BadInput", "A suggestion needs at least one change.")
				}
				if (given.edits.length > HUNKS_LIMIT) {
					throw refusal(
						"TooMany",
						`A suggestion holds ${HUNKS_LIMIT} changes at most; this has ${given.edits.length}. Send it as several.`,
					)
				}
				const blocks = new Map(docs.blocks(doc.id).map((item) => [item.id, item.content]))
				const removing = given.edits.flatMap((edit, i) =>
					edit._tag === "Delete" ? [{ block: edit.block, i }] : [],
				)
				const hunks = given.edits.map((edit, i) => {
					const tried: Edits = docs.tryEdits(doc.id, [edit], asRead)
					const which = `Change ${i + 1} of ${given.edits.length}`
					// each change is accepted on its own, in any order: one placed after a block another
					// removes would have nowhere to go once that removal is taken
					const gone =
						edit._tag === "Insert"
							? removing.find((removal) => removal.block === edit.after)
							: undefined
					if (gone !== undefined) {
						throw refusal(
							"BadInput",
							`${which} adds after block ${gone.block}, which change ${gone.i + 1} removes. Replace that block with the new words instead, or add them after another block. Nothing was suggested.`,
						)
					}
					if (tried.refused !== undefined) {
						const block = tried.refused.block ?? ""
						throw tried.refused.tag === "NotFound"
							? refusal(
									"NotFound",
									`${which}: there is no block ${block} in this doc. Nothing was suggested.`,
								)
							: tried.refused.tag === "Changed"
								? refusal(
										"Changed",
										`${which}: block ${block} no longer reads as \`was\` says. Nothing was suggested: read the doc again.`,
									)
								: refusal(
										"BadInput",
										`${which} needs words; to remove a block, delete it. Nothing was suggested.`,
									)
					}
					if (tried.ops.length === 0) {
						throw refusal(
							"BadInput",
							`${which} changes nothing: the block already reads so. Nothing was suggested.`,
						)
					}
					return edit._tag === "Insert"
						? { i, action: "insert", block: edit.after, was: null, markdown: edit.markdown }
						: edit._tag === "Delete"
							? {
									i,
									action: "delete",
									block: edit.block,
									was: blocks.get(edit.block) ?? "",
									markdown: null,
								}
							: {
									i,
									action: "replace",
									block: edit.block,
									was: blocks.get(edit.block) ?? "",
									markdown: edit.markdown,
								}
				})
				sql.run(
					"INSERT INTO suggestions (id, doc, by, author, summary, state, created_at) VALUES (?, ?, ?, ?, ?, 'open', ?)",
					given.id,
					doc.id,
					actor.by,
					actor.kind === "person" ? null : actor.for,
					given.summary,
					actor.at,
				)
				for (const hunk of hunks) {
					sql.run(
						"INSERT INTO suggestion_hunks (suggestion, i, action, block, was, markdown, state) VALUES (?, ?, ?, ?, ?, ?, 'open')",
						given.id,
						hunk.i,
						hunk.action,
						hunk.block,
						hunk.was,
						hunk.markdown,
					)
				}
				// its making is a line of history: the doc's followers, and the person a bot made it
				// for, hear of it
				records.created(
					"suggestion",
					given.id,
					{ doc: doc.id, summary: given.summary, hunks: hunks.length },
					actor,
					`suggestion:${given.id}`,
				)
				return existing(given.id)
			}),

		/**
		 * A person takes one hunk: it is applied to the doc as it is now, as that person's
		 * edit. A block that no longer reads as it did when suggested is refused as Changed
		 * unless forced; one that is gone can only be rejected. Accepting it again does nothing.
		 */
		accept: (id: string, i: number, force: boolean, actor: Actor, key: string): Suggestion =>
			sql.atomically(() => {
				personOnly("AcceptHunk", actor)
				const suggestion = existing(id)
				const decided = suggestion.hunks[i]
				if (decided?.state === "accepted" && decided.decidedBy === actor.by) {
					return suggestion
				}
				const hunk = openHunk(suggestion, i)
				docs.editBlocks(suggestion.doc, [editOf(hunk, !force)], actor, key)
				const decidedNow = decide(suggestion, i, "accepted", actor)
				sql.run(
					"UPDATE suggestion_hunks SET decided_change = ? WHERE suggestion = ? AND i = ?",
					records.lastLine(),
					id,
					i,
				)
				return decidedNow
			}),

		/**
		 * A line of a doc's history was undone, or an undo of it undone again: a hunk whose accept
		 * wrote the line it goes back to is open while that line is undone, and accepted, by whoever
		 * accepted it then, while it stands. A withdrawn suggestion keeps what was accepted of it.
		 */
		undone: (seq: number): void => {
			const [chain] = rows(
				sql,
				Schema.Struct({ first: Schema.NullOr(Schema.Int), undos: Schema.Int }),
				`WITH RECURSIVE down(seq, undoes) AS (
					SELECT seq, undoes FROM changes WHERE seq = ?1
					UNION ALL SELECT c.seq, c.undoes FROM changes AS c JOIN down ON c.seq = down.undoes
				),
				up(seq, n) AS (
					SELECT seq, 0 FROM down WHERE undoes IS NULL
					UNION ALL SELECT c.seq, up.n + 1 FROM changes AS c JOIN up ON c.undoes = up.seq
				)
				SELECT (SELECT seq FROM down WHERE undoes IS NULL) AS first, COALESCE(MAX(n), 0) AS undos FROM up`,
				seq,
			)
			if (chain === undefined || chain.first === null) {
				return
			}
			const hunks = rows(
				sql,
				Schema.Struct({
					suggestion: Schema.String,
					i: Schema.Int,
					by: Schema.String,
					at: Schema.Int,
				}),
				`SELECT hunk.suggestion, hunk.i, line.by, line.at FROM suggestion_hunks AS hunk
				JOIN suggestions ON suggestions.id = hunk.suggestion
				JOIN changes AS line ON line.seq = hunk.decided_change
				WHERE hunk.decided_change = ? AND suggestions.state != 'withdrawn'`,
				chain.first,
			)
			const undoneNow = chain.undos % 2 === 1
			for (const hunk of hunks) {
				if (undoneNow) {
					sql.run(
						"UPDATE suggestion_hunks SET state = 'open', decided_by = NULL, decided_at = NULL WHERE suggestion = ? AND i = ?",
						hunk.suggestion,
						hunk.i,
					)
					sql.run("UPDATE suggestions SET state = 'open' WHERE id = ?", hunk.suggestion)
					stands(hunk.suggestion, true)
				} else {
					decide(existing(hunk.suggestion), hunk.i, "accepted", { by: hunk.by, at: hunk.at })
				}
			}
		},

		/** A person, or whoever made the suggestion, turns one hunk down. The doc is not changed. */
		reject: (id: string, i: number, actor: Actor): Suggestion =>
			sql.atomically(() => {
				const suggestion = existing(id)
				if (
					actor.kind !== "person" &&
					!ownWork({ by: suggestion.by, for: suggestion.author }, actor)
				) {
					throw refusal(
						"NotYours",
						"Only a person, or whoever made the suggestion, rejects its changes.",
					)
				}
				const decided = suggestion.hunks[i]
				if (decided?.state === "rejected" && decided.decidedBy === actor.by) {
					return suggestion
				}
				openHunk(suggestion, i)
				return decide(suggestion, i, "rejected", actor)
			}),

		/** Whoever made a suggestion takes back what is still open of it. What was accepted stays. */
		withdraw: (id: string, actor: Actor): Suggestion =>
			sql.atomically(() => {
				const suggestion = existing(id)
				if (!ownWork({ by: suggestion.by, for: suggestion.author }, actor)) {
					throw refusal("NotYours", "Only whoever made a suggestion withdraws it.")
				}
				if (suggestion.state === "settled") {
					throw refusal("NotAllowedHere", "Every change of this suggestion was already decided.")
				}
				sql.run("UPDATE suggestions SET state = 'withdrawn', archived = 1 WHERE id = ?", id)
				stands(id, false)
				return existing(id)
			}),
	}
}
export type Suggestions = ReturnType<typeof makeSuggestions>
