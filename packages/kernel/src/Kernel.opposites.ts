import { cannotBeUndone } from "@kira/kit/Opposite"
import type { Opposites } from "@kira/kit/Opposite"
import type { MemberJoined } from "./Member/JoinWorkspace.command.ts"
import type { IssueNumbered } from "./Team/Team.aggregate.ts"

export const KernelOpposites = {
	IssueNumbered: cannotBeUndone(
		"A number once given out is never given again, so the counter never goes back",
	),
	MemberJoined: cannotBeUndone("Leaving a workspace is not built yet"),
} satisfies Opposites<IssueNumbered | MemberJoined>
