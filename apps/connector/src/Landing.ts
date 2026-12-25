import { reviewBranch } from "./ReviewBranch.ts"
import type {
	CommitOutcome,
	LocalCommit,
	MergeOutcome,
	MergeWords,
	NotLanded,
	PullPushOutcome,
	PullWords,
	PushOutcome,
} from "@kira/wire/Machine"
import { isRefName } from "@kira/wire/MachineApi"
import * as Effect from "effect/Effect"
import { ChildProcess } from "effect/process"
import { ChildProcessSpawner } from "effect/process/ChildProcessSpawner"
import { printed } from "./ProgramOutput.ts"
import type { Places } from "./Places.ts"

/**
 * How a session's work leaves this machine: its branch is pushed and its pull request opened, or
 * that pull request is merged. Each time it is its owner's own press in kira that asked, for that
 * one thing; nothing here runs by itself.
 *
 * What runs is the person's own `git` and `gh`, with the sign-ins they already have: kira is given
 * none. Only the session's own branch is pushed, never with force, and never the repository's
 * default branch, and only a pull request from that branch is merged, whatever kira says. A merge names the commit its owner was shown, and goes by the code host's rules
 * for the branch: no `--admin`, no `--auto`.
 */

/** What a program answered: its exit code and what it printed. */
export interface Ran {
	readonly code: number
	readonly out: string
	readonly err: string
}
/** The program is not on this machine. */
export const NOT_THERE = -3
export type Run = (
	program: "git" | "gh",
	cwd: string,
	args: ReadonlyArray<string>,
) => Effect.Effect<Ran>

/** A push may run the repository's own hooks first: it is given longer than it should need. */
const TIME = 100_000

/** Runs as the person, never asking at a prompt. */
export const runHere = (
	program: "git" | "gh",
	cwd: string,
	args: ReadonlyArray<string>,
): Effect.Effect<Ran, never, ChildProcessSpawner> =>
	Effect.gen(function* () {
		const spawner = yield* ChildProcessSpawner
		const ran = Effect.scoped(
			Effect.gen(function* () {
				const child = yield* spawner.spawn(
					ChildProcess.make(program, [...args], {
						cwd,
						env: { GIT_TERMINAL_PROMPT: "0", GH_PROMPT_DISABLED: "1", NO_COLOR: "1" },
						extendEnv: true,
						stdin: "ignore",
					}),
				)
				const [out, err, code] = yield* Effect.all(
					[printed(child.stdout), printed(child.stderr), child.exitCode],
					{ concurrency: "unbounded" },
				)
				return out === null || err === null
					? { code: -1, out: "", err: "" }
					: { code: Number(code), out, err }
			}),
		)
		return yield* ran.pipe(
			Effect.timeoutOrElse({
				duration: TIME,
				orElse: () => Effect.succeed<Ran>({ code: -1, out: "", err: "" }),
			}),
			// a program that is not on this machine is told apart from one that ran and failed
			Effect.catch((error) =>
				Effect.succeed<Ran>({
					code: error.reason._tag === "NotFound" ? NOT_THERE : -1,
					out: "",
					err: "",
				}),
			),
		)
	})

/** The same, with what it needs taken from where this was made, as `makeLanding` takes it. */
export const runningHere: Effect.Effect<Run, never, ChildProcessSpawner> = Effect.map(
	Effect.context<ChildProcessSpawner>(),
	(context): Run =>
		(program, cwd, args) =>
			Effect.provideContext(runHere(program, cwd, args), context),
)

/** The most of a program's own words that are passed on. */
const SAID_MOST = 600

/** What a program said of why not: its last words, with any sign-in in an address taken out. */
export const saidBy = ({ out, err }: Pick<Ran, "out" | "err">): string =>
	(err.trim() === "" ? out : err)
		.trim()
		.replaceAll(/\/\/[^/@\s]+@/gu, "//")
		.replaceAll(/\b(?:gh[a-z]_|github_pat_)\w+/gu, "…")
		.slice(-SAID_MOST)

const refused = (why: NotLanded, said = ""): { readonly _tag: "Refused" } & NotSaid => ({
	_tag: "Refused",
	why,
	said,
})
interface NotSaid {
	readonly why: NotLanded
	readonly said: string
}

/** The repository's default branch, as its remote says. */
const defaultIn = (symref: string): string | undefined =>
	/^ref: refs\/heads\/(\S+)\tHEAD$/mu.exec(symref)?.[1]

/** A program that ran out of time, or whose end nobody saw: what it was to do may be done all the same. */
const UNSEEN = -1

const PULL = /https:\/\/\S+\/pull\/\d+/u

export const makeLanding = (places: Pick<Places, "landing">, run: Run) => {
	/** Why `gh` can't be used here, or nothing. Asked before anything is pushed. */
	const notReady = (cwd: string) =>
		Effect.map(run("gh", cwd, ["auth", "status", "--hostname", "github.com"]), (status) =>
			status.code === 0
				? undefined
				: refused(status.code === NOT_THERE ? "no_gh" : "signed_out", ""),
		)

	/**
	 * What a push that failed came to. A connection lost after the last byte fails here and is done
	 * there, so the remote is asked where the branch is: undefined where it is at the commit sent.
	 */
	const notPushed = (path: string, source: string, branch: string, failed: Ran) =>
		Effect.gen(function* () {
			const sent = yield* run("git", path, ["rev-parse", "--verify", "-q", `${source}^{commit}`])
			const there = yield* run("git", path, ["ls-remote", "origin", `refs/heads/${branch}`])
			const commit = sent.out.trim()
			if (commit !== "" && there.code === 0 && there.out.startsWith(`${commit}\t`)) {
				return undefined
			}
			return failed.code === UNSEEN && there.code !== 0
				? refused("not_known")
				: refused("push_failed", saidBy(failed))
		})

	const review = (session: string) => reviewBranch(places, run, session)
	const reviewedHead = (session: string, branch: string, snapshot: string | undefined) =>
		Effect.gen(function* () {
			if (snapshot === undefined) {
				return "refs/heads/" + branch
			}
			const seen = yield* review(session)
			return seen._tag === "Reviewed" &&
				seen.branch === branch &&
				seen.snapshot === snapshot &&
				seen.remote !== null &&
				seen.more === 0
				? seen.head
				: undefined
		})
	return {
		review,
		commit: (session: string, request: LocalCommit): Effect.Effect<CommitOutcome> =>
			Effect.gen(function* () {
				const at = yield* places.landing(session, true)
				if (!at?.commit) {
					return {
						_tag: "Rejected",
						reason: "Only a session with a worktree of its own can have its files committed.",
					} as const
				}
				return yield* at.commit(request, review(session))
			}),
		/**
		 * Pushes a session's branch and opens its pull request; one that is open already is answered
		 * as it is. `fixes` is the key of the issue it works on, for the description to name. `as` is what
		 * its person said of it; what they left out is taken from its commits.
		 */
		push: (
			session: string,
			fixes: string | null,
			snapshot?: string,
			as: PullWords = {},
		): Effect.Effect<PushOutcome> =>
			Effect.gen(function* () {
				const at = yield* places.landing(session, snapshot !== undefined)
				if (at === undefined) {
					return refused("no_worktree")
				}
				const { path, branch, base } = at
				const git = (...args: ReadonlyArray<string>) => run("git", path, args)
				if ((yield* git("remote", "get-url", "origin")).code !== 0) {
					return refused("no_remote")
				}
				const head = yield* git("ls-remote", "--symref", "origin", "HEAD")
				if (head.code !== 0) {
					return refused("push_failed", saidBy(head))
				}
				const target = defaultIn(head.out)
				if (target === undefined) {
					return refused("default_unknown")
				}
				if (target === branch) {
					return refused("default_branch")
				}
				// its own commits: not what the branch began from, nor what it took in from the default since
				const known = yield* git("rev-parse", "--verify", "-q", `refs/remotes/origin/${target}`)
				const own = [
					`refs/heads/${branch}`,
					`^${base}`,
					...(known.code === 0 ? [`^refs/remotes/origin/${target}`] : []),
				]
				const subjects = yield* git("log", "--reverse", "--format=%s", ...own)
				if (subjects.code !== 0) {
					return refused("push_failed", saidBy(subjects))
				}
				const commits = subjects.out.split("\n").filter((line) => line !== "")
				const [title] = commits
				if (title === undefined) {
					return refused("nothing_committed")
				}
				const not = yield* notReady(path)
				if (not !== undefined) {
					return not
				}
				const source = yield* reviewedHead(session, at.branch, snapshot)
				if (source === undefined) {
					return refused("push_failed", "Changes or the remote target need a fresh review.")
				}
				const pushed = yield* git(
					"push",
					"--no-follow-tags",
					"-u",
					"origin",
					`${source}:refs/heads/${branch}`,
				)
				const unsent =
					pushed.code === 0 ? undefined : yield* notPushed(path, source, branch, pushed)
				if (unsent !== undefined) {
					return unsent
				}
				const status = yield* git("status", "--porcelain")
				const left = status.out.split("\n").filter((line) => line !== "").length
				const opened = (text: string) => {
					const url = PULL.exec(text)?.[0]
					return url === undefined ? undefined : ({ _tag: "Opened", url, left } as const)
				}
				const listed = run("gh", path, [
					"pr",
					"list",
					"--head",
					branch,
					"--state",
					"open",
					"--json",
					"url",
				])
				const before = yield* listed
				const standing = before.code === 0 ? opened(before.out) : undefined
				if (standing !== undefined) {
					return standing
				}
				const written = as.body?.trim() ?? ""
				const what =
					written !== ""
						? written
						: commits.length === 1
							? (yield* git("log", "--format=%b", ...own)).out.trim()
							: commits.map((subject) => `- ${subject}`).join("\n")
				const made = yield* run("gh", path, [
					"pr",
					"create",
					"--head",
					branch,
					...(as.draft === true ? ["--draft"] : []),
					"--title",
					as.title?.trim() ?? title,
					"--body",
					[what, ...(fixes === null || what.includes(`Fixes ${fixes}`) ? [] : [`Fixes ${fixes}`])]
						.filter((part) => part !== "")
						.join("\n\n"),
				])
				const said = made.code === 0 ? opened(made.out) : undefined
				if (said !== undefined) {
					return said
				}
				// it may be open though gh failed, or never got to say so: the code host is asked
				const after = yield* listed
				return after.code === 0
					? (opened(after.out) ?? refused("pull_failed", saidBy(made)))
					: made.code === UNSEEN
						? refused("not_known")
						: refused("pull_failed", saidBy(made))
			}),

		/**
		 * Pushes a session's commits onto the branch of the pull request it started from: its own
		 * pull request, in this repository, so a fork's is never pushed to. Checked here against how
		 * the session began, whatever kira says: that pull request's number and branch alone, a name
		 * git takes for a branch, never the default branch, never with force (a branch that moved on
		 * is left as it is), and only what the session committed.
		 */
		pushTo: (
			session: string,
			number: number,
			branch: string,
			snapshot?: string,
		): Effect.Effect<PullPushOutcome> =>
			Effect.gen(function* () {
				const at = yield* places.landing(session, snapshot !== undefined)
				if (at === undefined) {
					return refused("no_worktree")
				}
				const { pull } = at
				if (
					pull === undefined ||
					pull.fork ||
					pull.number !== number ||
					pull.branch !== branch ||
					!isRefName(branch)
				) {
					return refused("not_its_pull")
				}
				const git = (...args: ReadonlyArray<string>) => run("git", at.path, args)
				if ((yield* git("remote", "get-url", "origin")).code !== 0) {
					return refused("no_remote")
				}
				const head = yield* git("ls-remote", "--symref", "origin", "HEAD")
				if (head.code !== 0) {
					return refused("push_failed", saidBy(head))
				}
				const target = defaultIn(head.out)
				if (target === undefined) {
					return refused("default_unknown")
				}
				if (target === branch) {
					return refused("default_branch")
				}
				const own = yield* git("rev-list", "--count", `${at.base}..refs/heads/${at.branch}`)
				if (own.code !== 0) {
					return refused("push_failed", saidBy(own))
				}
				if (Number(own.out.trim()) === 0) {
					return refused("nothing_committed")
				}
				// no `+` and no --force: git itself refuses what is not a step forward of that branch
				const source = yield* reviewedHead(session, at.branch, snapshot)
				if (source === undefined) {
					return refused("push_failed", "Changes or the remote target need a fresh review.")
				}
				const pushed = yield* git(
					"push",
					"--no-follow-tags",
					"origin",
					`${source}:refs/heads/${branch}`,
				)
				const unsent =
					pushed.code === 0 ? undefined : yield* notPushed(at.path, source, branch, pushed)
				if (unsent !== undefined) {
					return unsent
				}
				const status = yield* git("status", "--porcelain")
				return {
					_tag: "Pushed",
					left: status.out.split("\n").filter((line) => line !== "").length,
				} as const
			}),

		/** Merges a session's pull request at the commit its owner was shown, and at no other. */
		merge: (
			session: string,
			{ repo, number, method, head }: MergeWords,
		): Effect.Effect<MergeOutcome> =>
			Effect.gen(function* () {
				const at = yield* places.landing(session)
				if (at === undefined) {
					return refused("no_worktree")
				}
				const not = yield* notReady(at.path)
				if (not !== undefined) {
					return not
				}
				// asked of the code host from here: kira's word alone merges nothing else of the person's
				const seen = yield* run("gh", at.path, [
					"pr",
					"view",
					`${number}`,
					"--repo",
					repo,
					"--json",
					"headRefName",
					"--jq",
					".headRefName",
				])
				if (seen.code !== 0) {
					return refused("merge_failed", saidBy(seen))
				}
				if (seen.out.trim() !== at.branch) {
					return refused("not_its_pull")
				}
				const merged = yield* run("gh", at.path, [
					"pr",
					"merge",
					`${number}`,
					"--repo",
					repo,
					`--${method}`,
					"--match-head-commit",
					head,
				])
				if (merged.code === 0) {
					return { _tag: "Taken" } as const
				}
				// it may be merged though gh failed, or never got to say so: the code host is asked
				const now = yield* run("gh", at.path, [
					"pr",
					"view",
					`${number}`,
					"--repo",
					repo,
					"--json",
					"state",
					"--jq",
					".state",
				])
				return now.code === 0 && now.out.trim() === "MERGED"
					? ({ _tag: "Taken" } as const)
					: now.code !== 0 && merged.code === UNSEEN
						? refused("not_known")
						: refused("merge_failed", saidBy(merged))
			}),
	}
}
export type Landing = ReturnType<typeof makeLanding>
