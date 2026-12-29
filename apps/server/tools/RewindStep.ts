// The deployer's step for taking a workspace's database back to an earlier moment (KIR-539). It is run
// from a terminal by whoever holds the deployment's bucket credentials, never from the app: it leaves the
// request in the bucket, which only they can write to, and asks the door to act on it (see RewindRoute.ts,
// which notes the undo bookmark, sets the restore, restarts the object, and starts its clocks again).
//
//   bun apps/server/tools/rewind.ts --bucket <name> --door <url> --bookmark <bookmark>
//   bun apps/server/tools/rewind.ts --bucket <name> --door <url> --at <ms since 1970 | ISO time>
//
// Credentials are the ones `cf` already has; nothing is read or printed here.
import { isCalendarDay } from "@kira/board/Values"
import { Schema } from "effect"
import { NOTHING_TO_REWIND, REWIND_KEY, RewindAsk } from "../src/RewindRoute.ts"

/** What the step needs of the world, so a test can stand in for it. */
export interface RewindWorld {
	/** Leaves the request in the bucket, as its deployer. */
	readonly put: (key: string, text: string) => Promise<void>
	/** Asks the door to act on it: the status of its answer, and what it said. */
	readonly ask: () => Promise<{ readonly status: number; readonly text: string }>
	readonly pause: (ms: number) => Promise<void>
	readonly say: (line: string) => void
}

/**
 * What the door answers when the workspace could not open. One a newer version of kira ran on opens
 * for no call, and does the rewind as it is woken: whether it did shows when it is asked again.
 */
const NOT_OPEN: ReadonlySet<number> = new Set([500, 503])

/** How long the object is given to restart before its clocks are asked to start. */
export const RESTART_WAIT = 5000
/** How many times the clocks are asked for, a few seconds apart, while the workspace is starting. */
export const CLOCK_TRIES = 6

export const momentOf = (text: string): number | undefined => {
	if (/^\d+$/u.test(text)) {
		const at = Number(text)
		return Number.isNaN(new Date(at).getTime()) ? undefined : at
	}
	if (
		!/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2}))?$/iu.test(text)
	) {
		return undefined
	}
	if (!isCalendarDay(text.slice(0, 10))) {
		return undefined
	}
	const at = Date.parse(text)
	return Number.isNaN(at) ? undefined : at
}

/** The request the arguments name, or why they don't. */
export const requestOf = (args: {
	readonly bookmark?: string
	readonly at?: string
}): { readonly ask: typeof RewindAsk.Type } | { readonly problem: string } => {
	if ((args.bookmark === undefined) === (args.at === undefined)) {
		return { problem: "Give a bookmark (--bookmark) or a moment (--at), one of them." }
	}
	if (args.bookmark !== undefined) {
		const ask = { bookmark: args.bookmark }
		return Schema.is(RewindAsk)(ask) ? { ask } : { problem: "A bookmark is 1 to 500 characters." }
	}
	const at = momentOf(args.at ?? "")
	return at === undefined
		? {
				problem:
					"Give milliseconds since 1970, YYYY-MM-DD (UTC), or an ISO time with a zone like 2026-01-02T03:04:05Z.",
			}
		: { ask: { at } }
}

/**
 * Takes the workspace back: the request into the bucket, the door told to do it, then the door asked
 * again until the workspace's clocks are running. Answers whether the rewind was done.
 */
export const rewind = async (ask: typeof RewindAsk.Type, world: RewindWorld): Promise<boolean> => {
	await world.put(REWIND_KEY, JSON.stringify(ask))
	const first = await world.ask()
	const opened = !NOT_OPEN.has(first.status)
	if (opened && first.status !== 200) {
		world.say(`Not rewound (${first.status}): ${first.text}`)
		return false
	}
	world.say(
		opened ? first.text : "The workspace did not open. Asking again, to see if it was taken back.",
	)
	// the object ends itself a moment after answering, and starts again at the bookmark; each ask
	// after that finds nothing left to do and starts its clocks, which a rewind may have lost
	for (let tried = 0; tried < CLOCK_TRIES; tried += 1) {
		await world.pause(RESTART_WAIT)
		const next = await world.ask().catch(() => ({ status: 0, text: "no answer" }))
		if (next.status === 404 && next.text === NOTHING_TO_REWIND) {
			world.say("The workspace is back, and its clocks are running.")
			return true
		}
	}
	if (!opened) {
		world.say(
			"Not rewound: the workspace still does not open. Its Worker's log says why; the README's Roll back an upgrade has the order of the steps.",
		)
		return false
	}
	world.say(
		"The rewind was set, but the workspace's clocks were not confirmed: ask again with POST <door>/rewind.",
	)
	return true
}
