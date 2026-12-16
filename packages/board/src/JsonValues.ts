import { Predicate } from "effect"
import type { Schema } from "effect"

/** Whether a JSON value is a list. `Array.isArray` alone says a list of anything. */
export const isList = (value: Schema.Json | undefined): value is ReadonlyArray<Schema.Json> =>
	Array.isArray(value)

/**
 * Whether a JSON value is an object with named fields: not a list, and not nothing. Effect's own
 * guard alone would say its fields hold anything; a JSON value's hold JSON.
 */
export const isRecord = (
	value: Schema.Json | undefined,
): value is { readonly [key: string]: Schema.Json } => Predicate.isObject(value)

/** A JSON value as a record: the value itself when it is one, and an empty record when not. */
export const recordOf = (value: Schema.Json | undefined) => (isRecord(value) ? value : {})
