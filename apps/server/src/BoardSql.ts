import type { Bind, Sql } from "@kira/board/Sql"

/** What the board needs of a Durable Object's storage. */
interface Storage {
	readonly sql: {
		readonly exec: (
			query: string,
			...binds: Array<Bind>
		) => { readonly toArray: () => ReadonlyArray<unknown>; readonly rowsWritten: number }
	}
	readonly transactionSync: <A>(work: () => A) => A
}

/** The board's database: the object's own SQLite. `wrote` hears of each statement that wrote a row. */
export const sqlOf = (storage: Storage, wrote: () => void = () => {}): Sql => ({
	all: (query, ...binds) => {
		const cursor = storage.sql.exec(query, ...binds)
		const found = cursor.toArray()
		if (cursor.rowsWritten > 0) {
			wrote()
		}
		return found
	},
	run: (query, ...binds) => {
		if (storage.sql.exec(query, ...binds).rowsWritten > 0) {
			wrote()
		}
	},
	// one inside another is a savepoint of its own there: what throws takes back only its own
	atomically: (work) => storage.transactionSync(work),
})
