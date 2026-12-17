import { Schema } from "effect"
import type { RecordType, Records } from "./Records.ts"
import type { Sql } from "./Sql.ts"
import { rows } from "./Sql.ts"
import type { Actor } from "./Values.ts"

// A workspace's model keys, as history: who set, replaced or took away the key of which
// provider, and when. The keys themselves live on the agent service and kira never holds one,
// so a row here names only the service's credential and who acted last, and no line of it can
// be undone — a value taken away cannot be put back.

/** A model key as its row keeps it: the service's credential, its provider, who acted last. */
const Row = Schema.Struct({
	id: Schema.String,
	provider: Schema.String,
	by: Schema.NullOr(Schema.String),
})

/** The words a line of history names a key's change by, as its field. */
const REPLACED = "replaced" as const
const DROPPED = "removed" as const

export const modelKeyType = (): RecordType => ({
	name: "model_key",
	table: "model_keys",
	// no field is anyone's to change: what a line says happened happened, and nothing of a
	// value could be put back if it didn't. Every change of a row is refused as not a field's.
	fields: {},
})

const rowOf = (sql: Sql, credential: string) =>
	rows(sql, Row, "SELECT id, provider, by FROM model_keys WHERE id = ?", credential)[0]

export const makeModelKeys = (sql: Sql, records: Records) => ({
	/**
	 * The workspace set a key for a provider, or put a new value under one it had saved: one
	 * line of history, whose key makes a send sent twice still say it once.
	 */
	kept: (provider: string, credential: string, by: string, actor: Actor, key: string): void => {
		records.once(key, () => {
			if (rowOf(sql, credential) === undefined) {
				sql.run(
					"INSERT INTO model_keys (id, provider, by, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
					credential,
					provider,
					by,
					actor.at,
					actor.at,
				)
				records.created("model_key", credential, { provider }, actor, key)
				return credential
			}
			sql.run("UPDATE model_keys SET by = ?, updated_at = ? WHERE id = ?", by, actor.at, credential)
			records.noted("model_key", credential, REPLACED, { provider }, { provider }, actor, key)
			return credential
		})
	},

	/**
	 * The workspace took a key away — its own, or one saved elsewhere, on the service's
	 * dashboard or by its CLI: that one is noted here as it goes, so its going is history too.
	 */
	dropped: (provider: string, credential: string, actor: Actor, key: string): void => {
		records.once(key, () => {
			if (rowOf(sql, credential) === undefined) {
				sql.run(
					"INSERT INTO model_keys (id, provider, by, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
					credential,
					provider,
					null,
					actor.at,
					actor.at,
				)
			}
			records.noted("model_key", credential, DROPPED, { provider }, null, actor, key)
			sql.run("DELETE FROM model_keys WHERE id = ?", credential)
			return credential
		})
	},
})
