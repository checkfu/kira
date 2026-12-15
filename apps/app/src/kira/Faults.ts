import { Context } from "effect"

// Where a command that died of a fault in the code is told of, and who says so to the person
// (FaultNote). The cause itself is in the log.

export interface FaultsShape {
	/** a command ended in a fault */
	readonly tell: () => void
	/** hears each fault; returns the way to stop hearing */
	readonly listen: (listener: () => void) => () => void
}

const makeFaults = (): FaultsShape => {
	const listeners = new Set<() => void>()
	return {
		tell: () => {
			for (const listener of listeners) {
				listener()
			}
		},
		listen: (listener) => {
			listeners.add(listener)
			return () => {
				listeners.delete(listener)
			}
		},
	}
}

/** The faults commands ended in, for the whole app. */
export const Faults: Context.Reference<FaultsShape> = Context.Reference<FaultsShape>(
	"kira/Faults",
	{ defaultValue: makeFaults },
)
