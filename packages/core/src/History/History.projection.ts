import * as Domain from "@alchemy.run/domain"
import * as Effect from "effect/Effect"
import { Shard, shardOf } from "@kira/kit/Reaction"
import { historyPlanOf, HISTORY_VERSION } from "./HistoryRow.ts"
import type { AnyOpposite, HistoryInput } from "./HistoryRow.ts"
import { recordHistory } from "./HistoryStore.ts"

/** Every event of a record is tagged: what History records. */
const isTagged = <I extends { readonly event: unknown }>(input: I): input is I & HistoryInput =>
	typeof input.event === "object" &&
	input.event !== null &&
	"_tag" in input.event &&
	typeof input.event._tag === "string"

const route = ({ source }: { readonly source: { readonly id: string } }) => shardOf(source.id)

/**
 * History over the records given: every event of each, and one current row per
 * record (spec §5 Reading). Made from a list of apps' records, so a new app is
 * in History by being in the list, and a slice's History holds only the
 * slice's records. Keyed by 16 shards, a record always in the same one, never
 * one key per record (ground rule 13).
 */
export const historyOf = (
	aggregates: ReadonlyArray<Domain.Aggregate.Any>,
	opposites: Readonly<Record<string, AnyOpposite>>,
) => {
	const events = aggregates.flatMap(
		(aggregate): ReadonlyArray<Domain.Event.Any> => aggregate.definition.events,
	)
	class History extends Domain.Projection("History", {
		from: aggregates,
		key: Shard,
		keyOf: Object.fromEntries(aggregates.map((aggregate) => [aggregate.aggregateName, route])),
		on: events,
	}) {}
	/** Writes each event's rows through the HistoryStore, then tells the pulse room. */
	const HistoryLive = History.toLayer(
		Effect.map(
			recordHistory(historyPlanOf(aggregates, opposites), HISTORY_VERSION),
			(record) =>
				<I extends { readonly event: unknown }>(batch: ReadonlyArray<I>) =>
					record(batch.filter(isTagged)),
		),
		{ version: HISTORY_VERSION, batch: { size: 50 } },
	)
	return { History, HistoryLive }
}
