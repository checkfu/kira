import { baseWords, trustOf } from "@kira/board/SessionBase"
import { SentFilesView, sentFileHref } from "./SentFiles.ts"
import { ABOUT_LINE, KiraLine, openedLabel, openedBy } from "./KiraSaid.ts"
import { keptDrawn } from "./Drawn.ts"
import { ConfirmDialog, Dialog, DialogBody } from "./ui/uicontext/components/Dialog.ts"
import { CloseButton } from "./CloseButton.ts"
import { keptAs } from "./Drafts.ts"
import { enterWords, KeepEnter, ReadEnter, WhileRunning } from "./EnterKept.ts"
import { Given, WaitingMessages } from "./WaitingMessages.ts"
import { ArchivedBanner, archivedWords } from "./ArchivedBanner.ts"
import { SessionRestore } from "./SessionRestore.ts"
import { costWhy, costWords } from "./CostWords.ts"
import { SessionLimit } from "./SessionLimit.ts"
import { limitWords } from "./SpendWords.ts"
import { factLink, factLook, factWords } from "./HeaderFacts.ts"
import { touchArea } from "./ui/uicontext/components/touch.stylex.ts"
import {
	HOSTED_SLOTS,
	isAsleep,
	isLive,
	runIn,
	standingIn,
	startFailedWords,
} from "@kira/board/CodeSessions"
import { cloneRoot } from "@kira/board/Projects"
import {
	checksSentence,
	doubtOf,
	PullNow,
	STANDARD_MERGE,
	unmergeable,
} from "@kira/board/PullMerge"
import type { MergeMethod } from "@kira/board/PullMerge"
import type { PullRequest } from "@kira/board/PullRequests"
import type { CodeLife, CodeSession as SessionRecord } from "@kira/board/CodeSessions"
import { Command, Component, Head, Router, UiSchema } from "effect/ui"
import type { View } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Effect, Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import type { CodeEvent } from "@kira/board/CodeFeed"
import {
	ASK_TOOL,
	browserUsed,
	handoffOf,
	planOf,
	planProgress,
	setupFailure,
	PROPOSE_PLAN_TOOL,
} from "@kira/board/CodeFeed"
import { harnessLabel, modelLabel } from "./Code.ts"
import { OutsideMark, SESSION_OUTSIDE_TITLE } from "./Outside.ts"
import {
	CodeFeedOf,
	footerState,
	heardIn,
	isWorking,
	RetryCode,
	EndCode,
	ForkOffered,
	END_WORDS,
	endingWords,
	endOnMachineWords,
	HostWork,
	CodeAsks,
	LookAtPull,
	MergePull,
	PushToPull,
	PushWork,
	SendCode,
	saidBy,
	turnKeeper,
	turnsOf,
} from "./CodeRun.ts"
import { refusalWords } from "./CodeClient.ts"
import type { FeedRead, Turn } from "./CodeRun.ts"
import {
	BotNames,
	Bots,
	CodeGet,
	EditCode,
	failureText,
	GetMe,
	liveProjectsOf,
	Machines,
	nameOf,
	People,
	ProjectGet,
	Projects,
	readFailed,
	refusedAs,
} from "./Kira.ts"
import { NotLoaded } from "./NotLoaded.ts"
import type { Failure } from "./kira/Client.ts"
import {
	codeChangesHref,
	codeFromIssueHref,
	codeHref,
	AppRoute,
	codeSessionHref,
	issueHref,
	projectHref,
} from "./routes.ts"
import { issueKey } from "./Issue.ts"
import { withKeyLinks } from "./KeyLinks.ts"
import { peopleOf, prefixShown } from "./kira/Selectors.ts"
import { RunsOnMachine, SessionTerminal, machineEndedWords } from "./SessionTerminal.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { ShowSidebarButton } from "./ui/uicontext/components/AppShell.ts"
import { Button, ButtonLink } from "./ui/uicontext/components/Button.ts"
import { EmptyState } from "./ui/uicontext/components/EmptyState.ts"
import { Composer } from "./ui/uicontext/components/Composer.ts"
import { accepted, Outcome, pending, refused } from "./ui/uicontext/components/domain/Outcome.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { ConversationViewport } from "./ui/uicontext/components/ConversationViewport.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { Prose } from "./ui/uicontext/components/Prose.ts"
import { nowOf, nowSource } from "./Now.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { ToolCallGroup } from "./ui/uicontext/components/ToolCallGroup.ts"
import { TurnFooter } from "./ui/uicontext/components/TurnFooter.ts"
import { changesOf, firstChangedIn } from "./CodeChanges.ts"
import {
	hostedWorkNote,
	WorkChanges,
	WorkLines,
	workCount,
	workNote,
	workShown,
	workTotal,
} from "./CodeWork.ts"
import type { WorkShown } from "./CodeWork.ts"
import { FilesButton, FilesPanel, FolderOf, FoundIn } from "./CodeFiles.ts"
import { filesNamed, folderNamed, wordsNamed } from "./CodeNames.ts"
import { promptsNamed, promptsOf } from "./CodePrompts.ts"
import { shellOf, ShellPanel } from "./CodeShell.ts"
import { PlanList } from "./CodePlan.ts"
import { handOf, HandoffCard, LiveFrame } from "./BrowserPane.ts"
import { onNarrow } from "./Narrow.ts"
import { CodeSessionSeen } from "./CodeSessionSeen.ts"
import { LandingLine, landingOf, mergeQuestion, mergeWords, nextStep } from "./CodeLanding.ts"
import type { Landing } from "./CodeLanding.ts"
import { HostAsks } from "./HostAsks.ts"
import { FilesBackDialog, FilesBackEvents, FilesBackSaid, filesBackUnder } from "./CodeFilesBack.ts"
import { filesBackIn } from "@kira/board/FilesBack"
import type { FilesBackLine } from "@kira/board/FilesBack"
import { FORK_FROM_HERE, ForkDialog, ForkEvents } from "./CodeFork.ts"
import { firstAsked, carriedFrom, carryOnOf } from "./CodeCarryOn.ts"
import { turnNote } from "./TurnNotes.ts"
import { PullRequestChecks, pullStanding } from "./IssuePullRequests.ts"
import { PullComments } from "./PullComments.ts"
import { ChangedFiles } from "./ui/uicontext/components/Diff.ts"
import { changeCount, sumChanges } from "./ui/uicontext/components/DiffStat.ts"
import { MachineComposer } from "./MachineComposer.ts"
import { StartSession } from "./CodeStart.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { asking, endedAs, endedSentence, standingOf, wordsOf, worksIn } from "./CodeRows.ts"
import type { Standing } from "./CodeRows.ts"
import { color, corner, font, space } from "./ui/uicontext/components/tokens.stylex.ts"
import { plural } from "./Plural.ts"

// One Code session, wherever it runs, in one frame: its title and how it stands above, what
// happened in it in the middle, and what its person can do next below. On the agents' host the
// middle is each message you sent and what the agent did with it, live, with a composer under
// it. On a person's machine the middle is its terminal (SessionTerminal), which is typed in.

/**
 * Where a session's start stands, as the page shows it: it has its run, it could not get one, it
 * waits for one, or its person asked for another try, which shows as a start until a run attaches.
 */
const startOf = (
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

/**
 * What its person is doing with the session from this page: nothing, asking for another try at
 * its start, or being asked whether to end it. One at a time.
 */
const Action = Schema.Union([
	Schema.TaggedStruct("Idle", {}),
	/**
	 * A retry of a failed start is on its way: the failure stays off the page until a run
	 * attaches, or until the start fails again. `from` is when the session last moved as its
	 * person asked, which is how the failure being retried is told from a new one.
	 */
	Schema.TaggedStruct("Retrying", { from: Schema.Int }),
	/** asking its owner whether to end it */
	Schema.TaggedStruct("ConfirmingEnd", {}),
	/** its owner pressed Merge, and the pull request is being read from the code host */
	Schema.TaggedStruct("LookingToMerge", {}),
	/** it could not be read, or there is nothing to merge: said, with a link and no button that merges */
	Schema.TaggedStruct("CannotMerge", { reason: Schema.String }),
	/**
	 * asking its owner whether to merge it as the host says it stands; `again`: once more, since its
	 * checks have not passed
	 */
	Schema.TaggedStruct("ConfirmingMerge", { now: PullNow, again: Schema.Boolean }),
	/**
	 * Its person pressed to ask its agent about landing (the pull request, a fix for its
	 * checks), and nothing has come back yet: `heard` is how many events the page held then.
	 * Until its feed says more there is nothing to press again.
	 */
	Schema.TaggedStruct("Asking", { heard: Schema.Int }),
	/** its owner had its machine push or merge, and that machine is at it */
	Schema.TaggedStruct("Landing", { does: Schema.Literals(["push", "merge"]) }),
	/**
	 * The machine did it, and the code host has yet to tell Kira: said until the page shows it.
	 * `url` is the pull request, where it is known.
	 */
	Schema.TaggedStruct("Landed", {
		does: Schema.Literals(["push", "merge"]),
		words: Schema.String,
		url: Schema.NullOr(Schema.String),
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
type Action = typeof Action.Type

const IDLE: Action = { _tag: "Idle" }

/** What its machine is at, or has done and the page doesn't show yet; null for neither. */
/**
 * The words a session started from an Ask answer begins with: what it said last, quoted line by line
 * and said to be so, since it may carry words of the repository. Null when it has said nothing yet.
 */
const answerQuoted = (turn: Turn | undefined): string | null => {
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

const landingBy = (action: Action): "push" | "merge" | null =>
	action._tag === "Landing" || action._tag === "Landed" ? action.does : null

/** Whether the session read here runs on a person's machine. */
const isOnMachine = (
	detail: AsyncResult.AsyncResult<{ readonly session: Pick<SessionRecord, "machine"> }, unknown>,
): boolean => (Option.getOrUndefined(AsyncResult.value(detail))?.session.machine ?? null) !== null

/** What is said once its machine has opened its pull request. */
const openedOnMachine = (left: number): string =>
	left === 0
		? "Its branch was pushed and its pull request is open."
		: `Its branch was pushed and its pull request is open. ${
				left === 1 ? "1 changed file was" : `${left} changed files were`
			} not committed, so only its machine has ${left === 1 ? "it" : "them"}.`
/** What is said once its machine has pushed its work onto the pull request it started from. */
const pushedToPull = (left: number): string =>
	left === 0
		? "Its work was pushed onto the pull request's branch."
		: `Its work was pushed onto the pull request's branch. ${
				left === 1 ? "1 changed file was" : `${left} changed files were`
			} not committed, so only its machine has ${left === 1 ? "it" : "them"}.`

/**
 * The pull request of its own repository that a session started from, when its work can be pushed
 * onto it: with the branch it goes to, and the one it comes from. Never a fork's, or one Kira
 * can't tell, which is someone else's code.
 */
const pushableToPull = (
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
const TAKEN_BY_HOST = "GitHub took the merge. This page says so once it is merged."

/** The page is asking about merging, or getting ready to. */
const isAboutMerge = (action: Action): boolean =>
	action._tag === "LookingToMerge" ||
	action._tag === "CannotMerge" ||
	action._tag === "ConfirmingMerge"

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
		Partial<Pick<SessionRecord, "doing">> & { readonly waitsForSlot: boolean },
	theirs: boolean,
	busy: boolean,
	unread: boolean,
	/** it has rested an hour: asleep, kept with its files until a message wakes it */
	asleep = false,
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
			return busy ? wordsOf("working") : asking(session, standing, wordsOf(standing))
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
const STALLED_AFTER = 45_000

/** The session the page shows, once it has been read. */
const sessionOf = (detail: AsyncResult.AsyncResult<{ readonly session: SessionRecord }, unknown>) =>
	Option.getOrUndefined(Option.map(AsyncResult.value(detail), ({ session }) => session))

/**
 * How a session's feed is read, by where the session is: `none` while there is no feed to ask
 * for (it is not read yet, it runs on a machine, or it has no run); `gone` when its run went
 * away on the host, which has nothing more of it to give; `live` while its run goes; `whole`,
 * once, when its run is over and still on the host.
 */
export const feedPlan = (
	session: Pick<SessionRecord, "machine" | "life" | "endedWhy"> | undefined,
): "none" | "gone" | FeedRead => {
	if (session === undefined || session.machine !== null) {
		return "none"
	}
	switch (session.life._tag) {
		case "Starting":
		case "NotStarted":
		case "Terminal":
		case "Closed": {
			return "none"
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
	"Can't hear this session right now. Kira keeps trying, less often the longer it takes."

/** What stands where a session's turns would, when its run went away on the host. */
export const FEED_GONE =
	"The agent service no longer has the rest of this session. What Kira kept of it is here."

const spin = stylex.keyframes({ to: { transform: "rotate(360deg)" } })

/** A turn of the conversation: the Shell panel brings it into view. */
const TurnAt = Html.ref("CodeSession.turn", "article")

/** The shell is narrow, below AppShell's NARROW (640px), as on a phone. */
const NARROW_SHELL = "@container shell (max-width: 639px)"

/**
 * Too narrow for the header's title and all a session in a project has to say in one row. SEEN at
 * 1440: "Build …" and "acme/ma…". The facts take a line of their own.
 */
const STACKED_HEADER = "@container shell (max-width: 1599px)"

/** The chip of a session that stops to ask its person, and what it says in full. */
export const ASKS_CHIP = "Asks first"
const ASKS_TITLE =
	"It stops to ask its person before each command it runs and each file it writes, edits or deletes."

const styles = stylex.create({
	/** under the composer: what became of the last message, and the swap of what Enter does */
	enterLine: {
		display: "flex",
		flexWrap: "wrap",
		alignItems: "center",
		gap: space.sm,
		paddingInline: space.sm,
	},
	// a screen with no such keys has a button for each in the box
	keys: { display: { default: "inline", "@media (pointer: coarse)": "none" } },
	enterNote: { margin: 0, color: color.muted, fontSize: font.sm },
	// where a session that could not be read says so
	unread: { flex: 1, display: "grid", placeItems: "center", padding: space.xl },
	session: {
		display: "grid",
		gridTemplateRows: "auto minmax(0, 1fr) auto",
		gridTemplateColumns: "minmax(0, 1fr)",
		height: "100%",
		minHeight: 0,
	},
	// the changes open beside the conversation; on a phone, over it, until Changes closes them
	withChanges: {
		gridTemplateColumns: {
			default: "minmax(0, 1fr) minmax(360px, 48%)",
			[NARROW_SHELL]: "minmax(0, 1fr)",
		},
	},
	changes: {
		gridColumn: { default: "2", [NARROW_SHELL]: "1" },
		gridRow: "2 / span 2",
		position: "relative",
		zIndex: 1,
		backgroundColor: { default: "transparent", [NARROW_SHELL]: color.panel },
		display: "flex",
		flexDirection: "column",
		gap: space.md,
		minHeight: 0,
		overflow: "auto",
		padding: space.lg,
		borderInlineStartWidth: { default: 1, [NARROW_SHELL]: 0 },
		borderInlineStartStyle: "solid",
		borderInlineStartColor: color.line,
	},
	// over the conversation on a phone, the panel names itself and closes from its head, as a
	// thread does over its channel; beside it, the header's Changes is a press away
	changesHead: {
		display: { default: "none", [NARROW_SHELL]: "flex" },
		alignItems: "center",
		justifyContent: "space-between",
	},
	changesTitle: { margin: 0, fontSize: font.base, fontWeight: 600 },
	header: {
		gridColumn: "1 / -1",
		display: "flex",
		alignItems: "center",
		// short of room, two lines: the title with End session at its end, then the facts under it
		flexWrap: { default: "nowrap", [STACKED_HEADER]: "wrap" },
		columnGap: space.md,
		height: { default: 44, [STACKED_HEADER]: "auto" },
		minHeight: 44,
		paddingBlockEnd: { default: 0, [STACKED_HEADER]: space.sm },
		rowGap: 0,
		paddingInline: { default: space.xl, [NARROW_SHELL]: space.lg },
		borderBlockEndWidth: 1,
		borderBlockEndStyle: "solid",
		borderBlockEndColor: color.line,
		minWidth: 0,
	},
	title: {
		margin: 0,
		fontSize: font.sm,
		fontWeight: 500,
		color: color.fg,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		minWidth: 0,
		// on a phone it takes its line's room, up to End session
		flexGrow: { default: 0, [STACKED_HEADER]: 1 },
		// its width comes from what is left, never from its words: a long title leaves the next step its own line
		flexBasis: { default: "auto", [NARROW_SHELL]: 0 },
		// its line is as tall as the header's one line, its words in the middle of it, whatever stands under it
		lineHeight: { default: null, [NARROW_SHELL]: "43px" },
	},
	// the title's line and the facts' line: one row with the header on a wide screen, their own
	// lines on a phone, where the facts wrap from the left edge in the order they are written
	titleLine: {
		display: { default: "contents", [STACKED_HEADER]: "flex" },
		// the next step, when it is there, goes to a line under the title
		flexWrap: { default: "nowrap", [NARROW_SHELL]: "wrap" },
		// in line with the sidebar's heading, as every page's title is
		minHeight: { default: null, [STACKED_HEADER]: 43 },
		alignItems: "center",
		columnGap: space.md,
		flexBasis: "100%",
		minWidth: 0,
	},
	factsLine: {
		display: { default: "contents", [STACKED_HEADER]: "flex" },
		flexWrap: "wrap",
		alignItems: "center",
		columnGap: space.sm,
		// where a finger is the pointer, wrapped rows are 22px apart: the 11px of tap each link's
		// touch area reaches above and below it, so no row's links take another's taps
		rowGap: { default: space.xs, "@media (pointer: coarse)": 22 },
		flexBasis: "100%",
		minWidth: 0,
	},
	// on a wide screen what stands after the facts pushes them to the end; on a phone they start
	// at the left edge
	push: { flexGrow: 1, display: { default: "block", [STACKED_HEADER]: "none" } },
	// on a phone the panels' buttons start a line of their own under the facts
	// (their text, not their edge, lines up with the facts above: the button's own padding is let out)
	panels: {
		display: { default: "contents", [NARROW_SHELL]: "flex" },
		flexWrap: "wrap",
		alignItems: "center",
		columnGap: space.sm,
		flexBasis: "100%",
		marginInlineStart: { default: 0, [NARROW_SHELL]: `calc(${space.md} * -1)` },
	},
	// the next step: beside the title on a wide screen; on a phone, a line of its own, so the title's
	// line keeps its room
	landing: {
		display: { default: "contents", [NARROW_SHELL]: "flex" },
		alignItems: "center",
		flexBasis: "100%",
		minWidth: 0,
		// after End session, which stays at the title's end
		order: { default: 0, [NARROW_SHELL]: 1 },
		paddingBlockEnd: { default: 0, [NARROW_SHELL]: space.xs },
	},
	// a phone has no room for it here, and each turn's footer names it
	model: { display: { default: "inline-flex", [NARROW_SHELL]: "none" } },
	// the cost, where pressing it sets a limit: the same chip, as a button
	spend: {
		fontFamily: "inherit",
		backgroundColor: "transparent",
		cursor: "pointer",
		// a finger gets 44px around it. The chip clips its own words, so the reach is let out
		overflow: "visible",
		position: { default: null, "@media (pointer: coarse)": "relative" },
		"::after": {
			content: touchArea.content,
			position: "absolute",
			insetInline: touchArea.reach,
			insetBlock: touchArea.reach,
		},
	},
	// End session: last on a wide screen, as ever; on a phone, at the end of the title's line
	end: { flexShrink: 0, order: { default: 1, [STACKED_HEADER]: 0 } },
	// the one chip that may be long (a repository and a branch): it gives way before the title does
	where: { flexShrink: 1, minWidth: 0, maxWidth: { default: 240, [NARROW_SHELL]: "100%" } },
	// another session's title, on a chip: it is cut well before this one's own is
	otherSession: {
		flexShrink: 4,
		minWidth: 0,
		maxWidth: { default: 240, [NARROW_SHELL]: "100%" },
	},
	whereWords: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
	// the middle and the dock keep their rows by name: left to find a free cell, they would be
	// pushed below the changes on a phone, where the changes lie over them in the one column
	viewport: {
		gridColumn: "1",
		gridRow: "2",
		minHeight: 0,
		display: "flex",
		flexDirection: "column",
	},
	transcript: {
		display: "flex",
		flexDirection: "column",
		gap: space.xxl,
		maxInlineSize: 760,
		marginInline: "auto",
		inlineSize: "100%",
		paddingInline: space.xl,
		paddingBlock: space.xxl,
		boxSizing: "border-box",
	},
	turn: { display: "flex", flexDirection: "column", gap: space.md, minWidth: 0 },
	saidBy: { alignSelf: "flex-end", color: color.muted, fontSize: font.xs },
	// in a turn footer's place, in its size: whose yes the turn rests on
	waits: { margin: 0, color: color.muted, fontSize: font.xs },
	prompt: {
		alignSelf: "flex-end",
		maxInlineSize: "min(85%, 560px)",
		paddingInline: space.lg,
		paddingBlock: space.md,
		borderRadius: corner.card,
		backgroundColor: color.raised,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		fontSize: font.base,
		lineHeight: 1.5,
		color: color.fg,
		whiteSpace: "pre-wrap",
		overflowWrap: "anywhere",
	},
	text: { fontSize: font.base, lineHeight: 1.6, color: color.fg, minWidth: 0 },
	dock: {
		gridColumn: "1",
		gridRow: "3",
		maxInlineSize: 760,
		marginInline: "auto",
		inlineSize: "100%",
		paddingInline: space.xl,
		paddingBlockEnd: space.lg,
		boxSizing: "border-box",
	},
	note: { margin: 0, fontSize: font.sm, color: color.muted },
	endedLine: {
		display: "flex",
		flexWrap: "wrap",
		alignItems: "center",
		columnGap: space.md,
		rowGap: space.sm,
		margin: 0,
		marginBlockEnd: space.sm,
		paddingBlock: space.md,
		paddingInline: space.lg,
		borderRadius: 8,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		fontSize: font.sm,
		color: color.muted,
	},
	endedWords: { flex: "1 1 20rem", margin: 0 },
	review: {
		display: "inline-flex",
		alignItems: "center",
		gap: space.sm,
		marginInlineStart: "auto",
	},
	reviewed: { color: color.fg },
	endedLink: {
		color: color.fg,
		textDecoration: { default: "none", ":hover": "underline" },
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	starting: {
		display: "flex",
		alignItems: "center",
		gap: space.sm,
		margin: 0,
		fontSize: font.sm,
		color: color.muted,
	},
	spinner: {
		inlineSize: "0.9em",
		blockSize: "0.9em",
		borderRadius: "50%",
		borderWidth: 1.5,
		borderStyle: "solid",
		borderColor: color.line,
		borderTopColor: color.muted,
		animationName: spin,
		animationDuration: "800ms",
		animationTimingFunction: "linear",
		animationIterationCount: "infinite",
	},
	error: { margin: 0, fontSize: font.sm, color: color.danger },
})

const CodeSessionMessage = UiSchema.TaggedEnum({
	/** a message to an agent on a machine was taken */
	SaidOnMachine: {},
	/** a waiting message was taken back: its words go back in the box */
	TookBack: { given: Given },
	/** its person opened the field that sets what it may spend, or is done with it */
	ToggledLimit: { open: Schema.Boolean },
	/**
	 * `request`: the composer's own name for this send, which its answer is told by; `files`: the
	 * pictures that go with it, by the composer's ids for them
	 */
	SentMessage: {
		text: Schema.String,
		files: Schema.Array(Schema.String),
		request: Schema.String,
		/** while its agent works: steering the turn it is in, or waiting for it to end */
		how: Schema.optional(WhileRunning),
	},
	/** the person chose the other of steering and waiting for Enter */
	SwappedEnter: {},
	/** what Enter does, as this browser kept it, read as the page opens */
	ReadEnter: { enter: WhileRunning },
	/** the letters after an "@" being typed in the composer; null once none are */
	NamedFile: { query: Schema.NullOr(Schema.String) },
	/** the pictures picked in the composer changed: `ids` is the list now, `added` the new ones */
	Attached: {
		ids: Schema.Array(Schema.String),
		added: Schema.Array(
			Schema.Struct({ id: Schema.String, file: Schema.instanceOf(globalThis.File) }),
		),
	},
	/** a message from the composer was taken, or was not and why */
	MessageSent: {
		request: Schema.String,
		error: Schema.NullOr(Schema.String),
		/** what the server said of it, taken: "it could only wait its turn" */
		note: Schema.optional(Schema.NullOr(Schema.String)),
	},
	/** What the card says of an answer to what the turn asks: on its way, taken, or refused. */
	AnswerMoved: { to: Schema.Literals(["answering", "answered", "refused"]) },
	/** Its person pressed to ask its agent about landing: sent as their message. */
	AskedAgent: { text: Schema.String },
	RequestedStop: {},
	CodeSent: { error: Schema.NullOr(Schema.String) },
	ClickedRetry: {},
	CodeRetried: { error: Schema.NullOr(Schema.String) },
	ClickedEnd: {},
	CanceledEnd: {},
	ConfirmedEnd: {},
	CodeEnded: { error: Schema.NullOr(Schema.String) },
	ToggledChanges: {},
	ToggledFiles: {},
	ToggledShell: {},
	ToggledProgress: {},
	ToggledBrowser: {},
	/** an Ask session's answer is to start a session from: the box opens with it, for its person to change */
	OpenedFromAnswer: { text: Schema.String },
	ClosedFromAnswer: {},
	/** the session started from that answer: its page opens */
	StartedFromAnswer: { id: Schema.String },
	/** Fork was pressed under a turn, by where in the session's events that turn ended */
	OpenedFork: { at: Schema.Int },
	ClosedFork: {},
	/** Put back was pressed under a turn: by where it ended, and what it was asked */
	OpenedFilesBack: { turn: Schema.Int, asked: Schema.String },
	ClosedFilesBack: {},
	/** the fork was made: its page opens */
	Forked: { id: Schema.String },
	/** its person took the browser over, answering the agent's request for it */
	TookBrowser: { ask: Schema.String },
	/** they gave it back, or said they could not: the agent has its answer */
	GaveBrowserBack: {},
	/** a command in the Shell panel was pressed: its turn is brought into view */
	ShowedTurn: { turn: Schema.String },
	/** the window turned as narrow as the phone layout, or wide again */
	ChangedWidth: { narrow: Schema.Boolean },
	/** Its person says they have looked it over, or takes that back. */
	ClickedReviewed: { to: Schema.Boolean },
	CodeReviewed: { error: Schema.NullOr(Schema.String) },
	ClickedMerge: { pull: Schema.String },
	/** the pull request as the code host says it stands now, or why it can't be said */
	LookedToMerge: { now: Schema.NullOr(PullNow), reason: Schema.String },
	ClickedPush: {},
	/** its owner pressed to push its work onto the branch of the pull request it started from */
	ClickedPushToPull: {},
	/** what its machine did, or why not */
	LandedOnMachine: {
		does: Schema.Literals(["push", "merge"]),
		words: Schema.String,
		url: Schema.NullOr(Schema.String),
	},
	NotLandedOnMachine: { reason: Schema.String },
	CanceledMerge: {},
	ConfirmedMerge: { pull: Schema.String },
	ClickedArchive: {},
})

/** A start that failed on the host names no tool and no machine. */
const ON_THE_HOST = { tool: "Its agent", machine: "its machine" }

/** How a message or a stop ended, as the session page hears it. */
const sent = Command.match({
	onSuccess: () => CodeSessionMessage.CodeSent({ error: null }),
	onFailure: (error: string) => CodeSessionMessage.CodeSent({ error }),
})

/** One session: what you asked and what the agent did, live, and a composer to keep going. */
/** How many times a session's feed has seen it rest: each is a turn ended, and its workspace saved. */
const restsIn = (events: ReadonlyArray<CodeEvent>) => {
	let rests = 0
	for (const event of events) {
		rests += event.type === "session.status_idle" ? 1 : 0
	}
	return rests
}

/**
 * Where the files of a session on the agents' host are named from: its project's repository, or the
 * workspace with none. Undefined for one on a machine, whose files its host does not have.
 */
const rootIn = (
	detail: Parameters<typeof sessionOf>[0],
	projects: Parameters<typeof liveProjectsOf>[0],
): string | undefined => {
	const card = sessionOf(detail)
	if (card === undefined || card.machine !== null) {
		return undefined
	}
	const repo = liveProjectsOf(projects).find((project) => project.id === card.project)?.repo
	return repo === undefined || repo === null ? "/workspace" : cloneRoot(repo)
}

/**
 * The question before merging, by what the code host says at this moment. Until it has, and when it
 * can't, there is nothing to press that merges: only the pull request's own page.
 */
const mergeDialog = <M>(
	h: Html.H<M>,
	action: Action,
	pull: PullRequest,
	method: MergeMethod,
	by: "agent" | "machine",
	on: { readonly canceled: M; readonly confirmed: M },
) => {
	switch (action._tag) {
		case "LookingToMerge":
		case "CannotMerge": {
			const looking = action._tag === "LookingToMerge"
			return Dialog(h, {
				key: "merge-look",
				open: true,
				size: "sm",
				title: `Merge pull request #${pull.number}?`,
				onOpenChange: (open) => (open ? undefined : on.canceled),
				children: DialogBody(
					h,
					h.p
						.attrs({ role: "status", ...sx(styles.note) })
						.children(looking ? "Reading it from GitHub…" : action.reason),
				),
				footer: [
					Button(h, { size: "sm" })
						.on("click", on.canceled)
						.children(looking ? "Cancel" : "Close"),
					ButtonLink(h, pull.url, { size: "sm", emphasis: "outline" })
						.attrs({ target: "_blank", rel: "noopener noreferrer", "data-outside": "" })
						.children("Open it on GitHub"),
				],
			})
		}
		case "ConfirmingMerge": {
			return ConfirmDialog(h, {
				key: "merge",
				open: true,
				...(action.again
					? {
							title: `Merge #${action.now.number} anyway?`,
							description: `${checksSentence(action.now.checks)} ${mergeQuestion(action.now)}`,
							confirmLabel: "Merge anyway",
						}
					: {
							title: mergeQuestion(action.now),
							description: mergeWords(action.now, method, by),
							confirmLabel: "Merge",
						}),
				onCancel: on.canceled,
				onConfirm: on.confirmed,
			})
		}
		default: {
			return false
		}
	}
}

export const CodeSessionPage = Html.component({
	name: "CodeSession",
	// the pieces' words: Kira's, from the shell
	reads: { locale: localeSource, now: nowSource },
	props: Schema.Struct({ id: Schema.String }),
	model: Schema.Struct({
		/** the words a session started from an Ask answer begins with, while its box is open; null otherwise */
		fromAnswer: Schema.NullOr(Schema.String).pipe(
			Schema.withDecodingDefaultKey(Effect.succeed(null)),
		),
		/**
		 * The dialog open over a turn, one at a time: to fork the session where the turn ended, or to
		 * put the files back as they were before the turn. None otherwise.
		 */
		dialog: Schema.NullOr(
			Schema.Union([
				Schema.TaggedStruct("Fork", { at: Schema.Int }),
				Schema.TaggedStruct("PutBack", { turn: Schema.Int, asked: Schema.String }),
			]),
		).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
		/** why the last thing asked did not happen: shown in one place, cleared by the next ask */
		error: Schema.NullOr(Schema.String),
		/**
		 * How the composer's last message fared. The composer keeps what was typed until this says it
		 * was taken, and puts it back with the reason when it was not: words sent into a dropped
		 * connection are not lost.
		 */
		sending: Schema.NullOr(Outcome),
		latest: Schema.String,
		action: Action,
		/**
		 * The panel open beside the conversation, one at a time: what its agent changed, the files the
		 * agent service saved, every command it ran, or its plan. None: the conversation alone.
		 */
		panel: Schema.Literals(["none", "changes", "files", "shell", "progress", "browser"]).pipe(
			Schema.withDecodingDefaultKey(Effect.succeed("none" as const)),
		),
		/**
		 * The ask of the agent's request to take its browser over that its person took, until they
		 * answered it: with what the feed says the agent asked, it is who has the browser.
		 */
		holding: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
		/** the panels cover the conversation: a command's jump closes the panel first */
		narrow: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
		/** what Enter does while its agent works: kept by this browser; steering until chosen otherwise */
		enter: WhileRunning.pipe(Schema.withDecodingDefaultKey(Effect.succeed("steer" as const))),
		/** what the server said of the last message it took, besides taking it, until the next goes */
		note: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
		/** the file being named in the composer: the letters after its "@" */
		naming: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
		/** the words of the message last taken back, for the box to take in */
		given: Schema.NullOr(Given).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
		/** whether the field that sets what it may spend is open */
		limiting: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
		/** the pictures picked in the composer, by its ids for them, until the message goes */
		held: Schema.Array(
			Schema.Struct({ id: Schema.String, file: Schema.instanceOf(globalThis.File) }),
		),
		/** the time, kept fresh while a run starts, to tell a slow start from a lost one */
	}),
	message: CodeSessionMessage,
	// Nothing is on its way after Back or a reload, and no question about ending
	// or merging comes back: how the pull request stood may have changed since.
	restore: (model) => ({
		...model,
		sending: null,
		action: IDLE,
		held: [],
	}),
	queries: {
		me: { query: GetMe, args: () => ({}) },
		detail: { query: CodeGet, args: ({ props }) => ({ id: props.id }) },
		// what was said in it. A session on a machine has no feed: its terminal is its own line. Until
		// the session is read nobody knows which it is, so the feed waits for it
		feed: {
			query: CodeFeedOf,
			args: ({ props, queries }) => {
				const card = sessionOf(queries.detail)
				const plan = feedPlan(card)
				return card === undefined || card.machine !== null
					? undefined
					: { id: props.id, read: plan === "gone" ? "none" : plan }
			},
			restore: false,
		},
		// whose bots said something to it: theirs, and everyone's connected ones
		bots: { query: Bots, args: () => ({}) },
		named: { query: BotNames, args: () => ({}) },
		projects: { query: Projects, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		// what one on the agents' host changed in its workspace, by edit or command: read again each
		// time its feed sees it rest, as the host saves its workspace when a turn ends
		work: {
			query: HostWork,
			args: ({ props, queries }) =>
				Option.isSome(
					Option.filter(
						AsyncResult.value(queries.detail),
						({ session }) => session.machine === null,
					),
				)
					? { id: props.id, rests: restsIn(heardIn(queries.feed).events) }
					: undefined,
		},
		// what a hosted session's turn waits on, only while its row says it waits: whether it is a
		// question only (answered by words, or skipped by a message) or a call awaiting a yes
		asks: {
			query: CodeAsks,
			args: ({ props, queries }) => {
				const card = sessionOf(queries.detail)
				return card?.machine === null && standingIn(card.life) === "waiting"
					? { id: props.id }
					: undefined
			},
		},
		// its project, for the saved prompts "/" offers; a machine's composer reads them itself
		prompts: {
			query: ProjectGet,
			args: ({ queries }) => {
				const card = sessionOf(queries.detail)
				return card?.machine === null ? promptsOf(card.project) : undefined
			},
		},
		// the saved files "@" names: the folder typed so far, and those that hold the words
		folder: {
			query: FolderOf,
			args: ({ props, model, queries }) =>
				folderNamed(props.id, rootIn(queries.detail, queries.projects), model.naming),
		},
		found: {
			query: FoundIn,
			args: ({ props, model, queries }) =>
				wordsNamed(props.id, rootIn(queries.detail, queries.projects), model.naming),
		},
		// the session a fork was made from, for its title; nothing for any other
		first: {
			query: CodeGet,
			args: ({ queries }) => {
				const forked = sessionOf(queries.detail)?.forked ?? null
				return forked === null ? undefined : { id: forked.session }
			},
		},
		// whether its owner may fork it where it runs: asked for theirs alone, once it has a run
		forkable: {
			query: ForkOffered,
			args: ({ props, queries }) => {
				const card = sessionOf(queries.detail)
				const me = Option.getOrUndefined(AsyncResult.value(queries.me))
				return card !== undefined &&
					card.machine === null &&
					runIn(card.life) !== null &&
					card.reviews === null &&
					!card.archived &&
					card.owner === me?.email
					? { id: props.id }
					: undefined
			},
		},
		// whether the machine one runs on is up: nothing is typed into a terminal whose machine is gone.
		// Read only for one on a machine
		machines: {
			query: Machines,
			args: ({ queries }) =>
				Option.isSome(
					Option.filter(
						AsyncResult.value(queries.detail),
						({ session }) => session.machine !== null,
					),
				)
					? {}
					: undefined,
		},
	},
}).make({
	init: ($) =>
		$.set({
			error: null,
			sending: null,
			latest: "",
			action: IDLE,
			panel: "none",
			holding: null,
			narrow: false,
			enter: "steer",
			note: null,
			naming: null,
			given: null,
			limiting: false,
			fromAnswer: null,
			dialog: null,
			held: [],
		}).run(
			ReadEnter.make({}).pipe(Command.map((enter) => CodeSessionMessage.ReadEnter({ enter }))),
		),
	subscriptions: () => [onNarrow((narrow) => CodeSessionMessage.ChangedWidth({ narrow }))],
	update: ($, message) =>
		CodeSessionMessage.match(message, {
			NamedFile: ({ query }) => $.evolve({ naming: query }),
			ReadEnter: ({ enter }) => $.evolve({ enter }),
			SwappedEnter: () => {
				const enter = $.model.enter === "steer" ? "queue" : "steer"
				return $.evolve({ enter }).run(KeepEnter.make({ enter }).pipe(Command.asNoop))
			},
			// what waits is read again: it may wait now
			TookBack: ({ given }) => $.evolve({ given }),
			ToggledLimit: ({ open }) => $.evolve({ limiting: open }),
			SaidOnMachine: () => $.evolve({ latest: (sends) => String(Number(sends || "0") + 1) }),
			SentMessage: ({ text, files, request, how }) =>
				// a new value for each send: the transcript scrolls to the newest when it changes
				$.evolve({
					error: null,
					note: null,
					sending: pending(request),
					latest: (sends) => String(Number(sends || "0") + 1),
					// the next thing its person does: a refused answer's words have been read
					action: (action) => (action._tag === "AnswerRefused" ? IDLE : action),
				}).run(
					SendCode.make({
						id: $.props.id,
						text,
						files: files.flatMap((id) => $.model.held.find((held) => held.id === id)?.file ?? []),
						...(how === undefined ? {} : { how }),
					}).pipe(
						Command.match({
							onSuccess: (note) => CodeSessionMessage.MessageSent({ request, error: null, note }),
							onFailure: (error: string) => CodeSessionMessage.MessageSent({ request, error }),
						}),
					),
				),
			// taken: the composer lets its words and pictures go. Not taken: it puts them back, with why
			MessageSent: ({ request, error, note }) =>
				$.evolve({
					note: error === null ? (note ?? null) : null,
					sending: error === null ? accepted(request) : refused(request, error),
					held: error === null ? [] : $.model.held,
					// stopped at its limit, it waits: it is in the list at once, not when that is next read
					...(error === null && (sessionOf($.queries.detail)?.limitStop ?? null) !== null
						? { latest: String(Number($.model.latest || "0") + 1) }
						: {}),
				}),
			Attached: ({ ids, added }) =>
				$.evolve({ held: (held) => [...held, ...added].filter((one) => ids.includes(one.id)) }),
			// an answer holds the card on the page from when it leaves until it is back
			AnswerMoved: ({ to }) => {
				switch (to) {
					case "answering":
						return $.evolve({ action: { _tag: "Answering" } })
					case "refused":
						return $.evolve({ action: { _tag: "AnswerRefused" } })
					case "answered":
						return $.model.action._tag === "Answering" ? $.evolve({ action: IDLE }) : $.model
				}
			},
			AskedAgent: ({ text }) =>
				$.evolve({
					error: null,
					latest: (sends) => String(Number(sends || "0") + 1),
					action: { _tag: "Asking", heard: heardIn($.queries.feed).events.length },
				}).run(SendCode.make({ id: $.props.id, text }).pipe(sent)),
			RequestedStop: () =>
				$.evolve({ error: null }).run(SendCode.make({ id: $.props.id, text: null }).pipe(sent)),
			// an ask about landing that was not sent can be pressed again
			CodeSent: ({ error }) =>
				// a machine's session has no feed to say its agent heard: that it was sent says so
				$.model.action._tag === "Asking" && (error !== null || isOnMachine($.queries.detail))
					? $.evolve({ error, action: IDLE })
					: $.evolve({ error }),
			ClickedRetry: () =>
				$.evolve({
					error: null,
					action: {
						_tag: "Retrying",
						from:
							Option.getOrUndefined(AsyncResult.value($.queries.detail))?.session.updatedAt ?? 0,
					},
				}).run(
					RetryCode.make({ id: $.props.id }).pipe(
						Command.match({
							onSuccess: () => CodeSessionMessage.CodeRetried({ error: null }),
							onFailure: (failure: typeof Failure.Type) =>
								CodeSessionMessage.CodeRetried({ error: failureText(failure) }),
						}),
					),
				),
			// taken: it shows as a start until a run attaches. Refused: the failure is back, with why
			CodeRetried: ({ error }) =>
				error === null || $.model.action._tag !== "Retrying"
					? $.evolve({ error })
					: $.evolve({ error, action: IDLE }),
			ClickedEnd: () => $.evolve({ action: { _tag: "ConfirmingEnd" } }),
			CanceledEnd: () =>
				$.model.action._tag === "ConfirmingEnd" ? $.evolve({ action: IDLE }) : $.model,
			ClickedPush: () =>
				$.evolve({ error: null, action: { _tag: "Landing", does: "push" } }).run(
					PushWork.make({ id: $.props.id }).pipe(
						Command.match({
							onSuccess: ({ url, left }) =>
								CodeSessionMessage.LandedOnMachine({
									does: "push",
									words: openedOnMachine(left),
									url,
								}),
							onFailure: (reason: string) => CodeSessionMessage.NotLandedOnMachine({ reason }),
						}),
					),
				),
			ClickedPushToPull: () =>
				$.evolve({ error: null, action: { _tag: "Landing", does: "push" } }).run(
					PushToPull.make({ id: $.props.id }).pipe(
						Command.match({
							onSuccess: ({ left }) =>
								CodeSessionMessage.LandedOnMachine({
									does: "push",
									words: pushedToPull(left),
									url: null,
								}),
							onFailure: (reason: string) => CodeSessionMessage.NotLandedOnMachine({ reason }),
						}),
					),
				),
			LandedOnMachine: ({ does, words, url }) =>
				$.evolve({ action: { _tag: "Landed", does, words, url } }),
			NotLandedOnMachine: ({ reason }) => $.evolve({ error: reason, action: IDLE }),
			ClickedMerge: ({ pull }) =>
				$.evolve({ error: null, action: { _tag: "LookingToMerge" } }).run(
					LookAtPull.make({ id: $.props.id, pull }).pipe(
						Command.match({
							onSuccess: (now) => CodeSessionMessage.LookedToMerge({ now, reason: "" }),
							onFailure: (reason: string) =>
								CodeSessionMessage.LookedToMerge({ now: null, reason }),
						}),
					),
				),
			LookedToMerge: ({ now, reason }) => {
				// closed before it was read: nothing is asked
				if ($.model.action._tag !== "LookingToMerge") {
					return $.model
				}
				const not = now === null ? reason : unmergeable(now)
				return $.evolve({
					action:
						now === null || not !== null
							? { _tag: "CannotMerge", reason: not ?? reason }
							: { _tag: "ConfirmingMerge", now, again: false },
				})
			},
			CanceledMerge: () => (isAboutMerge($.model.action) ? $.evolve({ action: IDLE }) : $.model),
			ConfirmedMerge: ({ pull }) => {
				const { action } = $.model
				if (action._tag !== "ConfirmingMerge") {
					return $.model
				}
				const doubt = doubtOf(action.now)
				if (doubt !== null && !action.again) {
					return $.evolve({ action: { ...action, again: true } })
				}
				const merging = MergePull.make({
					id: $.props.id,
					pull,
					head: action.now.head,
					anyway: doubt,
				})
				return isOnMachine($.queries.detail)
					? $.evolve({ error: null, action: { _tag: "Landing", does: "merge" } }).run(
							merging.pipe(
								Command.match({
									onSuccess: () =>
										CodeSessionMessage.LandedOnMachine({
											does: "merge",
											words: TAKEN_BY_HOST,
											url: null,
										}),
									onFailure: (reason: string) => CodeSessionMessage.NotLandedOnMachine({ reason }),
								}),
							),
						)
					: $.evolve({
							error: null,
							latest: (sends) => String(Number(sends || "0") + 1),
							action: { _tag: "Asking", heard: heardIn($.queries.feed).events.length },
						}).run(merging.pipe(sent))
			},
			ClickedArchive: () =>
				$.evolve({ error: null }).run(
					EditCode.make({ id: $.props.id, field: "archived", was: false, to: true }).pipe(
						Command.match({
							onSuccess: () => CodeSessionMessage.CodeReviewed({ error: null }),
							onFailure: (failure) =>
								CodeSessionMessage.CodeReviewed({ error: failureText(failure) }),
						}),
					),
				),
			// the panels share the room beside the conversation: one opens as another closes
			ToggledChanges: () => $.evolve({ panel: (now) => (now === "changes" ? "none" : "changes") }),
			ToggledFiles: () => $.evolve({ panel: (now) => (now === "files" ? "none" : "files") }),
			ToggledShell: () => $.evolve({ panel: (now) => (now === "shell" ? "none" : "shell") }),
			ToggledProgress: () =>
				$.evolve({ panel: (now) => (now === "progress" ? "none" : "progress") }),
			ToggledBrowser: () => $.evolve({ panel: (now) => (now === "browser" ? "none" : "browser") }),
			OpenedFromAnswer: ({ text }) => $.evolve({ fromAnswer: text }),
			ClosedFromAnswer: () => $.evolve({ fromAnswer: null }),
			StartedFromAnswer: ({ id }) =>
				$.run(Router.push(AppRoute, AppRoute.CodeSession({ params: { id } })).pipe(Command.asNoop)),
			OpenedFork: ({ at }) => $.evolve({ dialog: { _tag: "Fork", at } }),
			ClosedFork: () => $.evolve({ dialog: (now) => (now?._tag === "Fork" ? null : now) }),
			OpenedFilesBack: ({ turn, asked }) => $.evolve({ dialog: { _tag: "PutBack", turn, asked } }),
			ClosedFilesBack: () => $.evolve({ dialog: (now) => (now?._tag === "PutBack" ? null : now) }),
			Forked: ({ id }) =>
				$.evolve({ dialog: (now) => (now?._tag === "Fork" ? null : now) }).run(
					Router.push(AppRoute, AppRoute.CodeSession({ params: { id } })).pipe(Command.asNoop),
				),
			// taking it over opens the browser large, beside the conversation
			TookBrowser: ({ ask }) => $.evolve({ panel: "browser", holding: ask }),
			GaveBrowserBack: () => $.evolve({ holding: null }),
			ChangedWidth: ({ narrow }) => $.evolve({ narrow }),
			// over the conversation on a phone, the panel goes so the turn can be read
			ShowedTurn: ({ turn }) =>
				($.model.narrow ? $.evolve({ panel: "none" }) : $.set($.model)).run(
					HtmlCommand.scrollIntoView(TurnAt.at(turn), () => Component.noop, { block: "start" }),
				),
			ConfirmedEnd: () =>
				$.evolve({ action: IDLE, error: null }).run(
					EndCode.make({ id: $.props.id }).pipe(
						Command.match({
							onSuccess: () => CodeSessionMessage.CodeEnded({ error: null }),
							onFailure: (error: string) => CodeSessionMessage.CodeEnded({ error }),
						}),
					),
				),
			CodeEnded: ({ error }) => $.evolve({ error }),
			ClickedReviewed: ({ to }) =>
				$.evolve({ error: null }).run(
					EditCode.make({ id: $.props.id, field: "reviewed", was: !to, to }).pipe(
						Command.match({
							onSuccess: () => CodeSessionMessage.CodeReviewed({ error: null }),
							onFailure: (failure) =>
								CodeSessionMessage.CodeReviewed({ error: failureText(failure) }),
						}),
					),
				),
			CodeReviewed: ({ error }) => $.evolve({ error }),
		}),
	head: ($) => {
		const card = sessionOf($.queries.detail)
		const title = card === undefined ? "Code" : card.title
		return [Head.title(title === "" ? "Code" : title)]
	},
	view: keptDrawn((h, model) => {
		const me = Option.getOrUndefined(AsyncResult.value(h.queries.me))
		const card = sessionOf(h.queries.detail)
		// the issue it works on, as it stands
		const detail = Option.getOrUndefined(AsyncResult.value(h.queries.detail))
		const worksOn = detail?.issue ?? null
		// whether its owner can carry it on, and the session it carries on itself
		const carryOn =
			card === undefined ? ({ _tag: "None" } as const) : carryOnOf({ session: card, me: me?.email })
		const earlier = carriedFrom(card?.prompt ?? null)
		const forkedFrom = `Forked from ${sessionOf(h.queries.first)?.title ?? "another session"}`
		// the newest pull request from its branch, as the code host told of it
		const pull = detail?.pullRequests[0]
		const prefix = prefixShown(h.queries.me)
		// it could not be read: say why in its place, never a page that waits on nothing
		if (card === undefined && readFailed(h.queries.detail)) {
			const gone = refusedAs(h.queries.detail, "NotFound")
			return h.div.attrs(sx(styles.session)).children(
				h.header
					.attrs(sx(styles.header))
					.children(ShowSidebarButton(h), h.h1.attrs(sx(styles.title)).children("Session")),
				h.div.attrs(sx(styles.unread)).children(
					gone
						? EmptyState(h, {
								title: "There's no such session",
								hint: "Its address may be wrong, or it was removed for good.",
								actions: ButtonLink(h, codeHref(), { size: "sm" }).children("Start a new session"),
							})
						: NotLoaded(h, { key: "not-loaded", props: { what: "this session", page: true } }),
				),
			)
		}
		// on a person's machine: the same page, with its terminal where the conversation is
		const onMachine = card !== undefined && card.machine !== null
		const itsMachine = Option.getOrElse(AsyncResult.value(h.queries.machines), () => []).find(
			(each) => each.id === card?.machine,
		)
		const machineUp = itsMachine?.online === true
		const machineName = itsMachine?.name ?? "its machine"
		// its owner stops and ends one on their machine once it has its terminal
		const steers =
			card !== undefined &&
			card.owner === me?.email &&
			!card.archived &&
			card.life._tag === "Terminal" &&
			card.endAskedAt === null
		const project =
			card?.project === null || card === undefined
				? undefined
				: liveProjectsOf(h.queries.projects).find((p) => p.id === card.project)
		// with no repository its files are in the workspace itself: a path is said from its top
		const root =
			project?.repo === null || project === undefined ? "/workspace" : cloneRoot(project.repo)
		const ended = card?.life._tag === "Ended" || card?.life._tag === "Closed"
		// on its page a turn's yes is its person's to give: the card under the conversation
		const told = heardIn(h.queries.feed)
		const { events } = told
		const turns = keptTurns(
			events,
			turnsOf(events, told.preview, root, "a coding session", ended).map((turn, index) =>
				// the first turn is what it was asked, as the session keeps it: never found by cutting
				// the message the host was sent, which begins with the project's brief and may hold a
				// rule of the person's own. Without what Kira told it of an
				// earlier session. A fork's first turn is the session's it was made from: as it was said
				index === 0 && turn.kira === undefined && (card?.forked ?? null) === null
					? { ...turn, ...firstAsked(card?.prompt ?? turn.prompt, turn.files) }
					: turn,
			),
		)
		const history = Option.getOrElse(
			Option.map(AsyncResult.value(h.queries.detail), (detail) => detail.history),
			() => [],
		)
		const said = saidBy(turns, history)
		const unsent = history.filter((line) => line.field === "unsent")
		const putBack = filesBackIn(history)
		const putBackUnder = filesBackUnder(turns, putBack)
		const lastPutBack = putBack.at(-1)
		const botNames = new Map(
			[
				...Option.getOrElse(AsyncResult.value(h.queries.named), () => []),
				...Option.getOrElse(AsyncResult.value(h.queries.bots), () => []),
			].map((bot) => [bot.id, bot.client]),
		)
		const forkable = Option.getOrElse(AsyncResult.value(h.queries.forkable), () => false)
		const retry = card === undefined ? "none" : retryOf(model.action, card)
		const run = card === undefined ? "running" : startOf(card.life, retry === "under way")
		const plan = feedPlan(card)
		// said only of a feed that is asked for again: one with nothing more to hear is not lost
		const lost = told.lost && (plan === "live" || plan === "whole") ? FEED_BROKEN : null
		const now = nowOf(h)
		const starting = run === "starting" || run === "retrying"
		// its agent has started, by what the server heard: an empty transcript is still being read
		const heard =
			card !== undefined && (card.life._tag === "Ended" || standingIn(card.life) !== null)
		// a start the server lost (it restarted mid-way) never reports: after a while, offer to try again
		// its person has all their runs going: it starts once one of them ends, not stuck
		const queued = detail?.waitsForSlot === true
		const stalled =
			!queued &&
			// one on a machine starts when its machine is back, and its terminal says so
			!onMachine &&
			run === "starting" &&
			card !== undefined &&
			now !== null &&
			now - card.updatedAt > STALLED_AFTER
		const working = onMachine
			? starting || (card !== undefined && standingIn(card.life) === "working")
			: isWorking(turns) || starting
		// what its person asked: the lines Kira adds for one that carries a session on are in
		// its header, as the link to that session
		const { prompt, files: sentFirst } = firstAsked(
			card?.prompt ?? "",
			card?.sentWith?.files ?? undefined,
		)
		// until its first turn is heard: its person's words, or Kira's when it was Kira that asked
		const opening = openedBy({ prompt, kira: card?.sentWith?.kira })
		const label = card === undefined || card.model === null ? "" : modelLabel(card.model)
		// the person first, then "via" and the agent, muted (AgentActionsShowTheirPerson)
		// as every screen names a person: SEEN, "ben" here beside "Ben" on its ask
		const person = card === undefined ? "" : nameOf(peopleOf(h.queries.people), card.owner)
		// why it ended: as the server kept it, and for one kept as finished before it kept a
		// yes that never came, as its turns tell it
		const endedWhy = card === undefined ? null : endedAs(card.endedWhy, turns.at(-1))
		// its turn rests on a yes, on the host: as its feed says, and before a turn of it is read,
		// as the server last heard. A machine's agent asks in its terminal, and is answered there.
		const asking =
			card !== undefined &&
			!onMachine &&
			!ended &&
			run === "running" &&
			(turns.length === 0 ? standingIn(card.life) === "waiting" : turns.at(-1)?.state === "asked")
		// only questions wait: a message sent instead skips them, so the composer stays its person's
		const waiting = Option.getOrElse(
			Option.map(AsyncResult.value(h.queries.asks), (read) => read.asks),
			() => [],
		)
		const questionsOnly =
			waiting.length > 0 &&
			waiting.every((each) => each.tool === ASK_TOOL || each.tool === PROPOSE_PLAN_TOOL)
		const state =
			card === undefined
				? ""
				: asking
					? // the one thing to do is the card's: the header says whose it is to do
						wordsOf(card.owner === me?.email ? "needs_you" : "waits_on_them")
					: card.limitStop !== null && !working
						? wordsOf(standingOf(card, card.owner !== me?.email))
						: stateWord(
								{ life: card.life, endedWhy, waitsForSlot: queued },
								card.owner !== me?.email,
								working,
								turns.length === 0,
								card.life._tag === "Idle" &&
									isAsleep("idle", card.updatedAt, now ?? card.updatedAt),
							)
		// where its work goes: the repository and its own branch, on the host
		const where = card === undefined ? null : worksIn(card, project?.repo)
		// what its agent changed, folded from the feed: only once there is something
		const changes = changesOf(events, root)
		// on a machine there is no feed: its machine reads its worktree and says what changed
		// on the host, what the host saved of its workspace once a turn of it ended; until then, or
		// where the host can't say, what its feed shows its edit tool changed
		const hostWork = onMachine
			? undefined
			: Option.getOrUndefined(AsyncResult.value(h.queries.work))
		const work: WorkShown = onMachine
			? workShown(card.place, detail?.work ?? null)
			: hostWork !== undefined && workCount(hostWork) > 0
				? { _tag: "files", work: hostWork }
				: { _tag: "none" }
		const total =
			work._tag === "files"
				? workTotal(work.work)
				: sumChanges(changes.files.map((file) => changeCount(file.before, file.after)))
		const changed = work._tag === "files" ? workCount(work.work) : changes.files.length
		// what the host can't say is said, with why: never shown as nothing changed
		const hostUnread =
			onMachine || hostWork !== undefined
				? null
				: Option.getOrNull(Option.map(AsyncResult.error(h.queries.work), refusalWords))
		const changesOffered = changed > 0 || work._tag === "unread" || hostUnread !== null
		const changesOpen = model.panel === "changes" && changesOffered
		// a session on the agents' host: the files its host saved of it, read beside the conversation
		const filesOpen = model.panel === "files" && card !== undefined && !onMachine
		const shellOpen = model.panel === "shell" && card !== undefined && !onMachine
		// what its agent set as its plan, read from the feed: shown for a session on the host
		const agentPlan = onMachine ? null : planOf(events)
		const setupFailed = onMachine ? null : setupFailure(events)
		const progressOpen = model.panel === "progress" && agentPlan !== null
		// its browser: used by the agent; its person's to watch and take over, and others see it is in use
		const mineToAnswer = card !== undefined && card.owner === me?.email
		const browserInUse = !onMachine && browserUsed(events)
		const browserOpen = model.panel === "browser" && browserInUse && mineToAnswer
		const hand = handOf(mineToAnswer && !onMachine ? handoffOf(events) : null, model.holding)
		// how its work lands, and its owner's one next step on the way to merged
		// a session that only answers has no branch to land: it never shows a landing line
		const landing =
			card === undefined || card.mode === "only_asks"
				? ({ _tag: "NothingYet" } as const)
				: landingOf({
						session: card,
						// a project not read (yet) is said as one with no repository
						project: card.project === null ? null : (project ?? { id: card.project, repo: null }),
						changed,
						pulls: detail?.pullRequests ?? [],
					})
		// what was written on its pull request, beside its checks
		const written = () =>
			PullComments(h, {
				key: `pull-comments:${h.props.id}`,
				props: {
					session: h.props.id,
					sends: mineToAnswer && !onMachine && !ended && run === "running",
					onMachine,
					tells: project?.review_tells ?? null,
					listening:
						project === undefined
							? null
							: { project: project.id, bots: project.review_bots ?? null },
				},
			})
		/** what its machine is at for its owner, or did and this page doesn't show yet */
		const onItsMachine = landingBy(model.action)
		const toPull = pushableToPull(card)
		// on a machine nothing prices it; one at work for the first time has nothing to say yet
		const cost =
			card === undefined ||
			onMachine ||
			detail === undefined ||
			runIn(card.life) === null ||
			(detail.cost?._tag === "NotKnown" &&
				(card.life._tag === "Started" || card.life._tag === "Working"))
				? null
				: detail.cost
		// its person sets what it may spend, while it can spend anything; everyone sees what it is
		const limitable =
			card !== undefined && !onMachine && !ended && !card.archived && runIn(card.life) !== null
		const limit = limitable && card.spend_limit !== null ? limitWords(card.spend_limit) : null
		const spend =
			cost === null
				? limit === null
					? ""
					: `Limit ${limit}`
				: `Cost ${costWords(cost)}${
						limit === null ? "" : cost._tag === "NotKnown" ? `, limit ${limit}` : ` of ${limit}`
					}`
		const step = nextStep(
			landing,
			{
				id: h.props.id,
				owner: mineToAnswer,
				// an agent that is there, at rest: one at work is left to it
				listening:
					card !== undefined &&
					!ended &&
					!card.archived &&
					run === "running" &&
					!working &&
					// one that waits on a yes takes that first: the card is the thing to do
					!asking &&
					// on a machine, an agent that says it rests
					(!onMachine || (steers && standingIn(card.life) === "idle")) &&
					// one it was just asked, and has not answered: nothing to press twice
					!(model.action._tag === "Asking" && model.action.heard === events.length),
				onMachine,
				over: ended,
				reviewed: card?.reviewed === true,
				archived: card?.archived === true,
			},
			worksOn === null ? null : issueKey(prefix, worksOn),
		)
		// that there is no branch for its work is so for the whole session: said once, under the
		// turn that first changed a file, not again under each answer after it
		const noBranchAfter =
			landing._tag === "NoRepository" && !changesOpen && !onMachine
				? (firstChangedIn(events) ?? turns[0]?.id)
				: undefined
		return h.div
			.attrs(
				sx(
					styles.session,
					(changesOpen || filesOpen || shellOpen || progressOpen || browserOpen) &&
						styles.withChanges,
				),
			)
			.children(
				// in front of its person, what it tells them is read as it comes
				CodeSessionSeen(h, { key: "seen", props: { id: h.props.id } }),
				// the hidden sidebar comes back from the row's start, as a page's bar has it
				h.header.attrs(sx(styles.header)).children(
					h.div.attrs(sx(styles.titleLine)).children(
						ShowSidebarButton(h),
						h.h1.attrs(sx(styles.title)).children(card === undefined ? "Session" : card.title),
						// the one next step on its way to merged: on a phone, a line of its own under the
						// title, so the title keeps the width
						h.div
							.attrs({ role: "group", "aria-label": "Next step", ...sx(styles.landing) })
							.children(
								// the one next step on its way to merged
								step._tag === "Pull" &&
									Button(h, { size: "sm", emphasis: "solid", style: styles.end })
										.on("click", CodeSessionMessage.AskedAgent({ text: step.text }))
										.children("Open a pull request"),
								// its machine runs git and gh itself: said while it does, then gone
								// a session that started from a pull request of its own repository pushes onto
								// that one's branch: no second pull request is opened for what is open
								step._tag === "Push" &&
									toPull !== null &&
									!(model.action._tag === "Landed" && onItsMachine === "push") &&
									Button(h, {
										size: "sm",
										emphasis: "solid",
										style: styles.end,
									})
										.disabled(onItsMachine !== null)
										.on("click", CodeSessionMessage.ClickedPushToPull())
										.children(
											onItsMachine === null
												? `Push to pull request #${toPull.number}`
												: "Pushing it…",
										),
								step._tag === "Push" &&
									toPull === null &&
									!(model.action._tag === "Landed" && onItsMachine === "push") &&
									Button(h, {
										size: "sm",
										emphasis: "solid",
										style: styles.end,
									})
										.disabled(onItsMachine !== null)
										.on("click", CodeSessionMessage.ClickedPush())
										.children(onItsMachine === null ? "Open a pull request" : "Opening it…"),
								step._tag === "Checks" &&
									Button(h, { size: "sm", emphasis: "solid", style: styles.end })
										.on("click", CodeSessionMessage.AskedAgent({ text: step.text }))
										.children("Fix the checks"),
								step._tag === "Merge" &&
									!(model.action._tag === "Landed" && onItsMachine === "merge") &&
									Button(h, {
										size: "sm",
										emphasis: "solid",
										style: styles.end,
									})
										.disabled(model.action._tag === "Landing")
										.on("click", CodeSessionMessage.ClickedMerge({ pull: step.pull.id }))
										.children(model.action._tag === "Landing" ? "Merging…" : "Merge"),
								step._tag === "LookedOver" &&
									Button(h, { size: "sm", emphasis: "solid", style: styles.end })
										.on("click", CodeSessionMessage.ClickedReviewed({ to: true }))
										.children("Mark reviewed"),
								step._tag === "Archive" &&
									Button(h, { size: "sm", style: styles.end })
										.on("click", CodeSessionMessage.ClickedArchive())
										.children("Archive session"),
							),
						// its owner ends it for good: its run on the host, or its terminal on their machine
						card !== undefined &&
							((card.owner === me?.email && !card.archived && isLive(card.life)) || steers) &&
							// once its work is merged, ending it is the next step
							Button(h, {
								size: "sm",
								emphasis: step._tag === "End" ? "solid" : "ghost",
								style: styles.end,
							})
								.on("click", CodeSessionMessage.ClickedEnd())
								.children("End session"),
					),
					h.div.attrs(sx(styles.factsLine)).children(
						project !== undefined &&
							h.a
								.attrs({ href: projectHref(project.id), ...sx(...factLink()) })
								.children(
									FrameIcon(h, "cube", 12),
									h.span.attrs(sx(factWords)).children(project.title),
								),
						where !== null &&
							h.a
								.attrs({
									href: where.href,
									target: "_blank",
									rel: "noopener noreferrer",
									"aria-label": `Works in ${where.repo}, on its own branch ${where.branch}, on GitHub`,
									title: `${where.repo}, branch ${where.branch}`,
									...sx(...factLink(styles.where)),
								})
								.children(
									FrameIcon(h, "branch", 12),
									h.span.attrs(sx(styles.whereWords)).children(`${where.repo} · ${where.branch}`),
								),
						// where it started from, when that is not its project's own base: a fork's pull
						// request is someone else's code, and ran with none of the project's secrets
						card !== undefined &&
							card.base !== null &&
							h.span
								.attrs({
									role: "note",
									"aria-label": `Started from ${baseWords(card.base)}`,
									title:
										trustOf(card.base) === "foreign"
											? "Someone else's code: it ran with none of the project's secrets and none of its repository access."
											: `Started from ${baseWords(card.base)}`,
									...sx(...factLook()),
								})
								.children(FrameIcon(h, "branch", 12), `From ${baseWords(card.base)}`),
						worksOn !== null &&
							h.a
								.attrs({
									href: issueHref(prefix, worksOn),
									"aria-label": `Works on ${issueKey(prefix, worksOn)} ${worksOn.title}`,
									...sx(...factLink()),
								})
								.children(
									FrameIcon(h, "issues", 12),
									h.span.attrs(sx(factWords)).children(issueKey(prefix, worksOn)),
								),
						// the session it was made from, and stays apart from
						card !== undefined &&
							card.forked !== null &&
							h.a
								.attrs({
									href: codeSessionHref(card.forked.session),
									title: forkedFrom,
									...sx(...factLink(styles.otherSession)),
								})
								.children(
									FrameIcon(h, "branch", 12),
									h.span.attrs(sx(styles.whereWords)).children(forkedFrom),
								),
						// the session it carries on, by the lines Kira wrote in what it was asked
						earlier !== null &&
							h.a
								.attrs({
									href: codeSessionHref(earlier.id),
									title: `Carries on from ${earlier.title}`,
									...sx(...factLink(styles.otherSession)),
								})
								.children(
									FrameIcon(h, "thread", 12),
									h.span.attrs(sx(styles.whereWords)).children(`Carries on from ${earlier.title}`),
								),
						pull !== undefined &&
							h.a
								.attrs({
									href: pull.url,
									target: "_blank",
									rel: "noopener noreferrer",
									"aria-label": `Pull request #${pull.number}, ${pullStanding(pull)}, on GitHub`,
									title: pull.title,
									"data-outside": "",
									...sx(...factLink()),
								})
								.children(
									FrameIcon(h, "branch", 12),
									h.span.attrs(sx(factWords)).children(`#${pull.number} ${pullStanding(pull)}`),
								),
						// it was told words from outside: what it did is read with that in mind
						detail !== undefined &&
							detail.outside.length > 0 &&
							OutsideMark(h, SESSION_OUTSIDE_TITLE),
						h.span.attrs(sx(styles.push)),
						card !== undefined &&
							// whose it is and how it stands: on Kira's host, the model beside it says what runs
							h.span
								.attrs(sx(...factLook()))
								.children(FrameIcon(h, "person", 12), `${person}, ${state}`),
						label !== "" &&
							h.span.attrs(sx(...factLook(styles.model))).children(FrameIcon(h, "bot", 12), label),
						// a question about the code: it reads and answers, and starts no work
						card !== undefined &&
							card.mode === "only_asks" &&
							h.span.attrs(sx(...factLook())).children(FrameIcon(h, "search", 12), "Ask"),
						// until its person approves the plan it proposes, it changes nothing
						card !== undefined &&
							card.mode === "plans_first" &&
							!ended &&
							h.span.attrs(sx(...factLook())).children(FrameIcon(h, "target", 12), "Planning"),
						// what it cost so far, once a turn of it has ended: its first one has no price yet
						limitable && card.owner === me?.email
							? h.button
									.attrs({
										type: "button",
										title: `${cost === null ? "" : `${costWhy(cost) ?? "What its model requests cost so far"}. `}Set what it may spend`,
										"aria-label":
											limit === null && cost?._tag === "NotKnown"
												? `${spend} · Set a limit`
												: undefined,
										"aria-expanded": model.limiting || card.limitStop !== null ? "true" : "false",
										...sx(...factLook(styles.spend)),
									})
									.on("click", CodeSessionMessage.ToggledLimit({ open: !model.limiting }))
									.children(
										// that nothing prices it is in its name and on hover: no amount, so no words of one
										spend === "" || (limit === null && cost?._tag === "NotKnown")
											? "Set a limit"
											: limit === null
												? `${spend} · Set a limit`
												: spend,
									)
							: spend !== "" &&
									h.span
										.attrs({
											title:
												cost === null
													? "The most it may spend"
													: (costWhy(cost) ?? "What its model requests cost so far"),
											...sx(...factLook()),
										})
										.children(spend),
						// said only when it asks: a session that doesn't looks as every one did before
						card !== undefined &&
							card.asks !== "never" &&
							h.span
								.attrs({ title: ASKS_TITLE, ...sx(...factLook()) })
								.children(FrameIcon(h, "alert", 12), ASKS_CHIP),
						// on a machine: the tool its person runs there, where the host's model is said
						card !== undefined &&
							onMachine &&
							h.span
								.attrs(sx(...factLook()))
								.children(FrameIcon(h, "bot", 12), harnessLabel(card.harness)),
						// and where it runs: the machine's name, and whether its line is up
						card !== undefined &&
							card.machine !== null &&
							RunsOnMachine(h, { key: "where", props: { machine: card.machine } }),
						// what it opens beside it; on a phone, their own line, their words in line with the facts'
						card !== undefined &&
							h.div.attrs({ role: "group", "aria-label": "Panels", ...sx(styles.panels) }).children(
								browserInUse &&
									(mineToAnswer
										? Button(h, { size: "sm", emphasis: "ghost" })
												.attrs({ "aria-pressed": browserOpen ? "true" : "false" })
												.on("click", CodeSessionMessage.ToggledBrowser())
												.children("Browser")
										: h.span
												.attrs({
													title: "Only its person can watch or take over the browser",
													...sx(...factLook()),
												})
												.children("Its browser is in use")),
								agentPlan !== null &&
									Button(h, { size: "sm", emphasis: "ghost" })
										.attrs({ "aria-pressed": progressOpen ? "true" : "false" })
										.on("click", CodeSessionMessage.ToggledProgress())
										.children(`Progress, ${planProgress(agentPlan).done} of ${agentPlan.length}`),
								card !== undefined &&
									!onMachine &&
									Button(h, { size: "sm", emphasis: "ghost" })
										.attrs({ "aria-pressed": shellOpen ? "true" : "false" })
										.on("click", CodeSessionMessage.ToggledShell())
										.children("Shell"),
								card !== undefined &&
									!onMachine &&
									FilesButton(h, {
										key: "files-button",
										props: { open: filesOpen },
										onEmit: () => CodeSessionMessage.ToggledFiles(),
									}),
								changesOffered &&
									Button(h, { size: "sm", emphasis: "ghost" })
										.attrs({ "aria-pressed": changesOpen ? "true" : "false" })
										.on("click", CodeSessionMessage.ToggledChanges())
										.children(
											changed === 0
												? "Changes"
												: [`Changes, ${plural(changed, "file")}`, WorkLines(h, total)],
										),
							),
					),
				),
				ConfirmDialog(h, {
					key: "end-session",
					open: model.action._tag === "ConfirmingEnd",
					title: "End this session?",
					description: onMachine
						? endOnMachineWords(machineName, machineUp, detail?.terminals?.length ?? 0)
						: END_WORDS,
					confirmLabel: "End for good",
					onCancel: CodeSessionMessage.CanceledEnd(),
					onConfirm: CodeSessionMessage.ConfirmedEnd(),
				}),
				model.dialog?._tag === "PutBack" &&
					FilesBackDialog(h, {
						key: `files-back:${model.dialog.turn}`,
						props: { session: h.props.id, turn: model.dialog.turn, asked: model.dialog.asked },
						onEmit: (event) =>
							FilesBackEvents.match(event, {
								Closed: () => CodeSessionMessage.ClosedFilesBack(),
							}),
					}),
				model.dialog?._tag === "Fork" &&
					ForkDialog(h, {
						key: `fork:${model.dialog.at}`,
						props: { session: h.props.id, at: model.dialog.at },
						onEmit: (event) =>
							ForkEvents.match(event, {
								Closed: () => CodeSessionMessage.ClosedFork(),
								Forked: ({ id }) => CodeSessionMessage.Forked({ id }),
							}),
					}),
				landing._tag === "Open" &&
					mergeDialog(
						h,
						model.action,
						landing.pull,
						project?.merge_method ?? STANDARD_MERGE,
						onMachine ? "machine" : "agent",
						{
							canceled: CodeSessionMessage.CanceledMerge(),
							confirmed: CodeSessionMessage.ConfirmedMerge({ pull: landing.pull.id }),
						},
					),
				h.div.attrs(sx(styles.viewport)).children(
					onMachine &&
						SessionRestore(h, { key: `restore:${h.props.id}`, props: { id: h.props.id } }),
					onMachine
						? SessionTerminal(h, { key: `terminal:${h.props.id}`, props: { id: h.props.id } })
						: ConversationViewport(h, {
								key: h.props.id,
								props: {
									label: "Conversation with the agent",
									...(model.latest === "" ? {} : { latest: model.latest }),
								},
								slots: {
									content: h.div.attrs(sx(styles.transcript)).children(
										// said as every archived record's page says it; a session is not restored
										card?.archived === true && ArchivedBanner(h, { what: "session" }),
										turns.length === 0 &&
											prompt !== "" &&
											h.article
												.attrs({
													"aria-label":
														opening._tag === "Kira" ? openedLabel(opening) : "Your prompt",
													...sx(styles.turn),
												})
												.children(
													opening._tag === "Kira"
														? KiraLine(h, opening)
														: h.div.attrs(sx(styles.prompt)).children(opening.words),
													// nothing of its run's is there to open yet
													sentFirst !== undefined && SentFilesView(h, sentFirst, null),
												),
										turns.length === 0 &&
											stalled &&
											InlineNotice(h, {
												tone: "warning",
												text: "This is taking longer than it should.",
												action: Button(h, { size: "sm" })
													.on("click", CodeSessionMessage.ClickedRetry())
													.children("Try again"),
											}),
										// the machine's setup (packages, script) failed: the agent works on, with some of what was asked for
										!onMachine &&
											setupFailed !== null &&
											InlineNotice(h, {
												tone: "danger",
												text: `${setupFailed} Fix the project's cloud environment, then start a new session.`,
											}),
										turns.length === 0 &&
											// a run that went away on the host is not being read: nothing is coming
											plan !== "gone" &&
											(starting || (run === "running" && prompt !== "" && lost === null)) &&
											!stalled &&
											h.p
												.attrs({
													role: "status",
													"aria-label": queued
														? "Waiting for a slot"
														: run === "retrying"
															? "Trying again"
															: heard
																? "Reading the session"
																: "Starting the agent",
													...sx(styles.starting),
												})
												.children(
													h.span.attrs(sx(styles.spinner)),
													queued
														? `Waiting for one of your ${HOSTED_SLOTS} running sessions to end…`
														: run === "retrying"
															? "Trying again…"
															: heard
																? "Reading the session…"
																: "Starting the agent…",
												),
										turns.length === 0 &&
											run === "failed" &&
											card !== undefined &&
											card.life._tag === "NotStarted" &&
											(card.life.why === "refused" ||
												card.life.why === "unreachable" ||
												card.life.why === "settings" ||
												card.life.why === "asks" ||
												card.life.why === "unknown") &&
											InlineNotice(h, {
												tone: "danger",
												// a try that failed again says it was tried: the same words alone
												// would read as nothing having happened
												text:
													retry === "failed again"
														? `Tried again just now: ${startFailedWords(card.life.why, ON_THE_HOST, card.startWords)}`
														: startFailedWords(card.life.why, ON_THE_HOST, card.startWords),
												// trying again on a host that can't ask fails the same way
												...(card.prompt === null ||
												card.owner !== me?.email ||
												card.life.why === "asks"
													? {}
													: {
															action: Button(h, { size: "sm" })
																.on("click", CodeSessionMessage.ClickedRetry())
																.children("Try again"),
														}),
											}),
										turns.length === 0 &&
											plan === "gone" &&
											h.p.attrs({ role: "status", ...sx(styles.note) }).children(FEED_GONE),
										turns.length === 0 &&
											plan !== "gone" &&
											run === "running" &&
											(prompt === "" || lost !== null) &&
											h.p.attrs(sx(styles.note)).children(lost ?? "Loading the session…"),
										turns.map((turn, index) => {
											const bot = said.get(turn.id)
											const putBackHere = putBackUnder.get(turn.id)
											return h.lazy(
												turnShown,
												turn,
												h.props.id,
												label,
												index === turns.length - 1,
												prefix,
												bot === undefined ? undefined : (botNames.get(bot) ?? "A bot"),
												// asking, it waits on its person: not stopped, nor over
												asking && index === turns.length - 1
													? restingWords(turn.restsOn, card.owner === me?.email ? null : person)
													: undefined,
												// a turn at work is timed to now: one long command says nothing for minutes
												turn.state === "running" ? now : null,
												turn.id === noBranchAfter && turn.state !== "running" ? landing : undefined,
												forkable,
												// the release whose forks remember is the one that puts files back
												forkable && card?.life._tag !== "Ended",
												h.reads.locale,
												putBackHere?.map((line) =>
													FilesBackSaid(h, {
														key: `files-back:${line.seq}`,
														props: {
															session: h.props.id,
															words: putBackWords(line, turns, now),
															undo:
																card?.owner === me?.email &&
																card?.life._tag !== "Ended" &&
																line.seq === lastPutBack?.seq &&
																line.did === "back" &&
																line.was !== null &&
																index === turns.length - 1,
														},
													}),
												),
											)
										}),
										// what a bot said that never reached the host: when, never what
										unsent.map((line) =>
											h.p
												.key(`unsent:${line.seq}`)
												.attrs({ role: "status", ...sx(styles.note) })
												.children(
													`Something a bot said to this session ${ago(line.at, now)} was not sent: the agent service did not take it within an hour, or the session could no longer hear it.`,
												),
										),
										lost !== null && turns.length > 0 && h.p.attrs(sx(styles.error)).children(lost),
									),
								},
							}),
				),
				browserOpen &&
					h.aside.attrs({ "aria-label": "Browser", ...sx(styles.changes) }).children(
						changesHead(h, CodeSessionMessage.ToggledBrowser(), "Browser", "Close browser"),
						LiveFrame(h, {
							key: `browser:${h.props.id}`,
							props: { kind: "code", id: h.props.id, title: "The browser its agent drives" },
						}),
					),
				progressOpen &&
					h.aside
						.attrs({ "aria-label": "Progress", ...sx(styles.changes) })
						.children(
							changesHead(h, CodeSessionMessage.ToggledProgress(), "Progress", "Close progress"),
							PlanList(h, agentPlan),
						),
				shellOpen &&
					h.aside.attrs({ "aria-label": "Shell", ...sx(styles.changes) }).children(
						changesHead(h, CodeSessionMessage.ToggledShell(), "Shell", "Close shell"),
						ShellPanel(h, {
							key: `shell:${h.props.id}`,
							props: { entries: shellOf(turns), unread: lost !== null },
							onEmit: ({ turn }) => CodeSessionMessage.ShowedTurn({ turn }),
						}),
					),
				filesOpen &&
					h.aside.attrs({ "aria-label": "Files", ...sx(styles.changes) }).children(
						changesHead(h, CodeSessionMessage.ToggledFiles(), "Files", "Close files"),
						FilesPanel(h, {
							key: `files:${h.props.id}`,
							props: { kind: "code", session: h.props.id },
						}),
					),
				changesOpen &&
					work._tag !== "none" &&
					h.aside.attrs({ "aria-label": "Changes", ...sx(styles.changes) }).children(
						changesHead(h, CodeSessionMessage.ToggledChanges()),
						LandingLine(h, landing, "panel"),
						h.p
							.attrs(sx(styles.note))
							.children(
								onMachine
									? workNote(work, card !== undefined && card.owner === me?.email)
									: work._tag === "files" && hostedWorkNote(work.work),
							),
						// its pull request's checks, as on the host's panel from its feed
						!onMachine && pull !== undefined && PullRequestChecks(h, pull),
						pull !== undefined && written(),
						// with room to read: its files at the side, old beside new
						work._tag === "files" &&
							h.div.children(
								ButtonLink(h, codeChangesHref(h.props.id), {
									size: "sm",
									emphasis: "outline",
								}).children("Review on a full page"),
							),
						work._tag === "files" &&
							WorkChanges(h, {
								key: `work:${h.props.id}`,
								props: {
									session: h.props.id,
									work: work.work,
									mine: card !== undefined && card.owner === me?.email,
									hosted: !onMachine,
								},
							}),
					),
				changesOpen &&
					work._tag === "none" &&
					h.aside.attrs({ "aria-label": "Changes", ...sx(styles.changes) }).children(
						changesHead(h, CodeSessionMessage.ToggledChanges()),
						LandingLine(h, landing, "panel"),
						hostUnread !== null &&
							InlineNotice(h, {
								tone: "danger",
								text: `Couldn't read all it changed. ${hostUnread}`,
							}),
						changes.files.length > 0 &&
							h.p
								.attrs(sx(styles.note))
								.children(
									"What its agent changed with its edit tool in this session. Changes made by its commands are not shown here.",
									changes.cut ? " Some long text is cut short." : "",
									changes.more ? " There are more changes than shown." : "",
								),
						pull !== undefined && PullRequestChecks(h, pull),
						pull !== undefined && written(),
						changes.files.length > 0 &&
							ChangedFiles(h, {
								key: `changes:${h.props.id}`,
								props: {
									id: h.props.id,
									agentId: `code-changes:${h.props.id}`,
									label: "Changes in this session",
									files: changes.files,
									layout: "unified",
								},
							}),
					),
				h.div.attrs(sx(styles.dock)).children(
					model.error !== null && h.p.attrs(sx(styles.error)).children(model.error),
					// what the press does, exactly, said before it is pressed
					step._tag === "Push" &&
						toPull !== null &&
						!(model.action._tag === "Landed" && onItsMachine === "push") &&
						h.p
							.attrs({
								role: "note",
								"aria-label": "What pushing to the pull request does",
								...sx(styles.note),
							})
							.children(
								`Its machine pushes what it committed onto pull request #${toPull.number}'s branch, and never forces it: `,
								h.code.children(`git push origin ${toPull.from}:${toPull.branch}`),
							),
					// until the code host's own word of it is on the page
					model.action._tag === "Landed" &&
						landing._tag === (model.action.does === "push" ? "BranchOnly" : "Open") &&
						h.p.attrs({ role: "status", ...sx(styles.note) }).children(
							model.action.words,
							model.action.url !== null && " ",
							model.action.url !== null &&
								h.a
									.attrs({
										href: model.action.url,
										target: "_blank",
										rel: "noopener noreferrer",
										"data-outside": "",
									})
									.children("Open it on GitHub"),
						),
					// how its work lands: said once it rests or is over, never over an agent at work
					// once, too: the open Changes panel says it over the files. And on a machine only
					// there: its two commands would take the terminal's room, most of a phone's screen.
					// No branch for its work is said in the conversation, once
					card !== undefined &&
						!working &&
						!changesOpen &&
						!onMachine &&
						landing._tag !== "NoRepository" &&
						LandingLine(h, landing, "dock"),
					// over for good: nothing more is said to it, and a new session is where to go on
					ended &&
						h.div
							.attrs({ role: "status", "aria-label": "Ended", ...sx(styles.endedLine) })
							.children(
								h.p.attrs(sx(styles.endedWords)).children(
									// a terminal's screen is its machine's: what it changed is in its folder there
									onMachine
										? machineEndedWords(card?.place ?? null, landing._tag === "BranchOnly")
										: `${endedSentence(endedWhy)} What it said and changed stays here. `,
									// its owner can go on from it: the same ask, told of this session
									carryOn._tag === "Offered" && [
										h.a
											.key("carry")
											.attrs({ href: carryOn.href, ...sx(styles.endedLink) })
											.children("Carry on in a new session"),
										" · ",
									],
									h.a
										.attrs({
											href:
												worksOn === null
													? codeHref()
													: codeFromIssueHref(issueKey(prefix, worksOn)),
											...sx(styles.endedLink),
										})
										.children(
											worksOn === null
												? "Start a new session"
												: `Start another on ${issueKey(prefix, worksOn)}`,
										),
								),
								// its person says they looked it over: the sidebar stops marking it. One merged is
								// looked over from the header, as its next step
								card !== undefined &&
									card.owner === me?.email &&
									step._tag !== "LookedOver" &&
									h.div.attrs(sx(styles.review)).children(
										card.reviewed && h.span.attrs(sx(styles.reviewed)).children("Reviewed"),
										Button(h, { size: "sm", emphasis: card.reviewed ? "ghost" : "outline" })
											.on("click", CodeSessionMessage.ClickedReviewed({ to: !card.reviewed }))
											.children(card.reviewed ? "Undo" : "Mark reviewed"),
									),
							),
					// only once the session is read: before, whether it ended or whose it is is unknown
					// on a machine the line below says whose terminal it is, and who types in it
					!ended &&
						card !== undefined &&
						card.endAskedAt !== null &&
						h.p.attrs({ role: "status", ...sx(styles.note) }).children(
							endingWords({
								machine: machineName,
								up: machineUp,
								askedAt: card.endAskedAt,
								now,
							}),
						),
					!ended &&
						card !== undefined &&
						onMachine &&
						card.endAskedAt === null &&
						machineUp &&
						run === "running" &&
						h.p.attrs({ role: "note", ...sx(styles.note) }).children(
							card.owner !== me?.email
								? `Only ${person} types in this terminal. You are watching.`
								: // its row says it needs you: its tool asks in its terminal (a first run's folder trust)
									standingIn(card.life) === "waiting"
									? "Its tool is asking you something in the terminal: answer it there."
									: "Type in the terminal, or send a message from here.",
						),
					// what is typed into its terminal may also be said from here, by its owner alone
					card !== undefined &&
						onMachine &&
						card.owner === me?.email &&
						!card.archived &&
						(ended || card.life._tag === "Terminal") &&
						WaitingMessages(h, {
							key: `waiting:${h.props.id}`,
							props: { id: h.props.id, tick: model.latest, ended, machine: machineName },
							onEmit: ({ given }) => CodeSessionMessage.TookBack({ given }),
						}),
					steers &&
						MachineComposer(h, {
							key: `say:${h.props.id}`,
							props: {
								session: h.props.id,
								machine: machineName,
								up: machineUp,
								stands: standingIn(card.life),
								changed: work._tag === "files" ? work.work.files : [],
								project: card.project,
								given: model.given,
							},
							onEmit: (event) =>
								event._tag === "Taken"
									? CodeSessionMessage.SaidOnMachine()
									: CodeSessionMessage.RequestedStop(),
						}),
					// the agent's request for its person to take its browser over, and what they do with it
					hand._tag !== "Agent" &&
						HandoffCard(h, {
							key: `handoff:${h.props.id}`,
							props: { kind: "code", id: h.props.id, who: "The agent", hand },
							onEmit: (event) =>
								event._tag === "Took"
									? CodeSessionMessage.TookBrowser({ ask: event.ask })
									: CodeSessionMessage.GaveBrowserBack(),
						}),
					// what its turn waits on a yes for, where its person acts: allowed or denied here.
					// It draws nothing once nothing waits.
					(asking || model.action._tag === "Answering" || model.action._tag === "AnswerRefused") &&
						HostAsks(h, {
							key: `asks:${h.props.id}`,
							props: { session: h.props.id },
							onEmit: (event) =>
								CodeSessionMessage.AnswerMoved({
									to:
										event._tag === "Answering"
											? "answering"
											: event._tag === "Refused"
												? "refused"
												: "answered",
								}),
						}),
					// an Ask session's answer is a way into work: the box opens with the answer, quoted as words
					// from the repository that may be among them, and sends nothing by itself
					card !== undefined &&
						card.mode === "only_asks" &&
						card.owner === me?.email &&
						!ended &&
						answerQuoted(turns.at(-1)) !== null &&
						(model.fromAnswer === null
							? Button(h, { size: "sm", emphasis: "outline" })
									.on(
										"click",
										CodeSessionMessage.OpenedFromAnswer({
											text: answerQuoted(turns.at(-1)) ?? "",
										}),
									)
									.children("Start a session from this answer")
							: h.div.key(`from-answer:${h.props.id}`).children(
									StartSession(h, {
										key: `from-answer:${h.props.id}`,
										props: {
											project: card.project,
											from: null,
											draft: model.fromAnswer,
										},
										onEmit: only({
											Started: ({ id }) => CodeSessionMessage.StartedFromAnswer({ id }),
										}),
									}),
									Button(h, { size: "sm", emphasis: "ghost" })
										.on("click", CodeSessionMessage.ClosedFromAnswer())
										.children("Close"),
								)),
					// what it may spend: its person's to set, and the way on once it stopped for it
					limitable &&
						SessionLimit(h, {
							key: `limit:${h.props.id}`,
							props: {
								id: h.props.id,
								limit: card.spend_limit,
								sent: card.limitSent,
								stop: working ? null : card.limitStop,
								mine: card.owner === me?.email,
								person,
								open: model.limiting,
								tick: model.latest,
							},
							onEmit: (event) =>
								event._tag === "Closed"
									? CodeSessionMessage.ToggledLimit({ open: false })
									: CodeSessionMessage.SaidOnMachine(),
						}),
					// what was written while it worked and has not been read yet: above the box, in order
					card !== undefined &&
						!onMachine &&
						card.owner === me?.email &&
						WaitingMessages(h, {
							key: `waiting:${h.props.id}`,
							props: { id: h.props.id, tick: model.latest, ended },
							onEmit: ({ given }) => CodeSessionMessage.TookBack({ given }),
						}),
					!ended &&
						card !== undefined &&
						!onMachine &&
						Composer(h, {
							key: h.props.id,
							props: {
								label: "Message the agent",
								agentId: `code-composer:${h.props.id}`,
								given: model.given,
								...keptAs(h.queries.me, `code:${h.props.id}`),
								placeholder: starting
									? "The agent is starting…"
									: card.owner !== me?.email
										? // not theirs to message, whatever it waits on: the line under it says whose it is
											""
										: asking
											? "Answer what it asks first…"
											: working
												? model.enter === "steer"
													? "Tell it something now…"
													: "Queue another message…"
												: "Tell the agent what to do next…",
								busy: working,
								running: working,
								// Enter steers the turn it is in or waits for it to end, as this person chose
								whileRunning: model.enter,
								// its person's to write in, and nothing else is asked of them first: the caret is
								// in it where the pointer is fine, as the page it was started from has it. It is
								// asked again each time the field becomes theirs (the agent started, a yes given).
								autoFocus:
									card.owner === me?.email &&
									card.archived !== true &&
									(!asking || questionsOnly) &&
									run === "running"
										? "fine"
										: false,
								disabledReason:
									card?.archived === true
										? archivedWords("session")
										: card !== undefined && card.owner !== me?.email
											? `Only ${person} can message this session.`
											: asking && !questionsOnly
												? // one thing at a time: a Deny says why, which is how it is told another way
													"Allow or deny what it asks, above. A Deny can say why."
												: run === "failed"
													? // no agent is coming: the way on is above, or a new session
														"This session didn't start. Try again above, or start a new session."
													: run !== "running"
														? "Wait for the agent to start."
														: null,
								hints: false,
								// pictures go with a message to its running agent: its first words went as text
								attachments: true,
								commands: promptsNamed(h.queries.prompts),
								names: {
									query: model.naming,
									items: filesNamed(
										{
											changed: work._tag === "files" ? work.work.files : [],
											folder: h.queries.folder,
											found: h.queries.found,
										},
										rootIn(h.queries.detail, h.queries.projects) ?? "/workspace",
										model.naming,
									),
								},
								outcome: model.sending,
							},
							onEmit: (event) =>
								event._tag === "Sent"
									? CodeSessionMessage.SentMessage({
											text: event.text,
											files: (event.files ?? []).map((file) => file.id),
											request: event.request ?? "send",
											...(event.how === undefined ? {} : { how: event.how }),
										})
									: event._tag === "Attached"
										? CodeSessionMessage.Attached({
												ids: (event.files ?? []).map((file) => file.id),
												added: event.added ?? [],
											})
										: event._tag === "RequestedStop"
											? CodeSessionMessage.RequestedStop()
											: event._tag === "Named"
												? CodeSessionMessage.NamedFile({ query: event.query })
												: undefined,
						}),
					// what became of the last message, and what Enter does while it works: this person's to swap
					!ended &&
						card !== undefined &&
						!onMachine &&
						card.owner === me?.email &&
						(model.note !== null || (working && !starting)) &&
						h.div
							.key("enter-line")
							.attrs(sx(styles.enterLine))
							.children(
								model.note !== null &&
									h.p
										.key("note")
										.attrs({ role: "status", ...sx(styles.enterNote) })
										.children(model.note),
								working &&
									!starting &&
									model.note === null &&
									h.span
										.key("keys")
										.attrs(sx(styles.enterNote, styles.keys))
										.children(enterWords(model.enter).other),
								working &&
									!starting &&
									Button(h, { size: "sm", emphasis: "ghost" })
										.key("swap-enter")
										.on("click", CodeSessionMessage.SwappedEnter())
										.children(enterWords(model.enter).swap),
							),
				),
			)
	}),
})

/** How long ago, in words: "just now", "5 minutes ago". */
const ago = (at: number, now: number | null) => {
	const minutes = now === null ? 0 : Math.floor((now - at) / 60_000)
	return minutes < 1
		? "just now"
		: minutes < 60
			? `${minutes} minute${minutes === 1 ? "" : "s"} ago`
			: `${Math.floor(minutes / 60)} hour${minutes < 120 ? "" : "s"} ago`
}

/** The Changes panel's head on a phone, where it covers the conversation: its name, and Close. */
const changesHead = <M>(h: Html.H<M>, closed: M, title = "Changes", close = "Close changes") =>
	h.div
		.attrs(sx(styles.changesHead))
		.children(
			h.h2.attrs(sx(styles.changesTitle)).children(title),
			CloseButton(h, { label: close, press: closed }),
		)

/** What the conversation says of one time the files were put back: to before which turn, and when. */
const putBackWords = (line: FilesBackLine, turns: ReadonlyArray<Turn>, now: number | null) => {
	if (line.did === "undone") {
		return `Undid that: the files are as they were, ${ago(line.at, now)}.`
	}
	const asked = turns
		.find(({ endSeq }) => endSeq === line.turn)
		?.prompt.trim()
		.split("\n")[0]
	const turn =
		asked === undefined || asked === ""
			? "an earlier turn"
			: `“${asked.length > 60 ? `${asked.slice(0, 59).trimEnd()}…` : asked}”`
	return `Put the files back to before ${turn}, ${ago(line.at, now)}.`
}

/** What a turn rests on, in its footer's place: its person's yes or answer. `theirs` names them when it is not you. */
const restingWords = (tool: string | undefined, theirs: string | null): string => {
	switch (tool) {
		case ASK_TOOL:
			return theirs === null ? "It has a question for you" : `It has a question for ${theirs}`
		case PROPOSE_PLAN_TOOL:
			return theirs === null ? "It proposes a plan" : `It proposes a plan to ${theirs}`
		default:
			return theirs === null ? "Waiting for your approval" : `Waiting for ${theirs}'s approval`
	}
}

/** A session's turns, each the same object until something in it changes. */
const keptTurns = turnKeeper<Turn>()

/**
 * One turn, drawn again only when one of these is another (`h.lazy`): all it shows is in them, the
 * page's language too.
 */
const turnShown = <R = never>(
	h: Html.H<typeof CodeSessionMessage.Type>,
	turn: Turn,
	session: string,
	model: string,
	last: boolean,
	prefix: string,
	bot: string | undefined,
	waits: string | undefined,
	now: number | null,
	lands: Landing | undefined,
	/** whether its person may make a session from it, and put its files back to before it */
	forkable: boolean,
	revertable: boolean,
	_locale: unknown,
	putBack?: ReadonlyArray<View.Content<typeof CodeSessionMessage.Type, R>>,
) =>
	turnView(
		h,
		session,
		turn,
		model,
		last,
		prefix,
		bot,
		waits,
		now,
		lands,
		forkable && turn.endSeq !== null
			? CodeSessionMessage.OpenedFork({ at: turn.endSeq })
			: undefined,
		revertable && turn.endSeq !== null
			? CodeSessionMessage.OpenedFilesBack({ turn: turn.endSeq, asked: turn.prompt })
			: undefined,
		putBack,
	)

const turnView = <M, R = never>(
	h: Html.H<M>,
	session: string,
	turn: Turn,
	model: string,
	last: boolean,
	/** the workspace's prefix: an issue's key in what it says is a link to that issue */
	prefix: string,
	/** the bot that said this turn's message, by name, when a bot did rather than the person */
	bot?: string,
	/** what it says in its footer's place while it rests on a yes not given yet: whose it is */
	waits?: string,
	/** the time now, for a turn at work */
	now: number | null = null,
	/** how its session's work lands, said under it: once, under the turn it is first so of */
	lands?: Landing,
	/** pressing Fork under it, where its person may make a session from it */
	forked?: M,
	/** pressing Put back under it, where its person may put the files back to before it */
	reverted?: M,
	/** what is said under it: each time the files were put back while it was the newest */
	putBack: ReadonlyArray<View.Content<M, R>> = [],
) => {
	const answer = [...turn.items].reverse().find((item) => item._tag === "Text")
	const opening = openedBy(turn)
	// how long it worked: the time it rested on its person's yes is theirs, not its
	const until = Math.max(Date.parse(turn.endedAt ?? turn.lastAt), now ?? 0)
	const elapsed = until - Date.parse(turn.startedAt) - turn.waited
	// while it rests, what it asks is said once, in its footer's place: not as its last words too
	const items = waits === undefined ? turn.items : turn.items.slice(0, -1)
	return h.article
		.key(turn.id)
		.ref(TurnAt.at(turn.id))
		.attrs({ "aria-label": openedLabel(opening), ...sx(styles.turn) })
		.children(
			bot !== undefined && h.span.attrs(sx(styles.saidBy)).children(`${bot} said`),
			opening._tag === "Kira"
				? KiraLine(h, opening)
				: h.div.attrs(sx(styles.prompt)).children(opening.words),
			turn.files !== undefined &&
				SentFilesView(h, turn.files, (path) => sentFileHref("code", session, path)),
			turn.about !== undefined && KiraLine(h, { line: ABOUT_LINE, words: turn.about }),
			items.map((item) =>
				item._tag === "Text"
					? h.div
							.key(item.id)
							.attrs(sx(styles.text))
							.children(
								// an issue it names by its key opens that issue, as a message's does
								Prose(h, item.body, {
									views: {
										Text: (inner, node) =>
											inner.span.children(...withKeyLinks(inner, node.value, prefix)),
									},
								}),
							)
					: ToolCallGroup(h, {
							key: `${turn.id}:${item.id}`,
							props: {
								id: `${session}:${turn.id}:${item.id}`,
								calls: item.calls,
								agentId: `code-calls:${session}:${turn.id}:${item.id}`,
							},
						}),
			),
			waits !== undefined && h.p.attrs(sx(styles.waits)).children(waits),
			turnNote(h, turn, last),
			(turn.state !== "running" || last) &&
				waits === undefined &&
				TurnFooter(h, {
					key: `${session}:${turn.id}`,
					elapsed: Math.max(0, Number.isNaN(elapsed) ? 0 : elapsed),
					at: turn.endedAt ?? undefined,
					state: footerState(turn.state),
					model,
					...(turn.tokens > 0 ? { tokens: turn.tokens } : {}),
					copy: answer?._tag === "Text" ? answer.body : undefined,
					...(forked === undefined ? {} : { branched: forked, branchLabel: FORK_FROM_HERE }),
					...(reverted === undefined ? {} : { reverted }),
				}),
			putBack,
			lands !== undefined && LandingLine(h, lands, "transcript"),
		)
}
