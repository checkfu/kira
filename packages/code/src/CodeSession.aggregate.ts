import * as Domain from "@alchemy.run/domain"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { Email } from "@kira/core/Email"
import { ProjectId } from "@kira/core/Project/Project.id"
import { Archived } from "@kira/kit/Archived.rejection"
import { Changed } from "@kira/kit/Changed.rejection"
import { CurrentStamp } from "@kira/kit/Stamp"
import type { Stamp } from "@kira/kit/Stamp"
import { TextReference } from "@kira/kit/Text"
import { CodeSessionId } from "./CodeSession.id.ts"
import { CheckfuSessionId, CodeHarness, CodeModel, CodeStartFailure } from "./CodeSession.values.ts"
import {
	CodeSessionArchive,
	CodeSessionArchived,
	CodeSessionMove,
	CodeSessionMoved,
	CodeSessionRename,
	CodeSessionRenamed,
	CodeSessionRestore,
	CodeSessionRestored,
} from "./CodeSessionEdit.command.ts"
import {
	CodeSessionAlreadyStarted,
	CodeSessionNotStarted,
	CodeSessionNotYours,
} from "./CodeSessionRejections.ts"
import {
	CodeSessionAttach,
	CodeSessionAttached,
	CodeSessionFail,
	CodeSessionFailedToStart,
} from "./CodeSessionRun.command.ts"
import {
	CodeSessionPrompted,
	CodeSessionStart,
	CodeSessionStarted,
} from "./CodeSessionStart.command.ts"

const SessionFields = {
	owner: Email,
	title: TextReference,
	project: Schema.NullOr(ProjectId),
	harness: CodeHarness,
	model: CodeModel,
	/** What the session started from; null for sessions from before prompts were kept. */
	prompt: Schema.NullOr(TextReference).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** Its run on Checkfu, once one started. */
	checkfu: Schema.NullOr(CheckfuSessionId),
	/** Why its last start failed, until a run attaches. */
	failure: Schema.NullOr(CodeStartFailure).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(null)),
	),
}

const Open = Schema.TaggedStruct("Open", SessionFields)
type Open = typeof Open.Type

export const CodeSessionState = Schema.Union([
	Schema.TaggedStruct("Absent", {}),
	Open,
	Schema.TaggedStruct("Archived", SessionFields),
])
export type CodeSessionState = typeof CodeSessionState.Type

/** Whom a stamp acts for: the person, or the person an agent acts for. */
const personOf = (stamp: Stamp) => stamp.for ?? stamp.by

/** The session, if this caller may edit it: it exists, is theirs, and is not archived. */
const openFor = (
	session: CodeSessionState,
	stamp: Stamp,
): Open | CodeSessionNotStarted | CodeSessionNotYours | Archived =>
	session._tag === "Absent"
		? new CodeSessionNotStarted()
		: session.owner !== personOf(stamp)
			? new CodeSessionNotYours()
			: session._tag === "Archived"
				? new Archived()
				: session

const edited = (session: CodeSessionState, change: Partial<Open>): CodeSessionState =>
	session._tag === "Open" ? { ...session, ...change } : session

export class CodeSession extends Domain.Aggregate("CodeSession", {
	id: CodeSessionId,
	state: CodeSessionState,
	initial: { _tag: "Absent" },
	invariants: {
		AnAttachedRunHasNoFailure: (session) =>
			session._tag === "Absent" || session.checkfu === null || session.failure === null,
	},
	transitions: {
		NothingIsLost: ({ before, after }) => before._tag === "Absent" || after._tag !== "Absent",
		TheOwnerNeverChanges: ({ before, after }) =>
			before._tag === "Absent" || (after._tag !== "Absent" && after.owner === before.owner),
		ItsCheckfuSessionNeverChanges: ({ before, after }) =>
			before._tag === "Absent" ||
			before.checkfu === null ||
			(after._tag !== "Absent" && after.checkfu === before.checkfu),
		ArchivedIsFrozen: ({ before, command, events }) =>
			before._tag !== "Archived" || events.length === 0 || command._tag === "CodeSessionRestore",
		WasGuardsTheWrite: ({ before, command, events }) =>
			events.length === 0 ||
			before._tag !== "Open" ||
			((command._tag !== "CodeSessionRename" || before.title === command.was) &&
				(command._tag !== "CodeSessionMove" || before.project === command.was)),
	},
	commands: [
		CodeSessionStart,
		CodeSessionAttach,
		CodeSessionFail,
		CodeSessionRename,
		CodeSessionMove,
		CodeSessionArchive,
		CodeSessionRestore,
	],
	keyOf: (command) => command.sessionId,
	decide: {
		CodeSessionStart: Effect.fn(function* (session, command) {
			const stamp = yield* CurrentStamp
			const owner = Email.make(personOf(stamp))
			if (session._tag !== "Absent") {
				if (session.owner !== owner) {
					return yield* new CodeSessionNotYours()
				}
				return []
			}
			return [
				new CodeSessionStarted({
					owner,
					title: command.title,
					project: command.project,
					harness: command.harness,
					model: command.model,
					stamp,
				}),
				new CodeSessionPrompted({ prompt: command.prompt, stamp }),
			]
		}),
		CodeSessionAttach: Effect.fn(function* (session, command) {
			const stamp = yield* CurrentStamp
			const open = openFor(session, stamp)
			if (open._tag !== "Open") {
				return yield* open
			}
			if (open.checkfu !== null) {
				return open.checkfu === command.checkfu ? [] : yield* new CodeSessionAlreadyStarted()
			}
			return [new CodeSessionAttached({ checkfu: command.checkfu, stamp })]
		}),
		CodeSessionFail: Effect.fn(function* (session, command) {
			const stamp = yield* CurrentStamp
			const open = openFor(session, stamp)
			if (open._tag !== "Open") {
				return yield* open
			}
			if (open.checkfu !== null) {
				return yield* new CodeSessionAlreadyStarted()
			}
			return open.failure === command.reason
				? []
				: [new CodeSessionFailedToStart({ reason: command.reason, stamp })]
		}),
		CodeSessionRename: Effect.fn(function* (session, command) {
			const stamp = yield* CurrentStamp
			const open = openFor(session, stamp)
			if (open._tag !== "Open") {
				return yield* open
			}
			if (open.title !== command.was) {
				return yield* new Changed({ found: open.title })
			}
			return open.title === command.title.box
				? []
				: [
						new CodeSessionRenamed({
							from: { subject: command.sessionId, box: open.title },
							to: command.title,
							stamp,
						}),
					]
		}),
		CodeSessionMove: Effect.fn(function* (session, command) {
			const stamp = yield* CurrentStamp
			const open = openFor(session, stamp)
			if (open._tag !== "Open") {
				return yield* open
			}
			if (open.project !== command.was) {
				return yield* new Changed({ found: open.project })
			}
			return open.project === command.project
				? []
				: [new CodeSessionMoved({ from: open.project, to: command.project, stamp })]
		}),
		CodeSessionArchive: Effect.fn(function* (session) {
			const stamp = yield* CurrentStamp
			if (session._tag === "Absent") {
				return yield* new CodeSessionNotStarted()
			}
			if (session.owner !== personOf(stamp)) {
				return yield* new CodeSessionNotYours()
			}
			return session._tag === "Archived" ? [] : [new CodeSessionArchived({ stamp })]
		}),
		CodeSessionRestore: Effect.fn(function* (session) {
			const stamp = yield* CurrentStamp
			if (session._tag === "Absent") {
				return yield* new CodeSessionNotStarted()
			}
			if (session.owner !== personOf(stamp)) {
				return yield* new CodeSessionNotYours()
			}
			return session._tag === "Open" ? [] : [new CodeSessionRestored({ stamp })]
		}),
	},
	evolve: {
		CodeSessionStarted: (_, event) => ({
			_tag: "Open" as const,
			owner: event.owner,
			title: event.title.box,
			project: event.project,
			harness: event.harness,
			model: event.model,
			prompt: null,
			checkfu: event.checkfu ?? null,
			failure: null,
		}),
		CodeSessionPrompted: (session, event) => edited(session, { prompt: event.prompt.box }),
		CodeSessionAttached: (session, event) =>
			edited(session, { checkfu: event.checkfu, failure: null }),
		CodeSessionFailedToStart: (session, event) => edited(session, { failure: event.reason }),
		CodeSessionRenamed: (session, event) => edited(session, { title: event.to.box }),
		CodeSessionMoved: (session, event) => edited(session, { project: event.to }),
		CodeSessionArchived: (session) =>
			session._tag === "Open" ? { ...session, _tag: "Archived" as const } : session,
		CodeSessionRestored: (session) =>
			session._tag === "Archived" ? { ...session, _tag: "Open" as const } : session,
	},
}) {}
