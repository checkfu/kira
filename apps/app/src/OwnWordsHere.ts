import { Effect, Option, Schema, Stream } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Subscription, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { ownKeysQuery } from "./OwnKeysHere.ts"

// The words of the language a person picked, over the English ones. A language is fetched by who
// picked it alone; until it has come, and where it can't, the page is in English.

const Words = Schema.Record(Schema.String, Schema.String)

const languageOf = (from: {
	readonly queries: {
		readonly preferences: AsyncResult.AsyncResult<{ readonly language?: string }, unknown>
	}
}) => Option.getOrUndefined(AsyncResult.value(from.queries.preferences))?.language

/** Draws with the words of the person's own language: null for English, or while they are fetched. */
export const WithOwnWords = Html.component({
	name: "WithOwnWords",
	/** the German words, once fetched: kept as a person goes back and forth */
	model: Schema.Struct({ german: Schema.NullOr(Words) }),
	message: UiSchema.TaggedEnum({ Fetched: { words: Words } }),
	// words of an earlier build are not brought back by Back
	restore: false,
	queries: { preferences: ownKeysQuery },
}).make({
	init: () => ({ german: null }),
	update: ($, { words }) => $.evolve({ german: words }),
	subscriptions: ($) => [
		languageOf($) === "de" &&
			Subscription.make("own-words", "de", () =>
				Stream.fromEffect(Effect.tryPromise(() => import("./settings/locale/german.ts"))).pipe(
					Stream.map(({ german }) => ({ _tag: "Fetched" as const, words: german })),
					Stream.catch(() => Stream.empty),
				),
			),
	],
	parts: (p, model) => (languageOf(p) === "de" ? model.german : null),
})
