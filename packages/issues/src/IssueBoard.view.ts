import * as Domain from "@alchemy.run/domain"
import * as Effect from "effect/Effect"
import type * as DateTime from "effect/DateTime"
import * as Schema from "effect/Schema"
import { Session } from "@kira/core/Session.middleware"
import { Workspace, WORKSPACE } from "@kira/core/Workspace"
import { Issue } from "./Issue.aggregate.ts"
import { IssueId } from "./Issue.id.ts"
import { IssueCard } from "./IssueCard.ts"
import { foldCard } from "./IssueCard.fold.ts"
import type { IssueCardEvent } from "./IssueCard.fold.ts"

const BoardState = Schema.Struct({ issues: Schema.Record(IssueId, IssueCard) })
type BoardState = typeof BoardState.Type

/** The board after one of an issue's events: its card folded as every list folds it. */
const fold = (
	board: BoardState,
	event: IssueCardEvent,
	{ source, at }: { readonly source: { readonly id: IssueId }; readonly at: DateTime.Utc },
): BoardState => {
	const card = foldCard(board.issues[source.id], source.id, event, at)
	return card === undefined ? board : { issues: { ...board.issues, [source.id]: card } }
}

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
		IssueFiled: fold,
		IssueRenamed: fold,
		IssueDescribed: fold,
		IssueStatusSet: fold,
		IssuePrioritySet: fold,
		IssueAssigned: fold,
		IssueProjectSet: fold,
		IssueArchived: fold,
		IssueRestored: fold,
	},
}) {}

export const IssueBoardLive = IssueBoard.toLayer(Effect.succeed(Effect.fn(function* () {})))
