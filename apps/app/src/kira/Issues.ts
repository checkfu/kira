import { Faults } from "./Faults.ts"
import { failureText } from "./Selectors.ts"
import { ActivityPage, Api } from "@kira/board/Api"
import { issuesCsv } from "@kira/board/Csv"
import { NewProject, Project, ProjectField, ProjectListed } from "@kira/board/Projects"
import { Refused } from "@kira/board/Refused"
import { NewLink } from "@kira/board/Links"
import { Value } from "@kira/board/Sql"
import {
	IssueToFile,
	Issue,
	IssueField,
	IssueFilter,
	IssueGroup,
	IssueListed,
	IssueOrder,
} from "@kira/board/Issues"
import { Id } from "@kira/board/Values"
import { Effect, Fiber, Layer, Option, Schema } from "effect"
import { Query, UiRpc } from "effect/ui"
import { AppCommand } from "../AppCommand.ts"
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
	madeOnce,
	refreshed,
} from "./Client.ts"
import { saveFile } from "../Download.ts"
import { InOrder } from "./InOrder.ts"

export class IssueCounts extends UiRpc.QueryService<IssueCounts>()("kira/IssueCounts", {
	group: Api,
	client: KiraClient,
	tag: "IssueCounts",
	staleTime: "30 seconds",
}) {}

/**
 * What happened to an issue or a project, a page at a time from the newest line back: asked for once
 * the reader wants more than the newest lines the record's own read holds.
 */
export class ActivityPages extends Query.InfiniteService<ActivityPages>()("kira/ActivityPages", {
	args: ActivityPage.payloadSchema.mapFields(({ type, id }) => ({ type, id })).fields,
	page: ActivityPage.successSchema,
	items: (page) => page.history,
	key: (line) => String(line.seq),
	error: Schema.Union([Refused, UiRpc.UiRpcError]),
	cursor: Schema.Int,
	next: (page) => Option.fromNullishOr(page.earlier),
	staleTime: "30 seconds",
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client) => (args, cursor) =>
				UiRpc.wrap(
					client.ActivityPage({
						...args,
						...Option.match(cursor, { onNone: () => ({}), onSome: (before) => ({ before }) }),
					}),
				),
		),
	)
}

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
						filter: { archived: true, code: false },
						take: ALL_A_PAGE,
						...(after === undefined ? {} : { after }),
					}),
				),
		),
	)
}

export class FileIssue extends AppCommand.Service<FileIssue>()("kira/FileIssue", {
	args: { issue: IssueToFile.mapFields(({ id: _, ...fields }) => fields) },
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
						keyed((key) =>
							madeOnce(UiRpc.wrap(client.IssueFile({ issue: { ...issue, id }, key }))),
						),
					),
		),
	)
}

/** Files a copy of an issue: its title, description, labels, project and priority, outside words still marked. */
export class CopyIssue extends AppCommand.Service<CopyIssue>()("kira/CopyIssue", {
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
						keyed((key) => madeOnce(UiRpc.wrap(client.IssueCopy({ from, id, key })))),
					),
		),
	)
}

/**
 * Puts an issue before another in the manual order everyone shares (null: last); with `under`, among
 * that issue's sub-issues, in their own order.
 */
export class ReorderIssue extends AppCommand.Service<ReorderIssue>()("kira/ReorderIssue", {
	args: {
		id: Schema.String,
		before: Schema.NullOr(Schema.String),
		under: Schema.optional(Schema.String),
	},
	success: Issue,
	error: Failure,
	invalidates: () => [Issues, IssueGet],
}) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, before, under }) =>
					UiRpc.wrap(
						keyed((key) =>
							client.IssueReorder({ id, before, key, ...(under === undefined ? {} : { under }) }),
						),
					),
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

/**
 * Changes one field of an issue. A description is sent once: its editor sends it again itself, over
 * what the board holds by then (DescriptionOn.ts).
 */
export class EditIssue extends AppCommand.Service<EditIssue>()("kira/EditIssue", {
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
		Effect.flatMap(InOrder, ({ landing }) =>
			withClient(
				(client, keyed) =>
					({ id, field, was, to }) =>
						keyed((key) => {
							const edit = client.IssueEdit({ id, field, was, to, key })
							return field === "description" ? UiRpc.wrap(edit) : landing([id], edit)
						}),
			),
		),
	).pipe(Layer.provide(InOrder.layer))
}

/** One issue's change in a change to many at once: as EditIssue's args. */
const ManyEdit = Schema.Struct({
	id: Id,
	number: Schema.Int,
	field: IssueField,
	was: Value,
	to: Value,
})

/**
 * The same kind of change to many issues at once, as one ask (KIR-1407): what the pages read is
 * read again once it has answered, not once for each issue while the rest are on their way.
 */
export class EditIssues extends AppCommand.Service<EditIssues>()("kira/EditIssues", {
	args: { edits: Schema.Array(ManyEdit) },
	success: Schema.Array(Schema.Struct({ id: Id, reason: Schema.NullOr(Schema.String) })),
	error: Failure,
	optimistic: ({ edits }) => [
		Issues.patchAll((page) =>
			edits.reduce((each, { id, field, to }) => changeOf(each, id, { [field]: to }), page),
		),
		...edits.map(({ number, field, to }) =>
			IssueGet.patch({ number }, (detail) => ({
				...detail,
				issue: { ...detail.issue, [field]: to },
			})),
		),
	],
	invalidates: ({ edits }) => [
		Issues,
		IssueCounts,
		IssuePlace,
		Projects,
		...edits.map(({ number }) => IssueGet.entry({ number })),
	],
}) {
	static readonly layer = this.toLayer(
		Effect.flatMap(InOrder, ({ landing }) =>
			withClient(
				(client, keyed) =>
					({ edits }) =>
						Effect.gen(function* () {
							const report = (yield* Effect.service(Faults)).reporter()
							const batch = yield* Effect.forkDetach(
								keyed((key) =>
									landing(
										edits.map(({ id }) => id),
										client.IssueEditMany({
											edits: edits.map(({ id, field, was, to }) => ({ id, field, was, to })),
											key,
										}),
									),
								),
							)
							const finishAway = Fiber.join(batch).pipe(
								Effect.match({
									onFailure: (failure) =>
										edits.map(({ number }) => ({ number, reason: failureText(failure) })),
									onSuccess: (answers) =>
										edits.flatMap(({ number }, at) => {
											const reason = answers[at]?.reason
											return reason === null || reason === undefined ? [] : [{ number, reason }]
										}),
								}),
								Effect.tap((failed) =>
									Effect.sync(() => {
										const [first] = failed
										if (first === undefined) {
											return
										}
										const numbers = failed.map(({ number }) => `#${number}`).join(", ")
										report({
											id: `issue-edits:${numbers}`,
											title:
												failed.length === 1
													? `Issue ${numbers} was not changed`
													: `Issues ${numbers} were not changed`,
											description: first.reason,
										})
									}),
								),
								Effect.andThen(
									Effect.all(
										[
											Issues.invalidate(),
											IssueCounts.invalidate(),
											IssuePlace.invalidate(),
											Projects.invalidate(),
											...edits.map(({ number }) => IssueGet.invalidate({ number })),
										],
										{ discard: true },
									),
								),
							)
							// An interrupted command skips invalidations and its page cannot show refusals.
							return yield* Fiber.join(batch).pipe(
								Effect.onInterrupt(() => Effect.asVoid(Effect.forkDetach(finishAway))),
							)
						}),
			),
		),
	).pipe(Layer.provide(InOrder.layer))
}

/** Erases an archived issue for good: a person's choice, on the issue's page. It can't be undone. */
export class PurgeIssue extends AppCommand.Service<PurgeIssue>()("kira/PurgeIssue", {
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
export class SetStar extends UiRpc.CommandService<SetStar>()("kira/SetStar", {
	group: Api,
	client: KiraClient,
	tag: "StarSet",
	// no pulse moves for a star: this read is the one that shows it
	invalidates: () => [StarsOf],
}) {}

/** Whether the signed-in person follows an issue's or project's thread. */
export class FollowingOf extends UiRpc.QueryService<FollowingOf>()("kira/Following", {
	group: Api,
	client: KiraClient,
	tag: "Following",
	staleTime: "1 minute",
}) {}

/** Follows a thread for the signed-in person, or stops. */
export class SetFollow extends UiRpc.CommandService<SetFollow>()("kira/SetFollow", {
	group: Api,
	client: KiraClient,
	tag: "FollowSet",
	invalidates: () => [FollowingOf],
}) {}

/** Turns a link between two records on or off. */
export class SetLink extends AppCommand.Service<SetLink>()("kira/SetLink", {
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

export class CreateProject extends AppCommand.Service<CreateProject>()("kira/CreateProject", {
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
						keyed((key) =>
							madeOnce(UiRpc.wrap(client.ProjectCreate({ project: { ...project, id }, key }))),
						),
					),
		),
	)
}

/** Changes one field of a project; its description as an issue's is. */
export class EditProject extends AppCommand.Service<EditProject>()("kira/EditProject", {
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
		Effect.flatMap(InOrder, ({ landing }) =>
			withClient(
				(client, keyed) =>
					({ id, field, was, to }) =>
						keyed((key) => {
							const edit = client.ProjectEdit({ id, field, was, to, key })
							return field === "description" ? UiRpc.wrap(edit) : landing([id], edit)
						}),
			),
		),
	).pipe(Layer.provide(InOrder.layer))
}

/** Says yes to a connection's use by a project's cloud sessions, as the person saw it, or takes it back. */
export class AllowProjectTools extends AppCommand.Service<AllowProjectTools>()(
	"kira/AllowProjectTools",
	{
		args: { id: Id, connection: Id, digest: Schema.NullOr(Schema.String) },
		success: Schema.Void,
		error: Failure,
		invalidates: ({ id }) => [ProjectGet.entry({ id })],
	},
) {
	static readonly layer = this.toLayer(
		withClient(
			(client, keyed) =>
				({ id, connection, digest }) =>
					Effect.asVoid(
						UiRpc.wrap(keyed((key) => client.ProjectAllowTools({ id, connection, digest, key }))),
					),
		),
	)
}

/** Saves a list of issues as a sheet: every one the list holds, read here, however many the page has. */
export class DownloadIssues extends AppCommand.Service<DownloadIssues>()("kira/DownloadIssues", {
	args: {
		name: Schema.String,
		filter: IssueFilter,
		order: Schema.optional(IssueOrder),
		group: Schema.optional(IssueGroup),
		/** the archived alone, which no filter of the board's asks for */
		onlyArchived: Schema.Boolean,
		/** the properties the list hides */
		hidden: Schema.Array(Schema.String),
	},
	success: Schema.Void,
	error: Failure,
}) {
	static readonly layer = this.toLayer(
		withClient((client) => ({ name, onlyArchived, hidden, ...asked }) => {
			const names = UiRpc.wrap(
				Effect.all(
					{
						me: client.Me(),
						people: client.People(),
						bots: client.BotNames(),
						milestones: client.Milestones({}),
						cycles: client.Cycles(),
						labels: client.Labels({ archived: true }),
					},
					{ concurrency: "unbounded" },
				),
			)
			return Effect.gen(function* () {
				const issues = yield* allPages((after) =>
					client.IssueList({
						...asked,
						take: ALL_A_PAGE,
						...(after === undefined ? {} : { after }),
					}),
				)
				const { me, people, bots, milestones, cycles, labels } = yield* names
				yield* saveFile(
					`${name}.csv`,
					"text/csv",
					issuesCsv(onlyArchived ? issues.filter(({ archived }) => archived) : issues, hidden, {
						prefix: me.prefix,
						people: new Map(people.map((each) => [each.email, each.name])),
						bots: new Map(bots.map((each) => [each.id, each.name])),
						milestones: new Map(milestones.map((each) => [each.id, each.name])),
						cycles: new Map(cycles.map((each) => [each.id, each.name])),
						labels: new Map(labels.map((each) => [each.id, each.name])),
					}),
				)
			})
		}),
	)
}

/** This file's services, issues and projects, and what hangs on them: stars, follows, links. */
export const IssuesData = together(
	// read again by a refresh
	refreshed(IssueCounts, "IssueCounts"),
	refreshed(IssuePlace, "IssuePlace"),
	refreshed(IssueGet, "IssueGet"),
	refreshed(ProjectGet, "ProjectGet"),
	refreshed(ActivityPages, "ActivityPage"),
	refreshed(Issues, "IssueList"),
	refreshed(Projects, "ProjectList"),
	refreshed(Everything, "Search"),
	refreshed(StarsOf, "Stars"),
	refreshed(FollowingOf, "Following"),
	// the rest: commands
	held(DownloadIssues),
	held(FileIssue),
	held(CopyIssue),
	held(ReorderIssue),
	held(EditIssue),
	held(EditIssues),
	held(PurgeIssue),
	held(SetStar),
	held(SetFollow),
	held(SetLink),
	held(CreateProject),
	held(EditProject),
	held(AllowProjectTools),
)
