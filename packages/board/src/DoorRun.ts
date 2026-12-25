import type { Board } from "./Board.ts"
import type { DoorFinders } from "./DoorFinders.ts"
import { Acts, decode } from "./DoorSchemas.ts"
import type { Command, Done, DoorCall } from "./DoorSchemas.ts"
import { undoable } from "./DoorStill.ts"
import type { DoorTables } from "./DoorTables.ts"
import { ADDED_WITH } from "./Records.ts"
import { refusal } from "./Refused.ts"
import { undoLines } from "./Sessions.ts"
import { dayOf as utcDayOf } from "./Values.ts"
import { shapesCounted, makeDoorCore } from "./DoorRunCore.ts"
import { makeIssuesActs } from "./DoorRunIssues.ts"
import { makeTalkActs } from "./DoorRunTalk.ts"
import { makeProjectsActs } from "./DoorRunProjects.ts"
import { makeDocsActs } from "./DoorRunDocs.ts"
import { makeCanvasesActs } from "./DoorRunCanvases.ts"
import { makeAgentsActs } from "./DoorRunAgents.ts"

export const makeDoorRun = (board: Board, finders: DoorFinders, tables: DoorTables) => {
	const core = makeDoorCore(board, finders, tables)
	const { issue } = core
	const issues = makeIssuesActs(core)
	const talk = makeTalkActs(core)
	const projects = makeProjectsActs(core)
	const docs = makeDocsActs(core)
	const canvases = makeCanvasesActs(core)
	const agents = makeAgentsActs(core)
	const run = (command: Command, input: unknown, call: DoorCall, key: string): Done => {
		switch (command) {
			case "IssueFile":
			case "IssueRename":
			case "IssueDescribe":
			case "IssueSetStatus":
			case "IssueSetPriority":
			case "IssueSetDue":
			case "IssueSetEstimate":
			case "IssueSetMilestone":
			case "IssueSetCycle":
			case "CycleCreate":
			case "CycleEdit":
			case "MilestoneCreate":
			case "MilestoneEdit":
			case "MilestoneRemove":
			case "IssueMove":
			case "IssueAssign":
			case "IssueDelegate":
			case "LabelCreate":
			case "LabelRename":
			case "LabelArchive":
			case "LabelRestore":
			case "IssueTemplateSave":
			case "IssueTemplateRemove":
			case "IssueSetLabels":
			case "IssueArchive":
			case "IssueRestore":
			case "IssueSetProject":
			case "IssueSetParent":
			case "IssueLink":
			case "IssueUnlink":
			case "IssueMarkDuplicate":
			case "IssueUnmarkDuplicate":
				return issues(command, input, call, key)
			case "MessagePost":
			case "CodeSay":
			case "CodeRun":
			case "CodeStop":
			case "CodeStart":
			case "MessageEdit":
			case "MessagePin":
			case "Propose":
			case "Handoff":
			case "HelpersStart":
			case "BotAsk":
			case "BotSay":
			case "PictureMake":
			case "MachineRead":
			case "MachineWrite":
			case "MachineRun":
			case "SecretAsk":
			case "ConnectionOffer":
				return talk(command, input, call, key)
			case "ProjectCreate":
			case "ProjectRename":
			case "ProjectDescribe":
			case "ProjectSetStatus":
			case "ProjectSetPriority":
			case "ProjectSetLead":
			case "ProjectSetStart":
			case "ProjectSetTarget":
			case "ProjectArchive":
			case "ProjectRestore":
				return projects(command, input, call, key)
			case "DocCreate":
			case "TableCreate":
			case "TableAddColumn":
			case "TableChangeColumn":
			case "TableRemoveColumn":
			case "TableRestoreColumn":
			case "TableAddView":
			case "TableSetView":
			case "TableRemoveView":
			case "TableArchive":
			case "TableRestore":
			case "RowAdd":
			case "RowSet":
			case "RowArchive":
			case "RowRestore":
			case "DocWrite":
			case "DocEditBlocks":
			case "DocSuggest":
			case "SuggestionReject":
			case "SuggestionWithdraw":
			case "DocRename":
			case "DocMove":
			case "DocSetProject":
			case "DocArchive":
			case "DocRestore":
			case "LinkAttach":
			case "LinkDetach":
			case "AttachFile":
				return docs(command, input, call, key)
			case "DesignCreate":
			case "WhiteboardCreate":
			case "DesignCopyFile":
			case "WhiteboardCopyFile":
			case "WhiteboardDraw":
			case "WhiteboardPlace":
			case "WhiteboardEdit":
			case "WhiteboardRemove":
			case "WhiteboardMove":
			case "DesignDraw":
			case "DesignCapture":
			case "DesignChange":
			case "DesignDuplicate":
			case "DesignMovePage":
			case "DesignRemovePage":
			case "DesignMove":
			case "DesignAddPage":
			case "DesignSetToken":
			case "DesignNameVersion":
			case "DesignShare":
			case "DesignUnshare":
			case "DesignDone":
			case "DesignSetFont":
			case "DesignSetTextStyle":
			case "DesignSetMotion":
			case "DesignSetPageBackground":
			case "DesignRenamePage":
			case "DesignRemove":
			case "DesignPushToComponent":
			case "DesignDetach":
			case "DesignResetSlots":
			case "DesignResetInstance":
			case "DesignCombineVariants":
				return canvases(command, input, call, key)
			case "Remember":
			case "Forget":
			case "Recall":
			case "SkillPropose":
			case "ProposeShared":
			case "TaskSuggest":
			case "WorkOffer":
			case "TaskAdd":
			case "TaskChange":
			case "TaskRemove":
			case "WatchAdd":
			case "InstructionsSet":
			case "SelfSet":
			case "BotMake":
			case "BotChange":
			case "BotRetire":
			case "WatchRemove":
			case "AutomationCreate":
			case "AutomationSaveDraft":
			case "AutomationTurnOff":
			case "AutomationArchive":
			case "AutomationRun":
				return agents(command, input, call, key)
			case "UndoSession": {
				decode(Acts.UndoSession.input, input)
				const ran = undoLines(board.putsBack, undoable(board, call), call.actor, key)
				const why = [...new Set(ran.lines.flatMap((line) => (line.why === null ? [] : [line.why])))]
				// after a yes, which was to put many back
				if (call.askedAt !== undefined && ran.undone === 0) {
					throw refusal(
						"Changed",
						ran.left === 0
							? "Nothing was put back: none of those changes stands any more."
							: `Nothing was put back: ${why.join(" ")}`,
					)
				}
				return {
					done: `Put back ${ran.undone} of this agent's changes ${call.askedAt === undefined ? "today" : "from the day it asked"}${ran.left === 0 ? "" : `; ${ran.left} couldn't be: ${why.join(" ")}`}`,
				}
			}
			case "Undo": {
				const given = decode(Acts.Undo.input, input)
				// an agent puts back only what it changed itself, today: its own session's work
				const line = board.line(given.change)
				if (
					call.actor.kind === "agent" &&
					line !== undefined &&
					(line.by !== call.actor.by ||
						// a shared bot's change for another person is that person's to undo
						line.for !== call.actor.for ||
						// an automation's run as it changed this: undone from the run's page
						board.records.madeByRun(line.seq) ||
						utcDayOf(line.at) !== utcDayOf(call.actor.at))
				) {
					throw refusal(
						"NotYours",
						"An agent can undo only what it changed itself today. Ask a person to undo this one.",
					)
				}
				// the rows one command added go back together, whichever of them is named
				const together = board.records.addedWith(given.change)
				if (together.all > 1) {
					const ran = undoLines(board.putsBack, together.standing, call.actor, key, (_, at) =>
						at === 0 ? key : `${key}${ADDED_WITH}${at}`,
					)
					if (ran.undone === 0) {
						throw refusal(
							"Changed",
							ran.left === 0
								? "That has been undone already."
								: "Every one of those rows has changed since, so they stay.",
						)
					}
					const row = board.tables.row(together.standing[0]?.record ?? "")
					return {
						done: `Undid change ${given.change} on ${ran.undone} ${ran.undone === 1 ? "row" : "rows"}${ran.left === 0 ? "" : `; ${ran.left} changed since ${ran.left === 1 ? "was" : "were"} left`}`,
						...(row === undefined ? {} : { table: row.table }),
					}
				}
				const undone = board.undo(given.change, call.actor, key)
				const done =
					undone.putBack !== undefined
						? // a whiteboard's step: always said how much of it went back
							`Undid change ${given.change}: ${shapesCounted(undone.putBack)} put back${
								(undone.left ?? 0) === 0
									? ""
									: `; ${shapesCounted(undone.left ?? 0)} changed since ${undone.left === 1 ? "was" : "were"} left`
							}`
						: undone.left === undefined || undone.left === 0
							? `Undid change ${given.change}`
							: `Undid change ${given.change} where it still stood; ${undone.left} changed since ${undone.left === 1 ? "was" : "were"} left`
				if (undone.type === "doc") {
					return { done, doc: undone.record }
				}
				if (undone.type === "project") {
					return { done, project: undone.record }
				}
				if (undone.type === "table") {
					return { done, table: undone.record }
				}
				if (undone.type === "row") {
					const row = board.tables.row(undone.record)
					return row === undefined ? { done } : { done, table: row.table, rows: [row.id] }
				}
				const number = board.issues.get(undone.record)?.number
				return number === undefined ? { done } : issue(number, `${done} on`)
			}
		}
	}

	return { issue, run }
}
