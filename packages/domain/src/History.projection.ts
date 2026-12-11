import * as Domain from "@alchemy.run/domain"
import { historyPlanOf, HISTORY_VERSION } from "../../core/src/History/HistoryRow.ts"
import { recordHistory } from "../../core/src/History/HistoryStore.ts"
import { Shard, shardOf } from "../../kit/src/Reaction.ts"
import { KiraAggregates, KiraOpposites } from "./Kira.apps.ts"

/** Every event of the model's records. */
type KiraEvent = (typeof KiraAggregates)[number]["definition"]["events"][number]

const events = KiraAggregates.flatMap(
	(aggregate): ReadonlyArray<KiraEvent> => aggregate.definition.events,
)

const route = ({ source }: { readonly source: { readonly id: string } }) => shardOf(source.id)

/**
 * History: every event of every record in the model, and one current row per
 * record (spec §5 Reading). Its sources are the model's aggregates, so a new
 * app is in History by being in the model. Keyed by 16 shards, a record always
 * in the same one, never one key per record (ground rule 13).
 */
export class History extends Domain.Projection("History", {
	from: KiraAggregates,
	key: Shard,
	keyOf: Object.fromEntries(KiraAggregates.map((aggregate) => [aggregate.aggregateName, route])),
	on: events,
}) {}

/** Writes each event's rows through the HistoryStore, then tells the pulse room. */
export const HistoryLive = History.toLayer(
	recordHistory(historyPlanOf(KiraAggregates, KiraOpposites), HISTORY_VERSION),
	{ version: HISTORY_VERSION, batch: { size: 50 } },
)
