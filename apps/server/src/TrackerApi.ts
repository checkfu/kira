import type { Paged } from "@kira/board/TrackerImport"
import * as Effect from "effect/Effect"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientRequest from "effect/http/HttpClientRequest"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as Schema from "effect/Schema"
import { inTime, SourceError } from "./ImportJob.ts"
import type { SourcePage, TrackerSource } from "./ImportJob.ts"
import { outside } from "./Outside.ts"

// The one file that talks to the tracker an import reads from: a GraphQL API at the address
// the workspace's config names (TRACKER_API_URL). Its key goes only to that address, over
// https, and a redirect is refused rather than followed, so it never reaches another host.

/** How many records a page asks for. */
const PAGE = 50
const MAX_ROSTER_PAGES = 40

const Id = Schema.Struct({ id: Schema.String })
const Ref = Schema.NullOr(Id)
const IssueRef = Schema.Struct({ id: Schema.String, team: Id })
const ProjectTeams = Schema.Struct({
	nodes: Schema.Array(Id),
	pageInfo: Schema.Struct({ hasNextPage: Schema.Boolean, endCursor: Schema.NullOr(Schema.String) }),
})
const ProjectRef = Schema.NullOr(Schema.Struct({ id: Schema.String, teams: ProjectTeams }))
const readTeams = Schema.decodeUnknownEffect(Schema.Struct({ teams: ProjectTeams }))
const time = (iso: string) => Date.parse(iso)

const PageInfo = Schema.Struct({
	hasNextPage: Schema.optional(Schema.Boolean),
	endCursor: Schema.optional(Schema.NullOr(Schema.String)),
	hasPreviousPage: Schema.optional(Schema.Boolean),
	startCursor: Schema.optional(Schema.NullOr(Schema.String)),
})
type PageInfo = typeof PageInfo.Type

/** A page of a connection: its nodes, and where the next starts. */
const connectionOf = <S extends Schema.Top>(node: S) =>
	Schema.Struct({ nodes: Schema.Array(node), pageInfo: PageInfo })

/** The cursor after this page, when there is another. */
const forward = (info: PageInfo) => (info.hasNextPage === true ? (info.endCursor ?? null) : null)

/** What the API answers: its data, read once each question knows its shape. */
const Answer = Schema.Struct({ data: Schema.Record(Schema.String, Schema.Unknown) })
type Answer = typeof Answer.Type

const User = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	email: Schema.NullOr(Schema.String),
})
const Team = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	private: Schema.Boolean,
	members: Schema.Struct({ nodes: Schema.Array(Schema.Struct({ name: Schema.String })) }),
})
const Project = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	description: Schema.NullOr(Schema.String),
	createdAt: Schema.String,
	creator: Ref,
	lead: Ref,
	teams: ProjectTeams,
	initiatives: Schema.optional(
		Schema.Struct({ nodes: Schema.Array(Schema.Struct({ name: Schema.String })) }),
	),
})
const Issue = Schema.Struct({
	id: Schema.String,
	identifier: Schema.String,
	title: Schema.String,
	description: Schema.NullOr(Schema.String),
	createdAt: Schema.String,
	creator: Ref,
	state: Schema.Struct({ type: Schema.String }),
	priority: Schema.Finite,
	assignee: Ref,
	project: ProjectRef,
	parent: Schema.NullOr(IssueRef),
	team: Id,
})
const Comment = Schema.Struct({
	id: Schema.String,
	body: Schema.String,
	createdAt: Schema.String,
	user: Ref,
	parent: Ref,
	issue: Schema.NullOr(IssueRef),
})
const Relation = Schema.Struct({
	id: Schema.String,
	type: Schema.String,
	issue: IssueRef,
	relatedIssue: IssueRef,
})
const Document = Schema.Struct({
	id: Schema.String,
	title: Schema.String,
	content: Schema.NullOr(Schema.String),
	createdAt: Schema.String,
	creator: Ref,
	project: ProjectRef,
	issue: Schema.NullOr(IssueRef),
	team: Ref,
})

const GROUPS = new Set(["triage", "backlog", "unstarted", "started", "completed", "canceled"])
/** The kinds this tracker holds: a chat export's are not among them. */
type Held = Exclude<Paged, "labels" | "milestones" | "channels" | "messages">

// A project can appear on every item in a page. Ask for a small first page of teams inline.
const TEAM_FIELDS = "nodes { id } pageInfo { hasNextPage endCursor }"
const TEAMS = `teams(first: 10) { ${TEAM_FIELDS} }`
const MORE_TEAMS = `query($id: String!, $after: String!) {
	project(id: $id) { teams(first: ${PAGE}, after: $after) { ${TEAM_FIELDS} } } }`

/** The queries, by kind: each reads one page after a cursor. */
const QUERIES: Readonly<Record<Held, string>> = {
	projects: `query($after: String) { projects(first: ${PAGE}, after: $after) {
		nodes { id name description createdAt creator { id } lead { id } ${TEAMS} initiatives { nodes { name } } }
		pageInfo { hasNextPage endCursor } } }`,
	// the oldest first, so issues are numbered in the order they were filed: read from the end
	issues: `query($after: String) { issues(last: ${PAGE}, before: $after, orderBy: createdAt, includeArchived: false) {
		nodes { id identifier title description createdAt creator { id } state { type } priority
			assignee { id } project { id ${TEAMS} } parent { id team { id } } team { id } }
		pageInfo { hasPreviousPage startCursor } } }`,
	comments: `query($after: String) { comments(first: ${PAGE}, after: $after) {
		nodes { id body createdAt user { id } parent { id } issue { id team { id } } }
		pageInfo { hasNextPage endCursor } } }`,
	relations: `query($after: String) { issueRelations(first: ${PAGE}, after: $after) {
		nodes { id type issue { id team { id } } relatedIssue { id team { id } } }
		pageInfo { hasNextPage endCursor } } }`,
	documents: `query($after: String) { documents(first: ${PAGE}, after: $after) {
		nodes { id title content createdAt creator { id } project { id ${TEAMS} } issue { id team { id } } team { id } }
		pageInfo { hasNextPage endCursor } } }`,
}

const FIELD: Readonly<Record<Held, string>> = {
	projects: "projects",
	issues: "issues",
	comments: "comments",
	relations: "issueRelations",
	documents: "documents",
}

/** A connection's nodes and page info, read with `decode` from the answer's `field`. */
const connection = <A>(
	data: Answer["data"],
	field: string,
	decode: (
		input: unknown,
	) => Effect.Effect<
		{ readonly nodes: ReadonlyArray<A>; readonly pageInfo: PageInfo },
		Schema.SchemaError
	>,
) =>
	Effect.mapError(
		decode(data[field]),
		() => new SourceError({ why: "The source answered in a shape it shouldn't." }),
	)

/** A source over the API at `endpoint`, with a person's key; none unless the address is https. */
export const trackerApi =
	(endpoint: URL) =>
	(key: string): TrackerSource | undefined => {
		if (endpoint.protocol !== "https:") {
			return undefined
		}
		/** The API with the person's key. A question is a POST, so none is sent again by itself. */
		const client = Effect.map(
			outside,
			HttpClient.mapRequest(HttpClientRequest.setHeader("authorization", key)),
		)
		/** One question to the API: its answer's `data`, not yet read. */
		const ask = Effect.fn("Tracker.ask")(
			function* (query: string, variables: Record<string, string | null>) {
				const http = yield* client
				const request = HttpClientRequest.post(endpoint.href).pipe(
					HttpClientRequest.bodyJsonUnsafe({ query, variables }),
				)
				const response = yield* http.execute(request)
				if (response.status >= 300) {
					return yield* new SourceError({
						why: `The source answered ${response.status}.`,
						refused: response.status === 401 || response.status === 403,
					})
				}
				const body = yield* HttpClientResponse.schemaBodyJson(Answer)(response)
				return body.data
			},
			// what failed is said in fixed words: an error's own text could hold the request
			Effect.mapError((error) =>
				error instanceof SourceError
					? error
					: new SourceError({ why: "The source couldn't be read." }),
			),
			inTime("The source"),
		)

		/** Every page of a connection, for the small lists read before the person's say. */
		const all = <A>(
			field: "users" | "teams",
			nodes: string,
			decode: (
				input: unknown,
			) => Effect.Effect<
				{ readonly nodes: ReadonlyArray<A>; readonly pageInfo: PageInfo },
				Schema.SchemaError
			>,
		) =>
			Effect.gen(function* () {
				const found: Array<A> = []
				const list = field === "users" ? "people" : "teams"
				const seen = new Set<string>()
				let after: string | null = null
				while (seen.size < MAX_ROSTER_PAGES) {
					const data = yield* ask(
						`query($after: String) { ${field}(first: ${PAGE}, after: $after) { nodes { ${nodes} } pageInfo { hasNextPage endCursor } } }`,
						{ after },
					)
					const got = yield* connection(data, field, decode)
					found.push(...got.nodes)
					if (got.pageInfo.hasNextPage === false) {
						return found
					}
					after = forward(got.pageInfo)
					if (after === null || after.trim() === "" || seen.has(after)) {
						return yield* new SourceError({
							why: `The source didn't list all ${list}. Check the source and try again.`,
							unusable: true,
						})
					}
					seen.add(after)
				}
				return yield* new SourceError({
					why: `The source has more than ${MAX_ROSTER_PAGES} pages of ${list}. Try a smaller workspace.`,
					unusable: true,
				})
			})

		/** Only a project's full team list tells whether the import leaves it out. Fetch the
		 * rest once per project in this page, even if many issues name the same project. */
		const membershipsOf = (projects: ReadonlyArray<typeof ProjectRef.Type>) =>
			Effect.gen(function* () {
				const memberships = new Map<string, ReadonlyArray<string>>()
				for (const project of projects) {
					if (
						project === null ||
						!project.teams.pageInfo.hasNextPage ||
						memberships.has(project.id)
					) {
						continue
					}
					let { teams } = project
					const ids = teams.nodes.map((team) => team.id)
					const seen = new Set<string>()
					while (teams.pageInfo.hasNextPage) {
						const cursor = teams.pageInfo.endCursor
						if (cursor === null || seen.has(cursor) || seen.size >= 40) {
							return yield* new SourceError({
								why: "The source did not list all of a project's teams.",
							})
						}
						seen.add(cursor)
						const more = yield* ask(MORE_TEAMS, { id: project.id, after: cursor })
						const next = yield* Effect.mapError(
							readTeams(more["project"]),
							() => new SourceError({ why: "The source answered in a shape it shouldn't." }),
						)
						teams = next.teams
						for (const team of teams.nodes) {
							ids.push(team.id)
						}
					}
					memberships.set(project.id, ids)
				}
				const teamIds = (project: NonNullable<typeof ProjectRef.Type>) =>
					memberships.get(project.id) ?? project.teams.nodes.map((team) => team.id)
				const projectOf = (project: typeof ProjectRef.Type) =>
					project === null
						? { projectId: null }
						: { projectId: project.id, projectTeamIds: teamIds(project) }
				return { teamIds, projectOf }
			})

		const page = (kind: Paged, after: string | null): Effect.Effect<SourcePage, SourceError> =>
			kind === "labels" || kind === "milestones" || kind === "channels" || kind === "messages"
				? Effect.succeed({ items: [], next: null })
				: held(kind, after)
		const held = (kind: Held, after: string | null): Effect.Effect<SourcePage, SourceError> =>
			Effect.gen(function* () {
				const data = yield* ask(QUERIES[kind], { after })
				const read = <A>(
					decode: (
						input: unknown,
					) => Effect.Effect<
						{ readonly nodes: ReadonlyArray<A>; readonly pageInfo: PageInfo },
						Schema.SchemaError
					>,
				) => connection(data, FIELD[kind], decode)
				switch (kind) {
					case "projects": {
						const got = yield* read(Schema.decodeUnknownEffect(connectionOf(Project)))
						const { teamIds } = yield* membershipsOf(got.nodes)
						return {
							items: got.nodes.map((project) => ({
								id: project.id,
								name: project.name,
								description: project.description ?? "",
								createdAt: time(project.createdAt),
								creatorId: project.creator?.id ?? null,
								leadId: project.lead?.id ?? null,
								teamIds: teamIds(project),
								initiatives: project.initiatives?.nodes.map((initiative) => initiative.name) ?? [],
							})),
							next: forward(got.pageInfo),
						}
					}
					case "issues": {
						const got = yield* read(Schema.decodeUnknownEffect(connectionOf(Issue)))
						const { projectOf } = yield* membershipsOf(got.nodes.map((item) => item.project))
						return {
							items: got.nodes.toReversed().map((issue) => ({
								id: issue.id,
								key: issue.identifier,
								title: issue.title,
								description: issue.description ?? "",
								createdAt: time(issue.createdAt),
								creatorId: issue.creator?.id ?? null,
								group: GROUPS.has(issue.state.type) ? issue.state.type : "backlog",
								priority: issue.priority,
								assigneeId: issue.assignee?.id ?? null,
								...projectOf(issue.project),
								parentId: issue.parent?.id ?? null,
								...(issue.parent === null ? {} : { parentTeamId: issue.parent.team.id }),
								teamId: issue.team.id,
							})),
							next:
								got.pageInfo.hasPreviousPage === true ? (got.pageInfo.startCursor ?? null) : null,
						}
					}
					case "comments": {
						const got = yield* read(Schema.decodeUnknownEffect(connectionOf(Comment)))
						return {
							items: got.nodes.flatMap((comment) =>
								comment.issue === null
									? []
									: [
											{
												id: comment.id,
												issueId: comment.issue.id,
												teamId: comment.issue.team.id,
												body: comment.body,
												authorId: comment.user?.id ?? null,
												createdAt: time(comment.createdAt),
												parentId: comment.parent?.id ?? null,
											},
										],
							),
							next: forward(got.pageInfo),
						}
					}
					case "relations": {
						const got = yield* read(Schema.decodeUnknownEffect(connectionOf(Relation)))
						return {
							items: got.nodes.flatMap((relation) =>
								relation.type === "blocks" || relation.type === "duplicate"
									? [
											{
												id: relation.id,
												kind: relation.type,
												from: relation.issue.id,
												fromTeamId: relation.issue.team.id,
												to: relation.relatedIssue.id,
												toTeamId: relation.relatedIssue.team.id,
											},
										]
									: [],
							),
							next: forward(got.pageInfo),
						}
					}
					case "documents": {
						const got = yield* read(Schema.decodeUnknownEffect(connectionOf(Document)))
						const { projectOf } = yield* membershipsOf(got.nodes.map((item) => item.project))
						return {
							items: got.nodes.map((document) => ({
								id: document.id,
								title: document.title,
								content: document.content ?? "",
								createdAt: time(document.createdAt),
								creatorId: document.creator?.id ?? null,
								...projectOf(document.project),
								issueId: document.issue?.id ?? null,
								...(document.issue === null ? {} : { issueTeamId: document.issue.team.id }),
								teamId: document.team?.id ?? null,
							})),
							next: forward(got.pageInfo),
						}
					}
				}
			})

		return {
			people: Effect.map(
				all("users", "id name email", Schema.decodeUnknownEffect(connectionOf(User))),
				(users) => users.map((user) => ({ id: user.id, name: user.name, email: user.email })),
			),
			teams: Effect.map(
				all(
					"teams",
					"id name private members { nodes { name } }",
					Schema.decodeUnknownEffect(connectionOf(Team)),
				),
				(teams) =>
					teams.map((team) => ({
						id: team.id,
						name: team.name,
						private: team.private,
						members: team.members.nodes.map((member) => member.name),
					})),
			),
			page,
		}
	}
