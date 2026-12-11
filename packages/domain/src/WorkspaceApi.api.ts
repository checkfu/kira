import * as Domain from "@alchemy.run/domain"
import { Kira } from "./Kira.model.ts"

export class WorkspaceApi extends Domain.Api("WorkspaceApi", {
	model: Kira,
	commands: [
		"JoinWorkspace",
		"AgentConnect",
		"AgentDisconnect",
		"IssueFile",
		"IssueRename",
		"IssueDescribe",
		"IssueSetStatus",
		"IssueSetPriority",
		"IssueAssign",
		"IssueArchive",
		"IssueRestore",
		"IssueSetProject",
		"IssueProjectCreate",
		"IssueProjectRename",
		"IssueProjectDescribe",
		"IssueProjectSetStatus",
		"IssueProjectSetPriority",
		"IssueProjectSetLead",
		"IssueProjectSetStart",
		"IssueProjectSetTarget",
		"IssueProjectArchive",
		"IssueProjectRestore",
	],
	views: [
		"IssueBoard",
		"IssueDetail",
		"IssueProjects",
		"IssueProjectDetail",
		"Directory",
		"Agents",
	],
	queries: ["OpenTexts", "IssueSearch", "IssueProjectSearch"],
}) {}
