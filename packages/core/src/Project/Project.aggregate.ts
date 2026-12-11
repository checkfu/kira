import * as Domain from "@alchemy.run/domain"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { Email } from "../Email.ts"
import { Changed } from "@kira/kit/Refusal"
import * as Record from "@kira/kit/Record"
import { CurrentStamp } from "@kira/kit/Stamp"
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
	ProjectPurge,
	ProjectPurged,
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

const ProjectFields = {
	...Record.common("Project"),
	status: ProjectStatus,
	priority: Priority,
	lead: Schema.NullOr(Email),
	start: Schema.NullOr(Day),
	target: Schema.NullOr(Day),
}

export const ProjectState = Schema.Union([
	Schema.TaggedStruct("Absent", {}),
	Schema.TaggedStruct("Live", ProjectFields),
	Schema.TaggedStruct("Archived", ProjectFields),
	Schema.TaggedStruct("Purged", Record.kept("Project")),
])
export type ProjectState = typeof ProjectState.Type

/** The commands that move a project between stages. */
const lifecycle: Record.Lifecycle = {
	archive: "ProjectArchive",
	restore: "ProjectRestore",
	purge: "ProjectPurge",
}

export class Project extends Domain.Aggregate("Project", {
	id: ProjectId,
	state: ProjectState,
	initial: { _tag: "Absent" },
	invariants: {
		TopsHaveNoHome: Record.topsHaveNoHome,
		StartsBeforeItsTarget: (project) =>
			project._tag === "Absent" ||
			project._tag === "Purged" ||
			project.start === null ||
			project.target === null ||
			project.start <= project.target,
	},
	transitions: {
		NothingIsLost: Record.nothingIsLost,
		TypeNeverChanges: Record.typeNeverChanges,
		FollowsLifecycle: (step) => Record.followsLifecycle(step, lifecycle),
		ArchivedIsFrozen: (step) => Record.archivedIsFrozen(step, lifecycle),
		UnlessChangedSinceGuards: Record.unlessChangedSinceGuards,
		FromIsWhatWasThere: ({ before, events }) =>
			before._tag !== "Live" ||
			events.every(
				(event) =>
					(event._tag !== "ProjectRenamed" || event.from.box === before.title) &&
					(event._tag !== "ProjectDescribed" || event.from.box === before.description) &&
					(event._tag !== "ProjectStatusSet" || event.from === before.status) &&
					(event._tag !== "ProjectPrioritySet" || event.from === before.priority) &&
					(event._tag !== "ProjectStartSet" || event.from === before.start) &&
					(event._tag !== "ProjectTargetSet" || event.from === before.target) &&
					(event._tag !== "ProjectLeadSet" || event.from === before.lead),
			),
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
		ProjectPurge,
	],
	events: [ProjectCreated, ProjectLeadSet],
	keyOf: (command) => command.projectId,
	decide: {
		ProjectRename: (project, command) =>
			Record.rename(
				project,
				command.was,
				command.title.box,
				(from, stamp) =>
					new ProjectRenamed({
						from: { subject: command.projectId, box: from },
						to: command.title,
						stamp,
					}),
			),
		ProjectDescribe: (project, command) =>
			Record.describe(
				project,
				command.was,
				command.description.box,
				(from, stamp) =>
					new ProjectDescribed({
						from: { subject: command.projectId, box: from },
						to: command.description,
						stamp,
					}),
			),
		ProjectSetStatus: Effect.fn(function* (project, command) {
			const live = Record.liveOr(project)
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
			const live = Record.liveOr(project)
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
			const live = Record.liveOr(project)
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
			const live = Record.liveOr(project)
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
		ProjectArchive: (project, command, { version }) =>
			Record.archive(
				project,
				command.unlessChangedSince,
				version,
				(stamp) => new ProjectArchived({ stamp }),
			),
		ProjectRestore: (project, command, { version }) =>
			Record.restore(
				project,
				command.unlessChangedSince,
				version,
				(stamp) => new ProjectRestored({ stamp }),
			),
		ProjectPurge: (project) => Record.purge(project, (stamp) => new ProjectPurged({ stamp })),
	},
	evolve: {
		ProjectCreated: (_, event, at) =>
			Record.created(
				"Project",
				{
					title: event.title.box,
					description: event.description.box,
					status: event.status,
					priority: event.priority,
					lead: event.lead,
					start: event.start,
					target: event.target,
				},
				at,
			),
		ProjectRenamed: (project, event, at) => Record.edited(project, { title: event.to.box }, at),
		ProjectDescribed: (project, event, at) =>
			Record.edited(project, { description: event.to.box }, at),
		ProjectStatusSet: (project, event, at) => Record.edited(project, { status: event.to }, at),
		ProjectPrioritySet: (project, event, at) => Record.edited(project, { priority: event.to }, at),
		ProjectStartSet: (project, event, at) => Record.edited(project, { start: event.to }, at),
		ProjectTargetSet: (project, event, at) => Record.edited(project, { target: event.to }, at),
		ProjectLeadSet: (project, event, at) => Record.edited(project, { lead: event.to }, at),
		ProjectArchived: (project, _, at) => Record.archived(project, at),
		ProjectRestored: (project, _, at) => Record.restored(project, at),
		ProjectPurged: (project, _, at) => Record.purged(project, "Project", at),
	},
}) {}
