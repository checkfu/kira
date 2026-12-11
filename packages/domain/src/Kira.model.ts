import * as Domain from "@alchemy.run/domain"
import * as Layer from "effect/Layer"
import { Task } from "../../tasks/src/Task.aggregate.ts"
import { TaskAssignment } from "../../tasks/src/TaskAssignment.decision.ts"
import {
	TaskCards,
	TaskCardsLive,
	TaskCardStoreInMemory,
} from "../../tasks/src/TaskCards.projection.ts"
import {
	ProjectCards,
	ProjectCardsLive,
	ProjectCardStoreInMemory,
} from "../../core/src/Project/ProjectCards.projection.ts"
import {
	TaskProjectSearch,
	TaskProjectSearchLive,
} from "../../tasks/src/TaskProjectSearch.query.ts"
import {
	TaskCounts,
	TaskCountsLive,
	TaskSearch,
	TaskSearchLive,
} from "../../tasks/src/TaskSearch.query.ts"
import { TaskPulse, TaskPulseLive } from "../../tasks/src/TaskPulse.view.ts"
import { TaskDetail, TaskDetailLive } from "../../tasks/src/TaskDetail.view.ts"
import { TaskFiling } from "../../tasks/src/TaskFiling.decision.ts"
import { TaskImporting } from "../../tasks/src/TaskImporting.decision.ts"
import { TaskProjecting } from "../../tasks/src/TaskProjecting.decision.ts"
import { ProjectCreation } from "../../core/src/Project/ProjectCreation.decision.ts"
import { ProjectDetail, ProjectDetailLive } from "../../core/src/Project/ProjectDetail.view.ts"
import { ProjectLeading } from "../../core/src/Project/ProjectLeading.decision.ts"
import { Projects, ProjectsLive } from "../../core/src/Project/Projects.view.ts"
import { Counter } from "../../core/src/Counter/Counter.aggregate.ts"
import { OpenTexts, OpenTextsLive } from "../../core/src/OpenTexts.query.ts"
import { Agents, AgentsLive } from "../../core/src/Agent/Agents.view.ts"
import { Directory, DirectoryLive } from "../../core/src/Person/Directory.view.ts"
import {
	WorkspaceProfile,
	WorkspaceProfileLive,
} from "../../core/src/Workspace/WorkspaceProfile.view.ts"
import { CodeSessions, CodeSessionsLive } from "../../code/src/CodeSessions.view.ts"
import * as Effect from "effect/Effect"
import { HistoryInMemory } from "../../core/src/History/HistoryStore.ts"
import { Events, EventsLive } from "../../core/src/History/Events.query.ts"
import { Pulse, PulseLive } from "../../core/src/History/Pulse.query.ts"
import { Trace, TraceLive } from "../../core/src/History/Trace.query.ts"
import { ProjectRecords } from "../../core/src/Project/ProjectRecords.ts"
import { RecordSources } from "../../core/src/Record/Record.ts"
import { RecordCard, RecordCardLive } from "../../core/src/Record/RecordCard.query.ts"
import {
	RecordCount,
	RecordCountLive,
	Records,
	RecordsLive,
} from "../../core/src/Record/Records.query.ts"
import { TaskRecords } from "../../tasks/src/TaskRecords.ts"
import { History, HistoryLive } from "./History.projection.ts"
import { KiraAggregates } from "./Kira.apps.ts"

export class Kira extends Domain.Model("Kira", {
	aggregates: KiraAggregates,
	decisions: [
		TaskFiling,
		TaskImporting,
		TaskAssignment,
		TaskProjecting,
		ProjectCreation,
		ProjectLeading,
	],
	views: [
		WorkspaceProfile,
		TaskPulse,
		TaskDetail,
		Projects,
		ProjectDetail,
		Directory,
		Agents,
		CodeSessions,
	],
	projections: [TaskCards, ProjectCards, History],
	queries: [
		OpenTexts,
		TaskSearch,
		TaskCounts,
		TaskProjectSearch,
		RecordCard,
		Records,
		RecordCount,
		Events,
		Trace,
		Pulse,
	],
	relations: {
		ATasksNumberWasGivenOut: Domain.Relation({
			over: { counter: Counter, task: Task },
			holds: ({ counter, task }) =>
				task.state._tag === "Absent" ||
				task.state.counter !== counter.id ||
				task.state.number <= counter.state.last,
		}),
		TwoTasksNeverShareANumber: Domain.Relation({
			over: { first: Task, second: Task },
			holds: ({ first, second }) =>
				first.state._tag === "Absent" ||
				second.state._tag === "Absent" ||
				first.state.counter !== second.state.counter ||
				first.state.number !== second.state.number,
		}),
	},
	sometimes: {
		AnAgentIsDisconnected: (kira) =>
			kira.Agent.some((agent) => agent.state._tag === "Disconnected"),
		ATaskIsLive: (kira) => kira.Task.some((task) => task.state._tag === "Live"),
		ATaskIsArchived: (kira) => kira.Task.some((task) => task.state._tag === "Archived"),
		ATaskIsAssigned: (kira) =>
			kira.Task.some((task) => task.state._tag === "Live" && task.state.assignee !== null),
		ATaskIsInAProject: (kira) =>
			kira.Task.some((task) => task.state._tag === "Live" && (task.state.project ?? null) !== null),
		AProjectIsLed: (kira) =>
			kira.Project.some((project) => project.state._tag === "Live" && project.state.lead !== null),
		AProjectIsArchived: (kira) => kira.Project.some((project) => project.state._tag === "Archived"),
		ACodeSessionIsInAProject: (kira) =>
			kira.CodeSession.some(
				(session) => session.state._tag === "Open" && session.state.project !== null,
			),
		ACodeSessionIsArchived: (kira) =>
			kira.CodeSession.some((session) => session.state._tag === "Archived"),
	},
}) {}

/** Every app's records, by type: what RecordCard and Records read beside History. */
const RecordSourcesLive = Layer.effect(
	RecordSources,
	Effect.map(
		Effect.all([TaskRecords, ProjectRecords]),
		(sources) => new Map(sources.map((source) => [source.type, source] as const)),
	),
)

/**
 * Every handler of the model. The projections and their queries need their
 * stores: D1 on Cloudflare (the server provides it), memory in stories
 * (KiraInMemory).
 */
export const KiraHandlers = Layer.mergeAll(
	TaskCardsLive,
	ProjectCardsLive,
	HistoryLive,
	TaskSearchLive,
	TaskCountsLive,
	TaskPulseLive,
	TaskProjectSearchLive,
	TaskDetailLive,
	ProjectsLive,
	ProjectDetailLive,
	DirectoryLive,
	WorkspaceProfileLive,
	AgentsLive,
	CodeSessionsLive,
	OpenTextsLive,
	Layer.mergeAll(
		RecordCardLive,
		RecordsLive,
		RecordCountLive,
		EventsLive,
		TraceLive,
		PulseLive,
	).pipe(Layer.provide(RecordSourcesLive)),
)

/** The stores the projections write, in memory: for stories and local tools. */
export const KiraStoresInMemory = Layer.mergeAll(
	TaskCardStoreInMemory,
	ProjectCardStoreInMemory,
	HistoryInMemory,
)

/** Every handler with its stores in memory. */
export const KiraInMemory = KiraHandlers.pipe(Layer.provide(KiraStoresInMemory))
