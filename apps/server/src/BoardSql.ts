import type { Bind, Sql } from "@kira/board/Sql"

/** What the board needs of a Durable Object's storage. */
interface Storage {
	readonly sql: {
		readonly exec: (
			query: string,
			...binds: Array<Bind>
		) => { readonly toArray: () => ReadonlyArray<unknown> }
	}
	readonly transactionSync: <A>(work: () => A) => A
}

/** The board's database: the object's own SQLite. */
export const sqlOf = (storage: Storage): Sql => ({
	all: (query, ...binds) => storage.sql.exec(query, ...binds).toArray(),
	run: (query, ...binds) => {
		storage.sql.exec(query, ...binds)
	},
	// one inside another is a savepoint of its own there: what throws takes back only its own
	atomically: (work) => storage.transactionSync(work),
})
