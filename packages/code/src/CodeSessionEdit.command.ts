import * as Domain from "@alchemy.run/domain"
import * as Schema from "effect/Schema"
import { Membership } from "@kira/core/Person/Membership.middleware"
import { Session } from "@kira/core/Session.middleware"
import { ProjectId } from "@kira/core/Project/Project.id"
import { Archived } from "@kira/kit/Archived.rejection"
import { Changed } from "@kira/kit/Changed.rejection"
import { Stamp } from "@kira/kit/Stamp"
import { TextReference } from "@kira/kit/Text"
import { CodeSessionId } from "./CodeSession.id.ts"
import { CodeTitle } from "./CodeSession.values.ts"
import { CodeSessionNotStarted, CodeSessionNotYours } from "./CodeSessionRejections.ts"

const edits = [CodeSessionNotStarted, CodeSessionNotYours, Archived, Changed] as const

export class CodeSessionRenamed extends Domain.Event("CodeSessionRenamed", {
	from: CodeTitle,
	to: CodeTitle,
	stamp: Stamp,
}) {}

export class CodeSessionRename extends Domain.Command("CodeSessionRename", {
	middleware: [Session, Membership],
	input: { sessionId: CodeSessionId, was: TextReference, title: CodeTitle },
	events: [CodeSessionRenamed],
	rejects: edits,
}) {}

export class CodeSessionMoved extends Domain.Event("CodeSessionMoved", {
	from: Schema.NullOr(ProjectId),
	to: Schema.NullOr(ProjectId),
	stamp: Stamp,
}) {}

/** Put the session under a project, or under none. */
export class CodeSessionMove extends Domain.Command("CodeSessionMove", {
	middleware: [Session, Membership],
	input: {
		sessionId: CodeSessionId,
		was: Schema.NullOr(ProjectId),
		project: Schema.NullOr(ProjectId),
	},
	events: [CodeSessionMoved],
	rejects: edits,
}) {}

export class CodeSessionArchived extends Domain.Event("CodeSessionArchived", { stamp: Stamp }) {}

export class CodeSessionArchive extends Domain.Command("CodeSessionArchive", {
	middleware: [Session, Membership],
	input: { sessionId: CodeSessionId },
	events: [CodeSessionArchived],
	rejects: [CodeSessionNotStarted, CodeSessionNotYours],
}) {}

export class CodeSessionRestored extends Domain.Event("CodeSessionRestored", { stamp: Stamp }) {}

export class CodeSessionRestore extends Domain.Command("CodeSessionRestore", {
	middleware: [Session, Membership],
	input: { sessionId: CodeSessionId },
	events: [CodeSessionRestored],
	rejects: [CodeSessionNotStarted, CodeSessionNotYours],
}) {}
