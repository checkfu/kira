import * as Domain from "@alchemy.run/domain"
import { Kira } from "./Kira.model.ts"

export class WorkspaceApi extends Domain.Api("WorkspaceApi", {
	model: Kira,
	commands: [
		"JoinWorkspace",
		"FileIssue",
		"RenameIssue",
		"DescribeIssue",
		"MoveIssue",
		"PrioritizeIssue",
		"AssignIssue",
	],
	views: ["IssueBoard", "IssueDetail", "Directory"],
	queries: ["OpenTexts"],
}) {}
