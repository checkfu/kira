import * as Domain from "@alchemy.run/domain"
import * as Layer from "effect/Layer"
import { Issue } from "../../issues/src/Issue.aggregate.ts"
import { IssueAssignment } from "../../issues/src/IssueAssignment.decision.ts"
import {
	IssueCards,
	IssueCardsLive,
	IssueCardStoreInMemory,
} from "../../issues/src/IssueCards.projection.ts"
import {
	IssueProjectCards,
	IssueProjectCardsLive,
	IssueProjectCardStoreInMemory,
} from "../../issues/src/IssueProjectCards.projection.ts"
import {
	IssueProjectSearch,
	IssueProjectSearchLive,
} from "../../issues/src/IssueProjectSearch.query.ts"
import {
	IssueCounts,
	IssueCountsLive,
	IssueSearch,
	IssueSearchLive,
} from "../../issues/src/IssueSearch.query.ts"
import { IssuePulse, IssuePulseLive } from "../../issues/src/IssuePulse.view.ts"
import { IssueDetail, IssueDetailLive } from "../../issues/src/IssueDetail.view.ts"
import { IssueFiling } from "../../issues/src/IssueFiling.decision.ts"
import { IssueProjecting } from "../../issues/src/IssueProjecting.decision.ts"
import { IssueProject } from "../../issues/src/IssueProject.aggregate.ts"
import { IssueProjectCreation } from "../../issues/src/IssueProjectCreation.decision.ts"
import {
	IssueProjectDetail,
	IssueProjectDetailLive,
} from "../../issues/src/IssueProjectDetail.view.ts"
import { IssueProjectLeading } from "../../issues/src/IssueProjectLeading.decision.ts"
import { IssueProjects, IssueProjectsLive } from "../../issues/src/IssueProjects.view.ts"
import { Agent } from "../../core/src/Agent/Agent.aggregate.ts"
import { Counter } from "../../core/src/Counter/Counter.aggregate.ts"
import { OpenTexts, OpenTextsLive } from "../../core/src/OpenTexts.query.ts"
import { Agents, AgentsLive } from "../../core/src/Agent/Agents.view.ts"
import { Directory, DirectoryLive } from "../../core/src/Person/Directory.view.ts"
import { Person } from "../../core/src/Person/Person.aggregate.ts"
import { CodeSession } from "../../code/src/CodeSession.aggregate.ts"
import { CodeSessions, CodeSessionsLive } from "../../code/src/CodeSessions.view.ts"

export class Kira extends Domain.Model("Kira", {
	aggregates: [Counter, Person, Agent, Issue, IssueProject, CodeSession],
	decisions: [
		IssueFiling,
		IssueAssignment,
		IssueProjecting,
		IssueProjectCreation,
		IssueProjectLeading,
	],
	views: [
		IssuePulse,
		IssueDetail,
		IssueProjects,
		IssueProjectDetail,
		Directory,
		Agents,
		CodeSessions,
	],
	projections: [IssueCards, IssueProjectCards],
	queries: [OpenTexts, IssueSearch, IssueCounts, IssueProjectSearch],
	relations: {
		AnIssuesNumberWasGivenOut: Domain.Relation({
			over: { counter: Counter, issue: Issue },
			holds: ({ counter, issue }) =>
				issue.state._tag === "Absent" ||
				issue.state.counter !== counter.id ||
				issue.state.number <= counter.state.last,
		}),
		TwoIssuesNeverShareANumber: Domain.Relation({
			over: { first: Issue, second: Issue },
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
		AnIssueIsLive: (kira) => kira.Issue.some((issue) => issue.state._tag === "Live"),
		AnIssueIsArchived: (kira) => kira.Issue.some((issue) => issue.state._tag === "Archived"),
		AnIssueIsAssigned: (kira) =>
			kira.Issue.some((issue) => issue.state._tag === "Live" && issue.state.assignee !== null),
		AnIssueIsInAProject: (kira) =>
			kira.Issue.some(
				(issue) => issue.state._tag === "Live" && (issue.state.project ?? null) !== null,
			),
		AProjectIsLed: (kira) =>
			kira.IssueProject.some(
				(project) => project.state._tag === "Live" && project.state.lead !== null,
			),
		AProjectIsArchived: (kira) =>
			kira.IssueProject.some((project) => project.state._tag === "Archived"),
		ACodeSessionIsInAProject: (kira) =>
			kira.CodeSession.some(
				(session) => session.state._tag === "Open" && session.state.project !== null,
			),
		ACodeSessionIsArchived: (kira) =>
			kira.CodeSession.some((session) => session.state._tag === "Archived"),
	},
}) {}

/**
 * Every handler of the model. The projections and their queries need their
 * stores: D1 on Cloudflare (the server provides it), memory in stories
 * (KiraInMemory).
 */
export const KiraHandlers = Layer.mergeAll(
	IssueCardsLive,
	IssueProjectCardsLive,
	IssueSearchLive,
	IssueCountsLive,
	IssuePulseLive,
	IssueProjectSearchLive,
	IssueDetailLive,
	IssueProjectsLive,
	IssueProjectDetailLive,
	DirectoryLive,
	AgentsLive,
	CodeSessionsLive,
	OpenTextsLive,
)

/** The stores the projections write, in memory: for stories and local tools. */
export const KiraStoresInMemory = Layer.mergeAll(
	IssueCardStoreInMemory,
	IssueProjectCardStoreInMemory,
)

/** Every handler with its stores in memory. */
export const KiraInMemory = KiraHandlers.pipe(Layer.provide(KiraStoresInMemory))
