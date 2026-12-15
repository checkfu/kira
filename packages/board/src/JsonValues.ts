import type { Schema } from "effect"

/** Whether a JSON value is a list. `Array.isArray` alone says a list of anything. */
export const isList = (value: Schema.Json | undefined): value is ReadonlyArray<Schema.Json> =>
	Array.isArray(value)

/** Whether a JSON value is an object with named fields: not a list, and not nothing. */
export const isRecord = (
	value: Schema.Json | undefined,
): value is { readonly [key: string]: Schema.Json } =>
	typeof value === "object" && value !== null && !isList(value)
