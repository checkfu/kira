import { Api } from "@kira/board/Api"
import { NewProject, Project, ProjectField, ProjectListed } from "@kira/board/Projects"
import { Refused } from "@kira/board/Refused"
import { NewLink } from "@kira/board/Links"
import { StarType } from "@kira/board/Stars"
import { SubjectType } from "@kira/board/Notices"
import { NewUpdate, Update } from "@kira/board/Updates"
import { Value } from "@kira/board/Sql"
import {
	NewIssue,
	Issue,
	IssueField,
	IssueFilter,
	IssueGroup,
	IssueListed,
	IssueOrder,
} from "@kira/board/Issues"
import { Id } from "@kira/board/Values"
import { Effect, Option, Schema } from "effect"
import { Command, Query, UiRpc } from "effect/ui"
import {
	KiraClient,
	withClient,
	ISSUES_A_PAGE,
	ALL_A_PAGE,
	Failure,
	allPages,
	changeOf,
	together,
	held,
	refreshed,
} from "./Client.ts"

export class IssueCounts extends UiRpc.QueryService<IssueCounts>()("kira/IssueCounts", {
	group: Api,
	client: KiraClient,
	tag: "IssueCounts",
	staleTime: "30 seconds",
}) {}

/** Where an issue stands in a list, and the issues around it: what its page goes on to. */
export class IssuePlace extends UiRpc.QueryService<IssuePlace>()("kira/IssuePlace", {
	group: Api,
	client: KiraClient,
	tag: "IssuePlace",
	staleTime: "30 seconds",
}) {}

export class IssueGet extends UiRpc.QueryService<IssueGet>()("kira/IssueGet", {
	group: Api,
	client: KiraClient,
	tag: "IssueGet",
	staleTime: "30 seconds",
}) {}

export class ProjectGet extends UiRpc.QueryService<ProjectGet>()("kira/ProjectGet", {
	group: Api,
	client: KiraClient,
	tag: "ProjectGet",
	staleTime: "30 seconds",
}) {}

export const IssuePage = Schema.Struct({
	entries: Schema.Array(IssueListed),
	cursor: Schema.NullOr(Schema.String),
})

/** A list of issues, a page at a time: more as the reader scrolls. */
export class Issues extends Query.InfiniteService<Issues>()("kira/Issues", {
	args: {
		filter: IssueFilter,
		order: Schema.optional(IssueOrder),
		group: Schema.optional(IssueGroup),
	},
	page: IssuePage,
	items: (page) => page.entries,
	key: (issue) => issue.id,
	error: Schema.Union([Refused, UiRpc.UiRpcError]),
	cursor: Schema.String,
	next: (page) => Option.fromNullishOr(page.cursor),
	staleTime: "30 seconds",
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) =>
				({ filter, order, group }, cursor) =>
					UiRpc.wrap(
						client.IssueList({
							filter,
							take: ISSUES_A_PAGE,
							...(order === undefined ? {} : { order }),
							...(group === undefined ? {} : { group }),
							...Option.match(cursor, { onNone: () => ({}), onSome: (after) => ({ after }) }),
						}),
					),
		),
	)
}

/** Every project, archived ones too, newest first. Lists leave archived ones out themselves. */
export class Projects extends Query.Service<Projects>()("kira/Projects", {
	success: Schema.Array(ProjectListed),
	error: Schema.Union([Refused, UiRpc.UiRpcError]),
	staleTime: "1 minute",
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) => () =>
				allPages((after) =>
					client.ProjectList({
						filter: { archived: true },
						take: ALL_A_PAGE,
						...(after === undefined ? {} : { after }),
					}),
				),
		),
	)
}

export class FileIssue extends Command.Service<FileIssue>()("kira/FileIssue", {
	args: { issue: NewIssue.mapFields(({ id: _, ...fields }) => fields) },
	success: Issue,
	error: Failure,
	// a sub-issue shows on its parent's page
	invalidates: () => [Issues, IssueCounts, IssuePlace, Projects, IssueGet],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed, newId) =>
				({ issue }) =>
					Effect.flatMap(newId("issue"), (id) =>
						UiRpc.wrap(keyed((key) => client.IssueFile({ issue: { ...issue, id }, key }))),
					),
		),
	)
}

/** Files a copy of an issue: its title, description, labels, project and priority, outside words still marked. */
export class CopyIssue extends Command.Service<CopyIssue>()("kira/CopyIssue", {
	args: { from: Schema.String },
	success: Issue,
	error: Failure,
	invalidates: () => [Issues, IssueCounts, IssuePlace, Projects, IssueGet],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed, newId) =>
				({ from }) =>
					Effect.flatMap(newId("issue"), (id) =>
						UiRpc.wrap(keyed((key) => client.IssueCopy({ from, id, key }))),
					),
		),
	)
}

/** Puts an issue before another in the manual order everyone shares (null: last). */
export class ReorderIssue extends Command.Service<ReorderIssue>()("kira/ReorderIssue", {
	args: { id: Schema.String, before: Schema.NullOr(Schema.String) },
	success: Issue,
	error: Failure,
	invalidates: () => [Issues, IssueGet],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, before }) =>
					UiRpc.wrap(keyed((key) => client.IssueReorder({ id, before, key }))),
		),
	)
}

/** An issue's or project's thread, oldest first. */
/** One search over issues, projects and messages. */
export class Everything extends UiRpc.QueryService<Everything>()("kira/Search", {
	group: Api,
	client: KiraClient,
	tag: "Search",
	staleTime: "30 seconds",
}) {}

/** A project's updates, newest first. */
export class UpdatesOf extends UiRpc.QueryService<UpdatesOf>()("kira/Updates", {
	group: Api,
	client: KiraClient,
	tag: "Updates",
	staleTime: "30 seconds",
}) {}

/** Posts an update on a project; the project's health in lists follows it. */
export class PostUpdate extends Command.Service<PostUpdate>()("kira/PostUpdate", {
	args: { update: NewUpdate.mapFields(({ id: _, ...fields }) => fields) },
	success: Update,
	error: Failure,
	invalidates: ({ update }) => [UpdatesOf.entry({ project: update.project }), Projects],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed, newId) =>
				({ update }) =>
					Effect.flatMap(newId("update"), (id) =>
						UiRpc.wrap(keyed((key) => client.UpdatePost({ update: { ...update, id }, key }))),
					),
		),
	)
}

/** Archives an update or restores it: the one change an update takes. */
export class ArchiveUpdate extends Command.Service<ArchiveUpdate>()("kira/ArchiveUpdate", {
	args: { id: Id, project: Id, archived: Schema.Boolean },
	success: Update,
	error: Failure,
	invalidates: ({ project }) => [UpdatesOf.entry({ project }), Projects],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, archived }) =>
					UiRpc.wrap(
						keyed((key) =>
							client.UpdateEdit({ id, field: "archived", was: !archived, to: archived, key }),
						),
					),
		),
	)
}

export class EditIssue extends Command.Service<EditIssue>()("kira/EditIssue", {
	args: { id: Id, number: Schema.Int, field: IssueField, was: Value, to: Value },
	success: Issue,
	error: Failure,
	optimistic: ({ id, number, field, to }) => [
		Issues.patchAll((page) => changeOf(page, id, { [field]: to })),
		IssueGet.patch({ number }, (detail) => ({
			...detail,
			issue: { ...detail.issue, [field]: to },
		})),
	],
	invalidates: ({ number }) => [
		Issues,
		IssueCounts,
		IssuePlace,
		Projects,
		IssueGet.entry({ number }),
	],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, field, was, to }) =>
					UiRpc.wrap(keyed((key) => client.IssueEdit({ id, field, was, to, key }))),
		),
	)
}

/** Erases an archived issue for good: a person's choice, on the issue's page. It can't be undone. */
export class PurgeIssue extends Command.Service<PurgeIssue>()("kira/PurgeIssue", {
	args: { id: Id, number: Schema.Int },
	success: Schema.Void,
	error: Failure,
	invalidates: ({ number }) => [
		Issues,
		IssueCounts,
		IssuePlace,
		Projects,
		IssueGet.entry({ number }),
	],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id }) =>
					UiRpc.wrap(keyed((key) => client.IssuePurge({ id, key }))),
		),
	)
}

/** What the signed-in person starred. */
export class StarsOf extends UiRpc.QueryService<StarsOf>()("kira/Stars", {
	group: Api,
	client: KiraClient,
	tag: "Stars",
	staleTime: "1 minute",
}) {}

/** Stars a record for the signed-in person, or takes the star off: their own, not history. */
export class SetStar extends Command.Service<SetStar>()("kira/SetStar", {
	args: { type: StarType, id: Id, on: Schema.Boolean },
	success: Schema.Void,
	error: Failure,
	// no pulse moves for a star: this read is the one that shows it
	invalidates: () => [StarsOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) =>
				({ type, id, on }) =>
					UiRpc.wrap(client.StarSet({ type, id, on })),
		),
	)
}

/** Whether the signed-in person follows an issue's or project's thread. */
export class FollowingOf extends UiRpc.QueryService<FollowingOf>()("kira/Following", {
	group: Api,
	client: KiraClient,
	tag: "Following",
	staleTime: "1 minute",
}) {}

/** Follows a thread for the signed-in person, or stops. */
export class SetFollow extends Command.Service<SetFollow>()("kira/SetFollow", {
	args: { type: SubjectType, id: Id, on: Schema.Boolean },
	success: Schema.Void,
	error: Failure,
	invalidates: () => [FollowingOf],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) =>
				({ type, id, on }) =>
					UiRpc.wrap(client.FollowSet({ type, id, on })),
		),
	)
}

/** Turns a link between two records on or off. */
export class SetLink extends Command.Service<SetLink>()("kira/SetLink", {
	args: { link: NewLink, on: Schema.Boolean },
	success: Schema.Void,
	error: Failure,
	// both ends show it, and either may be a project
	invalidates: () => [IssueGet, ProjectGet],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ link, on }) =>
					UiRpc.wrap(
						keyed((key) => (on ? client.LinkSet({ link, key }) : client.Unlink({ link, key }))),
					),
		),
	)
}

export class CreateProject extends Command.Service<CreateProject>()("kira/CreateProject", {
	args: { project: NewProject.mapFields(({ id: _, ...fields }) => fields) },
	success: Project,
	error: Failure,
	invalidates: () => [Projects],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed, newId) =>
				({ project }) =>
					Effect.flatMap(newId("project"), (id) =>
						UiRpc.wrap(keyed((key) => client.ProjectCreate({ project: { ...project, id }, key }))),
					),
		),
	)
}

export class EditProject extends Command.Service<EditProject>()("kira/EditProject", {
	args: { id: Id, field: ProjectField, was: Value, to: Value },
	success: Project,
	error: Failure,
	optimistic: ({ id, field, to }) => [
		Projects.patchAll((list) =>
			list.map((project) => (project.id === id ? { ...project, [field]: to } : project)),
		),
		ProjectGet.patch({ id }, (detail) => ({
			...detail,
			project: { ...detail.project, [field]: to },
		})),
	],
	invalidates: ({ id }) => [Projects, ProjectGet.entry({ id })],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, field, was, to }) =>
					UiRpc.wrap(keyed((key) => client.ProjectEdit({ id, field, was, to, key }))),
		),
	)
}

/** This file's services, issues and projects, and what hangs on them: updates, stars, follows, links. */
export const IssuesData = together(
	// read again by a refresh
	refreshed(IssueCounts),
	refreshed(IssuePlace),
	refreshed(IssueGet),
	refreshed(ProjectGet),
	refreshed(Issues),
	refreshed(Projects),
	refreshed(Everything),
	refreshed(UpdatesOf),
	refreshed(StarsOf),
	refreshed(FollowingOf),
	// the rest: commands
	held(FileIssue),
	held(CopyIssue),
	held(ReorderIssue),
	held(PostUpdate),
	held(ArchiveUpdate),
	held(EditIssue),
	held(PurgeIssue),
	held(SetStar),
	held(SetFollow),
	held(SetLink),
	held(CreateProject),
	held(EditProject),
)
