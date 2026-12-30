import { daysText } from "./Cycles.ts"
import { Acts, dayOf, dayRead, decode } from "./DoorSchemas.ts"
import type { Command, Done, DoorCall } from "./DoorSchemas.ts"
import { labelIdsText } from "./Labels.ts"
import { refusal } from "./Refused.ts"
import { ON_TRIAGE } from "./TriageOrder.ts"
import type { DoorCore } from "./DoorRunCore.ts"

type IssuesCommand = Extract<
	Command,
	| "IssueFile"
	| "IssueRename"
	| "IssueDescribe"
	| "IssueSetStatus"
	| "IssueSetPriority"
	| "IssueSetDue"
	| "IssueSetEstimate"
	| "IssueSetMilestone"
	| "IssueSetCycle"
	| "CycleCreate"
	| "CycleEdit"
	| "MilestoneCreate"
	| "MilestoneEdit"
	| "MilestoneRemove"
	| "IssueMove"
	| "IssueAssign"
	| "IssueDelegate"
	| "LabelCreate"
	| "LabelRename"
	| "LabelArchive"
	| "LabelRestore"
	| "IssueTemplateSave"
	| "IssueTemplateRemove"
	| "IssueSetLabels"
	| "IssueArchive"
	| "IssueRestore"
	| "IssueSetProject"
	| "IssueSetParent"
	| "IssueLink"
	| "IssueUnlink"
	| "IssueMarkDuplicate"
	| "IssueUnmarkDuplicate"
>

/** The door's issues commands. */
export const makeIssuesActs = (core: DoorCore) => {
	const {
		board,
		botOrNone,
		editIssue,
		findIssue,
		findProject,
		issue,
		keyOf,
		labelIdsNamed,
		linkOf,
		milestoneNamed,
		cycleNamed,
		personOrNone,
		projectOrNone,
	} = core
	return (command: IssuesCommand, input: unknown, call: DoorCall, key: string): Done => {
		switch (command) {
			case "IssueFile": {
				const given = decode(Acts.IssueFile.input, input)
				const again =
					given.again === undefined
						? undefined
						: board.repeats.filing(call.inRun, given.again, call.actor.at)
				if (again !== undefined && again.inTheWay._tag !== "Nothing") {
					return {
						done:
							again.inTheWay._tag === "StillOpen"
								? `Filed nothing: ${keyOf(again.inTheWay.number)}, the last one, is still open`
								: `Filed nothing: ${keyOf(again.inTheWay.number)}, the last one, was filed too recently`,
					}
				}
				const filed = board.issues.file(
					{
						id: call.newId("issue"),
						title: given.title,
						...(given.description === undefined ? {} : { description: given.description }),
						...(given.status === undefined ? {} : { status: given.status }),
						...(given.priority === undefined ? {} : { priority: given.priority }),
						assignee: personOrNone(given.assignee, call),
						...(given.parent === undefined
							? { project: projectOrNone(given.project) }
							: { parent: findIssue(given.parent).id }),
						...(given.labels === undefined ? {} : { labels: labelIdsNamed(given.labels) }),
						...(given.estimate === undefined ? {} : { estimate: given.estimate }),
						...(given.due !== undefined
							? { due: dayOf(given.due) }
							: given.dueIn === undefined
								? {}
								: {
										due: board.repeats.dueIn(
											call.inRun,
											given.again?.timezone ?? "UTC",
											given.dueIn,
											call.actor.at,
										),
									}),
					},
					call.actor,
					key,
					again?.outside,
				)
				if (again !== undefined) {
					board.repeats.filed(filed.id, again.automation)
				}
				return issue(filed.number, "Filed")
			}
			case "IssueRename": {
				const given = decode(Acts.IssueRename.input, input)
				return issue(editIssue(given.issue, "title", given.title, given.was, call, key), "Renamed")
			}
			case "IssueDescribe": {
				const given = decode(Acts.IssueDescribe.input, input)
				return issue(
					editIssue(given.issue, "description", given.description, given.was, call, key),
					"Described",
				)
			}
			case "IssueSetStatus": {
				const given = decode(Acts.IssueSetStatus.input, input)
				return issue(
					editIssue(given.issue, "status", given.status, given.was, call, key),
					"Set the status of",
				)
			}
			case "IssueSetPriority": {
				const given = decode(Acts.IssueSetPriority.input, input)
				return issue(
					editIssue(given.issue, "priority", given.priority, given.was, call, key),
					"Set the priority of",
				)
			}
			case "IssueSetDue": {
				const given = decode(Acts.IssueSetDue.input, input)
				const due = dayOf(given.due)
				return issue(
					editIssue(
						given.issue,
						"due",
						due,
						given.was === undefined ? undefined : dayOf(given.was),
						call,
						key,
					),
					due === null ? "Cleared the due date of" : "Set the due date of",
				)
			}
			case "IssueSetEstimate": {
				const given = decode(Acts.IssueSetEstimate.input, input)
				return issue(
					editIssue(given.issue, "estimate", given.estimate, given.was, call, key),
					given.estimate === null ? "Cleared the estimate of" : "Set the estimate of",
				)
			}
			case "IssueSetMilestone": {
				const given = decode(Acts.IssueSetMilestone.input, input)
				const listed = findIssue(given.issue)
				const to = given.milestone === null ? null : milestoneNamed(listed.project, given.milestone)
				const number = editIssue(given.issue, "milestone", to?.id ?? null, undefined, call, key)
				return {
					...issue(number, ""),
					done:
						to === null
							? `Took ${keyOf(number)} out of its milestone`
							: `Put ${keyOf(number)} in the milestone ${to.name}`,
				}
			}
			case "IssueSetCycle": {
				const given = decode(Acts.IssueSetCycle.input, input)
				const to = given.cycle === null ? null : cycleNamed(given.cycle)
				const number = editIssue(given.issue, "cycle", to?.id ?? null, undefined, call, key)
				return {
					...issue(number, ""),
					done:
						to === null
							? `Took ${keyOf(number)} out of its cycle`
							: `Put ${keyOf(number)} in the cycle ${to.name}`,
				}
			}
			case "CycleCreate": {
				const given = decode(Acts.CycleCreate.input, input)
				const made = board.cycles.create(
					{
						id: call.newId("cycle"),
						name: given.name,
						start: dayRead(given.start),
						end: dayRead(given.end),
					},
					call.actor,
					key,
				)
				return { done: `Made the cycle ${made.name}` }
			}
			case "CycleEdit": {
				const given = decode(Acts.CycleEdit.input, input)
				if (given.name === undefined && given.start === undefined && given.end === undefined) {
					throw refusal("BadInput", "Give name, start or end.")
				}
				const found = cycleNamed(given.cycle)
				if (given.name !== undefined) {
					board.cycles.edit(found.id, "name", found.name, given.name, call.actor, `${key}:name`)
				}
				if (given.start !== undefined || given.end !== undefined) {
					board.cycles.edit(
						found.id,
						"days",
						daysText(found.start, found.end),
						daysText(
							given.start === undefined ? found.start : dayRead(given.start),
							given.end === undefined ? found.end : dayRead(given.end),
						),
						call.actor,
						`${key}:days`,
					)
				}
				return { done: `Changed the cycle ${given.cycle}` }
			}
			case "MilestoneCreate": {
				const given = decode(Acts.MilestoneCreate.input, input)
				const project = findProject(given.project)
				const made = board.milestones.create(
					{
						id: call.newId("milestone"),
						project: project.id,
						name: given.name,
						...(given.target === undefined ? {} : { target: dayOf(given.target) }),
					},
					call.actor,
					key,
				)
				return { done: `Made the milestone ${made.name} in ${given.project}`, project: project.id }
			}
			case "MilestoneEdit": {
				const given = decode(Acts.MilestoneEdit.input, input)
				if (given.name === undefined && given.target === undefined) {
					throw refusal("BadInput", "Give a new name, a target day, or both.")
				}
				const project = findProject(given.project)
				const found = milestoneNamed(project.id, given.milestone)
				if (given.name !== undefined && given.name !== found.name) {
					board.milestones.edit(found.id, "name", found.name, given.name, call.actor, `${key}:name`)
				}
				if (given.target !== undefined) {
					board.milestones.edit(
						found.id,
						"target",
						found.target,
						dayOf(given.target),
						call.actor,
						`${key}:target`,
					)
				}
				return { done: `Changed the milestone ${given.milestone}`, project: project.id }
			}
			case "MilestoneRemove": {
				const given = decode(Acts.MilestoneRemove.input, input)
				const project = findProject(given.project)
				const found = milestoneNamed(project.id, given.milestone)
				board.milestones.edit(found.id, "archived", false, true, call.actor, key)
				return { done: `Deleted the milestone ${found.name}`, project: project.id }
			}
			case "IssueMove": {
				const given = decode(Acts.IssueMove.input, input)
				const moved = findIssue(given.issue)
				board.issues.reorder(
					moved.id,
					given.before === undefined ? null : findIssue(given.before).id,
				)
				return issue(moved.number, "Moved")
			}
			case "IssueAssign": {
				const given = decode(Acts.IssueAssign.input, input)
				const was = given.was === undefined ? undefined : personOrNone(given.was, call)
				return issue(
					editIssue(given.issue, "assignee", personOrNone(given.assignee, call), was, call, key),
					given.assignee === null ? "Unassigned" : "Assigned",
				)
			}
			case "IssueDelegate": {
				const given = decode(Acts.IssueDelegate.input, input)
				const was = given.was === undefined ? undefined : botOrNone(given.was, call)
				const result = issue(
					editIssue(given.issue, "delegate", botOrNone(given.agent, call), was, call, key),
					given.agent === null ? "Took the agent off" : "Delegated",
				)
				return given.agent !== null && call.actor.kind === "agent"
					? { ...result, done: `${result.done}. No run was started by this assignment.` }
					: result
			}
			case "LabelCreate": {
				const given = decode(Acts.LabelCreate.input, input)
				const made = board.labels.create(
					{
						id: call.newId("label"),
						name: given.name,
						...(given.color === undefined ? {} : { color: given.color }),
					},
					call.actor,
					key,
				)
				return { done: `Made the label ${made.name}` }
			}
			case "LabelRename":
			case "LabelArchive": {
				const { label: name } = decode(Acts[command].input, input)
				const label = board.labels.named(name)
				if (label === undefined) {
					throw refusal("NotFound", `There's no label named ${name}.`)
				}
				if (command === "LabelArchive") {
					board.labels.edit(label.id, "archived", false, true, call.actor, key)
					return { done: `Archived the label ${label.name}` }
				}
				const { name: to } = decode(Acts.LabelRename.input, input)
				board.labels.edit(label.id, "name", label.name, to, call.actor, key)
				return { done: `Renamed the label ${label.name} to ${to}` }
			}
			case "LabelRestore": {
				const { label: name, id } = decode(Acts.LabelRestore.input, input)
				const wanted = name.trim().toLowerCase()
				const matches = board.labels
					.list(true)
					.filter((each) => each.archived && each.name.toLowerCase() === wanted)
				if (id === undefined && matches.length > 1) {
					const choices = matches.map((each) => `${each.id} (${each.color})`).join(", ")
					throw refusal(
						"BadInput",
						`${matches.length} archived labels are named ${name}. Give the name and one id from ${choices}.`,
					)
				}
				const label = id === undefined ? matches[0] : matches.find((each) => each.id === id)
				if (label === undefined) {
					throw refusal(
						"NotFound",
						`There's no archived label named ${name}${id === undefined ? "" : ` with id ${id}`}.`,
					)
				}
				board.labels.edit(label.id, "archived", true, false, call.actor, key)
				return { done: `Restored the label ${label.name}` }
			}
			case "IssueTemplateSave": {
				const given = decode(Acts.IssueTemplateSave.input, input)
				const id = call.newId("template")
				board.issueTemplates.save(
					{
						id,
						name: given.name,
						...(given.title === undefined ? {} : { title: given.title }),
						...(given.description === undefined ? {} : { description: given.description }),
						...(given.status === undefined ? {} : { status: given.status }),
						...(given.priority === undefined ? {} : { priority: given.priority }),
						...(given.assignee === undefined
							? {}
							: given.assignee?.trim().toLowerCase() === ON_TRIAGE
								? { assigneeOnTriage: true }
								: { assignee: personOrNone(given.assignee, call) }),
						...(given.project === undefined ? {} : { project: projectOrNone(given.project) }),
						...(given.labels === undefined ? {} : { labels: labelIdsNamed(given.labels) }),
						...(given.estimate === undefined ? {} : { estimate: given.estimate }),
					},
					call.actor,
					key,
				)
				return { done: `Kept the template ${given.name} (${id})` }
			}
			case "IssueTemplateRemove": {
				const given = decode(Acts.IssueTemplateRemove.input, input)
				const found = board.issueTemplates.named(given.template)
				if (found.length === 0) {
					throw refusal("NotFound", "There's no such template. Search lists them.")
				}
				if (found.length > 1) {
					throw refusal(
						"BadInput",
						`${found.length} templates are named ${given.template}. Name one by its id: ${found.map((template) => template.id).join(", ")}.`,
					)
				}
				board.issueTemplates.remove(found[0]?.id ?? "", call.actor, key)
				return { done: `Removed the template ${found[0]?.name ?? ""}` }
			}
			case "IssueSetLabels": {
				const given = decode(Acts.IssueSetLabels.input, input)
				const listed = findIssue(given.issue)
				const current = board.issues.get(listed.id)
				if (current === undefined) {
					throw refusal("NotFound", "That isn't here. Search lists what there is.")
				}
				const labels = labelIdsNamed(given.labels, current.labels, given.was)
				board.issues.edit(
					listed.id,
					"labels",
					labelIdsText(current.labels),
					labelIdsText(given.keep === true ? [...current.labels, ...labels] : labels),
					call.actor,
					key,
				)
				return issue(listed.number, given.labels.length === 0 ? "Took the labels off" : "Labelled")
			}
			case "IssueArchive":
			case "IssueRestore": {
				const given = decode(Acts[command].input, input)
				const archive = command === "IssueArchive"
				const listed = findIssue(given.issue)
				// one already so is not changed again: that would answer "changed since you saw it"
				if (listed.archived === archive) {
					return {
						done: `${keyOf(listed.number)} is already ${archive ? "archived" : "not archived"}`,
						issue: listed.number,
					}
				}
				const below = board.issues.archivedWith(listed.id)
				editIssue(given.issue, "archived", archive, !archive, call, key)
				// those under it go and come back with it
				const along = archive ? board.issues.archivedWith(listed.id) : below
				return {
					done: `${archive ? "Archived" : "Restored"} ${keyOf(listed.number)}${along === 0 ? "" : ` and the ${along === 1 ? "sub-issue" : `${along} sub-issues`} under it`}`,
					issue: listed.number,
				}
			}
			case "IssueSetProject": {
				const given = decode(Acts.IssueSetProject.input, input)
				const was = given.was === undefined ? undefined : projectOrNone(given.was)
				return issue(
					editIssue(given.issue, "project", projectOrNone(given.project), was, call, key),
					given.project === null ? "Took out of its project" : `Moved to ${given.project}:`,
				)
			}
			case "IssueSetParent": {
				const given = decode(Acts.IssueSetParent.input, input)
				const parent = given.parent === null ? null : findIssue(given.parent)
				return issue(
					editIssue(given.issue, "parent", parent?.id ?? null, undefined, call, key),
					parent === null ? "Moved to the top:" : `Made a sub-issue of ${keyOf(parent.number)}:`,
				)
			}
			case "IssueLink": {
				const given = decode(Acts.IssueLink.input, input)
				const link = linkOf(given)
				board.links.link(link.link, call.actor, key)
				return { done: `Linked: ${link.said}`, issue: link.number }
			}
			case "IssueUnlink": {
				const given = decode(Acts.IssueUnlink.input, input)
				const link = linkOf(given)
				board.links.unlink(link.link, call.actor, key)
				return { done: `Unlinked: ${link.said}`, issue: link.number }
			}
			case "IssueMarkDuplicate": {
				const given = decode(Acts.IssueMarkDuplicate.input, input)
				const original = findIssue(given.of)
				return issue(
					editIssue(given.issue, "original", original.id, undefined, call, key),
					`Marked as a duplicate of ${keyOf(original.number)}:`,
				)
			}
			case "IssueUnmarkDuplicate": {
				const given = decode(Acts.IssueUnmarkDuplicate.input, input)
				return issue(editIssue(given.issue, "original", null, undefined, call, key), "Unmarked")
			}
		}
	}
}
