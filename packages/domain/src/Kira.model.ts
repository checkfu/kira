import * as Domain from "@alchemy.run/domain"
import * as Layer from "effect/Layer"
import { KiraLists } from "./Kira.apps.ts"
import { Events, Pulse, RecordCard, RecordCount, Records, ReadsLive, Trace } from "./Reads.query.ts"

/**
 * The whole model: every app, made from the one list in Kira.apps.ts. Rules
 * are proved on each app's slice, never here (test/slices); the whole
 * model builds and runs its stories on every push (WholeModelBuildsAndRuns).
 */
export class Kira extends Domain.Model("Kira", {
	aggregates: KiraLists.aggregates,
	decisions: KiraLists.decisions,
	views: KiraLists.views,
	projections: KiraLists.projections,
	queries: [...KiraLists.queries, RecordCard, Records, RecordCount, Events, Trace, Pulse],
}) {}

/**
 * Every handler of the model. The projections and their queries need their
 * stores: D1 on Cloudflare (the server provides it), memory in stories
 * (KiraInMemory).
 */
export const KiraHandlers = Layer.mergeAll(...KiraLists.handlers, ReadsLive)

/** The stores the projections write, in memory: for stories and local tools. */
export const KiraStoresInMemory = Layer.mergeAll(...KiraLists.stores)

/** Every handler with its stores in memory. */
export const KiraInMemory = KiraHandlers.pipe(Layer.provide(KiraStoresInMemory))
