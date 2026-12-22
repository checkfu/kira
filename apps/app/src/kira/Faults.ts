import { Context, Schema } from "effect"

// Where a command reports a problem when its page cannot.
export const ProblemNote = Schema.Struct({
	id: Schema.String,
	title: Schema.String,
	description: Schema.String,
})
type Listener = (note?: typeof ProblemNote.Type) => void

interface FaultsShape {
	/** a command ended in a fault */
	readonly tell: () => void
	readonly reporter: () => Listener
	readonly listen: (listener: Listener) => () => void
}

const makeFaults = (): FaultsShape => {
	const listeners = new Set<Listener>()
	return {
		tell: () => {
			for (const listener of listeners) {
				listener()
			}
		},
		// A late answer must never reach the next signed-in session.
		reporter: () => {
			const current = [...listeners]
			return (note) => {
				for (const listener of current) {
					if (listeners.has(listener)) {
						listener(note)
					}
				}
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
