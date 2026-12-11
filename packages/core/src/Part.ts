import type * as Domain from "@alchemy.run/domain"
import type * as Layer from "effect/Layer"
import { historyOf } from "./History/History.projection.ts"
import { HistoryInMemory } from "./History/HistoryStore.ts"
import type { AnyOpposite } from "./History/HistoryRow.ts"

/**
 * A part of the model: a type of the core, or an app, with everything that
 * reads or writes its records. The whole model and every slice are made from
 * a list of these (listsOf), so each is written down once.
 */
export interface Part {
	readonly name: string
	/** The records the part owns. */
	readonly aggregates: ReadonlyArray<Domain.Aggregate.Any>
	/** Every event's opposite, for the part's records. */
	readonly opposites: Readonly<Record<string, AnyOpposite>>
	readonly decisions: ReadonlyArray<Domain.Decision.Any>
	readonly views: ReadonlyArray<Domain.View.Any>
	readonly projections: ReadonlyArray<Domain.Projection.Any>
	readonly queries: ReadonlyArray<Domain.Query.Any>
	/** The commands callers send, by name: the part's share of the Api. */
	readonly commands: ReadonlyArray<string>
	/**
	 * The commands its records and decisions take that callers may not send,
	 * each with why. Every command is in `commands` or here
	 * (EveryCommandIsListed), so a new one is never left out unseen.
	 */
	readonly unexposed?: Readonly<Record<string, string>>
	/** The handlers of the part's views, projections and queries. */
	readonly handlers: ReadonlyArray<Layer.Any>
	/** The stores its projections write, in memory: for stories and proofs. */
	readonly stores: ReadonlyArray<Layer.Any>
}

/** The keys of a part that are lists. */
type ListKey = Exclude<keyof Part, "name" | "opposites" | "unexposed">

/** One list per key, every part's in order, as one tuple type. */
type Joined<Parts, K extends ListKey> = Parts extends readonly [
	infer First extends Part,
	...infer Rest,
]
	? First[K] extends infer List extends ReadonlyArray<unknown>
		? readonly [...List, ...Joined<Rest, K>]
		: never
	: readonly []

/** Every part's opposites, as one object type. */
type Merged<Parts> = Parts extends readonly [infer First extends Part, ...infer Rest]
	? First["opposites"] & Merged<Rest>
	: unknown

/** Every part's list of one key, joined in order. */
function joined<const Parts extends ReadonlyArray<Part>, K extends ListKey>(
	parts: Parts,
	key: K,
): Joined<Parts, K>
function joined(parts: ReadonlyArray<Part>, key: ListKey): ReadonlyArray<unknown> {
	return parts.flatMap((part): ReadonlyArray<unknown> => part[key])
}

/** Every part's opposites, as one object. */
function merged<const Parts extends ReadonlyArray<Part>>(parts: Parts): Merged<Parts>
function merged(parts: ReadonlyArray<Part>): Readonly<Record<string, AnyOpposite>> {
	return oppositesOf(parts)
}

/** Every part's opposites, by event tag. */
const oppositesOf = (parts: ReadonlyArray<Part>): Readonly<Record<string, AnyOpposite>> =>
	Object.fromEntries(parts.flatMap((part) => Object.entries(part.opposites)))

/**
 * The lists of a model made of the parts given, and the core's generated
 * parts made from them: History over exactly their records, with undo's
 * opposites for exactly their events. The whole model and each slice get
 * their own.
 */
export const listsOf = <const Parts extends ReadonlyArray<Part>>(parts: Parts) => {
	const aggregates = joined(parts, "aggregates")
	const opposites = merged(parts)
	const { History, HistoryLive } = historyOf(
		parts.flatMap((part) => part.aggregates),
		oppositesOf(parts),
	)
	return {
		names: parts.map((part) => part.name),
		aggregates,
		opposites,
		decisions: joined(parts, "decisions"),
		views: joined(parts, "views"),
		projections: [...joined(parts, "projections"), History] as const,
		queries: joined(parts, "queries"),
		commands: joined(parts, "commands"),
		History,
		HistoryLive,
		/** Every handler, for `Layer.mergeAll`: the projections and queries need their stores. */
		handlers: [...joined(parts, "handlers"), HistoryLive] as const,
		/** Every store, in memory, for `Layer.mergeAll`. */
		stores: [...joined(parts, "stores"), HistoryInMemory] as const,
	}
}
