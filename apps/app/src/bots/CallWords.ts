import type { Command } from "@kira/board/DoorSchemas"
import { Option, Schema } from "effect"
import type { ToolCall } from "../ui/uicontext/components/ToolCallGroup.ts"

// What a bot's tool calls read as in its chat: what it is doing, or did, in a person's words,
// never the tool's own name. Kira's door has a handful of tools, and one of them (act) runs a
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
	IssueAssign: ["Assigning an issue", "Assigned an issue"],
	IssueDelegate: ["Delegating an issue", "Delegated an issue"],
	IssueSetLabels: ["Labeling an issue", "Labeled an issue"],
	IssueArchive: ["Archiving an issue", "Archived an issue"],
	IssueRestore: ["Restoring an issue", "Restored an issue"],
	IssueSetProject: ["Moving an issue to a project", "Moved an issue to a project"],
	IssueSetParent: ["Setting an issue's parent", "Set an issue's parent"],
	IssueLink: ["Linking issues", "Linked issues"],
	IssueUnlink: ["Unlinking issues", "Unlinked issues"],
	MessagePost: ["Posting a message", "Posted a message"],
	MessageEdit: ["Editing a message", "Edited a message"],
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
	ProjectPostUpdate: ["Posting a project update", "Posted a project update"],
	UpdateRetract: ["Taking back a project update", "Took back a project update"],
	UpdateRestore: ["Restoring a project update", "Restored a project update"],
	ProjectArchive: ["Archiving a project", "Archived a project"],
	ProjectRestore: ["Restoring a project", "Restored a project"],
	LinkAttach: ["Attaching a link", "Attached a link"],
	LinkDetach: ["Removing a link", "Removed a link"],
	DocCreate: ["Making a doc", "Made a doc"],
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
	DesignCreate: ["Making a design", "Made a design"],
	DesignDraw: ["Drawing in a design", "Drew in a design"],
	DesignChange: ["Changing a design", "Changed a design"],
	DesignRemove: ["Removing from a design", "Removed from a design"],
	DesignMove: ["Moving things in a design", "Moved things in a design"],
	DesignAddPage: ["Adding a page to a design", "Added a page to a design"],
	DesignRenamePage: ["Renaming a design's page", "Renamed a design's page"],
	DesignSetToken: ["Setting a design token", "Set a design token"],
	DesignSetTextStyle: ["Setting a text style", "Set a text style"],
	WhiteboardCreate: ["Making a whiteboard", "Made a whiteboard"],
	WhiteboardDraw: ["Drawing on a whiteboard", "Drew on a whiteboard"],
	WhiteboardEdit: ["Editing a whiteboard", "Edited a whiteboard"],
	WhiteboardRemove: ["Removing from a whiteboard", "Removed from a whiteboard"],
	WhiteboardMove: ["Moving things on a whiteboard", "Moved things on a whiteboard"],
	Undo: ["Undoing a change", "Undid a change"],
	UndoSession: ["Undoing today's changes", "Undid today's changes"],
	CodeStart: ["Starting a coding session", "Started a coding session"],
	CodeSay: ["Messaging a coding session", "Messaged a coding session"],
	AutomationCreate: ["Making an automation", "Made an automation"],
	AutomationSaveDraft: ["Saving an automation's draft", "Saved an automation's draft"],
	AutomationTurnOff: ["Turning off an automation", "Turned off an automation"],
	AutomationRun: ["Running an automation", "Ran an automation"],
	TaskAdd: ["Adding a task", "Added a task"],
	TaskChange: ["Changing a task", "Changed a task"],
	TaskRemove: ["Removing a task", "Removed a task"],
	WatchAdd: ["Adding a watch", "Added a watch"],
	WatchRemove: ["Removing a watch", "Removed a watch"],
}

/** The door's own tools, by name: act and act_many are said by what they run. */
const DOOR_WORDS = new Map<string, Said>([
	["whoami", ["Checking who it acts as", "Checked who it acts as"]],
	["search", ["Searching Kira", "Searched Kira"]],
	["get", ["Reading", "Read"]],
	["describe", ["Reading up on what it can do", "Read up on what it can do"]],
	["approvals", ["Checking what waits for a yes", "Checked what waits for a yes"]],
	["activity", ["Reading recent activity", "Read recent activity"]],
])

/** Other tools a bot is given, where its name alone would read badly. */
const OTHER_WORDS = new Map<string, Said>([["browser", ["Using the browser", "Used the browser"]]])

const isCommand = (name: string): name is Command => Object.hasOwn(COMMAND_WORDS, name)

/**
 * The door's tools. The agent service names a call by the tool's own name ("act"), and its
 * server apart; a bot's only server is Kira's door. An older name has the server in it.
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
const DOOR = /^mcp__kira__(.+)$/u
/** The agent service's tool that runs code, which calls the door's tools as `tools.mcp__kira__act(…)`. */
const CODE_TOOL = /^codemode$/iu
const DOOR_IN_CODE = /tools\.mcp__kira__(\w+)\s*\(/gu
/** The command an act in code names: `command: "IssueFile"`. */
const COMMAND_IN_CODE = /command\\?["']?\s*:\s*\\?["'`](\w+)/u
/** The agent service's own search among a bot's tools, for the one it needs. */
const TOOL_SEARCH = /tool/iu
/** Any other server's tool: its own name follows the server's. */
const SERVED = /^mcp__.+?__(.+)$/u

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
	mentions: Schema.optional(Schema.Unknown),
	reviews: Schema.optional(Schema.Unknown),
	commands: Schema.optional(Schema.Unknown),
})
const readInput = Schema.decodeUnknownOption(Schema.fromJsonString(Input))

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
			: input.reviews === true
				? "reviews waiting on a person"
				: "")
	)
}

/** How many commands an act_many call ran, when its input says. */
const commandCount = (target: string): number | null => {
	const commands = Option.getOrUndefined(readInput(target))?.commands
	return Array.isArray(commands) ? commands.length : null
}

/** A call's words, and what it acted on. */
export interface Saying {
	readonly said: Said
	readonly target: string
}

/** A search for tools by their names, such as "kira whoami act": every word is one of Kira's. */
const namesTools = (target: string) => {
	const words = target
		.toLowerCase()
		.split(/[\s,]+/u)
		.filter((word) => word !== "")
	return words.length > 0 && words.every((word) => word === "kira" || DOOR_NAMES.has(word))
}

/** A call's words and what it acted on, by the tool's name and its target as given. */
const saidOf = (tool: string, kind: ToolCall["kind"], target: string): Saying | null => {
	const door = DOOR.exec(tool)?.[1] ?? (DOOR_NAMES.has(tool) ? tool : undefined)
	if (door === "act") {
		// its target is the command it ran, said in its words
		const words = nameWords(target)
		return { said: isCommand(target) ? COMMAND_WORDS[target] : [words, words], target: "" }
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
	if (kind === "search" && (TOOL_SEARCH.test(tool) || namesTools(target))) {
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

/**
 * A call to the agent service's code tool, by the door's tools its code calls: one is said as
 * that tool's own call would be (an act by the command it names), several or none as code run.
 * The code is never shown.
 */
const codeSaid = (code: string): Saying => {
	const calls = [...code.matchAll(DOOR_IN_CODE)].map((found) => found[1] ?? "")
	const [only] = calls
	const one =
		calls.length === 1 && only !== undefined
			? saidOf(only, "other", COMMAND_IN_CODE.exec(code)?.[1] ?? "")
			: null
	return one !== null
		? { said: one.said, target: "" }
		: {
				said:
					calls.length > 1
						? ["Running a few steps in Kira", "Ran a few steps in Kira"]
						: ["Running some code", "Ran some code"],
				target: "",
			}
}

/** A call that hasn't finished: it is said as being done. */
const going = (call: ToolCall) => call.status === "running" || call.status === "queued"

/** Under a second, a step's time says nothing: "0s" reads as if it did not happen. */
const SAID_FROM = 1000

/**
 * A bot's call as its chat shows it, by the name of the tool it called (`tool`, from its event):
 * said by what it did, never by that name, and a target written out whole by what it names. A
 * call that took under a second shows no time.
 */
export const spoken = (call: ToolCall, tool: string | null = null): ToolCall => {
	const { duration, ...rest } = call
	const timed = duration === undefined || duration < SAID_FROM ? rest : { ...rest, duration }
	const name =
		tool ??
		(call.label !== undefined && call.label.startsWith("Called ")
			? call.label.slice("Called ".length)
			: null)
	const saying =
		name === null
			? null
			: CODE_TOOL.test(name)
				? codeSaid(call.target)
				: saidOf(name, call.kind, call.target)
	if (saying === null) {
		return { ...timed, target: targetWords(call.target) }
	}
	return { ...timed, label: going(call) ? saying.said[0] : saying.said[1], target: saying.target }
}
