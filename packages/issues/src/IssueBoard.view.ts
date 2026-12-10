import * as Domain from "@alchemy.run/domain"
import * as Effect from "effect/Effect"
import * as Optic from "effect/Optic"
import * as Schema from "effect/Schema"
import { Session } from "@kira/kernel/Session.middleware"
import { Workspace, WORKSPACE } from "@kira/kernel/Workspace"
import { Issue } from "./Issue.aggregate.ts"
import { IssueId } from "./Issue.id.ts"
import { IssueCard } from "./IssueCard.ts"

const BoardState = Schema.Struct({ issues: Schema.Record(IssueId, IssueCard) })
type BoardState = typeof BoardState.Type

const card = (id: IssueId) => Optic.id<BoardState>().key("issues").at(id)

export class IssueBoard extends Domain.View("IssueBoard", {
	from: [Issue],
	key: Workspace,
	middleware: [Session],
	keyOf: { Issue: () => WORKSPACE },
	state: BoardState,
	initial: { issues: {} },
	evolve: {
		IssueFiled: (board, event, { source, at }) => ({
			issues: {
				...board.issues,
				[source.id]: {
					id: source.id,
					team: event.team,
					number: event.number,
					title: event.title,
					status: event.status,
					priority: event.priority,
					assignee: event.assignee,
					filedAt: at,
					updatedAt: at,
				},
			},
		}),
		IssueRenamed: (board, event, { source, at }) =>
			card(source.id).modify((c) => ({ ...c, title: event.to, updatedAt: at }))(board),
		IssueDescribed: (board, _, { source, at }) =>
			card(source.id).modify((c) => ({ ...c, updatedAt: at }))(board),
		IssueMoved: (board, event, { source, at }) =>
			card(source.id).modify((c) => ({ ...c, status: event.to, updatedAt: at }))(board),
		IssuePrioritized: (board, event, { source, at }) =>
			card(source.id).modify((c) => ({ ...c, priority: event.to, updatedAt: at }))(board),
		IssueAssigned: (board, event, { source, at }) =>
			card(source.id).modify((c) => ({ ...c, assignee: event.to, updatedAt: at }))(board),
	},
}) {}

export const IssueBoardLive = IssueBoard.toLayer(Effect.succeed(Effect.fn(function* () {})))
