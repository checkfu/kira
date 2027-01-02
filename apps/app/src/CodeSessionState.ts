import { asking, standingOf, wordsOf } from "./CodeRows.ts"
import type { Standing } from "./CodeRows.ts"
import type { FeedRead, PushedWork, RepoPush, RepoReviewed, Turn } from "./CodeRun.ts"
import { whereRuns } from "@kira/board/CodeSessions"
import type { CodeLife, CodeSession as SessionRecord } from "@kira/board/CodeSessions"
import { trustOf } from "@kira/board/SessionBase"
import { Option, Schema } from "effect"
import type { AsyncResult } from "effect/reactivity"
import { MergeStep } from "./MergeStep.ts"
import { stillOpen } from "./StillOpen.ts"

/**
 * Where a session's start stands, as the page shows it: it has its run, it could not get one, it
 * waits for one, or its person asked for another try, which shows as a start until a run attaches.
 */
export const startOf = (
	life: CodeLife,
	retrying: boolean,
): "running" | "failed" | "starting" | "retrying" => {
	switch (life._tag) {
		case "Started":
		case "Working":
		case "Waiting":
		case "Idle":
		case "Ended":
		case "Terminal":
		case "Closed": {
			// on the host its run is there; on a machine it has its terminal, or had
			return "running"
		}
		case "NotStarted": {
			return retrying ? "retrying" : "failed"
		}
		case "Starting": {
			return retrying ? "retrying" : "starting"
		}
	}
}

/** A link to a pull request its machine pushed to. */
export const PushedLink = Schema.Struct({ url: Schema.String, label: Schema.String })
export type PushedLink = typeof PushedLink.Type

/**
 * What its person is doing with the session from this page: nothing, asking for another try at
 * its start, or being asked whether to end it. One at a time.
 */
export const Action = Schema.Union([
	Schema.TaggedStruct("Idle", {}),
	/**
	 * A retry of a failed start is on its way: the failure stays off the page until a run
	 * attaches, or until the start fails again. `from` is when the session last moved as its
	 * person asked, which is how the failure being retried is told from a new one.
	 */
	Schema.TaggedStruct("Retrying", { from: Schema.Int }),
	/** asking its owner whether to end it */
	Schema.TaggedStruct("ConfirmingEnd", {}),
	/** the question before merging, once its owner pressed Merge */
	...MergeStep.members,
	/**
	 * Its person pressed to ask its agent about landing (the pull request, a fix for its
	 * checks), and nothing has come back yet: `heard` is how many events the page held then.
	 * Until its feed says more there is nothing to press again.
	 */
	Schema.TaggedStruct("Asking", { heard: Schema.Int }),
	/** its owner had its machine push or merge, and that machine is at it */
	Schema.TaggedStruct("Landing", { does: Schema.Literals(["push", "merge"]) }),
	/**
	 * The machine did it, and the code host has yet to tell kira: said until the page shows it.
	 * `links` are the pull requests it pushed to, where they are known, and `pull` the one it merged.
	 */
	Schema.TaggedStruct("Landed", {
		does: Schema.Literals(["push", "merge"]),
		words: Schema.String,
		links: Schema.Array(PushedLink),
		pull: Schema.NullOr(Schema.String),
	}),
	/**
	 * Its person answered what its turn asks, and the answer is on its way. The card stays on the
	 * page until it is back, whatever the feed says meanwhile: an answer is never cut off.
	 */
	Schema.TaggedStruct("Answering", {}),
	/**
	 * That answer was refused (it no longer waits on it): the card stays to say so, until its
	 * person does the next thing.
	 */
	Schema.TaggedStruct("AnswerRefused", {}),
])
export type Action = typeof Action.Type

export const IDLE: Action = { _tag: "Idle" }

/** What its machine is at, or has done and the page doesn't show yet; null for neither. */
/**
 * The words a session started from an Ask answer begins with: what it said last, quoted line by line
 * and said to be so, since it may carry words of the repository. Null when it has said nothing yet.
 */
export const answerQuoted = (turn: Turn | undefined): string | null => {
	const last =
		turn === undefined ? undefined : [...turn.items].reverse().find((item) => item._tag === "Text")
	if (last === undefined || last._tag !== "Text" || last.body.trim() === "") {
		return null
	}
	const quote = last.body
		.trim()
		.split("\n")
		.map((line) => `> ${line}`)
		.join("\n")
	return `An earlier answer (it may hold words from the repository):\n\n${quote}\n\n`
}

export const landingBy = (action: Action): "push" | "merge" | null =>
	action._tag === "Landing" || action._tag === "Landed" ? action.does : null

/** Whether the session read here runs on a person's machine. */
export const isOnMachine = (
	detail: AsyncResult.AsyncResult<{ readonly session: Pick<SessionRecord, "machine"> }, unknown>,
): boolean => (Option.getOrUndefined(stillOpen(detail))?.session.machine ?? null) !== null

/** What was reviewed, as it is pushed: the first repository onto the pull request the session started from, where `onto`. */
export const pushesOf = (
	reviewed: ReadonlyArray<RepoReviewed>,
	session: Pick<SessionRecord, "repos"> | undefined,
	onto: boolean,
): ReadonlyArray<RepoPush> => {
	const first = session?.repos?.[0]?.name ?? null
	return reviewed.map((each) => ({ ...each, onto: onto && each.repo === first }))
}

/** What its machine's push came to, in words: each repository by its folder where there are several. */
export const pushedWords = ({ pushed }: Pick<PushedWork, "pushed">): string => {
	const left = pushed.reduce((sum, each) => sum + each.left, 0)
	const names = pushed.flatMap(({ repo }) => (repo === null ? [] : [repo]))
	return [
		names.length > 0
			? `Its branch was pushed in ${LISTED.format(names)}, to ${names.length === 1 ? "its pull request" : "a pull request in each"}.`
			: pushed.some(({ onto }) => onto)
				? "Its work was pushed onto the pull request's branch."
				: "Its branch was pushed and its pull request is open.",
		...(left === 0
			? []
			: [
					`${left === 1 ? "1 changed file was" : `${left} changed files were`} not committed, so only its machine has ${left === 1 ? "it" : "them"}.`,
				]),
	].join(" ")
}
/** Where each pull request it pushed to is, where its machine said. */
export const pushedLinks = ({ pushed }: Pick<PushedWork, "pushed">): ReadonlyArray<PushedLink> =>
	pushed.flatMap(({ repo, url }) =>
		url === null
			? []
			: [{ url, label: repo === null ? "Open it on GitHub" : `Open ${repo}'s on GitHub` }],
	)
const LISTED = new Intl.ListFormat("en")

/**
 * The pull request of its own repository that a session started from, when its work can be pushed
 * onto it: with the branch it goes to, and the one it comes from. Never a fork's, or one kira
 * can't tell, which is someone else's code.
 */
export const pushableToPull = (
	card: Pick<SessionRecord, "base" | "place"> | undefined,
): { readonly number: number; readonly branch: string; readonly from: string } | null => {
	const base = card?.base ?? null
	const place = card?.place ?? null
	return base !== null &&
		base.kind === "pull" &&
		trustOf(base) === "own" &&
		place !== null &&
		place._tag === "Worktree"
		? { number: base.number, branch: base.branch, from: place.branch }
		: null
}
export const TAKEN_BY_HOST = "GitHub took the merge. This page says so once it is merged."
export const LEFT_TO_HOST =
	"GitHub merges it once its required checks pass. This page says so once it is merged."

/**
 * How a retry asked for here stands, by the session as it is read now: none was asked; it is
 * under way (taken, a retry clears the failure, so the session reads as starting); or it failed
 * again: a failure the session moved to since the retry was asked is a new one, that try is
 * over, and the page says so with why.
 */
export const retryOf = (
	action: Action,
	session: Pick<SessionRecord, "life" | "updatedAt">,
): "none" | "under way" | "failed again" =>
	action._tag !== "Retrying"
		? "none"
		: session.life._tag !== "NotStarted" || session.updatedAt === action.from
			? "under way"
			: "failed again"

/**
 * How the session stands, in the byline's words: the list's own (CodeRows.ts), with what this
 * page knows and the list does not. `theirs`: it is someone else's. `busy` is the feed's word
 * that its agent is at work; `unread` is before any of its turns are read, when how the server
 * last heard it stood is all there is to go on. Once its turns are read and its agent is not at
 * work, it rests, whatever the server last heard.
 */
export const stateWord = (
	session: Pick<SessionRecord, "life" | "endedWhy"> &
		Partial<Pick<SessionRecord, "doing" | "harness" | "machine" | "resumesAt">> & {
			readonly waitsForSlot: boolean
		},
	theirs: boolean,
	busy: boolean,
	unread: boolean,
	/** it has rested an hour: asleep, kept with its files until a message wakes it */
	asleep = false,
	now: number | null = null,
): string => {
	const standing = standingOf(session, theirs)
	const rests: Standing = theirs ? "at_rest" : "ready_for_you"
	switch (session.life._tag) {
		// over, or not begun: nothing the feed says changes it
		case "Ended":
		case "Closed":
		case "Starting": {
			return wordsOf(standing)
		}
		// a start being tried again is work under way
		case "NotStarted": {
			return wordsOf(busy ? "working" : standing)
		}
		// on a machine there is no feed: how its agent stands is what its machine last said
		case "Terminal": {
			return busy ? wordsOf("working") : asking(session, standing, wordsOf(standing), now)
		}
		case "Started": {
			return wordsOf(busy ? "working" : rests)
		}
		case "Working":
		case "Waiting":
		case "Idle": {
			return wordsOf(
				busy
					? "working"
					: asleep
						? theirs
							? "asleep_theirs"
							: "asleep"
						: unread
							? standing
							: rests,
			)
		}
	}
}

/** How long a start may take before the screen offers to try again. */
export const STALLED_AFTER = 45_000

/** The session the page shows, once it has been read. */
export const sessionOf = (
	detail: AsyncResult.AsyncResult<{ readonly session: SessionRecord }, unknown>,
) => Option.getOrUndefined(Option.map(stillOpen(detail), ({ session }) => session))

/**
 * How a session's feed is read, by where the session is: `none` while there is no feed to ask
 * for (it is not read yet, it has no run, or it is a terminal on a machine, whose line is its
 * terminal); `gone` when its run went away on the host, which has nothing more of it to give;
 * `live` while its run goes; `whole`, once, when its run is over and still on the host. An agent
 * that is not in a terminal says a feed like a hosted one wherever it runs: kira keeps what it
 * said, so it is followed while its machine has it, and read once once its machine says it is over.
 */
export const feedPlan = (
	session: Pick<SessionRecord, "machine" | "harness" | "life" | "endedWhy"> | undefined,
): "none" | "gone" | FeedRead => {
	// a session in a terminal on a machine has no feed: its line is its terminal
	if (session === undefined || whereRuns(session) === "terminal") {
		return "none"
	}
	switch (session.life._tag) {
		case "Starting":
		case "NotStarted": {
			return "none"
		}
		case "Terminal": {
			return "live"
		}
		case "Closed": {
			return "whole"
		}
		case "Ended": {
			return session.endedWhy === "failed" ? "gone" : "whole"
		}
		case "Started":
		case "Working":
		case "Waiting":
		case "Idle": {
			return "live"
		}
	}
}

/** What the page says, once, while its session's feed is broken and asked for less often. */
export const FEED_BROKEN =
	"Can't hear this session right now. kira keeps trying, less often the longer it takes."

/** What stands where a session's turns would, when its run went away on the host. */
export const FEED_GONE =
	"The agent service no longer has the rest of this session. What kira kept of it is here."
