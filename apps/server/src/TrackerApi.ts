import type { Paged } from "@kira/board/TrackerImport"
import * as Effect from "effect/Effect"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientRequest from "effect/http/HttpClientRequest"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as Schema from "effect/Schema"
import { inTime, SourceError } from "./ImportJob.ts"
import type { SourcePage, TrackerSource } from "./ImportJob.ts"

// The one file that talks to the tracker an import reads from: a GraphQL API at the address
// the workspace's config names (TRACKER_API_URL). Its key goes only to that address, over
// https, and a redirect is refused rather than followed, so it never reaches another host.

/** How many records a page asks for. */
const PAGE = 50

const Ref = Schema.NullOr(Schema.Struct({ id: Schema.String }))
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
	project: Ref,
	parent: Ref,
	team: Schema.Struct({ id: Schema.String }),
})
const Comment = Schema.Struct({
	id: Schema.String,
	body: Schema.String,
	createdAt: Schema.String,
	user: Ref,
	parent: Ref,
	issue: Ref,
})
const Relation = Schema.Struct({
	id: Schema.String,
	type: Schema.String,
	issue: Schema.Struct({ id: Schema.String }),
	relatedIssue: Schema.Struct({ id: Schema.String }),
})
const Update = Schema.Struct({
	id: Schema.String,
	body: Schema.String,
	createdAt: Schema.String,
	user: Ref,
	project: Schema.Struct({ id: Schema.String }),
	health: Schema.NullOr(Schema.String),
})

const Document = Schema.Struct({
	id: Schema.String,
	title: Schema.String,
	content: Schema.NullOr(Schema.String),
	createdAt: Schema.String,
	creator: Ref,
	project: Ref,
	issue: Ref,
	team: Ref,
})

const GROUPS = new Set(["triage", "backlog", "unstarted", "started", "completed", "canceled"])
const HEALTH = new Map([
	["onTrack", "on_track"],
	["atRisk", "at_risk"],
	["offTrack", "off_track"],
])

/** The kinds this tracker holds: a chat export's are not among them. */
type Held = Exclude<Paged, "channels" | "messages">

/** The queries, by kind: each reads one page after a cursor. */
const QUERIES: Readonly<Record<Held, string>> = {
	projects: `query($after: String) { projects(first: ${PAGE}, after: $after) {
		nodes { id name description createdAt creator { id } lead { id } initiatives { nodes { name } } }
		pageInfo { hasNextPage endCursor } } }`,
	// the oldest first, so issues are numbered in the order they were filed: read from the end
	issues: `query($after: String) { issues(last: ${PAGE}, before: $after, orderBy: createdAt, includeArchived: false) {
		nodes { id identifier title description createdAt creator { id } state { type } priority
			assignee { id } project { id } parent { id } team { id } }
		pageInfo { hasPreviousPage startCursor } } }`,
	comments: `query($after: String) { comments(first: ${PAGE}, after: $after) {
		nodes { id body createdAt user { id } parent { id } issue { id } }
		pageInfo { hasNextPage endCursor } } }`,
	relations: `query($after: String) { issueRelations(first: ${PAGE}, after: $after) {
		nodes { id type issue { id } relatedIssue { id } }
		pageInfo { hasNextPage endCursor } } }`,
	updates: `query($after: String) { projectUpdates(first: ${PAGE}, after: $after) {
		nodes { id body createdAt user { id } project { id } health }
		pageInfo { hasNextPage endCursor } } }`,
	documents: `query($after: String) { documents(first: ${PAGE}, after: $after) {
		nodes { id title content createdAt creator { id } project { id } issue { id } team { id } }
		pageInfo { hasNextPage endCursor } } }`,
}

const FIELD: Readonly<Record<Held, string>> = {
	projects: "projects",
	issues: "issues",
	comments: "comments",
	relations: "issueRelations",
	updates: "projectUpdates",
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
		/** One question to the API: its answer's `data`, not yet read. */
		const ask = (query: string, variables: Record<string, string | null>) =>
			Effect.gen(function* () {
				const http = yield* HttpClient.HttpClient
				const request = HttpClientRequest.post(endpoint.href).pipe(
					HttpClientRequest.setHeader("authorization", key),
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
			}).pipe(
				Effect.provide(FetchHttpClient.layer),
				// the key goes to this one host: a redirect is never followed. It comes back as its
				// own 3xx answer, refused above like any answer that is not the body asked for.
				// ("error" would say the same, but the Workers runtime takes only "follow" and
				// "manual", and throws on it before any request is made.)
				Effect.provideService(FetchHttpClient.RequestInit, { redirect: "manual" }),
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
			field: string,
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
				let after: string | null = null
				for (let pages = 0; pages < 40; pages += 1) {
					const data = yield* ask(
						`query($after: String) { ${field}(first: ${PAGE}, after: $after) { nodes { ${nodes} } pageInfo { hasNextPage endCursor } } }`,
						{ after },
					)
					const got = yield* connection(data, field, decode)
					found.push(...got.nodes)
					after = forward(got.pageInfo)
					if (after === null) {
						break
					}
				}
				return found
			})

		const page = (kind: Paged, after: string | null): Effect.Effect<SourcePage, SourceError> =>
			kind === "channels" || kind === "messages"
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
						return {
							items: got.nodes.map((project) => ({
								id: project.id,
								name: project.name,
								description: project.description ?? "",
								createdAt: time(project.createdAt),
								creatorId: project.creator?.id ?? null,
								leadId: project.lead?.id ?? null,
								initiatives: project.initiatives?.nodes.map((initiative) => initiative.name) ?? [],
							})),
							next: forward(got.pageInfo),
						}
					}
					case "issues": {
						const got = yield* read(Schema.decodeUnknownEffect(connectionOf(Issue)))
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
								projectId: issue.project?.id ?? null,
								parentId: issue.parent?.id ?? null,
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
												to: relation.relatedIssue.id,
											},
										]
									: [],
							),
							next: forward(got.pageInfo),
						}
					}
					case "updates": {
						const got = yield* read(Schema.decodeUnknownEffect(connectionOf(Update)))
						return {
							items: got.nodes.map((update) => ({
								id: update.id,
								projectId: update.project.id,
								body: update.body,
								authorId: update.user?.id ?? null,
								createdAt: time(update.createdAt),
								health: HEALTH.get(update.health ?? "") ?? "on_track",
							})),
							next: forward(got.pageInfo),
						}
					}
					case "documents": {
						const got = yield* read(Schema.decodeUnknownEffect(connectionOf(Document)))
						return {
							items: got.nodes.map((document) => ({
								id: document.id,
								title: document.title,
								content: document.content ?? "",
								createdAt: time(document.createdAt),
								creatorId: document.creator?.id ?? null,
								projectId: document.project?.id ?? null,
								issueId: document.issue?.id ?? null,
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
