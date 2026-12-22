import { any } from "./Sql.ts"
import type { Sql } from "./Sql.ts"

/**
 * Deliveries already taken from each sender, by the sender's own id for each. A delivery is looked
 * up before anything is done with it and kept once it was, so a replay does nothing again, and one
 * that failed part way is taken when sent again. Kept thirty days: older ones go as new ones come.
 */
export const DELIVERY_KEPT = 30 * 24 * 60 * 60 * 1000

export const makeDeliveries = (sql: Sql) => ({
	/** Whether this sender's delivery was taken before. */
	taken: (source: string, id: string): boolean =>
		any(sql, "SELECT 1 FROM deliveries_seen WHERE source = ? AND id = ?", source, id),

	/** Watch receipts expire even while there are no new deliveries to prune them. */
	expireWatch: (source: string, id: string, before: number) =>
		sql.run(
			"DELETE FROM deliveries_seen WHERE source = ? AND id = ? AND at < ?",
			source,
			id,
			before,
		),

	/** It was taken: a replay of it is answered as before. */
	keep: (source: string, id: string, at: number) =>
		sql.atomically(() => {
			sql.run("DELETE FROM deliveries_seen WHERE at < ?", at - DELIVERY_KEPT)
			sql.run(
				"INSERT OR IGNORE INTO deliveries_seen (source, id, at) VALUES (?, ?, ?)",
				source,
				id,
				at,
			)
		}),
})
export type Deliveries = ReturnType<typeof makeDeliveries>
