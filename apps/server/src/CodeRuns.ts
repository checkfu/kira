import { branchOf } from "@kira/board/CodeSessions"
import { repoName, vaultsOf } from "@kira/board/Projects"
import type { Board } from "@kira/board/Board"
import type { CodeSession, CodeStanding } from "@kira/board/CodeSessions"
import { isRefused } from "@kira/board/Refused"
import type { Actor } from "@kira/board/Values"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import { CheckfuError } from "./Checkfu.ts"
import type { makeCheckfu } from "./Checkfu.ts"

/**
 * How a hosted session's agent stands, as the server just saw it on the host:
 * kept on the session as a reading. One the board refuses (the session ended,
 * or is not on the host) is left: a reading is never worth a failure.
 */
export const stand = (board: Board, id: string, standing: CodeStanding, at: number): void => {
	try {
		board.code.stood(id, standing, at)
	} catch (error) {
		if (!isRefused(error)) {
			throw error
		}
	}
}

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
				: "idle"
			: undefined

/** Between what the agent should know about the project and what the person asked. */
export const BRIEF_END = "\n\n---\n\n"
/** How long Checkfu has to start a run before the session says it could not be reached. */
const START_TIMEOUT = "45 seconds"
/** The project's first issues the agent is told about. */
const BRIEF_ISSUES = 200

type Checkfu = Pick<
	Effect.Success<ReturnType<typeof makeCheckfu>>,
	"start" | "models" | "environments" | "vaults"
>

/** A title from the first line of the prompt. */
const titleOf = (prompt: string) => {
	const line = prompt.trim().split("\n")[0]?.trim() ?? ""
	return line.length > 80 ? `${line.slice(0, 77).trimEnd()}…` : line || "New session"
}

/**
 * What the agent should know about the project it works for: its description,
 * its issues, and for a session with a repository where that is and which
 * branch is its own.
 */
export const briefOf = (board: Board, project: string | null, session?: string): string => {
	const found = project === null ? undefined : board.projects.get(project)
	if (project === null || found === undefined) {
		return ""
	}
	const prefix = board.settings.prefix()
	const issues = board.issues
		.list({ project }, { take: BRIEF_ISSUES })
		.entries.toSorted((a, b) => a.number - b.number)
		.map((issue) => `- ${prefix}-${issue.number} ${issue.title} (${issue.status})`)
	return [
		`This session is for the project "${found.title}" in Kira, the team's tracker.`,
		found.repo === null || session === undefined
			? ""
			: [
					`The project's repository, ${repoName(found.repo)}, is cloned at /workspace/${repoName(found.repo).split("/")[1] ?? ""}.`,
					`Do your work on a branch named ${branchOf(session)}, commit it and push that branch.`,
					"Never push to the repository's default branch, and never force a push.",
					// a vault may hold a token for the code host's API, which lets `gh` open the pull request
					vaultsOf(found.vaults).length === 0
						? ""
						: "If `gh` is signed in, open a pull request for your branch when the work is done.",
				]
					.filter((line) => line !== "")
					.join(" "),
		found.description === "" ? "" : `Project description:\n${found.description}`,
		issues.length === 0 ? "" : `Its issues:\n${issues.join("\n")}`,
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
export const attemptOf = (board: Board, session: string): string => {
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
class SettingsGone extends Data.TaggedError("SettingsGone") {}

export const startRun = (board: Board, checkfu: Checkfu, session: CodeSession, actor: Actor) =>
	Effect.gen(function* () {
		// a session on a person's machine has no run on Checkfu to start
		if (
			session.life._tag === "Hosted" ||
			session.prompt === null ||
			session.machine !== null ||
			session.archived
		) {
			return
		}
		const attempt = attemptOf(board, session.id)
		// the project, then the issue it was started from, as the board stands now
		const brief = [
			briefOf(board, session.project, session.id),
			session.issue === null
				? ""
				: (board.code.issueBrief(session.issue, session.owner)?.text ?? ""),
		]
			.filter((part) => part !== "")
			.join("\n\n")
		const project = session.project === null ? undefined : board.projects.get(session.project)
		const repo = project?.repo ?? null
		const environment = project?.environment ?? null
		const vaults = vaultsOf(project?.vaults ?? null)
		const prompt = session.prompt
		const started = yield* Effect.gen(function* () {
			// a session that names no model runs on the host's first
			const model = session.model ?? (yield* checkfu.models())[0]
			if (model === undefined) {
				return yield* new CheckfuError({
					status: 400,
					message: "The host lists no model to run on.",
				})
			}
			// what the project names must still be on the host: never another in its place
			if (environment !== null || vaults.length > 0) {
				const [environments, kept] = yield* Effect.all([
					environment === null ? Effect.succeed([]) : checkfu.environments(),
					vaults.length === 0 ? Effect.succeed([]) : checkfu.vaults(),
				])
				const gone =
					(environment !== null && !environments.some((each) => each.id === environment)) ||
					vaults.some((vault) => !kept.some((each) => each.id === vault))
				if (gone) {
					return yield* new SettingsGone()
				}
			}
			return yield* checkfu.start({
				kiraId: session.id,
				attempt,
				model,
				title: titleOf(prompt),
				...(repo === null ? {} : { repo }),
				...(environment === null ? {} : { environment }),
				...(vaults.length === 0 ? {} : { vaults }),
				text: brief === "" ? prompt : `${brief}${BRIEF_END}${prompt}`,
			})
		}).pipe(Effect.timeout(START_TIMEOUT), Effect.result)
		if (started._tag === "Success") {
			board.code.attach(session.id, started.success, actor, `run:${attempt}:attached`)
			// its first turn runs as soon as it starts
			stand(board, session.id, "working", actor.at)
			return
		}
		yield* Effect.logWarning("Code: Checkfu did not start a run", started.failure)
		const failure = started.failure
		// a 4xx other than a timeout or a rate limit is Checkfu saying no; the rest it may take later
		const refused =
			failure._tag === "CheckfuError" &&
			failure.status >= 400 &&
			failure.status < 500 &&
			failure.status !== 408 &&
			failure.status !== 429
		board.code.fail(
			session.id,
			failure._tag === "SettingsGone" ? "settings" : refused ? "refused" : "unreachable",
			actor,
			`run:${attempt}:${board.history("code_session", session.id).length}:failed`,
		)
	}).pipe(Effect.catchCause((cause) => Effect.logError("Code: starting a run failed", cause)))
