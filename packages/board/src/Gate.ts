import type { Command } from "./DoorSchemas.ts"
import type { PersonOnly, Role } from "./People.ts"
import { refusal } from "./Refused.ts"
import type { Actor } from "./Values.ts"

// The gate: what every command passes before it runs, from the screens' RPCs and from the door
// alike, and where each refusal of its own is noted, once. In order: who calls (each door's
// admit, which builds the actor); an input that names a field the server fills (StampNotYours);
// a person's RPC from anyone else (PeopleOnly); an agent its person keeps from changing
// things (ReadOnlyAgent); then, at the door, what waits for a person's yes. What needs the
// record itself (NotFound, Archived, Changed, a missing `was`) is the board's, at the record.

/**
 * The stamp: what the server fills in from who is calling, never the caller. No RPC payload
 * and no door input declares one of these (Gate.test.ts), and an input naming one is refused.
 */
export const STAMP = ["by", "for", "door", "at", "actor", "stamp"] as const

/**
 * How each RPC the screens use is reached: a read; through the door's `act`, by the commands
 * named; a person's alone, by its entry on the person-only list; or not yet, with why. The gate
 * reads it for who may send each, and SharedCommands.test.ts holds it to every RPC there is.
 */
export type Reach =
	| "read"
	| { readonly act: ReadonlyArray<Command> }
	| { readonly person: PersonOnly }
	| { readonly notYet: string; readonly role: Role }

/**
 * Door commands whose screen does the same through one of the server's own
 * routes rather than an RPC: what a screen sends to a session on the agents'
 * host goes to the host, not into the board.
 */
export const BY_ROUTE: Partial<Record<Command, string>> = {
	// an agent asks for a public link and a person's yes makes it; a person makes one themselves
	DesignShare: "POST /api/links",
	CodeSay: "POST /api/code/sessions/:id/messages",
	CodeRun: "POST /api/code/sessions/:id/run",
	CodeStop: "POST /api/code/sessions/:id/interrupt",
	// an agent puts back what it changed today; a person, what anyone changed in a span of time
	UndoSession: "GroupUndo",
	// a bot reads one of its notes whole; its person reads the same note on the Memory tab (a read, BotNoteGet)
	Recall: "BotNoteGet",
	// a bot hands work to another of its person's; the person writes to that bot in a chat of their own
	Handoff: "POST /api/bots/chats/:id/messages",
	// a bot splits work among helpers; the person starts as many chats with it as they like
	HelpersStart: "BotChatStart",
	// a connected app writes to a bot for its person; a person writes to it themselves
	BotAsk: "BotChatStart",
	BotSay: "POST /api/bots/chats/:id/messages",
	// a bot makes a picture in its conversation; its person asks it for one there
	PictureMake: "POST /api/bots/chats/:id/messages",
	// a bot works in its person's folders on their own computer; they do it there, or ask it to
	MachineRead: "POST /api/bots/chats/:id/messages",
	MachineWrite: "POST /api/bots/chats/:id/messages",
	MachineRun: "POST /api/bots/chats/:id/messages",
	// a bot writes its own instructions at the door; its person changes the same on its page (HostedBotEdit)
	InstructionsSet: "HostedBotEdit",
	// a bot changes its own name, look, model and effort; its person does on its page
	SelfSet: "HostedBotEdit",
	// a bot asks to make, change or retire another of its person's; they do it themselves on Your bots
	BotMake: "HostedBotMake",
	BotChange: "HostedBotEdit",
	BotRetire: "HostedBotRemove",
	// a bot asks for a secret; a person saves one themselves
	SecretAsk: "POST /api/automations/secrets",
	// a bot offers to use an app; a person connects one themselves
	ConnectionOffer: "ConnectionStart",
	// a bot suggests a task to its person; a person sets one themselves, or presses Add (BotSuggestionAnswer)
	TaskSuggest: "BotSuggestionAnswer",
	// a bot offers to take an issue; a person gives it one themselves, or presses Go ahead
	WorkOffer: "IssueEdit",
}

/** The door commands that change one field of an issue, as IssueEdit does. */
const ISSUE_EDITS: ReadonlyArray<Command> = [
	"IssueRename",
	"IssueDescribe",
	"IssueSetStatus",
	"IssueSetPriority",
	"IssueSetDue",
	"IssueSetEstimate",
	"IssueSetMilestone",
	"IssueSetCycle",
	"IssueAssign",
	"IssueDelegate",
	"IssueSetLabels",
	"IssueArchive",
	"IssueRestore",
	"IssueSetProject",
	"IssueSetParent",
	"IssueMarkDuplicate",
	"IssueUnmarkDuplicate",
]

/** The least role each person-only operation needs. One without a role here does not compile. */
const PERSON_ROLES = {
	// one's own: settings, marks, name, and copy of what one may read
	Join: "viewer",
	Rename: "viewer",
	TakeBackup: "viewer",
	Star: "viewer",
	Notice: "viewer",
	Follow: "viewer",
	Notifications: "viewer",
	Preferences: "viewer",
	// anyone may leave: who may take another out is said at the record
	RemovePerson: "viewer",
	View: "member",
	ConnectBot: "member",
	DisconnectBot: "member",
	UndoLast: "member",
	DocDiscard: "member",
	TableDiscard: "member",
	Emoji: "member",
	UndoGroup: "member",
	GoBack: "member",
	AnswerApproval: "member",
	ChangeBot: "member",
	Machine: "member",
	Channel: "member",
	AcceptHunk: "member",
	Dashboard: "member",
	TurnOnAutomation: "member",
	MakeAutomationHook: "member",
	AutomationSecret: "member",
	PauseAutomations: "member",
	SetBuiltInRule: "member",
	RetryRun: "member",
	StopRun: "member",
	RunDry: "member",
	MakeBot: "member",
	ChatWithBot: "member",
	// the workspace's own connection is an admin's: said at the record (Connections.ts)
	Connection: "member",
	Standing: "member",
	DesignAgentEditsSeen: "member",
	Label: "member",
	LibraryItem: "member",
	Skill: "member",
	// a member answers what their own agents propose: writing a note is an admin's, at the record
	SharedNote: "member",
	ManagePeople: "admin",
	ImportIssue: "admin",
	Import: "admin",
	PurgeProject: "admin",
	PurgeSession: "admin",
	PurgeDoc: "admin",
	PurgeIssue: "admin",
	PurgeContact: "admin",
	PurgeChannel: "admin",
} satisfies { readonly [operation in PersonOnly]: Role }

export const REACH = {
	Me: "read",
	People: "read",
	Bots: "read",
	BotNames: "read",
	Pulse: "read",
	IssueList: "read",
	IssuePlace: "read",
	IssueCounts: "read",
	IssueGet: "read",
	ActivityPage: "read",
	IssueDelegation: "read",
	ProjectList: "read",
	ProjectGet: "read",
	DocList: "read",
	DocGet: "read",
	DocBodyGet: "read",
	DocVersionGet: "read",
	DocEdits: "read",
	DocMentionedIn: "read",
	DocSuggestions: "read",
	CodePromptSearch: "read",
	CodeList: "read",
	CodeGet: "read",
	CodePurge: { person: "PurgeSession" },
	SessionPulls: "read",
	PullsOpen: "read",
	PullGet: "read",
	PullsToStart: "read",
	CodeNotes: "read",
	CodePullComments: "read",
	Search: "read",
	Refusals: "read",
	BotTimeline: "read",
	Approvals: "read",
	ApprovalsPast: "read",
	Machines: "read",
	Channels: "read",
	ProjectThreads: "read",
	MessageGet: "read",
	ChannelGet: "read",
	Stars: "read",
	Views: "read",
	NotificationsGet: "read",
	PreferencesGet: "read",
	InboxRead: "read",
	Following: "read",
	Thread: "read",
	ThreadPage: "read",
	ChannelPage: "read",
	ChannelThread: "read",
	ChannelFiles: "read",
	ChannelPins: "read",
	ChannelUnseen: { person: "Follow" },
	// the door has no pin command yet: people only, until a bot's pin is asked for
	PinSet: { act: ["MessagePin"] },
	Attachments: "read",
	Contacts: "read",
	Files: "read",

	IssueFile: { act: ["IssueFile"] },
	// filing a copy is filing: whoever may file may copy
	IssueCopy: { act: ["IssueFile"] },
	// a place in the manual order: a screen's drag, an agent's IssueMove
	IssueReorder: { act: ["IssueMove"] },
	IssueEdit: { act: ISSUE_EDITS },
	// the same change to many at once: each as IssueEdit makes it
	IssueEditMany: { act: ISSUE_EDITS },
	ProjectCreate: { act: ["ProjectCreate"] },
	ProjectEdit: {
		act: [
			"ProjectRename",
			"ProjectDescribe",
			"ProjectSetStatus",
			"ProjectSetPriority",
			"ProjectSetLead",
			"ProjectSetStart",
			"ProjectSetTarget",
			"ProjectArchive",
			"ProjectRestore",
		],
	},
	DocCreate: { act: ["DocCreate", "DesignCreate", "WhiteboardCreate"] },
	FileDuplicate: { act: ["DesignCopyFile", "WhiteboardCopyFile"] },
	DesignGet: "read",
	// a screen sends ops; an agent draws in HTML and names layers by id, on the same canvas
	DesignEdit: {
		act: [
			"DesignDraw",
			"DesignCapture",
			"DesignChange",
			"DesignDuplicate",
			"DesignRemove",
			"DesignPushToComponent",
			"DesignDetach",
			"DesignResetSlots",
			"DesignResetInstance",
			"DesignCombineVariants",
			"DesignMove",
			"DesignAddPage",
			"DesignRenamePage",
			"DesignSetPageBackground",
			"DesignMovePage",
			"DesignRemovePage",
			"DesignSetToken",
			"DesignSetFont",
			"DesignDone",
			"DesignUnshare",
			"DesignSetTextStyle",
			"DesignSetMotion",
		],
	},
	DesignPaste: { act: ["DesignDraw"] },
	DesignCompare: "read",
	DesignVersions: "read",
	DesignAgentEdits: "read",
	DesignAgentEditsSeen: { person: "DesignAgentEditsSeen" },
	DesignRestore: {
		notYet:
			"an agent takes its own edits back with Undo; choosing an older version is a person's for now",
		role: "member",
	},
	DesignNameVersion: { act: ["DesignNameVersion"] },
	WhiteboardGet: "read",
	WhiteboardItems: "read",
	// a screen sends the kit's own changes; an agent draws a few plain shapes, on the same board
	WhiteboardChange: {
		act: [
			"WhiteboardDraw",
			"WhiteboardPlace",
			"WhiteboardEdit",
			"WhiteboardRemove",
			"WhiteboardMove",
		],
	},
	DocEdit: { act: ["DocRename", "DocMove", "DocSetProject", "DocArchive", "DocRestore"] },
	DocMove: { act: ["DocMove", "DocSetProject"] },
	DocSave: { act: ["DocWrite"] },
	// a bot writes the text whole or block by block; the board turns either into ops on the same items
	DocBodyEdit: { act: ["DocWrite", "DocEditBlocks"] },
	// a bot suggests and a person accepts: taking a hunk is never a bot's
	HunkAccept: { person: "AcceptHunk" },
	HunkReject: { act: ["SuggestionReject"] },
	DocSuggest: { act: ["DocSuggest"] },
	SuggestionWithdraw: { act: ["SuggestionWithdraw"] },
	LinkSet: { act: ["IssueLink"] },
	Unlink: { act: ["IssueUnlink"] },
	MessagePost: { act: ["MessagePost"] },
	MessageEdit: { act: ["MessageEdit"] },
	AttachmentAttach: { act: ["LinkAttach"] },
	AttachmentEdit: { act: ["LinkDetach"] },
	Undo: { act: ["Undo"] },

	Join: { person: "Join" },
	BotDisconnect: { person: "DisconnectBot" },
	BotSet: { person: "ChangeBot" },
	ScriptKeyMake: { person: "ConnectBot" },
	// a bot that lives in kira is its person's to make, change and talk to: never another bot's
	HostedBots: "read",
	HostedBotsShared: "read",
	HostedBotMake: { person: "MakeBot" },
	HostedBotCopy: { person: "MakeBot" },
	// a bot takes no bot out of the workspace, itself or another
	BotFileGet: { person: "MakeBot" },
	BotFileLook: { person: "MakeBot" },
	BotFileBring: { person: "MakeBot" },
	HostedBotEdit: { person: "ChangeBot" },
	HostedBotRemove: { person: "DisconnectBot" },
	HostedBotVersions: "read",
	HostedBotsRetired: "read",
	HostedBotRestore: { person: "DisconnectBot" },
	HostedBotDelete: { person: "DisconnectBot" },
	HostedBotRetry: { person: "ChangeBot" },
	BotChats: "read",
	BotChatsMine: "read",
	BotReplyPins: "read",
	BotReplyPin: { person: "ChatWithBot" },
	BotReplyReactions: "read",
	BotReplyReact: { person: "ChatWithBot" },
	BotChatGet: "read",
	BotChatMade: "read",
	BotChatHandoffs: "read",
	BotChatHelpers: "read",
	BotHelpersStop: { person: "ChatWithBot" },
	BotKeysForget: { person: "ChangeBot" },
	// what a bot runs on its person's machine is theirs to read and to change: never a bot's to ask for
	BotPrograms: { person: "ChangeBot" },
	BotProgramAdd: { person: "ChangeBot" },
	BotProgramCheck: { person: "ChangeBot" },
	BotProgramConfirm: { person: "ChangeBot" },
	BotProgramRemove: { person: "ChangeBot" },
	BotChatCosts: "read",
	BotSpend: "read",
	BotChatStart: { person: "ChatWithBot" },
	BotChatEdit: { person: "ChatWithBot" },
	BotChatSeen: { person: "ChatWithBot" },
	BotUnread: { person: "ChatWithBot" },
	BotPlacesGet: "read",
	BotPlacesSet: { person: "ChangeBot" },
	BotsMuted: "read",
	BotMute: { person: "ChangeBot" },
	BotVoices: "read",
	BotVoiceSet: { person: "ChangeBot" },
	BotChatRetry: { person: "ChatWithBot" },
	// a bot's notes: read and changed by its person on a screen (the board refuses anyone else); the bot
	// itself keeps them at the door, with Remember and Forget
	BotNotes: "read",
	BotNoteSearch: "read",
	BotNoteGet: "read",
	BotNoteHistory: "read",
	BotNoteSave: { act: ["Remember", "Propose"] },
	BotNoteDrop: { act: ["Forget"] },
	BotNoteUndo: { person: "ChangeBot" },
	BotNoteProposals: "read",
	BotNoteProposalAnswer: { person: "ChangeBot" },
	// what a bot suggests: made at the door, and added, dismissed or undone by its person's press alone
	BotSuggestions: "read",
	BotSuggestionAnswer: { person: "ChatWithBot" },
	// a file a bot wrote on their computer: its person has it put back
	MachineActPutBack: { person: "ChangeBot" },
	BotCheckIn: "read",
	BotCheckInSet: { person: "ChatWithBot" },
	BotLearning: "read",
	BotLearningSet: { person: "ChangeBot" },
	// the workspace's skills: anyone reads them; a person writes and saves one, a bot drafts one
	// what every bot reads: written by who started the workspace, and proposed by anyone, bots at the door too
	SharedNotesGet: "read",
	SharedNoteGet: "read",
	SharedNoteMake: { person: "SharedNote" },
	SharedNoteEdit: { person: "SharedNote" },
	SharedNoteArchive: { person: "SharedNote" },
	SharedNotePropose: { act: ["ProposeShared"] },
	SharedNoteAnswer: { person: "SharedNote" },
	AboutMeSave: { person: "SharedNote" },
	SkillList: "read",
	SkillGet: "read",
	SkillFileGet: "read",
	// a bot's is a draft, which a person saves
	SkillMake: { act: ["SkillPropose"] },
	SkillEdit: { person: "Skill" },
	SkillArchive: { person: "Skill" },
	HostedBotSkills: { person: "ChangeBot" },
	// what a bot does when a message says something: its person's to set, on a screen
	BotWatches: "read",
	BotTemplates: "read",
	BotWatchAdd: { act: ["WatchAdd"] },
	BotWatchCheck: { person: "ChatWithBot" },
	BotWatchPause: { person: "ChatWithBot" },
	BotWatchRunsIn: { person: "ChatWithBot" },
	BotWatchAddress: { person: "ChatWithBot" },
	BotWatchRemove: { act: ["WatchRemove"] },
	ContactMirror: { person: "ImportIssue" },
	MessageImport: { person: "ImportIssue" },
	IssuePurge: { person: "PurgeIssue" },
	ProjectPurge: { person: "PurgeProject" },
	ProjectAllowTools: { person: "Connection" },
	DocPurge: { person: "PurgeDoc" },
	DocDiscard: { person: "DocDiscard" },
	TableDiscard: { person: "TableDiscard" },
	ContactPurge: { person: "PurgeContact" },
	GroupUndo: { person: "UndoGroup" },
	GroupUndoPlan: { person: "UndoGroup" },
	GroupChanges: { person: "UndoGroup" },
	ImportList: { person: "Import" },
	ImportConfirm: { person: "Import" },
	ImportStop: { person: "Import" },
	GoBack: { person: "GoBack" },
	GoBackPlan: { person: "GoBack" },
	UndoLast: { person: "UndoLast" },
	WorkspaceSizeGet: "read",
	PersonRename: { person: "Rename" },
	PersonInvite: { person: "ManagePeople" },
	PersonWithdraw: { person: "ManagePeople" },
	PersonRemove: { person: "RemovePerson" },
	PersonEndSignIns: { person: "ManagePeople" },
	PersonSetRole: { person: "ManagePeople" },
	ApprovalAnswer: { person: "AnswerApproval" },
	MachineRename: { person: "Machine" },
	MachineRevoke: { person: "Machine" },
	CodeStart: { act: ["CodeStart"] },
	// a screen starts a session for its person; a bot asks the door, which may hold it for a yes
	CodeHost: { act: ["CodeStart"] },
	CodeRetry: {
		notYet: "trying a failed start again is its owner's, on the session's page",
		role: "member",
	},
	CodeResume: {
		notYet: "having a session go on after its plan's limit is its owner's, on the session's page",
		role: "member",
	},
	ChannelCreate: { person: "Channel" },
	PrivateChannelCreate: { person: "Channel" },
	ChannelMemberAdd: { person: "Channel" },
	ChannelLeave: { person: "Channel" },
	DirectStart: { person: "Channel" },
	ChannelEdit: { person: "Channel" },
	ChannelPurge: { person: "PurgeChannel" },
	ChannelMute: { person: "Channel" },
	Labels: "read",
	LabelCreate: { act: ["LabelCreate"] },
	LabelEdit: { act: ["LabelRename", "LabelArchive", "LabelRestore"] },
	Milestones: "read",
	MilestoneCreate: { act: ["MilestoneCreate"] },
	MilestoneEdit: { act: ["MilestoneEdit", "MilestoneRemove"] },
	Cycles: "read",
	CycleAdded: "read",
	CycleCreate: { act: ["CycleCreate"] },
	CycleEdit: { act: ["CycleEdit"] },
	CycleClose: {
		notYet: "where a cycle's unfinished issues go is asked of a person, on the cycle's page",
		role: "member",
	},
	ProjectChannels: "read",
	ThreadsMine: "read",
	ThreadReplySeen: { person: "Follow" },
	ThreadSeen: { person: "Follow" },
	StarSet: { person: "Star" },
	ViewSave: { person: "View" },
	IssueTemplates: "read",
	IssueTemplateSave: { act: ["IssueTemplateSave"] },
	IssueTemplateArchive: { act: ["IssueTemplateRemove"] },
	ViewRename: { person: "View" },
	ViewShare: { person: "View" },
	ViewEdit: { person: "View" },
	DashboardList: "read",
	DashboardGet: "read",
	QuestionAsk: "read",
	Usage: "read",
	DashboardCreate: { person: "Dashboard" },
	DashboardEdit: { person: "Dashboard" },
	AutomationList: "read",
	AutomationGlances: "read",
	AutomationsHere: "read",
	AutomationGet: "read",
	AutomationsPaused: "read",
	BuiltInRules: "read",
	TriageRules: "read",
	StaleRules: "read",
	StaleRuleCount: "read",
	Slas: "read",
	// a bot makes one from its chat with TaskAdd, on at once; its person's alone otherwise
	AutomationCreate: { act: ["AutomationCreate", "TaskAdd"] },
	// archiving, at the door; renaming, describing or moving one is on its page for now; a bot
	// stops the one it made with TaskRemove
	AutomationEdit: { act: ["AutomationArchive", "TaskRemove"] },
	// a bot re-drafts one it made from its chat with TaskChange: its words and its schedule
	AutomationSaveDraft: { act: ["AutomationSaveDraft", "TaskChange"] },
	// a person's alone, but for one made from a bot's chat: TaskAdd turns it on, TaskChange
	// resumes it (turnOnMadeByBot)
	AutomationTurnOn: { person: "TurnOnAutomation" },
	AutomationHandOver: { person: "TurnOnAutomation" },
	// it turns its automation on
	IssueRepeat: { person: "TurnOnAutomation" },
	AutomationHookMake: { person: "MakeAutomationHook" },
	AutomationSecretList: "read",
	AutomationSamples: "read",
	SecretAsks: "read",
	SecretAskDecline: { person: "AutomationSecret" },
	AutomationSecretRemove: { person: "AutomationSecret" },
	AutomationsPause: { person: "PauseAutomations" },
	BuiltInRuleSet: { person: "SetBuiltInRule" },
	// it turns its automation on
	TriageRuleAdd: { person: "TurnOnAutomation" },
	TriageRulesArrange: { person: "SetBuiltInRule" },
	TriageRuleRemove: { person: "SetBuiltInRule" },
	TriageTurns: { person: "SetBuiltInRule" },
	StaleRuleSet: { person: "SetBuiltInRule" },
	SlaKeep: { person: "SetBuiltInRule" },
	SlaDrop: { person: "SetBuiltInRule" },
	AutomationRunRetry: { person: "RetryRun" },
	AutomationRunAgain: { person: "RetryRun" },
	AutomationRunGet: "read",
	AutomationRunStop: { person: "StopRun" },
	AutomationRunTrace: "read",
	AutomationStepTest: "read",
	AutomationActionsOf: "read",
	AutomationRunList: "read",
	AutomationRunsWaiting: "read",
	AutomationRunsListed: "read",
	// a bot pauses one it made from its chat with TaskChange
	AutomationTurnOff: { act: ["AutomationTurnOff", "TaskChange"] },
	AutomationRunNow: { act: ["AutomationRun"] },
	TableList: "read",
	RowsOpen: "read",
	TableGet: "read",
	RowList: "read",
	RowsMovedSince: "read",
	RowGet: "read",
	RowCards: "read",
	TableCreate: { act: ["TableCreate"] },
	// archiving and restoring come through the door; renaming one and naming its project are a page's
	TableEdit: { act: ["TableArchive", "TableRestore"] },
	FieldAdd: { act: ["TableAddColumn"] },
	FieldEdit: { act: ["TableChangeColumn", "TableRemoveColumn", "TableRestoreColumn"] },
	TableViewChange: { act: ["TableAddView", "TableSetView", "TableRemoveView"] },
	RowAdd: { act: ["RowAdd"] },
	RowsPaste: { act: ["RowAdd"] },
	RowsPasteUndo: { person: "UndoLast" },
	RowCells: { act: ["RowSet"] },
	RowEdit: { act: ["RowArchive", "RowRestore"] },
	ViewDelete: { person: "View" },
	EmojiSet: { person: "Emoji" },
	WhiteboardItemAdd: { person: "LibraryItem" },
	WhiteboardItemRename: { person: "LibraryItem" },
	WhiteboardItemArchive: { person: "LibraryItem" },
	NotificationsSet: { person: "Notifications" },
	PreferencesSet: { person: "Preferences" },
	NoticeMark: { person: "Notice" },
	AutomationNoticeMark: { person: "Notice" },
	FollowSet: { person: "Follow" },

	CodeCommentAdd: {
		notYet: "comments on a session's lines are written on its changes page",
		role: "member",
	},
	CodeCommentEdit: {
		notYet: "comments on a session's lines are changed on its changes page",
		role: "member",
	},
	CodeViewed: {
		notYet: "which files a person has looked at is theirs to say, on the changes page",
		role: "member",
	},
	CodeEdit: {
		notYet: "a coding session is its person's own; bots start none in phase 1",
		role: "member",
	},
	FileAttach: { act: ["AttachFile"] },
	FileEdit: { notYet: "comes with files through the door", role: "member" },
	WorkspacePrefix: "read",
	WorkspacePrefixSet: {
		notYet:
			"a bot has no use to rename the workspace's issue keys: an admin changes them in Settings",
		role: "admin",
	},
	ContactEdit: {
		notYet: "contacts come from imports, which are people's; no bot use yet",
		role: "member",
	},
	Connections: "read",
	ConversationsOpened: "read",
	ConversationOpen: { person: "ChatWithBot" },
	ConnectionGet: "read",
	ConnectionStart: { person: "Connection" },
	ConnectionOffers: "read",
	ConnectionOfferTake: { person: "Connection" },
	ConnectionOfferDecline: { person: "Connection" },
	ConnectionConfirm: { person: "Connection" },
	ConnectionToolName: { person: "Connection" },
	ConnectionLabel: { person: "Connection" },
	ConnectionBringsOutside: { person: "Connection" },
	ConnectionAttach: { person: "Connection" },
	ToolPolicySet: { person: "Connection" },
	ConnectionReconnect: { person: "Connection" },
	ConnectionDisconnect: { person: "Connection" },
	StandingList: "read",
	StandingGrant: { person: "Standing" },
	StandingRevoke: { person: "Standing" },
} satisfies { readonly [rpc: string]: Reach }

export type Rpc = keyof typeof REACH

/** Check 2: an input naming a field of the stamp, at its top. */
const stampFree = (input: unknown) => {
	if (
		typeof input === "object" &&
		input !== null &&
		!Array.isArray(input) &&
		STAMP.some((field) => Object.hasOwn(input, field))
	) {
		throw refusal("StampNotYours")
	}
}

/**
 * Check 6: a read-only agent reads everything and may post; it changes nothing else. `get`
 * and `search` asked for csv are reads too: the same rows in another writing, and no file is made or kept.
 */
const writes = (actor: Actor, command: string, board: Known) => {
	if (
		actor.kind === "agent" &&
		command !== "MessagePost" &&
		board.bots.get(actor.by)?.mayWrite === false
	) {
		throw refusal("ReadOnlyAgent")
	}
}

/** What the gate reads of the board, on each call: the caller's role, and whether their agent may write. */
interface Known {
	readonly people: { readonly needs: (role: Role, actor: Actor) => void }
	readonly bots: { readonly get: (agent: string) => { readonly mayWrite: boolean } | undefined }
}

/** The least role a call needs: reading is a viewer's, and what an agent may do too, a member's. */
export const roleFor = (reach: Reach): Role =>
	reach === "read"
		? "viewer"
		: "act" in reach
			? "member"
			: "person" in reach
				? PERSON_ROLES[reach.person]
				: reach.role

/**
 * The gate for a screen's RPC, by its name: checks 3 and 6, and its person's role.
 * Check 2 is its schema's: a payload is decoded before it gets here, which drops any field it
 * doesn't declare, and none declares one of the stamp's (Gate.test.ts).
 */
export const admitRpc = (rpc: Rpc, actor: Actor, board: Known): void => {
	const reach: Reach = REACH[rpc]
	if (typeof reach === "object" && "person" in reach && actor.kind !== "person") {
		throw refusal("PeopleOnly")
	}
	board.people.needs(roleFor(reach), actor)
	if (reach !== "read") {
		writes(actor, rpc, board)
	}
}

/**
 * The gate for a door command: checks 2 and 6, before what may wait for a yes. Every door command
 * is one an agent may send; what part of it is a person's alone (undoing what others did, deciding
 * a suggestion) the board says, at the record.
 */
export const admitCommand = (
	command: Command,
	actor: Actor,
	input: unknown,
	board: Known,
	/** the coding session whose own key the call came with */
	code?: string,
): void => {
	stampFree(input)
	board.people.needs("member", actor)
	// a session's key changes nothing in kira; whether it starts another, or says more to one it started,
	// is its person's word on that session, which each of the two reads itself (CodeHelpers.ts)
	if (code === undefined || (command !== "CodeStart" && command !== "CodeSay")) {
		writes(actor, command, board)
	}
}
