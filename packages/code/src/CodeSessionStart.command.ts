import * as Domain from "@alchemy.run/domain"
import * as Schema from "effect/Schema"
import { Email } from "@kira/core/Email"
import { Membership } from "@kira/core/Person/Membership.middleware"
import { Session } from "@kira/core/Session.middleware"
import { ProjectId } from "@kira/core/Project/Project.id"
import { Stamp } from "@kira/kit/Stamp"
import { CodeSessionId } from "./CodeSession.id.ts"
import {
	CheckfuSessionId,
	CodeHarness,
	CodeModel,
	CodePrompt,
	CodeTitle,
} from "./CodeSession.values.ts"
import { CodeSessionAlreadyStarted, CodeSessionNotYours } from "./CodeSessionRejections.ts"

export class CodeSessionStarted extends Domain.Event("CodeSessionStarted", {
	owner: Email,
	title: CodeTitle,
	project: Schema.NullOr(ProjectId),
	harness: CodeHarness,
	model: CodeModel,
	/** Sessions started before runs began in the background carry their run here. */
	checkfu: Schema.optionalKey(CheckfuSessionId),
	stamp: Stamp,
}) {}

/** The prompt a session started from. Recorded with the start; sessions from before it have none. */
export class CodeSessionPrompted extends Domain.Event("CodeSessionPrompted", {
	prompt: CodePrompt,
	stamp: Stamp,
}) {}

/**
 * A person starts a coding session, on its own or for a project. It is recorded at once; its run on
 * Checkfu starts after, and attaches with CodeSessionAttach. Sent again with the same id, it changes
 * nothing.
 */
export class CodeSessionStart extends Domain.Command("CodeSessionStart", {
	middleware: [Session, Membership],
	input: {
		sessionId: CodeSessionId,
		title: CodeTitle,
		prompt: CodePrompt,
		project: Schema.NullOr(ProjectId),
		harness: CodeHarness,
		model: CodeModel,
	},
	events: [CodeSessionStarted, CodeSessionPrompted],
	rejects: [CodeSessionAlreadyStarted, CodeSessionNotYours],
}) {}
