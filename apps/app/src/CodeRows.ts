import { isGoing, isOver } from "@kira/board/CodeSessions"
import type { CodeLife, CodeSessionListed, CodeStanding, EndedWhy } from "@kira/board/CodeSessions"
import { ageOf, harnessLabel, modelLabel } from "./Code.ts"
import { codeSessionHref } from "./routes.ts"
import { defaultWorkspaceDisplay } from "./ui/uicontext/components/WorkspaceList.ts"
import type { WorkspaceRow } from "./ui/uicontext/components/WorkspaceList.ts"

// How a session reads, wherever it is listed: the sidebar, Code's home, a chip in a message.
// The board says where a session is in its life; this is the one place that puts words to it.

/** The rows show what the session is doing, its tool and when it last changed. */
export const DISPLAY = { ...defaultWorkspaceDisplay, facts: ["activity", "branch", "age"] as const }

/** How a session ended, in a word or two, as its row says it; "Ended" when it ended before Kira kept why. */
export const endedWord = (why: EndedWhy | null): string => {
	switch (why) {
		case "finished": {
			return "Finished"
		}
		case "failed": {
			return "Failed"
		}
		case "stopped": {
			return "Stopped"
		}
		case "at_budget": {
			return "Out of budget"
		}
		case "timed_out": {
			return "Timed out"
		}
		case "refused": {
			return "Refused"
		}
		case null: {
			return "Ended"
		}
	}
}

/** How a session ended, as its page says it under what it did. */
export const endedSentence = (why: EndedWhy | null): string => {
	switch (why) {
		case "finished": {
			return "This session finished."
		}
		case "failed": {
			return "This session failed: its run went away on the host."
		}
		case "stopped": {
			return "This session was stopped."
		}
		case "at_budget": {
			return "This session ran out of budget."
		}
		case "timed_out": {
			return "This session ran out of time."
		}
		case "refused": {
			return "This session was refused."
		}
		case null: {
			return "This session has ended."
		}
	}
}

/** Whether a session may still change where it runs: one that never started or is over will not. */
export const mayMove = (life: CodeLife): boolean => life._tag === "Starting" || isGoing(life)

/**
 * A session's mark and words in a list.
 * `theirs` names whose session it is when it is not the reader's own: its
 * agent then waits on them, and nothing there needs the reader.
 */
export const readingOf = (
	life: CodeLife,
	theirs?: string,
	why: EndedWhy | null = null,
): Pick<WorkspaceRow, "status" | "activity"> => {
	switch (life._tag) {
		case "Starting": {
			return { status: "setup", activity: "Starting" }
		}
		case "NotStarted": {
			return { status: "stopped", activity: "Didn't start" }
		}
		// it has its run, and nothing has said yet how its agent stands
		case "Started": {
			return standingReading(null, theirs)
		}
		// how its agent stood when the server last saw
		case "Working": {
			return standingReading("working", theirs)
		}
		case "Waiting": {
			return standingReading("waiting", theirs)
		}
		case "Idle": {
			return standingReading("idle", theirs)
		}
		case "Ended": {
			return { status: "stopped", activity: endedWord(why) }
		}
		// on a machine: how its agent stands, as its machine last said
		case "Terminal": {
			return standingReading(life.standing, theirs)
		}
		// its terminal is over: a machine does not say why
		case "Closed": {
			return { status: "stopped", activity: "Ended" }
		}
	}
}

const standingReading = (
	standing: CodeStanding | null,
	theirs: string | undefined,
): Pick<WorkspaceRow, "status" | "activity"> =>
	standing === "working"
		? { status: "running" }
		: standing === "waiting"
			? theirs === undefined
				? { status: "waiting" }
				: { status: "idle", activity: `Waiting on ${theirs}` }
			: // idle at its prompt, or nothing has said yet
				{ status: "idle" }

/** The machines a row may name: each one's id and name, as the Machines read lists them. */
export type Named = ReadonlyArray<{ readonly id: string; readonly name: string }>

/** What runs a session and, on a machine, where: "Sonnet", or "Codex · Studio". */
export const runsOn = (session: CodeSessionListed, machines: Named = []): string => {
	const what = session.model === null ? harnessLabel(session.harness) : modelLabel(session.model)
	if (session.machine === null) {
		return what
	}
	// a machine since disconnected is not listed: its sessions still say they ran on one
	return `${what} · ${machines.find((each) => each.id === session.machine)?.name ?? "a machine"}`
}

/**
 * A session as a row, the same row wherever it runs. One of the reader's own says which tool or
 * model runs it, and the machine it is on when it is on one; one of someone else's (`whose`,
 * their name) says whose it is there instead.
 */
export const rowOf = (
	session: CodeSessionListed,
	now: number | null,
	whose?: string,
	machines: Named = [],
): WorkspaceRow => ({
	id: session.id,
	title: session.title || "Session",
	// on the host the model says what runs it; on a machine, its coding tool and the machine
	branch: whose ?? runsOn(session, machines),
	href: codeSessionHref(session.id),
	...readingOf(session.life, whose, session.endedWhy),
	// its person has all their runs going: it starts once one ends, not stuck starting
	...(session.life._tag === "Starting" && session.waitsForSlot ? { activity: "Queued" } : {}),
	// one of yours that ended and you haven't looked over yet: the list's own unread dot
	...(whose === undefined && isOver(session.life) && !session.reviewed ? { unread: true } : {}),
	age: ageOf(session.updatedAt, now),
})

/** A session's life in a word or two, as a chip says it beside the session's name. */
export const lifeWords = (life: CodeLife, why: EndedWhy | null = null): string | null => {
	switch (life._tag) {
		case "Starting": {
			return "starting"
		}
		case "NotStarted": {
			return "didn't start"
		}
		// it has its run, and nothing has said yet how its agent stands
		case "Started": {
			return null
		}
		case "Working": {
			return "working"
		}
		case "Waiting": {
			return "needs its person"
		}
		case "Idle": {
			return "idle"
		}
		case "Ended": {
			return endedWord(why).toLowerCase()
		}
		// on a machine: the same words for how its agent stands
		case "Terminal": {
			return life.standing === null
				? null
				: life.standing === "waiting"
					? "needs its person"
					: life.standing
		}
		case "Closed": {
			return "ended"
		}
	}
}
