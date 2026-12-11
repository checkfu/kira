import * as Domain from "@alchemy.run/domain"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { CounterKey } from "@kira/core/Counter/Counter.aggregate"
import { Email } from "@kira/core/Email"
import { Archived } from "@kira/kit/Archived.rejection"
import { Changed } from "@kira/kit/Changed.rejection"
import { CurrentStamp } from "@kira/kit/Stamp"
import { TextReference } from "@kira/kit/Text"
import { IssueArchive, IssueArchived, IssueRestore, IssueRestored } from "./IssueArchive.command.ts"
import { IssueAssigned } from "./IssueAssign.command.ts"
import { IssueDescribe, IssueDescribed } from "./IssueDescribe.command.ts"
import { IssueFiled } from "./IssueFile.command.ts"
import { IssueId } from "./Issue.id.ts"
import { Priority, Status } from "./Issue.values.ts"
import { IssueNotFiled } from "./IssueRejections.ts"
import { IssueRename, IssueRenamed } from "./IssueRename.command.ts"
import { IssuePrioritySet, IssueSetPriority } from "./IssueSetPriority.command.ts"
import { IssueSetStatus, IssueStatusSet } from "./IssueSetStatus.command.ts"
import { IssueProjectSet } from "./IssueSetProject.command.ts"
import { ProjectId } from "./Project.id.ts"

const IssueFields = {
	counter: CounterKey,
	number: Schema.Int,
	title: TextReference,
	description: TextReference,
	status: Status,
	priority: Priority,
	assignee: Schema.NullOr(Email),
	/** The project the issue is part of. Missing on issues filed before projects existed: read it as none. */
	project: Schema.optionalKey(Schema.NullOr(ProjectId)),
}

const Live = Schema.TaggedStruct("Live", IssueFields)
type Live = typeof Live.Type

export const IssueState = Schema.Union([
	Schema.TaggedStruct("Absent", {}),
	Live,
	Schema.TaggedStruct("Archived", IssueFields),
])
export type IssueState = typeof IssueState.Type

/** The issue, if a member's edit may change it: it is filed and not archived. */
const liveOr = (issue: IssueState): Live | IssueNotFiled | Archived =>
	issue._tag === "Live" ? issue : issue._tag === "Absent" ? new IssueNotFiled() : new Archived()

const edited = (issue: IssueState, change: Partial<Live>): IssueState =>
	issue._tag === "Live" ? { ...issue, ...change } : issue

export class Issue extends Domain.Aggregate("Issue", {
	id: IssueId,
	state: IssueState,
	initial: { _tag: "Absent" },
	invariants: {
		AnIssueHasANumber: (issue) => issue._tag === "Absent" || issue.number >= 1,
	},
	transitions: {
		NothingIsLost: ({ before, after }) => before._tag === "Absent" || after._tag !== "Absent",
		FollowsLifecycle: ({ before, after, command }) =>
			before._tag === after._tag ||
			before._tag === "Absent" ||
			(command._tag === "IssueArchive" && after._tag === "Archived") ||
			(command._tag === "IssueRestore" && after._tag === "Live"),
		ArchivedIsFrozen: ({ before, command, events }) =>
			before._tag !== "Archived" || events.length === 0 || command._tag === "IssueRestore",
		WasGuardsTheWrite: ({ before, command, events }) =>
			events.length === 0 ||
			before._tag !== "Live" ||
			((command._tag !== "IssueRename" || before.title === command.was) &&
				(command._tag !== "IssueDescribe" || before.description === command.was) &&
				(command._tag !== "IssueSetStatus" || before.status === command.was) &&
				(command._tag !== "IssueSetPriority" || before.priority === command.was)),
		TheNumberNeverChanges: ({ before, after }) =>
			before._tag === "Absent" ||
			after._tag === "Absent" ||
			(after.number === before.number && after.counter === before.counter),
	},
	commands: [
		IssueRename,
		IssueDescribe,
		IssueSetStatus,
		IssueSetPriority,
		IssueArchive,
		IssueRestore,
	],
	events: [IssueFiled, IssueAssigned, IssueProjectSet],
	keyOf: (command) => command.issueId,
	decide: {
		IssueRename: Effect.fn(function* (issue, command) {
			const live = liveOr(issue)
			if (live._tag !== "Live") {
				return yield* live
			}
			if (live.title !== command.was) {
				return yield* new Changed({ found: live.title })
			}
			const stamp = yield* CurrentStamp
			return live.title === command.title.box
				? []
				: [
						new IssueRenamed({
							from: { subject: command.issueId, box: live.title },
							to: command.title,
							stamp,
						}),
					]
		}),
		IssueDescribe: Effect.fn(function* (issue, command) {
			const live = liveOr(issue)
			if (live._tag !== "Live") {
				return yield* live
			}
			if (live.description !== command.was) {
				return yield* new Changed({ found: live.description })
			}
			const stamp = yield* CurrentStamp
			return live.description === command.description.box
				? []
				: [
						new IssueDescribed({
							from: { subject: command.issueId, box: live.description },
							to: command.description,
							stamp,
						}),
					]
		}),
		IssueSetStatus: Effect.fn(function* (issue, command) {
			const live = liveOr(issue)
			if (live._tag !== "Live") {
				return yield* live
			}
			if (live.status !== command.was) {
				return yield* new Changed({ found: live.status })
			}
			const stamp = yield* CurrentStamp
			return live.status === command.status
				? []
				: [new IssueStatusSet({ from: live.status, to: command.status, stamp })]
		}),
		IssueSetPriority: Effect.fn(function* (issue, command) {
			const live = liveOr(issue)
			if (live._tag !== "Live") {
				return yield* live
			}
			if (live.priority !== command.was) {
				return yield* new Changed({ found: live.priority })
			}
			const stamp = yield* CurrentStamp
			return live.priority === command.priority
				? []
				: [new IssuePrioritySet({ from: live.priority, to: command.priority, stamp })]
		}),
		IssueArchive: Effect.fn(function* (issue) {
			if (issue._tag === "Absent") {
				return yield* new IssueNotFiled()
			}
			const stamp = yield* CurrentStamp
			return issue._tag === "Archived" ? [] : [new IssueArchived({ stamp })]
		}),
		IssueRestore: Effect.fn(function* (issue) {
			if (issue._tag === "Absent") {
				return yield* new IssueNotFiled()
			}
			const stamp = yield* CurrentStamp
			return issue._tag === "Live" ? [] : [new IssueRestored({ stamp })]
		}),
	},
	evolve: {
		IssueFiled: (_, event) => ({
			_tag: "Live" as const,
			counter: event.counter,
			number: event.number,
			title: event.title.box,
			description: event.description.box,
			status: event.status,
			priority: event.priority,
			assignee: event.assignee,
			project: null,
		}),
		IssueRenamed: (issue, event) => edited(issue, { title: event.to.box }),
		IssueDescribed: (issue, event) => edited(issue, { description: event.to.box }),
		IssueStatusSet: (issue, event) => edited(issue, { status: event.to }),
		IssuePrioritySet: (issue, event) => edited(issue, { priority: event.to }),
		IssueAssigned: (issue, event) => edited(issue, { assignee: event.to }),
		IssueProjectSet: (issue, event) => edited(issue, { project: event.to }),
		IssueArchived: (issue) =>
			issue._tag === "Live" ? { ...issue, _tag: "Archived" as const } : issue,
		IssueRestored: (issue) =>
			issue._tag === "Archived" ? { ...issue, _tag: "Live" as const } : issue,
	},
}) {}
