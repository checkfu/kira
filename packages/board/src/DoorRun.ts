import type { Board } from "./Board.ts"
import { refusal } from "./Refused.ts"
import type { Value } from "./Sql.ts"
import { dayOf as utcDayOf, undoLines } from "./Sessions.ts"
import type { DoorFinders } from "./DoorFinders.ts"
import type { Command, LinkWord, DoorCall, Done } from "./DoorSchemas.ts"
import { Acts, dayOf, decode } from "./DoorSchemas.ts"

/** A session's title when the agent gave none: the prompt's first line. */
const titleOfPrompt = (prompt: string): string => {
	const line = (prompt.trim().split("\n")[0] ?? "").trim()
	return line === "" ? "Coding session" : line.length > 80 ? `${line.slice(0, 79)}…` : line
}

/** The door's commands: what `act` runs, one case a command. */
export const makeDoorRun = (board: Board, finders: DoorFinders) => {
	const {
		keyOf,

		findTask,
		findProject,
		findChannel,
		machineFor,

		agentOrNone,
		personOrNone,
		projectOrNone,
		findDoc,
		homeOfDoc,
	} = finders
	/** Changes one field of a task the agent names by key. `was` left out is the field as it is now. */
	const editTask = (
		key: string,
		field:
			| "title"
			| "description"
			| "status"
			| "priority"
			| "assignee"
			| "project"
			| "original"
			| "parent"
			| "delegate"
			| "archived",
		to: Value,
		was: Value | undefined,
		call: DoorCall,
		commandKey: string,
	) => {
		const listed = findTask(key)
		const current = board.tasks.get(listed.id)
		if (current === undefined) {
			throw refusal("NotFound", "That isn't here. Search lists what there is.")
		}
		board.tasks.edit(
			listed.id,
			field,
			was === undefined ? current[field] : was,
			to,
			call.actor,
			commandKey,
		)
		return listed.number
	}
	const editProject = (
		name: string,
		field:
			| "title"
			| "description"
			| "status"
			| "priority"
			| "lead"
			| "start"
			| "target"
			| "archived",
		to: Value,
		was: Value | undefined,
		call: DoorCall,
		commandKey: string,
	) => {
		const listed = findProject(name)
		const current = board.projects.get(listed.id)
		if (current === undefined) {
			throw refusal("NotFound", "That isn't here. Search lists what there is.")
		}
		board.projects.edit(
			listed.id,
			field,
			was === undefined ? current[field] : was,
			to,
			call.actor,
			commandKey,
		)
		return { id: listed.id, before: current }
	}

	/** A link named at the door, as the board stores it. */
	const linkOf = (given: {
		readonly task: string
		readonly kind: LinkWord
		readonly to?: string | undefined
		readonly project?: string | undefined
	}) => {
		const from = findTask(given.task)
		if ((given.to === undefined) === (given.project === undefined)) {
			throw refusal(
				"BadInput",
				"Give the other task's key as to, or a project's name as project: one of them.",
			)
		}
		if (given.project !== undefined && given.kind !== "relates") {
			throw refusal("BadInput", "Only relates joins a task and a project.")
		}
		const otherTask = given.to === undefined ? undefined : findTask(given.to)
		const other =
			otherTask === undefined
				? {
						type: "project" as const,
						id: findProject(given.project ?? "").id,
						name: given.project ?? "",
					}
				: { type: "task" as const, id: otherTask.id, name: keyOf(otherTask.number) }
		const here = { type: "task" as const, id: from.id }
		const [source, target] = given.kind === "blocked_by" ? [other, here] : [here, other]
		return {
			number: from.number,
			said: `${keyOf(from.number)} ${given.kind} ${other.name}`,
			link: {
				sourceType: source.type,
				source: source.id,
				kind: given.kind === "relates" ? ("refs" as const) : ("blocks" as const),
				targetType: target.type,
				target: target.id,
			},
		}
	}
	const task = (number: number, done: string): Done => ({
		done: `${done} ${keyOf(number)}`,
		task: number,
	})
	const run = (command: Command, input: unknown, call: DoorCall, key: string): Done => {
		switch (command) {
			case "TaskFile": {
				const given = decode(Acts.TaskFile.input, input)
				const filed = board.tasks.file(
					{
						id: call.newId("task"),
						title: given.title,
						...(given.description === undefined ? {} : { description: given.description }),
						...(given.status === undefined ? {} : { status: given.status }),
						...(given.priority === undefined ? {} : { priority: given.priority }),
						assignee: personOrNone(given.assignee, call),
						...(given.parent === undefined
							? { project: projectOrNone(given.project) }
							: { parent: findTask(given.parent).id }),
					},
					call.actor,
					key,
				)
				return task(filed.number, "Filed")
			}
			case "TaskRename": {
				const given = decode(Acts.TaskRename.input, input)
				return task(editTask(given.task, "title", given.title, given.was, call, key), "Renamed")
			}
			case "TaskDescribe": {
				const given = decode(Acts.TaskDescribe.input, input)
				return task(
					editTask(given.task, "description", given.description, given.was, call, key),
					"Described",
				)
			}
			case "TaskSetStatus": {
				const given = decode(Acts.TaskSetStatus.input, input)
				return task(
					editTask(given.task, "status", given.status, given.was, call, key),
					"Set the status of",
				)
			}
			case "TaskSetPriority": {
				const given = decode(Acts.TaskSetPriority.input, input)
				return task(
					editTask(given.task, "priority", given.priority, given.was, call, key),
					"Set the priority of",
				)
			}
			case "TaskAssign": {
				const given = decode(Acts.TaskAssign.input, input)
				const was = given.was === undefined ? undefined : personOrNone(given.was, call)
				return task(
					editTask(given.task, "assignee", personOrNone(given.assignee, call), was, call, key),
					given.assignee === null ? "Unassigned" : "Assigned",
				)
			}
			case "TaskDelegate": {
				const given = decode(Acts.TaskDelegate.input, input)
				const was = given.was === undefined ? undefined : agentOrNone(given.was, call)
				return task(
					editTask(given.task, "delegate", agentOrNone(given.agent, call), was, call, key),
					given.agent === null ? "Took the agent off" : "Delegated",
				)
			}
			case "TaskArchive": {
				const given = decode(Acts.TaskArchive.input, input)
				return task(editTask(given.task, "archived", true, false, call, key), "Archived")
			}
			case "TaskRestore": {
				const given = decode(Acts.TaskRestore.input, input)
				return task(editTask(given.task, "archived", false, true, call, key), "Restored")
			}
			case "TaskSetProject": {
				const given = decode(Acts.TaskSetProject.input, input)
				const was = given.was === undefined ? undefined : projectOrNone(given.was)
				return task(
					editTask(given.task, "project", projectOrNone(given.project), was, call, key),
					given.project === null ? "Took out of its project" : `Moved to ${given.project}:`,
				)
			}
			case "MessagePost": {
				const given = decode(Acts.MessagePost.input, input)
				const home =
					given.task !== undefined
						? { homeType: "task" as const, task: findTask(given.task) }
						: given.project !== undefined
							? { homeType: "project" as const, project: findProject(given.project) }
							: given.channel !== undefined
								? { homeType: "channel" as const, channel: findChannel(given.channel) }
								: given.doc !== undefined
									? { homeType: "doc" as const, doc: findDoc(given.doc) }
									: undefined
				if (home === undefined) {
					throw refusal(
						"BadInput",
						"Give the task's key, the project's name, the channel's name or the doc's id to post in.",
					)
				}
				if (given.quote !== undefined && (home.homeType !== "doc" || given.replyTo !== undefined)) {
					throw refusal("BadInput", "quote is for a new comment on a doc.")
				}
				// where the quoted words are in the doc's text: its blocks are set apart by blank lines
				const found =
					home.homeType === "doc" && given.quote !== undefined
						? home.doc.text.indexOf(given.quote)
						: undefined
				if (found !== undefined && found < 0) {
					throw refusal(
						"BadInput",
						"Those words are not in the doc. Copy quote exactly from its text, within one paragraph.",
					)
				}
				board.messages.post(
					{
						id: call.newId("message"),
						homeType: home.homeType,
						home:
							home.homeType === "task"
								? home.task.id
								: home.homeType === "project"
									? home.project.id
									: home.homeType === "doc"
										? home.doc.id
										: home.channel.id,
						body: given.body.trim(),
						...(home.homeType !== "doc" || given.quote === undefined || found === undefined
							? {}
							: {
									spot: {
										quote: given.quote,
										at: home.doc.text.slice(0, found).split(/\n\s*\n/u).length - 1,
									},
								}),
						...(given.replyTo === undefined ? {} : { parent: given.replyTo }),
					},
					call.actor,
					key,
				)
				if (home.homeType === "channel") {
					return { done: `Posted in # ${home.channel.title}` }
				}
				if (home.homeType === "doc") {
					return { done: `Commented on ${home.doc.title}`, doc: home.doc.id }
				}
				return home.homeType === "task"
					? task(home.task.number, "Posted on")
					: { done: `Posted on ${home.project.title}`, project: home.project.id }
			}
			case "CodeStart": {
				// from the agent, or from what a person said yes to (there the machine is named by its id)
				const given = decode(Acts.CodeStart.input, input)
				const machine = machineFor(call.actor.for ?? call.actor.by, given.machine)
				const project = given.project === undefined ? null : findProject(given.project).id
				const session = board.code.open(
					{
						id: call.newId("code"),
						title: given.title ?? titleOfPrompt(given.prompt),
						project,
						machine: machine.id,
						harness: given.harness,
						prompt: given.prompt,
					},
					call.actor,
					key,
				)
				return {
					done: `Started "${session.title}" on ${machine.name}: ${call.link(`/code/${session.id}`)}`,
				}
			}
			case "MessageEdit": {
				const given = decode(Acts.MessageEdit.input, input)
				const message = board.messages.get(given.message)
				if (message === undefined) {
					throw refusal(
						"NotFound",
						"There is no message with that id. get shows a thread's messages.",
					)
				}
				board.messages.edit(
					message.id,
					"body",
					given.was ?? message.body,
					given.body.trim(),
					call.actor,
					key,
				)
				const home = message.homeType === "task" ? board.tasks.get(message.home) : undefined
				return home === undefined
					? { done: "Edited the message" }
					: task(home.number, "Edited a message on")
			}
			case "TaskSetParent": {
				const given = decode(Acts.TaskSetParent.input, input)
				const parent = given.parent === null ? null : findTask(given.parent)
				return task(
					editTask(given.task, "parent", parent?.id ?? null, undefined, call, key),
					parent === null ? "Moved to the top:" : `Made a subtask of ${keyOf(parent.number)}:`,
				)
			}
			case "TaskLink": {
				const given = decode(Acts.TaskLink.input, input)
				const link = linkOf(given)
				board.links.link(link.link, call.actor, key)
				return { done: `Linked: ${link.said}`, task: link.number }
			}
			case "TaskUnlink": {
				const given = decode(Acts.TaskUnlink.input, input)
				const link = linkOf(given)
				board.links.unlink(link.link, call.actor, key)
				return { done: `Unlinked: ${link.said}`, task: link.number }
			}
			case "TaskMarkDuplicate": {
				const given = decode(Acts.TaskMarkDuplicate.input, input)
				const original = findTask(given.of)
				return task(
					editTask(given.task, "original", original.id, undefined, call, key),
					`Marked as a duplicate of ${keyOf(original.number)}:`,
				)
			}
			case "TaskUnmarkDuplicate": {
				const given = decode(Acts.TaskUnmarkDuplicate.input, input)
				return task(editTask(given.task, "original", null, undefined, call, key), "Unmarked")
			}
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
			case "ProjectPostUpdate": {
				const given = decode(Acts.ProjectPostUpdate.input, input)
				const project = findProject(given.project)
				board.updates.post(
					{
						id: call.newId("update"),
						project: project.id,
						health: given.health,
						description: given.description.trim(),
					},
					call.actor,
					key,
				)
				return { done: `Posted an update on ${project.title}`, project: project.id }
			}
			case "UpdateRetract":
			case "UpdateRestore": {
				const given = decode(Acts[command].input, input)
				const update = board.updates.get(given.update)
				if (update === undefined) {
					throw refusal(
						"NotFound",
						"There is no update with that id. get on the project shows its updates.",
					)
				}
				const retract = command === "UpdateRetract"
				board.updates.edit(update.id, "archived", !retract, retract, call.actor, key)
				const title = board.projects.get(update.project)?.title ?? "the project"
				return {
					done: `${retract ? "Took back" : "Brought back"} an update on ${title}`,
					project: update.project,
				}
			}
			case "ProjectArchive": {
				const given = decode(Acts.ProjectArchive.input, input)
				const { id } = editProject(given.project, "archived", true, false, call, key)
				return { done: `Archived ${given.project}`, project: id }
			}
			case "ProjectRestore": {
				const given = decode(Acts.ProjectRestore.input, input)
				const { id } = editProject(given.project, "archived", false, true, call, key)
				return { done: `Restored ${given.project}`, project: id }
			}
			case "DocCreate": {
				const given = decode(Acts.DocCreate.input, input)
				const places = [given.project, given.task, given.under].filter(
					(place) => place !== undefined,
				)
				if (places.length > 1) {
					throw refusal("BadInput", "A doc goes in a project, on a task or under a doc: name one.")
				}
				const created = board.docs.create(
					{
						id: call.newId("doc"),
						title: given.title,
						text: given.markdown ?? "",
						home: homeOfDoc(given),
						project: given.project === undefined ? null : findProject(given.project).id,
					},
					call.actor,
					key,
				)
				return { done: `Started the doc ${given.title}`, doc: created.id }
			}
			case "DocWrite": {
				const given = decode(Acts.DocWrite.input, input)
				const doc = findDoc(given.doc)
				if (doc.body !== given.base) {
					throw refusal(
						"Changed",
						`The doc changed since you read it, so nothing was written. Its base is now ${doc.body}: read it again with get, then write.`,
					)
				}
				const saved = board.docs.save(doc.id, given.base, given.markdown, call.actor, key)
				return {
					done: saved.body === doc.body ? `${doc.title} already reads so` : `Wrote ${doc.title}`,
					doc: doc.id,
				}
			}
			case "DocRename": {
				const given = decode(Acts.DocRename.input, input)
				const doc = findDoc(given.doc)
				board.docs.edit(doc.id, "title", doc.title, given.title, call.actor, key)
				return { done: `Renamed ${doc.title} to ${given.title}`, doc: doc.id }
			}
			case "DocMove": {
				const given = decode(Acts.DocMove.input, input)
				const places = [given.task, given.under, given.top].filter((place) => place !== undefined)
				if (places.length !== 1) {
					throw refusal("BadInput", "Name one place: a task, a doc to go under, or top: true.")
				}
				const doc = findDoc(given.doc)
				const to = homeOfDoc(given)
				if (to !== doc.home) {
					board.docs.edit(doc.id, "home", doc.home, to, call.actor, key)
				}
				return { done: `Moved ${doc.title}`, doc: doc.id }
			}
			case "DocSetProject": {
				const given = decode(Acts.DocSetProject.input, input)
				const doc = findDoc(given.doc)
				const to = given.project === null ? null : findProject(given.project).id
				if (doc.home !== null) {
					throw refusal(
						"BadInput",
						"Only a doc at the top names a project. Move it to the top first.",
					)
				}
				if (to !== doc.project) {
					board.docs.edit(doc.id, "project", doc.project, to, call.actor, key)
				}
				return {
					done:
						given.project === null
							? `Took ${doc.title} out of its project`
							: `Put ${doc.title} in ${given.project}`,
					doc: doc.id,
				}
			}
			case "DocArchive":
			case "DocRestore": {
				const given = decode(Acts[command].input, input)
				const doc = findDoc(given.doc)
				const archive = command === "DocArchive"
				board.docs.edit(doc.id, "archived", !archive, archive, call.actor, key)
				return { done: `${archive ? "Archived" : "Restored"} ${doc.title}`, doc: doc.id }
			}
			case "LinkAttach":
			case "LinkDetach": {
				const given = decode(Acts[command].input, input)
				const home =
					given.task !== undefined
						? { homeType: "task" as const, task: findTask(given.task) }
						: given.project !== undefined
							? { homeType: "project" as const, project: findProject(given.project) }
							: undefined
				if (home === undefined) {
					throw refusal("BadInput", "Give the task's key or the project's name.")
				}
				const id = home.homeType === "task" ? home.task.id : home.project.id
				if (command === "LinkAttach") {
					const title = "title" in given ? given.title?.trim() : undefined
					board.attachments.attach(
						{
							id: call.newId("attachment"),
							homeType: home.homeType,
							home: id,
							address: given.address,
							title: title === undefined || title === "" ? given.address.slice(0, 300) : title,
						},
						call.actor,
						key,
					)
				} else {
					const attached = board.attachments
						.of(home.homeType, id)
						.find((each) => each.address === given.address)
					if (attached === undefined) {
						throw refusal("NotFound", "That address isn't attached here. get lists what is.")
					}
					board.attachments.edit(attached.id, false, true, call.actor, key)
				}
				const did = command === "LinkAttach" ? "Attached a link to" : "Detached a link from"
				return home.homeType === "task"
					? task(home.task.number, did)
					: { done: `${did} ${home.project.title}`, project: home.project.id }
			}
			case "UndoSession": {
				decode(Acts.UndoSession.input, input)
				const start = Date.parse(`${utcDayOf(call.actor.at)}T00:00:00.000Z`)
				const ran = undoLines(
					board.records,
					board.standingBy(call.actor.by, start, start + 86_400_000),
					call.actor,
					key,
				)
				return {
					done: `Put back ${ran.undone} of this agent's changes today${ran.left === 0 ? "" : `; ${ran.left} couldn't be, because they have changed since`}`,
				}
			}
			case "Undo": {
				const given = decode(Acts.Undo.input, input)
				// an agent puts back only what it changed itself, today: its own session's work
				const line = board.line(given.change)
				if (
					call.actor.kind === "agent" &&
					line !== undefined &&
					(line.by !== call.actor.by || utcDayOf(line.at) !== utcDayOf(call.actor.at))
				) {
					throw refusal(
						"NotYours",
						"An agent can undo only what it changed itself today. Ask a person to undo this one.",
					)
				}
				const undone = board.undo(given.change, call.actor, key)
				const done = `Undid change ${given.change}`
				if (undone.type === "project") {
					return { done, project: undone.record }
				}
				const number = board.tasks.get(undone.record)?.number
				return number === undefined ? { done } : task(number, `${done} on`)
			}
		}
	}

	return { task, run }
}
