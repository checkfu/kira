import { isLive } from "@kira/board/CodeSessions"
import type { CodeSessionListed } from "@kira/board/CodeSessions"

// A reply under a message that started a coding session can also go to that session's agent:
// only from the session's own person, and only while it runs on kira's host. Anyone else's
// reply stays in the thread, as every reply does.

/** The composer's modes when a reply can steer: the first, a plain reply, is the default. */
export const STEER_MODES = [
	{ id: "reply", label: "Reply" },
	{ id: "agent", label: "Reply and tell the agent" },
] as const

/** The mode that also sends the reply to the session. */
export const STEER = "agent"

/**
 * The session a reply to this message may tell: the newest of those started from it that is the
 * reader's own and still runs on the host. None for anyone else, or once each has ended.
 */
export const steerableOf = (
	started: ReadonlyArray<string>,
	sessions: ReadonlyArray<CodeSessionListed>,
	me: string | undefined,
): CodeSessionListed | undefined =>
	me === undefined
		? undefined
		: sessions
				.filter(
					(session) =>
						started.includes(session.id) &&
						session.owner === me &&
						!session.archived &&
						isLive(session.life),
				)
				.toSorted((a, b) => b.createdAt - a.createdAt)[0]
