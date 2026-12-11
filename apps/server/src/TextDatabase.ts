import * as Cloudflare from "@alchemy.run/cloudflare"
import { QueryDatabase } from "@alchemy.run/cloudflare/D1/QueryDatabase"
import { TextStore } from "@kira/kit/Text"
import type { TextName } from "@kira/kit/Text"
import { RuntimeContext } from "alchemy/RuntimeContext"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"

/**
 * The one D1 database: the texts, and the card tables that read titles from
 * them. Its tables come from the files in migrations/, which a deploy (and
 * `bun run dev`) applies in order before any code runs against them.
 */
export const TextDatabase = Cloudflare.D1.Database("Text", {
	migrations: "apps/server/migrations",
})

/** Run a statement inside the model's runtime: the database is bound there, and nowhere else. */
export const run = <A>(effect: Effect.Effect<A, never, RuntimeContext>) =>
	Effect.serviceOption(RuntimeContext).pipe(
		Effect.flatMap(
			Option.match({
				onNone: () => Effect.die(new Error("The database is read only inside the model's runtime")),
				onSome: (runtime) => Effect.provideService(effect, RuntimeContext, runtime),
			}),
		),
	)

/** The database, and the way to run its statements. */
export const database = Effect.map(
	Effect.flatMap(TextDatabase, (text) => QueryDatabase(text)),
	(db) => ({ db, run }),
)

/** D1 binds at most 100 values a statement; a text is named by two. */
const TEXTS_A_STATEMENT = 50
/** D1 statements in flight at once for one list of texts. */
const STATEMENTS_AT_ONCE = 6

const chunksOf = <A>(items: ReadonlyArray<A>, size: number): ReadonlyArray<ReadonlyArray<A>> =>
	Array.from({ length: Math.ceil(items.length / size) }, (_, i) =>
		items.slice(i * size, (i + 1) * size),
	)

export const TextStoreD1 = Layer.effect(
	TextStore,
	Effect.gen(function* () {
		const { db, run } = yield* database
		return {
			put: (record, digest, body) =>
				run(
					db
						.prepare(
							"INSERT INTO text (record, digest, body) VALUES (?, ?, ?) ON CONFLICT (record, digest) DO NOTHING",
						)
						.bind(record, digest, body)
						.run(),
				).pipe(Effect.asVoid),
			get: (record, digest) =>
				run(
					db
						.prepare("SELECT body FROM text WHERE record = ? AND digest = ?")
						.bind(record, digest)
						.first<{ readonly body: string }>(),
				).pipe(Effect.map((row) => Option.fromNullishOr(row?.body))),
			getMany: (names) =>
				Effect.forEach(
					chunksOf(names, TEXTS_A_STATEMENT),
					(chunk) =>
						run(
							db
								.prepare(
									`SELECT record, digest, body FROM text WHERE (record, digest) IN (VALUES ${chunk
										.map(() => "(?, ?)")
										.join(", ")})`,
								)
								.bind(...chunk.flatMap(({ record, digest }) => [record, digest]))
								.all<TextName & { readonly body: string }>(),
						),
					{ concurrency: STATEMENTS_AT_ONCE },
				).pipe(Effect.map((pages) => pages.flatMap(({ results }) => results))),
			erase: (record) =>
				run(db.prepare("DELETE FROM text WHERE record = ?").bind(record).run()).pipe(Effect.asVoid),
		}
	}),
)
