import { Effect, Schema } from "effect"
import { SecureRandom } from "effect/crypto"

// Ids for what the client creates: a short prefix that says what the id names, then a lower-case
// ULID, so ids sort by creation time and never repeat. `iss_01j9…` is an issue, `c_01j9…` a comment.
//
// A Command captures the generator in its `toLayer` and mints one per run:
//
//   static readonly layer = this.toLayer(Effect.gen(function* () {
//     const newId = yield* Ids
//     return ({ body }) => Effect.flatMap(newId("c"), (comment) => api.PostComment({ comment, body }))
//   }))
//
// Provide `IdsLive` (Web Crypto) with the component that owns those Commands, usually the shell.

/** An id of one kind: the prefix, an underscore and a ULID. */
export type Id<P extends string> = `${P}_${string}`

/** The Schema of one kind of id, for props, Models, messages and API types. */
export const IdSchema = <const P extends string>(prefix: P): Schema.Codec<Id<P>> =>
	Schema.TemplateLiteral([`${prefix}_`, Schema.String]) as unknown as Schema.Codec<Id<P>>

/** Whether `value` is an id of this kind. */
export const isId = <const P extends string>(prefix: P, value: unknown): value is Id<P> =>
	typeof value === "string" && value.startsWith(`${prefix}_`) && value.length > prefix.length + 1

/** Makes an id from a ULID: `idFrom("iss", "01J9…")` is `iss_01j9…`. */
export const idFrom = <const P extends string>(prefix: P, ulid: string): Id<P> =>
	`${prefix}_${ulid.toLowerCase()}`

/** The id generator: yields a function that mints one new id per call. */
export const Ids: Effect.Effect<
	<const P extends string>(prefix: P) => Effect.Effect<Id<P>>,
	never,
	SecureRandom.SecureRandom
> = Effect.gen(function* () {
	const random = yield* SecureRandom.SecureRandom
	return <const P extends string>(prefix: P) =>
		Effect.map(random.ulid, (ulid) => idFrom(prefix, ulid))
})

/** The randomness ids come from, in the browser and on servers with Web Crypto. */
export const IdsLive = SecureRandom.layerWebCrypto
