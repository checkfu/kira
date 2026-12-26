import { CODE_CARRY_ON_MOST } from "@kira/board/CarryOn"
import { ASK_WAITS, branchOf, hostWordsOf, runIn, titleOfPrompt } from "@kira/board/CodeSessions"
import { cloudOf } from "@kira/board/CloudEnvironment"
import { isRefName, trustOf } from "@kira/board/SessionBase"
import type { SessionRepo } from "@kira/board/ProjectRepos"
import { cloneRoot, repoName, vaultsOf } from "@kira/board/Projects"
import type { Board } from "@kira/board/Board"
import type { CodeSession, CodeStanding, ForkedFrom } from "@kira/board/CodeSessions"
import type { Doer } from "@kira/board/CodeTold"
import { isRefused } from "@kira/board/Refused"
import { goesOnNote } from "@kira/board/SoFar"
import { limitStopOf } from "@kira/board/SpendLimits"
import type { LimitStop } from "@kira/board/SpendLimits"
import type { Actor } from "@kira/board/Values"
import * as Schema from "effect/Schema"
import * as Effect from "effect/Effect"
import { carryOn } from "./CarryOnLook.ts"
import { isHeldBack } from "./CodeLeeway.ts"
import type { ChangesHost } from "./HostChanges.ts"
import { AFTER_A_YES, CheckfuError, tookItAlready } from "./Checkfu.ts"
import type { HostTurn, makeCheckfu } from "./Checkfu.ts"
import { hostedToolsOf } from "./HostedTools.ts"
import { keptOpening } from "./HostMessages.ts"
import type { HostNote } from "./HostWhy.ts"
import { faultOf } from "./HostWhy.ts"
import { recovering } from "./Recover.ts"

/**
 * How a hosted session's agent stands, as the server just saw it on the host:
 * kept on the session as a reading. One the board refuses (the session ended,
 * or is not on the host) is left: a reading is never worth a failure.
 */
export const stand = (
	board: Board,
	id: string,
	standing: CodeStanding,
	at: number,
	/** whose doing it was: the host's word, or the session's own person on its page */
	by: Doer = "host",
	/** at rest: whether its spending limit is what ended its turn, and when the host says it did */
	ended?: { readonly stop: LimitStop | null; readonly at: number },
): void => {
	try {
		board.code.stood(id, standing, at, by, ended)
	} catch (error) {
		if (!isRefused(error)) {
			throw error
		}
	}
}

/** How a run stands, as the host's latest turn says it: at work, waiting on its person, or at rest. */
export const standingOf = (turn: HostTurn): CodeStanding =>
	turn.turn === "working" ? "working" : turn.asks ? "waiting" : "idle"

/** The host no longer has the run, or it is already closed. */
export const isGone = (error: unknown) =>
	error instanceof CheckfuError && (error.status === 404 || error.status === 410)

/**
 * What a look at a run on the host found, already kept on the board: it ended there, the host no
 * longer has it, it stopped to ask for a yes and was stopped (`what` is the tool it wanted the
 * yes for, when the host says), it stands some way since some time, or the host could not be
 * asked.
 */
export type Looked =
	| { readonly _tag: "Ended" }
	| { readonly _tag: "Gone" }
	| { readonly _tag: "Asked"; readonly what: string | null; readonly since: number }
	| {
			readonly _tag: "Stands"
			readonly standing: CodeStanding
			readonly since: number
			/** it rests because it was stopped while it waited on its person's yes, none given */
			readonly unanswered: boolean
	  }
	| { readonly _tag: "Down" }

/** What `look` asks of the host: how a run stands, and for one that rests on a yes, what for, and to stop. */
export type LookedBy = Pick<
	Effect.Success<ReturnType<typeof makeCheckfu>>,
	"latest" | "wanted" | "interrupt" | "capRead" | "carryOn" | "answerPlans"
>

/**
 * Asks the host how a session's run stands, and keeps the answer: ended there, it is finished;
 * gone from there, it failed; else how its agent stands. The time kept is the host's own, of
 * when the run last started or stopped a turn, never the time of asking: a run's deadline counts
 * from when its row last moved, and being asked about is not moving. A host that cannot be asked
 * changes nothing.
 *
 * A turn that rests on a yes (the host waits for someone to allow a tool) waits for its person:
 * the session is kept as waiting, which tells them it needs them, and they allow or deny it on its
 * page (see the asks routes). Unanswered `ASK_WAITS` after it stopped, it is stopped on the host,
 * as its person's Stop would, and the session rests from now; its page says why from the
 * session's own events. If the host will not take the stop, the session is kept as waiting, which
 * it is, and asked about again.
 */
export const look = (
	board: Board,
	checkfu: LookedBy,
	session: CodeSession,
	run: string,
	now: number,
): Effect.Effect<Looked> =>
	checkfu.latest(run).pipe(
		Effect.flatMap((turn): Effect.Effect<Looked, CheckfuError> => {
			// while the service was away nobody could answer: their time to counts from when it was back
			const spoke = board.hostSilence.answered(session.id, now)
			if (turn.turn === "ended") {
				board.code.finished(session.id, now, "finished")
				return Effect.succeed({ _tag: "Ended" })
			}
			// the host's own time, when it gave one that is a time; else when the row last moved
			const since = turn.at !== undefined && Number.isFinite(turn.at) ? turn.at : session.updatedAt
			const stands = (standing: CodeStanding): Looked => {
				stand(
					board,
					session.id,
					standing,
					Math.max(since, session.updatedAt),
					"host",
					turn.turn === "ready" ? { stop: limitStopOf(turn.stopped), at: since } : undefined,
				)
				board.code.heard(session.id, since)
				return { _tag: "Stands", standing, since, unanswered: turn.unanswered === true }
			}
			// a turn the host ended at its own cap is carried on, as its person would say "continue"
			// unless its person wrote something for it to read next: that goes in the place of "continue".
			// One that is archived stays stopped
			if (
				!session.archived &&
				turn.turn === "ready" &&
				turn.stopped === "retries_exhausted" &&
				board.codeWaiting.next(session.id) === undefined
			) {
				return carryOn(checkfu, run, turn, CODE_CARRY_ON_MOST).pipe(
					Effect.map((carried): Looked => {
						// too many in a row: it needs its person, and rests so until they say something
						if (carried === "limit") {
							return stands("waiting")
						}
						if (carried === "not") {
							return stands(standingOf(turn))
						}
						stand(board, session.id, "working", Math.max(now, session.updatedAt))
						board.code.heard(session.id, now)
						return { _tag: "Stands", standing: "working", since: now, unanswered: false }
					}),
					// what its person moved it to does not hold yet: it rests, and is carried on once it does
					Effect.catchIf(isHeldBack, () => Effect.succeed(stands(standingOf(turn)))),
				)
			}
			if (turn.turn !== "ready" || !turn.asks) {
				return Effect.succeed(stands(standingOf(turn)))
			}
			// a turn at rest on a call of the plan tool is not waiting on its person: it is answered at once
			// (an empty success), and the turn goes on; any other yes waits as it did
			const waitsOnAYes = (): Effect.Effect<Looked, CheckfuError> => {
				// its person may still answer: it waits for them, and is stopped only once its time is up
				if (now < Math.max(since, spoke) + ASK_WAITS) {
					return Effect.succeed(stands("waiting"))
				}
				return Effect.gen(function* () {
					// what it wanted the yes for, if the host can say: the stop does not wait on it
					const what = yield* Effect.option(checkfu.wanted(run))
					yield* checkfu.interrupt(run)
					// stopped now: it rests from here, and its hour at rest counts from here
					stand(board, session.id, "idle", Math.max(now, session.updatedAt))
					board.code.heard(session.id, now)
					return {
						_tag: "Asked",
						what: what._tag === "Some" ? what.value : null,
						since: now,
					} satisfies Looked
				}).pipe(
					// a run the host no longer has is kept as gone, below; any other refusal leaves it waiting
					Effect.catchIf(
						(error) => !isGone(error),
						(error) =>
							Effect.as(
								Effect.logWarning(
									"code: a session rests on a yes nobody can give, and the host would not stop it",
									{ session: session.id, ...faultOf(error) },
								),
								stands("waiting"),
							),
					),
				)
			}
			return checkfu.answerPlans(run).pipe(
				Effect.flatMap(({ answered, plan }) => {
					// how far its plan is, for the sidebar's row
					if (plan !== null) {
						board.code.planned(session.id, plan.done, plan.all)
					}
					return answered > 0 ? Effect.succeed(stands("working")) : waitsOnAYes()
				}),
			)
		}),
		Effect.catch((error) => {
			if (!isGone(error)) {
				board.hostSilence.unanswered(session.id, now)
				// asked again when its clock next rings; said, so a host that is down can be seen
				return Effect.as(
					Effect.logWarning("code: how a session stands on the host could not be read", {
						session: session.id,
						...faultOf(error),
					}),
					{ _tag: "Down" } satisfies Looked,
				)
			}
			return Effect.sync((): Looked => {
				board.code.finished(session.id, now, "failed")
				return { _tag: "Gone" }
			})
		}),
	)

/** How an agent stands after one of its session's events, if the event says. */
export const standingAfter = (event: {
	readonly type: string
	readonly text: string
}): CodeStanding | undefined =>
	event.type === "session.status_running"
		? "working"
		: event.type === "session.status_idle"
			? event.text === "requires_action"
				? "waiting"
				: // a turn the host ended at its cap may be carried on: it stays at work until a clock has
					// looked, and either carried it on or said it rests
					event.text === "retries_exhausted"
					? undefined
					: "idle"
			: undefined

/** How long Checkfu has to start a run before the session says it could not be reached. */
const START_TIMEOUT = "45 seconds"
/** The project's first issues the agent is told about. */
const BRIEF_ISSUES = 200
/**
 * The most characters an agent is told of its project, and what of them is kept for its issues when
 * its description would take them all.
 */
export const BRIEF_MOST = 16_000
const BRIEF_FOR_ISSUES = 4000
/** Room kept for its headings and for saying what was left out. */
const BRIEF_NOTES = 300

/** A text cut to fit, saying that it was. */
const cutTo = (text: string, most: number): string =>
	text.length <= most
		? text
		: `${text.slice(0, most).replace(/[\uD800-\uDBFF]$/u, "")}…\n(The description goes on in kira.)`

/** What a session started to Ask is told before anything else. */
export const ASK_ONLY_BRIEF =
	"You were asked a question about the code. You can only read and search the workspace, for the whole session: you have no shell and cannot write or change anything, and there is no branch or pull request to make. Read what you need and answer in words, saying which files you read."

/** What a session started to plan first is told before anything else. */
export const PLAN_FIRST_BRIEF = `You were started to plan first. You can only read and search the workspace until your person approves your plan: you have no shell and cannot write or change anything. Explore what you need, then call propose_plan with your plan in markdown (the steps you mean to take and why) and wait for the answer. If they ask for another plan, propose it the same way. ${AFTER_A_YES}`

type Checkfu = Pick<
	Effect.Success<ReturnType<typeof makeCheckfu>>,
	"start" | "startedFor" | "fork" | "end" | "models" | "environments" | "vaults" | "credentials"
> &
	ChangesHost

/** Where each of a session's several repositories is. */
const clonedSeveral = (repos: ReadonlyArray<SessionRepo>): string =>
	`The project's repositories are cloned beside each other: ${repos
		.map(({ repo, name }) => `${repoName(repo)} at /workspace/${name}`)
		.join(", ")}`

/**
 * What the agent should know about the project it works for: its description,
 * its issues, and for a session with a repository where that is and which
 * branch is its own.
 */
export const briefOf = (
	board: Board,
	project: string | null,
	session?: string,
	/** a session that only answers: where the repository is, and no branch or pull request to make */
	asking = false,
	/** its repositories, where it was given several */
	repos: ReadonlyArray<SessionRepo> = [],
): string => {
	const found = project === null ? undefined : board.projects.get(project)
	if (project === null || found === undefined) {
		return ""
	}
	const prefix = board.settings.prefix()
	const listed = board.issues.list({ project }, { take: BRIEF_ISSUES })
	const issues = listed.entries
		.toSorted((a, b) => a.number - b.number)
		.map((issue) => `- ${prefix}-${issue.number} ${issue.title} (${issue.status})`)
	const opening = [
		`This session is for the project "${found.title}" in kira, the team's tracker.`,
		found.repo !== null && asking && repos.length > 0
			? `${clonedSeveral(repos)}, read only.`
			: found.repo !== null && asking
				? `The project's repository, ${repoName(found.repo)}, is cloned at ${cloneRoot(found.repo)}, read only.`
				: "",
		found.repo === null || session === undefined || asking
			? ""
			: [
					...(repos.length > 0
						? [
								`${clonedSeveral(repos)}.`,
								`In each one you change, do your work on a branch named ${branchOf(session)}, commit it and push that branch.`,
								"Never push to a repository's default branch, and never force a push.",
							]
						: [
								`The project's repository, ${repoName(found.repo)}, is cloned at ${cloneRoot(found.repo)}.`,
								`Do your work on a branch named ${branchOf(session)}, commit it and push that branch.`,
								"Never push to the repository's default branch, and never force a push.",
							]),
					// a vault may hold a token for the code host's API, which lets `gh` open the pull request
					vaultsOf(found.vaults).length === 0
						? ""
						: repos.length > 0
							? "If `gh` is signed in, open a pull request in each repository you changed when the work is done, and name the others in each."
							: "If `gh` is signed in, open a pull request for your branch when the work is done.",
				]
					.filter((line) => line !== "")
					.join(" "),
	]
		.filter((part) => part !== "")
		.join("\n\n")
	// its description first, leaving room for its issues; then as many whole issue lines as still fit
	const forIssues = Math.min(BRIEF_FOR_ISSUES, issues.join("\n").length)
	const described = cutTo(found.description, BRIEF_MOST - opening.length - forIssues - BRIEF_NOTES)
	const told: Array<string> = []
	let room = BRIEF_MOST - opening.length - described.length - BRIEF_NOTES
	for (const line of issues) {
		room -= line.length + 1
		if (room < 0) {
			break
		}
		told.push(line)
	}
	const left = issues.length - told.length
	return [
		opening,
		found.description === "" ? "" : `Project description:\n${described}`,
		issues.length === 0 ? "" : `Its issues:\n${told.join("\n")}`,
		left === 0 && listed.cursor === null
			? ""
			: `${left === 0 ? "More" : `${left}${listed.cursor === null ? "" : " and more"}`} of its issues are not listed here.`,
	]
		.filter((part) => part !== "")
		.join("\n\n")
}

/**
 * Which start of a session's run this is. Checkfu keeps one run per key, so
 * the same start sent twice (two tabs, or again after Checkfu could not be
 * reached, when it may have made the run anyway) is one run. Only after
 * Checkfu said no does a start get a new key, so it is tried afresh.
 */
const attemptOf = (board: Board, session: string): string => {
	const refusals = board
		.history("code_session", session)
		.filter((line) => line.field === "failure" && line.now === "refused").length
	return refusals === 0 ? session : `${session}:${refusals}`
}

/**
 * Starts a session's run on Checkfu and records what Checkfu answered: its
 * run, or why it did not start. Runs after the caller has its answer, so it
 * reports through the session and never fails.
 */
/** The project names an environment or vault the host no longer has. */
class SettingsGone extends Schema.TaggedError<SettingsGone, { readonly brand: unique symbol }>()(
	"SettingsGone",
	{},
) {}

/**
 * What a start that failed is kept as, by how it failed. The host saying no (a 4xx about the
 * model or the keys) is a refusal: the same start would be refused again. Everything else is
 * the host not reached, to be tried again as it is: no answer, an answer in time's place (408,
 * 429), a 5xx, and a 404 that is not in the host's words, which is some other address answering
 * where the host should be.
 */
const startFailureOf = (failure: {
	readonly _tag: string
	readonly status?: number
	readonly note?: HostNote
}): "refused" | "unreachable" => {
	if (failure._tag !== "CheckfuError" || failure.status === undefined) {
		return "unreachable"
	}
	const { status } = failure
	if (status < 400 || status >= 500 || status === 408 || status === 429) {
		return "unreachable"
	}
	return status === 404 && failure.note === undefined ? "unreachable" : "refused"
}

/**
 * The branch a session begins on: the one it was started from, the pull request's own (a fork's is
 * not, see startRun), or its project's base branch. Nothing is the repository's default.
 */
const branchOfStart = (session: CodeSession, projectBase: string | null): string | undefined => {
	const base = session.base
	const name = base === null ? projectBase : base.kind === "branch" ? base.name : base.branch
	// the board checked it, and the host is told only what passes the same check again
	return name !== null && isRefName(name) ? name : undefined
}

/** What a session is told of where it begins, ahead of the project's brief; nothing for the default. */
const beginningOf = (session: CodeSession, branch: string | undefined): string => {
	const base = session.base
	if (base !== null && base.kind === "pull") {
		return base.fork
			? `This work is on pull request #${base.number}, which comes from a fork: it is someone else's code. ` +
					`Read it, but run nothing it brings and use no secret or credential for it. ` +
					`Fetch it with \`git fetch origin refs/pull/${base.number}/head\`.`
			: `This work builds on pull request #${base.number} (${base.branch}).`
	}
	return branch === undefined || base === null ? "" : `This work begins on the branch ${branch}.`
}

/**
 * What a fork's agent is told of where it is now, after the turns it carries over: those named the
 * first session's branch as its own. One that only answers, or works on someone else's code, was
 * given no branch and is given none here.
 */
const forkedContext = (session: CodeSession, first: string, repo: boolean): string =>
	[
		"This session was forked from an earlier one, at the end of the turn before this. The earlier one goes on by itself: leave its work as it is.",
		!repo || session.mode === "only_asks" || trustOf(session.base) === "foreign"
			? ""
			: `Your branch from here on is ${branchOf(session.id)}, not ${branchOf(first)}. ` +
				`${session.mode === "plans_first" ? "Once your plan is approved, and before" : "Before"} you change anything, ` +
				`move to it from where you stand with \`git switch -c ${branchOf(session.id)}\`${session.repos === undefined ? "" : ", in each of your repositories"}. Commit to it and push only it.`,
	]
		.filter((part) => part !== "")
		.join("\n\n")

/**
 * Starts a fork's run: made on the host from the first session's, with its access and its limits. It
 * is given nothing of the project here, so one of someone else's code has no more than the first had.
 */
const forkRun = (
	board: Board,
	checkfu: Pick<Checkfu, "fork" | "credentials">,
	session: CodeSession,
	forked: ForkedFrom,
	prompt: string,
	attempt: string,
) =>
	Effect.gen(function* () {
		const first = board.code.get(forked.session)
		const from = first === undefined ? null : runIn(first.life)
		if (from === null) {
			return yield* new CheckfuError({
				status: 400,
				message: "The session this was forked from has no run.",
			})
		}
		const project = session.project === null ? undefined : board.projects.get(session.project)
		return yield* checkfu.fork({
			kiraId: session.id,
			attempt,
			from,
			at: forked.at,
			title: titleOfPrompt(prompt),
			mode: session.mode,
			asks: session.asks,
			context: forkedContext(session, forked.session, (project?.repo ?? null) !== null),
			text: prompt,
			hosted: yield* hostedToolsOf(board, checkfu, session, session.mode),
		})
	})

export const startRun = (board: Board, checkfu: Checkfu, session: CodeSession, actor: Actor) =>
	Effect.gen(function* () {
		// a session on a person's machine has no run on Checkfu to start
		if (
			runIn(session.life) !== null ||
			session.prompt === null ||
			session.machine !== null ||
			session.archived
		) {
			return true
		}
		const attempt = attemptOf(board, session.id)
		// the project's brief, as the board stands now; an issue id of before builds nothing
		const brief = briefOf(
			board,
			session.project,
			session.id,
			session.mode === "only_asks",
			session.repos,
		)
		const project = session.project === null ? undefined : board.projects.get(session.project)
		// one given several has them as they were when it was asked for
		const [first, ...more] = session.repos ?? []
		const repo = first?.repo ?? project?.repo ?? null
		// someone else's code (a fork's) is given nothing of the project: not its secrets, not its
		// access, and no branch of the fork's naming. This is the one place that decides
		const foreign = trustOf(session.base) === "foreign"
		const onBranch = foreign
			? undefined
			: branchOfStart(session, first === undefined ? (project?.base_branch ?? null) : first.base)
		const beginning = beginningOf(session, onBranch)
		// the project's own environment id wins; else the one made from its cloud settings, and a
		// setting that cannot be read is no guess to start on
		const cloud = cloudOf(project?.cloud)
		const environment = project?.environment ?? (cloud._tag === "Set" ? cloud.stored.env : null)
		const vaults = !foreign ? vaultsOf(project?.vaults ?? null) : []
		const prompt = session.prompt
		const held = board.code
			.heldFiles(session.id, session.owner, "host")
			.map(({ file, path }) => ({ file, path }))
		const started = yield* Effect.gen(function* () {
			if (session.forked !== null) {
				return yield* forkRun(board, checkfu, session, session.forked, prompt, attempt)
			}
			// a session that names no model runs on the host's first; and what the project names must
			// still be on the host, never another in its place. Three lists, read beside each other
			const [models, environments, kept] = yield* Effect.all(
				[
					session.model === null ? checkfu.models : Effect.succeed([session.model]),
					environment === null ? Effect.succeed([]) : checkfu.environments,
					vaults.length === 0 ? Effect.succeed([]) : checkfu.vaults,
				],
				{ concurrency: 3 },
			)
			const [model] = models
			if (model === undefined) {
				return yield* new CheckfuError({
					status: 400,
					message: "The agent service lists no model to run on.",
				})
			}
			if (
				cloud._tag === "Unreadable" ||
				(environment !== null && !environments.some((each) => each.id === environment)) ||
				vaults.some((vault) => !kept.some((each) => each.id === vault))
			) {
				return yield* new SettingsGone({})
			}
			const toldBefore = board.code.toldOf(session.id)
			// how it is to work, where it begins, its project's brief and what was said in the session it
			// goes on from: apart from what its person asked
			const about = [
				session.mode === "only_asks"
					? ASK_ONLY_BRIEF
					: session.mode === "plans_first"
						? PLAN_FIRST_BRIEF
						: "",
				beginning,
				brief,
				toldBefore === null ? "" : goesOnNote(toldBefore, false),
			]
				.filter((part) => part !== "")
				.join("\n\n")
			// kept before it is asked for: whatever comes of the start, a limit changed since is told again
			board.spendLimits.told(session.id, session.spend_limit, actor.at)
			const hosted = yield* hostedToolsOf(board, checkfu, session, session.mode)
			return yield* checkfu.start({
				kiraId: session.id,
				attempt,
				model,
				title: titleOfPrompt(prompt),
				...(repo === null ? {} : { repo }),
				...(more.length === 0
					? {}
					: {
							moreRepos: more.map((each) => ({
								repo: each.repo,
								name: each.name,
								...(each.base === null ? {} : { branch: each.base }),
							})),
						}),
				...(project === undefined || foreign ? {} : { project: project.id }),
				...(foreign ? { bare: true as const } : {}),
				...(onBranch === undefined ? {} : { branch: onBranch }),
				...(environment === null ? {} : { environment }),
				...(vaults.length === 0 ? {} : { vaults }),
				...(session.asks === "never" ? {} : { asks: session.asks }),
				// a browser only where the project turned it on in its cloud settings, and its cloud environment
				// is the one used: a picked environment has none, and the service refuses an agent with one there
				...(cloud._tag === "Set" &&
				cloud.stored.cloud.browser &&
				(project?.environment ?? null) === null
					? { browser: true }
					: {}),
				// what its person gave it before it began, theirs alone, placed in its uploads
				...(held.length === 0 ? {} : { files: held }),
				// plan first, on every start of it (a retry too) until its person approves the plan
				...(session.mode === "plans_first" ? { plan: true } : {}),
				...(session.mode === "only_asks" ? { askOnly: true } : {}),
				...(session.spend_limit === null ? {} : { spendLimit: session.spend_limit }),
				...(session.effort === null ? {} : { effort: session.effort }),
				...(hosted.servers.length === 0 ? {} : { hosted }),
				text: prompt,
				...(session.sentWith === undefined || session.sentWith === null
					? {}
					: { sent: keptOpening(session.sentWith).sent }),
				...(about === "" ? {} : { about }),
			})
		}).pipe(
			// this start was taken before, and its answer lost: what is told of the project has changed
			// since, so it reads as another start. Refused, it would be tried under a new key, and a
			// second agent would work on the same branch. The run it made is this session's
			Effect.catchTag("CheckfuError", (error) =>
				tookItAlready(error)
					? Effect.filterOrFail(
							checkfu.startedFor(session.id),
							(run) => run !== null,
							() => error,
						)
					: Effect.fail(error),
			),
			Effect.timeout(START_TIMEOUT),
			Effect.result,
		)
		if (started._tag === "Success") {
			const run = started.success
			const kept = yield* Effect.sync(() => {
				board.code.attach(session.id, run, actor, `run:${attempt}:attached`)
				// its first turn runs as soon as it starts
				stand(board, session.id, "working", actor.at)
				return true
			}).pipe(
				recovering("code: the host started a run that could not be kept", false),
				Effect.annotateLogs({ session: session.id }),
			)
			if (kept) {
				return true
			}
			// The run is going on the host and nothing here knows of it: no deadline counts for it
			// and nobody can stop it. So it is ended there, and the session says the start failed,
			// for its person to try again. (A session archived while its start was in flight ends
			// here too: its run is ended, and an archived session takes no failure.)
			yield* checkfu
				.end(run)
				.pipe(
					recovering(
						"code: a run that could not be kept could not be ended on the host either",
						undefined,
					),
					Effect.annotateLogs({ session: session.id, run }),
				)
			return yield* Effect.sync(() => {
				board.code.fail(
					session.id,
					"unreachable",
					actor,
					`run:${attempt}:${board.history("code_session", session.id).length}:unkept`,
				)
				return true
			}).pipe(
				recovering("code: nor could the session be said to have failed to start", false),
				Effect.annotateLogs({ session: session.id }),
			)
		}
		yield* Effect.logWarning(
			"code: Checkfu did not start a run",
			{ session: session.id },
			started.failure,
		)
		const why =
			started.failure._tag === "SettingsGone"
				? "settings"
				: started.failure._tag === "CantAsk"
					? "asks"
					: startFailureOf(started.failure)
		board.code.fail(
			session.id,
			why,
			actor,
			`run:${attempt}:${board.history("code_session", session.id).length}:failed`,
			// the service's own words, when it refused: what to change is in them (a host not listed, too many secrets)
			why === "refused" && started.failure._tag === "CheckfuError"
				? hostWordsOf(started.failure.message)
				: null,
		)
		return true
	}).pipe(
		recovering("code: starting a run failed", false),
		Effect.annotateLogs({ session: session.id }),
		Effect.withSpan("CodeRuns.startRun", { attributes: { "kira.session": session.id } }),
	)
