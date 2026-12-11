import * as Domain from "@alchemy.run/domain"
import * as Schema from "effect/Schema"
import { Email } from "@kira/core/Email"
import { Membership } from "@kira/core/Person/Membership.middleware"
import { Session } from "@kira/core/Session.middleware"
import { ProjectId } from "@kira/issues/Project.id"
import { Stamp } from "@kira/kit/Stamp"
import { CodeSessionId } from "./CodeSession.id.ts"
import { CheckfuSessionId, CodeHarness, CodeModel, CodeTitle } from "./CodeSession.values.ts"
import { CodeSessionAlreadyStarted, NotYourSession } from "./CodeSessionRejections.ts"

export class CodeSessionStarted extends Domain.Event("CodeSessionStarted", {
	owner: Email,
	title: CodeTitle,
	project: Schema.NullOr(ProjectId),
	harness: CodeHarness,
	model: CodeModel,
	checkfu: CheckfuSessionId,
	stamp: Stamp,
}) {}

/**
 * A person starts a coding session, on its own or for a project. The server sends this once
 * Checkfu has accepted the session. Sent again with the same id, it changes nothing.
 */
export class CodeSessionStart extends Domain.Command("CodeSessionStart", {
	middleware: [Session, Membership],
	input: {
		sessionId: CodeSessionId,
		title: CodeTitle,
		project: Schema.NullOr(ProjectId),
		harness: CodeHarness,
		model: CodeModel,
		checkfu: CheckfuSessionId,
	},
	events: [CodeSessionStarted],
	rejects: [CodeSessionAlreadyStarted, NotYourSession],
}) {}
