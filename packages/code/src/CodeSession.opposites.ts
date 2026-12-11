import { cannotBeUndone, undoneBy } from "@kira/kit/Opposite"
import type { Opposites } from "@kira/kit/Opposite"
import { CodeSessionId } from "./CodeSession.id.ts"
import {
	CodeSessionArchive,
	CodeSessionMove,
	CodeSessionRename,
	CodeSessionRestore,
} from "./CodeSessionEdit.command.ts"
import type {
	CodeSessionArchived,
	CodeSessionMoved,
	CodeSessionRenamed,
	CodeSessionRestored,
} from "./CodeSessionEdit.command.ts"
import type { CodeSessionAttached, CodeSessionFailedToStart } from "./CodeSessionRun.command.ts"
import type { CodeSessionPrompted, CodeSessionStarted } from "./CodeSessionStart.command.ts"

/** Each session event and what undoes it. */
export const CodeSessionOpposites = {
	CodeSessionStarted: undoneBy(
		(_: CodeSessionStarted, session) =>
			new CodeSessionArchive({ sessionId: CodeSessionId.make(session) }),
	),
	CodeSessionPrompted: cannotBeUndone<CodeSessionPrompted>(
		"A session's prompt is what it started from; archiving the session undoes the start.",
	),
	CodeSessionAttached: cannotBeUndone<CodeSessionAttached>(
		"A run that started on Checkfu cannot be unstarted; stop it from the session.",
	),
	CodeSessionFailedToStart: cannotBeUndone<CodeSessionFailedToStart>(
		"A failed start is a fact; trying again attaches a run and clears it.",
	),
	CodeSessionArchived: undoneBy(
		(_: CodeSessionArchived, session) =>
			new CodeSessionRestore({ sessionId: CodeSessionId.make(session) }),
	),
	CodeSessionRestored: undoneBy(
		(_: CodeSessionRestored, session) =>
			new CodeSessionArchive({ sessionId: CodeSessionId.make(session) }),
	),
	CodeSessionRenamed: undoneBy(
		(event: CodeSessionRenamed, session) =>
			new CodeSessionRename({
				sessionId: CodeSessionId.make(session),
				was: event.to.box,
				title: event.from,
			}),
	),
	CodeSessionMoved: undoneBy(
		(event: CodeSessionMoved, session) =>
			new CodeSessionMove({
				sessionId: CodeSessionId.make(session),
				was: event.to,
				project: event.from,
			}),
	),
} satisfies Opposites<
	| CodeSessionStarted
	| CodeSessionPrompted
	| CodeSessionAttached
	| CodeSessionFailedToStart
	| CodeSessionRenamed
	| CodeSessionMoved
	| CodeSessionArchived
	| CodeSessionRestored
>
