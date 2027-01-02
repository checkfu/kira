import { an } from "@kira/board/Automations"
import { ASK_TOOL } from "@kira/board/CodeFeed"
import type { Command } from "@kira/board/DoorSchemas"
import type { Rpc } from "@kira/board/Gate"
import { Option, Schema } from "effect"
import type { ToolCall } from "../ui/uicontext/components/ToolCallGroup.ts"

// What a bot's tool calls read as in its chat: what it is doing, or did, in a person's words,
// never the tool's own name. kira's door has a handful of tools, and one of them (act) runs a
// command by its name: each is said here. Any other tool is said by its name made into words.

/** A call's words while it runs, and once it ran. */
export type Said = readonly [doing: string, did: string]

/** What each of the door's commands does, said as act runs it. */
const COMMAND_WORDS: Record<Command, Said> = {
	IssueFile: ["Filing an issue", "Filed an issue"],
	IssueRename: ["Renaming an issue", "Renamed an issue"],
	IssueDescribe: ["Writing an issue's description", "Wrote an issue's description"],
	IssueSetStatus: ["Changing an issue's status", "Changed an issue's status"],
	IssueSetPriority: ["Changing an issue's priority", "Changed an issue's priority"],
	IssueSetDue: ["Setting an issue's due date", "Set an issue's due date"],
	IssueSetEstimate: ["Setting an issue's estimate", "Set an issue's estimate"],
	IssueSetMilestone: ["Putting an issue in a milestone", "Put an issue in a milestone"],
	IssueSetCycle: ["Putting an issue in a cycle", "Put an issue in a cycle"],
	CycleCreate: ["Making a cycle", "Made a cycle"],
	CycleEdit: ["Changing a cycle", "Changed a cycle"],
	IssueTemplateSave: ["Keeping an issue template", "Kept an issue template"],
	IssueTemplateRemove: ["Removing an issue template", "Removed an issue template"],
	MilestoneCreate: ["Making a milestone", "Made a milestone"],
	MilestoneEdit: ["Changing a milestone", "Changed a milestone"],
	MilestoneRemove: ["Deleting a milestone", "Deleted a milestone"],
	IssueMove: ["Moving an issue in the manual order", "Moved an issue in the manual order"],
	IssueAssign: ["Assigning an issue", "Assigned an issue"],
	IssueDelegate: ["Delegating an issue", "Delegated an issue"],
	IssueSetLabels: ["Labeling an issue", "Labeled an issue"],
	LabelCreate: ["Making a label", "Made a label"],
	LabelRename: ["Renaming a label", "Renamed a label"],
	LabelArchive: ["Archiving a label", "Archived a label"],
	LabelRestore: ["Restoring a label", "Restored a label"],
	IssueArchive: ["Archiving an issue", "Archived an issue"],
	IssueRestore: ["Restoring an issue", "Restored an issue"],
	IssueSetProject: ["Moving an issue to a project", "Moved an issue to a project"],
	IssueSetParent: ["Setting an issue's parent", "Set an issue's parent"],
	IssueLink: ["Linking issues", "Linked issues"],
	IssueUnlink: ["Unlinking issues", "Unlinked issues"],
	MessagePost: ["Posting a message", "Posted a message"],
	MessageEdit: ["Editing a message", "Edited a message"],
	MessagePin: ["Changing a message's pin", "Changed a message's pin"],
	IssueMarkDuplicate: ["Marking an issue a duplicate", "Marked an issue a duplicate"],
	IssueUnmarkDuplicate: ["Unmarking a duplicate", "Unmarked a duplicate"],
	ProjectCreate: ["Making a project", "Made a project"],
	ProjectRename: ["Renaming a project", "Renamed a project"],
	ProjectDescribe: ["Writing a project's description", "Wrote a project's description"],
	ProjectSetStatus: ["Changing a project's status", "Changed a project's status"],
	ProjectSetPriority: ["Changing a project's priority", "Changed a project's priority"],
	ProjectSetLead: ["Setting a project's lead", "Set a project's lead"],
	ProjectSetStart: ["Setting a project's start date", "Set a project's start date"],
	ProjectSetTarget: ["Setting a project's target date", "Set a project's target date"],
	ProjectArchive: ["Archiving a project", "Archived a project"],
	ProjectRestore: ["Restoring a project", "Restored a project"],
	LinkAttach: ["Attaching a link", "Attached a link"],
	LinkDetach: ["Removing a link", "Removed a link"],
	AttachFile: ["Attaching a file", "Attached a file"],
	DocCreate: ["Making a doc", "Made a doc"],
	DesignCopyFile: ["Copying a design", "Copied a design"],
	WhiteboardCopyFile: ["Copying a whiteboard", "Copied a whiteboard"],
	DocWrite: ["Writing a doc", "Wrote a doc"],
	DocEditBlocks: ["Editing a doc", "Edited a doc"],
	DocSuggest: ["Suggesting changes to a doc", "Suggested changes to a doc"],
	SuggestionReject: ["Rejecting a suggestion", "Rejected a suggestion"],
	SuggestionWithdraw: ["Withdrawing a suggestion", "Withdrew a suggestion"],
	DocRename: ["Renaming a doc", "Renamed a doc"],
	DocMove: ["Moving a doc", "Moved a doc"],
	DocSetProject: ["Moving a doc to a project", "Moved a doc to a project"],
	DocArchive: ["Archiving a doc", "Archived a doc"],
	DocRestore: ["Restoring a doc", "Restored a doc"],
	TableCreate: ["Making a table", "Made a table"],
	TableAddColumn: ["Adding a column to a table", "Added a column to a table"],
	TableChangeColumn: ["Changing a table's column", "Changed a table's column"],
	TableRemoveColumn: ["Taking a column off a table", "Took a column off a table"],
	TableRestoreColumn: ["Bringing a column back", "Brought a column back"],
	TableAddView: ["Adding a view to a table", "Added a view to a table"],
	TableSetView: ["Changing a table's view", "Changed a table's view"],
	TableRemoveView: ["Taking a view off a table", "Took a view off a table"],
	RowAdd: ["Adding rows to a table", "Added rows to a table"],
	RowSet: ["Changing a row's cells", "Changed a row's cells"],
	TableArchive: ["Archiving a table", "Archived a table"],
	TableRestore: ["Restoring a table", "Restored a table"],
	RowArchive: ["Archiving a row", "Archived a row"],
	RowRestore: ["Restoring a row", "Restored a row"],
	DesignCreate: ["Making a design", "Made a design"],
	DesignDraw: ["Drawing in a design", "Drew in a design"],
	DesignCapture: ["Bringing a web page into a design", "Brought a web page into a design"],
	DesignChange: ["Changing a design", "Changed a design"],
	DesignDuplicate: ["Copying a layer of a design", "Copied a layer of a design"],
	DesignRemove: ["Removing from a design", "Removed from a design"],
	DesignPushToComponent: ["Pushing changes to the component", "Pushed changes to the component"],
	DesignDetach: ["Detaching an instance", "Detached an instance"],
	DesignResetSlots: ["Emptying an instance's slots", "Emptied an instance's slots"],
	DesignResetInstance: ["Resetting an instance", "Reset an instance"],
	DesignCombineVariants: ["Combining frames as variants", "Combined frames as variants"],
	DesignMove: ["Moving things in a design", "Moved things in a design"],
	DesignAddPage: ["Adding a page to a design", "Added a page to a design"],
	DesignRenamePage: ["Renaming a design's page", "Renamed a design's page"],
	DesignSetPageBackground: ["Coloring a design's page", "Colored a design's page"],
	DesignMovePage: ["Moving a page of a design", "Moved a page of a design"],
	DesignRemovePage: ["Removing a page of a design", "Removed a page of a design"],
	DesignSetToken: ["Setting a design token", "Set a design token"],
	DesignNameVersion: ["Labelling a design's version", "Labelled a design's version"],
	DesignShare: ["Asking to share a design", "Asked to share a design"],
	DesignUnshare: ["Turning off a design's public links", "Turned off a design's public links"],
	DesignDone: ["Finishing a design", "Finished with a design"],
	DesignSetFont: ["Setting a design's font", "Set a design's font"],
	DesignSetMotion: ["Setting a motion", "Set a motion"],
	DesignSetTextStyle: ["Setting a text style", "Set a text style"],
	WhiteboardCreate: ["Making a whiteboard", "Made a whiteboard"],
	WhiteboardDraw: ["Drawing on a whiteboard", "Drew on a whiteboard"],
	WhiteboardPlace: ["Putting a library item on a whiteboard", "Put a library item on a whiteboard"],
	WhiteboardEdit: ["Editing a whiteboard", "Edited a whiteboard"],
	WhiteboardRemove: ["Removing from a whiteboard", "Removed from a whiteboard"],
	WhiteboardMove: ["Moving things on a whiteboard", "Moved things on a whiteboard"],
	Undo: ["Undoing a change", "Undid a change"],
	UndoSession: ["Undoing today's changes", "Undid today's changes"],
	CodeStart: ["Starting a coding session", "Started a coding session"],
	CodeSay: ["Messaging a coding session", "Messaged a coding session"],
	CodeRun: ["Running a project's script", "Ran a project's script"],
	CodeStop: ["Stopping a coding session", "Stopped a coding session"],
	AutomationCreate: ["Making an automation", "Made an automation"],
	AutomationSaveDraft: ["Saving an automation's draft", "Saved an automation's draft"],
	AutomationTurnOff: ["Turning off an automation", "Turned off an automation"],
	AutomationArchive: ["Archiving an automation", "Archived an automation"],
	AutomationRun: ["Running an automation", "Ran an automation"],
	TaskAdd: ["Adding an automation", "Added an automation"],
	TaskSuggest: ["Suggesting an automation", "Suggested an automation"],
	WorkOffer: ["Offering to take an issue", "Offered to take an issue"],
	TaskChange: ["Changing an automation", "Changed an automation"],
	TaskRemove: ["Removing an automation", "Removed an automation"],
	WatchAdd: ["Adding a watch", "Added a watch"],
	WatchRemove: ["Removing a watch", "Removed a watch"],
	InstructionsSet: ["Updating what it should do", "Updated what it should do"],
	SelfSet: ["Changing its own settings", "Changed its own settings"],
	BotMake: ["Asking to make a bot", "Asked to make a bot"],
	BotChange: ["Asking to change another bot", "Asked to change another bot"],
	BotRetire: ["Asking to retire a bot", "Asked to retire a bot"],
	Handoff: ["Handing work to another bot", "Handed work to another bot"],
	HelpersStart: ["Splitting work among helpers", "Split work among helpers"],
	BotAsk: ["Asking a bot", "Asked a bot"],
	BotSay: ["Writing to a bot", "Wrote to a bot"],
	PictureMake: ["Making a picture", "Made a picture"],
	MachineRead: ["Reading a file on your computer", "Read a file on your computer"],
	MachineWrite: ["Writing a file on your computer", "Wrote a file on your computer"],
	MachineRun: ["Running a command on your computer", "Ran a command on your computer"],
	Remember: ["Keeping a note", "Kept a note"],
	Propose: ["Proposing a note", "Proposed a note"],
	Forget: ["Deleting a note", "Deleted a note"],
	Recall: ["Reading a note", "Read a note"],
	SkillPropose: ["Drafting a skill", "Drafted a skill"],
	ProposeShared: ["Proposing a shared note", "Proposed a shared note"],
	SecretAsk: ["Asking for a secret", "Asked for a secret"],
	ConnectionOffer: ["Offering to use an app", "Offered to use an app"],
}

/** The door's own tools, by name: act and act_many are said by what they run. */
const DOOR_WORDS = new Map<string, Said>([
	["whoami", ["Checking who it acts as", "Checked who it acts as"]],
	["search", ["Searching kira", "Searched kira"]],
	["get", ["Reading", "Read"]],
	["describe", ["Reading up on what it can do", "Read up on what it can do"]],
	["approvals", ["Checking what needs approval", "Checked what needs approval"]],
	["activity", ["Reading recent activity", "Read recent activity"]],
])

/** Other tools a bot is given, where its name alone would read badly. */
const OTHER_WORDS = new Map<string, Said>([
	["browser", ["Using the browser", "Used the browser"]],
	[ASK_TOOL, ["Asking you a question", "Asked you a question"]],
])

const isCommand = (name: string): name is Command => Object.hasOwn(COMMAND_WORDS, name)

/** Commands there are no more: a chat from when there were still says them. */
const PAST_COMMANDS: ReadonlyMap<string, Said> = new Map<string, Said>([
	["ProjectPostUpdate", ["Posting a project update", "Posted a project update"]],
	["UpdateRetract", ["Taking back a project update", "Took back a project update"]],
	["UpdateRestore", ["Restoring a project update", "Restored a project update"]],
])

/** A command's words, one from before too; undefined for a name that is no command. */
const commandWords = (name: string): Said | undefined =>
	isCommand(name) ? COMMAND_WORDS[name] : PAST_COMMANDS.get(name)

/**
 * The door's tools. The agent service names a call by the tool's own name ("act"), and its
 * server apart; a bot's only server is kira's door. An older name has the server in it, and so has
 * a coding tool's on a person's machine, in one of two shapes: there the door is "kira_session" in a
 * coding session, and was "kira" before; a bot's has a name of the bot's own.
 */
const DOOR_NAMES = new Set([
	"whoami",
	"search",
	"get",
	"describe",
	"act",
	"act_many",
	"approvals",
	"activity",
])
const DOOR = /^(?:mcp__kira(?:_session|_bot_[a-z0-9]+)?__|kira(?:_session|_bot_[a-z0-9]+)?: )(.+)$/u

/** Which of the door's tools a call is of, by any name it has; undefined for any other call. */
export const doorTool = (tool: string): string | undefined => {
	const name = DOOR.exec(tool)?.[1] ?? tool
	return DOOR_NAMES.has(name) ? name : undefined
}
/** The agent service's tool that runs code a bot writes. */
export const CODE_TOOL = /^codemode$/iu
/** The agent service's own search among a bot's tools, for the one it needs. */
const TOOL_SEARCH = /tool/iu
/** Any other server's tool: its own name follows the server's. */
const SERVED = /^mcp__.+?__(.+)$/u
/** A screen's edit of a record: "IssueEdit" edits an issue. */
const EDIT = /^(.+)Edit$/u

/**
 * A name made into words, for a tool with none of its own: "issues_list" and "IssuesList" both
 * read "Issues list".
 */
export const nameWords = (name: string): string => {
	const words = name
		.replaceAll(/([a-z0-9])([A-Z])/gu, "$1 $2")
		.replaceAll(/([A-Z])([A-Z][a-z])/gu, "$1 $2")
		.split(/[\s_.:/-]+/u)
		.filter((word) => word !== "")
		.map((word) => word.toLowerCase())
		.join(" ")
	return words === "" ? "Used a tool" : `${words.charAt(0).toUpperCase()}${words.slice(1)}`
}

/** The parts of a call's input that say what it acts on, when the agent service gave it whole. */
const Input = Schema.Struct({
	text: Schema.optional(Schema.Unknown),
	key: Schema.optional(Schema.Unknown),
	project: Schema.optional(Schema.Unknown),
	channel: Schema.optional(Schema.Unknown),
	doc: Schema.optional(Schema.Unknown),
	automation: Schema.optional(Schema.Unknown),
	code: Schema.optional(Schema.Unknown),
	title: Schema.optional(Schema.Unknown),
	name: Schema.optional(Schema.Unknown),
	conversation: Schema.optional(Schema.Unknown),
	mentions: Schema.optional(Schema.Unknown),
	commands: Schema.optional(Schema.Unknown),
})
const readInput = Schema.decodeUnknownOption(Schema.fromJsonString(Input))

/**
 * What each of the screens' own commands does, said as it runs: the ones a person sends that the
 * door's words don't name, or that a name made into words would say badly ("Table discard").
 */
const SCREEN_WORDS: ReadonlyMap<string, string> = new Map<Rpc, string>([
	["BotDisconnect", "Disconnecting an app"],
	["ScriptKeyMake", "Making a key for a script"],
	["HostedBotMake", "Making a bot"],
	["HostedBotEdit", "Changing a bot"],
	["HostedBotRemove", "Retiring a bot"],
	["HostedBotRestore", "Restoring a bot"],
	["HostedBotDelete", "Deleting a bot"],
	["HostedBotRetry", "Starting a bot again"],
	["SkillMake", "Writing a skill"],
	["SkillEdit", "Saving a skill"],
	["SharedNoteMake", "Writing a shared note"],
	["SharedNoteEdit", "Changing a shared note"],
	["SharedNoteArchive", "Putting a shared note away or back"],
	["SharedNoteAnswer", "Answering a proposed shared note"],
	["AboutMeSave", "Saving what your bots know of you"],
	["SkillArchive", "Putting a skill away or back"],
	["HostedBotSkills", "Changing a bot's skills"],
	["BotChatStart", "Starting a chat with a bot"],
	["BotMute", "Muting a bot"],
	["BotVoiceSet", "Choosing a bot's voice"],
	["BotChatRetry", "Retrying a chat"],
	["BotSuggestionAnswer", "Answering a suggestion"],
	["MachineActPutBack", "Putting a file back"],
	["BotHelpersStop", "Stopping a bot's helpers"],
	["BotKeysForget", "Forgetting a bot's key"],
	["BotProgramAdd", "Giving a bot a program"],
	["BotProgramCheck", "Checking a program"],
	["BotProgramConfirm", "Confirming a program's tools"],
	["BotProgramRemove", "Removing a program"],
	["BotCheckInSet", "Changing a check-in"],
	["BotLearningSet", "Changing whether a bot keeps what it learns"],
	["BotWatchAdd", "Adding a watch"],
	["BotWatchCheck", "Checking a watch"],
	["BotWatchPause", "Pausing a watch"],
	["BotWatchRemove", "Removing a watch"],
	["IssuePurge", "Erasing an issue"],
	["ProjectPurge", "Erasing a project"],
	["ProjectAllowTools", "Allowing a tool server in hosted sessions"],
	["DocSave", "Saving a doc"],
	["DocBodyEdit", "Writing a doc"],
	["DocDiscard", "Discarding a new doc"],
	["DocPurge", "Erasing a doc"],
	["HunkAccept", "Accepting a suggested change"],
	["HunkReject", "Turning down a suggested change"],
	["FileDuplicate", "Copying a file"],
	["DesignPaste", "Pasting into a design"],
	["DesignRestore", "Restoring an earlier version of a design"],
	["WhiteboardChange", "Changing a whiteboard"],
	["WhiteboardItemAdd", "Adding to the whiteboard library"],
	["WhiteboardItemRename", "Renaming an item of the whiteboard library"],
	["WhiteboardItemArchive", "Changing the whiteboard library"],
	["CodeHost", "Starting a coding session"],
	["CodeRetry", "Starting a coding session again"],
	["CodeResume", "Having a coding session go on after its plan's limit"],
	["CodeEdit", "Changing a coding session"],
	["GroupUndo", "Undoing a group of changes"],
	["ImportConfirm", "Starting an import"],
	["ImportStop", "Stopping an import"],
	["GoBack", "Going back to an earlier version"],
	["UndoLast", "Undoing your last change"],
	["PersonRename", "Changing their name"],
	["PersonInvite", "Inviting someone"],
	["PersonWithdraw", "Withdrawing an invitation"],
	["PersonSetRole", "Changing what someone may do"],
	["PersonRemove", "Removing someone from the workspace"],
	["PersonEndSignIns", "Deleting the sign-ins of a removed person's bots"],
	["BotSet", "Changing a bot's settings"],
	["ApprovalAnswer", "Answering an approval"],
	["MachineRename", "Renaming a machine"],
	["MachineRevoke", "Revoking a machine"],
	["DirectStart", "Starting a direct conversation"],
	["ChannelCreate", "Making a channel"],
	["PrivateChannelCreate", "Making a private channel"],
	["ChannelMemberAdd", "Adding someone to a channel"],
	["ChannelLeave", "Leaving a channel"],
	["ChannelMute", "Muting a channel"],
	["ChannelPurge", "Erasing a channel"],
	["LabelCreate", "Making a label"],
	["ConnectionStart", "Adding a connection"],
	["ConnectionOfferTake", "Giving a bot an app"],
	["ConnectionOfferDecline", "Answering a bot's offer to use an app"],
	["ConnectionConfirm", "Confirming a connection's tools"],
	["ConnectionToolName", "Confirming a tool by its name"],
	["ConnectionLabel", "Naming a connection's account"],
	["ConnectionBringsOutside", "Changing whether a connection brings in outside words"],
	["ToolPolicySet", "Setting a tool's policy"],
	["ConnectionReconnect", "Reconnecting a connection"],
	["ConnectionDisconnect", "Disconnecting a connection"],
	["StandingGrant", "Granting a standing approval"],
	["StandingRevoke", "Taking back a standing approval"],
	["StarSet", "Starring"],
	["FollowSet", "Following a thread"],
	["ViewSave", "Saving a view"],
	["ViewRename", "Renaming a view"],
	["ViewDelete", "Deleting a view"],
	["ViewShare", "Sharing a view"],
	["IssueTemplateSave", "Saving an issue template"],
	["IssueTemplateArchive", "Removing or restoring an issue template"],
	["DashboardCreate", "Making a dashboard"],
	["AutomationRunNow", "Running an automation"],
	["AutomationRunRetry", "Retrying an automation's run"],
	["AutomationRunStop", "Stopping an automation's run"],
	["AutomationTurnOn", "Turning on an automation"],
	["AutomationHandOver", "Handing over an automation"],
	["AutomationHookMake", "Making an automation's webhook"],
	["AutomationSecretRemove", "Removing a secret"],
	["AutomationsPause", "Pausing all automations"],
	["BuiltInRuleSet", "Changing a built-in rule"],
	["StaleRuleSet", "Changing a built-in rule"],
	["SlaKeep", "Changing a built-in rule"],
	["SlaDrop", "Changing a built-in rule"],
	["TableCreate", "Making a table"],
	["TableDiscard", "Discarding a new table"],
	["FieldAdd", "Adding a field to a table"],
	["FieldEdit", "Changing a table's field"],
	["TableViewChange", "Changing how a table is shown"],
	["RowAdd", "Adding a row"],
	["RowCells", "Changing a row's cells"],
	["NotificationsSet", "Changing your notifications"],
	["PreferencesSet", "Changing how the app is for you"],
	["NoticeMark", "Marking a notice"],
	["AutomationNoticeMark", "Marking an automation's notice"],
	["LinkSet", "Linking records"],
	["Unlink", "Unlinking records"],
	["MessageImport", "Importing messages"],
	["EmojiSet", "Reacting to a message"],
	["AttachmentAttach", "Attaching a link"],
	["FileAttach", "Attaching a file"],
	["ContactMirror", "Recording a contact"],
	["Join", "Joining the workspace"],
])

/**
 * A command the board refused, in the words a bot's chat says it with while it runs: "Changing an
 * issue's status". A screen's own command has its words too ("Discarding a new table"); another
 * screen's edit of a record ("IssueEdit") says which record; any other name is made into words.
 */
export const commandSaid = (command: string): string => {
	const said = commandWords(command)
	if (said !== undefined) {
		return said[0]
	}
	const screen = SCREEN_WORDS.get(command)
	if (screen !== undefined) {
		return screen
	}
	const edited = EDIT.exec(command)?.[1]
	if (edited === undefined) {
		return nameWords(command)
	}
	const thing = nameWords(edited).toLowerCase()
	return `Changing ${an(thing)}`
}

/**
 * What a call acted on, in words: an input the agent service could only give whole (an object
 * written out) is said by what it names, or not at all.
 */
export const targetWords = (target: string): string => {
	if (!target.trimStart().startsWith("{")) {
		return target
	}
	const input = Option.getOrUndefined(readInput(target))
	if (input === undefined) {
		// cut short, or not what it seemed: nothing in it reads as words
		return ""
	}
	const named = [
		input.text,
		input.key,
		input.project,
		input.channel,
		input.doc,
		input.automation,
		input.code,
		input.title,
		input.name,
	].find((value): value is string => typeof value === "string" && value.trim() !== "")
	return (
		named ??
		(input.mentions === true
			? "its mentions"
			: input.conversation === undefined
				? ""
				: "an earlier conversation")
	)
}

/** How many commands an act_many call ran, when its input says. */
const commandCount = (target: string): number | null => {
	const commands = Option.getOrUndefined(readInput(target))?.commands
	return Array.isArray(commands) ? commands.length : null
}

/** The command at the head of an act's input written out whole, which may be cut short further on. */
const COMMAND_FIRST = /^\s*\{\s*"command"\s*:\s*"([^"\\]*)"/u
const isWhole = (target: string): boolean => target.trimStart().startsWith("{")
/** The command an act ran: the agent service says it first, an agent on a machine in its input. */
const commandIn = (target: string): string | undefined =>
	isWhole(target) ? COMMAND_FIRST.exec(target)?.[1] : target.split(" ", 1)[0]

/** A call's words, and what it acted on. */
export interface Saying {
	readonly said: Said
	readonly target: string
}

/** A call's words and what it acted on, by the tool's name and its target as given. */
const saidOf = (tool: string, kind: ToolCall["kind"], target: string): Saying | null => {
	const door = DOOR.exec(tool)?.[1] ?? doorTool(tool)
	if (door === "act") {
		// its target is the command it ran, then what it was given: the command is said in its words
		const command = commandIn(target)
		if (command === undefined) {
			return { said: ["Making a change", "Made a change"], target: "" }
		}
		const words = nameWords(command)
		return { said: commandWords(command) ?? [words, words], target: "" }
	}
	if (door === "describe" && isCommand(target)) {
		const [doing] = COMMAND_WORDS[target]
		const what = `${doing.charAt(0).toLowerCase()}${doing.slice(1)}`
		return { said: [`Reading up on ${what}`, `Read up on ${what}`], target: "" }
	}
	if (door === "act_many") {
		const count = commandCount(target)
		return {
			said:
				count === null || count === 1
					? ["Making changes", "Made changes"]
					: [`Making ${count} changes`, `Made ${count} changes`],
			target: "",
		}
	}
	const known = door === undefined ? OTHER_WORDS.get(tool) : DOOR_WORDS.get(door)
	if (known !== undefined) {
		return { said: known, target: targetWords(target) }
	}
	if (kind === "search" && TOOL_SEARCH.test(tool)) {
		// what it searched for is tool names: nothing a person needs
		return { said: ["Looking for the right tool", "Looked for the right tool"], target: "" }
	}
	if (kind !== "other") {
		// the kind's own words say it: "Searched", "Ran", "Read"
		return null
	}
	const words = nameWords(door ?? SERVED.exec(tool)?.[1] ?? tool)
	return { said: [words, words], target: targetWords(target) }
}

/** A call to the agent service's code tool: said as code run, and its code never shown. */
const CODE_SAID: Saying = { said: ["Running some code", "Ran some code"], target: "" }

/** A call that hasn't finished: it is said as being done. */
const going = (call: ToolCall) => call.status === "running" || call.status === "queued"

/** Under a second, a step's time says nothing: "0s" reads as if it did not happen. */
const SAID_FROM = 1000

/** Where the agent service keeps a bot's skills: reading one is using it, and is said so. */
const SKILL_READ = /^\/mnt\/skills\/([^/]+)\/SKILL\.md$/u

/**
 * A bot's call as its chat shows it, by the name of the tool it called (`tool`, from its event):
 * said by what it did, never by that name, and a target written out whole by what it names. A
 * call that took under a second shows no time.
 */
export const spoken = (call: ToolCall, tool: string | null = null): ToolCall => {
	const { duration, ...rest } = call
	const timed = duration === undefined || duration < SAID_FROM ? rest : { ...rest, duration }
	const skill = call.kind === "read" ? SKILL_READ.exec(call.target.trim())?.[1] : undefined
	if (skill !== undefined) {
		return { ...timed, label: `${going(call) ? "Using" : "Used"} the skill ${skill}`, target: "" }
	}
	const name =
		tool ??
		(call.label !== undefined && call.label.startsWith("Called ")
			? call.label.slice("Called ".length)
			: null)
	const saying =
		name === null ? null : CODE_TOOL.test(name) ? CODE_SAID : saidOf(name, call.kind, call.target)
	if (saying === null) {
		return { ...timed, target: targetWords(call.target) }
	}
	// one that failed did not do it, so it never reads "Renamed a doc"; code that failed did run
	const did = !going(call) && (call.status !== "failed" || saying === CODE_SAID)
	return { ...timed, label: did ? saying.said[1] : saying.said[0], target: saying.target }
}

/**
 * A coding session's call as its page shows it: one of kira's own in the words above, any other as it
 * is. An agent there may title a command it runs as it likes, so of a call that ran something nothing
 * is left out: it is said in these words only where it names one of the door's commands, or beside
 * all it was given.
 */
export const spokenInSession = (call: ToolCall, tool: string | null): ToolCall => {
	const door = tool === null || !DOOR.test(tool) ? undefined : doorTool(tool)
	if (tool === null || door === undefined) {
		return call
	}
	// with no input to show, an agent says the tool's name again
	const target = call.target === tool ? "" : call.target
	const said = spoken({ ...call, kind: "other", target }, tool)
	if (call.kind !== "run" || target === "") {
		return said
	}
	const command = isWhole(target) ? commandIn(target) : undefined
	return door === "act"
		? command !== undefined && commandWords(command) !== undefined
			? said
			: call
		: isWhole(target) && command === undefined
			? { ...said, target }
			: call
}
