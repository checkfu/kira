import * as Domain from "@alchemy.run/domain"
import { Membership } from "@kira/core/Person/Membership.middleware"
import { Session } from "@kira/core/Session.middleware"
import { Archived } from "@kira/kit/Archived.rejection"
import { Stamp } from "@kira/kit/Stamp"
import { CodeSessionId } from "./CodeSession.id.ts"
import { CheckfuSessionId, CodeStartFailure } from "./CodeSession.values.ts"
import {
	CodeSessionAlreadyStarted,
	CodeSessionNotStarted,
	CodeSessionNotYours,
} from "./CodeSessionRejections.ts"

const runs = [
	CodeSessionNotStarted,
	CodeSessionNotYours,
	Archived,
	CodeSessionAlreadyStarted,
] as const

export class CodeSessionAttached extends Domain.Event("CodeSessionAttached", {
	checkfu: CheckfuSessionId,
	stamp: Stamp,
}) {}

/**
 * The session's run started on Checkfu. The server sends this once Checkfu accepts the run; sent
 * again with the same run, it changes nothing. A session's run never changes once attached.
 */
export class CodeSessionAttach extends Domain.Command("CodeSessionAttach", {
	middleware: [Session, Membership],
	input: { sessionId: CodeSessionId, checkfu: CheckfuSessionId },
	events: [CodeSessionAttached],
	rejects: runs,
}) {}

export class CodeSessionFailedToStart extends Domain.Event("CodeSessionFailedToStart", {
	reason: CodeStartFailure,
	stamp: Stamp,
}) {}

/** Checkfu did not start the session's run. Trying again attaches a run and clears this. */
export class CodeSessionFail extends Domain.Command("CodeSessionFail", {
	middleware: [Session, Membership],
	input: { sessionId: CodeSessionId, reason: CodeStartFailure },
	events: [CodeSessionFailedToStart],
	rejects: runs,
}) {}
