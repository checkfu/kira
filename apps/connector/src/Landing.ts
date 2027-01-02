import { repoOfAddress } from "./Origin.ts"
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
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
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

type Landed = NonNullable<Effect.Success<ReturnType<Places["landing"]>>>
/** Where a session's branch is, to land it from: of several repositories, the first or the one named. */
export interface LandPlaces {
	readonly landing: (
		session: string,
		review?: boolean,
		repo?: string,
	) => Effect.Effect<Landed | undefined>
	/** each of its worktrees that can be landed from, in the order of its repositories */
	readonly landings: (session: string) => Effect.Effect<ReadonlyArray<Landed>>
}

/** The repository a pull request's branch is in: one in a stranger's fork may have the same name. */
const HeadOf = Schema.Struct({
	headRepository: Schema.NullOr(Schema.Struct({ name: Schema.String })),
	headRepositoryOwner: Schema.NullOr(Schema.Struct({ login: Schema.String })),
})
const HEAD_OF = "headRepository,headRepositoryOwner"
const readPulls = Schema.decodeOption(
	Schema.fromJsonString(
		Schema.Array(Schema.Struct({ ...HeadOf.fields, url: Schema.String, body: Schema.String })),
	),
)
const readPull = Schema.decodeOption(
	Schema.fromJsonString(
		Schema.Struct({
			...HeadOf.fields,
			headRefName: Schema.String,
			mergeStateStatus: Schema.optionalKey(Schema.String),
		}),
	),
)
/** How long naming a session's pull requests in each other may take. */
const LINK_WAIT = "20 seconds"

const PULL = /https:\/\/[^\s/]+\/[^\s/]+\/[^\s/]+\/pull\/\d+/u
/** The repository and the number in a pull request's address. */
const PULL_IN = /^https:\/\/[^/]+\/([^/]+\/[^/]+)\/pull\/(\d+)$/u

/** Whether a text has the address of a pull request, and not of one whose number only begins so. */
const isNamed = (text: string, url: string) =>
	text
		.split(url)
		.slice(1)
		.some((rest) => !/^\d/u.test(rest))

export const makeLanding = (places: LandPlaces, run: Run) => {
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

	const review = (session: string, repo?: string) => reviewBranch(places, run, session, repo)
	const reviewedHead = (
		session: string,
		branch: string,
		snapshot: string | undefined,
		repo?: string,
	) =>
		Effect.gen(function* () {
			if (snapshot === undefined) {
				return "refs/heads/" + branch
			}
			const seen = yield* review(session, repo)
			return seen._tag === "Reviewed" &&
				seen.branch === branch &&
				seen.snapshot === snapshot &&
				seen.remote !== null &&
				seen.more === 0
				? seen.head
				: undefined
		})
	/** Whether a pull request's branch is in the repository a worktree pushes to, and not in a stranger's fork. */
	const isFromHere = (path: string, { headRepository, headRepositoryOwner }: typeof HeadOf.Type) =>
		Effect.gen(function* () {
			const origin = repoOfAddress((yield* run("git", path, ["remote", "get-url", "origin"])).out)
			if (headRepository === null || headRepositoryOwner === null) {
				return false
			}
			// as it is called now: an address goes on working once a repository has another name
			const named = yield* run("gh", path, [
				"repo",
				"view",
				...(origin === null ? [] : [origin]),
				"--json",
				"nameWithOwner",
				"--jq",
				".nameWithOwner",
			])
			const here = named.code === 0 ? named.out.trim() : origin
			const head = `${headRepositoryOwner.login}/${headRepository.name}`
			return head.toLowerCase() === here?.toLowerCase()
		})
	/** The open pull request from a worktree's branch, or that the code host could not be asked. */
	const openPull = ({ path, branch }: { readonly path: string; readonly branch: string }) =>
		Effect.gen(function* () {
			const listed = yield* run("gh", path, [
				"pr",
				"list",
				"--head",
				branch,
				"--state",
				"open",
				"--json",
				`url,body,${HEAD_OF}`,
			])
			if (listed.code !== 0) {
				return "unread" as const
			}
			for (const pull of Option.getOrElse(readPulls(listed.out), () => [])) {
				if (yield* isFromHere(path, pull)) {
					return pull
				}
			}
			return undefined
		})
	/**
	 * Has the open pull requests from a session's branches, one in each of its repositories, name each
	 * other. The one it started from is named and not changed: that may be someone else's. One that
	 * can't be read or changed is left: the next press to open one tries it again.
	 */
	const link = (session: string) =>
		Effect.gen(function* () {
			const each = yield* places.landings(session)
			if (each.length < 2) {
				return
			}
			const pulls: Array<{
				readonly path: string
				readonly url: string
				readonly body: string
				readonly its: boolean
			}> = []
			for (const { path, branch, pull: from } of each) {
				const its = from === undefined || from.fork
				const pull = yield* openPull({ path, branch: its ? branch : from.branch })
				if (pull !== undefined && pull !== "unread") {
					pulls.push({ path, url: pull.url, body: pull.body, its })
				}
			}
			for (const { path, url, body, its } of pulls) {
				const missing = pulls.filter((other) => other.url !== url && !isNamed(body, other.url))
				const [, repo, number] = PULL_IN.exec(url) ?? []
				if (its && missing.length > 0 && repo !== undefined && number !== undefined) {
					const lines = missing.map((other) => `Goes with ${other.url}`).join("\n")
					// the host's own API: `gh pr edit` asks for project boards too, which can refuse it
					yield* run("gh", path, [
						"api",
						"--method",
						"PATCH",
						`repos/${repo}/pulls/${number}`,
						"-f",
						`body=${`${body}\n\n${lines}`.trim()}`,
					])
				}
			}
		}).pipe(Effect.timeoutOption(LINK_WAIT), Effect.asVoid)
	return {
		review,
		commit: (session: string, request: LocalCommit, repo?: string): Effect.Effect<CommitOutcome> =>
			Effect.gen(function* () {
				const at = yield* places.landing(session, true, repo)
				if (!at?.commit) {
					return {
						_tag: "Rejected",
						reason: "Only a session with a worktree of its own can have its files committed.",
					} as const
				}
				return yield* at.commit(request, review(session, repo))
			}),
		/**
		 * Pushes a session's branch and opens its pull request; one that is open already is answered
		 * as it is. `fixes` is the key of the issue it works on, for the description to name. `as` is what
		 * its person said of it; what they left out is taken from its commits. Of several repositories it
		 * is the first's, or the one named, and it and the others' open ones then name each other.
		 */
		push: (
			session: string,
			fixes: string | null,
			snapshot?: string,
			as: PullWords = {},
			repo?: string,
		): Effect.Effect<PushOutcome> =>
			Effect.gen(function* () {
				const at = yield* places.landing(session, snapshot !== undefined, repo)
				if (at === undefined) {
					return refused("no_worktree")
				}
				const { path, branch, base } = at
				const linked = link(session)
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
				const source = yield* reviewedHead(session, at.branch, snapshot, repo)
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
				const before = yield* openPull(at)
				const standing =
					before === undefined || before === "unread" ? undefined : opened(before.url)
				if (standing !== undefined) {
					yield* linked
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
				let now = made.code === 0 ? opened(made.out) : undefined
				if (now === undefined) {
					// it may be open though gh failed, or never got to say so: the code host is asked
					const after = yield* openPull(at)
					if (after === "unread" && made.code === UNSEEN) {
						return refused("not_known")
					}
					now = after === undefined || after === "unread" ? undefined : opened(after.url)
				}
				if (now === undefined) {
					return refused("pull_failed", saidBy(made))
				}
				yield* linked
				return now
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
			{ repo, number, method, head, later }: MergeWords,
		): Effect.Effect<MergeOutcome> =>
			Effect.gen(function* () {
				const each = yield* places.landings(session)
				const [at] = each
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
					`headRefName,mergeStateStatus,${HEAD_OF}`,
				])
				if (seen.code !== 0) {
					return refused("merge_failed", saidBy(seen))
				}
				const pull = Option.getOrUndefined(readPull(seen.out))
				const its = each.filter(({ branch }) => branch === pull?.headRefName)
				if (
					pull === undefined ||
					!(yield* Effect.forEach(its, ({ path }) => isFromHere(path, pull))).includes(true)
				) {
					return refused("not_its_pull")
				}
				// gh takes --auto as a merge at once where nothing required is outstanding
				if (later === true && pull.mergeStateStatus === "UNSTABLE") {
					return refused("not_waited")
				}
				const merged = yield* run("gh", at.path, [
					"pr",
					"merge",
					`${number}`,
					"--repo",
					repo,
					`--${method}`,
					...(later === true ? ["--auto"] : []),
					"--match-head-commit",
					head,
				])
				if (merged.code === 0) {
					return { _tag: "Taken" } as const
				}
				// it may be taken though gh failed, or never got to say so: the code host is asked
				const now = yield* run("gh", at.path, [
					"pr",
					"view",
					`${number}`,
					"--repo",
					repo,
					"--json",
					"state,autoMergeRequest",
					"--jq",
					'if .autoMergeRequest == null then .state else "WAITS" end',
				])
				const stands = now.out.trim()
				return now.code === 0 && (stands === "MERGED" || (later === true && stands === "WAITS"))
					? ({ _tag: "Taken" } as const)
					: now.code !== 0 && merged.code === UNSEEN
						? refused("not_known")
						: refused("merge_failed", saidBy(merged))
			}),
	}
}
export type Landing = ReturnType<typeof makeLanding>
