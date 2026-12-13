import { assert, describe, it } from "vitest"
import { Api } from "../src/Api.ts"
import { COMMANDS } from "../src/Door.ts"
import type { Command } from "../src/Door.ts"
import { PERSON_ONLY } from "../src/People.ts"
import type { PersonOnly } from "../src/People.ts"

/**
 * A screen and a bot send the same commands. Every RPC the screens use
 * is listed here as one of: a read; reachable through the door's `act`, by
 * the commands named; a person's alone, by its entry on the person-only
 * list; or not yet reachable, with why. A new RPC that is none of these
 * fails this test, so nothing reaches the screens that bots were simply
 * forgotten for.
 */
type Reach =
	| "read"
	| { readonly act: ReadonlyArray<Command> }
	| { readonly person: PersonOnly }
	| { readonly notYet: string }

/**
 * Door commands whose screen does the same through one of the server's own
 * routes rather than an RPC: what a screen sends to a session on the agents'
 * host goes to the host, not into the board.
 */
const BY_ROUTE: Partial<Record<Command, string>> = {
	CodeSay: "POST /api/code/sessions/:id/messages",
}

const REACH = {
	Me: "read",
	People: "read",
	Bots: "read",
	BotNames: "read",
	Pulse: "read",
	IssueList: "read",
	IssueCounts: "read",
	IssueGet: "read",
	ProjectList: "read",
	ProjectGet: "read",
	DocList: "read",
	DocGet: "read",
	DocVersionGet: "read",
	DocEdits: "read",
	DocSuggestions: "read",
	CodeList: "read",
	CodeGet: "read",
	CodeReviews: "read",
	Search: "read",
	Refusals: "read",
	Sessions: "read",
	SessionChanges: "read",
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
	InboxRead: "read",
	Following: "read",
	Thread: "read",
	Attachments: "read",
	Contacts: "read",
	Files: "read",
	Updates: "read",

	IssueFile: { act: ["IssueFile"] },
	IssueEdit: {
		act: [
			"IssueRename",
			"IssueDescribe",
			"IssueSetStatus",
			"IssueSetPriority",
			"IssueAssign",
			"IssueDelegate",
			"IssueArchive",
			"IssueRestore",
			"IssueSetProject",
			"IssueSetParent",
			"IssueMarkDuplicate",
			"IssueUnmarkDuplicate",
		],
	},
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
	DocCreate: { act: ["DocCreate", "DesignCreate"] },
	// a screen sends ops; an agent draws in HTML and names layers by id, on the same canvas
	DesignEdit: {
		act: [
			"DesignDraw",
			"DesignChange",
			"DesignRemove",
			"DesignMove",
			"DesignAddPage",
			"DesignRenamePage",
			"DesignSetToken",
		],
	},
	DesignPaste: { act: ["DesignDraw"] },
	DesignVersions: "read",
	DesignRestore: {
		notYet:
			"an agent takes its own edits back with Undo; choosing an older version is a person's for now",
	},
	DocEdit: { act: ["DocRename", "DocMove", "DocSetProject", "DocArchive", "DocRestore"] },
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
	UpdatePost: { act: ["ProjectPostUpdate"] },
	AttachmentAttach: { act: ["LinkAttach"] },
	AttachmentEdit: { act: ["LinkDetach"] },
	Undo: { act: ["Undo"] },
	SessionUndo: { act: ["UndoSession"] },

	Join: { person: "Join" },
	BotDisconnect: { person: "DisconnectBot" },
	BotSet: { person: "ChangeBot" },
	// a bot that lives in Kira is its person's to make, change and talk to: never another bot's
	HostedBots: "read",
	HostedBotMake: { person: "MakeBot" },
	HostedBotEdit: { person: "ChangeBot" },
	HostedBotRemove: { person: "DisconnectBot" },
	HostedBotRetry: { person: "ChangeBot" },
	BotChats: "read",
	BotChatGet: "read",
	BotChatStart: { person: "ChatWithBot" },
	BotChatRetry: { person: "ChatWithBot" },
	// what a bot does on its own: its person sets it on a screen, the bot itself at the door
	BotTasks: "read",
	BotTaskAdd: { act: ["TaskAdd"] },
	BotTaskEdit: { act: ["TaskChange"] },
	BotTaskRemove: { act: ["TaskRemove"] },
	IssueImport: { person: "ImportIssue" },
	ContactMirror: { person: "ImportIssue" },
	MessageImport: { person: "ImportIssue" },
	UpdateImport: { person: "ImportIssue" },
	IssuePurge: { person: "PurgeIssue" },
	ProjectPurge: { person: "PurgeProject" },
	DocPurge: { person: "PurgeDoc" },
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
	BackupTake: { person: "TakeBackup" },
	BackupRestore: { person: "TakeBackup" },
	SessionUndoPlan: { person: "UndoSession" },
	SessionReview: { person: "ReviewSession" },
	PersonInvite: { person: "ManagePeople" },
	PersonWithdraw: { person: "ManagePeople" },
	PersonRemove: { person: "ManagePeople" },
	ApprovalAnswer: { person: "AnswerApproval" },
	MachineRename: { person: "Machine" },
	MachineRevoke: { person: "Machine" },
	CodeStart: { act: ["CodeStart"] },
	CodeTerminal: { person: "Machine" },
	CodeHost: {
		notYet:
			"a bot starts a hosted session through the door once the door can ask the host for its run",
	},
	CodeRetry: { notYet: "trying a failed start again is its owner's, on the session's page" },
	ChannelCreate: { person: "Channel" },
	ChannelEdit: { person: "Channel" },
	ChannelPurge: { person: "Channel" },
	ChannelMute: { person: "Channel" },
	ProjectChannels: "read",
	ThreadsMine: "read",
	ThreadReplySeen: { person: "Follow" },
	ThreadSeen: { person: "Follow" },
	StarSet: { person: "Star" },
	ViewSave: { person: "View" },
	ViewRename: { person: "View" },
	ViewShare: { person: "View" },
	ViewEdit: { person: "View" },
	ErrorList: "read",
	ErrorGet: "read",
	DeployList: "read",
	DashboardList: "read",
	DashboardGet: "read",
	QuestionAsk: "read",
	DashboardCreate: { person: "Dashboard" },
	DashboardEdit: { person: "Dashboard" },
	AutomationList: "read",
	AutomationGlances: "read",
	AutomationGet: "read",
	AutomationsPaused: "read",
	AutomationCreate: { act: ["AutomationCreate"] },
	AutomationEdit: { notYet: "renaming or archiving an automation is on its page for now" },
	AutomationSaveDraft: { act: ["AutomationSaveDraft"] },
	AutomationTurnOn: { person: "TurnOnAutomation" },
	AutomationHookMake: { person: "MakeAutomationHook" },
	AutomationsPause: { person: "PauseAutomations" },
	AutomationRunRetry: { person: "RetryRun" },
	AutomationRunStop: { person: "StopRun" },
	AutomationRunTrace: { person: "ReadRunSteps" },
	AutomationRunsListed: "read",
	AutomationTurnOff: { act: ["AutomationTurnOff"] },
	AutomationRunNow: { act: ["AutomationRun"] },
	ErrorEdit: {
		notYet: "a door act to resolve or assign an error group comes with the errors screens",
	},
	TableList: "read",
	RowsOpen: "read",
	TableGet: "read",
	RowList: "read",
	RowGet: "read",
	RowCards: "read",
	TableCreate: { notYet: "a door act to make a table comes with the table screen (KIR-194)" },
	TableEdit: {
		notYet: "a door act to rename or archive a table comes with the table screen (KIR-194)",
	},
	FieldAdd: { notYet: "a door act to add a field comes with the table screen (KIR-194)" },
	FieldEdit: { notYet: "a door act to change a field comes with the table screen (KIR-194)" },
	RowAdd: { notYet: "a door act to add a row comes with the table screen (KIR-194)" },
	RowCells: { notYet: "a door act to write cells comes with the table screen (KIR-194)" },
	RowEdit: {
		notYet: "a door act to assign or archive a row comes with the table screen (KIR-194)",
	},
	ViewDelete: { person: "View" },
	EmojiSet: { person: "Emoji" },
	NotificationsSet: { person: "Notifications" },
	NoticeMark: { person: "Notice" },
	AutomationNoticeMark: { person: "Notice" },
	FollowSet: { person: "Follow" },

	CodeEdit: { notYet: "a coding session is its person's own; bots start none in phase 1" },
	FileAttach: { notYet: "the door takes no bytes yet, so a bot has no upload to attach" },
	FileEdit: { notYet: "comes with files through the door" },
	ContactEdit: { notYet: "contacts come from imports, which are people's; no bot use yet" },
	UpdateEdit: { act: ["UpdateRetract", "UpdateRestore"] },
} satisfies { readonly [rpc: string]: Reach }

describe("screens and bots share commands", () => {
	it("every RPC is a read, reachable through act, a person's alone, or listed as not yet", () => {
		const rpcs = [...Api.requests.keys()].toSorted()
		assert.deepStrictEqual(Object.keys(REACH).toSorted(), rpcs)
		const commands = new Set<string>(COMMANDS)
		const personOnly = new Set<string>(PERSON_ONLY)
		for (const [rpc, reach] of Object.entries<Reach>(REACH)) {
			if (typeof reach === "object" && "act" in reach) {
				assert.isTrue(
					reach.act.every((command) => commands.has(command)),
					rpc,
				)
			}
			if (typeof reach === "object" && "person" in reach) {
				assert.isTrue(personOnly.has(reach.person), rpc)
			}
		}
	})

	it("every door command serves some RPC: none reaches what the screens can't", () => {
		const served = new Set([
			...Object.values<Reach>(REACH).flatMap((reach) =>
				typeof reach === "object" && "act" in reach ? reach.act : [],
			),
			...Object.keys(BY_ROUTE),
		])
		assert.deepStrictEqual(
			COMMANDS.filter((command) => !served.has(command)),
			[],
		)
	})
})
