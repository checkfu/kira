import { Api, Undone, UndoInside } from "@kira/board/Api"
import { BotId } from "@kira/board/Bots"
import { BotDid, TIMELINE_MOST, TimelineAsked, TimeSpan } from "@kira/board/BotTimeline"
import { GoBackLine, Reviewed } from "@kira/board/GoBack"
import { GroupAction, UndoRun } from "@kira/board/Sessions"
import { Id } from "@kira/board/Values"
import { Clock, Effect, Layer, Schema } from "effect"
import { UiRpc } from "effect/ui"
import { AppCommand } from "../AppCommand.ts"
import { DAY } from "../Dates.ts"
import { KiraClient, withClient, Failure, together, held, refreshed } from "./Client.ts"
import { IssueCounts, IssueGet, ProjectGet, Issues, Projects } from "./Issues.ts"
import { CodeGet, CodeSessions } from "./Code.ts"
import { CodeNotesOf } from "./CodeNotes.ts"
import { Canvas, CanvasAgentEdits, CanvasVersions } from "./Designs.ts"
import { DocEditsOf, DocGet, Docs } from "./Docs.ts"
import { ImportsOf } from "./Imports.ts"
import { HostedBots } from "./HostedBots.ts"
import { SharedNoteOf, SharedNotesOf } from "./SharedNotes.ts"
import { SkillOf, SkillsOf } from "./Skills.ts"
import { RowOf, RowsOf, TableOf, TablesOf } from "./Tables.ts"

/** What going back to just after one of a record's changes would set, field by field. */
export class GoBackPlanOf extends UiRpc.QueryService<GoBackPlanOf>()("kira/GoBackPlan", {
	group: Api,
	client: KiraClient,
	tag: "GoBackPlan",
	staleTime: "0 seconds",
}) {}

/** Sets a record back to how it was just after one of its changes: each field its own undoable change. */
export class GoBackTo extends AppCommand.Service<GoBackTo>()("kira/GoBackTo", {
	args: { type: Schema.Literals(["issue", "project"]), id: Id, reviewed: Reviewed },
	success: Schema.Array(GoBackLine),
	error: Failure,
	invalidates: () => [Issues, IssueCounts, Projects, IssueGet, ProjectGet, GoBackPlanOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ type, id, reviewed }) =>
					UiRpc.wrap(keyed((key) => client.GoBack({ type, id, reviewed, key }))),
		),
	)
}

export class UndoChange extends AppCommand.Service<UndoChange>()("kira/UndoChange", {
	args: { seq: Schema.Int },
	success: Undone,
	error: Failure,
	invalidates: () => [
		Issues,
		IssueCounts,
		Projects,
		IssueGet,
		ProjectGet,
		CodeSessions,
		CodeGet,
		CodeNotesOf,
		SessionsOf,
		SessionChangesOf,
		GroupChangesOf,
		BotTimelineOf,
		Docs,
		DocGet,
		DocEditsOf,
		Canvas,
		CanvasVersions,
		TablesOf,
		TableOf,
		RowsOf,
		RowOf,
		CanvasAgentEdits,
		SharedNotesOf,
		SharedNoteOf,
		SkillsOf,
		SkillOf,
		HostedBots,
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

/** Bots' sessions: what each connected bot changed in one day. */
export class SessionsOf extends UiRpc.QueryService<SessionsOf>()("kira/Sessions", {
	group: Api,
	client: KiraClient,
	tag: "Sessions",
	staleTime: "10 seconds",
}) {}

/** Marks a session looked at, or not: it shows as reviewed until its bot changes something more. */
export class ReviewSession extends UiRpc.CommandService<ReviewSession>()("kira/ReviewSession", {
	group: Api,
	client: KiraClient,
	tag: "SessionReview",
	invalidates: () => [SessionsOf],
}) {}

/** What one bot's session changed, in order, each line with the issue or project it is on. */
export class SessionChangesOf extends UiRpc.QueryService<SessionChangesOf>()(
	"kira/SessionChanges",
	{
		group: Api,
		client: KiraClient,
		tag: "SessionChanges",
		staleTime: "10 seconds",
	},
) {}

/** Everything one of the caller's bots did, newest first: its runs, changes, refusals and asks. */
export class BotTimelineOf extends UiRpc.QueryService<BotTimelineOf>()("kira/BotTimeline", {
	group: Api,
	client: KiraClient,
	tag: "BotTimeline",
	staleTime: "10 seconds",
}) {}

/** Has a file a bot wrote on its person's computer put back as it was. */
export class PutBackOnMachine extends UiRpc.CommandService<PutBackOnMachine>()(
	"kira/PutBackOnMachine",
	{
		group: Api,
		client: KiraClient,
		tag: "MachineActPutBack",
		invalidates: () => [BotTimelineOf],
	},
) {}

/** Every line of a span of time, however many reads it takes: what a file of it holds. */
export class ReadTimeline extends AppCommand.Service<ReadTimeline>()("kira/ReadTimeline", {
	args: {
		bot: TimelineAsked.fields.bot,
		kind: TimelineAsked.fields.kind,
		/** the span, or how many days back from now */
		over: Schema.Union([TimeSpan, Schema.Struct({ days: Schema.Int })]),
	},
	success: Schema.Array(BotDid),
	error: Failure,
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) =>
				({ over, ...asked }) =>
					Effect.gen(function* () {
						const all = new Map<string, BotDid>()
						const now = yield* Clock.currentTimeMillis
						const span = "days" in over ? { from: now - over.days * DAY, until: now + 1 } : over
						let { until } = span
						while (true) {
							const page = yield* client.BotTimeline({
								asked: { ...asked, span: { from: span.from, until }, take: TIMELINE_MOST },
							})
							const before = all.size
							for (const did of page.did) {
								all.set(did.id, did)
							}
							const oldest = page.did.at(-1)
							if (!page.more || oldest === undefined) {
								return [...all.values()]
							}
							// the oldest moment again, where a read may have stopped half way; past it once it is read
							until = all.size === before ? oldest.at : oldest.at + 1
						}
					}).pipe(UiRpc.wrap),
		),
	)
}

/** What Undo all would do to a session, line by line, without doing it. */
export class PlanSessionUndo extends UiRpc.CommandService<PlanSessionUndo>()(
	"kira/PlanSessionUndo",
	{
		group: Api,
		client: KiraClient,
		tag: "SessionUndoPlan",
	},
) {}

export class UndoSession extends AppCommand.Service<UndoSession>()("kira/UndoSession", {
	args: { bot: BotId, day: Schema.String },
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
		CodeNotesOf,
	],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ bot, day }) =>
					UiRpc.wrap(keyed((key) => client.SessionUndo({ bot, day, key }))),
		),
	)
}

/** The lines a group undo would take, oldest first: one person's or bot's changes in a window. */
export class GroupChangesOf extends UiRpc.QueryService<GroupChangesOf>()("kira/GroupChanges", {
	group: Api,
	client: KiraClient,
	tag: "GroupChanges",
	staleTime: "0 seconds",
}) {}

/** What undoing a group would do, line by line, without doing it. */
export class PlanGroupUndo extends UiRpc.CommandService<PlanGroupUndo>()("kira/PlanGroupUndo", {
	group: Api,
	client: KiraClient,
	tag: "GroupUndoPlan",
}) {}

/**
 * Puts back what a group changed that still stands. Answers with the undo's
 * key too: undoing `{undo: key}` puts back what this undo did.
 */
export class UndoGroupRun extends AppCommand.Service<UndoGroupRun>()("kira/UndoGroupRun", {
	args: { action: GroupAction },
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
				({ action }) =>
					UiRpc.wrap(
						keyed((key) =>
							client.GroupUndo({ action, key }).pipe(Effect.map((run) => ({ run, key }))),
						),
					),
		),
	)
}

export class UndoLastChange extends AppCommand.Service<UndoLastChange>()("kira/UndoLastChange", {
	/** `inside`: only the changes made to that one thing */
	args: { inside: Schema.optional(UndoInside) },
	success: Undone,
	error: Failure,
	invalidates: () => [
		Issues,
		IssueCounts,
		Projects,
		IssueGet,
		ProjectGet,
		CodeSessions,
		CodeGet,
		CodeNotesOf,
		Docs,
		DocGet,
		DocEditsOf,
		Canvas,
		CanvasVersions,
		TablesOf,
		TableOf,
		RowsOf,
		RowOf,
	],
}) {
	// Ctrl+Z reaches back no further than when this page opened: the clock is read once, as the
	// layer is built, which is as the app starts.
	static readonly layer = Layer.unwrap(
		Effect.map(Clock.currentTimeMillis, (opened) =>
			this.toLayer(
				withClient(
					(client, keyed) =>
						({ inside }) =>
							UiRpc.wrap(
								keyed((key) =>
									client.UndoLast({
										since: Math.floor(opened),
										...(inside === undefined ? {} : { inside }),
										key,
									}),
								),
							),
				),
			),
		),
	)
}

/** This file's services, history: undo, going back, bots' sessions. */
export const UndoData = together(
	// read again by a refresh
	refreshed(GoBackPlanOf, "GoBackPlan"),
	refreshed(SessionsOf, "Sessions"),
	refreshed(SessionChangesOf, "SessionChanges"),
	refreshed(BotTimelineOf, "BotTimeline"),
	refreshed(GroupChangesOf, "GroupChanges"),
	// the rest: commands
	together(held(ReadTimeline), held(PutBackOnMachine)),
	held(GoBackTo),
	held(UndoChange),
	held(ReviewSession),
	held(PlanSessionUndo),
	held(UndoSession),
	held(PlanGroupUndo),
	held(UndoGroupRun),
	held(UndoLastChange),
)
