import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Result } from "effect"
import type { Schema } from "effect"
import { RpcTest } from "effect/rpc"
import { Api } from "../src/Api.ts"
import { makeBoard } from "../src/Board.ts"
import { answering, COMMANDS, makeDoor } from "../src/Door.ts"
import type { DoorCall } from "../src/Door.ts"
import { PERSONS_ONLY } from "../src/DoorSchemas.ts"
import type { Command } from "../src/DoorSchemas.ts"
import { PERSON_ONLY } from "../src/People.ts"
import { REACH } from "../src/Gate.ts"
import type { Reach } from "../src/Gate.ts"
import { ACTOR_HEADER, AGENT_HEADER, handlers, PLAIN_HEADERS, served } from "../src/Handlers.ts"
import { person } from "../src/Values.ts"
import { memory } from "./sqlite.ts"

// kira is for small teams: every member may do all the work there is, and an agent a member connects
// is that member; what is an admin's is Roles.test.ts's. This holds the rule where it is easiest to lose it, one command at a time. For each
// command the door has, and for the calls the screens send for the same things, Ada makes
// something. Then Ada's own agent, Ben (a member who did not make it) and Ben's agent each do the
// same to it, each in a world of its own. Ben's answer, and his agent's, must be the maker's,
// whatever it was. Where it is not, the case is in DIFFERENCES, with why, and nowhere else. A
// command the door gains has to be run here, or named in NOT_RUN with why, before this passes.

const ADA = "ada@example.com"
const BEN = "ben@example.com"
const ADA_BOT = `agent_${"a".repeat(32)}`
const BEN_BOT = `agent_${"b".repeat(32)}`
const NOW = 1_800_000_000_000

/** What a command is sent. */
type Input = Schema.Json

/** A world where Ada has made what the cases change. */
const world = () => {
	const board = makeBoard(memory())
	board.people.join(ADA, "Ada", person(ADA, 1))
	board.people.invite(BEN, person(ADA, 2))
	board.people.join(BEN, "Ben", person(BEN, 3))
	board.bots.connect(ADA_BOT, "Ada's agent", person(ADA, 4))
	board.bots.connect(BEN_BOT, "Ben's agent", person(BEN, 5))
	const made: Record<string, number> = {}
	const callOf = (by: string, owner: string): DoorCall => ({
		actor: { by, kind: "agent", for: owner, door: "mcp", at: NOW },
		link: (path) => `https://app.example${path}`,
		newId: (type) => `${type}_${(made[type] = (made[type] ?? 0) + 1)}`,
	})
	const door = makeDoor(board, false)
	const adaDoes = (command: Command, input: Input, key: string) =>
		door.act({ command, input, key }, callOf(ADA_BOT, ADA))
	adaDoes("ProjectCreate", { name: "Apollo" }, "m1")
	adaDoes("ProjectCreate", { name: "Gemini" }, "m2")
	adaDoes("LabelCreate", { name: "bug" }, "m3")
	adaDoes("LabelCreate", { name: "chore" }, "m4")
	adaDoes("IssueFile", { title: "Ship it", project: "Apollo" }, "m5")
	adaDoes("IssueFile", { title: "The parent" }, "m6")
	adaDoes("IssueFile", { title: "A second one" }, "m7")
	adaDoes("IssueRename", { issue: "KIR-1", title: "Ship it now" }, "m8")
	adaDoes("MessagePost", { issue: "KIR-1", body: "First words" }, "m9")
	adaDoes("DocCreate", { title: "Plan", markdown: "One\n\nTwo" }, "m10")
	adaDoes("MilestoneCreate", { project: "Apollo", name: "Beta" }, "m11")
	adaDoes("CycleCreate", { name: "Cycle 1", start: "2027-01-04", end: "2027-01-17" }, "m18")
	adaDoes("LinkAttach", { issue: "KIR-1", address: "https://example.com/spec" }, "m12")
	const table = adaDoes("TableCreate", { title: "Rows" }, "m13").table
	const tableId = table?.id ?? ""
	const row =
		adaDoes("RowAdd", { table: tableId, rows: [{ Name: "First" }] }, "m14").rows?.[0] ?? ""
	adaDoes("DesignCreate", { title: "Look" }, "m15")
	adaDoes("WhiteboardCreate", { title: "Sketch" }, "m16")
	// a message Ada wrote herself, which the screens' side changes
	board.messages.post(
		{ id: "message_p", homeType: "issue", home: "issue_1", body: "By Ada" },
		person(ADA, 20),
		"m17",
	)
	return { board, door, callOf, adaDoes, tableId, row }
}
type World = ReturnType<typeof world>

const issueId = (w: World, number: number) => w.board.issues.byNumber(number)?.id ?? ""
/** The message Ada's agent wrote at the door (a message of Ada's own is `message_p`). */
const messageId = () => "message_1"
const lastChange = (w: World) => w.board.history("issue", issueId(w, 1)).at(-1)?.seq ?? 0

interface DoorCase {
	readonly command: Command
	/** What it is sent, in a world where Ada made projects Apollo and Gemini, labels bug and chore, issues KIR-1 (in Apollo), KIR-2 and KIR-3, a message on KIR-1 and a doc. */
	readonly input: (w: World) => Input
	/** What Ada does first, which the command then follows. */
	readonly after?: (w: World) => void
}

const DOOR_CASES: ReadonlyArray<DoorCase> = [
	{ command: "IssueFile", input: () => ({ title: "Another" }) },
	{ command: "IssueRename", input: () => ({ issue: "KIR-1", title: "Renamed" }) },
	{ command: "IssueDescribe", input: () => ({ issue: "KIR-1", description: "Words" }) },
	{ command: "IssueSetStatus", input: () => ({ issue: "KIR-1", status: "in_progress" }) },
	{ command: "IssueSetPriority", input: () => ({ issue: "KIR-1", priority: "high" }) },
	{ command: "IssueSetDue", input: () => ({ issue: "KIR-1", due: "2027-01-05" }) },
	{ command: "IssueSetEstimate", input: () => ({ issue: "KIR-1", estimate: 3 }) },
	{ command: "IssueAssign", input: () => ({ issue: "KIR-1", assignee: BEN }) },
	{ command: "IssueSetLabels", input: () => ({ issue: "KIR-1", labels: ["bug"] }) },
	{ command: "LabelCreate", input: () => ({ name: "feature" }) },
	{ command: "LabelRename", input: () => ({ label: "bug", name: "defect" }) },
	{ command: "LabelArchive", input: () => ({ label: "bug" }) },
	{
		command: "LabelRestore",
		input: () => ({ label: "bug" }),
		after: (w) => w.adaDoes("LabelArchive", { label: "bug" }, "pre"),
	},
	{ command: "IssueArchive", input: () => ({ issue: "KIR-1" }) },
	{
		command: "IssueRestore",
		input: () => ({ issue: "KIR-1" }),
		after: (w) => w.adaDoes("IssueArchive", { issue: "KIR-1" }, "pre"),
	},
	{ command: "IssueSetProject", input: () => ({ issue: "KIR-1", project: "Gemini" }) },
	{ command: "IssueSetParent", input: () => ({ issue: "KIR-1", parent: "KIR-2" }) },
	{ command: "IssueLink", input: () => ({ issue: "KIR-1", kind: "blocks", to: "KIR-2" }) },
	{
		command: "IssueUnlink",
		input: () => ({ issue: "KIR-1", kind: "blocks", to: "KIR-2" }),
		after: (w) => w.adaDoes("IssueLink", { issue: "KIR-1", kind: "blocks", to: "KIR-2" }, "pre"),
	},
	{ command: "IssueMarkDuplicate", input: () => ({ issue: "KIR-3", of: "KIR-2" }) },
	{
		command: "IssueUnmarkDuplicate",
		input: () => ({ issue: "KIR-3" }),
		after: (w) => w.adaDoes("IssueMarkDuplicate", { issue: "KIR-3", of: "KIR-2" }, "pre"),
	},
	{ command: "IssueMove", input: () => ({ issue: "KIR-1", before: "KIR-2" }) },
	{ command: "MessagePost", input: () => ({ issue: "KIR-1", body: "More words" }) },
	{ command: "MessageEdit", input: () => ({ message: messageId(), body: "Edited words" }) },
	{ command: "ProjectCreate", input: () => ({ name: "Mercury" }) },
	{ command: "ProjectRename", input: () => ({ project: "Apollo", name: "Apollo 2" }) },
	{ command: "ProjectSetStatus", input: () => ({ project: "Apollo", status: "started" }) },
	{ command: "ProjectArchive", input: () => ({ project: "Apollo" }) },
	{
		command: "ProjectRestore",
		input: () => ({ project: "Apollo" }),
		after: (w) => w.adaDoes("ProjectArchive", { project: "Apollo" }, "pre"),
	},
	{ command: "DocCreate", input: () => ({ title: "Another doc" }) },
	{ command: "DocRename", input: () => ({ doc: "doc_1", title: "Plan 2" }) },
	{ command: "DocArchive", input: () => ({ doc: "doc_1" }) },
	{
		command: "DocRestore",
		input: () => ({ doc: "doc_1" }),
		after: (w) => w.adaDoes("DocArchive", { doc: "doc_1" }, "pre"),
	},
	{ command: "Undo", input: (w) => ({ change: lastChange(w) }) },
	{ command: "IssueTemplateSave", input: () => ({ name: "Bug report", priority: "high" }) },
	{
		command: "IssueTemplateRemove",
		input: () => ({ template: "Bug report" }),
		after: (w) => w.adaDoes("IssueTemplateSave", { name: "Bug report" }, "pre"),
	},
	{ command: "MilestoneCreate", input: () => ({ project: "Apollo", name: "Gamma" }) },
	{
		command: "MilestoneEdit",
		input: () => ({ project: "Apollo", milestone: "Beta", name: "Beta 2" }),
	},
	{ command: "MilestoneRemove", input: () => ({ project: "Apollo", milestone: "Beta" }) },
	{ command: "IssueSetMilestone", input: () => ({ issue: "KIR-1", milestone: "Beta" }) },
	{
		command: "CycleCreate",
		input: () => ({ name: "Cycle 2", start: "2027-01-18", end: "2027-01-31" }),
	},
	{ command: "IssueSetCycle", input: () => ({ issue: "KIR-1", cycle: "Cycle 1" }) },
	{ command: "CycleEdit", input: () => ({ cycle: "Cycle 1", end: "2027-01-16" }) },
	{ command: "ProjectDescribe", input: () => ({ project: "Apollo", description: "Words" }) },
	{ command: "ProjectSetPriority", input: () => ({ project: "Apollo", priority: "high" }) },
	{ command: "ProjectSetLead", input: () => ({ project: "Apollo", lead: BEN }) },
	{ command: "ProjectSetStart", input: () => ({ project: "Apollo", start: "2027-01-05" }) },
	{ command: "ProjectSetTarget", input: () => ({ project: "Apollo", target: "2027-02-05" }) },
	{
		command: "LinkAttach",
		input: () => ({ issue: "KIR-1", address: "https://example.com/other" }),
	},
	{ command: "LinkDetach", input: () => ({ issue: "KIR-1", address: "https://example.com/spec" }) },
	{ command: "DocMove", input: () => ({ doc: "doc_1", top: true }) },
	{ command: "DocSetProject", input: () => ({ doc: "doc_1", project: "Gemini" }) },
	{ command: "TableCreate", input: () => ({ title: "More rows" }) },
	{ command: "TableAddColumn", input: (w) => ({ table: w.tableId, name: "Notes", kind: "text" }) },
	{
		command: "TableChangeColumn",
		input: (w) => ({ table: w.tableId, column: "Name", name: "Title" }),
	},
	{
		command: "TableRemoveColumn",
		input: (w) => ({ table: w.tableId, column: "Spare" }),
		after: (w) =>
			w.adaDoes("TableAddColumn", { table: w.tableId, name: "Spare", kind: "text" }, "pre"),
	},
	{
		command: "TableRestoreColumn",
		input: (w) => ({ table: w.tableId, column: "Spare" }),
		after: (w) => {
			w.adaDoes("TableAddColumn", { table: w.tableId, name: "Spare", kind: "text" }, "pre")
			w.adaDoes("TableRemoveColumn", { table: w.tableId, column: "Spare" }, "pre2")
		},
	},
	{ command: "TableAddView", input: (w) => ({ table: w.tableId, name: "Mine" }) },
	{ command: "TableSetView", input: (w) => ({ table: w.tableId, name: "Every row" }) },
	{
		command: "TableRemoveView",
		input: (w) => ({ table: w.tableId, view: "Mine" }),
		after: (w) => w.adaDoes("TableAddView", { table: w.tableId, name: "Mine" }, "pre"),
	},
	{
		command: "MessagePin",
		input: () => ({ message: "message_c", pinned: true }),
		after: (w) => {
			w.board.channels.create({ id: "chn_pins", title: "pins" }, person(ADA, 21), "pre")
			w.board.messages.post(
				{ id: "message_c", homeType: "channel", home: "chn_pins", body: "Said here" },
				person(ADA, 22),
				"pre2",
			)
		},
	},
	{ command: "RowAdd", input: (w) => ({ table: w.tableId, rows: [{ Name: "Second" }] }) },
	{ command: "RowSet", input: (w) => ({ row: w.row, set: { Name: "Changed" } }) },
	{ command: "TableArchive", input: (w) => ({ table: w.tableId }) },
	{
		command: "TableRestore",
		input: (w) => ({ table: w.tableId }),
		after: (w) => w.adaDoes("TableArchive", { table: w.tableId }, "pre"),
	},
	{ command: "RowArchive", input: (w) => ({ row: w.row }) },
	{
		command: "RowRestore",
		input: (w) => ({ row: w.row }),
		after: (w) => w.adaDoes("RowArchive", { row: w.row }, "pre"),
	},
	{ command: "DesignCreate", input: () => ({ title: "Another look" }) },
	{ command: "DesignAddPage", input: () => ({ design: "doc_2", name: "Second page" }) },
	{ command: "WhiteboardCreate", input: () => ({ title: "Another sketch" }) },
	{ command: "DesignCopyFile", input: () => ({ design: "doc_2" }) },
	{ command: "WhiteboardCopyFile", input: () => ({ whiteboard: "doc_3" }) },
]

/** Commands the door has that are not run here, and why. Each is a gap this test says it has. */
const CANVAS =
	"A canvas is changed on the doc it belongs to, whose rule is the doc's (Docs.ts mayChange), which DocRename and DocArchive above run: a canvas for each op is not built here yet"
const OF_THE_AGENT =
	"Belongs to the agent itself (its notes, tasks, watches, instructions): nothing a maker made for another member to change"
const NEEDS_A_HOST =
	"Needs a bot that lives in kira, on an agents' host: its rules are in HostedBots.test.ts and SharedBots.test.ts"
const NEEDS_A_HOST_APP = "Talks to a bot that lives in kira, on an agents' host: BotAsks.test.ts"
const NOT_RUN: Readonly<Partial<Record<Command, string>>> = {
	IssueDelegate: NEEDS_A_HOST,
	AttachFile:
		"Attaches an upload of the caller's own, which the server makes from the bytes the agent named before the board runs it: its rules are in Files.test.ts and apps/server/test/AttachFile.test.ts",
	DocWrite:
		"Writes a doc's text directly; a bot its person doesn't trust writes only its own docs: Docs.test.ts",
	DocEditBlocks: "Same rule as DocWrite: Docs.test.ts",
	DocSuggest: "Same rule as DocWrite: Docs.test.ts",
	SuggestionReject:
		"Needs a suggestion made first: a person or its maker rejects (Suggestions.ts), Docs.test.ts",
	SuggestionWithdraw:
		"Needs a suggestion made first: only whoever made it withdraws it (Suggestions.ts), listed in RESTRICTED",
	DesignDraw: CANVAS,
	DesignCapture: CANVAS,
	DesignChange: CANVAS,
	DesignDuplicate: CANVAS,
	DesignRemove: CANVAS,
	DesignMove: CANVAS,
	DesignRenamePage: CANVAS,
	DesignSetPageBackground: CANVAS,
	DesignMovePage: CANVAS,
	DesignRemovePage: CANVAS,
	DesignSetToken: CANVAS,
	DesignSetFont: CANVAS,
	DesignNameVersion: CANVAS,
	DesignShare: CANVAS,
	DesignUnshare: CANVAS,
	DesignDone: CANVAS,
	DesignSetTextStyle: CANVAS,
	DesignSetMotion: CANVAS,
	DesignPushToComponent: CANVAS,
	DesignDetach: CANVAS,
	DesignResetSlots: CANVAS,
	DesignResetInstance: CANVAS,
	DesignCombineVariants: CANVAS,
	WhiteboardDraw: CANVAS,
	WhiteboardPlace: CANVAS,
	WhiteboardEdit: CANVAS,
	WhiteboardRemove: CANVAS,
	WhiteboardMove: CANVAS,
	UndoSession: "Puts back what an agent did on a day: its own, by its own key (DoorRun.ts)",
	CodeStart: NEEDS_A_HOST,
	CodeSay: "A session is its person's: ownedBy (CodeSessions.ts), CodeSessions.test.ts",
	CodeRun: "Same, and on its person's machine alone: CodeRunDoor.test.ts",
	CodeStop: "Only one the agent started itself: CodesDoor.test.ts",
	AutomationCreate: "An automation runs as a person: Automations.ts, Automations.test.ts",
	AutomationSaveDraft: "Same: Automations.test.ts",
	AutomationTurnOff: "Same: Automations.test.ts",
	AutomationArchive: "Same: Automations.test.ts",
	AutomationRun: "Same: Automations.test.ts",
	TaskSuggest: OF_THE_AGENT,
	WorkOffer: OF_THE_AGENT,
	TaskAdd: OF_THE_AGENT,
	TaskChange: OF_THE_AGENT,
	TaskRemove: OF_THE_AGENT,
	WatchAdd: OF_THE_AGENT,
	WatchRemove: OF_THE_AGENT,
	InstructionsSet: OF_THE_AGENT,
	SelfSet: OF_THE_AGENT,
	BotMake: OF_THE_AGENT,
	BotChange: OF_THE_AGENT,
	BotRetire: OF_THE_AGENT,
	SecretAsk: OF_THE_AGENT,
	ConnectionOffer: OF_THE_AGENT,
	Handoff: OF_THE_AGENT,
	HelpersStart: OF_THE_AGENT,
	BotAsk: NEEDS_A_HOST_APP,
	BotSay: NEEDS_A_HOST_APP,
	PictureMake: OF_THE_AGENT,
	MachineRead: OF_THE_AGENT,
	MachineWrite: OF_THE_AGENT,
	MachineRun: OF_THE_AGENT,
	Remember: OF_THE_AGENT,
	Forget: OF_THE_AGENT,
	Recall: OF_THE_AGENT,
	SkillPropose: OF_THE_AGENT,
	ProposeShared: OF_THE_AGENT,
	Propose: OF_THE_AGENT,
}

/** What one thing did: it ran, or the tag of its refusal. */
const doorOutcome = (w: World, as: "maker" | "memberAgent", given: DoorCase): string => {
	const who = as === "maker" ? w.callOf(ADA_BOT, ADA) : w.callOf(BEN_BOT, BEN)
	if (given.after !== undefined) {
		given.after(w)
	}
	const result = answering(() =>
		w.door.act({ command: given.command, input: given.input(w), key: "run" }, who),
	)
	return Result.isFailure(result) ? result.failure.refused : "ok"
}

/**
 * Where an answer is not the maker's: what each of the maker's agent and a member's agent (or, on
 * the screens, the maker, a member and a member's agent) gets, and why. A case not here must give
 * every one the maker's answer, and the maker's must be that it ran.
 */
interface Different {
	readonly answers: string
	readonly why: string
}
const DIFFERENCES = {
	"door:MessageEdit": {
		answers: "ok / NotYours",
		why: "A message's words are its writer's: only they change them (Messages.ts writtenBy). Nothing the owner said puts this under every member: a decision.",
	},
	"door:Undo": {
		answers: "ok / NotYours",
		why: "An agent undoes only what it changed itself, today (DoorRun.ts Undo); the screens' Undo lets any member. Nothing the owner said puts the door under that: a decision.",
	},
	"call:MessageEdit body": {
		answers: "ok / NotYours / NotYours",
		why: "A message's words are its writer's (Messages.ts writtenBy): a decision.",
	},
	"call:MessageEdit archived": {
		answers: "ok / NotYours / NotYours",
		why: "A message is taken down by who wrote it, or the person it was written for (Messages.ts writerOrTheirPerson): a decision.",
	},
} satisfies Readonly<Record<string, Different>>
const differenceOf = (name: string): Different | undefined =>
	Object.entries(DIFFERENCES).find(([each]) => each === name)?.[1]

describe("every member, at the door", () => {
	it("runs or names every door command", () => {
		const run = new Set<string>(DOOR_CASES.map((each) => each.command))
		const named = new Set<string>(Object.keys(NOT_RUN))
		assert.deepStrictEqual(
			COMMANDS.filter((command) => !run.has(command) && !named.has(command)),
			[],
		)
		assert.deepStrictEqual(
			[...run].filter((command) => named.has(command)),
			[],
		)
		assert.deepStrictEqual(
			[...named].filter((command) => !(COMMANDS as ReadonlyArray<string>).includes(command)),
			[],
		)
	})

	it("gives a member's agent the answer its maker's agent gets, but where listed", () => {
		const found: Record<string, string> = {}
		for (const given of DOOR_CASES) {
			const maker = doorOutcome(world(), "maker", given)
			const member = doorOutcome(world(), "memberAgent", given)
			const answers = `${maker} / ${member}`
			// a case that does not run for its maker proves nothing about anyone else
			assert.isTrue(
				maker === "ok" || differenceOf(`door:${given.command}`) !== undefined,
				`${given.command} does not run for its maker: ${maker}`,
			)
			if (maker !== member) {
				found[`door:${given.command}`] = answers
			}
		}
		assert.deepStrictEqual(
			found,
			Object.fromEntries(
				Object.entries(DIFFERENCES)
					.filter(([name]) => name.startsWith("door:"))
					.map(([name, each]) => [name, each.answers]),
			),
		)
		// a world of its own for each case and each of the two who send: it is slow, and a
		// reorganisation of the automations pushed it past the minute the suite allows
	}, 300_000)
})

// The same, on the screens' side: the calls the screens send for what the door does. Ada the maker,
// Ben a member who made nothing, and Ben's agent, which sends what Ben's page would, as Ben.

type Who = "maker" | "member" | "memberAgent"
const HEADERS: Readonly<Record<Who, { readonly headers: Record<string, string> }>> = {
	maker: { headers: { [ACTOR_HEADER]: ADA } },
	member: { headers: { [ACTOR_HEADER]: BEN } },
	memberAgent: { headers: { [ACTOR_HEADER]: BEN, [AGENT_HEADER]: BEN_BOT } },
}

const clientOf = (w: World) =>
	Effect.suspend(() => RpcTest.makeClient(Api)).pipe(
		Effect.provide(served(Effect.sync(() => handlers(w.board, PLAIN_HEADERS)))),
	)
type Client = Effect.Success<ReturnType<typeof clientOf>>
type Sent = { readonly headers: Record<string, string> }

interface CallCase {
	readonly call: string
	/** What is sent, in the same world as the door's. */
	readonly send: (
		api: Client,
		w: World,
		as: Sent,
	) => Effect.Effect<unknown, { readonly tag: string }>
	readonly after?: (w: World) => void
}
type Cell = string | number | boolean | null
/** One field of a row as it stands, as the screens send it back for `was`. */
const cellOf = (row: ReadonlyArray<readonly [string, unknown]>, field: string): Cell => {
	for (const [name, value] of row) {
		if (name === field) {
			return typeof value === "string" || typeof value === "number" || typeof value === "boolean"
				? value
				: null
		}
	}
	return null
}
const issueNow = (w: World, field: string): Cell =>
	cellOf(Object.entries(w.board.issues.get("issue_1") ?? {}), field)
const projectNow = (w: World, field: string): Cell =>
	cellOf(Object.entries(w.board.projects.get("project_1") ?? {}), field)
const changeIssue = (
	field:
		| "title"
		| "description"
		| "status"
		| "priority"
		| "assignee"
		| "project"
		| "parent"
		| "archived",
	to: string | boolean | null,
): CallCase => ({
	call: `IssueEdit ${field}`,
	send: (api, w, as) =>
		api.IssueEdit({ id: "issue_1", field, was: issueNow(w, field), to, key: "run" }, as),
})
const changeProject = (
	field: "title" | "description" | "status" | "priority" | "lead" | "archived",
	to: string | boolean | null,
): CallCase => ({
	call: `ProjectEdit ${field}`,
	send: (api, w, as) =>
		api.ProjectEdit({ id: "project_1", field, was: projectNow(w, field), to, key: "run" }, as),
})

const CALL_CASES: ReadonlyArray<CallCase> = [
	{
		call: "IssueFile",
		send: (api, _w, as) =>
			api.IssueFile({ issue: { id: "i_new", title: "Another" }, key: "run" }, as),
	},
	{
		call: "IssueCopy",
		send: (api, _w, as) => api.IssueCopy({ from: "issue_1", id: "i_copy", key: "run" }, as),
	},
	{
		call: "IssueReorder",
		send: (api, _w, as) => api.IssueReorder({ id: "issue_1", before: "issue_2", key: "run" }, as),
	},
	changeIssue("title", "Renamed"),
	changeIssue("description", "Words"),
	changeIssue("status", "in_progress"),
	changeIssue("priority", "high"),
	changeIssue("assignee", BEN),
	changeIssue("project", "project_2"),
	changeIssue("parent", "issue_2"),
	changeIssue("archived", true),
	{
		call: "ProjectCreate",
		send: (api, _w, as) =>
			api.ProjectCreate({ project: { id: "p_new", title: "Mercury" }, key: "run" }, as),
	},
	changeProject("title", "Apollo 2"),
	changeProject("description", "Words"),
	changeProject("status", "started"),
	changeProject("priority", "high"),
	changeProject("lead", BEN),
	changeProject("archived", true),
	{
		call: "LabelCreate",
		send: (api, _w, as) =>
			api.LabelCreate({ label: { id: "l_new", name: "feature" }, key: "run" }, as),
	},
	{
		call: "MessagePost",
		send: (api, _w, as) =>
			api.MessagePost(
				{ message: { id: "m_new", homeType: "issue", home: "issue_1", body: "More" }, key: "run" },
				as,
			),
	},
	{
		call: "MessageEdit body",
		send: (api, _w, as) =>
			api.MessageEdit(
				{ id: "message_p", field: "body", was: "By Ada", to: "Edited", key: "run" },
				as,
			),
	},
	{
		call: "MessageEdit archived",
		send: (api, _w, as) =>
			api.MessageEdit({ id: "message_p", field: "archived", was: false, to: true, key: "run" }, as),
	},
	{
		call: "DocCreate",
		send: (api, _w, as) =>
			api.DocCreate({ doc: { id: "d_new", title: "Another" }, key: "run" }, as),
	},
	{
		call: "DocEdit title",
		send: (api, _w, as) =>
			api.DocEdit({ id: "doc_1", field: "title", was: "Plan", to: "Plan 2", key: "run" }, as),
	},
	{
		call: "DocEdit archived",
		send: (api, _w, as) =>
			api.DocEdit({ id: "doc_1", field: "archived", was: false, to: true, key: "run" }, as),
	},
	{
		call: "LinkSet",
		send: (api, _w, as) =>
			api.LinkSet(
				{
					link: {
						sourceType: "issue",
						source: "issue_1",
						kind: "blocks",
						targetType: "issue",
						target: "issue_2",
					},
					key: "run",
				},
				as,
			),
	},
	{ call: "Undo", send: (api, w, as) => api.Undo({ seq: lastChange(w), key: "run" }, as) },
]

/** What one call did: it ran, or the tag it was refused with. */
const callOutcome = (given: CallCase, as: Who) =>
	Effect.gen(function* () {
		const w = world()
		const api = yield* clientOf(w)
		if (given.after !== undefined) {
			given.after(w)
		}
		const result = yield* Effect.result(given.send(api, w, HEADERS[as]))
		return Result.isFailure(result) ? result.failure.tag : "ok"
	})

const RPCS_ACT = Object.entries<Reach>(REACH).flatMap(([name, reach]) =>
	typeof reach === "object" && "act" in reach ? [{ name, commands: reach.act }] : [],
)

describe("every member, on the screens", () => {
	it("covers every call that changes something: run here, or by commands the door cases run", () => {
		const callsRun = new Set(CALL_CASES.map((each) => each.call.split(" ")[0]))
		const doorRun = new Set<string>([
			...DOOR_CASES.map((each) => each.command),
			...Object.keys(NOT_RUN),
		])
		assert.deepStrictEqual(
			RPCS_ACT.filter(
				({ name, commands }) =>
					!callsRun.has(name) && !commands.every((command) => doorRun.has(command)),
			).map(({ name }) => name),
			[],
		)
	})

	it.effect(
		"gives a member and their agent the answer the maker gets, but where listed",
		() =>
			Effect.gen(function* () {
				const found: Record<string, string> = {}
				for (const given of CALL_CASES) {
					const maker = yield* callOutcome(given, "maker")
					const member = yield* callOutcome(given, "member")
					const agent = yield* callOutcome(given, "memberAgent")
					assert.isTrue(
						maker === "ok" || differenceOf(`call:${given.call}`) !== undefined,
						`${given.call} does not run for its maker: ${maker}`,
					)
					if (maker !== member || maker !== agent) {
						found[`call:${given.call}`] = `${maker} / ${member} / ${agent}`
					}
				}
				assert.deepStrictEqual(
					found,
					Object.fromEntries(
						Object.entries(DIFFERENCES)
							.filter(([name]) => name.startsWith("call:"))
							.map(([name, each]) => [name, each.answers]),
					),
				)
			}),
		// a world of its own for each case and each of the three who send: it is slow, and a
		// reorganisation of the automations pushed it past the minute the suite allows
		300_000,
	)
})

// What is different today, as the code has it. Four lists: what only a person does (never an
// agent), what a shared bot does only for its own person, every place the code refuses someone for
// whose it is, and the two rules of the door that hold agents apart from persons.

/** Each operation only a person does, and why. `ask` marks one with no reason on record beyond the code. */
const PERSON_ONLY_WHY: Readonly<
	Record<(typeof PERSON_ONLY)[number], { readonly why: string; readonly ask?: true }>
> = {
	Join: { why: "joining is as yourself: an address and a name" },
	Rename: { why: "a person's own name" },
	ConnectBot: { why: "an agent does not connect agents, or give itself reach" },
	DisconnectBot: { why: "an agent does not retire agents, or bring one back" },
	ChangeBot: {
		why: "an agent's settings, trust and spending are its person's; no agent changes its own",
	},
	MakeBot: { why: "making a bot that lives here spends its person's money" },
	ChatWithBot: { why: "a chat with a bot is a person's, as its notes and tasks are the bot's" },
	UndoLast: { why: "'undo the last thing I did' is a person's button, on their own changes" },
	ImportIssue: {
		why: "bringing in other trackers' records is an import: a person's, and it keeps their dates",
	},
	Import: { why: "an import writes in bulk from outside: a person's" },
	TakeBackup: {
		why: "a backup holds everything its person may read, and a restore replaces the workspace",
	},
	PurgeProject: { why: "erasing for good cannot be undone: a person, not an agent" },
	PurgeDoc: { why: "erasing for good cannot be undone: a person, not an agent" },
	DocDiscard: { why: "erasing for good cannot be undone: a person, not an agent" },
	TableDiscard: { why: "erasing for good cannot be undone: a person, not an agent" },
	PurgeIssue: { why: "erasing for good cannot be undone: a person, not an agent" },
	PurgeContact: { why: "erasing for good cannot be undone: a person, not an agent" },
	PurgeChannel: { why: "erasing for good cannot be undone: a person, not an agent" },
	Star: { why: "a person's own marks: what they starred" },
	View: { why: "a person's own saved views, and the ones they share", ask: true },
	Emoji: { why: "a person's reaction to a message", ask: true },
	Notice: { why: "a person's own inbox: what they read" },
	Follow: { why: "a person's own follows and what they have seen" },
	Notifications: { why: "a person's own notification settings" },
	Preferences: { why: "how the app is for one person: the keys they changed" },
	PurgeSession: { why: "erasing a session for good cannot be undone: a person, not an agent" },
	UndoGroup: {
		why: "putting back a group of changes at once is a person's, after reading the plan",
	},
	GoBack: {
		why: "going back to an earlier version of a record is a person's, after reading the plan",
	},
	AnswerApproval: { why: "an agent cannot answer the yes it waits for" },
	ManagePeople: { why: "inviting, withdrawing and what someone may do are a person's, an admin" },
	RemovePerson: { why: "leaving is a person's; removing someone else, an admin's" },
	Machine: { why: "a person's own machine: its name, revoking it, a terminal on it" },
	Channel: {
		why: "channels are rooms for people: agents write in them and make or change none (Channels.ts says so)",
		ask: true,
	},
	AcceptHunk: { why: "taking an agent's suggested change is the person's yes" },
	Dashboard: { why: "a dashboard is a person's to make and change", ask: true },
	TurnOnAutomation: { why: "what runs by itself, as a person, is turned on by that person" },
	MakeAutomationHook: {
		why: "a hook's address is a secret that runs an automation: a person makes it",
	},
	AutomationSecret: {
		why: "an automation's secrets are what a person put in: an agent asks for one, a person gives it",
	},
	PauseAutomations: { why: "pausing every automation is a person's" },
	SetBuiltInRule: {
		why: "the triage, stale and time-limit rules act on everyone's issues: a person sets them",
		ask: true,
	},
	RetryRun: { why: "running an automation again spends and acts as a person" },
	StopRun: { why: "stopping a run is a person's" },
	RunDry: { why: "a rehearsal of an automation, as a person" },
	Connection: {
		why: "connecting a service and its tools' policy is a person's: their keys and sign-ins (yoursAlone for an account of their own)",
	},
	Standing: { why: "what an agent may go on doing without asking is a person's yes" },
	DesignAgentEditsSeen: { why: "a person says they have seen what an agent drew" },
	Label: {
		why: "an agent makes, renames, archives and restores labels, but a label's colour is a person's to pick (Labels.ts says so)",
		ask: true,
	},
	LibraryItem: { why: "the whiteboard's library of shapes is a person's", ask: true },
	SharedNote: {
		why: "a shared note is read by every bot of every member: a person adds it; an agent proposes one",
		ask: true,
	},
	Skill: {
		why: "a skill is read by every bot: a person saves it; an agent writes a draft, its person's alone",
	},
}

/** What a shared bot refuses in a teammate's chat: it would run later as its person. */
const TEAMMATE_REFUSED =
	"A shared bot in a teammate's chat sets no task, watch or automation, and gives no instructions or skill: they run later as the bot, on its person's key (Door.ts, PERSONS_ONLY)"

/**
 * Every place the code refuses a caller for whose a thing is, by file: how many places, and why.
 * The count is found in the source, so a new one fails here until it is told with its reason.
 */
const RESTRICTED = {
	"apps/server/src/KiraServer.ts": {
		count: 1,
		why: "not a rule about members: a machine connecting before anyone has claimed the workspace is told to claim it first, and keeps its grant (#2790); there are no members yet",
	},
	"packages/board/src/AutomationsDefinitions.ts": {
		count: 4,
		why: "a person turns an automation on, hands it over, and asks the door for its webhook address (made new, or made where none was); RunsAsOwner.test.ts, AutomationHook.test.ts",
	},
	"packages/board/src/AutomationsRuns.ts": {
		count: 5,
		why: "a person runs an automation by hand, answers its step, and asks again; RunsAsOwner.test.ts",
	},
	"packages/board/src/AutomationSecrets.ts": {
		count: 3,
		why: "a person gives, replaces and removes an automation's secrets; an agent only asks (PERSON_ONLY AutomationSecret)",
	},
	"packages/board/src/BotGroups.ts": {
		count: 3,
		why: "a group of bots is a person's own conversation",
	},
	"packages/board/src/BotPlaces.ts": {
		count: 1,
		why: "how a person's Bots sidebar is arranged is theirs; BotPlaces.test.ts",
	},
	"packages/board/src/BotPrograms.ts": {
		count: 1,
		why: "a program on a person's own computer is given to their bot by that person, who alone reads which; BotPrograms.test.ts",
	},
	"packages/board/src/BotReactions.ts": {
		count: 1,
		why: "an emoji on a bot's answer is its person's own word to the bot",
	},
	"packages/board/src/BotHelpers.ts": {
		count: 1,
		why: "a bot's helpers are stopped by its person, in their own chat; BotHelpers.test.ts",
	},
	"packages/board/src/BotSuggestions.ts": {
		count: 3,
		why: "a bot suggests only to its own person",
	},
	"packages/board/src/BotTasks.ts": { count: 1, why: "a bot's tasks are its person's" },
	"packages/board/src/BotWatches.ts": {
		count: 2,
		why: "a watch's hook is made by a person, and what is asked of an app on a schedule is chosen by one",
	},
	"packages/board/src/Board.ts": {
		count: 7,
		why: "a chat with a bot, disconnecting a connected bot, having one's keys on its machine forgotten, 'undo my last' and downloading a backup are a person's; deleting what the bots of somebody who left can sign in to is a person's, and an admin's",
	},
	"packages/board/src/Bots.ts": {
		count: 7,
		why: "an agent is its person's, and no viewer connects one: connecting, retiring, trusting it, reading its key; Bots.test.ts",
	},
	"packages/board/src/BuiltInRules.ts": {
		count: 1,
		why: "the built-in rules act on everyone's issues: a person sets them (PERSON_ONLY SetBuiltInRule)",
	},
	"packages/board/src/Channels.ts": {
		count: 9,
		why: "channels are people's rooms; a private one and a direct conversation only its members read; Channels.test.ts, Direct.test.ts, DirectEnds.test.ts",
	},
	"packages/board/src/CodeComments.ts": {
		count: 3,
		why: "comments on a machine's work are readable by who may read it; only its writer changes a comment's words",
	},
	"packages/board/src/CodeScriptRuns.ts": {
		count: 2,
		why: "a running app acts on its owner's computer: members open it once its owner shares it, and a viewer never does",
	},
	"packages/board/src/CodeSessionRows.ts": {
		count: 5,
		why: "a coding session is its owner's: reading what is on their machine, pinning, reviewing, forking, spend and putting files back are theirs; CodeSessions.test.ts",
	},
	"packages/board/src/CodeSessions.ts": {
		count: 30,
		why: "only a person can search their own original prompts, or bring a conversation of theirs from their machine into kira. The session owner controls machine reads, pins, reviews, forks, going on from one elsewhere, compacting, spending, tool access and permanent deletion. See CodeSessions.test.ts",
	},
	"packages/board/src/CodeSetup.ts": {
		count: 2,
		why: "what runs on a person's own machine is that person's to say",
	},
	"packages/board/src/CodeWaiting.ts": {
		count: 9,
		why: "the session owner can read, send and take back queued messages and can edit only their own instructions; only they have it go on after their plan's limit, or call that off: it starts an agent on their own machine and plan. See CodeWaiting.test.ts, PlanResume.test.ts",
	},
	"packages/board/src/ProjectTools.ts": {
		count: 3,
		why: "a yes to a connection's use by a project's cloud sessions lends someone's sign-in: whoever signed in to it says it, or an admin; one on a person's own account is theirs alone (yoursAlone); ProjectTools.test.ts",
	},
	"packages/board/src/ConnectionOffers.ts": {
		count: 2,
		why: "a bot's offer to use an app is answered by its person; ConnectionOffers.test.ts",
	},
	"packages/board/src/Connections.ts": {
		count: 16,
		why: "a connection is a person's keys and sign-ins; one on an account of their own is theirs alone (yoursAlone); a bot's own is its person's (botsPersonAlone); the workspace's own is an admin's to change; taking it for a bot is the person's (attach), and someone's own account serves their own bots alone; Connections.test.ts, Roles.test.ts",
	},
	"packages/board/src/Contacts.ts": {
		count: 2,
		why: "contacts come from imports and are erased by a person",
	},
	"packages/board/src/DataTables.ts": {
		count: 1,
		why: "discarding a table for good is a person's",
	},
	"packages/board/src/Designs.ts": {
		count: 1,
		why: "a person says they have seen what an agent drew",
	},
	"packages/board/src/Docs.ts": {
		count: 3,
		why: "an agent its person does not trust changes only the docs it made; a bot's own memory is not a doc to change; erasing is a person's; Docs.test.ts",
	},
	"packages/board/src/Door.ts": {
		count: 2,
		why: "an approval is answered by the person it asks, and a shared bot in a teammate's chat is refused what runs later (PERSONS_ONLY)",
	},
	"packages/board/src/DoorRunAgents.ts": {
		count: 2,
		why: "only the bot that made an automation from its chat pauses, resumes or stops it (TaskChange, TaskRemove); SharedBots.test.ts",
	},
	"packages/board/src/DoorRunTalk.ts": {
		count: 3,
		why: "an agent hands work on, starts helpers and proposes notes only for its own person, not from a teammate's conversation; and an agent undoes only what it changed itself today",
	},
	"packages/board/src/Emoji.ts": { count: 1, why: "a person's reaction (PERSON_ONLY Emoji)" },
	"packages/board/src/Files.ts": { count: 3, why: "only whoever uploaded a file attaches it" },
	"packages/board/src/Gate.ts": {
		count: 3,
		why: "the gate refuses an agent a person's own operation (PERSON_ONLY), and everyone what their role does not reach; Roles.test.ts",
	},
	"packages/board/src/GoBack.ts": {
		count: 3,
		why: "only a person can preview or apply an earlier version (PERSON_ONLY GoBack)",
	},
	"packages/board/src/Handlers.ts": {
		count: 5,
		why: "making a bot, chatting with one and importing are a person's (PERSON_ONLY)",
	},
	"packages/board/src/HostedBotRows.ts": {
		count: 5,
		why: "a bot that lives here is its person's; sharing it lets teammates chat with it, never change it; HostedBots.test.ts, SharedBots.test.ts",
	},
	"packages/board/src/HostedBots.ts": {
		count: 19,
		why: "a bot that lives here is its person's; sharing it lets teammates chat with it, never change it; how it is heard is chosen by a person, for themselves; a person owns their reply pins and reading position (open, Opened.ts); HostedBots.test.ts, SharedBots.test.ts, Opened.test.ts",
	},
	"packages/board/src/Imports.ts": {
		count: 3,
		why: "an import is a person's (PERSON_ONLY Import)",
	},
	"packages/board/src/Issues.ts": { count: 1, why: "erasing an issue for good is a person's" },
	"packages/board/src/Labels.ts": {
		count: 1,
		why: "an agent renames, recolours or archives no label (PERSON_ONLY Label)",
	},
	"packages/board/src/MachineActs.ts": {
		count: 1,
		why: "a file a bot wrote on a person's own computer is put back by that person; MachineActs.test.ts",
	},
	"packages/board/src/Machines.ts": { count: 4, why: "a machine is its owner's; Machines.test.ts" },
	"packages/board/src/Messages.ts": {
		count: 5,
		why: "a message's words are its writer's; taking one down is the writer's or the person it was written for",
	},
	"packages/board/src/Notices.ts": {
		count: 5,
		why: "a person's own inbox, follows and notification settings",
	},
	"packages/board/src/People.ts": {
		count: 13,
		why: "joining and renaming are as yourself; the person-only list itself; roles, and who gives them; Roles.test.ts",
	},
	"packages/board/src/Preferences.ts": {
		count: 1,
		why: "how the app is for one person",
	},
	"packages/board/src/Push.ts": {
		count: 2,
		why: "notices are turned on and off by a person, for their own devices; Push.test.ts",
	},
	"packages/board/src/Projects.ts": {
		count: 4,
		why: "Only a person imports reviewed scripts from their machine. What wakes a session by itself, how work is merged, and where sessions run and what secrets they get are set by a person. Once a project gives its sessions anything, its lead (or its maker, with no lead) decides that",
	},
	"packages/board/src/SecretAsks.ts": {
		count: 1,
		why: "an ask for a secret is answered by a person",
	},
	"packages/board/src/Sessions.ts": {
		count: 3,
		why: "putting back a group of changes at once is a person's (PERSON_ONLY UndoGroup)",
	},
	"packages/board/src/SharedNotes.ts": {
		count: 3,
		why: "every bot reads a shared note: an admin writes them, anyone proposes; SharedNotes.test.ts",
	},
	"packages/board/src/Skills.ts": {
		count: 6,
		why: "a skill is saved, and brought in from outside, by a person; an agent's is a draft, its person's alone; Skills.test.ts",
	},
	"packages/board/src/Slas.ts": {
		count: 2,
		why: "time limits act on everyone's issues: a person sets them (PERSON_ONLY SetBuiltInRule)",
	},
	"packages/board/src/Standing.ts": {
		count: 6,
		why: "what an agent may go on doing without asking is a person's yes, and theirs to take back, by an undo of it too; Standing.test.ts, UndoOffered.test.ts",
	},
	"packages/board/src/StaleRules.ts": {
		count: 1,
		why: "the stale rule acts on everyone's issues (PERSON_ONLY SetBuiltInRule)",
	},
	"packages/board/src/Stars.ts": { count: 1, why: "a person's own stars" },
	"packages/board/src/Suggestions.ts": {
		count: 7,
		why: "a suggestion is taken back by a person or its maker; only its maker withdraws it",
	},
	"packages/board/src/TriageRules.ts": {
		count: 4,
		why: "triage rules act on everyone's issues (PERSON_ONLY SetBuiltInRule, TurnOnAutomation)",
	},
	"packages/board/src/Updates.ts": {
		count: 1,
		why: "an update (kept for old history) is taken down by who wrote it or their person",
	},
	"packages/board/src/Views.ts": {
		count: 2,
		why: "a view is its owner's unless they share it; Views.test.ts",
	},
	"packages/board/src/WhiteboardItems.ts": {
		count: 3,
		why: "the whiteboard's library is a person's (PERSON_ONLY LibraryItem)",
	},
	"packages/board/src/Dashboards.ts": {
		count: 3,
		why: "a dashboard is a person's (PERSON_ONLY Dashboard)",
	},
	"apps/server/src/ConnectRoute.ts": {
		count: 1,
		why: "a connect page is answered for the person signed in",
	},
	"apps/server/src/ConnectionKeyRoutes.ts": {
		count: 1,
		why: "the key of the workspace's own connection is an admin's to give and remove; ConnectionKeys.test.ts",
	},
	"apps/server/src/ConnectionSignInRoutes.ts": {
		count: 1,
		why: "signing the workspace's own connection in is an admin's",
	},
	"apps/server/src/FileGate.ts": { count: 1, why: "a file is brought in by who may change things" },
	"apps/server/src/RouteRoles.ts": {
		count: 1,
		why: "what each of the server's own routes needs of who calls; RouteRoles.test.ts",
	},
	"apps/server/src/MachineRoutes.ts": {
		count: 3,
		why: "a session is read and written only by the machine it is on; a viewer opens no terminal and connects no machine",
	},
	"apps/server/src/PullMerging.ts": {
		count: 1,
		why: "a pull request is merged by a person's press",
	},
	"apps/server/src/Workspace.ts": { count: 1, why: "a socket is opened for the person signed in" },
} satisfies Readonly<Record<string, { readonly count: number; readonly why: string }>>

const SITE =
	/refusal\("(NotYours|PeopleOnly)"|personOnly\(|yoursAlone\(|roleOnly\(|people\.needs\(|ownedBy\(|ownWork\(|writerOrTheirPerson\(|status: 403/gu
const ROOT = join(import.meta.dirname, "..", "..", "..")
const sitesIn = (folder: string): Record<string, number> =>
	Object.fromEntries(
		readdirSync(join(ROOT, folder))
			.filter((name) => name.endsWith(".ts"))
			.map(
				(name) =>
					[
						`${folder}/${name}`,
						(readFileSync(join(ROOT, folder, name), "utf8").match(SITE) ?? []).length,
					] as const,
			)
			.filter(([, count]) => count > 0),
	)

describe("what is different today", () => {
	it("tells why for each operation only a person does", () => {
		assert.deepStrictEqual(Object.keys(PERSON_ONLY_WHY).toSorted(), [...PERSON_ONLY].toSorted())
	})

	it("names a real command for each a shared bot refuses a teammate, and says why", () => {
		assert.deepStrictEqual(
			[...PERSONS_ONLY].filter((command) => !(COMMANDS as ReadonlyArray<string>).includes(command)),
			[],
		)
		assert.isAbove(TEAMMATE_REFUSED.length, 0)
	})

	it("tells every place the code refuses someone for whose a thing is, with its reason", () => {
		const found = { ...sitesIn("packages/board/src"), ...sitesIn("apps/server/src") }
		assert.deepStrictEqual(
			found,
			Object.fromEntries(Object.entries(RESTRICTED).map(([file, each]) => [file, each.count])),
			"a rule that holds back a member or their agent is new or gone: add it to RESTRICTED with why, and tell the owner",
		)
	})

	it("holds an agent its person does not trust to the docs it made, as a trusted one is not", () => {
		const w = world()
		w.board.bots.set(BEN_BOT, "trusted", false, person(BEN, 6))
		// who the server says is calling: what the door is given
		const asked = w.board.bots.admit(BEN, BEN_BOT, "mcp", NOW)
		assert.isTrue(asked.untrusted === true)
		const rename = {
			command: "DocRename" as const,
			input: { doc: "doc_1", title: "Plan 3" },
			key: "r",
		}
		const refused = answering(() => w.door.act(rename, { ...w.callOf(BEN_BOT, BEN), actor: asked }))
		assert.strictEqual(Result.isFailure(refused) ? refused.failure.refused : "ran", "NotYours")
		// trusted again, the same call runs
		w.board.bots.set(BEN_BOT, "trusted", true, person(BEN, 7))
		const trustedAgain = w.board.bots.admit(BEN, BEN_BOT, "mcp", NOW)
		assert.isTrue(
			Result.isSuccess(
				answering(() =>
					w.door.act({ ...rename, key: "r2" }, { ...w.callOf(BEN_BOT, BEN), actor: trustedAgain }),
				),
			),
		)
	})

	it("holds no agent, a maker's or a member's, to a count of new issues in a day", () => {
		for (const [by, owner] of [
			[ADA_BOT, ADA],
			[BEN_BOT, BEN],
		] as const) {
			const w = world()
			let held = "ran"
			for (let n = 1; n <= 21; n += 1) {
				const result = answering(() =>
					w.door.act(
						{ command: "IssueFile", input: { title: `Issue ${n}` }, key: `f${n}` },
						w.callOf(by, owner),
					),
				)
				held = Result.isFailure(result) ? result.failure.refused : "ran"
			}
			assert.strictEqual(held, "ran")
		}
	})

	it("is held to by the tests it names", () => {
		for (const name of [
			"Direct",
			"DirectEnds",
			"Skills",
			"SharedNotes",
			"Connections",
			"Machines",
			"CodeSessions",
			"Automations",
			"Bots",
			"HostedBots",
			"SharedBots",
			"Standing",
			"Views",
			"Channels",
			"Docs",
		]) {
			assert.isTrue(existsSync(join(import.meta.dirname, `${name}.test.ts`)), name)
		}
	})
})
