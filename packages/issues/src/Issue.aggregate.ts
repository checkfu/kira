import * as Domain from "@alchemy.run/domain"
import { TextReference } from "@kira/kit/Text"
import * as Effect from "effect/Effect"
import * as Optic from "effect/Optic"
import * as Schema from "effect/Schema"
import { Changed } from "@kira/kit/Changed.rejection"
import { CurrentStamp } from "@kira/kit/Stamp"
import { Email } from "@kira/kernel/Email"
import { TeamKey } from "@kira/kernel/Team/Team.id"
import { IssueAssigned } from "./AssignIssue.command.ts"
import { DescribeIssue, IssueDescribed } from "./DescribeIssue.command.ts"
import { IssueFiled } from "./FileIssue.command.ts"
import { IssueId } from "./Issue.id.ts"
import { Priority, Status } from "./Issue.values.ts"
import { IssueMoved, MoveIssue } from "./MoveIssue.command.ts"
import { NotFiled } from "./NotFiled.rejection.ts"
import { IssuePrioritized, PrioritizeIssue } from "./PrioritizeIssue.command.ts"
import { IssueRenamed, RenameIssue } from "./RenameIssue.command.ts"

const Filed = Schema.TaggedStruct("Filed", {
	team: TeamKey,
	number: Schema.Int,
	title: TextReference,
	description: TextReference,
	status: Status,
	priority: Priority,
	assignee: Schema.NullOr(Email),
})
type Filed = typeof Filed.Type

export const IssueState = Schema.Union([Schema.TaggedStruct("Unfiled", {}), Filed])
export type IssueState = typeof IssueState.Type

const filed = Optic.id<IssueState>().tag("Filed")

const filedOr = (issue: IssueState): Filed | NotFiled =>
	issue._tag === "Filed" ? issue : new NotFiled()

export class Issue extends Domain.Aggregate("Issue", {
	id: IssueId,
	state: IssueState,
	initial: { _tag: "Unfiled" },
	invariants: {
		AFiledIssueHasANumber: (issue) => issue._tag !== "Filed" || issue.number >= 1,
	},
	transitions: {
		AFiledIssueStaysFiled: ({ before, after }) => before._tag !== "Filed" || after._tag === "Filed",
		WasGuardsTheWrite: ({ before, command, events }) =>
			events.length === 0 ||
			before._tag !== "Filed" ||
			((command._tag !== "RenameIssue" || before.title === command.was) &&
				(command._tag !== "DescribeIssue" || before.description === command.was) &&
				(command._tag !== "MoveIssue" || before.status === command.was) &&
				(command._tag !== "PrioritizeIssue" || before.priority === command.was)),
		AnIssueKeepsItsNumber: ({ before, after }) =>
			before._tag !== "Filed" ||
			after._tag !== "Filed" ||
			(after.number === before.number && after.team === before.team),
	},
	commands: [RenameIssue, DescribeIssue, MoveIssue, PrioritizeIssue],
	events: [IssueFiled, IssueAssigned],
	keyOf: (command) => command.issueId,
	decide: {
		RenameIssue: Effect.fn(function* (issue, command) {
			const current = filedOr(issue)
			if (current._tag !== "Filed") {
				return yield* current
			}
			if (current.title !== command.was) {
				return yield* new Changed({ found: current.title })
			}
			const stamp = yield* CurrentStamp
			return current.title === command.title.box
				? []
				: [
						new IssueRenamed({
							from: { subject: command.issueId, box: current.title },
							to: command.title,
							stamp,
						}),
					]
		}),
		DescribeIssue: Effect.fn(function* (issue, command) {
			const current = filedOr(issue)
			if (current._tag !== "Filed") {
				return yield* current
			}
			if (current.description !== command.was) {
				return yield* new Changed({ found: current.description })
			}
			const stamp = yield* CurrentStamp
			return current.description === command.description.box
				? []
				: [
						new IssueDescribed({
							from: { subject: command.issueId, box: current.description },
							to: command.description,
							stamp,
						}),
					]
		}),
		MoveIssue: Effect.fn(function* (issue, command) {
			const current = filedOr(issue)
			if (current._tag !== "Filed") {
				return yield* current
			}
			if (current.status !== command.was) {
				return yield* new Changed({ found: current.status })
			}
			const stamp = yield* CurrentStamp
			return current.status === command.status
				? []
				: [new IssueMoved({ from: current.status, to: command.status, stamp })]
		}),
		PrioritizeIssue: Effect.fn(function* (issue, command) {
			const current = filedOr(issue)
			if (current._tag !== "Filed") {
				return yield* current
			}
			if (current.priority !== command.was) {
				return yield* new Changed({ found: current.priority })
			}
			const stamp = yield* CurrentStamp
			return current.priority === command.priority
				? []
				: [new IssuePrioritized({ from: current.priority, to: command.priority, stamp })]
		}),
	},
	evolve: {
		IssueFiled: (_, event) => ({
			_tag: "Filed" as const,
			team: event.team,
			number: event.number,
			title: event.title.box,
			description: event.description.box,
			status: event.status,
			priority: event.priority,
			assignee: event.assignee,
		}),
		IssueRenamed: (issue, event) => Optic.replace(issue, filed.key("title"), event.to.box),
		IssueDescribed: (issue, event) => Optic.replace(issue, filed.key("description"), event.to.box),
		IssueMoved: (issue, event) => Optic.replace(issue, filed.key("status"), event.to),
		IssuePrioritized: (issue, event) => Optic.replace(issue, filed.key("priority"), event.to),
		IssueAssigned: (issue, event) => Optic.replace(issue, filed.key("assignee"), event.to),
	},
}) {}
