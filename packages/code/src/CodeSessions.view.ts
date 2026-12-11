import * as Domain from "@alchemy.run/domain"
import * as Effect from "effect/Effect"
import * as Optic from "effect/Optic"
import * as Schema from "effect/Schema"
import { Email } from "@kira/core/Email"
import { Session } from "@kira/core/Session.middleware"
import { Workspace, WORKSPACE } from "@kira/core/Workspace"
import { ProjectId } from "@kira/issues/Project.id"
import { CodeSession } from "./CodeSession.aggregate.ts"
import { CodeSessionId } from "./CodeSession.id.ts"
import { CheckfuSessionId, CodeHarness, CodeModel, CodeTitle } from "./CodeSession.values.ts"

/** One session in the Code list. The title is sealed; the screen opens it. */
export const CodeSessionCard = Schema.Struct({
	id: CodeSessionId,
	owner: Email,
	title: CodeTitle,
	project: Schema.NullOr(ProjectId),
	harness: CodeHarness,
	model: CodeModel,
	checkfu: CheckfuSessionId,
	archived: Schema.Boolean,
	createdAt: Schema.DateTimeUtc,
	updatedAt: Schema.DateTimeUtc,
})
export type CodeSessionCard = typeof CodeSessionCard.Type

const SessionsState = Schema.Struct({ sessions: Schema.Record(CodeSessionId, CodeSessionCard) })
type SessionsState = typeof SessionsState.Type

const card = (id: CodeSessionId) => Optic.id<SessionsState>().key("sessions").at(id)

/** Every coding session in the workspace. Each person's screen shows their own. */
export class CodeSessions extends Domain.View("CodeSessions", {
	from: [CodeSession],
	key: Workspace,
	middleware: [Session],
	keyOf: { CodeSession: () => WORKSPACE },
	state: SessionsState,
	initial: { sessions: {} },
	evolve: {
		CodeSessionStarted: (list, event, { source, at }) => ({
			sessions: {
				...list.sessions,
				[source.id]: {
					id: source.id,
					owner: event.owner,
					title: event.title,
					project: event.project,
					harness: event.harness,
					model: event.model,
					checkfu: event.checkfu,
					archived: false,
					createdAt: at,
					updatedAt: at,
				},
			},
		}),
		CodeSessionRenamed: (list, event, { source, at }) =>
			card(source.id).modify((c) => ({ ...c, title: event.to, updatedAt: at }))(list),
		CodeSessionMoved: (list, event, { source, at }) =>
			card(source.id).modify((c) => ({ ...c, project: event.to, updatedAt: at }))(list),
		CodeSessionArchived: (list, _, { source, at }) =>
			card(source.id).modify((c) => ({ ...c, archived: true, updatedAt: at }))(list),
		CodeSessionRestored: (list, _, { source, at }) =>
			card(source.id).modify((c) => ({ ...c, archived: false, updatedAt: at }))(list),
	},
}) {}

export const CodeSessionsLive = CodeSessions.toLayer(Effect.succeed(Effect.fn(function* () {})))
