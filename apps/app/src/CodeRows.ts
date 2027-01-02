import { branchOf, isAsleep, isGoing, isOver, whereRuns } from "@kira/board/CodeSessions"
import { repoName } from "@kira/board/Projects"
import type { SessionPull } from "@kira/board/PullRequests"
import type {
	CodeLife,
	CodeSession,
	CodeSessionListed,
	CodeStanding,
	EndedWhy,
} from "@kira/board/CodeSessions"
import { ageOf, harnessLabel, modelLabel } from "./Code.ts"
import type { Turn } from "./CodeRun.ts"
import { comingMoment } from "./Dates.ts"
import { codeSessionHref } from "./routes.ts"
import { defaultWorkspaceDisplay } from "./ui/uicontext/components/WorkspaceList.ts"
import type { WorkspaceRow, WorkspaceStatus } from "./ui/uicontext/components/WorkspaceList.ts"

// How a session reads, wherever it is listed: the sidebar, Code's home, a chip in a message.
// The board says where a session is in its life; this is the one place that puts words to it.

/** The rows show what the session is doing, its tool and when it last changed. */
export const DISPLAY = { ...defaultWorkspaceDisplay, facts: ["activity", "branch", "age"] as const }

/**
 * How a session ended, as every place says it (its row, its page's header and foot): why the
 * server kept, which says `unanswered` for one that ended waiting on its person's yes. One that
 * ended before the server kept that, kept as finished (or before kira kept why), is read from its
 * last turn where that is read (its page): one whose last turn waited on a yes that never came
 * did not finish anything. It stopped waiting for that yes.
 */
export const endedAs = (
	why: EndedWhy | null,
	last: Pick<Turn, "state"> | undefined,
): EndedWhy | null =>
	last?.state === "unanswered" && (why === "finished" || why === null) ? "unanswered" : why

/** How a session ended, in a word or two, as its row says it; "Ended" when it ended before kira kept why. */
export const endedWord = (why: EndedWhy | null): string => SHOWN[endedStanding(why)].word

/** How a session ended, as its page says it under what it did. */
export const endedSentence = (why: EndedWhy | null): string => {
	switch (why) {
		case "finished": {
			return "This session finished."
		}
		case "unanswered": {
			return "This session stopped waiting for approval that never came."
		}
		case "failed": {
			return "This session failed: it stopped running on the agent service before it finished."
		}
		case "stopped": {
			return "This session was stopped."
		}
		case "at_budget": {
			return "This session ran out of budget."
		}
		case "timed_out": {
			return "This session ran out of time."
		}
		case "refused": {
			return "This session was refused."
		}
		case null: {
			return "This session has ended."
		}
	}
}

/** Whether a session may still change where it runs: one that never started or is over will not. */
export const mayMove = (life: CodeLife): boolean => life._tag === "Starting" || isGoing(life)

/**
 * How a session stands, as a list says it. Each has its own mark, tone and word (`SHOWN`), and
 * nothing else decides what a row looks like:
 *
 * - `queued`: its person has all their runs going; it starts when one ends.
 * - `starting`, `not_started`: before its run or terminal, and when it could not get one.
 * - `working`: its agent is at work, or has its run and nothing has said yet how it stands.
 * - `needs_you`: its agent waits on the reader, or its setup does before it starts. `waits_on_them`: on someone else, whose it is.
 * - `asks_permission`, `has_question`, `asks_sign_in`: the same on the reader's own machine, where
 *   its program says what it waits for; `awaits_permission`, `awaits_answer`, `awaits_sign_in`: on
 *   someone else's.
 * - `turn_done`, `turn_over`: on a machine, its agent finished its turn: the reader's own, and
 *   someone else's. `hit_error`: it stopped on an error. `runs`: it runs, and its program says
 *   nothing of how it stands.
 * - `ready_for_you`: its agent rests, and what it said or did is the reader's to read.
 *   `at_rest`: someone else's rests.
 * - `asleep`, `asleep_theirs`: a hosted session that has rested for an hour, kept with its files
 *   until a message wakes it (or 14 days pass). It sits in the list and its counts as one at
 *   rest does: only the word changes.
 * - `terminal_open`: its terminal on a machine is open; its machine has not said how it stands.
 * - `finished`, `failed`, `timed_out`, `at_budget`, `refused`, `stopped`: it ended, and why.
 *   `unanswered`: it ended while its agent waited on its person's yes, which never came.
 *   `ended`: it ended before kira kept why, or its terminal on a machine closed.
 * - `pull_request`, `checks_passed`, `checks_running`, `checks_failed`: it rests or is over
 *   with a pull request open from its branch, and how that pull request's checks stand.
 */
export const STANDINGS = [
	"queued",
	"starting",
	"not_started",
	"working",
	"needs_you",
	"waits_on_them",
	"asks_permission",
	"has_question",
	"asks_sign_in",
	"waits_for_plan",
	"awaits_permission",
	"awaits_answer",
	"awaits_sign_in",
	"turn_done",
	"turn_over",
	"hit_error",
	"runs",
	"ready_for_you",
	"at_rest",
	"asleep",
	"asleep_theirs",
	"terminal_open",
	"finished",
	"failed",
	"timed_out",
	"at_budget",
	"refused",
	"stopped",
	"unanswered",
	"ended",
	"pull_request",
	"checks_passed",
	"checks_running",
	"checks_failed",
] as const
export type Standing = (typeof STANDINGS)[number]

/** The four ways a sidebar row says how a session stands. */
const DISPLAY_STATES = ["working", "needs_you", "unseen", "error"] as const
type DisplayState = (typeof DISPLAY_STATES)[number]

/** Every standing, said as one of the four ways a sidebar row shows it. */
export const DISPLAY_STATE_OF: Readonly<Record<Standing, DisplayState>> = {
	queued: "working",
	starting: "working",
	not_started: "error",
	working: "working",
	needs_you: "needs_you",
	waits_on_them: "working",
	asks_permission: "needs_you",
	has_question: "needs_you",
	asks_sign_in: "needs_you",
	waits_for_plan: "working",
	awaits_permission: "working",
	awaits_answer: "working",
	awaits_sign_in: "working",
	turn_done: "working",
	turn_over: "working",
	hit_error: "error",
	runs: "working",
	ready_for_you: "needs_you",
	at_rest: "working",
	asleep: "working",
	asleep_theirs: "working",
	terminal_open: "working",
	finished: "unseen",
	failed: "error",
	timed_out: "error",
	at_budget: "error",
	refused: "error",
	stopped: "unseen",
	unanswered: "unseen",
	ended: "unseen",
	pull_request: "unseen",
	checks_passed: "unseen",
	checks_running: "working",
	checks_failed: "error",
}

/**
 * A session as a sidebar row: a status dot and its title, nothing more. `theirs`: someone
 * else's, so its finished-but-unread mark is not the reader's to see.
 */
export const sidebarRowOf = (
	session: CodeSessionListed,
	standing: Standing,
	theirs = false,
	now: number | null = null,
): WorkspaceRow => ({
	id: session.id,
	title: session.title || "Session",
	branch: "",
	href: codeSessionHref(session.id),
	// the table's own mark, the one the session's page and every list use: a turn that simply ended
	// is a calm mark with its one phrase, not the amber one that says it needs the reader
	...shownAs(standing),
	...(standing === "waits_for_plan"
		? { activity: asking(session, standing, SHOWN[standing].word, now) }
		: {}),
	...(theirs === false && isOver(session.life) && !session.reviewed ? { unread: true } : {}),
})

/** What stands for the time where a list has none to say: "Waits until its limit resets". */
const ITS_LIMIT = "its limit resets"

/** The mark a row carries (its tone follows from the mark) and the words beside it. */
type Shown = Readonly<Record<Standing, { readonly status: WorkspaceStatus; readonly word: string }>>

/**
 * The one table of marks and words. What needs the reader is in the warning tone, what went wrong
 * in the danger tone, what is theirs to read in the unread dot's; the rest is plain.
 */
export const SHOWN: Shown = {
	queued: { status: "queued", word: "Queued" },
	starting: { status: "setup", word: "Starting" },
	not_started: { status: "failed", word: "Didn't start" },
	working: { status: "running", word: "Working" },
	needs_you: { status: "waiting", word: "Needs you" },
	// said with their name: see `shownAs`
	waits_on_them: { status: "idle", word: "Waiting on its person" },
	asks_permission: { status: "waiting", word: "Approve a command" },
	has_question: { status: "waiting", word: "Answer its question" },
	asks_sign_in: { status: "waiting", word: "Sign in for it" },
	// said with the time itself where a page has it: see `asking`
	waits_for_plan: { status: "queued", word: `Waits until ${ITS_LIMIT}` },
	awaits_permission: { status: "idle", word: "Waiting for a permission" },
	awaits_answer: { status: "idle", word: "Waiting for an answer" },
	awaits_sign_in: { status: "idle", word: "Waiting for a sign-in" },
	turn_done: { status: "rested", word: "Finished its turn" },
	turn_over: { status: "idle", word: "Finished its turn" },
	hit_error: { status: "failed", word: "Hit an error" },
	runs: { status: "idle", word: "Running" },
	ready_for_you: { status: "rested", word: "Ready for you" },
	at_rest: { status: "idle", word: "Idle" },
	asleep: { status: "rested", word: "Ready for you, asleep" },
	asleep_theirs: { status: "idle", word: "Idle, asleep" },
	terminal_open: { status: "idle", word: "Terminal open" },
	finished: { status: "done", word: "Finished" },
	failed: { status: "failed", word: "Failed" },
	timed_out: { status: "failed", word: "Timed out" },
	at_budget: { status: "failed", word: "Out of budget" },
	refused: { status: "failed", word: "Refused" },
	stopped: { status: "stopped", word: "Stopped" },
	unanswered: { status: "stopped", word: "Stopped waiting for approval" },
	ended: { status: "stopped", word: "Ended" },
	pull_request: { status: "ready", word: "Pull request open" },
	checks_passed: { status: "ready", word: "Checks passed" },
	checks_running: { status: "checks", word: "Checks running" },
	checks_failed: { status: "failed", word: "Checks failed" },
}

/** What a list needs of a session to say how it stands: why it ended, as `endedAs` says it. */
export type Stands = Pick<CodeSessionListed, "life" | "endedWhy"> & {
	/** what runs it and where: a session in a terminal on a machine is over for kira, see `standingOf` */
	readonly harness?: CodeSessionListed["harness"]
	readonly machine?: CodeSessionListed["machine"]
	readonly waitsForSlot?: boolean
	readonly doing?: CodeSessionListed["doing"]
	readonly setupWaits?: CodeSessionListed["setupWaits"]
	readonly limitStop?: CodeSessionListed["limitStop"]
	readonly resumesAt?: CodeSessionListed["resumesAt"]
	/** when its row last moved: with the time, tells whether a session at rest is asleep */
	readonly updatedAt?: number
}

/** An open pull request from a session's branch, as far as a row says it: how its checks stand. */
interface OpenPull {
	readonly checks: { readonly state: "passing" | "failing" | "running" } | null
}

const pullStanding = (pull: OpenPull): Standing =>
	pull.checks === null
		? "pull_request"
		: pull.checks.state === "passing"
			? "checks_passed"
			: pull.checks.state === "running"
				? "checks_running"
				: "checks_failed"

/** How a run on the host ended; "ended" for one that ended before kira kept why. */
const endedStanding = (why: EndedWhy | null): Standing => why ?? "ended"

/** How an agent that is going stands for the reader: its own waits on them and rests for them. */
const going = (standing: CodeStanding | null, theirs: boolean, unsaid: Standing): Standing => {
	switch (standing) {
		case null: {
			return unsaid
		}
		case "working": {
			return "working"
		}
		case "waiting": {
			return theirs ? "waits_on_them" : "needs_you"
		}
		case "idle": {
			return theirs ? "at_rest" : "ready_for_you"
		}
	}
}

/** How an agent on a machine stands by what its program says of it; null when that says no more. */
const toldApart = (
	standing: CodeStanding | null,
	doing: CodeSessionListed["doing"] | undefined,
	theirs: boolean,
): Standing | null => {
	if (doing === null || doing === undefined || standing === null || standing === "working") {
		return null
	}
	switch (doing.kind) {
		case "permission": {
			return theirs ? "awaits_permission" : "asks_permission"
		}
		case "question": {
			return theirs ? "awaits_answer" : "has_question"
		}
		case "sign_in": {
			return theirs ? "awaits_sign_in" : "asks_sign_in"
		}
		case "answer": {
			return null
		}
		case "done": {
			return theirs ? "turn_over" : "turn_done"
		}
		case "error": {
			return "hit_error"
		}
		case "unknown": {
			return "runs"
		}
	}
}

/** The standings in which an agent on a machine rests, and nothing went wrong. */
const RESTS: ReadonlySet<Standing> = new Set([
	"ready_for_you",
	"at_rest",
	"terminal_open",
	"turn_done",
	"turn_over",
	"runs",
])

/**
 * How a session stands, as a list says it. `theirs`: it is someone else's, so nothing in it
 * needs the reader. `pull`: the open pull request from its branch, if one is: a session that
 * rests or is over says how that stands, since that is what there is to do about it; one that
 * is at work, waits on its person or went wrong says that.
 */
export const standingOf = (
	session: Stands,
	theirs = false,
	pull?: OpenPull,
	/** the time: a hosted session at rest for an hour by then is asleep. Without it none is. */
	now?: number | null,
): Standing => {
	const quiet = (standing: Standing): Standing =>
		pull === undefined ? standing : pullStanding(pull)
	const { life } = session
	// a session that ran in a terminal on a machine: kira no longer shows terminals and nothing can
	// be said to it, so it is over, whatever its machine last said about its terminal
	if (
		life._tag === "Terminal" &&
		session.machine !== undefined &&
		session.harness !== undefined &&
		whereRuns({ machine: session.machine, harness: session.harness }) === "terminal"
	) {
		return quiet(session.endedWhy === "stopped" ? "stopped" : "ended")
	}
	switch (life._tag) {
		case "Starting": {
			// its project's setup waits for its person's yes, or failed: it starts once they say
			if (session.setupWaits !== undefined && session.setupWaits !== null) {
				return theirs ? "waits_on_them" : "needs_you"
			}
			return session.waitsForSlot === true ? "queued" : "starting"
		}
		case "NotStarted": {
			return "not_started"
		}
		// it has its run, and nothing has said yet how its agent stands: a run just started works
		case "Started": {
			return "working"
		}
		case "Working": {
			return "working"
		}
		case "Waiting": {
			return going("waiting", theirs, "working")
		}
		case "Idle": {
			// stopped at its spending limit: its person puts that right, and it carries on
			if (session.limitStop !== undefined && session.limitStop !== null) {
				return theirs ? "waits_on_them" : "needs_you"
			}
			const asleep =
				now !== undefined &&
				now !== null &&
				session.updatedAt !== undefined &&
				isAsleep("idle", session.updatedAt, now)
			return quiet(
				asleep ? (theirs ? "asleep_theirs" : "asleep") : going("idle", theirs, "working"),
			)
		}
		case "Ended": {
			const ended = endedStanding(session.endedWhy)
			return ended === "finished" || ended === "stopped" || ended === "ended" ? quiet(ended) : ended
		}
		// on a machine: how its agent stands, as its machine last said
		case "Terminal": {
			if (
				life.standing === "idle" &&
				session.resumesAt !== undefined &&
				session.resumesAt !== null
			) {
				return "waits_for_plan"
			}
			const standing =
				toldApart(life.standing, session.doing, theirs) ??
				going(life.standing, theirs, "terminal_open")
			return RESTS.has(standing) ? quiet(standing) : standing
		}
		// its terminal is over: a machine does not say why, but its owner asking for it is known
		case "Closed": {
			return quiet(session.endedWhy === "stopped" ? "stopped" : "ended")
		}
	}
}

/**
 * The groups a list under "Status" has, in the order a person deals with them:
 *
 * - `needs`: waits on a yes or an answer, did not start, hit an error, or its checks failed.
 * - `working`: at work, queued or starting, its checks running.
 * - `review`: rests with something to read, or has a pull request open to look over.
 * - `asleep`: rested for an hour, kept until a message wakes it.
 * - `done`: it ended, and was looked over or has nothing to look over.
 * - `team`: someone else's that waits on its own person, or rests: nothing in it is the reader's.
 */
const STATUS_GROUPS = ["needs", "working", "review", "asleep", "done", "team"] as const
export type StatusGroup = (typeof STATUS_GROUPS)[number]

/** The group of each standing as the reader's own; `groupOf` sends what is someone else's to `team`. */
const GROUPED: Readonly<Record<Standing, StatusGroup>> = {
	queued: "working",
	starting: "working",
	not_started: "needs",
	working: "working",
	needs_you: "needs",
	waits_on_them: "team",
	asks_permission: "needs",
	has_question: "needs",
	asks_sign_in: "needs",
	waits_for_plan: "working",
	awaits_permission: "team",
	awaits_answer: "team",
	awaits_sign_in: "team",
	turn_done: "review",
	turn_over: "team",
	hit_error: "needs",
	runs: "working",
	ready_for_you: "review",
	at_rest: "team",
	asleep: "asleep",
	asleep_theirs: "asleep",
	terminal_open: "working",
	finished: "done",
	failed: "done",
	timed_out: "done",
	at_budget: "done",
	refused: "done",
	stopped: "done",
	unanswered: "done",
	ended: "done",
	pull_request: "review",
	checks_passed: "review",
	checks_running: "working",
	checks_failed: "needs",
}

/**
 * The one place that says what needs the reader: the group a standing is listed under. `theirs`:
 * it is someone else's, so a pull request to look over or checks to fix are its person's, not the
 * reader's; what it does meanwhile (working, asleep, over) is still said.
 */
export const groupOf = (standing: Standing, theirs = false): StatusGroup => {
	const group = GROUPED[standing]
	return theirs && (group === "needs" || group === "review") ? "team" : group
}

/**
 * Whether a session of the reader's own waits on them: its agent asks or rests with something
 * to read, its start failed and is theirs to try again, its pull request is to look over or its
 * checks fail, or it sleeps with something to read. The rest goes on, or is over, without them.
 */
export const waitsOnReader = (standing: Standing): boolean => {
	const group = groupOf(standing)
	return group === "needs" || group === "review" || standing === "asleep"
}

/** A standing's mark and words; someone else's that waits on them says who. */
export const shownAs = (
	standing: Standing,
	theirs?: string,
): Pick<WorkspaceRow, "status" | "activity"> => ({
	status: SHOWN[standing].status,
	activity:
		standing === "waits_on_them" && theirs !== undefined
			? `Waiting on ${theirs}`
			: SHOWN[standing].word,
})

/**
 * What an agent asks, in its own words, after the words for how it stands: "Has a question: Which
 * one?". Only the person whose machine it is has it from the board; everyone else reads the
 * words alone, and so does its person once it no longer waits. One that goes on by itself after its
 * plan's limit says when: "Waits until 3:00 PM".
 */
export const asking = (
	session: Pick<Stands, "doing" | "resumesAt">,
	standing: Standing,
	words: string = SHOWN[standing].word,
	now: number | null = null,
): string => {
	if (standing === "waits_for_plan" && typeof session.resumesAt === "number") {
		return words.replace(ITS_LIMIT, comingMoment(session.resumesAt, now))
	}
	const asked = session.doing?.message ?? null
	return asked !== null &&
		(standing === "asks_permission" ||
			standing === "has_question" ||
			standing === "asks_sign_in" ||
			standing === "needs_you")
		? `${words}: ${asked}`
		: words
}

/** How a pull request's checks can stand, the one most in the way of landing it first. */
const IN_THE_WAY: ReadonlyArray<SessionPull["checks"]> = ["failing", "running", null, "passing"]

/**
 * The open pull request from each session's branch, by session: the newest when a branch has
 * more than one. Of a session with one in each of several repositories, the one whose checks are
 * most in the way. `pulls` is what SessionPulls answers, newest first.
 */
export const pullsBySession = (
	pulls: ReadonlyArray<SessionPull>,
): ReadonlyMap<string, OpenPull> => {
	const seen = new Set<string>()
	const checks = new Map<string, SessionPull["checks"]>()
	for (const pull of pulls) {
		const branch = `${pull.session} ${pull.url.replace(/\/pull\/\d+$/u, "")}`
		if (seen.has(branch)) {
			continue
		}
		seen.add(branch)
		const other = checks.get(pull.session)
		if (other === undefined || IN_THE_WAY.indexOf(pull.checks) < IN_THE_WAY.indexOf(other)) {
			checks.set(pull.session, pull.checks)
		}
	}
	return new Map(
		[...checks].map(([session, state]) => [session, { checks: state === null ? null : { state } }]),
	)
}

/** The machines a row may name: each one's id and name, as the Machines read lists them. */
export type Named = ReadonlyArray<{ readonly id: string; readonly name: string }>

/**
 * The agent that runs a session on a machine, by name: the one kept when it started, and the plain
 * word for a session that started before the name was kept, or that named none.
 */
export const agentNameOf = (session: Pick<CodeSessionListed, "agentName">): string =>
	session.agentName ?? "an agent"

/** What runs a session and, on a machine, where: "Sonnet", "Codex · Studio", or "Codex · Studio" for an agent. */
export const runsOn = (session: CodeSessionListed, machines: Named = []): string => {
	const what =
		session.model === null
			? session.harness === "acp"
				? agentNameOf(session)
				: harnessLabel(session.harness)
			: modelLabel(session.model)
	if (session.machine === null) {
		return what
	}
	// a machine since disconnected is not listed: its sessions still say they ran on one
	return `${what} · ${machines.find((each) => each.id === session.machine)?.name ?? "a machine"}`
}

/**
 * How far its agent's plan is, after the words for how the session stands: "Working · 3 of 7". Said
 * while the session is not over; a session with no plan says what it did before.
 */
const withPlan = (
	session: Pick<CodeSessionListed, "life" | "planDone" | "planAll">,
	words: string,
): string =>
	session.planDone === null ||
	session.planDone === undefined ||
	session.planAll === null ||
	session.planAll === undefined ||
	session.planAll === 0 ||
	isOver(session.life)
		? words
		: `${words} · ${session.planDone} of ${session.planAll}`

/**
 * A session as a row, the same row wherever it runs. One of the reader's own says which tool or
 * model runs it, and the machine it is on when it is on one; one of someone else's (`whose`,
 * their name) says whose it is there instead.
 */
export const rowOf = (
	session: CodeSessionListed,
	now: number | null,
	whose?: string,
	machines: Named = [],
	/** the open pull request from its branch, if one is */
	pull?: OpenPull,
): WorkspaceRow => {
	const standing = standingOf(session, whose !== undefined, pull, now)
	const { status, activity } = shownAs(standing, whose)
	return {
		id: session.id,
		title: session.title || "Session",
		// on the host the model says what runs it; on a machine, its coding tool and the machine
		// a session that only answers says so beside what runs it
		branch: `${whose ?? `${runsOn(session, machines)}${session.mode === "only_asks" ? " · Ask" : ""}`}${session.fromApp === true ? " · From the chat app" : ""}`,
		href: codeSessionHref(session.id),
		status,
		activity: withPlan(session, asking(session, standing, activity, now)),
		// one of yours that ended and you haven't looked over yet: the list's own unread dot
		...(whose === undefined && isOver(session.life) && !session.reviewed ? { unread: true } : {}),
		// one of yours may be pinned to the top of the list, or let go; someone else's is not yours to
		...(whose === undefined ? { pinned: session.pinned } : {}),
		age: ageOf(session.updatedAt, now),
	}
}

/**
 * How a session stands in a word or two, beside its name in a chip or a byline: the list's own
 * words, lowercase. Said of the session whoever reads it: one that waits, waits on its person.
 */
export const lifeWords = (life: CodeLife, why: EndedWhy | null = null): string =>
	wordsOf(standingOf({ life, endedWhy: why }, true))

/** A standing's words as running text says them: the list's, lowercase. */
export const wordsOf = (standing: Standing): string => SHOWN[standing].word.toLowerCase()

/** A repository a session works in, and its branch there. */
interface WorksIn {
	readonly repo: string
	readonly branch: string
	readonly href: string
}

/**
 * Where a session's work goes, as far as kira knows: on the host, its project's repository, or each
 * it was given of several, and the branch that is the session's own there. None with no repository;
 * and on a machine, where the work is in a folder the machine keeps and kira is not told which.
 */
export const worksIn = (
	session: Pick<CodeSession, "id" | "machine" | "repos">,
	repo: string | null | undefined,
): ReadonlyArray<WorksIn> =>
	session.machine !== null || repo === null || repo === undefined
		? []
		: (session.repos ?? [{ repo }]).map((each) => ({
				repo: repoName(each.repo),
				branch: branchOf(session.id),
				href: each.repo,
			}))
