import { shortMoment } from "./Dates.ts"

/**
 * Machines to pick one from, each by a name of its own: two of one name also say when each was
 * connected, as a computer connected a second time stands beside its first.
 */
export const namedApart = <M extends { readonly name: string; readonly connectedAt: number }>(
	machines: ReadonlyArray<M>,
): ReadonlyArray<M> =>
	machines.map((each) =>
		machines.some((other) => other !== each && other.name === each.name)
			? { ...each, name: `${each.name} (connected ${shortMoment(each.connectedAt)})` }
			: each,
	)
