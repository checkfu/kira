import { assert, describe, it } from "@effect/vitest"
import { Effect, Schema } from "effect"
import { RpcTest } from "effect/rpc"
import { Api } from "../src/Api.ts"
import { makeBoard } from "../src/Board.ts"
import type { Board } from "../src/Board.ts"
import { readable } from "../src/Channels.ts"
import { makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import type { REACH } from "../src/Gate.ts"
import { ACTOR_HEADER, AGENT_HEADER, handlers, PLAIN_HEADERS, served } from "../src/Handlers.ts"
import { isRefused } from "../src/Refused.ts"
import type { Refused } from "../src/Refused.ts"
import { rows } from "../src/Sql.ts"
import type { Actor } from "../src/Values.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// A direct conversation is the one thing in a workspace some members must not read: every
// channel is open. Ada and Bob have one; Cy is in the workspace and not in it. Every read of a
// channel or of what is said in one is a row below, and each row asks it as Cy, and as an agent
// acting for Cy: nothing of it comes back. A row asked as Bob too shows the check is not empty.

const ADA = "ada@example.com"
const BOB = "bob@example.com"
const CY = "cy@example.com"
const SECRET = "zebraplan"
const AGENT_OF_CY = `agent_${"d".repeat(32)}`
/** A bot hosted in kira, made by Bob: the workspace's, so it reads as itself even acting for Bob. */
const MAX = `agent_${"a".repeat(32)}`
const DIGEST = "a".repeat(64)

/** What the conversation is known by: none of it may reach Cy. */
const TELLS = [SECRET, "dm1", "said1", "said2", "file1"]

/** The reply under it: it links a doc everyone reads, so where that doc is mentioned holds it. */
const SECOND = `${SECRET} yes, see /doc/plan`

/** The kind of channel only its members read: a direct conversation, and nothing else. */
const KINDS = ["direct"] as const
type Kind = (typeof KINDS)[number]
const HELD: Record<Kind, string> = { direct: "a direct conversation" }

/** A name an agent might ask for: as secret as what is said in it. */
const TITLE = `${SECRET}-room`

/** The first thing said in it, to Cy (a direct conversation tells each of its people of all of it). */
const FIRST: Record<Kind, string> = { direct: `${SECRET} for @${CY}` }

const world = (kind: Kind = "direct") => {
	const sql = memory()
	const board = makeBoard(sql)
	board.people.join(ADA, "Ada", person(ADA, 1))
	for (const [email, name] of [
		[BOB, "Bob"],
		[CY, "Cy"],
	] as const) {
		board.people.invite(email, person(ADA, 1))
		board.people.join(email, name, person(email, 2))
	}
	board.bots.connect(AGENT_OF_CY, "Helper", person(CY, 3))
	board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(BOB, 3), null)
	board.hosted.made(MAX, { agent: "agent_host_1", vault: "vlt_1", keyDigest: "d1" }, 3)
	board.channels.create({ id: "general", title: "general" }, person(ADA, 4), "c0")
	// a doc everyone reads, which the reply in it links: DocMentionedIn
	board.docs.create({ id: "plan", title: "Roadmap" }, person(ADA, 4), "doc0")
	board.channels.start({ id: "dm1", with: [BOB] }, person(ADA, 5), "d0")
	board.messages.post(
		{ id: "said1", homeType: "channel", home: "dm1", body: FIRST[kind] },
		person(ADA, 6),
		"m1",
	)
	board.messages.post(
		{ id: "said2", homeType: "channel", home: "dm1", parent: "said1", body: SECOND },
		person(BOB, 7),
		"m2",
	)
	board.files.begin(
		{ id: "file1", name: `${SECRET}.png`, kind: "image/png", size: 10, digest: DIGEST },
		"blob1",
		person(ADA, 8),
	)
	board.files.attach("file1", "message", "said1", person(ADA, 8), "f1")
	board.pins.set("said1", true, person(ADA, 8), "pin0")
	board.emoji.set("said1", "👍", true, person(BOB, 9))
	// bob has read the thread under said1: a mark of his, on a message of a conversation cy is not in
	board.channels.threadSeen("said1", person(BOB, 10))
	return { sql, board }
}

const AS_CY = { headers: { [ACTOR_HEADER]: CY } }
const AS_CYS_AGENT = { headers: { [ACTOR_HEADER]: CY, [AGENT_HEADER]: AGENT_OF_CY } }
const AS_BOB = { headers: { [ACTOR_HEADER]: BOB } }
const AS_MAX_FOR_BOB = { headers: { [ACTOR_HEADER]: BOB, [AGENT_HEADER]: MAX } }
type As = { readonly headers: Readonly<Record<string, string>> }

const clientOf = (board: Board) =>
	Effect.suspend(() => RpcTest.makeClient(Api)).pipe(
		Effect.provide(served(Effect.sync(() => handlers(board, PLAIN_HEADERS)))),
	)
type Client = Effect.Success<ReturnType<typeof clientOf>>

/** A read that reaches a channel: asked as someone, its answer or its refusal. */
type Ask = (api: Client, as: As, board: Board) => Effect.Effect<unknown, Refused>

/**
 * Every RPC, each a row: `none` for one whose answer holds nothing of a channel or of what is said
 * in one, with why; or the read asked as Cy. A new RPC is a type error here until it has a row.
 */
/** A row: what an RPC holds of a channel. */
type Row = { readonly none: string } | { readonly ask: Ask; readonly bobSees?: true | "none" }

const ROWS = {
	Me: { none: "the caller themselves" },
	People: { none: "names and addresses" },
	Bots: { none: "bots" },
	BotNames: { none: "bots' names" },
	Pulse: { none: "a number: a direct post moves it, and tells nothing else" },
	IssueList: { none: "issues" },
	IssuePlace: { none: "issues' titles and numbers" },
	IssueCounts: { none: "counts of issues" },
	IssueGet: { none: "an issue and its own thread" },
	ActivityPage: { none: "what happened to an issue or a project" },
	IssueDelegation: {
		none: "which bot works on an issue, and how far it has got: an issue is no conversation",
	},
	ProjectList: { none: "projects" },
	ProjectGet: { none: "a project and its thread" },
	DocList: { none: "docs" },
	DocGet: { none: "a doc and its comments" },
	DocVersionGet: { none: "a doc's version" },
	DocEdits: { none: "a doc's edits" },
	// the reply in it links the doc "plan": where that doc is mentioned holds it for Bob alone
	DocMentionedIn: { ask: (api, as) => api.DocMentionedIn({ id: "plan" }, as), bobSees: true },
	DocSuggestions: { none: "a doc's suggestions" },
	CodePromptSearch: { none: "Original coding prompts are private to their author." },
	CodeList: { none: "sessions: none starts from a direct conversation (CodeStart)" },
	CodeGet: {
		ask: (api, as) => api.CodeGet({ id: "nosuch" }, as),
	},
	SessionPulls: { none: "the pull requests of sessions' branches" },
	PullsOpen: { none: "the pull requests of the projects' repositories" },
	PullGet: { none: "a pull request and what the code host says was written on it" },
	PullsToStart: { none: "the pull requests of a project's repository" },
	CodePullComments: {
		none: "what was written on a session's pull request: never a conversation's",
	},
	CodeNotes: { none: "comments on a session's lines: never a conversation's" },
	Search: { ask: (api, as) => api.Search({ text: SECRET, take: 50 }, as), bobSees: true },
	Refusals: { none: "the door's refusals" },
	BotTimeline: { none: "a bot's lines: no bot writes in a direct conversation" },
	Approvals: { none: "held commands" },
	ApprovalsPast: { none: "settled commands" },
	Machines: { none: "machines" },
	Channels: { ask: (api, as) => api.Channels({ archived: true }, as), bobSees: true },
	ProjectThreads: { none: "projects' threads" },
	MessageGet: { ask: (api, as) => api.MessageGet({ id: "said1" }, as), bobSees: true },
	ChannelGet: { ask: (api, as) => api.ChannelGet({ id: "dm1" }, as), bobSees: true },
	Stars: { none: "stars are issues and projects" },
	AutomationSecretList: { none: "the caller's own secrets, by name" },
	WhiteboardItems: { none: "shapes put aside to use again" },
	Views: { none: "saved views of issues" },
	IssueTemplates: { none: "issue templates" },
	NotificationsGet: { none: "the caller's settings" },
	PreferencesGet: { none: "the caller's settings" },
	InboxRead: { ask: (api, as) => api.InboxRead(undefined, as), bobSees: "none" },
	Following: { ask: (api, as) => api.Following({ type: "channel", id: "dm1" }, as) },
	Thread: {
		ask: (api, as) => api.Thread({ homeType: "channel", home: "dm1" }, as),
		bobSees: true,
	},
	ThreadPage: {
		ask: (api, as) => api.ThreadPage({ homeType: "channel", home: "dm1" }, as),
		bobSees: true,
	},
	ChannelPage: {
		ask: (api, as) => api.ChannelPage({ id: "dm1", from: { _tag: "Newest" }, way: "older" }, as),
		bobSees: true,
	},
	ChannelThread: {
		ask: (api, as) => api.ChannelThread({ id: "dm1", message: "said1" }, as),
		bobSees: true,
	},
	Attachments: { ask: (api, as) => api.Attachments({ homeType: "issue", home: "dm1" }, as) },
	Contacts: { none: "contacts" },
	Files: { ask: (api, as) => api.Files({ homeType: "message", home: "said1" }, as), bobSees: true },
	ChannelFiles: { ask: (api, as) => api.ChannelFiles({ id: "dm1" }, as), bobSees: true },
	SecretAsks: { none: "a bot's asks are personal: no conversation is involved" },
	SecretAskDecline: { none: "a bot's asks are personal: no conversation is involved" },
	ChannelUnseen: { ask: (api, as) => api.ChannelUnseen({ id: "dm1", message: "said1" }, as) },
	ChannelPins: { ask: (api, as) => api.ChannelPins({ id: "dm1" }, as), bobSees: true },
	PinSet: { ask: (api, as) => api.PinSet({ message: "said1", on: true, key: "pin1" }, as) },
	IssueFile: { none: "files an issue" },
	IssueEdit: { none: "edits an issue" },
	IssueEditMany: { none: "edits issues" },
	ProjectCreate: { none: "makes a project" },
	IssueCopy: { none: "an issue" },
	IssueReorder: { none: "an issue's place" },
	Milestones: { none: "a project's milestones: never a conversation's" },
	Cycles: { none: "the workspace's cycles: never a conversation's" },
	CycleAdded: { none: "issues put in a cycle, by id" },
	CycleCreate: { none: "makes a cycle" },
	CycleEdit: { none: "renames, moves or deletes a cycle" },
	CycleClose: { none: "closes a cycle and moves its issues" },
	MilestoneCreate: { none: "makes a milestone of a project" },
	MilestoneEdit: { none: "renames, moves or deletes a milestone" },
	AutomationSecretRemove: { none: "the caller's own secret" },
	ProjectEdit: { none: "edits a project" },
	DocCreate: { none: "makes a doc" },
	FileDuplicate: { none: "copies a file" },
	DesignGet: { none: "a design" },
	DesignEdit: { none: "a design" },
	DesignPaste: { none: "a design" },
	DesignVersions: { none: "a design" },
	DesignCompare: { none: "compares design frames" },
	DesignAgentEdits: { none: "a design" },
	DesignAgentEditsSeen: { none: "a design" },
	DesignRestore: { none: "a design" },
	DesignNameVersion: { none: "a design" },
	WhiteboardGet: { none: "a whiteboard" },
	WhiteboardChange: { none: "a whiteboard" },
	WhiteboardItemAdd: { none: "shapes put aside to use again" },
	WhiteboardItemRename: { none: "shapes put aside to use again" },
	WhiteboardItemArchive: { none: "shapes put aside to use again" },
	DocMove: { none: "a doc" },
	DocEdit: { none: "a doc" },
	DocSave: { none: "a doc" },
	DocBodyGet: { none: "a doc" },
	DocBodyEdit: { none: "a doc" },
	HunkAccept: { none: "a doc" },
	HunkReject: { none: "a doc" },
	DocSuggest: { none: "a doc" },
	SuggestionWithdraw: { none: "a doc" },
	LinkSet: { none: "links issues and projects" },
	Unlink: { none: "links issues and projects" },
	MessagePost: {
		ask: (api, as) =>
			api.MessagePost(
				{ message: { id: "late1", homeType: "channel", home: "dm1", body: "hi" }, key: "late" },
				as,
			),
	},
	MessageEdit: {
		ask: (api, as) =>
			api.MessageEdit({ id: "said1", field: "body", was: SECRET, to: "x", key: "e1" }, as),
	},
	AttachmentAttach: { none: "an issue's or project's links" },
	AttachmentEdit: { none: "an issue's or project's links" },
	Undo: {
		// the line that said the first message
		ask: (api, as, board) =>
			api.Undo({ seq: board.history("message", "said1")[0]?.seq ?? 0, key: "u1" }, as),
	},
	Join: { none: "joining" },
	BotDisconnect: { none: "bots" },
	BotSet: { none: "bots" },
	ScriptKeyMake: { none: "bots" },
	HostedBots: { none: "bots" },
	HostedBotsShared: { none: "bots" },
	HostedBotMake: { none: "bots" },
	HostedBotEdit: { none: "bots" },
	HostedBotCopy: { none: "bots" },
	BotFileGet: { none: "bots: a file holds no conversation" },
	BotFileLook: { none: "bots" },
	BotFileBring: { none: "bots" },
	BotNoteProposals: {
		none: "notes proposed for a bot: its person's alone, from teammates' conversations with it, never a direct conversation's",
	},
	BotSuggestions: { none: "what a bot suggests to its person" },
	BotSuggestionAnswer: { none: "what a bot suggests to its person" },
	MachineActPutBack: { none: "a file a bot wrote on its person's own computer" },
	BotCheckIn: { none: "bots" },
	BotCheckInSet: { none: "bots" },
	BotLearning: { none: "bots" },
	BotLearningSet: { none: "bots" },
	BotNoteProposalAnswer: { none: "notes proposed for a bot: its person's alone" },
	SharedNotesGet: { none: "what every bot here reads" },
	SharedNoteGet: { none: "what every bot here reads" },
	SharedNoteMake: { none: "what every bot here reads" },
	SharedNoteEdit: { none: "what every bot here reads" },
	SharedNoteArchive: { none: "what every bot here reads" },
	SharedNotePropose: { none: "what every bot here reads" },
	SharedNoteAnswer: { none: "what every bot here reads" },
	AboutMeSave: { none: "what every bot here reads" },
	SkillList: { none: "the workspace's skills" },
	SkillFileGet: { none: "the workspace's skills" },
	SkillGet: { none: "the workspace's skills" },
	SkillMake: { none: "the workspace's skills" },
	SkillEdit: { none: "the workspace's skills" },
	SkillArchive: { none: "the workspace's skills" },
	HostedBotSkills: { none: "bots" },
	BotChatHandoffs: { none: "a bot's chat: not a direct conversation" },
	BotChatHelpers: { none: "a bot's chat: not a direct conversation" },
	BotHelpersStop: { none: "a bot's chat: not a direct conversation" },
	BotKeysForget: { none: "bots" },
	BotPrograms: { none: "bots" },
	BotProgramAdd: { none: "bots" },
	BotProgramCheck: { none: "bots" },
	BotProgramConfirm: { none: "bots" },
	BotProgramRemove: { none: "bots" },
	HostedBotRemove: { none: "bots" },
	HostedBotVersions: { none: "bots" },
	HostedBotsRetired: { none: "bots" },
	HostedBotRestore: { none: "bots" },
	HostedBotDelete: { none: "bots" },
	HostedBotRetry: { none: "bots" },
	BotChats: { none: "chats with bots, which are not channels" },
	BotChatsMine: { none: "chats with bots" },
	BotReplyPins: { none: "personal references to bot replies, separate from channels" },
	BotReplyPin: { none: "a turn in a bot chat, separate from channel messages" },
	BotReplyReactions: { none: "marks on a bot's answers, separate from channels" },
	BotReplyReact: { none: "a mark on a bot's answer, separate from channel messages" },
	BotChatGet: { none: "chats with bots" },
	BotChatMade: { none: "chats with bots" },
	BotChatCosts: { none: "chats with bots" },
	BotSpend: { none: "bots" },
	BotChatStart: { none: "chats with bots" },
	BotChatEdit: { none: "chats with bots" },
	BotChatSeen: { none: "chats with bots" },
	BotUnread: { none: "bots" },
	BotPlacesGet: { none: "bots" },
	BotPlacesSet: { none: "bots" },
	BotsMuted: { none: "bots" },
	BotMute: { none: "bots" },
	BotVoices: { none: "bots" },
	BotVoiceSet: { none: "bots" },
	BotChatRetry: { none: "chats with bots" },
	BotNotes: {
		none: "a bot's notes: only its person reads them, and a bot is in no direct conversation, so none of one is in them",
	},
	BotNoteSearch: { none: "A bot's private notes never belong to a direct conversation." },
	BotNoteGet: {
		none: "a bot's notes: only its person reads them, and a bot is in no direct conversation, so none of one is in them",
	},
	BotNoteHistory: {
		none: "a bot's notes: only its person reads them, and a bot is in no direct conversation, so none of one is in them",
	},
	BotNoteSave: {
		none: "a bot's notes: only its person reads them, and a bot is in no direct conversation, so none of one is in them",
	},
	BotNoteDrop: {
		none: "a bot's notes: only its person reads them, and a bot is in no direct conversation, so none of one is in them",
	},
	BotNoteUndo: {
		none: "a bot's notes: only its person reads them, and a bot is in no direct conversation, so none of one is in them",
	},
	BotWatches: { none: "bots' watches; what they hear is below, not an RPC" },
	BotTemplates: { none: "bots' templates" },
	BotWatchAdd: { none: "bots' watches" },
	BotWatchCheck: { none: "bots' watches" },
	BotWatchPause: { none: "bots' watches" },
	BotWatchRunsIn: { none: "bots' watches" },
	BotWatchAddress: { none: "bots' watches" },
	BotWatchRemove: { none: "bots' watches" },
	ContactMirror: { none: "contacts" },
	MessageImport: {
		ask: (api, as) =>
			api.MessageImport(
				{
					message: {
						id: "in1",
						homeType: "channel",
						home: "dm1",
						body: "x",
						author: CY,
						postedAt: 1,
					},
					key: "i1",
				},
				as,
			),
	},
	IssuePurge: { none: "issues" },
	ProjectPurge: { none: "projects" },
	ProjectAllowTools: { none: "a person's yes to a connection" },
	DocPurge: { none: "docs" },
	DocDiscard: { none: "docs" },
	TableDiscard: { none: "tables" },
	ContactPurge: { none: "contacts" },
	GroupUndo: { ask: (api, as) => api.GroupUndo({ action: { undo: "prior" }, key: "g1" }, as) },
	GroupUndoPlan: { ask: (api, as) => api.GroupUndoPlan({ group: { from: 0, until: 100 } }, as) },
	GroupChanges: {
		ask: (api, as) => api.GroupChanges({ group: { from: 0, until: 100 } }, as),
		bobSees: true,
	},
	ImportList: { none: "imports" },
	ImportConfirm: { none: "imports" },
	ImportStop: { none: "imports" },
	GoBack: { none: "goes back on an issue or a project" },
	GoBackPlan: { none: "goes back on an issue or a project" },
	UndoLast: { none: "the caller's own last change" },
	WorkspaceSizeGet: { none: "how large the database is" },
	PersonRename: { none: "the caller's own name" },
	PersonInvite: { none: "people" },
	PersonWithdraw: { none: "people" },
	PersonRemove: { none: "people" },
	PersonEndSignIns: { none: "people" },
	PersonSetRole: { none: "people" },
	ApprovalAnswer: { none: "held commands" },
	MachineRename: { none: "machines" },
	MachineRevoke: { none: "machines" },
	CodeStart: {
		ask: (api, as) =>
			api.CodeStart(
				{
					session: {
						id: "s1",
						title: "x",
						machine: `machine_${"e".repeat(32)}`,
						harness: "acp",
					},
					key: "s1",
					askedIn: "said1",
				},
				as,
			),
	},
	CodeHost: { none: "sessions" },
	CodeRetry: { none: "sessions" },
	CodeResume: { none: "sessions" },
	ChannelCreate: { none: "makes a channel with a name" },
	PrivateChannelCreate: { none: "refused: every channel is open" },
	ChannelMemberAdd: {
		// Cy adding himself: refused, as to anyone not in it there is nothing to add to
		ask: (api, as) => api.ChannelMemberAdd({ id: "dm1", person: CY, key: "add-cy" }, as),
	},
	ChannelLeave: { ask: (api, as) => api.ChannelLeave({ id: "dm1", key: "leave" }, as) },
	Labels: { none: "the workspace's labels: never a conversation's" },
	LabelCreate: { none: "makes a label with a name and a colour" },
	LabelEdit: { none: "renames, recolours or archives a label" },
	DirectStart: {
		// Cy starting one with Bob opens their own, not Ada and Bob's
		ask: (api, as) => api.DirectStart({ direct: { id: "dm2", with: [BOB] }, key: "d2" }, as),
	},
	ChannelEdit: {
		ask: (api, as) =>
			api.ChannelEdit({ id: "dm1", field: "archived", was: false, to: true, key: "a1" }, as),
	},
	ChannelPurge: { ask: (api, as) => api.ChannelPurge({ id: "dm1", key: "p1" }, as) },
	ChannelMute: { ask: (api, as) => api.ChannelMute({ id: "dm1", on: true }, as) },
	ProjectChannels: { none: "a project's channels: a direct conversation names none" },
	ThreadsMine: { ask: (api, as) => api.ThreadsMine(undefined, as) },
	ThreadReplySeen: { ask: (api, as) => api.ThreadReplySeen({ top: "said1" }, as) },
	ThreadSeen: { ask: (api, as) => api.ThreadSeen({ type: "channel", id: "dm1" }, as) },
	StarSet: { none: "stars are issues and projects" },
	ViewSave: { none: "views" },
	IssueTemplateSave: { none: "issue templates" },
	IssueTemplateArchive: { none: "issue templates" },
	ViewRename: { none: "views" },
	ViewShare: { none: "views" },
	ViewEdit: { none: "views" },
	DashboardList: { none: "dashboards" },
	DashboardGet: { none: "dashboards" },
	QuestionAsk: { none: "questions read issues and sessions only (RECORD_VIEWS)" },
	Usage: { none: "sums of what models cost" },
	DashboardCreate: { none: "dashboards" },
	DashboardEdit: { none: "dashboards" },
	AutomationList: { none: "automations" },
	AutomationGlances: { none: "automations" },
	AutomationsHere: {
		ask: (api, as) => api.AutomationsHere({ on: "channel", record: "dm1" }, as),
	},
	AutomationGet: { none: "automations" },
	AutomationsPaused: { none: "automations" },
	AutomationCreate: { none: "automations" },
	AutomationEdit: { none: "automations" },
	AutomationSaveDraft: { none: "automations" },
	AutomationTurnOn: { none: "automations" },
	IssueRepeat: { none: "automations" },
	AutomationHookMake: { none: "automations" },
	AutomationSamples: { none: "what its webhook has delivered" },
	AutomationActionsOf: { none: "connections" },
	AutomationStepTest: { none: "runs: it compiles the graph a run is sent with" },
	AutomationsPause: { none: "automations" },
	BuiltInRules: { none: "automations" },
	BuiltInRuleSet: { none: "automations" },
	TriageRules: { none: "automations" },
	TriageRuleAdd: { none: "automations" },
	TriageRulesArrange: { none: "automations" },
	TriageRuleRemove: { none: "automations" },
	TriageTurns: { none: "automations" },
	StaleRules: { none: "automations" },
	StaleRuleCount: { none: "a count of issues" },
	StaleRuleSet: { none: "automations" },
	Slas: { none: "automations" },
	SlaKeep: { none: "automations" },
	SlaDrop: { none: "automations" },
	AutomationRunRetry: { none: "runs: none starts from a direct conversation (below)" },
	AutomationRunStop: { none: "runs" },
	AutomationRunGet: { none: "runs" },
	AutomationRunAgain: { none: "runs: none starts from a direct conversation (below)" },
	AutomationRunTrace: { none: "runs" },
	AutomationRunList: { none: "runs" },
	AutomationRunsWaiting: { none: "a count of runs" },
	AutomationRunsListed: { none: "runs" },
	AutomationTurnOff: { none: "automations" },
	AutomationHandOver: { none: "automations" },
	AutomationRunNow: { none: "automations" },
	TableList: { none: "tables" },
	RowsOpen: { none: "tables" },
	TableGet: { none: "tables" },
	RowList: { none: "tables" },
	RowsMovedSince: { none: "tables" },
	RowGet: { none: "tables" },
	RowCards: { none: "tables" },
	TableCreate: { none: "tables" },
	TableEdit: { none: "tables" },
	FieldAdd: { none: "tables" },
	FieldEdit: { none: "tables" },
	TableViewChange: { none: "tables" },
	RowAdd: { none: "tables" },
	RowsPaste: { none: "tables" },
	RowsPasteUndo: { none: "tables" },
	RowCells: { none: "tables" },
	RowEdit: { none: "tables" },
	ViewDelete: { none: "views" },
	EmojiSet: { ask: (api, as) => api.EmojiSet({ message: "said1", emoji: "🎉", on: true }, as) },
	NotificationsSet: { none: "the caller's settings" },
	PreferencesSet: { none: "the caller's settings" },
	NoticeMark: { none: "the caller's own notices" },
	AutomationNoticeMark: { none: "the caller's own notices" },
	FollowSet: { ask: (api, as) => api.FollowSet({ type: "channel", id: "dm1", on: true }, as) },
	CodeEdit: { none: "sessions" },
	CodePurge: { none: "sessions" },
	CodeCommentAdd: { none: "writes a comment on a session's lines" },
	CodeCommentEdit: { none: "changes or deletes a comment on a session's lines" },
	CodeViewed: { none: "a person's own mark on a session's file" },
	FileAttach: {
		ask: (api, as) =>
			api.FileAttach({ id: "nofile", homeType: "message", home: "said1", key: "fa" }, as),
	},
	FileEdit: {
		ask: (api, as) => api.FileEdit({ id: "file1", was: false, to: true, key: "fe" }, as),
	},
	ContactEdit: { none: "contacts" },
	WorkspacePrefix: { none: "the workspace's issue prefix: never a conversation's" },
	WorkspacePrefixSet: { none: "the workspace's issue prefix: never a conversation's" },
	Connections: { none: "connections" },
	ConversationsOpened: { none: "where the caller last was" },
	ConversationOpen: { none: "where the caller last was" },
	ConnectionGet: { none: "connections" },
	ConnectionStart: { none: "connections" },
	ConnectionOffers: { none: "a bot's offers are personal: no conversation is involved" },
	ConnectionOfferTake: { none: "a bot's offers are personal: no conversation is involved" },
	ConnectionOfferDecline: { none: "a bot's offers are personal: no conversation is involved" },
	ConnectionAttach: { none: "connections" },
	ConnectionConfirm: { none: "connections" },
	ConnectionToolName: { none: "connections" },
	ConnectionLabel: { none: "connections" },
	ConnectionBringsOutside: { none: "connections" },
	ToolPolicySet: { none: "connections" },
	ConnectionReconnect: { none: "connections" },
	ConnectionDisconnect: { none: "connections" },
	StandingList: { none: "standing approvals" },
	StandingGrant: { none: "standing approvals" },
	StandingRevoke: { none: "standing approvals" },
} satisfies { readonly [Rpc in keyof typeof REACH]: Row }

/** Whether anything the conversation is known by is in what came back. */
const tells = (answer: unknown) => {
	const text = JSON.stringify(answer, (_, value: unknown) =>
		value instanceof Error ? { name: value.name, message: value.message } : value,
	)
	return TELLS.filter((word) => text.includes(word))
}

/** The door, called by Cy's agent. */
const cysDoorCall: DoorCall = {
	actor: { by: AGENT_OF_CY, kind: "agent", for: CY, door: "mcp", at: 20 },
	link: (path) => `https://app.example${path}`,
	newId: (type) => `${type}_x`,
}

/** The reads that are no RPC, each asked of the board itself. */
const OTHER_READS: ReadonlyArray<
	readonly [string, (board: Board, sql: ReturnType<typeof memory>) => object]
> = [
	// the server's GET /api/files/:id
	["the file bytes route", (board) => board.files.bytesOf("file1", person(CY, 20))],
	[
		"a session's mentions (CodeGet's discussed)",
		(board) => board.messages.naming("/code/dm1", 20, CY),
	],
	["where a doc is mentioned (DocMentionedIn)", (board) => board.mentionsOfDoc("plan", CY)],
	["the door's search", (board) => board.messages.find(SECRET, 50, CY)],
	[
		"the door's search, as an agent of Cy's asks it",
		(board) => makeDoor(board).search({ text: SECRET }, cysDoorCall),
	],
	[
		"the door's search for every channel there is",
		(board) => makeDoor(board).search({}, cysDoorCall),
	],
	[
		"the door's get, by the channel's name",
		(board) => makeDoor(board).get({ channel: TITLE }, cysDoorCall),
	],
	[
		"the door's post, by the channel's name",
		(board) =>
			makeDoor(board).act(
				{ command: "MessagePost", input: { channel: TITLE, body: "hi" }, key: "dp" },
				cysDoorCall,
			),
	],
	["the door's activity", (board) => board.changesSince(undefined, 1000, CY)],
	["the room's seats and nudges", (board) => (board.channels.mayRead("dm1", CY) ? ["dm1"] : [])],
	["Cy's inbox: mentioned, and not told", (board) => board.notices.inbox(CY)],
	[
		"a bot's mentions: none for what is said in one",
		(_, sql) =>
			rows(sql, Schema.Struct({ message: Schema.String }), "SELECT message FROM bot_mentions"),
	],
	[
		"the history a person's own backup holds",
		(board) =>
			(board.backup(CY).tables["changes"] ?? []).filter((line) => line["type"] !== "person"),
	],
	[
		"what a person downloads as their own backup",
		(board) => {
			const lines = board.ownBackup(person(CY, 90))
			return (lines.next(90) ?? "")
				.split("\n")
				.filter((line) => !line.startsWith('{"table":"people"'))
		},
	],
	[
		"everything a person's own backup holds",
		(board) => {
			const { tables } = board.backup(CY)
			return {
				...tables,
				changes: (tables["changes"] ?? []).filter((line) => line["type"] !== "person"),
			}
		},
	],
]

for (const kind of KINDS) {
	describe(`${HELD[kind]}, to everyone not in it`, () => {
		for (const [rpc, row] of Object.entries<Row>(ROWS)) {
			if (!("ask" in row)) {
				continue
			}
			it.effect(
				`${rpc}: nothing of one reaches someone not in it, an agent acting for them, or a hosted bot`,
				() =>
					Effect.gen(function* () {
						for (const as of [AS_CY, AS_CYS_AGENT, AS_MAX_FOR_BOB]) {
							const { board } = world(kind)
							const before = board.pulse()
							const api = yield* clientOf(board)
							const got = yield* Effect.result(row.ask(api, as, board))
							const answer = got._tag === "Success" ? got.success : got.failure
							assert.deepStrictEqual(tells(answer), [], `${rpc} as ${JSON.stringify(as.headers)}`)
							// and it changed nothing of it
							const said = board.messages.thread("channel", "dm1")
							assert.deepStrictEqual(
								said.map((each) => `${each.id}:${each.body}:${each.archived}`),
								[`said1:${FIRST[kind]}:false`, `said2:${SECOND}:false`],
							)
							assert.isFalse(board.channels.get("dm1")?.archived ?? true)
							assert.isFalse(board.channels.mayRead("dm1", CY))
							assert.isAtLeast(board.pulse(), before)
						}
						if (row.bobSees !== undefined) {
							const { board } = world(kind)
							const api = yield* clientOf(board)
							const got = yield* Effect.result(row.ask(api, AS_BOB, board))
							assert.strictEqual(got._tag, "Success")
							const found = tells(got._tag === "Success" ? got.success : undefined)
							if (row.bobSees === true) {
								assert.isNotEmpty(found)
							} else {
								// the inbox lists nothing of it now, even for one in it
								assert.deepStrictEqual(found, [])
							}
						}
					}),
			)
		}

		for (const [name, read] of OTHER_READS) {
			it(`${name}: nothing of one`, () => {
				const { board, sql } = world(kind)
				let answer: object
				try {
					answer = read(board, sql)
				} catch (error) {
					if (!isRefused(error)) {
						throw error
					}
					answer = error
				}
				assert.deepStrictEqual(tells(answer), [], name)
			})
		}
	})
}

describe("direct conversations", () => {
	it("bob reads it all; the deployer's dump holds everything", () => {
		const { board } = world()
		assert.deepStrictEqual(
			board.channels.list(BOB).map((each) => [each.id, each.direct, each.members]),
			[
				["dm1", true, [ADA, BOB]],
				["general", false, []],
			],
		)
		assert.lengthOf(board.messages.find(SECRET, 50, BOB), 2)
		assert.isNotEmpty(tells(board.backup()))
		assert.isNotEmpty(tells(board.backup(BOB)))
		// the telling and the dump hold it; the inbox lists none of it now
		assert.deepStrictEqual(board.notices.inbox(BOB).entries, [])
	})

	it("one for each set of people, fixed, and one's own is one's notes", () => {
		const { board } = world()
		const again = board.channels.start({ id: "dm9", with: [ADA] }, person(BOB, 30), "again")
		assert.strictEqual(again.id, "dm1")
		const mine = board.channels.start({ id: "own", with: [CY] }, person(CY, 31), "own")
		assert.deepStrictEqual([mine.direct, mine.members], [true, [CY]])
		assert.throws(
			() => board.channels.start({ id: "x", with: ["nobody@example.com"] }, person(ADA, 32), "x"),
			"nobody@example.com is not in the workspace.",
		)
		assert.throws(
			() => board.channels.edit("dm1", "title", "dm1", "renamed", person(ADA, 33), "r"),
			"A direct conversation is named by its members",
		)
		// a bot is never in one, nor starts one
		const agent: Actor = { by: AGENT_OF_CY, kind: "agent", for: CY, door: "mcp", at: 34 }
		assert.throws(
			() => board.channels.start({ id: "y", with: [BOB] }, agent, "y"),
			"Only a person can do this",
		)
	})

	it("someone removed from the workspace stays in it for the others, named as before", () => {
		const { board } = world()
		board.people.remove(BOB, person(ADA, 40))
		assert.deepStrictEqual(board.channels.get("dm1")?.members, [ADA, BOB])
		assert.lengthOf(board.messages.thread("channel", "dm1"), 2)
		assert.isTrue(board.channels.mayRead("dm1", ADA))
	})

	it("a reaction, a read mark and a mute write no line of history: none is a record", () => {
		const { board } = world()
		const lines = board.changesSince(undefined, 1000, BOB).length
		board.emoji.set("said2", "🎉", true, person(ADA, 50))
		board.notices.seen("channel", "dm1", person(BOB, 52))
		board.channels.mute("dm1", true, person(ADA, 53))
		assert.strictEqual(board.changesSince(undefined, 1000, BOB).length, lines)
		// and what is a record of one is held back by it, line by line (HISTORY_IN_A_DIRECT)
		const types = (reader: string) => [
			...new Set(board.changesSince(undefined, 1000, reader).map((line) => line.type)),
		]
		assert.includeMembers(types(BOB), ["channel", "message", "file"])
		assert.deepStrictEqual(
			types(CY).filter((type) => ["message", "file"].includes(type)),
			[],
		)
		assert.notInclude(
			board.changesSince(undefined, 1000, CY).map((line) => line.record),
			"dm1",
		)
	})

	it("no automation hears what is said in one: a message trigger fires for a channel, not for it", () => {
		const { board } = world()
		board.automations.create({ id: "a1", title: "On every message" }, person(BOB, 60), "a1")
		const saved = board.automations.saveDraft(
			"a1",
			0,
			{
				trigger: { kind: "event", on: "message" },
				start: "think",
				steps: { think: { kind: "agent", prompt: "Read it.", next: null } },
				bot: MAX,
				budget: 200,
			},
			person(BOB, 61),
			"d1",
		)
		board.automations.turnOn("a1", 1, saved.digest, {}, person(BOB, 62), "on")
		board.messages.post(
			{ id: "said3", homeType: "channel", home: "dm1", body: `${SECRET} again` },
			person(BOB, 63),
			"m3",
		)
		assert.deepStrictEqual(board.automations.runs("a1"), [])
		board.messages.post(
			{ id: "open1", homeType: "channel", home: "general", body: "hello" },
			person(BOB, 64),
			"m4",
		)
		assert.deepStrictEqual(
			board.automations.runs("a1").map((run) => run.cause),
			[{ kind: "event", type: "message", record: "open1", field: "created" }],
		)
	})

	// asked again once a trigger could name which change starts it and what the message says
	it("no automation hears one whatever its trigger asks: a group's, an edit, a condition on its words", () => {
		const WORDS = `${SECRET}, word for word`
		const { board } = world()
		board.automations.create(
			{ id: "a1", title: "On any change to a message" },
			person(BOB, 60),
			"a1",
		)
		const saved = board.automations.saveDraft(
			"a1",
			0,
			{
				trigger: {
					kind: "event",
					on: "message",
					when: { kind: "any" },
					conditions: [{ field: "body", is: WORDS }],
				},
				start: "think",
				steps: { think: { kind: "agent", prompt: "Read {{trigger.body.body}}.", next: null } },
				bot: MAX,
				budget: 200,
			},
			person(BOB, 61),
			"d1",
		)
		board.automations.turnOn("a1", 1, saved.digest, {}, person(BOB, 62), "on")
		// a group conversation: three people, held back like two
		board.channels.start({ id: "dm2", with: [BOB, CY] }, person(ADA, 63), "g0")
		board.messages.post(
			{ id: "said3", homeType: "channel", home: "dm2", body: WORDS },
			person(ADA, 64),
			"m3",
		)
		// an edit of a direct conversation's message, to words the condition asks for
		board.messages.edit("said2", "body", SECOND, WORDS, person(BOB, 65), "e1")
		assert.deepStrictEqual(board.automations.runs("a1"), [])
		assert.deepStrictEqual(board.automations.work().start, [])
		// the same words said in the open start one
		board.messages.post(
			{ id: "open1", homeType: "channel", home: "general", body: WORDS },
			person(BOB, 66),
			"m4",
		)
		assert.deepStrictEqual(
			board.automations.runs("a1").map((run) => run.cause),
			[{ kind: "event", type: "message", record: "open1", field: "created" }],
		)
	})

	it("a hosted bot reads as itself, a person's own agent as the person", () => {
		const { board } = world()
		const at = 70
		assert.strictEqual(board.readerOf({ by: MAX, kind: "agent", for: BOB, door: "mcp", at }), MAX)
		// nor is an automation's run, whoever it runs as: its trace is every member's to read
		for (const actor of [
			{ by: AGENT_OF_CY, kind: "agent", for: CY, door: "mcp", at, run: "a1.1" },
			{ by: CY, kind: "person", for: CY, door: "mcp", at, run: "a1.1" },
		] as const) {
			assert.strictEqual(board.readerOf(actor), "run:a1.1")
		}
		assert.strictEqual(
			board.readerOf({ by: AGENT_OF_CY, kind: "agent", for: CY, door: "mcp", at }),
			CY,
		)
	})

	for (const kind of KINDS) {
		it(`the one rule is the SQL every read uses: ${HELD[kind]}`, () => {
			const { sql } = world(kind)
			const readableBy = (reader: string) =>
				rows(
					sql,
					Schema.Struct({ id: Schema.String }),
					`SELECT id FROM channels WHERE ${readable.channel()} ORDER BY id`,
					reader,
				).map((row) => row.id)
			assert.deepStrictEqual(
				[readableBy(ADA), readableBy(BOB), readableBy(CY)],
				[["dm1", "general"], ["dm1", "general"], ["general"]],
			)
		})
	}
})

/** The world, and a channel stored as private with Ada and Bob in it: Cy was never added. */
const stored = () => {
	const made = world()
	made.sql.run(
		`INSERT INTO channels (id, title, description, created_by, created_at, updated_at, private)
		VALUES ('old', ?, '', ?, 11, 11, 1)`,
		TITLE,
		ADA,
	)
	for (const member of [ADA, BOB]) {
		made.sql.run("INSERT INTO channel_members (channel, person) VALUES ('old', ?)", member)
	}
	made.board.messages.post(
		{ id: "oldsaid", homeType: "channel", home: "old", body: `${SECRET} in the open` },
		person(ADA, 12),
		"om1",
	)
	return made
}

describe("a channel stored as private, from before every channel was open", () => {
	it.effect("is listed, read and found by one never added, and answers as open", () =>
		Effect.gen(function* () {
			const { board } = stored()
			assert.isTrue(board.channels.mayRead("old", CY))
			const api = yield* clientOf(board)
			const listed = (yield* api.Channels({}, AS_CY)).find((each) => each.id === "old")
			assert.deepStrictEqual(
				[listed?.title, listed?.private, listed?.direct, listed?.members],
				[TITLE, false, false, []],
			)
			const got = yield* api.ChannelGet({ id: "old" }, AS_CY)
			assert.strictEqual(got.channel.private, false)
			assert.deepStrictEqual(
				board.messages.thread("channel", "old").map((each) => each.id),
				["oldsaid"],
			)
			// found by search: its message, and the channel by its name at the door
			assert.deepStrictEqual(
				board.messages.find(SECRET, 50, CY).map((each) => each.id),
				["oldsaid"],
			)
			assert.include(
				makeDoor(board)
					.search({}, cysDoorCall)
					.channels.map((each) => each.name),
				TITLE,
			)
			// an agent acting for Cy reads it too
			assert.isTrue(board.channels.mayRead("old", board.readerOf(cysDoorCall.actor)))
			// the direct conversation is still Ada and Bob's alone
			assert.isFalse(board.channels.mayRead("dm1", CY))
			assert.notInclude(
				(yield* api.Channels({}, AS_CY)).map((each) => each.id),
				"dm1",
			)
		}),
	)

	it.effect("adds nobody and leaves nothing: the old calls are told why in words", () =>
		Effect.gen(function* () {
			const { board } = stored()
			const api = yield* clientOf(board)
			for (const ask of [
				api.ChannelMemberAdd({ id: "old", person: CY, key: "add-cy" }, AS_BOB),
				api.ChannelLeave({ id: "old", key: "leave" }, AS_BOB),
			]) {
				const got = yield* Effect.result(ask)
				assert.deepStrictEqual(
					got._tag === "Failure" ? [got.failure.tag, got.failure.message] : "ran",
					[
						"BadInput",
						"Channels are open to everyone in the workspace: there is nobody to add, and nothing to leave.",
					],
				)
			}
			// the old call that made a private channel is refused too, and makes nothing open instead
			const made = yield* Effect.result(
				api.PrivateChannelCreate({ channel: { id: "p2", title: "hiring" }, key: "p2" }, AS_BOB),
			)
			assert.deepStrictEqual(
				made._tag === "Failure" ? [made.failure.tag, made.failure.message] : "ran",
				[
					"BadInput",
					"Every channel is open to everyone in the workspace: make an open channel, or start a direct conversation with the people you want.",
				],
			)
			assert.isUndefined(board.channels.get("p2"))
		}),
	)

	it("one put away says so to its own people, and to anyone else is still not there", () => {
		const { board } = world("direct")
		board.channels.edit("dm1", "archived", false, true, person(ADA, 50), "a50")
		const post = (by: string) => () =>
			board.messages.post(
				{ id: "late", homeType: "channel", home: "dm1", body: "Late" },
				person(by, 51),
				`late-${by}`,
			)
		assert.throws(post(BOB), "This channel is archived")
		assert.throws(post(CY), "There is no channel like that to post in")
	})

	it("a direct conversation has fixed people: nobody is added to one, nor leaves", () => {
		const { board } = world("direct")
		const fixed = "A direct conversation's people are fixed"
		assert.throws(() => board.channels.addMember("dm1", CY, person(ADA, 50), "k50"), fixed)
		assert.throws(() => board.channels.leave("dm1", person(ADA, 50), "l50"), fixed)
		assert.deepStrictEqual(board.channels.get("dm1")?.private, false)
	})

	it("leaves a channel everyone reads as it was", () => {
		const { board } = world()
		const general = board.channels.get("general")
		assert.deepStrictEqual(
			[general?.private, general?.direct, general?.members],
			[false, false, []],
		)
		for (const reader of [ADA, BOB, CY]) {
			assert.isTrue(board.channels.mayRead("general", reader))
		}
		assert.include(
			board.channels.list(CY).map((each) => each.id),
			"general",
		)
		// anyone posts there and finds what was said; it has no members to add or leave
		board.messages.post(
			{ id: "open1", homeType: "channel", home: "general", body: "open words" },
			person(CY, 60),
			"o1",
		)
		assert.lengthOf(board.messages.find("open words", 50, ADA), 1)
		const open = "Channels are open to everyone in the workspace"
		assert.throws(() => board.channels.addMember("general", CY, person(ADA, 61), "k61"), open)
		assert.throws(() => board.channels.leave("general", person(ADA, 61), "l61"), open)
		assert.deepStrictEqual(
			makeDoor(board).get({ channel: "general" }, cysDoorCall).channel?.name,
			"general",
		)
	})
})
