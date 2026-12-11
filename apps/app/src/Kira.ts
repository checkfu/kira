import * as DomainEffectUI from "@alchemy.run/domain/EffectUI"
import { Email } from "@kira/core/Email"
import type { IssueId } from "@kira/issues/Issue.id"
import type { IssueCard, IssueDetails, IssueListed } from "@kira/issues/IssueCard"
import { WORKSPACE } from "@kira/core/Workspace"
import { WorkspaceApi } from "@kira/domain/WorkspaceApi.api"
import { Command, Query } from "effect/ui"
import { DateTime, Effect, Option, Schema } from "effect"
import { HttpClient, HttpClientResponse } from "effect/http"
import { AsyncResult } from "effect/reactivity"
import type { ActivityLine, Actor, DetailedIssue, Issue, IssueChange, Person } from "./Issue.ts"
import type { ActivityEntry } from "@kira/issues/IssueDetail.view"
import { IssueDescription, IssueTitle } from "@kira/issues/Issue.values"
import type { AgentEntry } from "@kira/core/Agent/Agents.view"
import type { DirectoryEntry } from "@kira/core/Person/Directory.view"
import { PersonName } from "@kira/core/Person/JoinWorkspace.command"
import type { ProjectId } from "@kira/issues/Project.id"
import type { ProjectCard, ProjectDetails } from "@kira/issues/ProjectCard"
import { ProjectDescription, ProjectTitle } from "@kira/issues/Project.values"
import type { DetailedProject, Project, ProjectChange } from "./Project.ts"

type Queries = Parameters<
	NonNullable<
		NonNullable<
			NonNullable<DomainEffectUI.MakeOptions<typeof WorkspaceApi>["commands"]>["IssueRename"]
		>["optimistic"]
	>
>[1]

/** How many issues a list asks for at a time. */
export const ISSUES_A_PAGE = 100

const showing = (queries: Queries, issueId: IssueId, change: Partial<IssueDetails>) => {
	const { description: _, ...onTheList } = change
	const listed =
		onTheList.title === undefined
			? onTheList
			: { ...onTheList, titleText: textOf({}, onTheList.title) }
	return [
		queries.IssueSearch.patchAll((page) => ({
			...page,
			entries: page.entries.map((entry) =>
				entry.id === issueId ? { ...entry, ...listed } : entry,
			),
		})),
		queries.IssueDetail.patch({ key: issueId }, (snapshot) => ({
			...snapshot,
			state: Option.map(snapshot.state, (detail) =>
				detail.issue === null ? detail : { ...detail, issue: { ...detail.issue, ...change } },
			),
		})),
	]
}

const showingProject = (
	queries: Queries,
	projectId: ProjectId,
	change: Partial<ProjectDetails>,
) => {
	const { description: _, ...onTheList } = change
	return [
		queries.IssueProjects.patch({ key: WORKSPACE }, (snapshot) => ({
			...snapshot,
			state: Option.map(snapshot.state, (list) => {
				const card = list.projects[projectId]
				return card === undefined
					? list
					: { projects: { ...list.projects, [projectId]: { ...card, ...onTheList } } }
			}),
		})),
		queries.IssueProjectDetail.patch({ key: projectId }, (snapshot) => ({
			...snapshot,
			state: Option.map(snapshot.state, (detail) =>
				detail.project === null ? detail : { ...detail, project: { ...detail.project, ...change } },
			),
		})),
	]
}

export const Kira = DomainEffectUI.make(WorkspaceApi, {
	queries: {
		IssueSearch: { key: (issue) => issue.id, take: ISSUES_A_PAGE },
		IssueProjectSearch: { key: (project) => project.id, take: 200 },
	},
	commands: {
		IssueSetProject: {
			optimistic: ({ input }, queries) =>
				showing(queries, input.issueId, { project: input.project }),
		},
		IssueProjectRename: {
			optimistic: ({ input }, queries) =>
				showingProject(queries, input.projectId, { title: input.title }),
		},
		IssueProjectDescribe: {
			optimistic: ({ input }, queries) =>
				showingProject(queries, input.projectId, { description: input.description }),
		},
		IssueProjectSetStatus: {
			optimistic: ({ input }, queries) =>
				showingProject(queries, input.projectId, { status: input.status }),
		},
		IssueProjectSetPriority: {
			optimistic: ({ input }, queries) =>
				showingProject(queries, input.projectId, { priority: input.priority }),
		},
		IssueProjectSetLead: {
			optimistic: ({ input }, queries) =>
				showingProject(queries, input.projectId, { lead: input.lead }),
		},
		IssueRename: {
			optimistic: ({ input }, queries) => showing(queries, input.issueId, { title: input.title }),
		},
		IssueDescribe: {
			optimistic: ({ input }, queries) =>
				showing(queries, input.issueId, { description: input.description }),
		},
		IssueSetStatus: {
			optimistic: ({ input }, queries) => showing(queries, input.issueId, { status: input.status }),
		},
		IssueSetPriority: {
			optimistic: ({ input }, queries) =>
				showing(queries, input.issueId, { priority: input.priority }),
		},
		IssueAssign: {
			optimistic: ({ input }, queries) =>
				showing(queries, input.issueId, { assignee: input.assignee }),
		},
	},
})

interface Sealed {
	readonly subject: string
	readonly box: string
}

export type Texts = Readonly<Record<string, string>>

const PLAIN = "plain."
const decodePlain = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.String))

export const textOf = (texts: Texts, sealed: Sealed): string =>
	sealed.box.startsWith(PLAIN)
		? Option.getOrElse(decodePlain(sealed.box.slice(PLAIN.length)), () => "")
		: (texts[sealed.box] ?? "")

export const textsToOpen = (sealed: ReadonlyArray<Sealed>) => {
	const texts = sealed.filter((text) => !text.box.startsWith(PLAIN))
	return texts.length === 0
		? undefined
		: { input: { texts: texts.map(({ subject, box }) => ({ subject, box })) } }
}

export const textsOf = (opened: AsyncResult.AsyncResult<Texts, unknown>): Texts =>
	Option.getOrElse(AsyncResult.value(opened), () => ({}))

export const shownIssue = (texts: Texts, card: IssueCard): Issue => ({
	...card,
	title: textOf(texts, card.title),
	card,
})

export const detailedIssue = (texts: Texts, details: IssueDetails): DetailedIssue => {
	const { description, ...card } = details
	return {
		...shownIssue(texts, card),
		description: textOf(texts, description),
		described: description,
	}
}

export const shownActivity = (
	texts: Texts,
	activity: ReadonlyArray<ActivityEntry>,
): ReadonlyArray<ActivityLine> =>
	activity.map((entry) => ({
		...entry,
		from:
			entry.from === null || typeof entry.from === "string"
				? entry.from
				: textOf(texts, entry.from),
		to: entry.to === null || typeof entry.to === "string" ? entry.to : textOf(texts, entry.to),
	}))

/** An issue as a list shows it, from a page of the list: its title comes opened. */
export const listedIssue = (listed: IssueListed): Issue => {
	const { titleText, ...card } = listed
	return { ...card, title: titleText, card }
}

type IssuePages = AsyncResult.AsyncResult<
	{ readonly items: ReadonlyArray<IssueListed>; readonly more: { readonly _tag: string } },
	unknown
>

/** The issues a list has loaded so far, in the order the list asked for. */
export const loadedIssues = (pages: IssuePages): ReadonlyArray<Issue> =>
	Option.match(AsyncResult.value(pages), {
		onNone: () => [],
		onSome: ({ items }) => items.map(listedIssue),
	})

/** Whether a list has more pages to ask for, and isn't asking already. */
export const hasMoreIssues = (pages: IssuePages): boolean =>
	Option.match(AsyncResult.value(pages), {
		onNone: () => false,
		onSome: ({ more }) => more._tag === "Available",
	})

type Counts = AsyncResult.AsyncResult<
	{ readonly byStatus: Readonly<Partial<Record<string, number | undefined>>> },
	unknown
>

/** How many issues a list has in all, by status; undefined until the counts arrive. */
export const countsOf = (counts: Counts): Readonly<Record<string, number>> | undefined =>
	Option.match(AsyncResult.value(counts), {
		onNone: () => undefined,
		onSome: ({ byStatus }) =>
			Object.fromEntries(
				Object.entries(byStatus).flatMap(([status, count]) =>
					count === undefined ? [] : [[status, count] as const],
				),
			),
	})

type ProjectPages = AsyncResult.AsyncResult<
	{
		readonly items: ReadonlyArray<{
			readonly id: ProjectId
			readonly progress: { readonly done: number; readonly total: number }
		}>
	},
	unknown
>

/** Each listed project's progress, by its id. */
export const progressByProject = (pages: ProjectPages) =>
	new Map(
		Option.match(AsyncResult.value(pages), {
			onNone: () => [],
			onSome: ({ items }) => items.map((project) => [project.id, project.progress] as const),
		}),
	)

/** Every issue a filter finds, from its counts. */
export const totalOf = (counts: Counts): number | undefined => {
	const byStatus = countsOf(counts)
	return byStatus === undefined
		? undefined
		: Object.values(byStatus).reduce((sum, count) => sum + count, 0)
}

type ProjectsResult = AsyncResult.AsyncResult<
	DomainEffectUI.Snapshot<{ readonly projects: Readonly<Record<string, ProjectCard>> }>,
	unknown
>

export const projectCardsOf = (projects: ProjectsResult): ReadonlyArray<ProjectCard> =>
	Option.match(AsyncResult.value(projects), {
		onNone: () => [],
		onSome: ({ state }) =>
			Option.match(state, {
				onNone: () => [],
				onSome: ({ projects }) =>
					Object.values(projects).toSorted(
						(a, b) => DateTime.toEpochMillis(b.createdAt) - DateTime.toEpochMillis(a.createdAt),
					),
			}),
	})

export const shownProject = (texts: Texts, card: ProjectCard): Project => ({
	...card,
	title: textOf(texts, card.title),
	card,
})

export const detailedProject = (texts: Texts, details: ProjectDetails): DetailedProject => {
	const { description, ...card } = details
	return {
		...shownProject(texts, card),
		description: textOf(texts, description),
		described: description,
	}
}

/** Every project, archived ones too, with names opened. Lists leave archived ones out themselves. */
export const projectsOf = (projects: ProjectsResult, texts: Texts): ReadonlyArray<Project> =>
	projectCardsOf(projects).map((card) => shownProject(texts, card))

/** The projects an issue can join: the ones that aren't archived. */
export const liveProjectsOf = (projects: ProjectsResult, texts: Texts): ReadonlyArray<Project> =>
	projectsOf(projects, texts).filter((project) => !project.archived)

type DirectoryResult = AsyncResult.AsyncResult<
	DomainEffectUI.Snapshot<{ readonly people: Readonly<Record<string, DirectoryEntry>> }>,
	unknown
>

type AgentsResult = AsyncResult.AsyncResult<
	DomainEffectUI.Snapshot<{ readonly agents: Readonly<Record<string, AgentEntry>> }>,
	unknown
>

const agentsOf = (agents: AgentsResult): ReadonlyArray<readonly [string, AgentEntry]> =>
	Option.match(AsyncResult.value(agents), {
		onNone: () => [],
		onSome: ({ state }) =>
			Option.match(state, { onNone: () => [], onSome: ({ agents }) => Object.entries(agents) }),
	})

const entriesOf = (directory: DirectoryResult): ReadonlyArray<DirectoryEntry> =>
	Option.match(AsyncResult.value(directory), {
		onNone: () => [],
		onSome: ({ state }) =>
			Option.match(state, { onNone: () => [], onSome: ({ people }) => Object.values(people) }),
	})

/** The sealed names in the directory, to open with the page's other texts. */
export const namesOf = (directory: DirectoryResult, agents?: AgentsResult) => [
	...entriesOf(directory).map((entry) => entry.name),
	...(agents === undefined ? [] : agentsOf(agents).map(([, agent]) => agent.client)),
]

/**
 * Everyone who can appear in an issue's activity: people, and the agents
 * they connected, as the person they act for via the agent.
 */
export const actorsOf = (
	directory: DirectoryResult,
	agents: AgentsResult,
	texts: Texts,
): ReadonlyArray<Actor> => {
	const people = peopleOf(directory, texts)
	const nameOf = (email: string) => people.find((p) => p.email === email)?.name ?? email
	return [
		...people,
		...agentsOf(agents).map(([id, agent]) => ({
			email: id,
			name: nameOf(agent.owner),
			via: textOf(texts, agent.client),
		})),
	]
}

export const peopleOf = (directory: DirectoryResult, texts: Texts): ReadonlyArray<Person> =>
	entriesOf(directory)
		.map((entry) => ({ email: entry.email, name: textOf(texts, entry.name) }))
		.toSorted((a, b) => a.name.localeCompare(b.name))

export const failureText = (failure: {
	readonly _tag: string
	readonly rejection?: { readonly _tag: string }
}) => {
	switch (failure._tag) {
		case "Denied":
			return "You're signed out, or haven't joined this workspace. Reload to try again."
		case "Rejected":
			switch (failure.rejection?._tag) {
				case "NotActive":
					return "They haven't joined this workspace yet."
				case "IssueNotFiled":
					return "This issue doesn't exist."
				case "IssueAlreadyFiled":
					return "This issue was already filed."
				case "Archived":
					return "This is archived. Restore it to change it."
				case "IssueProjectNotCreated":
					return "That project doesn't exist."
				case "IssueProjectAlreadyCreated":
					return "This project was already created."
				case "IssueProjectIsArchived":
					return "That project is archived. Restore it first."
				case "IssueTargetBeforeStart":
					return "The target date is before the start date."
				case "Changed":
					return "Someone else changed this first. Your edit wasn't saved."
				default:
					return "This change was refused."
			}
		default:
			return "This change couldn't be saved. Check your connection and try again."
	}
}

export const EditSettled = Schema.TaggedStruct("EditSettled", {
	request: Schema.String,
	reason: Schema.NullOr(Schema.String),
})

const settled = (request: string) =>
	Command.match({
		onSuccess: () => EditSettled.make({ request, reason: null }),
		onFailure: (failure: Parameters<typeof failureText>[0]) =>
			EditSettled.make({ request, reason: failureText(failure) }),
	})

export const describeIssue = (request: string, shown: DetailedIssue, description: string) =>
	Kira.IssueDescribe.make({
		input: {
			issueId: shown.id,
			was: shown.described.box,
			description: IssueDescription.plain(shown.id, description),
		},
	}).pipe(settled(request))

export const archiveIssue = (request: string, issueId: IssueId) =>
	Kira.IssueArchive.make({ input: { issueId } }).pipe(settled(request))

export const restoreIssue = (request: string, issueId: IssueId) =>
	Kira.IssueRestore.make({ input: { issueId } }).pipe(settled(request))

export const editIssue = (
	request: string,
	shown: Issue,
	change: Omit<IssueChange, "description">,
) => {
	const issueId = shown.id
	if (change.title !== undefined) {
		return Kira.IssueRename.make({
			input: { issueId, was: shown.card.title.box, title: IssueTitle.plain(issueId, change.title) },
		}).pipe(settled(request))
	}
	if (change.status !== undefined) {
		return Kira.IssueSetStatus.make({
			input: { issueId, was: shown.status, status: change.status },
		}).pipe(settled(request))
	}
	if (change.priority !== undefined) {
		return Kira.IssueSetPriority.make({
			input: { issueId, was: shown.priority, priority: change.priority },
		}).pipe(settled(request))
	}
	if (change.project !== undefined) {
		return Kira.IssueSetProject.make({
			input: { issueId, was: shown.project, project: change.project },
		}).pipe(settled(request))
	}
	return Kira.IssueAssign.make({
		input: { issueId, was: shown.assignee, assignee: change.assignee ?? null },
	}).pipe(settled(request))
}

export const describeProject = (request: string, shown: DetailedProject, description: string) =>
	Kira.IssueProjectDescribe.make({
		input: {
			projectId: shown.id,
			was: shown.described.box,
			description: ProjectDescription.plain(shown.id, description),
		},
	}).pipe(settled(request))

export const archiveProject = (request: string, projectId: ProjectId) =>
	Kira.IssueProjectArchive.make({ input: { projectId } }).pipe(settled(request))

export const restoreProject = (request: string, projectId: ProjectId) =>
	Kira.IssueProjectRestore.make({ input: { projectId } }).pipe(settled(request))

export const editProject = (
	request: string,
	shown: Project,
	change: Omit<ProjectChange, "description">,
) => {
	const projectId = shown.id
	if (change.title !== undefined) {
		return Kira.IssueProjectRename.make({
			input: {
				projectId,
				was: shown.card.title.box,
				title: ProjectTitle.plain(projectId, change.title),
			},
		}).pipe(settled(request))
	}
	if (change.status !== undefined) {
		return Kira.IssueProjectSetStatus.make({
			input: { projectId, was: shown.status, status: change.status },
		}).pipe(settled(request))
	}
	if (change.priority !== undefined) {
		return Kira.IssueProjectSetPriority.make({
			input: { projectId, was: shown.priority, priority: change.priority },
		}).pipe(settled(request))
	}
	if (change.start !== undefined) {
		return Kira.IssueProjectSetStart.make({
			input: { projectId, was: shown.start, start: change.start },
		}).pipe(settled(request))
	}
	if (change.target !== undefined) {
		return Kira.IssueProjectSetTarget.make({
			input: { projectId, was: shown.target, target: change.target },
		}).pipe(settled(request))
	}
	return Kira.IssueProjectSetLead.make({
		input: { projectId, was: shown.lead, lead: change.lead ?? null },
	}).pipe(settled(request))
}

export class SignedOut extends Schema.TaggedError<SignedOut, { readonly brand: unique symbol }>()(
	"SignedOut",
	{},
) {}

export class GetMe extends Query.Service<GetMe>()("kira/GetMe", {
	success: Schema.Struct({ email: Email, name: Schema.String }),
	error: SignedOut,
	staleTime: "1 hour",
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const http = (yield* HttpClient.HttpClient).pipe(HttpClient.filterStatusOk)
			const api = yield* WorkspaceApi.Client
			return () =>
				Effect.gen(function* () {
					const { email } = yield* http
						.get("/api/me")
						.pipe(
							Effect.flatMap(HttpClientResponse.schemaBodyJson(Schema.Struct({ email: Email }))),
						)
					const name = email.split("@")[0] ?? email
					yield* api.JoinWorkspace({ email, name: PersonName.plain(email, name) })
					return { email, name }
				}).pipe(Effect.mapError(() => new SignedOut()))
		}),
	)
}

/**
 * Reads every list of issues again: the pages a screen holds, the counts and
 * the projects' progress. Run when the pulse says someone changed an issue.
 */
export class RefreshIssues extends Command.Service<RefreshIssues>()("kira/RefreshIssues", {
	args: {},
	success: Schema.Void,
}) {
	static readonly layer = this.toLayer(
		Effect.succeed(() =>
			Effect.all(
				[
					Kira.IssueSearch.invalidate(),
					Kira.IssueCounts.invalidate(),
					Kira.IssueProjectSearch.invalidate(),
				],
				{ discard: true },
			),
		),
	)
}
