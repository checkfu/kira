import * as Domain from "@alchemy.run/domain"
import { Kira } from "./Kira.model.ts"

export class WorkspaceApi extends Domain.Api("WorkspaceApi", {
	model: Kira,
	commands: [
		"JoinWorkspace",
		"IssueFile",
		"IssueRename",
		"IssueDescribe",
		"IssueSetStatus",
		"IssueSetPriority",
		"IssueAssign",
		"IssueArchive",
		"IssueRestore",
	],
	views: ["IssueBoard", "IssueDetail", "Directory"],
	queries: ["OpenTexts"],
}) {}
