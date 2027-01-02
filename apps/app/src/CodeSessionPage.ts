import { lookingOf, lookingSource } from "./Looking.ts"
import { HeldFiles, filesFor, missingPicture, withoutSent } from "./MessageFiles.ts"
import { BranchReviewDialog } from "./BranchReviewDialog.ts"
import { baseWords, trustOf } from "@kira/board/SessionBase"
import { PicturesNotKept, SentFilesView, sentFileHref } from "./SentFiles.ts"
import type { AttachedItem, AttachedName } from "@kira/board/Attached"
import {
	ABOUT_LINE,
	AttachedLine,
	earlierWords,
	KiraLine,
	openedLabel,
	openedBy,
} from "./KiraSaid.ts"
import { keptDrawn } from "./Drawn.ts"
import { ConfirmDialog } from "./ui/uicontext/components/Dialog.ts"
import { CloseButton } from "./CloseButton.ts"
import { keptAs } from "./Drafts.ts"
import { AgentModeMenu, LeewayMenu, MoveLeeway, PickAgentMode } from "./SessionLeeway.ts"
import {
	AgentOptionsMenu,
	CompactSession,
	ModelMenu,
	modelsOfTurns,
	MoveModel,
	PickAgentOption,
	settingsUnder,
	settingWords,
} from "./SessionModel.ts"
import { settingsIn } from "@kira/board/SettingChanged"
import { FORM_TOOL } from "@kira/board/ServerForms"
import { enterWords, KeepEnter, ReadEnter, WhileRunning } from "./EnterKept.ts"
import { CodeHelperSessions } from "./CodeHelperSessions.ts"
import { CodeWaitingList, Given, WaitingMessages } from "./WaitingMessages.ts"
import { archivedWords } from "./ArchivedBanner.ts"
import { SessionRestore } from "./SessionRestore.ts"
import { costWhy, costWords } from "./CostWords.ts"
import { PlanResets } from "./PlanResets.ts"
import { SessionLimit } from "./SessionLimit.ts"
import { limitWords } from "./SpendWords.ts"
import { factLink, factLook, factWords } from "./HeaderFacts.ts"
import { badgeStyle } from "./ui/uicontext/components/Badge.ts"
import { touchArea } from "./ui/uicontext/components/touch.stylex.ts"
import {
	HOSTED_SLOTS,
	isAsleep,
	isLive,
	LeewayWhileGoing,
	leewayOf,
	runIn,
	isOver,
	standingIn,
	startFailedWords,
	whereRuns,
} from "@kira/board/CodeSessions"
import { workRoot } from "@kira/board/Projects"
import { doubtOf, MergeMethod, PullNow, STANDARD_MERGE } from "@kira/board/PullMerge"
import { Command, Component, Head, Router, UiSchema } from "effect/ui"
import type { View } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Effect, Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import type { CodeEvent } from "@kira/board/CodeFeed"
import { wordsOfAgent } from "@kira/board/CodeWaiting"
import {
	ASK_TOOL,
	browserUsed,
	handoffOf,
	planOf,
	planProgress,
	setupFailure,
	PROPOSE_PLAN_TOOL,
} from "@kira/board/CodeFeed"
import { fellBackWords } from "./FellBackWords.ts"
import { harnessLabel, modelLabel } from "./Code.ts"
import { OutsideMark, SESSION_OUTSIDE_TITLE } from "./Outside.ts"
import {
	CodeFeedOf,
	footerState,
	helpersAtWork,
	helpersWords,
	heardIn,
	isWorking,
	RetryCode,
	EndCode,
	ForkOffered,
	SessionModels,
	END_WORDS,
	endingWords,
	endAgentWords,
	firstWaiting,
	SessionNames,
	HostWork,
	CodeAsks,
	LookAtPull,
	MergePull,
	PushWork,
	RepoPush,
	saidBy,
	turnKeeper,
	turnsOf,
	workedFor,
} from "./CodeRun.ts"
import { refusalWords } from "./CodeClient.ts"
import type { Turn } from "./CodeRun.ts"
import { SendCode } from "./CodeSend.ts"
import { PreviewPick } from "./CodeSending.ts"
import {
	BotNames,
	Bots,
	CodeGet,
	EditCode,
	failureText,
	GetMe,
	Machines,
	nameOf,
	People,
	ProjectGet,
	CodeProjects,
	projectsOf,
	readFailed,
	refusedAs,
} from "./Kira.ts"
import { NotLoaded } from "./NotLoaded.ts"
import type { Failure } from "./kira/Client.ts"
import {
	codeChangesHref,
	codeHref,
	AppRoute,
	codeSessionHref,
	issueHref,
	projectHref,
} from "./routes.ts"
import { issueKey } from "./Issue.ts"
import { withKeyLinks } from "./KeyLinks.ts"
import { keyPrefixes, peopleOf, prefixShown } from "./kira/Selectors.ts"
import { RunsOnMachine, machineEndedWords } from "./RunsOnMachine.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { ShowSidebarButton } from "./ui/uicontext/components/AppShell.ts"
import { Button, ButtonLink } from "./ui/uicontext/components/Button.ts"
import { EmptyState } from "./ui/uicontext/components/EmptyState.ts"
import { Composer } from "./ui/uicontext/components/Composer.ts"
import { accepted, Outcome, pending, refused } from "./ui/uicontext/components/domain/Outcome.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { Menu } from "./ui/uicontext/components/Menu.ts"
import type { MenuEntry } from "./ui/uicontext/components/Menu.ts"
import { FollowLink } from "./ui/uicontext/components/app/FollowLink.ts"
import { ConversationViewport } from "./ui/uicontext/components/ConversationViewport.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { PromptRail, railOf } from "./PromptRail.ts"
import { QUOTABLE, QuoteSelection } from "./QuoteSelection.ts"
import { Prose } from "./ui/uicontext/components/Prose.ts"
import { nowOf, nowSource } from "./Now.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { AgentApproval } from "./AgentApproval.ts"
import { ToolCallGroup } from "./ui/uicontext/components/ToolCallGroup.ts"
import { spokenInSession } from "./bots/CallWords.ts"
import { ContextMeter } from "./ui/uicontext/components/ContextMeter.ts"
import { TurnFooter } from "./ui/uicontext/components/TurnFooter.ts"
import { changesOf, firstChangedIn } from "./CodeChanges.ts"
import { hostedWorkNote, WorkLines, workCount, workNote, workShown, workTotal } from "./CodeWork.ts"
import type { WorkShown } from "./CodeWork.ts"
import { WorkChanges } from "./CodeWorkChanges.ts"
import { FilesButton, FilesPanel, NOT_YOUR_MACHINE } from "./CodeFiles.ts"
import { FolderOf, FoundIn } from "./SavedFiles.ts"
import { fileQuery } from "@kira/board/MachineWords"
import { filesNamed, folderNamed, wordsNamed, localNames } from "./CodeNames.ts"
import { CopyButton } from "./ui/uicontext/components/CopyButton.ts"
import { agentCommands, promptsNamed, promptsOf } from "./CodePrompts.ts"
import { shellOf, ShellPanel } from "./CodeShell.ts"
import { PreviewEvents, PreviewPanel } from "./SessionPreview.ts"
import { BrowserPanel } from "./BrowserPanel.ts"
import { TerminalPanel } from "./TerminalPanel.ts"
import { RunButtons, RunEvents, RunPanel } from "./SessionRun.ts"
import { PlanList } from "./CodePlan.ts"
import { handOf, HandoffCard, LiveFrame } from "./BrowserPane.ts"
import { onNarrow, onTight } from "./Narrow.ts"
import { CodeSessionSeen } from "./CodeSessionSeen.ts"
import { AskForPullDialog } from "./PullForm.ts"
import { UPDATE_CONNECTOR } from "@kira/wire/ConnectorInstall"
import { PullWords } from "@kira/wire/Machine"
import {
	askForPull,
	LandingLine,
	landingOf,
	nextStep,
	pullsShown,
	pushableRepos,
	repoOfPull,
} from "./CodeLanding.ts"
import type { Landing } from "./CodeLanding.ts"
import { mergeDialog } from "./MergeDialog.ts"
import { isAboutMerge, lookedToMerge } from "./MergeStep.ts"
import { HostAsks } from "./HostAsks.ts"
import { AsksRoom } from "./AsksRoom.ts"
import { FilesBackDialog, FilesBackEvents, FilesBackSaid, filesBackUnder } from "./CodeFilesBack.ts"
import { SessionTurns } from "./CodeTurns.ts"
import { filesBackIn } from "@kira/board/FilesBack"
import type { FilesBackLine } from "@kira/board/FilesBack"
import { FORK_FROM_HERE, ForkDialog, ForkEvents } from "./CodeFork.ts"
import { firstAsked, carriedFrom, carryOnOf } from "./CodeCarryOn.ts"
import { FailedReply } from "./FailedReply.ts"
import { turnNote } from "./TurnNotes.ts"
import { PullComments } from "./PullComments.ts"
import { PullRequestChecks, pullStanding } from "./IssuePullRequests.ts"
import { ChangedFiles } from "./ui/uicontext/components/Diff.ts"
import { changeCount, sumChanges } from "./ui/uicontext/components/DiffStat.ts"
import { StartSession } from "./CodeStart.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { agentNameOf, endedAs, endedSentence, standingOf, wordsOf, worksIn } from "./CodeRows.ts"
import { color, corner, font, space } from "./ui/uicontext/components/tokens.stylex.ts"
import { plural } from "./Plural.ts"
import {
	Action,
	FEED_BROKEN,
	FEED_GONE,
	IDLE,
	STALLED_AFTER,
	LEFT_TO_HOST,
	TAKEN_BY_HOST,
	answerQuoted,
	feedPlan,
	isOnMachine,
	landingBy,
	PushedLink,
	pushableToPull,
	pushedLinks,
	pushedWords,
	pushesOf,
	retryOf,
	sessionOf,
	startOf,
	stateWord,
} from "./CodeSessionState.ts"
import { stillOpen } from "./StillOpen.ts"

// One Code session, wherever it runs, in one frame: its title and how it stands above, what
// happened in it in the middle, and what its person can do next below. On the agents' host the
// middle is each message you sent and what the agent did with it, live, with a composer under
// it. On a person's machine the middle is its agent's chat, read from its feed as a hosted one's is.

/** What a session that ran in a terminal says: kira no longer shows terminals, what it did is in Changes. */
/** Said once, at the top of a session on a machine, whose agent is started with none of kira's tools. */
const NO_KIRA_TOOLS = "This session can read what you paste, but can't change kira."

/**
 * What kira read for a session's first words that its agent was never sent: on a machine whose
 * connector is from before it could carry it, the first message comes back from the machine
 * without it. Said, so a missing attachment is not taken for one the agent had.
 */
const notSent = (
	card:
		| { readonly sentWith?: { readonly attached?: ReadonlyArray<AttachedItem> } | null }
		| undefined,
	onAgent: boolean,
	first: Turn,
): { readonly notAttached?: ReadonlyArray<AttachedName> } => {
	const read = card?.sentWith?.attached ?? []
	return onAgent && read.length > 0 && first.attached === undefined
		? { notAttached: read.map(({ name, title }) => ({ name, title })) }
		: {}
}

const LEGACY_WORDS = (machine: string): string =>
	`This session ran in a terminal, which kira no longer shows. What it changed is in its folder on ${machine}, and in Changes.`

const spin = stylex.keyframes({ to: { transform: "rotate(360deg)" } })

/** A turn of the conversation: the Shell panel brings it into view. */
const TurnAt = Html.ref("CodeSession.turn", "article")
const AskAt = Html.ref("CodeSession.ask", "div")

/** The shell is narrow, below AppShell's NARROW (640px), as on a phone. */
const NARROW_SHELL = "@container shell (max-width: 639px)"

/** In the place of how its agent works, where its machine's connector is from before it could say. */
export const OLDER_CONNECTOR = (machine: string) =>
	`To choose how it works, update the connector on ${machine}. ${UPDATE_CONNECTOR}`

/** The chip of a session that stops to ask its person, and what it says in full. */
export const ASKS_CHIP = "Asks first"
const ASKS_TITLE =
	"It stops to ask its person before each command it runs and each file it writes, edits or deletes."

const styles = stylex.create({
	olderConnector: { fontSize: font.sm, color: color.muted },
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
		// two lines: the title with what may be done at its end, then the facts and the panels' buttons
		flexWrap: "wrap",
		columnGap: space.md,
		minHeight: 44,
		paddingBlockEnd: space.sm,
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
		// it takes its line's room, up to what may be done
		flexGrow: 1,
		// its width comes from what is left, never from its words: a long title leaves the next step its own line
		flexBasis: { default: "auto", [NARROW_SHELL]: 0 },
		// its line is as tall as the header's one line, its words in the middle of it, whatever stands under it
		lineHeight: { default: null, [NARROW_SHELL]: "43px" },
	},
	titleLine: {
		display: "flex",
		// the next step, when it is there, goes to a line under the title
		flexWrap: { default: "nowrap", [NARROW_SHELL]: "wrap" },
		// in line with the sidebar's heading, as every page's title is
		minHeight: 43,
		alignItems: "center",
		columnGap: space.md,
		flexBasis: "100%",
		minWidth: 0,
	},
	factsLine: {
		display: { default: "flex", [NARROW_SHELL]: "grid" },
		flexWrap: "wrap",
		alignItems: "center",
		columnGap: space.sm,
		// where a finger is the pointer, wrapped rows are 22px apart: the 11px of tap each link's
		// touch area reaches above and below it, so no row's links take another's taps
		rowGap: { default: space.xs, "@media (pointer: coarse)": 22 },
		maxWidth: { default: "100%", [NARROW_SHELL]: "none" },
		minWidth: 0,
		// on a phone one row that scrolls sideways, to both edges of the screen: wrapped, the facts
		// took half of what the conversation has. It is as tall as the links' touch areas, which it clips
		gridAutoFlow: "column",
		gridAutoColumns: "max-content",
		overflowX: { default: null, [NARROW_SHELL]: "auto" },
		scrollbarWidth: "none",
		flexBasis: { default: "auto", [NARROW_SHELL]: "100%" },
		flexGrow: { default: 0, [NARROW_SHELL]: 1 },
		marginInline: { default: 0, [NARROW_SHELL]: `calc(${space.lg} * -1)` },
		paddingInline: { default: 0, [NARROW_SHELL]: space.lg },
		paddingBlock: { default: 0, [NARROW_SHELL]: 11 },
	},
	// on a phone the panels' buttons start a line of their own under the facts
	// (their text, not their edge, lines up with the facts above: the button's own padding is let out)
	// one row that scrolls sideways to both edges of the screen, as the facts do: wrapped, a second row
	// of them took its height from the conversation
	panels: {
		display: { default: "contents", [NARROW_SHELL]: "grid" },
		gridAutoFlow: "column",
		gridAutoColumns: "max-content",
		justifyContent: "start",
		alignItems: "center",
		columnGap: space.sm,
		flexBasis: "100%",
		flexGrow: { default: 0, [NARROW_SHELL]: 1 },
		minWidth: 0,
		overflowX: { default: null, [NARROW_SHELL]: "auto" },
		scrollbarWidth: "none",
		marginInline: { default: 0, [NARROW_SHELL]: `calc(${space.lg} * -1)` },
		paddingInline: { default: 0, [NARROW_SHELL]: `calc(${space.lg} - ${space.md})` },
		// room for a focused button's ring, which the scrolling row would cut
		paddingBlock: { default: 0, [NARROW_SHELL]: 3 },
	},
	// the next step: beside the title on a wide screen; on a phone, a line of its own, so the title's
	// line keeps its room
	landing: {
		display: { default: "contents", [NARROW_SHELL]: "flex" },
		alignItems: "center",
		flexBasis: "100%",
		minWidth: 0,
		// after the menu, which stays at the title's end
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
	end: { flexShrink: 0 },
	// the one chip that may be long (a repository and a branch): it gives way before the title does
	where: { flexShrink: 1, minWidth: 0, maxWidth: 240 },
	// another session's title, on a chip: it is cut well before this one's own is
	otherSession: {
		flexShrink: 4,
		minWidth: 0,
		maxWidth: 240,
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
		// Quote lies over it
		position: "relative",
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
	savedReply: { whiteSpace: "pre-wrap", overflowWrap: "anywhere", lineHeight: 1.6 },
	// thinking is one quiet line that folds: it is never what the turn says
	thinking: {
		fontSize: font.sm,
		color: color.muted,
		minWidth: 0,
		whiteSpace: "pre-wrap",
		overflowWrap: "anywhere",
	},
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
	// the banner over an agent session's conversation while its machine is away
	offline: { margin: 0, paddingInline: space.xl, paddingBlockStart: space.md },
	// what a session that ran in a terminal says: in the transcript's own column and text size
	legacy: {
		margin: 0,
		maxInlineSize: 760,
		marginInline: "auto",
		inlineSize: "100%",
		paddingInline: space.xl,
		paddingBlock: space.xxl,
		boxSizing: "border-box",
		fontSize: font.base,
		color: color.muted,
	},
})

const CodeSessionMessage = UiSchema.TaggedEnum({
	/** a message to an agent on a machine was taken */
	SaidOnMachine: {},
	/** a waiting message was taken back: its words go back in the box */
	TookBack: { given: Given },
	/** words of a reply, as quoted: for the box, after what is written */
	Quoted: { text: Schema.String },
	/** an element was picked in the app it runs: a file for the box, to read and send or take off */
	PickedElement: { tag: Schema.String, text: Schema.String },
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
		/** the composer's name for the message, the same when it is sent again */
		said: Schema.optional(Schema.String),
		/** while its agent works: steering the turn it is in, or waiting for it to end */
		how: Schema.optional(WhileRunning),
	},
	/** the person chose the other of steering and waiting for Enter */
	SwappedEnter: {},
	/** its owner picked how much it may do by itself */
	PickedLeeway: { to: LeewayWhileGoing },
	PickedMode: { mode: Schema.String },
	PickedModel: { model: Schema.String },
	PickedOption: { option: Schema.String, value: Schema.String },
	LeewayAnswered: { why: Schema.NullOr(Schema.String) },
	/** the conversation is to be made shorter, and how that went: null once it is */
	RequestedCompact: {},
	Compacted: { why: Schema.NullOr(Schema.String) },
	/** what Enter does, as this browser kept it, read as the page opens */
	ReadEnter: { enter: WhileRunning },
	/** the letters after an "@" being typed in the composer; null once none are */
	NamedFile: { query: Schema.NullOr(Schema.String) },
	/** the pictures picked in the composer changed: `ids` is the list now, `added` the new ones */
	Attached: {
		ids: Schema.Array(Schema.String),
		added: HeldFiles,
	},
	/** a message from the composer was taken, or was not and why */
	MessageSent: {
		released: Schema.Array(Schema.String),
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
	/** the panel of its project's run script was opened or closed; started, it opens */
	ToggledRun: {},
	ToggledPreview: {},
	ToggledTerminal: {},
	StartedRun: {},
	/** a press of Run or Stop did nothing, and why; null as the next is made */
	RunRefused: { why: Schema.NullOr(Schema.String) },
	/** lines the run wrote, or picked in a terminal, for the box, after what is written */
	AddedLines: { text: Schema.String },
	/** an Ask session's answer is to start a session from: the box opens with it, for its person to change */
	OpenedFromAnswer: { text: Schema.String },
	ClosedFromAnswer: {},
	/** the session started from that answer: its page opens */
	StartedFromAnswer: { id: Schema.String },
	/** Fork was pressed under a turn, by where in the session's events that turn ended; or Edit under the one
	 * after it, with the message to change */
	OpenedFork: { at: Schema.Int, edits: Schema.NullOr(Schema.String) },
	ClosedFork: {},
	/** a row of a phone's menu that goes to another page */
	Followed: { href: Schema.String },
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
	/** what an agent on a machine asks is brought into view: it is the last thing in its turn */
	/** `ask`: the first yes that waits in the turn, null when it waits on something else */
	ShowedAsk: { turn: Schema.String, ask: Schema.NullOr(Schema.String) },
	/** the window turned as narrow as the phone layout, or wide again */
	ChangedWidth: { narrow: Schema.Boolean },
	ChangedRoom: { tight: Schema.Boolean },
	/** Its person says they have looked it over, or takes that back. */
	ClickedReviewed: { to: Schema.Boolean },
	CodeReviewed: { error: Schema.NullOr(Schema.String) },
	ClickedMerge: { pull: Schema.String },
	/** the pull request as the code host says it stands now, or why it can't be said */
	LookedToMerge: { now: Schema.NullOr(PullNow), reason: Schema.String },
	/** its owner has its machine push, into new pull requests or onto the one it started from */
	ClickedPush: { pushes: Schema.Array(RepoPush), as: Schema.UndefinedOr(PullWords) },
	/** what its machine did, or why not */
	LandedOnMachine: {
		does: Schema.Literals(["push", "merge"]),
		words: Schema.String,
		links: Schema.Array(PushedLink),
		pull: Schema.NullOr(Schema.String),
	},
	NotLandedOnMachine: { reason: Schema.String },
	CanceledMerge: {},
	ConfirmedMerge: { pull: Schema.String, method: MergeMethod, later: Schema.Boolean },
	ClickedArchive: {},
})

/** Words for the box, after what is written: a new name each time, so the same words are put in again. */
const givenAfter = (last: Given | null, text: string): Given => ({
	id: last?.id === "quote:one" ? "quote:other" : "quote:one",
	text,
	after: true,
})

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
	projects: ReadonlyArray<{ readonly id: string; readonly repo: string | null }>,
): string | undefined => {
	const card = sessionOf(detail)
	if (card === undefined || card.machine !== null) {
		return undefined
	}
	return workRoot(projects.find((project) => project.id === card.project)?.repo ?? null, card)
}

export const CodeSessionPage = Html.component({
	name: "CodeSession",
	// the pieces' words: kira's, from the shell
	reads: { looking: lookingSource, locale: localeSource, now: nowSource },
	props: Schema.Struct({ id: Schema.String, turn: Schema.optional(Schema.String) }),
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
				Schema.TaggedStruct("Fork", {
					at: Schema.Int,
					edits: Schema.NullOr(Schema.String),
				}),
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
		 * agent service saved, every command it ran, its plan, its project's run and the app that
		 * started, or its person's own terminals. None: the conversation alone.
		 */
		panel: Schema.Literals([
			"none",
			"changes",
			"files",
			"shell",
			"progress",
			"browser",
			"run",
			"preview",
			"terminal",
		]).pipe(Schema.withDecodingDefaultKey(Effect.succeed("none" as const))),
		/** the pull request its owner was last asked about merging */
		merging: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
		/**
		 * The ask of the agent's request to take its browser over that its person took, until they
		 * answered it: with what the feed says the agent asked, it is who has the browser.
		 */
		holding: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
		/** the panels cover the conversation: a command's jump closes the panel first */
		narrow: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
		/** too narrow for a button for each thing that may be done with it (onTight) */
		tight: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
		/** what Enter does while its agent works: kept by this browser; steering until chosen otherwise */
		enter: WhileRunning.pipe(Schema.withDecodingDefaultKey(Effect.succeed("steer" as const))),
		/** what the server said of the last message it took, besides taking it, until the next goes */
		note: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
		/** its conversation is being made shorter */
		compacting: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
		/** the file being named in the composer: the letters after its "@" */
		naming: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
		/** the words of the message last taken back, for the box to take in */
		given: Schema.NullOr(Given).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
		/** whether the field that sets what it may spend is open */
		limiting: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
		/** the pictures picked in the composer, by its ids for them, until the message goes */
		held: HeldFiles,
		/** the file last put in the box from the app it runs */
		handed: Schema.NullOr(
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
		handed: null,
	}),
	queries: {
		me: { query: GetMe, args: () => ({}) },
		detail: {
			query: CodeGet,
			args: ({ props }) => ({
				id: props.id,
				...(props.turn === undefined ? {} : { turn: props.turn }),
			}),
		},
		// what was said in it. An agent session that is not a terminal says a feed like a hosted
		// one; a terminal session's line is its terminal, and the feed waits for it
		feed: {
			query: CodeFeedOf,
			args: ({ props, queries }) => {
				const card = sessionOf(queries.detail)
				const plan = feedPlan(card)
				return card === undefined || whereRuns(card) === "terminal"
					? undefined
					: { id: props.id, read: plan === "gone" ? "none" : plan }
			},
			restore: false,
		},
		// what waits to go to its agent, as the list above the box reads it: only its person's
		waiting: {
			query: CodeWaitingList,
			args: ({ props, model, queries }) => {
				const card = sessionOf(queries.detail)
				const isTheirs =
					card !== undefined && card.owner === Option.getOrUndefined(stillOpen(queries.me))?.email
				return isTheirs && startOf(card.life, false) === "running" && whereRuns(card) !== "terminal"
					? { id: props.id, tick: model.latest }
					: undefined
			},
		},
		// whose bots said something to it: theirs, and everyone's connected ones
		bots: { query: Bots, args: () => ({}) },
		named: { query: BotNames, args: () => ({}) },
		// a session's project is one of Code's, which the list of projects for Issues leaves out
		projects: { query: CodeProjects, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		// what one on the agents' host changed in its workspace, by edit or command: read again each
		// time its feed sees it rest, as the host saves its workspace when a turn ends
		work: {
			query: HostWork,
			args: ({ props, queries }) =>
				Option.isSome(
					Option.filter(stillOpen(queries.detail), ({ session }) => session.machine === null),
				)
					? { id: props.id, rests: restsIn(heardIn(queries.feed).events) }
					: undefined,
		},
		// the turns its owner's machine keeps the files from before: under those they can be put back
		kept: {
			query: SessionTurns,
			args: ({ props, queries }) => {
				const card = sessionOf(queries.detail)
				const me = Option.getOrUndefined(stillOpen(queries.me))
				const online = Option.getOrElse(stillOpen(queries.machines), () => []).some(
					(each) => each.id === card?.machine && each.online,
				)
				return card !== undefined &&
					online &&
					card.owner === me?.email &&
					card.place?._tag === "Worktree" &&
					card.life._tag === "Terminal" &&
					!card.archived
					? {
							id: props.id,
							changed: card.updatedAt,
							working: standingIn(card.life) === "working",
						}
					: undefined
			},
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
		prompts: {
			query: ProjectGet,
			args: ({ queries }) => promptsOf(sessionOf(queries.detail)?.project),
		},
		tracked: {
			query: SessionNames,
			restore: false,
			args: ({ props, model, queries }) => {
				const card = sessionOf(queries.detail)
				if (
					!card ||
					card.id !== props.id ||
					whereRuns(card) !== "agent" ||
					card.machine === null ||
					card.place?._tag !== "Worktree" ||
					card.archived ||
					model.naming === null ||
					!fileQuery(model.naming)
				) {
					return undefined
				}
				const me = Option.getOrUndefined(stillOpen(queries.me))
				const online = Option.getOrElse(stillOpen(queries.machines), () => []).some(
					(each) => each.id === card.machine && each.online,
				)
				return card.owner === me?.email && online
					? { id: props.id, machine: card.machine, query: model.naming }
					: undefined
			},
		},
		// the saved files "@" names: the folder typed so far, and those that hold the words
		folder: {
			query: FolderOf,
			args: ({ props, model, queries }) =>
				folderNamed(props.id, rootIn(queries.detail, projectsOf(queries.projects)), model.naming),
		},
		found: {
			query: FoundIn,
			args: ({ props, model, queries }) =>
				wordsNamed(props.id, rootIn(queries.detail, projectsOf(queries.projects)), model.naming),
		},
		// the session a fork was made from, for its title; nothing for any other
		first: {
			query: CodeGet,
			args: ({ queries }) => {
				const forked = sessionOf(queries.detail)?.forked ?? null
				return forked === null ? undefined : { id: forked.session }
			},
		},
		// the session that started it, for its title; nothing for any other
		starter: {
			query: CodeGet,
			args: ({ queries }) => {
				const id = sessionOf(queries.detail)?.startedBy ?? null
				return id === null ? undefined : { id }
			},
		},
		// whether its owner may fork it where it runs: asked for theirs alone, once it has a run
		forkable: {
			query: ForkOffered,
			args: ({ props, queries }) => {
				const card = sessionOf(queries.detail)
				const me = Option.getOrUndefined(stillOpen(queries.me))
				return card !== undefined &&
					card.machine === null &&
					runIn(card.life) !== null &&
					!card.archived &&
					card.owner === me?.email
					? { id: props.id }
					: undefined
			},
		},
		// what else it can run on: asked for theirs alone, while it can still take a turn
		models: {
			query: SessionModels,
			args: ({ props, queries }) => {
				const card = sessionOf(queries.detail)
				const me = Option.getOrUndefined(stillOpen(queries.me))
				return card !== undefined &&
					card.machine === null &&
					runIn(card.life) !== null &&
					card.life._tag !== "Ended" &&
					!card.archived &&
					!card.fromApp &&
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
					Option.filter(stillOpen(queries.detail), ({ session }) => session.machine !== null),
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
			merging: null,
			holding: null,
			narrow: false,
			tight: false,
			enter: "steer",
			note: null,
			compacting: false,
			naming: null,
			given: null,
			limiting: false,
			fromAnswer: null,
			dialog: null,
			held: [],
			handed: null,
		}).run(
			ReadEnter.make({}).pipe(Command.map((enter) => CodeSessionMessage.ReadEnter({ enter }))),
		),
	subscriptions: () => [
		onNarrow((narrow) => CodeSessionMessage.ChangedWidth({ narrow })),
		onTight((tight) => CodeSessionMessage.ChangedRoom({ tight })),
	],
	update: ($, message) =>
		CodeSessionMessage.match(message, {
			NamedFile: ({ query }) => $.evolve({ naming: query }),
			ReadEnter: ({ enter }) => $.evolve({ enter }),
			PickedLeeway: ({ to }) =>
				$.evolve({ note: null }).run(
					MoveLeeway.make({ id: $.props.id, to }).pipe(
						Command.match({
							onSuccess: () => CodeSessionMessage.LeewayAnswered({ why: null }),
							onFailure: (why: string) => CodeSessionMessage.LeewayAnswered({ why }),
						}),
					),
				),
			PickedMode: ({ mode }) =>
				$.evolve({ note: null }).run(
					PickAgentMode.make({ id: $.props.id, mode }).pipe(
						Command.match({
							onSuccess: () => CodeSessionMessage.LeewayAnswered({ why: null }),
							onFailure: (why: string) => CodeSessionMessage.LeewayAnswered({ why }),
						}),
					),
				),
			PickedModel: ({ model }) =>
				$.evolve({ note: null }).run(
					MoveModel.make({ id: $.props.id, model }).pipe(
						Command.match({
							onSuccess: () => CodeSessionMessage.LeewayAnswered({ why: null }),
							onFailure: (why: string) => CodeSessionMessage.LeewayAnswered({ why }),
						}),
					),
				),
			PickedOption: ({ option, value }) =>
				$.evolve({ note: null }).run(
					PickAgentOption.make({ id: $.props.id, option, value }).pipe(
						Command.match({
							onSuccess: () => CodeSessionMessage.LeewayAnswered({ why: null }),
							onFailure: (why: string) => CodeSessionMessage.LeewayAnswered({ why }),
						}),
					),
				),
			LeewayAnswered: ({ why }) => $.evolve({ note: why }),
			RequestedCompact: () =>
				$.evolve({ note: null, compacting: true }).run(
					CompactSession.make({ id: $.props.id }).pipe(
						Command.match({
							onSuccess: () => CodeSessionMessage.Compacted({ why: null }),
							onFailure: (why: string) => CodeSessionMessage.Compacted({ why }),
						}),
					),
				),
			Compacted: ({ why }) => $.evolve({ note: why, compacting: false }),
			SwappedEnter: () => {
				const enter = $.model.enter === "steer" ? "queue" : "steer"
				return $.evolve({ enter }).run(KeepEnter.make({ enter }).pipe(Command.asNoop))
			},
			// what waits is read again: it may wait now
			TookBack: ({ given }) => $.evolve({ given }),
			Quoted: ({ text }) => $.evolve({ given: givenAfter($.model.given, text) }),
			ToggledLimit: ({ open }) => $.evolve({ limiting: open }),
			SaidOnMachine: () => $.evolve({ latest: (sends) => String(Number(sends || "0") + 1) }),
			SentMessage: ({ text, files, request, said, how }) => {
				const pictures = filesFor($.model.held, files)
				if (pictures === null) {
					return $.evolve({ sending: refused(request, missingPicture) })
				}
				// a new value for each send: the transcript scrolls to the newest when it changes
				return $.evolve({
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
						files: pictures,
						...(isOnMachine($.queries.detail) && pictures.length > 0 ? { local: true } : {}),
						...(how === undefined ? {} : { how }),
						...(said === undefined ? {} : { said, again: !isOnMachine($.queries.detail) }),
					}).pipe(
						Command.match({
							onSuccess: (note) =>
								CodeSessionMessage.MessageSent({ request, error: null, note, released: files }),
							onFailure: (error: string) =>
								CodeSessionMessage.MessageSent({ request, error, released: [] }),
						}),
					),
				)
			},
			// taken: the composer lets its words and pictures go. Not taken: it puts them back, with why
			MessageSent: ({ request, error, note, released }) =>
				$.evolve({
					note: error === null ? (note ?? null) : null,
					sending: error === null ? accepted(request) : refused(request, error),
					held: withoutSent($.model.held, released),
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
						from: Option.getOrUndefined(stillOpen($.queries.detail))?.session.updatedAt ?? 0,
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
			ClickedPush: ({ pushes, as }) =>
				$.evolve({ error: null, action: { _tag: "Landing", does: "push" } }).run(
					PushWork.make({ id: $.props.id, pushes, as }).pipe(
						Command.match({
							onSuccess: (work) =>
								work.failed === null
									? CodeSessionMessage.LandedOnMachine({
											does: "push",
											words: pushedWords(work),
											links: pushedLinks(work),
											pull: null,
										})
									: CodeSessionMessage.NotLandedOnMachine({
											reason: `${pushedWords(work)} ${work.failed}`,
										}),
							onFailure: (reason: string) => CodeSessionMessage.NotLandedOnMachine({ reason }),
						}),
					),
				),
			LandedOnMachine: ({ does, words, links, pull }) =>
				$.evolve({ action: { _tag: "Landed", does, words, links, pull } }),
			NotLandedOnMachine: ({ reason }) => $.evolve({ error: reason, action: IDLE }),
			ClickedMerge: ({ pull }) =>
				$.evolve({ error: null, merging: pull, action: { _tag: "LookingToMerge" } }).run(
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
				return $.evolve({ action: lookedToMerge(now, reason) })
			},
			CanceledMerge: () => (isAboutMerge($.model.action) ? $.evolve({ action: IDLE }) : $.model),
			ConfirmedMerge: ({ pull, method, later }) => {
				const { action } = $.model
				if (action._tag !== "ConfirmingMerge") {
					return $.model
				}
				const doubt = doubtOf(action.now)
				if (doubt !== null && !action.again && !later) {
					return $.evolve({ action: { ...action, again: true } })
				}
				const merging = MergePull.make({
					id: $.props.id,
					pull,
					head: action.now.head,
					into: action.now.into,
					method,
					...(later ? { anyway: null, later } : { anyway: doubt }),
				})
				return isOnMachine($.queries.detail)
					? $.evolve({ error: null, action: { _tag: "Landing", does: "merge" } }).run(
							merging.pipe(
								Command.match({
									onSuccess: () =>
										CodeSessionMessage.LandedOnMachine({
											does: "merge",
											words: later ? LEFT_TO_HOST : TAKEN_BY_HOST,
											links: [],
											pull,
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
			ToggledRun: () => $.evolve({ panel: (now) => (now === "run" ? "none" : "run") }),
			ToggledPreview: () => $.evolve({ panel: (now) => (now === "preview" ? "none" : "preview") }),
			ToggledTerminal: () =>
				$.evolve({ panel: (now) => (now === "terminal" ? "none" : "terminal") }),
			// one who watches the app sees it come back; the log says why where it does not
			StartedRun: () => $.evolve({ panel: (now) => (now === "preview" ? now : "run") }),
			RunRefused: ({ why }) => $.evolve({ error: why }),
			// over the conversation on a phone, the panel goes so the message can be written
			AddedLines: ({ text }) =>
				$.evolve({
					given: givenAfter($.model.given, text),
					...($.model.narrow ? { panel: "none" as const } : {}),
				}),
			PickedElement: ({ tag, text }) =>
				$.evolve({
					handed: (last) => ({
						id: last?.id === "pick:one" ? "pick:other" : "pick:one",
						file: new PreviewPick(tag, text),
					}),
					...($.model.narrow ? { panel: "none" as const } : {}),
				}),
			OpenedFromAnswer: ({ text }) => $.evolve({ fromAnswer: text }),
			ClosedFromAnswer: () => $.evolve({ fromAnswer: null }),
			StartedFromAnswer: ({ id }) =>
				$.run(Router.push(AppRoute, AppRoute.CodeSession({ params: { id } })).pipe(Command.asNoop)),
			OpenedFork: ({ at, edits }) => $.evolve({ dialog: { _tag: "Fork", at, edits } }),
			Followed: ({ href }) => $.run(FollowLink.make({ href }).pipe(Command.asNoop)),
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
			ChangedRoom: ({ tight }) => $.evolve({ tight }),
			// over the conversation on a phone, the panel goes so the turn can be read
			ShowedTurn: ({ turn }) =>
				($.model.narrow ? $.evolve({ panel: "none" }) : $.set($.model)).run(
					HtmlCommand.scrollIntoView(TurnAt.at(turn), () => Component.noop, { block: "start" }),
				),
			// the keyboard goes there too: on the card, so its answers are the next stops, and no key
			// pressed again answers it
			ShowedAsk: ({ turn, ask }) =>
				($.model.narrow ? $.evolve({ panel: "none" }) : $.set($.model)).run(
					...(ask === null
						? [HtmlCommand.scrollIntoView(TurnAt.at(turn), () => Component.noop, { block: "end" })]
						: [
								HtmlCommand.focus(AskAt.at(ask), () => Component.noop),
								HtmlCommand.scrollIntoView(AskAt.at(ask), () => Component.noop, {
									block: "start",
								}),
							]),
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
		const looking = lookingOf(h)
		// who may steer and put away what they started: a viewer reads their own as anyone else's
		const me = looking ? undefined : Option.getOrUndefined(stillOpen(h.queries.me))
		const card = sessionOf(h.queries.detail)
		// the issue it works on, as it stands
		const detail = Option.getOrUndefined(stillOpen(h.queries.detail))
		const worksOn = detail?.issue ?? null
		// whether its owner can carry it on, and the session it carries on itself
		const carryOn =
			card === undefined
				? ({ _tag: "None" } as const)
				: carryOnOf({ session: card, me: me?.email, wentOnIn: detail?.wentOnIn ?? null })
		const earlier = detail?.wentOnFrom ?? carriedFrom(card?.prompt ?? null)
		const later = detail?.wentOnIn ?? null
		const startedBy = `Started by ${sessionOf(h.queries.starter)?.title ?? "another session"}`
		const forkedFrom = `Forked from ${sessionOf(h.queries.first)?.title ?? "another session"}`
		// the newest pull request from its branch, in each repository, as the code host told of it
		const pulls = pullsShown(card, detail?.pullRequests ?? [])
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
		// where it runs: on the agents' host; as an agent on a machine, whose line is the
		// conversation, read from its feed as a hosted one's is; or (legacy) in a terminal there, as
		// sessions once did: kira no longer shows a terminal, so such a session is read only
		const runs = card === undefined ? "host" : whereRuns(card)
		const onMachine = runs !== "host"
		const onAgent = runs === "agent"
		const itsMachine = Option.getOrElse(stillOpen(h.queries.machines), () => []).find(
			(each) => each.id === card?.machine,
		)
		const machineUp = itsMachine?.online === true
		const machineName = itsMachine?.name ?? "its machine"
		// its owner stops and ends one on their machine once it has its terminal - or, for an
		// agent that is not in a terminal, once the machine has said it runs
		const steers =
			card !== undefined &&
			card.owner === me?.email &&
			!card.archived &&
			onAgent &&
			standingIn(card.life) !== null &&
			card.endAskedAt === null
		const projectsHere = projectsOf(h.queries.projects)
		const project =
			card?.project === null || card === undefined
				? undefined
				: projectsHere.find((p) => p.id === card.project)
		// with no repository its files are in the workspace itself: a path is said from its top
		const root = workRoot(project?.repo ?? null, card ?? {})
		const ended = card?.life._tag === "Ended" || card?.life._tag === "Closed"
		// an agent's machine is away: while the session is not over and its machine is not up, how
		// it last stood is not how it stands
		const machineAway = onAgent && !ended && card?.life._tag !== "NotStarted" && !machineUp
		// on its page a turn's yes is its person's to give: the card under the conversation
		const told = heardIn(h.queries.feed)
		const { events } = told
		const tools = new Map(events.map((event) => [event.id, event.tool]))
		const inWords = (turn: Turn): Turn => ({
			...turn,
			items: turn.items.map((item) =>
				item._tag === "Tools"
					? {
							...item,
							calls: item.calls.map((call) => spokenInSession(call, tools.get(call.id) ?? null)),
						}
					: item,
			),
		})
		const turns = keptTurns(
			events,
			turnsOf(events, told.preview, root, "a coding session", ended)
				.map(inWords)
				.map((turn, index) =>
					// the first turn is what it was asked, as the session keeps it: never found by cutting
					// the message the host was sent, which begins with the project's brief and may hold a
					// rule of the person's own. Without what kira told it of an
					// earlier session. A fork's first turn is the session's it was made from: as it was said
					index === 0 && turn.kira === undefined && (card?.forked ?? null) === null
						? {
								...turn,
								...firstAsked(card?.prompt ?? turn.prompt, turn.files),
								...notSent(card, onAgent, turn),
							}
						: turn,
				),
		)
		const history = Option.getOrElse(
			Option.map(stillOpen(h.queries.detail), (detail) => detail.history),
			() => [],
		)
		const said = saidBy(turns, history)
		const theirWords = earlierWords(turns.filter((turn) => !said.has(turn.id)))
		const waitingWords = Option.match(stillOpen(h.queries.waiting), {
			onNone: () => [],
			onSome: (list) => list.map((one) => one.text.trim()),
		})
		const unsent = history.filter((line) => line.field === "unsent")
		const keptFrom = new Set(
			Option.match(stillOpen(h.queries.kept), {
				onNone: () => [],
				onSome: (kept) => kept.turns.map(({ said }) => said),
			}),
		)
		const putBack = filesBackIn(history)
		const putBackUnder = filesBackUnder(turns, putBack)
		const lastPutBack = putBack.at(-1)
		const settings = settingsIn(history)
		const settingsBy = settingsUnder(turns, settings)
		const modelOf = modelsOfTurns(settings)
		const botNames = new Map(
			[
				...Option.getOrElse(stillOpen(h.queries.named), () => []),
				...Option.getOrElse(stillOpen(h.queries.bots), () => []),
			].map((bot) => [bot.id, bot.client]),
		)
		const forkable = !looking && Option.getOrElse(stillOpen(h.queries.forkable), () => false)
		// on a machine, from a turn whose files its machine still keeps as it left them: those before
		// the next one, or the files now
		const forksThere =
			!looking &&
			Option.match(stillOpen(h.queries.kept), {
				onNone: () => false,
				onSome: ({ forks }) => forks === true,
			})
		const forksAfter = (index: number): boolean => {
			const next = turns[index + 1]
			return forkable || (forksThere && (next === undefined || keptFrom.has(next.saidSeq)))
		}
		const retry = card === undefined ? "none" : retryOf(model.action, card)
		const run = card === undefined ? "running" : startOf(card.life, retry === "under way")
		const mergeMethod = project?.merge_method ?? STANDARD_MERGE
		const asksToMerge = pulls.find(({ id, state }) => id === model.merging && state === "open")
		/** How the checks stand on each of its pull requests. */
		const pullChecks = () =>
			pulls.map((pull) =>
				h.div.key(`checks:${pull.id}`).children(PullRequestChecks(h, pull, repoOfPull(card, pull))),
			)
		// what was written on its pull request, beside its checks
		const written = () =>
			PullComments(h, {
				key: `pull-comments:${h.props.id}`,
				props: {
					session: h.props.id,
					sends: card !== undefined && card.owner === me?.email && !ended && run === "running",
					on: null,
				},
			})
		const plan = feedPlan(card)
		// said only of a feed that is asked for again: one with nothing more to hear is not lost
		const lost = told.lost && (plan === "live" || plan === "whole") ? FEED_BROKEN : null
		// the board has a session that failed there as gone; one that finished is found so as it is read
		const gone = plan === "gone" || told.gone
		const hasTurn = turns.some((turn) => turn.id === h.props.turn)
		const savedTurn = gone && !hasTurn ? (detail?.savedTurn ?? []) : []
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
		const failedStart =
			run === "failed" && card?.life._tag === "NotStarted"
				? startFailedWords(
						card.life.why,
						{ tool: card.agentName ?? harnessLabel(card.harness), machine: machineName },
						card.startWords,
					)
				: null
		// Only the host can retry a start in place. A machine needs a new session.
		const retries =
			!onMachine &&
			turns.length === 0 &&
			card !== undefined &&
			!card.archived &&
			card.owner === me?.email &&
			card.prompt !== null &&
			!(card.life._tag === "NotStarted" && card.life.why === "asks")
		const helpers = helpersAtWork(turns)
		const working = onMachine
			? starting || (card !== undefined && !machineAway && standingIn(card.life) === "working")
			: isWorking(turns) || starting
		// what its person asked: the lines kira adds for one that carries a session on are in
		// its header, as the link to that session
		const { prompt, files: sentFirst } = firstAsked(
			card?.prompt ?? "",
			card?.sentWith?.files ?? undefined,
		)
		// until its first turn is heard: its person's words, or kira's when it was kira that asked
		const opening = openedBy({ prompt, kira: card?.sentWith?.kira })
		const label = card === undefined || card.model === null ? undefined : modelLabel(card.model)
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
			runs !== "terminal" &&
			!ended &&
			run === "running" &&
			(turns.length === 0 ? standingIn(card.life) === "waiting" : turns.at(-1)?.state === "asked")
		const lastTurn = turns.at(-1)
		const promptRail = railOf(
			turns.filter((turn) => !said.has(turn.id)),
			({ id }) => `turn-${id}`,
		)
		// only questions wait: a message sent instead skips them, so the composer stays its person's
		const waiting = Option.getOrElse(
			Option.map(stillOpen(h.queries.asks), (read) => read.asks),
			() => [],
		)
		const questionsOnly =
			waiting.length > 0 &&
			waiting.every(
				(each) =>
					each.form !== undefined || each.tool === ASK_TOOL || each.tool === PROPOSE_PLAN_TOOL,
			)
		const state =
			card === undefined
				? ""
				: asking
					? // the one thing to do is the card's: the header says whose it is to do
						wordsOf(card.owner === me?.email ? "needs_you" : "waits_on_them")
					: card.limitStop !== null && !working
						? wordsOf(standingOf(card, card.owner !== me?.email))
						: stateWord(
								{
									life: card.life,
									endedWhy,
									waitsForSlot: queued,
									// a session that ran in a terminal is over, whatever its machine last said
									harness: card.harness,
									machine: card.machine,
									resumesAt: card.resumesAt,
								},
								card.owner !== me?.email,
								working,
								turns.length === 0,
								card.life._tag === "Idle" &&
									isAsleep("idle", card.updatedAt, now ?? card.updatedAt),
								now,
							)
		// where its work goes: the repository and its own branch, on the host
		const where = card === undefined ? [] : worksIn(card, project?.repo)
		// what its agent changed, folded from the feed: only once there is something
		const changes = changesOf(events, root)
		// on a machine there is no feed: its machine reads its worktree and says what changed
		// on the host, what the host saved of its workspace once a turn of it ended; until then, or
		// where the host can't say, what its feed shows its edit tool changed
		const hostWork = onMachine ? undefined : Option.getOrUndefined(stillOpen(h.queries.work))
		const work: WorkShown = onMachine
			? workShown(card?.place ?? null, detail?.work ?? null)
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
		const changesOffered =
			changed > 0 || pulls.length > 0 || work._tag === "unread" || hostUnread !== null
		const changesOpen = model.panel === "changes" && changesOffered
		// a session on the agents' host: the files its host saved of it, read beside the conversation
		const filesOpen = model.panel === "files" && card !== undefined
		const shellOpen = model.panel === "shell" && card !== undefined && !onMachine
		// what its agent set as its plan, read from the feed: shown for a session on the host
		const agentPlan = onMachine ? null : planOf(events)
		const setupFailed = onMachine ? null : setupFailure(events)
		const progressOpen = model.panel === "progress" && agentPlan !== null
		// its browser: used by the agent; its person's to watch and take over, and others see it is in use
		const mineToAnswer = card !== undefined && card.owner === me?.email
		const browserInUse = !onMachine && browserUsed(events)
		const browserOpen = model.panel === "browser" && browserInUse && mineToAnswer
		// on a machine: the one its person gave it, theirs alone to see, while its agent runs there
		const browserThere = steers && detail?.browser === true
		const browserThereOpen = model.panel === "browser" && browserThere
		// its project's run script runs on its person's machine, for them alone, once its agent has started
		const runsHere =
			mineToAnswer &&
			onAgent &&
			!card.archived &&
			(card.life._tag === "Terminal" || card.life._tag === "Closed")
		const runOpen = model.panel === "run" && runsHere
		// anyone may look at the app it started, where its person shares it: RunButtons says whether
		const looksHere = runsHere || (card !== undefined && onAgent && !mineToAnswer && !card.archived)
		const previewOpen = model.panel === "preview" && looksHere
		// its person's own shells in its folder, while its agent runs there
		const terminalOpen = model.panel === "terminal" && steers
		const hand = handOf(mineToAnswer && !onMachine ? handoffOf(events) : null, model.holding)
		// how its work lands, and its owner's one next step on the way to merged
		// a session that only answers has no branch to land: it never shows a landing line
		const landing =
			card === undefined ||
			card.mode === "only_asks" ||
			// its project not read (yet), or gone: nothing is said of a repository that is not known
			(card.project !== null && project === undefined)
				? ({ _tag: "NothingYet" } as const)
				: landingOf({
						session: card,
						project: project ?? null,
						changed,
						paths: (work._tag === "files" ? work.work.files : changes.files).map(
							({ path }) => path,
						),
						pulls: detail?.pullRequests ?? [],
					})
		/** what its machine is at for its owner, or did and this page doesn't show yet */
		const onItsMachine = landingBy(model.action)
		const toPull = pushableToPull(card)
		const { action } = model
		/** what its machine did, until the code host's own word of it is on the page */
		const landed =
			action._tag !== "Landed" ||
			(action.does === "push"
				? landing._tag !== "BranchOnly"
				: !pulls.some(({ id, state }) => id === action.pull && state === "open"))
				? null
				: action
		const repos = pushableRepos(card, pulls)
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
		// what it may do by itself: from its next turn, where its person moved it in this one
		const leeway = card === undefined ? null : (card.nextLeeway ?? leewayOf(card))
		// an agent on a machine has ways of its own, or none to choose
		const agentModes = detail?.agentOptions?.modes ?? null
		// a connector says what can be chosen before how its agent stands: one that stands without it can't
		const olderConnector =
			steers &&
			detail?.agentOptions === null &&
			card?.life._tag === "Terminal" &&
			card.life.standing !== null
		const context = detail?.context ?? null
		// one that only answers does so for good, and an app's channel starts its own
		const worksAs =
			limitable &&
			card.owner === me?.email &&
			!card.fromApp &&
			leeway !== null &&
			leeway !== "only_asks"
				? LeewayMenu(h, {
						value: leeway,
						offers: LeewayWhileGoing.literals,
						later: card.nextLeeway !== null && card.nextLeeway !== leewayOf(card),
						onPick: (to) => CodeSessionMessage.PickedLeeway({ to }),
					})
				: steers && !ended && agentModes !== null
					? AgentModeMenu(h, {
							modes: agentModes,
							away: !machineUp,
							onPick: (mode) => CodeSessionMessage.PickedMode({ mode }),
						})
					: olderConnector &&
						h.span.attrs(sx(styles.olderConnector)).children(OLDER_CONNECTOR(machineName))
		const meter =
			context !== null &&
			ContextMeter(h, {
				props: {
					...context,
					// an agent on a machine takes a command for it, where it has one
					...(limitable && card.owner === me?.email && !card.fromApp
						? { compact: model.compacting ? "compacting" : working ? "waits" : "ready" }
						: {}),
				},
				onEmit: () => CodeSessionMessage.RequestedCompact(),
			})
		const models = Option.getOrElse(stillOpen(h.queries.models), () => [])
		const agentOptions = detail?.agentOptions?.options ?? []
		const runsWith =
			limitable && card.owner === me?.email && !card.fromApp && models.length > 1
				? ModelMenu(h, {
						model: card.nextModel ?? card.model ?? models[0] ?? "",
						models,
						later: card.nextModel !== null,
						effort: card.effort,
						onPick: (picked) => CodeSessionMessage.PickedModel({ model: picked }),
					})
				: steers &&
					!ended &&
					AgentOptionsMenu(h, {
						options: agentOptions,
						away: !machineUp,
						onPick: (option, value) => CodeSessionMessage.PickedOption({ option, value }),
					})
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
		// once it is over, its owner can put it away from here at any time, not only as the last of the
		// next steps: archiving is undone with Restore, so it asks nothing
		const archives =
			card !== undefined &&
			card.owner === me?.email &&
			!card.archived &&
			!isLive(card.life) &&
			step._tag !== "Archive"
		// another agent, or another place, takes it from here: at any moment its agent rests
		const continues = carryOn._tag === "Offered" && !ended ? carryOn.href : null
		// its owner ends it for good: its run on the host, or its terminal on their machine
		const ends =
			card !== undefined &&
			((card.owner === me?.email && !card.archived && isLive(card.life)) || steers)
		const acts: ReadonlyArray<MenuEntry> = [
			...(archives ? [{ _tag: "Item" as const, value: "archive", label: "Archive session" }] : []),
			...(continues === null
				? []
				: [{ _tag: "Item" as const, value: continues, label: "Continue with…" }]),
			...(ends && step._tag !== "End"
				? [{ _tag: "Item" as const, value: "end", label: "End session", tone: "danger" as const }]
				: []),
		]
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
					(changesOpen ||
						filesOpen ||
						shellOpen ||
						progressOpen ||
						browserOpen ||
						browserThereOpen ||
						runOpen ||
						previewOpen ||
						terminalOpen) &&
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
									AskForPullDialog(h, {
										key: "ask-for-pull",
										onEmit: {
											Asked: ({ as }) =>
												CodeSessionMessage.AskedAgent({
													text: askForPull(step.branch, step.fixes, as, step.repos),
												}),
										},
									}),
								// its machine runs git and gh itself: said while it does, then gone
								// a session that started from a pull request of its own repository pushes onto
								// that one's branch: no second pull request is opened for what is open
								step._tag === "Push" &&
									landed?.does !== "push" &&
									BranchReviewDialog(h, {
										key: "publish",
										props: {
											session: h.props.id,
											...(repos === undefined ? {} : { repos }),
											publish: true,
											words: toPull === null || repos !== undefined,
											disabled: onItsMachine !== null,
											label:
												onItsMachine !== null
													? "Pushing…"
													: repos !== undefined
														? "Open pull requests"
														: toPull === null
															? "Open a pull request"
															: "Push to pull request #" + toPull.number,
										},
										onEmit: {
											Publish: ({ reviewed, as }) =>
												CodeSessionMessage.ClickedPush({
													pushes: pushesOf(reviewed, card, toPull !== null),
													as,
												}),
										},
									}),
								step._tag === "Checks" &&
									Button(h, { size: "sm", emphasis: "solid", style: styles.end })
										.on("click", CodeSessionMessage.AskedAgent({ text: step.text }))
										.children("Fix the checks"),
								step._tag === "Merge" &&
									landed?.does !== "merge" &&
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
						// short of room they are in one menu: side by side, they left no title
						!model.tight &&
							archives &&
							Button(h, { size: "sm", emphasis: "ghost", style: styles.end })
								.on("click", CodeSessionMessage.ClickedArchive())
								.children("Archive session"),
						!model.tight &&
							continues !== null &&
							ButtonLink(h, continues, {
								size: "sm",
								emphasis: "ghost",
								style: styles.end,
							}).children("Continue with…"),
						ends &&
							// once its work is merged, ending it is the next step
							(!model.tight || step._tag === "End") &&
							Button(h, {
								size: "sm",
								emphasis: step._tag === "End" ? "solid" : "ghost",
								// the heavier of the two acts, set apart from Archive by its colour
								tone: "danger",
								style: styles.end,
							})
								.on("click", CodeSessionMessage.ClickedEnd())
								.children("End session"),
						model.tight &&
							acts.length > 0 &&
							Menu(h, {
								key: "session-more",
								props: {
									label: "More about this session",
									iconOnly: true,
									emphasis: "ghost",
									size: "sm",
									align: "end",
									entries: acts,
								},
								onEmit: only({
									RequestedPick: ({ value }) =>
										value === "archive"
											? CodeSessionMessage.ClickedArchive()
											: value === "end"
												? CodeSessionMessage.ClickedEnd()
												: CodeSessionMessage.Followed({ href: value }),
								}),
							}),
					),
					h.div.attrs(sx(styles.factsLine)).children(
						// whose it is and how it stands, before anything else is said of it: what is looked for
						// first while it works and after. One that waits on the reader stands out
						card !== undefined &&
							h.span
								.attrs(
									sx(
										...(asking && mineToAnswer
											? badgeStyle({ tone: "warning", emphasis: "soft" })
											: factLook()),
									),
								)
								.children(FrameIcon(h, "person", 12), `${person}, ${state}`),
						pulls.map((pull) =>
							h.a
								.key(`pull:${pull.id}`)
								.attrs({
									href: pull.url,
									target: "_blank",
									rel: "noopener noreferrer",
									"aria-label": `Pull request #${pull.number}${repos === undefined ? "" : ` in ${pull.repo}`}, ${pullStanding(pull)}, on GitHub`,
									title: pull.title,
									"data-outside": "",
									...sx(...factLink()),
								})
								.children(
									FrameIcon(h, "branch", 12),
									h.span
										.attrs(sx(factWords))
										.children(
											`${repos === undefined ? "" : `${repoOfPull(card, pull)} `}#${pull.number} ${pullStanding(pull)}`,
										),
								),
						),
						project !== undefined &&
							h.a
								.attrs({ href: projectHref(project.id), ...sx(...factLink()) })
								.children(
									FrameIcon(h, "cube", 12),
									h.span.attrs(sx(factWords)).children(project.title),
								),
						where.map(({ repo, branch, href }) =>
							h.a
								.key(`where:${repo}`)
								.attrs({
									href,
									target: "_blank",
									rel: "noopener noreferrer",
									"aria-label": `${repo} · ${branch} on GitHub`,
									title: `${repo}, branch ${branch}`,
									...sx(...factLink(styles.where)),
								})
								.children(
									FrameIcon(h, "branch", 12),
									// its branch is named after the session's id, which says nothing to a person: on hover
									h.span.attrs(sx(styles.whereWords)).children(repo),
								),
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
						// it was told words from outside: what it did is read with that in mind
						detail !== undefined &&
							detail.outside.length > 0 &&
							OutsideMark(h, SESSION_OUTSIDE_TITLE),
						label !== undefined &&
							h.span
								.attrs(sx(...factLook(styles.model)))
								.children(
									FrameIcon(h, "bot", 12),
									card?.machine === null ? `Cloud · ${label}` : label,
								),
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
						// on a machine, where the host's model is said: that it is Local, what runs it and the
						// machine, in one chip; and where its work is, when its machine has said
						card !== undefined &&
							card.machine !== null &&
							RunsOnMachine(h, {
								key: "where",
								props: {
									machine: card.machine,
									what: onAgent ? agentNameOf(card) : harnessLabel(card.harness),
								},
							}),
						card !== undefined &&
							onMachine &&
							card.place !== null &&
							card.place._tag !== "Cleared" &&
							(() => {
								const { place } = card
								const folder = `${place.path} on ${machineName}`
								const branch = place._tag === "Worktree" ? place.branch : null
								return h.span
									.attrs({
										role: "note",
										"aria-label":
											branch === null
												? `Works in ${folder}`
												: `Works on branch ${branch} in ${folder}`,
										title: folder,
										...sx(...factLook(styles.where)),
									})
									.children(
										FrameIcon(h, "branch", 12),
										h.span
											.attrs(sx(styles.whereWords))
											.children(
												branch ?? place.path.split("/").filter(Boolean).at(-1) ?? place.path,
											),
										// a page can't open a folder on a machine: its path goes on the clipboard
										CopyButton(h, {
											key: "copy-folder",
											props: {
												value: place.path,
												label: "Copy the folder's path",
												iconOnly: true,
												// the chip has an edge already
												emphasis: "quiet",
											},
										}),
									)
							})(),
						card !== undefined &&
							onMachine &&
							card.place?._tag === "Worktree" &&
							card.place.fellBack !== undefined &&
							h.span
								.attrs({ role: "note", ...sx(...factLook()) })
								.children(fellBackWords(card.place.fellBack)),
						card !== undefined &&
							onMachine &&
							card.place?._tag === "Worktree" &&
							card.place.folders !== undefined &&
							h.span
								.attrs({
									role: "note",
									title: card.place.folders.join("\n"),
									...sx(...factLook()),
								})
								.children(
									card.place.folders.length === 1
										? `Only ${card.place.folders[0]} is checked out`
										: `Only ${card.place.folders.length} folders are checked out`,
								),
						// the other sessions it came from or went on in, after all that is of itself
						// the session that started it, which is told how it stands
						card !== undefined &&
							(card.startedBy ?? null) !== null &&
							h.a
								.attrs({
									href: codeSessionHref(card.startedBy ?? ""),
									title: startedBy,
									...sx(...factLink(styles.otherSession)),
								})
								.children(
									FrameIcon(h, "terminal", 12),
									h.span.attrs(sx(styles.whereWords)).children(startedBy),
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
						// the session it goes on from
						earlier !== null &&
							h.a
								.attrs({
									href: codeSessionHref(earlier.id),
									title: `Goes on from ${earlier.title}`,
									...sx(...factLink(styles.otherSession)),
								})
								.children(
									FrameIcon(h, "thread", 12),
									h.span.attrs(sx(styles.whereWords)).children(`Goes on from ${earlier.title}`),
								),
						// the one that went on from it
						later !== null &&
							h.a
								.key("later")
								.attrs({
									href: codeSessionHref(later.id),
									title: `Went on in ${later.title}`,
									...sx(...factLink(styles.otherSession)),
								})
								.children(
									FrameIcon(h, "thread", 12),
									h.span.attrs(sx(styles.whereWords)).children(`Went on in ${later.title}`),
								),
					),
					// what it opens beside it; on a phone, their own line, their words in line with the facts'
					card !== undefined &&
						h.div.attrs({ role: "group", "aria-label": "Panels", ...sx(styles.panels) }).children(
							// how far it is and what it changed, then the ways to look into it
							agentPlan !== null &&
								Button(h, { size: "sm", emphasis: "ghost" })
									.attrs({ "aria-pressed": progressOpen ? "true" : "false" })
									.on("click", CodeSessionMessage.ToggledProgress())
									.children(`Progress, ${planProgress(agentPlan).done} of ${agentPlan.length}`),
							changesOffered &&
								Button(h, { size: "sm", emphasis: "ghost" })
									.attrs({ "aria-pressed": changesOpen ? "true" : "false" })
									.on("click", CodeSessionMessage.ToggledChanges())
									.children(
										changed === 0
											? "Changes"
											: [`Changes, ${plural(changed, "file")}`, WorkLines(h, total)],
									),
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
							browserThere &&
								Button(h, { size: "sm", emphasis: "ghost" })
									.attrs({ "aria-pressed": browserThereOpen ? "true" : "false" })
									.on("click", CodeSessionMessage.ToggledBrowser())
									.children("Browser"),
							looksHere &&
								RunButtons(h, {
									key: `run:${h.props.id}`,
									props: {
										id: h.props.id,
										up: machineUp,
										over: ended,
										open: runOpen ? "log" : previewOpen ? "preview" : null,
									},
									onEmit: (event) =>
										RunEvents.match(event, {
											Started: () => CodeSessionMessage.StartedRun(),
											Toggled: () => CodeSessionMessage.ToggledRun(),
											ToggledPreview: () => CodeSessionMessage.ToggledPreview(),
											Refused: ({ why }) => CodeSessionMessage.RunRefused({ why }),
										}),
								}),
							steers &&
								Button(h, { size: "sm", emphasis: "ghost" })
									.attrs({ "aria-pressed": terminalOpen ? "true" : "false" })
									.on("click", CodeSessionMessage.ToggledTerminal())
									.children("Terminal"),
							card !== undefined &&
								!onMachine &&
								Button(h, { size: "sm", emphasis: "ghost" })
									.attrs({ "aria-pressed": shellOpen ? "true" : "false" })
									.on("click", CodeSessionMessage.ToggledShell())
									.children("Commands"),
							card !== undefined &&
								(onMachine
									? Button(h, { size: "sm", emphasis: "ghost" })
											.attrs({ "aria-pressed": filesOpen ? "true" : "false" })
											.on("click", CodeSessionMessage.ToggledFiles())
											.children("Files")
									: FilesButton(h, {
											key: "files-button",
											props: { open: filesOpen },
											onEmit: () => CodeSessionMessage.ToggledFiles(),
										})),
						),
				),
				ConfirmDialog(h, {
					key: "end-session",
					open: model.action._tag === "ConfirmingEnd",
					title: "End this session?",
					description: runs === "agent" ? endAgentWords(machineName, machineUp) : END_WORDS,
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
						key: `fork:${model.dialog.at}:${model.dialog.edits === null ? "" : "edit"}`,
						props: { session: h.props.id, at: model.dialog.at, edits: model.dialog.edits },
						onEmit: (event) =>
							ForkEvents.match(event, {
								Closed: () => CodeSessionMessage.ClosedFork(),
								Forked: ({ id }) => CodeSessionMessage.Forked({ id }),
							}),
					}),
				asksToMerge !== undefined &&
					isAboutMerge(model.action) &&
					mergeDialog(h, model.action, asksToMerge, mergeMethod, onMachine ? "machine" : "agent", {
						canceled: CodeSessionMessage.CanceledMerge(),
						confirmed: CodeSessionMessage.ConfirmedMerge({
							pull: asksToMerge.id,
							method: mergeMethod,
							later: false,
						}),
						later: CodeSessionMessage.ConfirmedMerge({
							pull: asksToMerge.id,
							method: mergeMethod,
							later: true,
						}),
					}),
				h.div.attrs(sx(styles.viewport)).children(
					// an archived session says so here, with Restore for its owner, on a machine or not
					SessionRestore(h, { key: `restore:${h.props.id}`, props: { id: h.props.id } }),
					// an agent's machine is away: said over its conversation, with what becomes of a message
					onAgent &&
						machineAway &&
						InlineNotice(h, {
							tone: "warning",
							style: styles.offline,
							text: starting
								? `${machineName} is offline. This session starts once it is back.`
								: `${machineName} is offline. The agent can't answer until it is back. A message you send now is kept here, for you to send once it is.`,
						}),
					runs === "terminal"
						? h.p
								.key("terminal")
								.attrs({ role: "status", ...sx(styles.legacy) })
								.children(LEGACY_WORDS(machineName))
						: ConversationViewport(h, {
								key: h.props.id,
								props: {
									label: "Conversation with the agent",
									...(hasTurn || savedTurn.length > 0 ? { openAt: `turn-${h.props.turn}` } : {}),
									...(model.latest === "" ? {} : { latest: model.latest }),
								},
								slots: {
									content: h.div.attrs(sx(styles.transcript)).children(
										// its agent has none of kira's tools: said once, over the conversation
										onAgent &&
											h.p.attrs({ role: "note", ...sx(styles.note) }).children(NO_KIRA_TOOLS),
										turns.length === 0 &&
											prompt !== "" &&
											!(savedTurn[0]?.by === "person" && savedTurn[0].text === prompt) &&
											h.article
												.attrs({
													"aria-label":
														opening._tag === "kira" ? openedLabel(opening) : "Your prompt",
													...sx(styles.turn),
												})
												.children(
													opening._tag === "kira"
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
												...(retries
													? {
															action: Button(h, { size: "sm" })
																.on("click", CodeSessionMessage.ClickedRetry())
																.children("Try again"),
														}
													: {}),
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
											!gone &&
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
											failedStart !== null &&
											InlineNotice(h, {
												tone: "danger",
												// a try that failed again says it was tried: the same words alone
												// would read as nothing having happened
												text:
													retry === "failed again"
														? `Tried again just now: ${failedStart}`
														: failedStart,
												...(retries
													? {
															action: Button(h, { size: "sm" })
																.on("click", CodeSessionMessage.ClickedRetry())
																.children("Try again"),
														}
													: {}),
											}),
										turns.length === 0 &&
											gone &&
											h.p.attrs({ role: "status", ...sx(styles.note) }).children(FEED_GONE),
										savedTurn.length > 0 &&
											h.article
												.attrs({
													id: `turn-${h.props.turn}`,
													"aria-label": "Saved messages",
													...sx(styles.turn),
												})
												.children(
													h.p.attrs(sx(styles.note)).children("Saved messages from this turn"),
													savedTurn.map((line, index) =>
														h.div
															.key(String(index))
															.attrs({
																role: "group",
																"aria-label": line.by === "person" ? "Prompt" : "Agent reply",
																...sx(line.by === "person" ? styles.prompt : styles.savedReply),
															})
															.children(line.text),
													),
												),
										turns.length === 0 &&
											!gone &&
											run === "running" &&
											(prompt === "" || lost !== null) &&
											h.p.attrs(sx(styles.note)).children(lost ?? "Loading the session…"),
										turns.map((turn, index) => {
											const bot = said.get(turn.id)
											const putBackHere = putBackUnder.get(turn.id)
											const settingsHere = settingsBy.get(turn.id)
											const ranOn = modelOf(turn, card?.model ?? null)
											return h.lazy(
												turnShown,
												turn,
												h.props.id,
												ranOn === null ? undefined : modelLabel(ranOn),
												index === turns.length - 1,
												keyPrefixes(h.queries.me),
												bot === undefined ? undefined : (botNames.get(bot) ?? "A bot"),
												// asking, it waits on its person: not stopped, nor over
												asking && index === turns.length - 1
													? restingWords(turn.restsOn, card.owner === me?.email ? null : person)
													: undefined,
												// a turn at work is timed to now: one long command says nothing for minutes
												turn.state === "running" ? now : null,
												turn.id === noBranchAfter && turn.state !== "running" ? landing : undefined,
												forksAfter(index),
												index > 0 && bot === undefined && forksAfter(index - 1)
													? (turns[index - 1]?.endSeq ?? null)
													: null,
												// the release whose forks remember is the one that puts files back
												(forkable && card?.life._tag !== "Ended") || keptFrom.has(turn.saidSeq),
												h.reads.locale,
												// whose yes an approval is, when it is not the reader's
												card?.owner === me?.email ? null : person,
												putBackHere === undefined && settingsHere === undefined
													? undefined
													: [
															...(putBackHere ?? []).map((line) =>
																FilesBackSaid(h, {
																	key: `files-back:${line.seq}`,
																	props: {
																		session: h.props.id,
																		words: putBackWords(line, turns, now),
																		undo:
																			card?.owner === me?.email &&
																			card !== undefined &&
																			!isOver(card.life) &&
																			line.seq === lastPutBack?.seq &&
																			line.did === "back" &&
																			line.was !== null &&
																			index === turns.length - 1,
																	},
																}),
															),
															...(settingsHere ?? []).map((line) =>
																h.p
																	.key(`setting:${line.seq}`)
																	.attrs({ role: "status", ...sx(styles.note) })
																	.children(settingWords(line.set)),
															),
														],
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
					promptRail.length > 0 &&
						PromptRail(h, {
							key: `prompts:${h.props.id}`,
							props: { prompts: promptRail },
							onEmit: ({ turn }) => CodeSessionMessage.ShowedTurn({ turn }),
						}),
					// only what they could send can be quoted into
					card !== undefined &&
						!ended &&
						runs !== "terminal" &&
						card.archived !== true &&
						card.owner === me?.email &&
						QuoteSelection(h, {
							key: `quote:${h.props.id}`,
							onEmit: ({ text }) => CodeSessionMessage.Quoted({ text }),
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
				browserThereOpen &&
					h.aside.attrs({ "aria-label": "Browser", ...sx(styles.changes) }).children(
						changesHead(h, CodeSessionMessage.ToggledBrowser(), "Browser", "Close browser"),
						BrowserPanel(h, {
							key: `browser-there:${h.props.id}`,
							props: { id: h.props.id, machine: machineName, up: machineUp },
						}),
					),
				previewOpen &&
					h.aside.attrs({ "aria-label": "Preview", ...sx(styles.changes) }).children(
						changesHead(h, CodeSessionMessage.ToggledPreview(), "Preview", "Close preview"),
						PreviewPanel(h, {
							key: `preview:${h.props.id}`,
							props: { id: h.props.id, machine: machineName, up: machineUp, writes: !ended },
							onEmit: (event) =>
								PreviewEvents.match(event, {
									Picked: ({ tag, text }) => CodeSessionMessage.PickedElement({ tag, text }),
								}),
						}),
					),
				terminalOpen &&
					h.aside.attrs({ "aria-label": "Terminal", ...sx(styles.changes) }).children(
						changesHead(h, CodeSessionMessage.ToggledTerminal(), "Terminal", "Close terminal"),
						TerminalPanel(h, {
							key: `terminal:${h.props.id}`,
							props: { id: h.props.id, machine: machineName, up: machineUp },
							onEmit: ({ text }) => CodeSessionMessage.AddedLines({ text }),
						}),
					),
				runOpen &&
					h.aside.attrs({ "aria-label": "Run", ...sx(styles.changes) }).children(
						changesHead(h, CodeSessionMessage.ToggledRun(), "Run", "Close run"),
						RunPanel(h, {
							key: `run-log:${h.props.id}`,
							props: { id: h.props.id, machine: machineName, up: machineUp, writes: !ended },
							onEmit: ({ text }) => CodeSessionMessage.AddedLines({ text }),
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
					h.aside.attrs({ "aria-label": "Commands", ...sx(styles.changes) }).children(
						changesHead(h, CodeSessionMessage.ToggledShell(), "Commands", "Close commands"),
						ShellPanel(h, {
							key: `shell:${h.props.id}`,
							props: { entries: shellOf(turns), unread: lost !== null },
							onEmit: ({ turn }) => CodeSessionMessage.ShowedTurn({ turn }),
						}),
					),
				filesOpen &&
					h.aside.attrs({ "aria-label": "Files", ...sx(styles.changes) }).children(
						changesHead(h, CodeSessionMessage.ToggledFiles(), "Files", "Close files"),
						onMachine && card.owner !== me?.email
							? h.p.attrs(sx(styles.note)).children(NOT_YOUR_MACHINE)
							: FilesPanel(h, {
									key: `files:${h.props.id}`,
									props: {
										kind: onMachine ? "machine" : "code",
										session: h.props.id,
										rests: restsIn(events),
										edits: onMachine && !ended,
									},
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
						!onMachine && pullChecks(),
						pulls.length > 0 && written(),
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
						pullChecks(),
						pulls.length > 0 && written(),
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
						landed?.does !== "push" &&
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
					landed !== null &&
						h.p.attrs({ role: "status", ...sx(styles.note) }).children(
							landed.words,
							landed.links.map(({ url, label }) =>
								h.span.key(url).children(
									" ",
									h.a
										.attrs({
											href: url,
											target: "_blank",
											rel: "noopener noreferrer",
											"data-outside": "",
										})
										.children(label),
								),
							),
						),
					// how its work lands: said once it rests or is over, never over an agent at work
					// once, too: the open Changes panel says it over the files, and one over on a machine
					// says it in its last line. No branch for its work is said in the conversation, once
					card !== undefined &&
						!working &&
						!changesOpen &&
						runs !== "terminal" &&
						!(onMachine && ended && landing._tag === "BranchOnly") &&
						landing._tag !== "NoRepository" &&
						LandingLine(h, landing, "dock"),
					// over for good: nothing more is said to it, and a new session is where to go on
					ended &&
						h.div
							.attrs({ role: "status", "aria-label": "Ended", ...sx(styles.endedLine) })
							.children(
								h.p.attrs(sx(styles.endedWords)).children(
									// a terminal's screen is its machine's: what it changed is in its folder there
									later?.here === true
										? "This session is over: a later one went on in its folder. What it said stays here. "
										: onMachine
											? machineEndedWords(card?.place ?? null, landing._tag === "BranchOnly")
											: `${endedSentence(endedWhy)} What it said and changed stays here. `,
									// its owner can go on from it: the same ask, told of this session
									carryOn._tag === "Offered" && [
										h.a
											.key("carry")
											.attrs({ href: carryOn.href, ...sx(styles.endedLink) })
											.children("Go on in a new session"),
										" · ",
									],
									!looking &&
										h.a
											.attrs({ href: codeHref(), ...sx(styles.endedLink) })
											.children("Start a new session"),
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
					// For an agent on a machine the ask is a card in its turn, with the agent's own ways.
					!onAgent &&
						(asking ||
							model.action._tag === "Answering" ||
							model.action._tag === "AnswerRefused") &&
						AsksRoom(h, {
							key: "asks-room",
							slots: {
								cards: [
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
								],
							},
						}),
					onAgent &&
						asking &&
						mineToAnswer &&
						lastTurn !== undefined &&
						h.div
							.key("asks-above")
							.attrs(sx(styles.enterLine))
							.children(
								h.span.attrs(sx(styles.enterNote)).children("It waits for your answer."),
								Button(h, { size: "sm", emphasis: "outline" })
									.on(
										"click",
										CodeSessionMessage.ShowedAsk({
											turn: lastTurn.id,
											ask: firstWaiting(lastTurn),
										}),
									)
									.children("Show what it asks"),
							),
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
					card?.life._tag === "Terminal" &&
						!ended &&
						!working &&
						PlanResets(h, {
							key: `plan:${h.props.id}`,
							props: {
								id: h.props.id,
								resets: lastTurn?.planResets ?? null,
								resumesAt: card.resumesAt,
								mine: card.owner === me?.email,
								machine: machineName,
							},
						}),
					helpers.length > 0 && h.p.attrs(sx(styles.waits)).children(helpersWords(helpers)),
					// only one on a machine starts others, and one that was started starts none
					card !== undefined &&
						onMachine &&
						(card.startedBy ?? null) === null &&
						CodeHelperSessions(h, {
							key: `started:${h.props.id}`,
							props: { lead: h.props.id, mine: card.owner === me?.email },
						}),
					// what was written while it worked and has not been read yet: above the box, in order
					// one still starting has nobody to write to yet
					card !== undefined &&
						run === "running" &&
						runs !== "terminal" &&
						card.owner === me?.email &&
						WaitingMessages(h, {
							key: `waiting:${h.props.id}`,
							props: {
								id: h.props.id,
								tick: model.latest,
								ended,
								...(machineAway ? { away: machineName } : {}),
							},
							onEmit: ({ given }) => CodeSessionMessage.TookBack({ given }),
						}),
					!ended &&
						card !== undefined &&
						runs !== "terminal" &&
						Composer(h, {
							key: h.props.id,
							props: {
								label: "Message the agent",
								agentId: `code-composer:${h.props.id}`,
								given: model.given,
								handed: model.handed,
								recall: theirWords,
								// what its person sent, and what waits: a computer's agent does not know a
								// message it is sent twice for one
								arrived: [...theirWords, ...waitingWords],
								dictation: true,
								...keptAs(h.queries.me, `code:${h.props.id}`),
								placeholder: starting
									? "The agent is starting…"
									: machineAway
										? `${machineName} is offline. Write a message to send when it is back…`
										: card.owner !== me?.email || run === "failed"
											? ""
											: asking
												? "Answer what it asks first…"
												: working
													? model.enter === "steer"
														? "Tell it something now…"
														: "Queue another message…"
													: "Tell the agent what to do next…",
								busy: working,
								// Stop is its person's
								running: working && card.owner === me?.email,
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
												? // one thing at a time: a Deny says why, which is how it is told another way;
													// an agent's own ways are on its card
													onAgent
													? "Answer what it asks, above."
													: "Allow or deny what it asks, above. A Deny can say why."
												: run === "failed"
													? // no agent is coming: the way on is above, or a new session
														retries
														? "This session didn't start. Try again above, or start a new session."
														: "This session didn't start. Start a new session."
													: run !== "running"
														? "Wait for the agent to start."
														: null,
								hints: false,
								// pictures go with a message to its running agent: its first words went as text
								attachments: card.owner === me?.email,
								commands: [
									...promptsNamed(h.queries.prompts),
									...agentCommands(detail?.agentOptions),
								],
								names: {
									query: model.naming,
									items:
										card.machine !== null
											? localNames(
													work._tag === "files" ? work.work.files : [],
													model.naming,
													h.props.id,
													card.machine,
													machineUp && card.owner === me?.email ? h.queries.tracked : undefined,
												)
											: filesNamed(
													{
														changed: work._tag === "files" ? work.work.files : [],
														folder: h.queries.folder,
														found: h.queries.found,
													},
													rootIn(h.queries.detail, projectsHere) ?? "/workspace",
													model.naming,
												),
								},
								outcome: model.sending,
							},
							slots: {
								tools: [worksAs, runsWith, meter],
							},
							onEmit: (event) =>
								event._tag === "Sent"
									? CodeSessionMessage.SentMessage({
											text: event.text,
											files: (event.files ?? []).map((file) => file.id),
											request: event.request ?? "send",
											...(event.id === undefined ? {} : { said: event.id }),
											// while its machine is away nothing steers: what is sent waits for its person to send
											...(event.how === undefined || machineAway ? {} : { how: event.how }),
										})
									: event._tag === "Attached"
										? CodeSessionMessage.Attached({
												ids: [
													...(event.files ?? []).map((file) => file.id),
													...(event.retained ?? []),
												],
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
						runs !== "terminal" &&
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
		case FORM_TOOL:
			return theirs === null
				? "A connected server asks you for a few details"
				: `A connected server asks ${theirs} for a few details`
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
	/** what runs it; undefined where the host chose and did not say */
	model: string | undefined,
	last: boolean,
	prefixes: ReadonlyArray<string>,
	bot: string | undefined,
	waits: string | undefined,
	now: number | null,
	lands: Landing | undefined,
	/** whether its person may make a session from it, and put its files back to before it */
	forkable: boolean,
	/** where the turn before it ended, when its message may be changed and sent in a new session from there */
	editable: number | null,
	revertable: boolean,
	_locale: unknown,
	/** whose yes an approval is, when it is not the reader's */
	theirs: string | null,
	putBack?: ReadonlyArray<View.Content<typeof CodeSessionMessage.Type, R>>,
) =>
	turnView(
		h,
		session,
		turn,
		model,
		last,
		prefixes,
		bot,
		waits,
		now,
		lands,
		forkable && turn.endSeq !== null
			? CodeSessionMessage.OpenedFork({ at: turn.endSeq, edits: null })
			: undefined,
		editable !== null &&
			openedBy(turn)._tag !== "kira" &&
			turn.prompt.trim() !== "" &&
			// what was sent beside the words would not go with them
			turn.files === undefined &&
			turn.pictures === undefined
			? CodeSessionMessage.OpenedFork({ at: editable, edits: turn.prompt })
			: undefined,
		revertable && turn.endSeq !== null
			? CodeSessionMessage.OpenedFilesBack({ turn: turn.endSeq, asked: turn.prompt })
			: undefined,
		putBack,
		theirs,
	)

const turnView = <M, R = never>(
	h: Html.H<M>,
	session: string,
	turn: Turn,
	model: string | undefined,
	last: boolean,
	/** the workspace's prefixes, now and before: an issue's key in what it says is a link to that issue */
	prefixes: ReadonlyArray<string>,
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
	/** pressing Edit under it, where its message may be changed and sent in a session made from before it */
	edited?: M,
	/** pressing Put back under it, where its person may put the files back to before it */
	reverted?: M,
	/** what is said under it: each time the files were put back while it was the newest */
	putBack: ReadonlyArray<View.Content<M, R>> = [],
	/** whose yes an approval is, when it is not the reader's */
	theirs: string | null = null,
) => {
	// under words never read stands only that they were not
	const answer =
		turn.neverBegun === true
			? undefined
			: [...turn.items].reverse().find((item) => item._tag === "Text")
	const opening = openedBy(
		bot === undefined ? turn : { ...turn, prompt: wordsOfAgent(turn.prompt) },
	)
	// while it rests, what it asks is said once, in its footer's place: not as its last words too
	const items = waits === undefined ? turn.items : turn.items.slice(0, -1)
	return h.article
		.key(turn.id)
		.ref(TurnAt.at(turn.id))
		.attrs({ id: `turn-${turn.id}`, "aria-label": openedLabel(opening), ...sx(styles.turn) })
		.children(
			bot !== undefined && h.span.attrs(sx(styles.saidBy)).children(`${bot} said`),
			opening._tag === "kira"
				? KiraLine(h, opening)
				: opening.words.trim() !== "" && h.div.attrs(sx(styles.prompt)).children(opening.words),
			turn.files !== undefined &&
				SentFilesView(h, turn.files, (path) => sentFileHref("code", session, path)),
			turn.pictures !== undefined && PicturesNotKept(h, turn.pictures),
			turn.attached !== undefined && AttachedLine(h, turn.attached),
			turn.notAttached !== undefined &&
				KiraLine(h, {
					line: `kira read ${turn.notAttached.map(({ name }) => name).join(", ")} for this message, but the connector on this machine is too old to give it to the agent. Update the connector.`,
					words: "",
				}),
			turn.about !== undefined && KiraLine(h, { line: ABOUT_LINE, words: turn.about }),
			items.map((item) => {
				switch (item._tag) {
					case "Text": {
						return h.div
							.key(item.id)
							.attrs({ ...QUOTABLE, ...sx(styles.text) })
							.children(
								// an issue it names by its key opens that issue, as a message's does
								Prose(h, item.body, {
									views: {
										Text: (inner, node) =>
											inner.span.children(...withKeyLinks(inner, node.value, prefixes)),
									},
								}),
							)
					}
					case "Thinking": {
						// one quiet line, folded: what it thought is there to read, not in the way
						return h.details
							.key(item.id)
							.attrs(sx(styles.thinking))
							.children(h.summary.children("Thinking…"), h.p.children(item.body))
					}
					case "Tools": {
						return ToolCallGroup(h, {
							key: `${turn.id}:${item.id}`,
							props: {
								id: `${session}:${turn.id}:${item.id}`,
								calls: item.calls,
								agentId: `code-calls:${session}:${turn.id}:${item.id}`,
							},
						})
					}
					case "Approval": {
						return h.div
							.key(`${turn.id}:${item.id}`)
							.ref(AskAt.at(item.ask.id))
							.attrs({ tabindex: "-1" })
							.children(
								AgentApproval(h, {
									key: `${turn.id}:${item.id}`,
									props: {
										session,
										ask: item.ask,
										title: item.title,
										input: item.input,
										said: item.said,
										changes: item.changes,
										moreChanges: item.moreChanges,
										standing: item.standing,
										owner: theirs,
									},
								}),
							)
					}
					default:
						return null
				}
			}),
			waits !== undefined && h.p.attrs(sx(styles.waits)).children(waits),
			turn.failure !== undefined && FailedReply(h, turn.failure, turn.items),
			turnNote(h, turn, last),
			(turn.state !== "running" || last) &&
				waits === undefined &&
				TurnFooter(h, {
					key: `${session}:${turn.id}`,
					elapsed: workedFor(turn, now),
					at: turn.endedAt ?? undefined,
					state: footerState(turn),
					model,
					...(turn.tokens > 0 ? { tokens: turn.tokens } : {}),
					copy:
						turn.neverBegun === true
							? turn.prompt
							: answer?._tag === "Text"
								? answer.body
								: undefined,
					...(forked === undefined ? {} : { branched: forked, branchLabel: FORK_FROM_HERE }),
					...(edited === undefined ? {} : { edited }),
					...(reverted === undefined ? {} : { reverted }),
				}),
			putBack,
			lands !== undefined && LandingLine(h, lands, "dock"),
		)
}
