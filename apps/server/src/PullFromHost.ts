import { checkState } from "@kira/board/PullRequests"
import { PullNow } from "@kira/board/PullMerge"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { getWith } from "./GitHubApi.ts"
import { SourceError } from "./ImportJob.ts"

// A pull request as the code host says it stands at this moment, for merging it: which branch it
// goes into, the commit at its head, and how the checks on that commit stand. Read with no token, so
// only of a public repository; what can't be read whole is an error, never a guess.

/** The most checks a page lists, and the most pages read: more than that can't be vouched for. */
const PAGE = 100
const PAGES_MOST = 5

const Pull = Schema.Struct({
	number: Schema.Int,
	state: Schema.String,
	draft: Schema.optional(Schema.NullOr(Schema.Boolean)),
	merged: Schema.Boolean,
	base: Schema.Struct({ ref: Schema.String }),
	head: Schema.Struct({ sha: Schema.String }),
})

const Runs = Schema.Struct({
	total_count: Schema.Int,
	check_runs: Schema.Array(
		Schema.Struct({ status: Schema.String, conclusion: Schema.NullOr(Schema.String) }),
	),
})
/** The older kind of check, all of a commit's together: "pending" with none at all, so counted. */
const Statuses = Schema.Struct({ total_count: Schema.Int, state: Schema.String })

/** What failed, for someone who has no token to give here. */
const read = (path: string) =>
	Effect.mapError(
		getWith(null)(path),
		({ refused }) =>
			new SourceError({
				why:
					refused === true
						? "GitHub doesn't show kira this pull request: its repository may be private."
						: "GitHub couldn't be read just now.",
			}),
	)
const asked = <S extends Schema.Top & { readonly DecodingServices: never }>(
	path: string,
	shape: S,
): Effect.Effect<S["Type"], SourceError> =>
	Effect.flatMap(read(path), (body) =>
		Effect.mapError(
			Schema.decodeUnknownEffect(shape)(body),
			() => new SourceError({ why: "GitHub answered in a shape it shouldn't." }),
		),
	)

/** Every check run on a commit. */
const runsOn = (repo: string, sha: string) =>
	Effect.gen(function* () {
		const page = (at: number) =>
			asked(`/repos/${repo}/commits/${sha}/check-runs?per_page=${PAGE}&page=${at}`, Runs)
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

/** A pull request as it stands now, or why it could not be read. */
export const pullFromHost = (repo: string, number: number): Effect.Effect<PullNow, SourceError> =>
	Effect.gen(function* () {
		const pull = yield* asked(`/repos/${repo}/pulls/${number}`, Pull)
		const sha = pull.head.sha
		const [runs, older] = yield* Effect.all(
			[runsOn(repo, sha), asked(`/repos/${repo}/commits/${sha}/status`, Statuses)],
			{ concurrency: 2 },
		)
		const states = new Set(runs.map((run) => checkState(run.status, run.conclusion)))
		if (older.total_count > 0) {
			states.add(
				older.state === "success" ? "passed" : older.state === "pending" ? "running" : "failed",
			)
		}
		const now = {
			repo,
			number,
			stands: pull.merged
				? "merged"
				: pull.state !== "open"
					? "closed"
					: pull.draft === true
						? "draft"
						: "open",
			into: pull.base.ref,
			head: sha,
			checks: states.has("failed")
				? "failing"
				: states.has("running")
					? "running"
					: states.size === 0
						? "none"
						: "passing",
		}
		return yield* Effect.mapError(
			Schema.decodeUnknownEffect(PullNow)(now),
			() => new SourceError({ why: "GitHub answered in a shape it shouldn't." }),
		)
	})
