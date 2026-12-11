import * as Domain from "@alchemy.run/domain"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { Email } from "../Email.ts"
import { Archived } from "@kira/kit/Archived.rejection"
import { Changed } from "@kira/kit/Changed.rejection"
import { CurrentStamp } from "@kira/kit/Stamp"
import { TextReference } from "@kira/kit/Text"
import { Priority } from "../Values.ts"
import { ProjectId } from "./Project.id.ts"
import { Day, ProjectStatus } from "./Project.values.ts"
import { ProjectCreated } from "./ProjectCreate.command.ts"
import {
	ProjectArchive,
	ProjectArchived,
	ProjectDescribe,
	ProjectDescribed,
	ProjectLeadSet,
	ProjectPrioritySet,
	ProjectRename,
	ProjectRenamed,
	ProjectRestore,
	ProjectRestored,
	ProjectSetPriority,
	ProjectSetStart,
	ProjectSetStatus,
	ProjectSetTarget,
	ProjectStartSet,
	ProjectStatusSet,
	ProjectTargetSet,
} from "./ProjectEdit.command.ts"
import { ProjectNotCreated } from "./ProjectRejections.ts"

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

export const ProjectState = Schema.Union([
	Schema.TaggedStruct("Absent", {}),
	Live,
	Schema.TaggedStruct("Archived", ProjectFields),
])
export type ProjectState = typeof ProjectState.Type

/** The project, if a member's edit may change it: it exists and is not archived. */
const liveOr = (project: ProjectState): Live | ProjectNotCreated | Archived =>
	project._tag === "Live"
		? project
		: project._tag === "Absent"
			? new ProjectNotCreated()
			: new Archived()

const edited = (project: ProjectState, change: Partial<Live>): ProjectState =>
	project._tag === "Live" ? { ...project, ...change } : project

export class Project extends Domain.Aggregate("Project", {
	id: ProjectId,
	state: ProjectState,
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
			(command._tag === "ProjectArchive" && after._tag === "Archived") ||
			(command._tag === "ProjectRestore" && after._tag === "Live"),
		ArchivedIsFrozen: ({ before, command, events }) =>
			before._tag !== "Archived" || events.length === 0 || command._tag === "ProjectRestore",
		FinishingArchivesNothing: ({ before, after, events }) =>
			events.every((event) => event._tag !== "ProjectStatusSet") || after._tag === before._tag,
		WasGuardsTheWrite: ({ before, command, events }) =>
			events.length === 0 ||
			before._tag !== "Live" ||
			((command._tag !== "ProjectRename" || before.title === command.was) &&
				(command._tag !== "ProjectDescribe" || before.description === command.was) &&
				(command._tag !== "ProjectSetStatus" || before.status === command.was) &&
				(command._tag !== "ProjectSetPriority" || before.priority === command.was) &&
				(command._tag !== "ProjectSetStart" || before.start === command.was) &&
				(command._tag !== "ProjectSetTarget" || before.target === command.was)),
	},
	commands: [
		ProjectRename,
		ProjectDescribe,
		ProjectSetStatus,
		ProjectSetPriority,
		ProjectSetStart,
		ProjectSetTarget,
		ProjectArchive,
		ProjectRestore,
	],
	events: [ProjectCreated, ProjectLeadSet],
	keyOf: (command) => command.projectId,
	decide: {
		ProjectRename: Effect.fn(function* (project, command) {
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
						new ProjectRenamed({
							from: { subject: command.projectId, box: live.title },
							to: command.title,
							stamp,
						}),
					]
		}),
		ProjectDescribe: Effect.fn(function* (project, command) {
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
						new ProjectDescribed({
							from: { subject: command.projectId, box: live.description },
							to: command.description,
							stamp,
						}),
					]
		}),
		ProjectSetStatus: Effect.fn(function* (project, command) {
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
				: [new ProjectStatusSet({ from: live.status, to: command.status, stamp })]
		}),
		ProjectSetPriority: Effect.fn(function* (project, command) {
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
				: [new ProjectPrioritySet({ from: live.priority, to: command.priority, stamp })]
		}),
		ProjectSetStart: Effect.fn(function* (project, command) {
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
					? [new ProjectTargetSet({ from: live.target, to: command.start, stamp })]
					: []
			return [new ProjectStartSet({ from: live.start, to: command.start, stamp }), ...target]
		}),
		ProjectSetTarget: Effect.fn(function* (project, command) {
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
					? [new ProjectStartSet({ from: live.start, to: command.target, stamp })]
					: []
			return [new ProjectTargetSet({ from: live.target, to: command.target, stamp }), ...start]
		}),
		ProjectArchive: Effect.fn(function* (project) {
			if (project._tag === "Absent") {
				return yield* new ProjectNotCreated()
			}
			const stamp = yield* CurrentStamp
			return project._tag === "Archived" ? [] : [new ProjectArchived({ stamp })]
		}),
		ProjectRestore: Effect.fn(function* (project) {
			if (project._tag === "Absent") {
				return yield* new ProjectNotCreated()
			}
			const stamp = yield* CurrentStamp
			return project._tag === "Live" ? [] : [new ProjectRestored({ stamp })]
		}),
	},
	evolve: {
		ProjectCreated: (_, event) => ({
			_tag: "Live" as const,
			title: event.title.box,
			description: event.description.box,
			status: event.status,
			priority: event.priority,
			lead: event.lead,
			start: event.start,
			target: event.target,
		}),
		ProjectRenamed: (project, event) => edited(project, { title: event.to.box }),
		ProjectDescribed: (project, event) => edited(project, { description: event.to.box }),
		ProjectStatusSet: (project, event) => edited(project, { status: event.to }),
		ProjectPrioritySet: (project, event) => edited(project, { priority: event.to }),
		ProjectStartSet: (project, event) => edited(project, { start: event.to }),
		ProjectTargetSet: (project, event) => edited(project, { target: event.to }),
		ProjectLeadSet: (project, event) => edited(project, { lead: event.to }),
		ProjectArchived: (project) =>
			project._tag === "Live" ? { ...project, _tag: "Archived" as const } : project,
		ProjectRestored: (project) =>
			project._tag === "Archived" ? { ...project, _tag: "Live" as const } : project,
	},
}) {}
