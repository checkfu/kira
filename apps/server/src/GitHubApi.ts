import type {
	Paged,
	TrackerComment,
	TrackerIssue,
	TrackerLabel,
	TrackerMilestone,
	TrackerPerson,
	TrackerTeam,
} from "@kira/board/TrackerImport"
import * as Effect from "effect/Effect"
import * as HttpClient from "effect/http/HttpClient"
import type { HttpClientError } from "effect/http/HttpClientError"
import * as HttpClientRequest from "effect/http/HttpClientRequest"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as Option from "effect/Option"
import * as Redacted from "effect/Redacted"
import * as Schedule from "effect/Schedule"
import * as Schema from "effect/Schema"
import { readKey } from "@kira/board/GitHubKey"
import { inTime, SourceError } from "./ImportJob.ts"
import type { SourcePage, TrackerSource } from "./ImportJob.ts"
import { outside } from "./Outside.ts"

// The one file that asks GitHub's public REST API for anything: `getWith`, which PullFromHost.ts
// reads a pull request with too, `postWith`, which the workspace's own app gets its tokens by, and
// `sendAs`, by which a person reviews and merges as themselves. Here, issues are read for an import. A public repository is read
// with no token. For a private one the person pastes a token on the import screen; it goes only to api.github.com, over https, with redirects refused, and
// is kept only while the import runs, like any import's key.
//
// What comes in: each repository as a team (a private one only if ticked in), its issues with
// their comments, labels and milestones, and its assignees as the people to match. Pull requests
// stay behind. Ids are made from the repository and the issue's number, so a second import adds
// nothing.

const API = "https://api.github.com"
/** How many records a page asks for: GitHub's most. */
const PAGE = 100
const User = Schema.NullOr(Schema.Struct({ login: Schema.String }))
const Repo = Schema.Struct({ full_name: Schema.String, private: Schema.Boolean })
const Label = Schema.Struct({ id: Schema.Int, name: Schema.String, color: Schema.String })
const Milestone = Schema.Struct({
	number: Schema.Int,
	title: Schema.String,
	due_on: Schema.optional(Schema.NullOr(Schema.String)),
	created_at: Schema.String,
})
const Issue = Schema.Struct({
	number: Schema.Int,
	title: Schema.String,
	body: Schema.NullOr(Schema.String),
	state: Schema.String,
	state_reason: Schema.optional(Schema.NullOr(Schema.String)),
	created_at: Schema.String,
	user: User,
	assignee: User,
	assignees: Schema.optional(Schema.NullOr(Schema.Array(User))),
	labels: Schema.optional(Schema.Array(Label)),
	milestone: Schema.optional(Schema.NullOr(Milestone)),
	pull_request: Schema.optional(Schema.Unknown),
})
const Comment = Schema.Struct({
	id: Schema.Int,
	body: Schema.NullOr(Schema.String),
	created_at: Schema.String,
	user: User,
	issue_url: Schema.String,
})
const decodeRepo = Schema.decodeUnknownEffect(Repo)
const decodeIssues = Schema.decodeUnknownEffect(Schema.Array(Issue))
const decodeLabels = Schema.decodeUnknownEffect(Schema.Array(Label))
const decodeMilestones = Schema.decodeUnknownEffect(Schema.Array(Milestone))
const decodeComments = Schema.decodeUnknownEffect(Schema.Array(Comment))
const decodeUsers = Schema.decodeUnknownEffect(
	Schema.Array(Schema.Struct({ login: Schema.String })),
)

const time = (iso: string) => Date.parse(iso)

/** An issue's id here: its repository and number (owner.name-12), the same on every import. */
const issueIdOf = (repo: string, number: number) => `${repo.replace("/", ".")}-${number}`

/** The key an issue is still found by: the repository's name in letters, and its number. */
export const keyOf = (repo: string, number: number) => {
	const name = (repo.split("/")[1] ?? "")
		.replaceAll(/[^A-Za-z0-9]/gu, "")
		.replace(/^[0-9]+/u, "")
		.slice(0, 10)
	return `${name === "" ? "GH" : name.toUpperCase()}-${number}`
}

/** A label and a milestone as an issue names them, by ids that are the same on every import. */
const labelOf = (repo: string, label: typeof Label.Type) => ({
	id: `${repo.replace("/", ".")}-label-${label.id}`,
	name: label.name,
})
const milestoneOf = (repo: string, milestone: typeof Milestone.Type) => ({
	id: `${repo.replace("/", ".")}-milestone-${milestone.number}`,
	name: milestone.title,
})

const trackerLabelOf = (repo: string, label: typeof Label.Type): TrackerLabel => ({
	...labelOf(repo, label),
	color: label.color,
	teamId: repo,
})

/** A milestone in the importer's shape: GitHub says its due day as a moment early in it, in UTC. */
const trackerMilestoneOf = (repo: string, milestone: typeof Milestone.Type): TrackerMilestone => ({
	...milestoneOf(repo, milestone),
	due:
		milestone.due_on === undefined || milestone.due_on === null
			? null
			: Number(milestone.due_on.slice(0, 10).replaceAll("-", "")),
	createdAt: time(milestone.created_at),
	teamId: repo,
})

/** Who is assigned beside the one assignee an issue here has. */
const othersOf = (issue: typeof Issue.Type): ReadonlyArray<string> =>
	(issue.assignees ?? []).flatMap((user) =>
		user === null || user.login === issue.assignee?.login ? [] : [user.login],
	)

/** A GitHub issue in the importer's shape; undefined for a pull request, which stays behind. */
const trackerIssueOf = (repo: string, issue: typeof Issue.Type): TrackerIssue | undefined =>
	issue.pull_request === undefined
		? {
				id: issueIdOf(repo, issue.number),
				key: keyOf(repo, issue.number),
				title: issue.title,
				description: issue.body ?? "",
				createdAt: time(issue.created_at),
				creatorId: issue.user?.login ?? null,
				// open is still to do; closed as not planned is dropped; closed otherwise is done
				group:
					issue.state === "open"
						? "unstarted"
						: issue.state_reason === "not_planned"
							? "canceled"
							: "completed",
				priority: 0,
				assigneeId: issue.assignee?.login ?? null,
				projectId: null,
				parentId: null,
				teamId: repo,
				labels: (issue.labels ?? []).map((label) => labelOf(repo, label)),
				milestone:
					issue.milestone === undefined || issue.milestone === null
						? null
						: milestoneOf(repo, issue.milestone),
				alsoAssigned: othersOf(issue),
			}
		: undefined

/** A comment in the importer's shape: on the issue its address names. */
const trackerCommentOf = (repo: string, comment: typeof Comment.Type): TrackerComment => ({
	id: `${repo.replace("/", ".")}-comment-${comment.id}`,
	issueId: issueIdOf(repo, Number(comment.issue_url.split("/").at(-1))),
	teamId: repo,
	body: comment.body ?? "",
	authorId: comment.user?.login ?? null,
	...(comment.user === null ? {} : { authorName: comment.user.login }),
	createdAt: time(comment.created_at),
	parentId: null,
})

/** A body that did not read as GitHub's, said in fixed words. */
const shaped = <A, E>(decoded: Effect.Effect<A, E>) =>
	Effect.mapError(
		decoded,
		() => new SourceError({ why: "GitHub answered in a shape it shouldn't." }),
	)

/** Where a page of a kind starts: which repository, and which of its pages. */
const startOf = (after: string | null) => {
	const [repo = 0, page = 1] = (after ?? "0:1").split(":").map(Number)
	return { repo, page }
}

/** GitHub's API as it is reached here, with a token or none. */
const clientWith = (token: Redacted.Redacted | null) =>
	Effect.map(outside, (http) =>
		http.pipe(
			HttpClient.mapRequest((request) =>
				request.pipe(
					HttpClientRequest.prependUrl(API),
					HttpClientRequest.setHeaders({
						accept: "application/vnd.github+json",
						"user-agent": "kira-import",
						"x-github-api-version": "2022-11-28",
					}),
					token === null ? (same) => same : HttpClientRequest.bearerToken(token),
				),
			),
		),
	)

/** A read that never got an answer is sent again, twice at most; any answer is GitHub's word and is kept. */
const again = (http: HttpClient.HttpClient) =>
	http.pipe(
		HttpClient.retryTransient({
			retryOn: "errors-only",
			times: 2,
			schedule: Schedule.exponential("250 millis"),
		}),
	)

/** One read of the API, with a token or none: its body, not yet decoded. */
export const getWith = (token: Redacted.Redacted | null) => (path: string) =>
	answered(Effect.flatMap(clientWith(token), (http) => again(http).get(path)))

/** One request that makes something there, sent once: its answer's body, not yet decoded. */
export const postWith = (token: Redacted.Redacted | null) => (path: string, body: Schema.Json) =>
	answered(
		Effect.flatMap(clientWith(token), (http) =>
			http.execute(HttpClientRequest.post(path).pipe(HttpClientRequest.bodyJsonUnsafe(body))),
		),
	)

/** What GitHub did with what a person asked of it: its answer's body, or the status and its own words for why not. */
type Sent =
	| { readonly _tag: "Taken"; readonly body: Schema.Json }
	| { readonly _tag: "Refused"; readonly status: number; readonly why: string }

/** A refusal's words: what it says in general, and what it says of this request. */
const Refusal = Schema.Struct({
	message: Schema.String,
	errors: Schema.optional(Schema.Array(Schema.Unknown)),
})
const saysWhy = Schema.is(Schema.Struct({ message: Schema.String }))
const refusalOf = ({ message, errors = [] }: typeof Refusal.Type): string => {
	const ofThis = errors.flatMap((error) =>
		typeof error === "string" ? [error] : saysWhy(error) ? [error.message] : [],
	)
	return (ofThis.length === 0 ? message : ofThis.join(" ")).slice(0, 300)
}

/**
 * One request a person made, sent once with their own token. Its refusal is an answer; a failure means
 * it is not known whether GitHub took it.
 */
export const sendAs =
	(token: Redacted.Redacted) =>
	(method: "POST" | "PUT", path: string, body: Schema.Json): Effect.Effect<Sent, SourceError> =>
		Effect.gen(function* () {
			const http = yield* clientWith(token)
			const response = yield* http.execute(
				HttpClientRequest.make(method)(path).pipe(HttpClientRequest.bodyJsonUnsafe(body)),
			)
			if (response.status >= 500) {
				return yield* new SourceError({ why: `GitHub answered ${response.status}.` })
			}
			if (response.status >= 300) {
				const said = yield* Effect.option(HttpClientResponse.schemaBodyJson(Refusal)(response))
				return {
					_tag: "Refused",
					status: response.status,
					why: Option.match(said, {
						onNone: () => `It answered ${response.status}.`,
						onSome: refusalOf,
					}),
				} satisfies Sent
			}
			// taken, whatever its answer says of it
			const answer = yield* Effect.orElseSucceed(response.json, () => null)
			return { _tag: "Taken", body: answer } satisfies Sent
		}).pipe(
			Effect.mapError((error) =>
				error instanceof SourceError ? error : new SourceError({ why: "GitHub didn't answer." }),
			),
			inTime("GitHub"),
		)

/**
 * One request to where GitHub gives a person's own tokens. It says no with a 200 and an `error`, which
 * is the caller's to read.
 */
export const personToken = (body: Readonly<Record<string, string>>) =>
	answered(
		Effect.flatMap(outside, (http) =>
			http.execute(
				HttpClientRequest.post("https://github.com/login/oauth/access_token").pipe(
					HttpClientRequest.setHeaders({ accept: "application/json", "user-agent": "kira" }),
					HttpClientRequest.bodyJsonUnsafe(body),
				),
			),
		),
	)

/** GitHub's answer to a request: its body, or why there is none. */
const answered = Effect.fn("GitHub.ask")(
	function* (asked: Effect.Effect<HttpClientResponse.HttpClientResponse, HttpClientError>) {
		const response = yield* asked
		if (response.status === 403 || response.status === 429) {
			// out of reads for the hour: worth trying again later, unless the token itself was refused
			const later =
				response.status === 429 ||
				response.headers["x-ratelimit-remaining"] === "0" ||
				response.headers["retry-after"] !== undefined
			return yield* new SourceError({
				why: later
					? "GitHub has no more reads for now. A token gives more; or it goes on later."
					: "GitHub refused the token.",
				refused: !later,
			})
		}
		if (response.status === 401) {
			return yield* new SourceError({ why: "GitHub refused the token.", refused: true })
		}
		if (response.status === 404) {
			return yield* new SourceError({
				why: "GitHub has no such repository, or it is private and needs a token.",
				refused: true,
			})
		}
		if (response.status >= 300) {
			return yield* new SourceError({
				why: `GitHub answered ${response.status}.`,
				declined: response.status === 422,
			})
		}
		return yield* HttpClientResponse.schemaBodyJson(Schema.Unknown)(response)
	},
	// what failed is said in fixed words: an error's own text could hold the request
	Effect.mapError((error) =>
		error instanceof SourceError ? error : new SourceError({ why: "GitHub couldn't be read." }),
	),
	inTime("GitHub"),
)

/**
 * A source over GitHub with an import's key; none unless the key names repositories rightly. With no
 * token of the person's, a repository the workspace's own app is on is read as that app.
 */
export const githubApi = (
	key: string,
	appToken: (repo: string) => Effect.Effect<Redacted.Redacted | undefined, SourceError> = () =>
		Effect.undefined,
): TrackerSource | undefined => {
	const read = readKey(key)
	if (read === undefined) {
		return undefined
	}
	const { repos, token } = read
	const given = token === null ? null : Redacted.make(token)
	const get = (repo: string, path: string) =>
		Effect.flatMap(given === null ? appToken(repo) : Effect.succeed(given), (as) =>
			getWith(as ?? null)(`/repos/${repo}${path}`),
		)

	/** One page of what a repository lists, and where the next starts. */
	const pageOf = <A>(
		path: (repo: string, page: number) => string,
		decode: (body: unknown) => Effect.Effect<ReadonlyArray<A>, Schema.SchemaError>,
		shape: (
			repo: string,
			item: A,
		) => TrackerIssue | TrackerComment | TrackerLabel | TrackerMilestone | undefined,
		after: string | null,
	): Effect.Effect<SourcePage, SourceError> =>
		Effect.gen(function* () {
			const start = startOf(after)
			const repo = repos[start.repo]
			if (repo === undefined) {
				return { items: [], next: null }
			}
			const got = yield* shaped(decode(yield* get(repo, path(repo, start.page))))
			const full = got.length === PAGE
			const next = full
				? `${start.repo}:${start.page + 1}`
				: start.repo + 1 < repos.length
					? `${start.repo + 1}:1`
					: null
			return { items: got.flatMap((item) => shape(repo, item) ?? []), next }
		})

	return {
		// the people to match: each repository's assignees, one page of them
		people: Effect.map(
			Effect.forEach(repos, (repo) =>
				Effect.flatMap(get(repo, `/assignees?per_page=${PAGE}`), (body) =>
					shaped(decodeUsers(body)),
				),
			),
			(lists): ReadonlyArray<TrackerPerson> => {
				const logins = [...new Set(lists.flat().map((user) => user.login))]
				return logins.map((login) => ({ id: login, name: login, email: null }))
			},
		),
		teams: Effect.forEach(repos, (repo) =>
			Effect.map(
				Effect.flatMap(get(repo, ""), (body) => shaped(decodeRepo(body))),
				(found): TrackerTeam => ({
					id: repo,
					name: found.full_name,
					private: found.private,
					members: null,
				}),
			),
		),
		page: (kind: Paged, after: string | null) => {
			switch (kind) {
				case "labels":
					return pageOf(
						(repo, page) => `/labels?per_page=${PAGE}&page=${page}`,
						decodeLabels,
						trackerLabelOf,
						after,
					)
				case "milestones":
					return pageOf(
						(repo, page) => `/milestones?state=all&per_page=${PAGE}&page=${page}`,
						decodeMilestones,
						trackerMilestoneOf,
						after,
					)
				case "issues":
					// the oldest first, so issues are numbered in the order they were filed
					return pageOf(
						(repo, page) =>
							`/issues?state=all&sort=created&direction=asc&per_page=${PAGE}&page=${page}`,
						decodeIssues,
						trackerIssueOf,
						after,
					)
				case "comments":
					return pageOf(
						(repo, page) =>
							`/issues/comments?sort=created&direction=asc&per_page=${PAGE}&page=${page}`,
						decodeComments,
						trackerCommentOf,
						after,
					)
				default:
					// GitHub issues have no projects, relations or documents to bring
					return Effect.succeed({ items: [], next: null })
			}
		},
	}
}
