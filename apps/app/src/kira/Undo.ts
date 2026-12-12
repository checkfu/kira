import { Api } from "@kira/board/Api"
import { AgentId } from "@kira/board/Agents"
import { GoBackLine } from "@kira/board/GoBack"
import { UndoGroup, UndoRun } from "@kira/board/Sessions"
import { Id } from "@kira/board/Values"
import { Clock, pipe, Effect, Layer, Schema } from "effect"
import { Command, UiRpc } from "effect/ui"
import { KiraClient, withClient, Failure, and, held, refreshed } from "./Client.ts"
import { IssueCounts, IssueGet, ProjectGet, Issues, Projects } from "./Issues.ts"
import { CodeGet, CodeSessions } from "./Code.ts"
import { ImportsOf } from "./Imports.ts"

/** What going back to just after one of a record's changes would set, field by field. */
export class GoBackPlanOf extends UiRpc.QueryService<GoBackPlanOf>()("kira/GoBackPlan", {
	group: Api,
	client: KiraClient,
	tag: "GoBackPlan",
	staleTime: "0 seconds",
}) {}

/** Sets a record back to how it was just after one of its changes: each field its own undoable change. */
export class GoBackTo extends Command.Service<GoBackTo>()("kira/GoBackTo", {
	args: { type: Schema.Literals(["issue", "project"]), id: Id, seq: Schema.Int },
	success: Schema.Array(GoBackLine),
	error: Failure,
	invalidates: () => [Issues, IssueCounts, Projects, IssueGet, ProjectGet, GoBackPlanOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ type, id, seq }) =>
					UiRpc.wrap(keyed((key) => client.GoBack({ type, id, seq, key }))),
		),
	)
}

export class UndoChange extends Command.Service<UndoChange>()("kira/UndoChange", {
	args: { seq: Schema.Int },
	success: Schema.Struct({ type: Schema.String, record: Schema.String }),
	error: Failure,
	invalidates: () => [
		Issues,
		IssueCounts,
		Projects,
		IssueGet,
		ProjectGet,
		CodeSessions,
		CodeGet,
		SessionsOf,
		SessionChangesOf,
	],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ seq }) =>
					UiRpc.wrap(keyed((key) => client.Undo({ seq, key }))),
		),
	)
}

/** Agents' sessions: what each connected agent changed in one day. */
export class SessionsOf extends UiRpc.QueryService<SessionsOf>()("kira/Sessions", {
	group: Api,
	client: KiraClient,
	tag: "Sessions",
	staleTime: "10 seconds",
}) {}

/** Marks a session looked at, or not: it shows as reviewed until its agent changes something more. */
export class ReviewSession extends UiRpc.CommandService<ReviewSession>()("kira/ReviewSession", {
	group: Api,
	client: KiraClient,
	tag: "SessionReview",
	invalidates: () => [SessionsOf],
}) {}

/** What one agent's session changed, in order, each line with the issue or project it is on. */
export class SessionChangesOf extends UiRpc.QueryService<SessionChangesOf>()(
	"kira/SessionChanges",
	{
		group: Api,
		client: KiraClient,
		tag: "SessionChanges",
		staleTime: "10 seconds",
	},
) {}

/** Puts back everything one agent's session changed that still stands. */
/** What Undo all would do to a session, line by line, without doing it. */
export class PlanSessionUndo extends Command.Service<PlanSessionUndo>()("kira/PlanSessionUndo", {
	args: { agent: AgentId, day: Schema.String },
	success: UndoRun,
	error: Failure,
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) =>
				({ agent, day }) =>
					UiRpc.wrap(client.SessionUndoPlan({ agent, day })),
		),
	)
}

export class UndoSession extends Command.Service<UndoSession>()("kira/UndoSession", {
	args: { agent: AgentId, day: Schema.String },
	success: UndoRun,
	error: Failure,
	invalidates: () => [
		SessionsOf,
		SessionChangesOf,
		Issues,
		IssueCounts,
		Projects,
		IssueGet,
		ProjectGet,
		CodeSessions,
		CodeGet,
	],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ agent, day }) =>
					UiRpc.wrap(keyed((key) => client.SessionUndo({ agent, day, key }))),
		),
	)
}

/** The lines a group undo would take, oldest first: one person's or agent's changes in a window. */
export class GroupChangesOf extends UiRpc.QueryService<GroupChangesOf>()("kira/GroupChanges", {
	group: Api,
	client: KiraClient,
	tag: "GroupChanges",
	staleTime: "0 seconds",
}) {}

/** What undoing a group would do, line by line, without doing it. */
export class PlanGroupUndo extends Command.Service<PlanGroupUndo>()("kira/PlanGroupUndo", {
	args: { group: UndoGroup },
	success: UndoRun,
	error: Failure,
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) =>
				({ group }) =>
					UiRpc.wrap(client.GroupUndoPlan({ group })),
		),
	)
}

/**
 * Puts back what a group changed that still stands. Answers with the undo's
 * key too: undoing `{undo: key}` puts back what this undo did.
 */
export class UndoGroupRun extends Command.Service<UndoGroupRun>()("kira/UndoGroupRun", {
	args: { group: UndoGroup },
	success: Schema.Struct({ run: UndoRun, key: Schema.String }),
	error: Failure,
	invalidates: () => [
		GroupChangesOf,
		SessionsOf,
		Issues,
		IssueCounts,
		Projects,
		IssueGet,
		ProjectGet,
		ImportsOf,
	],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ group }) =>
					UiRpc.wrap(
						keyed((key) =>
							client.GroupUndo({ group, key }).pipe(Effect.map((run) => ({ run, key }))),
						),
					),
		),
	)
}

export class UndoLastChange extends Command.Service<UndoLastChange>()("kira/UndoLastChange", {
	args: {},
	success: Schema.Struct({ type: Schema.String, record: Schema.String }),
	error: Failure,
	invalidates: () => [Issues, IssueCounts, Projects, IssueGet, ProjectGet, CodeSessions, CodeGet],
}) {
	// Ctrl+Z reaches back no further than when this page opened: the clock is read once, as the
	// layer is built, which is as the app starts.
	static readonly layer = Layer.unwrap(
		Effect.map(Clock.currentTimeMillis, (opened) =>
			this.toLayer(
				withClient(
					(client, keyed) => () =>
						UiRpc.wrap(keyed((key) => client.UndoLast({ since: Math.floor(opened), key }))),
				),
			),
		),
	)
}

/** This file's services, history: undo, going back, agents' sessions. */
export const UndoData = pipe(
	// read again by a refresh
	refreshed(GoBackPlanOf),
	and(refreshed(SessionsOf)),
	and(refreshed(SessionChangesOf)),
	and(refreshed(GroupChangesOf)),
	// the rest: commands
	and(held(GoBackTo)),
	and(held(UndoChange)),
	and(held(ReviewSession)),
	and(held(PlanSessionUndo)),
	and(held(UndoSession)),
	and(held(PlanGroupUndo)),
	and(held(UndoGroupRun)),
	and(held(UndoLastChange)),
)
