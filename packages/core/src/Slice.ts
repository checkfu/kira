import { CoreParts } from "./Core.parts.ts"
import { listsOf } from "./Part.ts"
import type { Part } from "./Part.ts"

/**
 * What a part reads of the others: the records its decisions read, the
 * records and views its views and projections fold, and the projections its
 * queries wait for.
 */
export const readsOf = (part: Part): ReadonlyArray<unknown> => [
	...part.decisions.flatMap((decision) => Object.values(decision.reads)),
	...part.views.flatMap((view) => view.definition.from),
	...part.projections.flatMap((projection) => projection.definition.from),
	...part.queries.flatMap((query) => query.definition.waitsFor ?? []),
]

/** Whether a part holds a record type, a view or a projection. */
export const holds = (part: Part, read: unknown): boolean =>
	[...part.aggregates, ...part.views, ...part.projections].some((held) => held === read)

/**
 * The core's parts the apps read, directly or through another core part: a
 * task reads projects, and creating a project reads people.
 */
export const coreReadBy = (apps: ReadonlyArray<Part>): ReadonlyArray<Part> => {
	const taken = new Set<Part>()
	const pending = [...apps]
	for (let part = pending.pop(); part !== undefined; part = pending.pop()) {
		for (const read of readsOf(part)) {
			const owner = CoreParts.find((core) => holds(core, read))
			if (owner !== undefined && !taken.has(owner)) {
				taken.add(owner)
				pending.push(owner)
			}
		}
	}
	return CoreParts.filter((core) => taken.has(core))
}

/**
 * A slice: the apps given, and only the core types they read, with the
 * core's generated parts (History, undo's opposites) made for exactly these.
 * Proofs run on slices, never on the whole model, so adding an app does not
 * slow another app's proofs. A Decision that reads records of two apps gets a
 * slice holding both. Typed as the whole core and the apps; it holds only
 * what it reads.
 */
export function sliceOf<const Apps extends ReadonlyArray<Part>>(
	apps: Apps,
): ReturnType<typeof listsOf<readonly [...typeof CoreParts, ...Apps]>>
export function sliceOf(apps: ReadonlyArray<Part>): ReturnType<typeof listsOf> {
	return listsOf([...coreReadBy(apps), ...apps])
}

/** The core's own slice: every core type, and nothing of any app. */
export const coreSlice = () => listsOf(CoreParts)
