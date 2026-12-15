import { Schema } from "effect"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"

// Who a version's words are from. A person who saves a version another wrote, unchanged, has not
// made its words theirs: a copy of an automation, or an earlier version brought back, is marked as
// the one it came from is. What it runs as, spends and tells is no part of the words.

const Words = Schema.Struct({ trigger: Schema.Json, steps: Schema.Json })
const Kept = Schema.Struct({ definition: Schema.fromJsonString(Words), outside: Schema.Int })

/** The same JSON said one way, whatever order its keys were written in. */
const sorted = (value: Schema.Json): string =>
	JSON.stringify(value, (_, inner: Schema.Json) =>
		inner === null || typeof inner !== "object" || Array.isArray(inner)
			? inner
			: Object.fromEntries(Object.entries(inner).toSorted(([a], [b]) => (a < b ? -1 : 1))),
	)

/**
 * Whether these words, as a version's text holds them, were first saved by an untrusted bot in one
 * of these automations, the nearest first: the first that ever said the same answers for all.
 */
export const firstSavedOutside = (
	sql: Sql,
	automations: ReadonlyArray<string>,
	text: string,
): boolean => {
	const wordsOf = ({ trigger, steps }: typeof Words.Type) => sorted({ trigger, steps })
	const words = wordsOf(Schema.decodeUnknownSync(Schema.fromJsonString(Words))(text))
	const first = automations
		.flatMap((automation) =>
			rows(
				sql,
				Kept,
				"SELECT definition, outside FROM automation_versions WHERE automation = ? ORDER BY number",
				automation,
			),
		)
		.find((version) => wordsOf(version.definition) === words)
	return first?.outside === 1
}
