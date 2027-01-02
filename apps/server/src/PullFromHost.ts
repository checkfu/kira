import { checkState } from "@kira/board/PullRequests"
import { PullNow } from "@kira/board/PullMerge"
import * as Effect from "effect/Effect"
import type * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import { getWith, postWith } from "./GitHubApi.ts"
import { SourceError } from "./ImportJob.ts"

// A pull request as the code host says it stands at this moment, for merging it: which branch it
// goes into, the commit at its head, and how the checks on that commit stand. Read by the workspace's
// app on GitHub where it is on the repository, else with no token, so only a public one; what can't be
// read whole is an error, never a guess.

/** The most checks a page lists, and the most pages read: more than that can't be vouched for. */
const PAGE = 100
const PAGES_MOST = 5

const Pull = Schema.Struct({
	node_id: Schema.optional(Schema.String),
	auto_merge: Schema.optional(Schema.NullOr(Schema.Struct({}))),
	number: Schema.Int,
	state: Schema.String,
	draft: Schema.optional(Schema.NullOr(Schema.Boolean)),
	merged: Schema.Boolean,
	base: Schema.Struct({ ref: Schema.String }),
	head: Schema.Struct({ sha: Schema.String }),
	body: Schema.optional(Schema.NullOr(Schema.String)),
	changed_files: Schema.optional(Schema.Int),
})

const Runs = Schema.Struct({
	total_count: Schema.Int,
	check_runs: Schema.Array(
		Schema.Struct({ status: Schema.String, conclusion: Schema.NullOr(Schema.String) }),
	),
})
/** The older kind of check, all of a commit's together: "pending" with none at all, so counted. */
const Statuses = Schema.Struct({ total_count: Schema.Int, state: Schema.String })

/** The workspace's app's token to read a repository with (owner/name); undefined where it is not on it. */
export type ReadToken = (repo: string) => Effect.Effect<Redacted.Redacted | undefined, SourceError>
type Get = ReturnType<typeof getWith>

/** What failed, for someone who has no token to give here. */
const read = (get: Get, path: string) =>
	Effect.mapError(
		get(path),
		({ refused }) =>
			new SourceError({
				why:
					refused === true
						? "GitHub doesn't show kira this pull request: its repository may be private."
						: "GitHub couldn't be read just now.",
			}),
	)
export const asked = <S extends Schema.Top & { readonly DecodingServices: never }>(
	get: Get,
	path: string,
	shape: S,
): Effect.Effect<S["Type"], SourceError> =>
	Effect.flatMap(read(get, path), (body) =>
		Effect.mapError(
			Schema.decodeUnknownEffect(shape)(body),
			() => new SourceError({ why: "GitHub answered in a shape it shouldn't." }),
		),
	)

/** Every check run on a commit. */
const runsOn = (get: Get, repo: string, sha: string) =>
	Effect.gen(function* () {
		const page = (at: number) =>
			asked(get, `/repos/${repo}/commits/${sha}/check-runs?per_page=${PAGE}&page=${at}`, Runs)
		const first = yield* page(1)
		const pages = Math.ceil(first.total_count / PAGE)
		if (pages > PAGES_MOST) {
			return yield* new SourceError({ why: "It has more checks than kira reads." })
		}
		const rest = yield* Effect.forEach(
			Array.from({ length: Math.max(0, pages - 1) }, (_, index) => index + 2),
			page,
			{ concurrency: 2 },
		)
		return [first, ...rest].flatMap((each) => each.check_runs)
	})

/** What its branch requires, and how each check that is reported stands. */
const LATER = `query($owner: String!, $name: String!, $number: Int!) {
	repository(owner: $owner, name: $name) {
		autoMergeAllowed
		pullRequest(number: $number) {
			mergeStateStatus
			isMergeQueueEnabled
			baseRef { refUpdateRule { requiredStatusCheckContexts } }
			statusCheckRollup { contexts(first: 100) { nodes {
				... on CheckRun { name status isRequired(pullRequestNumber: $number) }
				... on StatusContext { name: context status: state isRequired(pullRequestNumber: $number) }
			} } }
		}
	}
}`
const Required = Schema.Struct({
	data: Schema.Struct({
		repository: Schema.Struct({
			autoMergeAllowed: Schema.Boolean,
			pullRequest: Schema.Struct({
				mergeStateStatus: Schema.String,
				isMergeQueueEnabled: Schema.Boolean,
				/** null where the reader may not see the branch's rules */
				baseRef: Schema.NullOr(
					Schema.Struct({
						refUpdateRule: Schema.NullOr(
							Schema.Struct({
								requiredStatusCheckContexts: Schema.NullOr(
									Schema.Array(Schema.NullOr(Schema.String)),
								),
							}),
						),
					}),
				),
				statusCheckRollup: Schema.NullOr(
					Schema.Struct({
						contexts: Schema.Struct({
							nodes: Schema.Array(
								Schema.Struct({
									name: Schema.String,
									status: Schema.String,
									isRequired: Schema.Boolean,
								}),
							),
						}),
					}),
				),
			}),
		}),
	}),
})
/** A check run's word, and an older status's, for one that is over. */
const OVER = new Set(["COMPLETED", "SUCCESS", "FAILURE", "ERROR"])

/**
 * Whether the host would hold one whose checks are running until those its branch requires pass. It says
 * `can` only on seeing a required check that is not over: a pull request held by a review alone would
 * be merged at the approval, whatever its checks say. Not being told is never an error here, since
 * merging now goes on without it.
 */
const laterOf = (
	token: Redacted.Redacted | undefined,
	repo: string,
	number: number,
): Effect.Effect<PullNow["later"]> =>
	Effect.gen(function* () {
		if (token === undefined) {
			return "unknown"
		}
		const [owner = "", name = ""] = repo.split("/")
		const { data } = yield* Effect.flatMap(
			postWith(token)("/graphql", { query: LATER, variables: { owner, name, number } }),
			Schema.decodeUnknownEffect(Required),
		)
		const { autoMergeAllowed, pullRequest: pull } = data.repository
		// a branch with a merge queue takes it whatever the repository's setting says
		if (!autoMergeAllowed && !pull.isMergeQueueEnabled) {
			return "not_allowed"
		}
		switch (pull.mergeStateStatus) {
			case "CLEAN":
			case "HAS_HOOKS":
			case "UNSTABLE": {
				return "not_waited"
			}
			case "BLOCKED": {
				const reported = pull.statusCheckRollup?.contexts.nodes ?? []
				const isOver = ({ status }: { readonly status: string }) => OVER.has(status)
				const named = pull.baseRef?.refUpdateRule?.requiredStatusCheckContexts ?? []
				// one the branch names may not be reported yet: another check has to end before it begins
				const waits =
					reported.some((each) => each.isRequired && !isOver(each)) ||
					named.some((name) => !reported.some((each) => each.name === name && isOver(each)))
				return waits ? "can" : "unknown"
			}
			default: {
				return "unknown"
			}
		}
	}).pipe(Effect.orElseSucceed(() => "unknown" as const))

/** A pull request as it stands now, or why it could not be read. */
export const pullFromHost = (
	repo: string,
	number: number,
	tokenFor?: ReadToken,
): Effect.Effect<PullNow, SourceError> =>
	Effect.map(wholePull(repo, number, tokenFor), ({ now }) => now)

/** The same, with its description and how many files it changes. */
export const wholePull = (repo: string, number: number, tokenFor?: ReadToken) =>
	Effect.gen(function* () {
		const token = yield* tokenFor?.(repo) ?? Effect.undefined
		const get = getWith(token ?? null)
		const pull = yield* asked(get, `/repos/${repo}/pulls/${number}`, Pull)
		const sha = pull.head.sha
		const [runs, older] = yield* Effect.all(
			[runsOn(get, repo, sha), asked(get, `/repos/${repo}/commits/${sha}/status`, Statuses)],
			{ concurrency: 2 },
		)
		const states = new Set(runs.map((run) => checkState(run.status, run.conclusion)))
		if (older.total_count > 0) {
			states.add(
				older.state === "success" ? "passed" : older.state === "pending" ? "running" : "failed",
			)
		}
		const stands = pull.merged
			? "merged"
			: pull.state !== "open"
				? "closed"
				: pull.draft === true
					? "draft"
					: "open"
		const checks = states.has("failed")
			? "failing"
			: states.has("running")
				? "running"
				: states.size === 0
					? "none"
					: "passing"
		const now = {
			repo,
			number,
			stands,
			into: pull.base.ref,
			head: sha,
			checks,
			later:
				stands === "open" && (pull.auto_merge ?? null) !== null
					? "set"
					: stands === "open" && checks === "running"
						? yield* laterOf(token, repo, number)
						: "unknown",
		}
		return {
			now: yield* Effect.mapError(
				Schema.decodeUnknownEffect(PullNow)(now),
				() => new SourceError({ why: "GitHub answered in a shape it shouldn't." }),
			),
			/** GitHub's own name for it, which its auto-merge is asked by */
			node: pull.node_id ?? "",
			body: pull.body ?? "",
			files: pull.changed_files ?? 0,
		}
	})
