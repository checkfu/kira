import * as Domain from "@alchemy.run/domain"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { Email } from "@kira/core/Email"
import { Archived } from "@kira/kit/Archived.rejection"
import { Changed } from "@kira/kit/Changed.rejection"
import { CurrentStamp } from "@kira/kit/Stamp"
import { TextReference } from "@kira/kit/Text"
import { Priority } from "./Issue.values.ts"
import { ProjectId } from "./Project.id.ts"
import { Day, ProjectStatus } from "./Project.values.ts"
import { IssueProjectCreated } from "./IssueProjectCreate.command.ts"
import {
	IssueProjectArchive,
	IssueProjectArchived,
	IssueProjectDescribe,
	IssueProjectDescribed,
	IssueProjectLeadSet,
	IssueProjectPrioritySet,
	IssueProjectRename,
	IssueProjectRenamed,
	IssueProjectRestore,
	IssueProjectRestored,
	IssueProjectSetPriority,
	IssueProjectSetStart,
	IssueProjectSetStatus,
	IssueProjectSetTarget,
	IssueProjectStartSet,
	IssueProjectStatusSet,
	IssueProjectTargetSet,
} from "./IssueProjectEdit.command.ts"
import { IssueProjectNotCreated } from "./IssueProjectRejections.ts"

const ProjectFields = {
	title: TextReference,
	description: TextReference,
	status: ProjectStatus,
	priority: Priority,
	lead: Schema.NullOr(Email),
	start: Schema.NullOr(Day),
	target: Schema.NullOr(Day),
}

const Live = Schema.TaggedStruct("Live", ProjectFields)
type Live = typeof Live.Type

export const IssueProjectState = Schema.Union([
	Schema.TaggedStruct("Absent", {}),
	Live,
	Schema.TaggedStruct("Archived", ProjectFields),
])
export type IssueProjectState = typeof IssueProjectState.Type

/** The project, if a member's edit may change it: it exists and is not archived. */
const liveOr = (project: IssueProjectState): Live | IssueProjectNotCreated | Archived =>
	project._tag === "Live"
		? project
		: project._tag === "Absent"
			? new IssueProjectNotCreated()
			: new Archived()

const edited = (project: IssueProjectState, change: Partial<Live>): IssueProjectState =>
	project._tag === "Live" ? { ...project, ...change } : project

export class IssueProject extends Domain.Aggregate("IssueProject", {
	id: ProjectId,
	state: IssueProjectState,
	initial: { _tag: "Absent" },
	invariants: {
		StartsBeforeItsTarget: (project) =>
			project._tag === "Absent" ||
			project.start === null ||
			project.target === null ||
			project.start <= project.target,
	},
	transitions: {
		NothingIsLost: ({ before, after }) => before._tag === "Absent" || after._tag !== "Absent",
		FollowsLifecycle: ({ before, after, command }) =>
			before._tag === after._tag ||
			before._tag === "Absent" ||
			(command._tag === "IssueProjectArchive" && after._tag === "Archived") ||
			(command._tag === "IssueProjectRestore" && after._tag === "Live"),
		ArchivedIsFrozen: ({ before, command, events }) =>
			before._tag !== "Archived" || events.length === 0 || command._tag === "IssueProjectRestore",
		FinishingArchivesNothing: ({ before, after, events }) =>
			events.every((event) => event._tag !== "IssueProjectStatusSet") || after._tag === before._tag,
		WasGuardsTheWrite: ({ before, command, events }) =>
			events.length === 0 ||
			before._tag !== "Live" ||
			((command._tag !== "IssueProjectRename" || before.title === command.was) &&
				(command._tag !== "IssueProjectDescribe" || before.description === command.was) &&
				(command._tag !== "IssueProjectSetStatus" || before.status === command.was) &&
				(command._tag !== "IssueProjectSetPriority" || before.priority === command.was) &&
				(command._tag !== "IssueProjectSetStart" || before.start === command.was) &&
				(command._tag !== "IssueProjectSetTarget" || before.target === command.was)),
	},
	commands: [
		IssueProjectRename,
		IssueProjectDescribe,
		IssueProjectSetStatus,
		IssueProjectSetPriority,
		IssueProjectSetStart,
		IssueProjectSetTarget,
		IssueProjectArchive,
		IssueProjectRestore,
	],
	events: [IssueProjectCreated, IssueProjectLeadSet],
	keyOf: (command) => command.projectId,
	decide: {
		IssueProjectRename: Effect.fn(function* (project, command) {
			const live = liveOr(project)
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
						new IssueProjectRenamed({
							from: { subject: command.projectId, box: live.title },
							to: command.title,
							stamp,
						}),
					]
		}),
		IssueProjectDescribe: Effect.fn(function* (project, command) {
			const live = liveOr(project)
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
						new IssueProjectDescribed({
							from: { subject: command.projectId, box: live.description },
							to: command.description,
							stamp,
						}),
					]
		}),
		IssueProjectSetStatus: Effect.fn(function* (project, command) {
			const live = liveOr(project)
			if (live._tag !== "Live") {
				return yield* live
			}
			if (live.status !== command.was) {
				return yield* new Changed({ found: live.status })
			}
			const stamp = yield* CurrentStamp
			return live.status === command.status
				? []
				: [new IssueProjectStatusSet({ from: live.status, to: command.status, stamp })]
		}),
		IssueProjectSetPriority: Effect.fn(function* (project, command) {
			const live = liveOr(project)
			if (live._tag !== "Live") {
				return yield* live
			}
			if (live.priority !== command.was) {
				return yield* new Changed({ found: live.priority })
			}
			const stamp = yield* CurrentStamp
			return live.priority === command.priority
				? []
				: [new IssueProjectPrioritySet({ from: live.priority, to: command.priority, stamp })]
		}),
		IssueProjectSetStart: Effect.fn(function* (project, command) {
			const live = liveOr(project)
			if (live._tag !== "Live") {
				return yield* live
			}
			if (live.start !== command.was) {
				return yield* new Changed({ found: live.start === null ? null : String(live.start) })
			}
			const stamp = yield* CurrentStamp
			if (live.start === command.start) {
				return []
			}
			// A start after the target moves the target with it, so the project never ends before it begins.
			const target =
				command.start !== null && live.target !== null && command.start > live.target
					? [new IssueProjectTargetSet({ from: live.target, to: command.start, stamp })]
					: []
			return [new IssueProjectStartSet({ from: live.start, to: command.start, stamp }), ...target]
		}),
		IssueProjectSetTarget: Effect.fn(function* (project, command) {
			const live = liveOr(project)
			if (live._tag !== "Live") {
				return yield* live
			}
			if (live.target !== command.was) {
				return yield* new Changed({ found: live.target === null ? null : String(live.target) })
			}
			const stamp = yield* CurrentStamp
			if (live.target === command.target) {
				return []
			}
			// A target before the start moves the start with it.
			const start =
				command.target !== null && live.start !== null && command.target < live.start
					? [new IssueProjectStartSet({ from: live.start, to: command.target, stamp })]
					: []
			return [new IssueProjectTargetSet({ from: live.target, to: command.target, stamp }), ...start]
		}),
		IssueProjectArchive: Effect.fn(function* (project) {
			if (project._tag === "Absent") {
				return yield* new IssueProjectNotCreated()
			}
			const stamp = yield* CurrentStamp
			return project._tag === "Archived" ? [] : [new IssueProjectArchived({ stamp })]
		}),
		IssueProjectRestore: Effect.fn(function* (project) {
			if (project._tag === "Absent") {
				return yield* new IssueProjectNotCreated()
			}
			const stamp = yield* CurrentStamp
			return project._tag === "Live" ? [] : [new IssueProjectRestored({ stamp })]
		}),
	},
	evolve: {
		IssueProjectCreated: (_, event) => ({
			_tag: "Live" as const,
			title: event.title.box,
			description: event.description.box,
			status: event.status,
			priority: event.priority,
			lead: event.lead,
			start: event.start,
			target: event.target,
		}),
		IssueProjectRenamed: (project, event) => edited(project, { title: event.to.box }),
		IssueProjectDescribed: (project, event) => edited(project, { description: event.to.box }),
		IssueProjectStatusSet: (project, event) => edited(project, { status: event.to }),
		IssueProjectPrioritySet: (project, event) => edited(project, { priority: event.to }),
		IssueProjectStartSet: (project, event) => edited(project, { start: event.to }),
		IssueProjectTargetSet: (project, event) => edited(project, { target: event.to }),
		IssueProjectLeadSet: (project, event) => edited(project, { lead: event.to }),
		IssueProjectArchived: (project) =>
			project._tag === "Live" ? { ...project, _tag: "Archived" as const } : project,
		IssueProjectRestored: (project) =>
			project._tag === "Archived" ? { ...project, _tag: "Live" as const } : project,
	},
}) {}
