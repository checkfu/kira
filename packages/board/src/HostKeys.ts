import { Schema } from "effect"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"

// Keys and sign-ins the agent service still holds and kira has let go of: the one way to have one
// removed there. What is written here stays until the service has said it is gone, so a service that
// is down, or a restart in between, leaves nothing behind (BotTending.ts does the asking).
//
// A connection's own are found first: kira keeps no id of them, so a disconnected connection waits
// in connections_gone (a trigger of its table puts it there) until its vault was read.
//
// Both are taken in no order: a few the service keeps refusing would otherwise hold up all the rest.

const HostKey = Schema.Struct({ vault: Schema.String, credential: Schema.String })
/** One key or sign-in the agent service holds: the vault it is in, and its id there. */
type HostKey = typeof HostKey.Type

export const makeHostKeys = (sql: Sql) => {
	const letGo = (keys: ReadonlyArray<HostKey>) => {
		for (const { vault, credential } of keys) {
			sql.run(
				"INSERT OR IGNORE INTO host_keys_gone (vault, credential) VALUES (?, ?)",
				vault,
				credential,
			)
		}
	}
	return {
		/** These are used by nothing any more: whoever says so has made sure of it. */
		letGo: (keys: ReadonlyArray<HostKey>): void => sql.atomically(() => letGo(keys)),

		/** Those let go of, for the server to remove on the service; `removed` when done. */
		gone: (take: number): ReadonlyArray<HostKey> =>
			rows(
				sql,
				HostKey,
				"SELECT vault, credential FROM host_keys_gone ORDER BY random() LIMIT ?",
				take,
			),

		removed: ({ vault, credential }: HostKey): void => {
			sql.run("DELETE FROM host_keys_gone WHERE vault = ? AND credential = ?", vault, credential)
		},

		/** Disconnected connections whose vault has still to be looked in; `found` when done. */
		disconnected: (take: number): ReadonlyArray<string> =>
			rows(
				sql,
				Schema.Struct({ connection: Schema.String }),
				"SELECT connection FROM connections_gone ORDER BY random() LIMIT ?",
				take,
			).map(({ connection }) => connection),

		/** What its vault held for a disconnected connection alone, let go of in the same write. */
		found: (connection: string, keys: ReadonlyArray<HostKey>): void =>
			sql.atomically(() => {
				letGo(keys)
				sql.run("DELETE FROM connections_gone WHERE connection = ?", connection)
			}),

		/** A key was just kept for a connection: where it was disconnected meanwhile, it is looked for again. */
		kept: (connection: string): void => {
			sql.run(
				"INSERT OR IGNORE INTO connections_gone (connection) SELECT id FROM connections WHERE id = ? AND state = 'disconnected'",
				connection,
			)
		},
	}
}
