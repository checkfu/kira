import * as Domain from "@alchemy.run/domain"
import * as Effect from "effect/Effect"
import * as Optic from "effect/Optic"
import * as Schema from "effect/Schema"
import { Session } from "@kira/core/Session.middleware"
import { Workspace, WORKSPACE } from "@kira/core/Workspace"
import { Issue } from "./Issue.aggregate.ts"
import { IssueId } from "./Issue.id.ts"
import { IssueCard } from "./IssueCard.ts"

const BoardState = Schema.Struct({ issues: Schema.Record(IssueId, IssueCard) })
type BoardState = typeof BoardState.Type

const card = (id: IssueId) => Optic.id<BoardState>().key("issues").at(id)

export class IssueBoard extends Domain.View("IssueBoard", {
	from: [Issue],
	// 1: cards carry their project.
	version: 1,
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
					counter: event.counter,
					number: event.number,
					title: event.title,
					status: event.status,
					priority: event.priority,
					assignee: event.assignee,
					project: null,
					archived: false,
					filedAt: at,
					updatedAt: at,
				},
			},
		}),
		IssueRenamed: (board, event, { source, at }) =>
			card(source.id).modify((c) => ({ ...c, title: event.to, updatedAt: at }))(board),
		IssueDescribed: (board, _, { source, at }) =>
			card(source.id).modify((c) => ({ ...c, updatedAt: at }))(board),
		IssueStatusSet: (board, event, { source, at }) =>
			card(source.id).modify((c) => ({ ...c, status: event.to, updatedAt: at }))(board),
		IssuePrioritySet: (board, event, { source, at }) =>
			card(source.id).modify((c) => ({ ...c, priority: event.to, updatedAt: at }))(board),
		IssueAssigned: (board, event, { source, at }) =>
			card(source.id).modify((c) => ({ ...c, assignee: event.to, updatedAt: at }))(board),
		IssueProjectSet: (board, event, { source, at }) =>
			card(source.id).modify((c) => ({ ...c, project: event.to, updatedAt: at }))(board),
		IssueArchived: (board, _, { source, at }) =>
			card(source.id).modify((c) => ({ ...c, archived: true, updatedAt: at }))(board),
		IssueRestored: (board, _, { source, at }) =>
			card(source.id).modify((c) => ({ ...c, archived: false, updatedAt: at }))(board),
	},
}) {}

export const IssueBoardLive = IssueBoard.toLayer(Effect.succeed(Effect.fn(function* () {})))
