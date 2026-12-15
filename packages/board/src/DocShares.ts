import { Schema } from "effect"
import type { Docs } from "./Docs.ts"
import { emailOf, personOnly } from "./People.ts"
import { refusal } from "./Refused.ts"
import { any, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import type { Actor } from "./Values.ts"

// A link to one design or one whiteboard that anyone who has the address may open, to look and
// nothing else. It is off until a member turns it on, one link for a record, and turned off at
// once when they turn it off or when the record is put away. The link is a secret of 32 random
// bytes, shown once, of which only the SHA-256 digest is kept: whoever reads the database or a
// backup cannot make the address, and a lost link is made again. A bot never turns one on: who may
// see the workspace's work from outside is a person's to say.

/** What may be shared: a design file or a whiteboard. */
export const SHAREABLE = ["design", "whiteboard"] as const
export const Shareable = Schema.Literals(SHAREABLE)
export type Shareable = typeof Shareable.Type

/** Whether a record has a link, and who made it and when. */
export const ShareState = Schema.Struct({
	on: Schema.Boolean,
	by: Schema.NullOr(Schema.String),
	at: Schema.NullOr(Schema.Int),
})
export type ShareState = typeof ShareState.Type

const Row = Schema.Struct({
	doc: Schema.String,
	digest: Schema.String,
	by: Schema.String,
	at: Schema.Int,
})

/** A workspace file's address in a design or a whiteboard: its id is what follows. */
const FILE_ADDRESS = /\/api\/files\/([A-Za-z0-9_-]{1,64})/gu

/** The files a record's text names, by id: the pictures and fonts its link may serve, and no others. */
export const filesNamedIn = (text: string): ReadonlySet<string> =>
	new Set([...text.matchAll(FILE_ADDRESS)].flatMap((match) => match[1] ?? []))

/** A record's text as its link's visitor reads it: each file at the link's own address, never the workspace's. */
export const forVisitor = (text: string, secret: string): string =>
	text.replaceAll(FILE_ADDRESS, (_, id: string) => `/share/${secret}/file/${id}`)

export const makeDocShares = (sql: Sql, docs: Docs) => {
	/** A design or a whiteboard that is there, not put away and not hidden. */
	const shareable = (id: string) => {
		const doc = docs.get(id)
		return doc !== undefined && !doc.archived && !doc.hidden && Schema.is(Shareable)(doc.kind)
			? doc
			: undefined
	}
	return {
		/** Whether a record has a link now. A record put away has none that opens, so it says off. */
		state: (id: string): ShareState => {
			const [row] = rows(sql, Row, "SELECT doc, digest, by, at FROM doc_shares WHERE doc = ?", id)
			return row === undefined || shareable(id) === undefined
				? { on: false, by: null, at: null }
				: { on: true, by: row.by, at: row.at }
		},

		/**
		 * Turns the link on, or makes a new one: the old address stops working. `digest` is the SHA-256 of
		 * the secret the server made, which the person is shown once.
		 */
		turnOn: (id: string, digest: string, actor: Actor): void => {
			personOnly("ShareDoc", actor)
			sql.atomically(() => {
				if (shareable(id) === undefined) {
					throw refusal("NotFound", "Only a design or a whiteboard that is there can be shared.")
				}
				if (!/^[0-9a-f]{64}$/u.test(digest)) {
					throw refusal("BadInput", "That link can't be made.")
				}
				sql.run("DELETE FROM doc_shares WHERE doc = ?", id)
				sql.run(
					"INSERT INTO doc_shares (doc, digest, by, at) VALUES (?, ?, ?, ?)",
					id,
					digest,
					emailOf(actor.by),
					actor.at,
				)
			})
		},

		/** Turns the link off: its address opens nothing from this moment. */
		turnOff: (id: string, actor: Actor): void => {
			personOnly("ShareDoc", actor)
			if (docs.get(id) === undefined) {
				throw refusal("NotFound", "There's no record like that.")
			}
			sql.run("DELETE FROM doc_shares WHERE doc = ?", id)
		},

		/** The record a link's digest opens, while it is on and the record is there; otherwise none. */
		opens: (digest: string): { readonly doc: string; readonly kind: Shareable } | undefined => {
			const [row] = rows(
				sql,
				Row,
				"SELECT doc, digest, by, at FROM doc_shares WHERE digest = ?",
				digest,
			)
			if (row === undefined) {
				return undefined
			}
			const doc = shareable(row.doc)
			return doc !== undefined && Schema.is(Shareable)(doc.kind)
				? { doc: row.doc, kind: doc.kind }
				: undefined
		},

		/** Whether any link is on, for a screen that says so. */
		any: (): boolean => any(sql, "SELECT 1 FROM doc_shares"),
	}
}
export type DocShares = ReturnType<typeof makeDocShares>
