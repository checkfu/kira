import { Acts, dayOf, decode } from "./DoorSchemas.ts"
import type { Command, Done, DoorCall } from "./DoorSchemas.ts"
import type { DoorCore } from "./DoorRunCore.ts"

type ProjectsCommand = Extract<
	Command,
	| "ProjectCreate"
	| "ProjectRename"
	| "ProjectDescribe"
	| "ProjectSetStatus"
	| "ProjectSetPriority"
	| "ProjectSetLead"
	| "ProjectSetStart"
	| "ProjectSetTarget"
	| "ProjectArchive"
	| "ProjectRestore"
>

/** The door's projects commands. */
export const makeProjectsActs = (core: DoorCore) => {
	const { board, editProject, findProject, personOrNone } = core
	return (command: ProjectsCommand, input: unknown, call: DoorCall, key: string): Done => {
		switch (command) {
			case "ProjectCreate": {
				const given = decode(Acts.ProjectCreate.input, input)
				const created = board.projects.create(
					{
						id: call.newId("project"),
						title: given.name,
						...(given.description === undefined ? {} : { description: given.description }),
						...(given.status === undefined ? {} : { status: given.status }),
						...(given.priority === undefined ? {} : { priority: given.priority }),
						lead: personOrNone(given.lead, call),
						start: dayOf(given.start ?? null),
						target: dayOf(given.target ?? null),
					},
					call.actor,
					key,
				)
				return { done: `Created the project ${given.name}`, project: created.id }
			}
			case "ProjectRename": {
				const given = decode(Acts.ProjectRename.input, input)
				const { id } = editProject(given.project, "title", given.name, undefined, call, key)
				return { done: `Renamed ${given.project} to ${given.name}`, project: id }
			}
			case "ProjectDescribe": {
				const given = decode(Acts.ProjectDescribe.input, input)
				const { id } = editProject(
					given.project,
					"description",
					given.description,
					given.was,
					call,
					key,
				)
				return { done: `Described ${given.project}`, project: id }
			}
			case "ProjectSetStatus": {
				const given = decode(Acts.ProjectSetStatus.input, input)
				const { id } = editProject(given.project, "status", given.status, given.was, call, key)
				return { done: `Set the status of ${given.project}`, project: id }
			}
			case "ProjectSetPriority": {
				const given = decode(Acts.ProjectSetPriority.input, input)
				const { id } = editProject(given.project, "priority", given.priority, given.was, call, key)
				return { done: `Set the priority of ${given.project}`, project: id }
			}
			case "ProjectSetLead": {
				const given = decode(Acts.ProjectSetLead.input, input)
				const was = given.was === undefined ? undefined : personOrNone(given.was, call)
				const { id } = editProject(
					given.project,
					"lead",
					personOrNone(given.lead, call),
					was,
					call,
					key,
				)
				return { done: `Set the lead of ${given.project}`, project: id }
			}
			case "ProjectSetStart": {
				const given = decode(Acts.ProjectSetStart.input, input)
				const start = dayOf(given.start)
				const { id, before } = editProject(given.project, "start", start, undefined, call, key)
				return {
					done:
						start !== null && before.target !== null && start > before.target
							? `Set the start of ${given.project}, and moved its target to the same day`
							: `Set the start of ${given.project}`,
					project: id,
				}
			}
			case "ProjectSetTarget": {
				const given = decode(Acts.ProjectSetTarget.input, input)
				const target = dayOf(given.target)
				const { id, before } = editProject(given.project, "target", target, undefined, call, key)
				return {
					done:
						target !== null && before.start !== null && target < before.start
							? `Set the target of ${given.project}, and moved its start to the same day`
							: `Set the target of ${given.project}`,
					project: id,
				}
			}
			case "ProjectArchive":
			case "ProjectRestore": {
				const given = decode(Acts[command].input, input)
				const archive = command === "ProjectArchive"
				const listed = findProject(given.project)
				if (listed.archived === archive) {
					return {
						done: `${listed.title} is already ${archive ? "archived" : "not archived"}`,
						project: listed.id,
					}
				}
				const { id } = editProject(given.project, "archived", archive, !archive, call, key)
				return { done: `${archive ? "Archived" : "Restored"} ${given.project}`, project: id }
			}
		}
	}
}
