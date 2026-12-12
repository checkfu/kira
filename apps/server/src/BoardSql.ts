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
export const sqlOf = (storage: Storage): Sql => {
	let depth = 0
	return {
		all: (query, ...binds) => storage.sql.exec(query, ...binds).toArray(),
		run: (query, ...binds) => {
			storage.sql.exec(query, ...binds)
		},
		atomically: (work) => {
			if (depth > 0) {
				return work()
			}
			depth += 1
			try {
				return storage.transactionSync(work)
			} finally {
				depth -= 1
			}
		},
	}
}
