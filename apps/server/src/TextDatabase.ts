import * as Cloudflare from "@alchemy.run/cloudflare"
import { QueryDatabase } from "@alchemy.run/cloudflare/D1/QueryDatabase"
import { TextStore } from "@kira/kit/Text"
import { RuntimeContext } from "alchemy/RuntimeContext"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Request from "effect/Request"
import * as RequestResolver from "effect/RequestResolver"

export const TextDatabase = Cloudflare.D1.Database("Text")

/** One stored text, asked for by its record and digest. */
class GetText extends Request.Class<
	{ readonly record: string; readonly digest: string },
	Option.Option<string>
> {}

/** D1 binds at most 100 values a statement; a text is named by two. */
const TEXTS_A_STATEMENT = 50
/** D1 statements in flight at once for one batch of texts. */
const STATEMENTS_AT_ONCE = 6

const chunksOf = <A>(items: ReadonlyArray<A>, size: number): ReadonlyArray<ReadonlyArray<A>> =>
	Array.from({ length: Math.ceil(items.length / size) }, (_, i) =>
		items.slice(i * size, (i + 1) * size),
	)

const nameOf = (record: string, digest: string) => `${record}\n${digest}`

export const TextStoreD1 = Layer.effect(
	TextStore,
	Effect.gen(function* () {
		const db = yield* QueryDatabase(yield* TextDatabase)
		let created = false
		const ready = Effect.suspend(() =>
			created
				? Effect.void
				: db
						.prepare(
							"CREATE TABLE IF NOT EXISTS text (record TEXT NOT NULL, digest TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY (record, digest))",
						)
						.run()
						.pipe(
							Effect.andThen(
								Effect.sync(() => {
									created = true
								}),
							),
						),
		)
		const run = <A>(effect: Effect.Effect<A, never, RuntimeContext>) =>
			Effect.serviceOption(RuntimeContext).pipe(
				Effect.flatMap(
					Option.match({
						onNone: () =>
							Effect.die(new Error("The text store runs only inside the model's runtime")),
						onSome: (runtime) =>
							ready.pipe(Effect.andThen(effect), Effect.provideService(RuntimeContext, runtime)),
					}),
				),
			)
		/**
		 * Texts asked for in the same moment (a list opening its titles) are read
		 * in a few statements, not one each.
		 */
		const reader = RequestResolver.make<GetText>((entries) =>
			Effect.gen(function* () {
				const wanted = new Map(
					entries.map(({ request }) => [nameOf(request.record, request.digest), request]),
				)
				const pages = yield* Effect.forEach(
					chunksOf([...wanted.values()], TEXTS_A_STATEMENT),
					(chunk) =>
						run(
							db
								.prepare(
									`SELECT record, digest, body FROM text WHERE (record, digest) IN (VALUES ${chunk
										.map(() => "(?, ?)")
										.join(", ")})`,
								)
								.bind(...chunk.flatMap(({ record, digest }) => [record, digest]))
								.all<{
									readonly record: string
									readonly digest: string
									readonly body: string
								}>(),
						),
					{ concurrency: STATEMENTS_AT_ONCE },
				)
				const found = new Map(
					pages.flatMap(({ results }) =>
						results.map((row) => [nameOf(row.record, row.digest), row.body] as const),
					),
				)
				for (const entry of entries) {
					entry.completeUnsafe(
						Exit.succeed(
							Option.fromUndefinedOr(found.get(nameOf(entry.request.record, entry.request.digest))),
						),
					)
				}
			}),
		)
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
			get: (record, digest) => Effect.request(new GetText({ record, digest }), reader),
			erase: (record) =>
				run(db.prepare("DELETE FROM text WHERE record = ?").bind(record).run()).pipe(Effect.asVoid),
		}
	}),
)
