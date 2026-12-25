import { Effect, Layer, Schema } from "effect"
import { SecureRandom } from "effect/crypto"
import { AppCommand } from "./AppCommand.ts"
import { together } from "./kira/Client.ts"
import type { KiraClient } from "./kira/Client.ts"
import { WorkspaceData } from "./kira/Workspace.ts"
import { IssuesData } from "./kira/Issues.ts"
import { DocsData } from "./kira/Docs.ts"
import { DesignsData } from "./kira/Designs.ts"
import { LooksData } from "./kira/Looks.ts"
import { WhiteboardLibraryData } from "./kira/WhiteboardLibrary.ts"
import { WhiteboardsData } from "./kira/Whiteboards.ts"
import { CodeData } from "./kira/Code.ts"
import { CodeNotesData } from "./kira/CodeNotes.ts"
import { MessagesData, ReadingChannels } from "./kira/Messages.ts"
import { NoticesData } from "./kira/Notices.ts"
import { UndoData } from "./kira/Undo.ts"
import { ImportsData } from "./kira/Imports.ts"
import { IssueTemplatesData } from "./kira/IssueTemplates.ts"
import { ViewsData } from "./kira/Views.ts"
import { TablesData } from "./kira/Tables.ts"
import { ConnectionsData } from "./kira/Connections.ts"
import { DashboardsData } from "./kira/Dashboards.ts"
import { SharedNotesData } from "./kira/SharedNotes.ts"
import { SkillsData } from "./kira/Skills.ts"
import { AutomationsData } from "./kira/Automations.ts"
import { TriageData } from "./kira/Triage.ts"
import { RepeatsData } from "./kira/Repeats.ts"
import { AutomationSecretsData } from "./kira/AutomationSecrets.ts"
import { ChatMadeData } from "./kira/ChatMade.ts"
import { BotFilesData } from "./kira/BotFiles.ts"
import { HostedBotsData } from "./kira/HostedBots.ts"
import { LabelsData } from "./kira/Labels.ts"
import { CyclesData } from "./kira/Cycles.ts"
import { MilestonesData } from "./kira/Milestones.ts"

/**
 * The screens' data: every read and change goes to the workspace's board
 * through one typed client of its contract (`@kira/board/Api`). Reads are
 * queries the screens hold; changes are commands that patch what the screen
 * shows at once and read again when the server answers.
 *
 * The services live in `kira/`, one file a domain; this file is what the
 * screens import, and where the domains are put together.
 */

export { ReadWebPage } from "./kira/PageTitles.ts"
export { KiraClient, ISSUES_A_PAGE } from "./kira/Client.ts"
export {
	SignedOut,
	GetMe,
	Whoami,
	JoinWorkspace,
	WorkspaceSizeOf,
	People,
	Bots,
	BotNames,
	CONTACTS_A_READ,
	Contacts,
	RefusalsOf,
	DisconnectBot,
	MakeScriptKey,
	RenameMe,
	WorkspacePrefixOf,
	SetPrefix,
	InvitePerson,
	SetPersonRole,
	WithdrawInvite,
	RemovePerson,
	EndSignIns,
	SetBot,
	WorkspaceData,
} from "./kira/Workspace.ts"
export {
	IssueCounts,
	IssuePlace,
	ActivityPages,
	IssueGet,
	ProjectGet,
	Issues,
	Projects,
	FileIssue,
	CopyIssue,
	DownloadIssues,
	ReorderIssue,
	Everything,
	EditIssue,
	EditIssues,
	PurgeIssue,
	StarsOf,
	SetStar,
	FollowingOf,
	SetFollow,
	SetLink,
	CreateProject,
	EditProject,
	AllowProjectTools,
	IssuesData,
} from "./kira/Issues.ts"
export {
	Docs,
	DocGet,
	RereadDoc,
	CreateDoc,
	ImportMarkdown,
	EditDoc,
	DuplicateFile,
	MoveDoc,
	DiscardDoc,
	UNTITLED,
	SaveDoc,
	EditDocBody,
	ReadDoc,
	DownloadDoc,
	ReadDocVersion,
	DocEditsOf,
	DocMentionsOf,
	DocSuggestions,
	AcceptHunk,
	RejectHunk,
	DocsData,
} from "./kira/Docs.ts"
export {
	ChangeWhiteboard,
	RereadWhiteboard,
	Whiteboard,
	WhiteboardsData,
} from "./kira/Whiteboards.ts"
export {
	AddLibraryItem,
	ArchiveLibraryItem,
	LibraryItems,
	RenameLibraryItem,
	WhiteboardLibraryData,
} from "./kira/WhiteboardLibrary.ts"
export {
	AddPage,
	Canvas,
	CanvasVersions,
	CanvasAgentEdits,
	SeeAgentEdits,
	EditCanvas,
	RereadCanvas,
	DesignsData,
	PasteCanvas,
	DrawInParts,
	RestoreCanvas,
} from "./kira/Designs.ts"
export {
	CopyLayerPng,
	CopyLayerSvg,
	ExportLayers,
	formatsMade,
	PictureCopied,
	SvgNotes,
} from "./kira/DesignExport.ts"
export { DrawLook } from "./kira/Looks.ts"
export {
	CodeGet,
	Machines,
	CodeSessions,
	CodePromptSearch,
	TeamCodeSessions,
	CodeListed,
	CodePurge,
	SessionPulls,
	PullOf,
	PullsOpen,
	PullsToStart,
	CodeProjects,
	EditCode,
	CodeData,
} from "./kira/Code.ts"
export { AddCodeComment, CodeNotesOf, EditCodeComment, SetCodeViewed } from "./kira/CodeNotes.ts"
export {
	Channels,
	ProjectChannels,
	ThreadsMine,
	GetMessage,
	ProjectThreads,
	Thread,
	RereadThread,
	ReadingChannels,
	ChannelPages,
	ChannelThreadOf,
	PostMessage,
	SetEmoji,
	EditMessage,
	FilesOf,
	ChannelFilesOf,
	ChannelPinsOf,
	SetPin,
	AttachFiles,
	StoreFile,
	UploadPasted,
	ArchiveFile,
	AttachmentsOf,
	AttachLink,
	DetachLink,
	MessagesData,
} from "./kira/Messages.ts"
export {
	InboxOf,
	MarkNotice,
	MarkAutomationNotice,
	NotifySettingsOf,
	SetNotifySettings,
	PreferencesOf,
	SetPreferences,
	notifyPermission,
	AskNotifyPermission,
	ShowBrowserNotice,
	PlaySessionSound,
	ApprovalsOf,
	AnswerApproval,
	AnswerApprovals,
	ApprovalAnswered,
	RefreshInbox,
	NoticesData,
} from "./kira/Notices.ts"
export {
	GoBackPlanOf,
	GoBackTo,
	UndoChange,
	SessionsOf,
	ReviewSession,
	SessionChangesOf,
	BotTimelineOf,
	PutBackOnMachine,
	ReadTimeline,
	PlanSessionUndo,
	UndoSession,
	GroupChangesOf,
	PlanGroupUndo,
	UndoGroupRun,
	UndoLastChange,
	UndoData,
} from "./kira/Undo.ts"
export {
	ImportsOf,
	isOpenImport,
	StartImport,
	StartExportImport,
	StartRowsImport,
	UndoRowsImport,
	ConfirmImport,
	StopImport,
	ImportsData,
} from "./kira/Imports.ts"
export {
	loadedIssues,
	hasMoreIssues,
	moreIssuesComing,
	countsOf,
	totalOf,
	projectsOf,
	liveProjectsOf,
	progressByProject,
	prefixShown,
	keyPrefixes,
	meOf,
	peopleOf,
	botsOf,
	actorsOf,
	actorName,
	botNameOf,
	nameOf,
	NOT_LOADED,
	readFailed,
	nothingRead,
	emptyWords,
	refusalWords,
	askAnAdmin,
	isAdmin,
	failureText,
} from "./kira/Selectors.ts"
export { refusedAs } from "./StillOpen.ts"
export type { BotChoice } from "./kira/Selectors.ts"
export {
	settledAs,
	ON_ITS_PAGE,
	EditSettled,
	UndoSettled,
	undoChange,
	undoLast,
	undoLastIn,
	undoToast,
	redoToast,
	NOTHING_TO_REDO,
	archiveIssue,
	restoreIssue,
	editIssue,
	setIssueLabels,
	archiveProject,
	restoreProject,
	editProject,
} from "./kira/Edits.ts"

/** Every domain's services, put together. The app's layer and RefreshAll both come from this one list. */
export {
	IssueTemplatesOf,
	SaveIssueTemplate,
	ArchiveIssueTemplate,
	IssueTemplatesData,
} from "./kira/IssueTemplates.ts"
export {
	ViewsOf,
	SaveView,
	RenameView,
	EditView,
	ShareView,
	DeleteView,
	ViewsData,
} from "./kira/Views.ts"
export {
	TablesOf,
	TableOf,
	RowsOf,
	RowOf,
	RowsOpenOf,
	RowCardsOf,
	CreateTable,
	RenameTable,
	DiscardTable,
	DownloadTable,
	UNTITLED_TABLE,
	AddField,
	ChangeTableView,
	AddTableView,
	EditField,
	AddRow,
	AddRows,
	SetCells,
	RereadRows,
	RereadRow,
	ArchiveRow,
	ArchiveRows,
	ArchivedRowsOf,
	ArchiveTable,
	TablesData,
	ROWS_A_PAGE,
} from "./kira/Tables.ts"
export {
	ConnectionsOf,
	ConnectionOffersOf,
	TakeOffered,
	DeclineOffered,
	ConnectionAttach,
	StartConnection,
	LabelConnection,
	ConfirmTools,
	NameTool,
	SetBringsOutside,
	SetToolPolicy,
	ReconnectTool,
	DisconnectTool,
	StandingsOf,
	GrantStanding,
	RevokeStanding,
	ConnectionsData,
} from "./kira/Connections.ts"
export {
	ArchiveSkill,
	GiveSkills,
	ImportSkills,
	MakeSkill,
	SaveSkill,
	SkillFileOf,
	SkillOf,
	SkillsData,
	SkillsOf,
} from "./kira/Skills.ts"
export {
	AnswerSharedNote,
	ArchiveSharedNote,
	MakeSharedNote,
	ProposeSharedNote,
	SaveAboutMe,
	SaveSharedNote,
	SharedNoteOf,
	SharedNotesOf,
} from "./kira/SharedNotes.ts"
export {
	DashboardsOf,
	DashboardOf,
	offsetHere,
	CreateDashboard,
	EditDashboard,
	AskQuestion,
	UsageOf,
	DashboardsData,
} from "./kira/Dashboards.ts"
export {
	AutomationsOf,
	AutomationOf,
	AutomationSamplesOf,
	TryAutomationStep,
	AutomationActionsOf,
	AutomationGlancesOf,
	AutomationsHereOf,
	CreateAutomation,
	EditAutomation,
	SaveAutomationDraft,
	TurnOnAutomation,
	HandOverAutomation,
	TurnOffAutomation,
	RunAutomationNow,
	MakeAutomationHook,
	AutomationsPausedOf,
	PauseAutomations,
	BuiltInRulesOf,
	SetBuiltInRule,
	StaleRulesOf,
	StaleRuleCountOf,
	SetStaleRule,
	SlasOf,
	KeepSla,
	DropSla,
	RetryAutomationRun,
	StopAutomationRun,
	AutomationRunStepsOf,
	AutomationRunOf,
	AutomationRunsOf,
	RunsWaitingOnMe,
	RunAutomationAgain,
	ReadRunInput,
	ReadRunOutputs,
	AutomationsData,
} from "./kira/Automations.ts"
export {
	AutomationSecretsOf,
	DeclineAsked,
	GiveAsked,
	KeepSecret,
	RemoveSecret,
	SecretAsksOf,
} from "./kira/AutomationSecrets.ts"

export {
	HostedBots,
	HostedBotsShared,
	BotChats,
	BotChatsMine,
	ConversationsOpenedOf,
	OpenConversation,
	BotReplyPins,
	BotReplyReactions,
	PinBotReply,
	ReactToBotReply,
	BotChatGet,
	BotChatHandoffs,
	BotChatHelpers,
	StopHelpers,
	BotChatCosts,
	BotSpend,
	MakeHostedBot,
	EditHostedBot,
	ForgetBotKeys,
	BotProgramsOf,
	AddBotProgram,
	CheckBotProgram,
	ConfirmBotProgram,
	RemoveBotProgram,
	HostedBotsRetired,
	HostedBotVersions,
	RestoreHostedBot,
	DeleteHostedBot,
	RetryHostedBot,
	StartBotChat,
	IssueDelegationOf,
	RetryBotChat,
	EditBotChat,
	BotsMuted,
	MuteBot,
	BotVoicesOf,
	SetBotVoice,
	BotPlacesOf,
	SetBotPlaces,
	MakeBotSection,
	SeeBotChat,
	BotTemplates,
	CopyBot,
	BotWatches,
	AddBotWatch,
	CheckWatchedPage,
	PauseBotWatch,
	SetWatchRunsIn,
	MakeWatchAddress,
	SetHostedBot,
	RemoveBotWatch,
	BotNotes,
	BotNoteProposals,
	AnswerNoteProposal,
	AnswerSuggestion,
	BotCheckIn,
	BotSuggestions,
	SetBotCheckIn,
	BotLearning,
	SetBotLearning,
	BotNoteSearch,
	BotNoteGet,
	BotNoteHistory,
	SaveBotNote,
	DropBotNote,
	UndoBotNote,
	HostedBotsData,
} from "./kira/HostedBots.ts"
export { TakeBotFile } from "./kira/BotFiles.ts"
export {
	ALL_LABELS,
	CreateLabel,
	EditLabel,
	LabelsOf,
	SetIssueLabels,
	LabelsData,
	COLOR_NAMES,
	nextLabelColor,
} from "./kira/Labels.ts"
export type { Label } from "./kira/Labels.ts"
export { AddedLater, CloseCycle, CreateCycle, CyclesOf, EditCycle } from "./kira/Cycles.ts"
export type { CycleListed } from "./kira/Cycles.ts"
export { CreateMilestone, EditMilestone, MilestonesOf } from "./kira/Milestones.ts"
export type { MilestoneListed } from "./kira/Milestones.ts"

export { RepeatIssue } from "./kira/Repeats.ts"

const everything = together(
	WorkspaceData,
	IssuesData,
	DocsData,
	DesignsData,
	LooksData,
	WhiteboardsData,
	WhiteboardLibraryData,
	CodeData,
	CodeNotesData,
	MessagesData,
	NoticesData,
	UndoData,
	ImportsData,
	ViewsData,
	IssueTemplatesData,
	TablesData,
	SharedNotesData,
	SkillsData,
	DashboardsData,
	AutomationsData,
	AutomationSecretsData,
	TriageData,
	RepeatsData,
	HostedBotsData,
	BotFilesData,
	ChatMadeData,
	ConnectionsData,
	LabelsData,
	MilestonesData,
	CyclesData,
)

/**
 * Reads everything again: the pages a screen holds, the counts, the projects,
 * the open records, threads and stars. Run on Try again after a read failed, and when the
 * pulse says someone changed something: then without the calls it says stand as they were.
 */
export class RefreshAll extends AppCommand.Service<RefreshAll>()("kira/RefreshAll", {
	args: { kept: Schema.optional(Schema.Array(Schema.String)) },
	success: Schema.Void,
}) {
	static readonly layer = this.toLayer(
		Effect.map(ReadingChannels.refresh, (channels) => ({ kept: names = [] }) => {
			const kept = new Set(names)
			return Effect.andThen(
				everything.refresh(kept),
				kept.has("ChannelPage") && kept.has("ChannelThread") ? Effect.void : channels,
			)
		}),
	).pipe(Layer.provideMerge(ReadingChannels.layer))
}

/** Every screen's reads and commands, for whichever client reaches the board: the app's, or a test's. */
const KiraData = Layer.merge(RefreshAll.layer, everything.layer)

/**
 * Everything the screens' data needs, over a client to the board: the browser's over HTTP
 * (`KiraClient.layer`), or a test's over a board in memory, wired the same way.
 */
export const kiraOver = <E, R>(client: Layer.Layer<KiraClient, E, R>) =>
	KiraData.pipe(Layer.provideMerge(client), Layer.provide(SecureRandom.layerWebCrypto))
