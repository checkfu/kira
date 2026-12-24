import { Context } from "effect"

// For a while after a deploy a page meets a server still on the version before, and the client
// asks its calls again until the new one answers (Client.ts, `patient`). A person sees nothing of
// that: their change just does not seem to go. This is where the client says how many calls are
// being waited out, and whoever draws that (UpdatingNote) hears it. A call answered the first time
// is never counted.

interface WaitingShape {
	/** a call is being asked again */
	readonly began: () => void
	/** a call that was being asked again has its answer, or was let go */
	readonly ended: () => void
	/** how many calls are being waited out now */
	readonly count: () => number
	/** hears the count each time it changes; returns the way to stop hearing */
	readonly listen: (listener: (count: number) => void) => () => void
}

const makeWaiting = (): WaitingShape => {
	let waiting = 0
	const listeners = new Set<(count: number) => void>()
	const tell = () => {
		for (const listener of listeners) {
			listener(waiting)
		}
	}
	return {
		began: () => {
			waiting += 1
			tell()
		},
		ended: () => {
			waiting = Math.max(0, waiting - 1)
			tell()
		},
		count: () => waiting,
		listen: (listener) => {
			listeners.add(listener)
			return () => {
				listeners.delete(listener)
			}
		},
	}
}

/** The changes sent again because the board can't be reached (Client.ts, `untilAnswered`). */
export const Unsent: Context.Reference<WaitingShape> = Context.Reference<WaitingShape>(
	"kira/Unsent",
	{ defaultValue: makeWaiting },
)

/** The calls being waited out, for the whole app. */
export const Waiting: Context.Reference<WaitingShape> = Context.Reference<WaitingShape>(
	"kira/Waiting",
	{ defaultValue: makeWaiting },
)
