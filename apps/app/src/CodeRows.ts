import type { CodeLife, CodeSessionListed, CodeStanding } from "@kira/board/CodeSessions"
import { ageOf, harnessLabel, modelLabel } from "./Code.ts"
import { codeSessionHref } from "./routes.ts"
import { defaultWorkspaceDisplay } from "./ui/uicontext/components/WorkspaceList.ts"
import type { WorkspaceRow } from "./ui/uicontext/components/WorkspaceList.ts"

// How a session reads, wherever it is listed: the sidebar, Code's home, a chip in a message.
// The board says where a session is in its life; this is the one place that puts words to it.

/** The rows show what the session is doing, its tool and when it last changed. */
export const DISPLAY = { ...defaultWorkspaceDisplay, facts: ["activity", "branch", "age"] as const }

/** Whether a session may still change where it runs: one that never started or has ended will not. */
export const mayMove = (life: CodeLife): boolean =>
	life._tag === "Starting" || life._tag === "Running" || (life._tag === "Hosted" && !life.ended)

/**
 * A session's mark and words in a list.
 * `theirs` names whose session it is when it is not the reader's own: its
 * agent then waits on them, and nothing there needs the reader.
 */
export const readingOf = (
	life: CodeLife,
	theirs?: string,
): Pick<WorkspaceRow, "status" | "activity"> => {
	switch (life._tag) {
		case "Starting": {
			return { status: "setup", activity: "Starting" }
		}
		case "NotStarted": {
			return { status: "stopped", activity: "Didn't start" }
		}
		case "Ended": {
			return { status: "stopped", activity: "Ended" }
		}
		// how its agent stood when the server last saw, as a machine's says how its agent stands
		case "Hosted": {
			return life.ended
				? { status: "stopped", activity: "Ended" }
				: standingReading(life.standing, theirs)
		}
		case "Running": {
			return standingReading(life.standing, theirs)
		}
	}
}

/** A session that will do nothing more: its terminal or its run is over. It leaves the live lists. */
export const isOver = (life: CodeLife): boolean =>
	life._tag === "Ended" || (life._tag === "Hosted" && life.ended)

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

/**
 * A session as a row. One of the reader's own says which tool or model runs it; one of
 * someone else's (`whose`, their name) says whose it is there instead.
 */
export const rowOf = (
	session: CodeSessionListed,
	now: number | null,
	whose?: string,
): WorkspaceRow => ({
	id: session.id,
	title: session.title || "Session",
	// on the host the model says what runs it; on a machine, its coding tool
	branch:
		whose ?? (session.model === null ? harnessLabel(session.harness) : modelLabel(session.model)),
	href: codeSessionHref(session.id),
	...readingOf(session.life, whose),
	age: ageOf(session.updatedAt, now),
})

/** A session's life in a word or two, as a chip says it beside the session's name. */
export const lifeWords = (life: CodeLife): string | null => {
	switch (life._tag) {
		case "Starting": {
			return "starting"
		}
		case "NotStarted": {
			return "didn't start"
		}
		case "Ended": {
			return "ended"
		}
		case "Hosted": {
			return life.ended ? "ended" : life.standing === "waiting" ? "needs its person" : life.standing
		}
		case "Running": {
			return life.standing === "waiting" ? "needs its person" : life.standing
		}
	}
}
