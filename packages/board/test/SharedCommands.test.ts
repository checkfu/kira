import { assert, describe, it } from "vitest"
import { Api } from "../src/Api.ts"
import { COMMANDS } from "../src/Door.ts"
import type { Command } from "../src/Door.ts"
import { PERSON_ONLY } from "../src/People.ts"
import type { PersonOnly } from "../src/People.ts"

/**
 * A screen and an agent send the same commands. Every RPC the screens use
 * is listed here as one of: a read; reachable through the door's `act`, by
 * the commands named; a person's alone, by its entry on the person-only
 * list; or not yet reachable, with why. A new RPC that is none of these
 * fails this test, so nothing reaches the screens that agents were simply
 * forgotten for.
 */
type Reach =
	| "read"
	| { readonly act: ReadonlyArray<Command> }
	| { readonly person: PersonOnly }
	| { readonly notYet: string }

const REACH = {
	Me: "read",
	People: "read",
	Agents: "read",
	AgentNames: "read",
	Pulse: "read",
	IssueList: "read",
	IssueCounts: "read",
	IssueGet: "read",
	ProjectList: "read",
	ProjectGet: "read",
	DocList: "read",
	DocGet: "read",
	DocVersionGet: "read",
	CodeList: "read",
	CodeGet: "read",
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
	DocCreate: { act: ["DocCreate"] },
	DocEdit: { act: ["DocRename", "DocMove", "DocSetProject", "DocArchive", "DocRestore"] },
	DocSave: { act: ["DocWrite"] },
	// an agent writes the text whole; the board turns it into the same ops on the same items
	DocBodyEdit: { act: ["DocWrite"] },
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
	AgentDisconnect: { person: "DisconnectAgent" },
	AgentSet: { person: "ChangeAgent" },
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
	ChannelCreate: { person: "Channel" },
	ChannelEdit: { person: "Channel" },
	ChannelPurge: { person: "Channel" },
	ThreadSeen: { person: "Follow" },
	StarSet: { person: "Star" },
	ViewSave: { person: "View" },
	ViewRename: { person: "View" },
	ViewDelete: { person: "View" },
	EmojiSet: { person: "Emoji" },
	NotificationsSet: { person: "Notifications" },
	NoticeMark: { person: "Notice" },
	FollowSet: { person: "Follow" },

	CodeEdit: { notYet: "a coding session is its person's own; agents start none in phase 1" },
	DesignEdit: {
		notYet: "agents see and draw a canvas through the door once it shows them one (WriteHtml)",
	},
	FileAttach: { notYet: "the door takes no bytes yet, so an agent has no upload to attach" },
	FileEdit: { notYet: "comes with files through the door" },
	ContactEdit: { notYet: "contacts come from imports, which are people's; no agent use yet" },
	UpdateEdit: { act: ["UpdateRetract", "UpdateRestore"] },
} satisfies { readonly [rpc: string]: Reach }

describe("screens and agents share commands", () => {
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
		const served = new Set(
			Object.values<Reach>(REACH).flatMap((reach) =>
				typeof reach === "object" && "act" in reach ? reach.act : [],
			),
		)
		assert.deepStrictEqual(
			COMMANDS.filter((command) => !served.has(command)),
			[],
		)
	})
})
