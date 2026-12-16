/**
 * When the agent service last said a session moved. A clock that asks the host after sessions on
 * a timer (a bot's chat at work, a task's answer, a run an automation follows) asks again at
 * once when the host says something moved since it asked, and by its timer otherwise: the call
 * is the wake, the timer is what remains if a call is lost.
 */
export interface HostMoved {
	/** The moment of the last call that said a session moved; 0 before any */
	readonly at: () => number
}

/** What a workspace holds: the moment, and the call that sets it. */
export const makeHostMoved = () => {
	let last = 0
	const moved: HostMoved = { at: () => last }
	return { moved, said: (now: number) => void (last = Math.max(last, now)) }
}

/** What a clock reads where the host's calls are not heard: nothing ever moved. */
export const NEVER_MOVED: HostMoved = { at: () => 0 }

/**
 * When a clock that last asked the host at `asked`, and asks every `every`, is next due: at once
 * if the host said something moved after it asked, else `every` after it asked.
 */
export const askedAgainAt = (moved: HostMoved, asked: number, every: number): number =>
	moved.at() > asked ? moved.at() : asked + every
