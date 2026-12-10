import * as Cloudflare from "@alchemy.run/cloudflare"
import { QueryDatabase } from "@alchemy.run/cloudflare/D1/QueryDatabase"
import { TextStore } from "@kira/kit/Text"
import { RuntimeContext } from "alchemy/RuntimeContext"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"

export const TextDatabase = Cloudflare.D1.Database("Text")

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
			erase: (record) =>
				run(db.prepare("DELETE FROM text WHERE record = ?").bind(record).run()).pipe(Effect.asVoid),
		}
	}),
)
