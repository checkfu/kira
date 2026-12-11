import * as Domain from "@alchemy.run/domain"
import * as Effect from "effect/Effect"
import { Archived } from "@kira/kit/Archived.rejection"
import { Changed } from "@kira/kit/Changed.rejection"
import { CurrentStamp } from "@kira/kit/Stamp"
import { Issue } from "./Issue.aggregate.ts"
import { IssueNotFiled } from "./IssueRejections.ts"
import { IssueProjectSet, IssueSetProject } from "./IssueSetProject.command.ts"
import { IssueProject } from "./IssueProject.aggregate.ts"
import { liveProject } from "./ProjectRead.ts"

/** Putting an issue in a project reads the issue and the project, which must be live (ProjectIsAProject). */
export class IssueProjecting extends Domain.Decision(IssueSetProject, {
	reads: { issue: Issue, project: IssueProject },
	keyOf: (command) => ({
		issue: command.issueId,
		project: command.project === null ? [] : [command.project],
	}),
	decide: Effect.fn(function* (
		{
			issue,
			project,
		}: {
			readonly issue: Domain.Decision.Read<typeof Issue>
			readonly project: ReadonlyArray<Domain.Decision.Read<typeof IssueProject>>
		},
		command: IssueSetProject,
	) {
		if (issue.state._tag === "Absent") {
			return yield* new IssueNotFiled()
		}
		if (issue.state._tag === "Archived") {
			return yield* new Archived()
		}
		yield* liveProject(project)
		const was = issue.state.project ?? null
		if (was !== command.was) {
			return yield* new Changed({ found: was })
		}
		if (was === command.project) {
			return []
		}
		const stamp = yield* CurrentStamp
		return [issue.record(new IssueProjectSet({ from: was, to: command.project, stamp }))]
	}),
	transitions: {
		WasGuardsTheWrite: ({ before, command, events }) =>
			events.length === 0 ||
			(before.issue._tag === "Live" && (before.issue.project ?? null) === command.was),
		ProjectIsAProject: ({ before, command, events }) =>
			events.length === 0 ||
			command.project === null ||
			before.project.every((project) => project._tag === "Live"),
	},
}) {}
