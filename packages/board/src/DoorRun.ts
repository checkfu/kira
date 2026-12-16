import type { Board } from "./Board.ts"
import { placeBetween } from "./Body.ts"
import type { Edit } from "./Body.ts"
import { digestOf, marked } from "./Docs.ts"
import type { Proposed } from "./Suggestions.ts"
import { checkFamily, checkTokenValue, pagesOf, TEXT_STYLE_PARTS, TOKEN_NAME } from "./Canvas.ts"
import { describedAs } from "./ThemeCss.ts"
import { DEPTH_LIMIT } from "./CanvasHtml.ts"
import { layerOutline } from "./CanvasOutline.ts"
import { changeOps } from "./DesignWrites.ts"
import { leftOut, quoted } from "./FromWeb.ts"
import { CANVAS_OPS, stemOf, TextStyleValue } from "./Designs.ts"
import {
	holdsLabel,
	inkOf,
	isDoorKind,
	labelFor,
	labelHand,
	labelId,
	labelSize,
	patchFromDoor,
	shapesFromDoor,
} from "./WhiteboardDoor.ts"
import type { DoorShapeEdit } from "./WhiteboardDoor.ts"
import { placedItem } from "./WhiteboardPlace.ts"
import type { Shape, WhiteboardChange } from "./Whiteboards.ts"
import type { Issue } from "./Issues.ts"
import { labelIdsText } from "./Labels.ts"
import { refusal } from "./Refused.ts"
import type { Value } from "./Sql.ts"
import { undoLines } from "./Sessions.ts"
import type { DoorFinders } from "./DoorFinders.ts"
import type { DoorTables } from "./DoorTables.ts"
import { ADDED_WITH } from "./Records.ts"
import { handoffChatId } from "./BotHandoffs.ts"
import { suggestionId } from "./BotSuggestions.ts"
import { shortOf } from "./BotTasks.ts"
import type { Command, LinkWord, DoorCall, Done, RunsAsLine } from "./DoorSchemas.ts"
import { Acts, dayOf, decode } from "./DoorSchemas.ts"
import { linksOwn, wasOwn } from "./DocLinks.ts"
import { dayOf as utcDayOf, personFor } from "./Values.ts"

/** A session's title when the agent gave none: the prompt's first line. */
const titleOfPrompt = (prompt: string): string => {
	const line = (prompt.trim().split("\n")[0] ?? "").trim()
	return line === "" ? "Coding session" : line.length > 80 ? `${line.slice(0, 79)}…` : line
}

/** The door's commands: what `act` runs, one case a command. */
/**
 * What a comment about a whiteboard's shape quotes: its words (a box's are the label inside it),
 * else its name, else its kind.
 */
const shapeSaid = (shape: Shape | undefined, label?: Shape): string | undefined => {
	if (shape === undefined) {
		return undefined
	}
	const said = typeof shape["text"] === "string" ? shape["text"] : label?.["text"]
	const words = typeof said === "string" ? said.replaceAll(/\s+/gu, " ").trim() : ""
	const name = typeof shape["name"] === "string" ? shape["name"].trim() : ""
	return words !== "" ? words : name !== "" ? name : String(shape["kind"])
}

/** The bots of a person's that can run an automation now, as a save's answer offers them. */
const runsAsOffered = (person: string, choices: ReadonlyArray<RunsAsLine>): string => {
	const running = choices.filter((each) => each.runs)
	return running.length === 0
		? `None of ${person}'s bots can run one now: they make a bot in Kira under Bots.`
		: `${person}'s bots that can run it: ${running
				.map(
					(each) =>
						`${each.name} (${each.id}, ${each.inKira ? "lives in Kira" : "connected from outside Kira"})`,
				)
				.join(", ")}. whoami lists them as bots.`
}

/**
 * What a saved draft's answer says of the bot it runs as, past its problems: what an agent step
 * run as it can't do, or that it isn't the person's; with the bots that can run it, when one of
 * these holds. Nothing when it is one of theirs that lives in Kira and can run it.
 */
const runsAsSaid = (
	bot: string,
	person: string,
	choices: ReadonlyArray<RunsAsLine>,
	acting: boolean,
	known: boolean,
): string => {
	const offered = runsAsOffered(person, choices)
	const named = choices.find((each) => each.id === bot)
	if (named === undefined) {
		// one this workspace doesn't have is among its problems; one of another person's is said here
		return known ? ` Its bot ${bot} isn't one of ${person}'s. ${offered}` : ` ${offered}`
	}
	if (!named.inKira && acting) {
		return ` Its bot, ${named.name}, is an app connected from outside Kira: Kira doesn't run it, so its agent steps run as Kira's own agent, which can't act in Kira (post a message, file or change an issue). ${offered}`
	}
	return named.runs ? "" : ` ${offered}`
}

/** A count of shapes, in words. */
const shapesCounted = (count: number) => `${count} ${count === 1 ? "shape" : "shapes"}`

/** A date and time as the door is given it, in ms; refused when it is not one. */
const onceAt = (text: string): number => {
	const at = Date.parse(text)
	if (Number.isNaN(at) || !/[zZ]$|[+-]\d\d:?\d\d$/u.test(text.trim())) {
		throw refusal(
			"BadInput",
			`"${text}" isn't a date and time with its offset, such as 2027-01-05T14:30:00+01:00.`,
		)
	}
	return at
}

export const makeDoorRun = (board: Board, finders: DoorFinders, tables: DoorTables) => {
	const {
		keyOf,

		findIssue,
		findProject,
		findChannel,
		machineFor,
		onHost,

		botOrNone,
		personOrNone,
		projectOrNone,
		findDoc,
		homeOfDoc,
		runsAsOf,
	} = finders
	/** A design file, named by its id; a doc of text is not one. */
	const findDesign = (id: string) => {
		const doc = findDoc(id)
		if (doc.kind !== "design") {
			throw refusal(
				"NotAllowedHere",
				"That is a doc of text, not a design: write it with DocWrite.",
			)
		}
		return doc
	}
	/** A page of a design by its name; refused with the names there are when none has it. */
	const pageNamed = (design: string, name: string) => {
		const pages = pagesOf(board.designs.canvas(design))
		const page = pages.find((each) => each.name === name)
		if (page === undefined) {
			throw refusal(
				"NotFound",
				`This design has no page named so. Its pages: ${pages.map((each) => each.name).join(", ")}.`,
			)
		}
		return page
	}
	/** A whiteboard, named by its id; a doc of text or a design is not one. */
	const findWhiteboard = (id: string) => {
		const doc = findDoc(id)
		if (doc.kind !== "whiteboard") {
			throw refusal(
				"NotAllowedHere",
				doc.kind === "design"
					? "That is a design, not a whiteboard: draw on it with DesignDraw."
					: "That is a doc of text, not a whiteboard: write it with DocWrite.",
			)
		}
		return doc
	}
	/** The label inside a shape of a whiteboard: the text it holds, if it holds one. */
	const labelOf = (whiteboard: string, id: string): Shape | undefined =>
		board.whiteboards
			.inside(whiteboard, id)
			.map((each) => board.whiteboards.shape(whiteboard, each))
			.find((each): each is Shape => each?.["parent"] === id && each["kind"] === "text")
	/**
	 * A rect, ellipse or diamond's change, with the label inside it following: its words are set
	 * on the label (made when there is none, taken away when they are emptied), and the label stays
	 * in the middle of the shape when it moves or is resized.
	 */
	const labelChanges = (
		whiteboard: string,
		shape: Shape,
		patch: Shape,
		set: DoorShapeEdit,
	): ReadonlyArray<WhiteboardChange> => {
		const { text, ...own } = patch
		const id = String(shape["id"])
		const changes: Array<WhiteboardChange> =
			Object.keys(own).length === 0 ? [] : [{ _tag: "Patch", patches: [{ id, patch: own }] }]
		const reshaped = ["x", "y", "w", "h"].some((field) => field in own)
		const label = labelOf(whiteboard, id)
		const { hand, font } = labelHand(String(shape["kind"]), label, set)
		if (text === undefined && !reshaped && hand === undefined) {
			return changes
		}
		const now = { ...shape, ...own }
		const ink = inkOf(now)
		if (label === undefined) {
			return typeof text === "string" && text !== ""
				? [...changes, { _tag: "Create", shapes: [labelFor(now, text, labelId(id), ink, hand)] }]
				: changes
		}
		const labelled = String(label["id"])
		if (text === "") {
			return [...changes, { _tag: "Remove", ids: [labelled] }]
		}
		// its place and words; its look stays as it is, but for what the change names
		const {
			id: _id,
			kind: _kind,
			parent: _parent,
			name: _name,
			fills: _fills,
			font: _font,
			...box
		} = labelFor(
			now,
			typeof text === "string" ? text : String(label["text"] ?? ""),
			labelled,
			ink,
			{ size: labelSize({ ...label, font }) },
		)
		const written = hand === undefined ? box : { ...box, font }
		return [...changes, { _tag: "Patch", patches: [{ id: labelled, patch: written }] }]
	}
	/** Changes one field of an issue the agent names by key. `was` left out is the field as it is now. */
	const editIssue = (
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
			| "due"
			| "estimate"
			| "milestone"
			| "archived",
		to: Value,
		was: Value | undefined,
		call: DoorCall,
		commandKey: string,
	) => {
		const listed = findIssue(key)
		const current = board.issues.get(listed.id)
		if (current === undefined) {
			throw refusal("NotFound", "That isn't here. Search lists what there is.")
		}
		board.issues.edit(
			listed.id,
			field,
			was === undefined ? current[field] : was,
			to,
			call.actor,
			commandKey,
		)
		return listed.number
	}
	/**
	 * Labels by name, as an issue's column holds them: each the workspace's live label of that name,
	 * or one the issue already carries (archived since, it may stay). An unknown name is refused,
	 * naming those there are.
	 */
	/** The labels these names say, by id: live ones, or one the issue already carries. */
	const labelIdsNamed = (names: ReadonlyArray<string>, current?: Issue): ReadonlyArray<string> =>
		names.map((name) => {
			const live = board.labels.named(name)
			const kept = (current?.labels ?? [])
				.map((id) => board.labels.get(id))
				.find((label) => label?.name.toLowerCase() === name.trim().toLowerCase())
			const found = live ?? kept
			if (found === undefined) {
				const there = board.labels.list().map((label) => label.name)
				throw refusal(
					"NotFound",
					there.length === 0
						? `There's no label named ${name}: this workspace has none yet. Make one with LabelCreate.`
						: `There's no label named ${name}. There are: ${there.join(", ")}.`,
				)
			}
			return found.id
		})
	const labelsNamed = (names: ReadonlyArray<string>, current: Issue): string =>
		labelIdsText(labelIdsNamed(names, current))
	/** A project's live milestone by its name: what the project has is listed when there is none. */
	const milestoneNamed = (project: string | null, name: string) => {
		const found = project === null ? undefined : board.milestones.named(project, name)
		if (found === undefined) {
			const has = project === null ? [] : board.milestones.of(project).map((each) => each.name)
			throw refusal(
				"NotFound",
				project === null
					? "This issue is in no project, so there is no milestone to put it in. Put it in a project first."
					: has.length === 0
						? `There's no milestone named ${name}: this project has none yet. Make one with MilestoneCreate.`
						: `There's no milestone named ${name} in this project. It has: ${has.join(", ")}.`,
			)
		}
		return found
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
		readonly issue: string
		readonly kind: LinkWord
		readonly to?: string | undefined
		readonly project?: string | undefined
	}) => {
		const from = findIssue(given.issue)
		if ((given.to === undefined) === (given.project === undefined)) {
			throw refusal(
				"BadInput",
				"Give the other issue's key as to, or a project's name as project: one of them.",
			)
		}
		if (given.project !== undefined && given.kind !== "relates") {
			throw refusal("BadInput", "Only relates joins an issue and a project.")
		}
		const otherIssue = given.to === undefined ? undefined : findIssue(given.to)
		const other =
			otherIssue === undefined
				? {
						type: "project" as const,
						id: findProject(given.project ?? "").id,
						name: given.project ?? "",
					}
				: { type: "issue" as const, id: otherIssue.id, name: keyOf(otherIssue.number) }
		const here = { type: "issue" as const, id: from.id }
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
	const issue = (number: number, done: string): Done => ({
		done: `${done} ${keyOf(number)}`,
		issue: number,
	})
	const run = (command: Command, input: unknown, call: DoorCall, key: string): Done => {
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
				const to =
					given.milestone === null ? null : milestoneNamed(listed.project, given.milestone).id
				return issue(
					editIssue(given.issue, "milestone", to, undefined, call, key),
					to === null ? "Took the milestone off" : "Put in the milestone",
				)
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
				return issue(
					editIssue(given.issue, "delegate", botOrNone(given.agent, call), was, call, key),
					given.agent === null ? "Took the agent off" : "Delegated",
				)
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
				const was =
					given.was === undefined ? labelIdsText(current.labels) : labelsNamed(given.was, current)
				board.issues.edit(
					listed.id,
					"labels",
					was,
					given.keep === true
						? labelIdsText([...current.labels, ...labelIdsNamed(given.labels, current)])
						: labelsNamed(given.labels, current),
					call.actor,
					key,
				)
				return issue(listed.number, given.labels.length === 0 ? "Took the labels off" : "Labelled")
			}
			case "IssueArchive": {
				const given = decode(Acts.IssueArchive.input, input)
				return issue(editIssue(given.issue, "archived", true, false, call, key), "Archived")
			}
			case "IssueRestore": {
				const given = decode(Acts.IssueRestore.input, input)
				return issue(editIssue(given.issue, "archived", false, true, call, key), "Restored")
			}
			case "IssueSetProject": {
				const given = decode(Acts.IssueSetProject.input, input)
				const was = given.was === undefined ? undefined : projectOrNone(given.was)
				return issue(
					editIssue(given.issue, "project", projectOrNone(given.project), was, call, key),
					given.project === null ? "Took out of its project" : `Moved to ${given.project}:`,
				)
			}
			case "MessagePost": {
				const given = decode(Acts.MessagePost.input, input)
				const home =
					given.issue !== undefined
						? { homeType: "issue" as const, issue: findIssue(given.issue) }
						: given.project !== undefined
							? { homeType: "project" as const, project: findProject(given.project) }
							: given.channel !== undefined
								? { homeType: "channel" as const, channel: findChannel(given.channel, call) }
								: given.doc !== undefined
									? { homeType: "doc" as const, doc: findDoc(given.doc) }
									: undefined
				if (home === undefined) {
					throw refusal(
						"BadInput",
						"Give the issue's key, the project's name, the channel's name or the doc's id to post in.",
					)
				}
				if (given.quote !== undefined && (home.homeType !== "doc" || given.replyTo !== undefined)) {
					throw refusal("BadInput", "quote is for a new comment on a doc.")
				}
				// a comment on a design is about a layer, and one on a whiteboard about a shape: what
				// that is called, or says, is what the comment quotes
				if (
					given.layer !== undefined &&
					(home.homeType !== "doc" || home.doc.kind === "doc" || given.replyTo !== undefined)
				) {
					throw refusal("BadInput", "layer is for a new comment on a design or a whiteboard.")
				}
				const said =
					home.homeType !== "doc" || given.layer === undefined
						? undefined
						: home.doc.kind === "whiteboard"
							? shapeSaid(
									board.whiteboards.shape(home.doc.id, given.layer),
									labelOf(home.doc.id, given.layer),
								)
							: board.designs.layerSaid(home.doc.id, given.layer)
				if (given.layer !== undefined && said === undefined) {
					throw refusal(
						"NotFound",
						home.homeType === "doc" && home.doc.kind === "whiteboard"
							? "There is no shape like that on this whiteboard. Read it with get: each shape has an id."
							: "There is no layer like that in this design. Read it with get: data-layer is a layer's id.",
					)
				}
				// where the quoted words are in the doc's text: its blocks are set apart by blank lines
				const found =
					home.homeType === "doc" && given.quote !== undefined && given.layer === undefined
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
							home.homeType === "issue"
								? home.issue.id
								: home.homeType === "project"
									? home.project.id
									: home.homeType === "doc"
										? home.doc.id
										: home.channel.id,
						body: given.body.trim(),
						...(given.layer === undefined || said === undefined
							? {}
							: { spot: { quote: (given.quote ?? said).slice(0, 500), at: 0, item: given.layer } }),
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
				return home.homeType === "issue"
					? issue(home.issue.number, "Posted on")
					: { done: `Posted on ${home.project.title}`, project: home.project.id }
			}
			case "CodeSay": {
				// from the agent, or from what its person said yes to; checked again, as things may have moved since
				const given = decode(Acts.CodeSay.input, input)
				const session = board.code.say(
					given.code,
					{ id: call.newId("say"), text: given.text },
					call.actor,
					key,
				)
				return {
					done: `Said it to "${session.title}" on Kira's host: ${call.link(`/code/${session.id}`)}`,
				}
			}
			case "CodeStart": {
				// from the agent, or from what a person said yes to (there the machine is named by its id)
				const given = decode(Acts.CodeStart.input, input)
				const project = given.project === undefined ? null : findProject(given.project).id
				// checked when it was asked (Door.ts); a message retracted since still asked it, a purged one did not
				const askedIn =
					given.askedIn !== undefined && board.messages.get(given.askedIn) !== undefined
						? given.askedIn
						: null
				// asked again in the thread of a session it started for this person: that one is still at it
				const sitting = board.code.seated(call.actor, askedIn)
				if (sitting !== undefined) {
					return {
						done: `Already working on this thread's ask in "${sitting.title}": ${call.link(`/code/${sitting.id}`)}. Say more to it with CodeSay; once it ends, asking here starts another.`,
					}
				}
				// asked of the finders, which refuse what does not go together: the host, or a machine's tool
				const tool = onHost(given)
				if (tool === null) {
					// whoever holds the board asks the host for its run, as for one started on a screen
					const hostedSession = board.code.host(
						{
							id: call.newId("code"),
							title: given.title ?? titleOfPrompt(given.prompt),
							project,
							prompt: given.prompt,
							...(given.model === undefined ? {} : { model: given.model }),
							...(given.issue === undefined ? {} : { issue: findIssue(given.issue).id }),
						},
						call.actor,
						key,
						askedIn,
					)
					// a bot that lives in Kira hears in its chat when the session stops, and tells its person
					if (call.actor.for !== null && board.hosted.get(call.actor.by) !== undefined) {
						board.tasks.followCode(hostedSession.id, call.actor.by, call.actor.for, call.actor.at)
					}
					return {
						done: `Started "${hostedSession.title}" on Kira's host: ${call.link(`/code/${hostedSession.id}`)}`,
					}
				}
				const machine = machineFor(personFor(call.actor), given.machine)
				const session = board.code.start(
					{
						id: call.newId("code"),
						title: given.title ?? titleOfPrompt(given.prompt),
						project,
						machine: machine.id,
						harness: tool,
						prompt: given.prompt,
					},
					call.actor,
					key,
					askedIn,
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
				const home = message.homeType === "issue" ? board.issues.get(message.home) : undefined
				return home === undefined
					? { done: "Edited the message" }
					: issue(home.number, "Edited a message on")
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
				const places = [given.project, given.issue, given.under].filter(
					(place) => place !== undefined,
				)
				if (places.length > 1) {
					throw refusal(
						"BadInput",
						"A doc goes in a project, on an issue or under a doc: name one.",
					)
				}
				// a marked session starts it empty, and its text waits as a suggestion for a person
				// the doc keeps this app's addresses as paths
				const markdown = linksOwn(given.markdown ?? "", call.link)
				const held = marked(call.actor) ? markdown : ""
				const created = board.docs.create(
					{
						id: call.newId("doc"),
						title: given.title,
						text: held === "" ? markdown : "",
						home: homeOfDoc(given),
						project: given.project === undefined ? null : findProject(given.project).id,
					},
					call.actor,
					key,
				)
				if (held.trim() === "") {
					return { done: `Started the doc ${given.title}`, doc: created.id }
				}
				const suggestion = board.suggestions.suggest(
					{
						id: `suggestion_${digestOf(key)}`,
						doc: created.id,
						summary: given.title,
						edits: [{ _tag: "Insert", markdown: held, after: null }],
					},
					call.actor,
				)
				return {
					done: `Started the doc ${given.title} empty: your session is marked, so its text is ${suggestion.id}, for a person to take or leave.`,
					doc: created.id,
				}
			}
			case "TableCreate":
				return tables.create(decode(Acts.TableCreate.input, input), call, key)
			case "TableAddColumn":
				return tables.addColumn(decode(Acts.TableAddColumn.input, input), call, key)
			case "TableArchive":
			case "TableRestore":
				return tables.archiveTable(
					decode(Acts[command].input, input).table,
					command === "TableArchive",
					call,
					key,
				)
			case "RowAdd":
				return tables.addRows(decode(Acts.RowAdd.input, input), call, key)
			case "RowSet":
				return tables.setCells(decode(Acts.RowSet.input, input), call, key)
			case "RowArchive":
			case "RowRestore":
				return tables.archive(
					decode(Acts[command].input, input).row,
					command === "RowArchive",
					call,
					key,
				)
			case "DesignCreate": {
				const given = decode(Acts.DesignCreate.input, input)
				const places = [given.project, given.issue, given.under].filter(
					(place) => place !== undefined,
				)
				if (places.length > 1) {
					throw refusal(
						"BadInput",
						"A design goes in a project, on an issue or under a doc: name one.",
					)
				}
				const created = board.docs.create(
					{
						id: call.newId("doc"),
						kind: "design",
						title: given.title,
						home: homeOfDoc(given),
						project: given.project === undefined ? null : findProject(given.project).id,
					},
					call.actor,
					key,
				)
				return { done: `Started the design ${given.title}`, doc: created.id }
			}
			case "WhiteboardCreate": {
				const given = decode(Acts.WhiteboardCreate.input, input)
				const places = [given.project, given.issue, given.under].filter(
					(place) => place !== undefined,
				)
				if (places.length > 1) {
					throw refusal(
						"BadInput",
						"A whiteboard goes in a project, on an issue or under a doc: name one.",
					)
				}
				const created = board.docs.create(
					{
						id: call.newId("doc"),
						kind: "whiteboard",
						title: given.title,
						home: homeOfDoc(given),
						project: given.project === undefined ? null : findProject(given.project).id,
					},
					call.actor,
					key,
				)
				return { done: `Started the whiteboard ${given.title}`, doc: created.id }
			}
			case "DesignCopyFile": {
				const given = decode(Acts.DesignCopyFile.input, input)
				const from = findDesign(given.design)
				const copy = board.duplicates.duplicate(from.id, call.newId("doc"), call.actor, key)
				return { done: `Copied the design ${from.title} as ${copy.title}`, doc: copy.id }
			}
			case "WhiteboardCopyFile": {
				const given = decode(Acts.WhiteboardCopyFile.input, input)
				const from = findWhiteboard(given.whiteboard)
				const copy = board.duplicates.duplicate(from.id, call.newId("doc"), call.actor, key)
				return { done: `Copied the whiteboard ${from.title} as ${copy.title}`, doc: copy.id }
			}
			case "WhiteboardDraw": {
				const given = decode(Acts.WhiteboardDraw.input, input)
				const whiteboard = findWhiteboard(given.whiteboard)
				const stem = stemOf(key)
				// a shape's words are the label inside it, as the whiteboard draws them
				const shapes = given.shapes.flatMap((shape, index) =>
					shapesFromDoor(shape.id ?? `${stem}${index}`, shape),
				)
				const drawn = given.shapes.map((shape, index) => shape.id ?? `${stem}${index}`)
				// a shape that is there is changed by WhiteboardEdit, never drawn over; the same
				// call sent again is the step it already was
				if (board.records.ran(key) === undefined) {
					for (const shape of given.shapes) {
						if (
							shape.id !== undefined &&
							board.whiteboards.shape(whiteboard.id, shape.id) !== undefined
						) {
							throw refusal(
								"BadInput",
								`There is a shape ${shape.id} on ${whiteboard.title} already: change it with WhiteboardEdit, or draw this one under another id.`,
							)
						}
					}
				}
				board.whiteboards.change(whiteboard.id, [{ _tag: "Create", shapes }], call.actor, key)
				return {
					done: `Drew ${drawn.length} ${drawn.length === 1 ? "shape" : "shapes"} on ${whiteboard.title}: ${drawn.join(", ")}`,
					doc: whiteboard.id,
				}
			}
			case "WhiteboardPlace": {
				const given = decode(Acts.WhiteboardPlace.input, input)
				const whiteboard = findWhiteboard(given.whiteboard)
				const item = board.whiteboardItems.get(given.item)
				const { shapes, top } = placedItem(item.shapes, stemOf(key), given)
				// what an item holds from outside is marked where it is put, read or not
				const by = board.whiteboardItems.outside(item)
					? { ...call.actor, outside: true }
					: call.actor
				board.whiteboards.change(whiteboard.id, [{ _tag: "Create", shapes }], by, key)
				return {
					done: `Put ${item.name} on ${whiteboard.title}: ${top.join(", ")}`,
					doc: whiteboard.id,
				}
			}
			case "WhiteboardEdit": {
				const given = decode(Acts.WhiteboardEdit.input, input)
				const whiteboard = findWhiteboard(given.whiteboard)
				const shape = board.whiteboards.shape(whiteboard.id, given.shape)
				if (shape === undefined) {
					throw refusal("NotFound", `There is no shape ${given.shape} on ${whiteboard.title}.`)
				}
				const kind = shape["kind"]
				if (typeof kind !== "string" || !isDoorKind(kind)) {
					throw refusal(
						"NotAllowedHere",
						`The shape ${given.shape} is a ${String(kind)}: that kind is a person's to change on the whiteboard itself.`,
					)
				}
				const patch = patchFromDoor(given.shape, kind, given.set, shape)
				if (Object.values(given.set).every((value) => value === undefined)) {
					throw refusal("BadInput", "Name at least one field to set.")
				}
				board.whiteboards.change(
					whiteboard.id,
					holdsLabel(kind)
						? labelChanges(whiteboard.id, shape, patch, given.set)
						: [{ _tag: "Patch", patches: [{ id: given.shape, patch }] }],
					call.actor,
					key,
				)
				return {
					done: `Changed the shape ${given.shape} of ${whiteboard.title}`,
					doc: whiteboard.id,
				}
			}
			case "WhiteboardRemove": {
				const given = decode(Acts.WhiteboardRemove.input, input)
				const whiteboard = findWhiteboard(given.whiteboard)
				board.whiteboards.change(
					whiteboard.id,
					[{ _tag: "Remove", ids: given.shapes }],
					call.actor,
					key,
				)
				return {
					done: `Took ${given.shapes.join(", ")} off ${whiteboard.title}`,
					doc: whiteboard.id,
				}
			}
			case "WhiteboardMove": {
				const given = decode(Acts.WhiteboardMove.input, input)
				const whiteboard = findWhiteboard(given.whiteboard)
				board.whiteboards.change(
					whiteboard.id,
					[
						{
							_tag: "Reparent",
							ids: given.shapes,
							parent: given.into ?? null,
							before: given.before ?? null,
						},
					],
					call.actor,
					key,
				)
				return {
					done: `Moved ${given.shapes.join(", ")} on ${whiteboard.title}`,
					doc: whiteboard.id,
				}
			}
			case "DesignDraw": {
				const given = decode(Acts.DesignDraw.input, input)
				const design = findDesign(given.design)
				const page =
					given.into !== undefined
						? undefined
						: given.page === undefined
							? pagesOf(board.designs.canvas(design.id))[0]
							: pageNamed(design.id, given.page)
				if (given.replace === true && given.into === undefined) {
					throw refusal("BadInput", "replace is of what a frame holds: name the frame with into.")
				}
				const { layers: tops, left: out } = board.designs.paste(
					design.id,
					given.into === undefined ? { page: page?.id ?? "" } : { parent: given.into },
					given.html,
					call.actor,
					key,
					given.replace,
				)
				const canvas = board.designs.canvas(design.id)
				const left = out.length === 0 ? "" : ` Left out, as not allowed: ${out.join("; ")}.`
				return {
					done: `Drew on ${design.title}: ${tops.length === 1 ? "layer" : "layers"} ${tops.join(", ")} and what is in them.${left}${leftOut(given.html, call.unread)}`,
					doc: design.id,
					drawn: tops
						.flatMap((id) => canvas.layers.get(id) ?? [])
						.map((layer) => layerOutline(canvas, layer, { depth: DEPTH_LIMIT }))
						.join("\n"),
				}
			}
			case "DesignChange": {
				const given = decode(Acts.DesignChange.input, input)
				const { design: _, changes, ...one } = given
				const design = findDesign(given.design)
				if ((changes === undefined) === (one.layer === undefined)) {
					throw refusal(
						"BadInput",
						"Name one layer with layer, or several with changes; one of the two.",
					)
				}
				if (changes !== undefined && Object.keys(one).length > 0) {
					throw refusal(
						"BadInput",
						"With changes, put what to change in each of them: nothing beside it is read.",
					)
				}
				const each = changes ?? [{ ...one, layer: one.layer ?? "" }]
				if (new Set(each.map(({ layer }) => layer)).size < each.length) {
					throw refusal("BadInput", "A layer is named twice in changes: give it once.")
				}
				const ops = each.flatMap((change, at) =>
					changeOps(change, changes === undefined ? stemOf(key) : `${stemOf(key)}${at}:`),
				)
				if (ops.length > CANVAS_OPS) {
					throw refusal(
						"BadInput",
						`That is ${ops.length} changes: ${CANVAS_OPS} at most at a time.`,
					)
				}
				board.designs.change(design.id, ops, call.actor, key)
				return {
					done:
						each.length === 1
							? `Changed the layer ${each[0]?.layer ?? ""} of ${design.title}`
							: `Changed ${each.length} layers of ${design.title}`,
					doc: design.id,
				}
			}
			case "DesignDuplicate": {
				const given = decode(Acts.DesignDuplicate.input, input)
				const design = findDesign(given.design)
				if (given.into !== undefined && given.page !== undefined) {
					throw refusal(
						"BadInput",
						"Say where the copy goes: into a frame or onto a page, not both.",
					)
				}
				const copies = board.designs.duplicate(
					design.id,
					given.layer,
					given.into !== undefined
						? { parent: given.into }
						: given.page === undefined
							? undefined
							: { page: pageNamed(design.id, given.page).id },
					call.actor,
					key,
				)
				return {
					done: `Copied the layer ${given.layer} of ${design.title} as ${copies.get(given.layer) ?? ""}`,
					doc: design.id,
					copies: Object.fromEntries(copies),
				}
			}
			case "DesignMovePage": {
				const given = decode(Acts.DesignMovePage.input, input)
				const design = findDesign(given.design)
				const page = pageNamed(design.id, given.page)
				const before = given.before === undefined ? undefined : pageNamed(design.id, given.before)
				if (before?.id === page.id) {
					throw refusal("BadInput", "A page can't go before itself: name another.")
				}
				const others = pagesOf(board.designs.canvas(design.id)).filter(({ id }) => id !== page.id)
				const at =
					before === undefined ? others.length : others.findIndex(({ id }) => id === before.id)
				const place = placeBetween(others[at - 1]?.place ?? "", others[at]?.place ?? null)
				board.designs.change(
					design.id,
					[
						{
							_tag: "SetPage",
							id: `${stemOf(key)}place`,
							page: page.id,
							slot: "place",
							value: place,
						},
					],
					call.actor,
					key,
				)
				return {
					done: `Moved the page ${page.name} of ${design.title} ${before === undefined ? "last" : `before ${before.name}`}`,
					doc: design.id,
				}
			}
			case "DesignRemovePage": {
				const given = decode(Acts.DesignRemovePage.input, input)
				const design = findDesign(given.design)
				const page = pageNamed(design.id, given.page)
				if (pagesOf(board.designs.canvas(design.id)).length < 2) {
					throw refusal(
						"BadInput",
						`${page.name} is the only page of ${design.title}: it keeps one.`,
					)
				}
				board.designs.change(
					design.id,
					[
						{
							_tag: "SetPage",
							id: `${stemOf(key)}gone`,
							page: page.id,
							slot: "deleted",
							value: "1",
						},
					],
					call.actor,
					key,
				)
				return { done: `Took the page ${page.name} off ${design.title}`, doc: design.id }
			}
			case "DesignMove": {
				const given = decode(Acts.DesignMove.input, input)
				const design = findDesign(given.design)
				const named = [given.before, given.into, given.page].filter((each) => each !== undefined)
				if (named.length !== 1) {
					throw refusal(
						"BadInput",
						"Say where it goes: before a layer, into a frame, or onto a page; one of them.",
					)
				}
				const page = given.page === undefined ? undefined : pageNamed(design.id, given.page)
				board.designs.move(
					design.id,
					given.layer,
					{
						...(given.before === undefined ? {} : { before: given.before }),
						...(given.into === undefined ? {} : { into: given.into }),
						...(page === undefined ? {} : { page: page.id }),
					},
					call.actor,
					key,
				)
				return { done: `Moved the layer ${given.layer} of ${design.title}`, doc: design.id }
			}
			case "DesignAddPage": {
				const given = decode(Acts.DesignAddPage.input, input)
				const design = findDesign(given.design)
				if (board.designs.html(design.id).some((each) => each.name === given.name)) {
					throw refusal("BadInput", `${design.title} already has a page named ${given.name}.`)
				}
				board.designs.addPage(design.id, given.name, call.actor, key)
				return { done: `Added the page ${given.name} to ${design.title}`, doc: design.id }
			}
			case "DesignSetToken": {
				const given = decode(Acts.DesignSetToken.input, input)
				const design = findDesign(given.design)
				if (!TOKEN_NAME.test(given.token)) {
					throw refusal(
						"BadInput",
						"A token's name is lower case words joined by hyphens, at most 40 letters: brand, space-2.",
					)
				}
				if (given.value !== undefined && !checkTokenValue(given.value)) {
					throw refusal(
						"BadInput",
						"A token's value is one plain CSS value, such as #3355ff, 8px or Inter, sans-serif, and loads nothing.",
					)
				}
				const held = board.designs
					.edit(design.id, 0, [], call.actor)
					.tokens.find((each) => each.name === given.token && !each.deleted)
				if (given.value === undefined && held === undefined) {
					throw refusal("NotFound", `${design.title} has no token named ${given.token}.`)
				}
				// with words and no value, the token stays what it is and is only described
				const value =
					given.value ?? (given.description === undefined ? null : (held?.value ?? null))
				board.designs.change(
					design.id,
					[
						{
							_tag: "SetToken",
							id: `${stemOf(key)}token`,
							token: given.token,
							value,
							...(given.description !== undefined && {
								description: describedAs(given.description),
							}),
						},
					],
					call.actor,
					key,
				)
				return {
					done:
						value === null
							? `Deleted the token ${given.token} of ${design.title}`
							: `Set the token ${given.token} of ${design.title} to ${value}`,
					doc: design.id,
				}
			}
			case "DesignDone": {
				const given = decode(Acts.DesignDone.input, input)
				const design = findDesign(given.design)
				board.designDone(design.id, call.actor.by)
				return { done: `Done with ${design.title} for now`, doc: design.id }
			}
			case "DesignSetFont": {
				const given = decode(Acts.DesignSetFont.input, input)
				const design = findDesign(given.design)
				if (!checkFamily(given.family)) {
					throw refusal(
						"BadInput",
						"A font's name is letters, digits, spaces and hyphens, at most 40, and not a word CSS keeps, such as serif.",
					)
				}
				const { fonts } = board.designs.canvas(design.id)
				if (given.from === undefined && fonts.get(given.family)?.deleted !== false) {
					throw refusal("NotFound", `${design.title} has no font named ${given.family}.`)
				}
				// the server put the file it read in place of the address: one still here was not read
				if (given.from !== undefined && !given.from.startsWith("/")) {
					throw refusal(
						"BadInput",
						`The font at ${quoted(given.from)} wasn't brought in: ${call.unread?.get(given.from) ?? "it was not read"}.`,
					)
				}
				board.designs.change(
					design.id,
					[
						{
							_tag: "SetFont",
							id: `${stemOf(key)}font`,
							family: given.family,
							file: given.from ?? null,
						},
					],
					call.actor,
					key,
				)
				return {
					done:
						given.from === undefined
							? `Took the font ${given.family} off ${design.title}`
							: `Gave ${design.title} the font ${given.family}`,
					doc: design.id,
				}
			}
			case "DesignSetTextStyle": {
				const given = decode(Acts.DesignSetTextStyle.input, input)
				const design = findDesign(given.design)
				if (!TOKEN_NAME.test(given.style)) {
					throw refusal(
						"BadInput",
						"A text style's name is lower case words joined by hyphens, at most 40 letters: heading, body.",
					)
				}
				const held = board.designs
					.edit(design.id, 0, [], call.actor)
					.textStyles.find((each) => each.name === given.style && !each.deleted)
				const parts = TEXT_STYLE_PARTS.filter((part) => given[part] !== undefined)
				if (parts.length === 0 && held === undefined) {
					throw refusal("NotFound", `${design.title} has no text style named ${given.style}.`)
				}
				const merged = TEXT_STYLE_PARTS.map((part) => [part, given[part] ?? held?.[part]] as const)
				if (parts.length > 0 && merged.some(([, each]) => each === undefined)) {
					throw refusal(
						"BadInput",
						"A new text style needs all five: fontFamily, fontSize, fontWeight, lineHeight and letterSpacing.",
					)
				}
				const value = parts.length === 0 ? null : decode(TextStyleValue, Object.fromEntries(merged))
				board.designs.change(
					design.id,
					[
						{
							_tag: "SetTextStyle",
							id: `${stemOf(key)}text-style`,
							style: given.style,
							value,
						},
					],
					call.actor,
					key,
				)
				return {
					done:
						value === null
							? `Deleted the text style ${given.style} of ${design.title}`
							: `Set the text style ${given.style} of ${design.title}`,
					doc: design.id,
				}
			}
			case "DesignSetPageBackground": {
				const given = decode(Acts.DesignSetPageBackground.input, input)
				const design = findDesign(given.design)
				const page = pageNamed(design.id, given.page)
				board.designs.change(
					design.id,
					[
						{
							_tag: "SetPage",
							id: `${stemOf(key)}background`,
							page: page.id,
							slot: "background",
							value: given.color ?? "",
						},
					],
					call.actor,
					key,
				)
				return {
					done:
						given.color === undefined
							? `Cleared the background of the page ${page.name} of ${design.title}`
							: `Set the background of the page ${page.name} of ${design.title} to ${given.color}`,
					doc: design.id,
				}
			}
			case "DesignRenamePage": {
				const given = decode(Acts.DesignRenamePage.input, input)
				const design = findDesign(given.design)
				const page = pageNamed(design.id, given.page)
				board.designs.change(
					design.id,
					[
						{
							_tag: "SetPage",
							id: `${stemOf(key)}rename`,
							page: page.id,
							slot: "name",
							value: given.name,
						},
					],
					call.actor,
					key,
				)
				return {
					done: `Renamed the page ${given.page} of ${design.title} to ${given.name}`,
					doc: design.id,
				}
			}
			case "DesignRemove": {
				const given = decode(Acts.DesignRemove.input, input)
				const design = findDesign(given.design)
				board.designs.change(
					design.id,
					[
						{
							_tag: "SetLayer",
							id: `${stemOf(key)}remove`,
							layer: given.layer,
							slot: "deleted",
							value: "1",
						},
					],
					call.actor,
					key,
				)
				return { done: `Took the layer ${given.layer} off ${design.title}`, doc: design.id }
			}
			case "DocWrite": {
				const given = decode(Acts.DocWrite.input, input)
				// an agent that writes its old memory doc, as it did, keeps the text as its note memory.md
				if (board.docs.memoryBot(given.doc) !== null) {
					if (board.docs.memoryBot(given.doc) !== call.actor.by) {
						throw refusal("NotFound", "That isn't here. It may have been removed.")
					}
					board.botNotes.rememberOver(given.markdown, given.base, call.actor)
					return { done: "Kept in your memory" }
				}
				const doc = findDoc(given.doc)
				if (doc.body !== given.base) {
					throw refusal(
						"Changed",
						`The doc changed since you read it, so nothing was written. Its base is now ${doc.body}: read it again with get, then write.`,
					)
				}
				const saved = board.docs.save(
					doc.id,
					given.base,
					linksOwn(given.markdown, call.link),
					call.actor,
					key,
				)
				return {
					done: saved.body === doc.body ? `${doc.title} already reads so` : `Wrote ${doc.title}`,
					doc: doc.id,
				}
			}
			case "DocEditBlocks": {
				const given = decode(Acts.DocEditBlocks.input, input)
				const doc = findDoc(given.doc)
				const edited = board.docs.editBlocks(
					doc.id,
					given.edits.map((edit): Edit =>
						"replace" in edit
							? {
									_tag: "Replace",
									block: edit.replace,
									markdown: linksOwn(edit.markdown, call.link),
									was: wasOwn(edit.was, call.link),
								}
							: "insert" in edit
								? { _tag: "Insert", markdown: linksOwn(edit.insert, call.link), after: edit.after }
								: "delete" in edit
									? { _tag: "Delete", block: edit.delete, was: wasOwn(edit.was, call.link) }
									: { _tag: "Move", block: edit.move, after: edit.after },
					),
					call.actor,
					key,
				)
				return {
					done:
						edited.doc.body === doc.body
							? `${doc.title} already reads so`
							: `Edited ${given.edits.length} ${given.edits.length === 1 ? "block" : "blocks"} of ${doc.title}`,
					doc: doc.id,
					made: edited.made,
				}
			}
			case "DocSuggest": {
				const given = decode(Acts.DocSuggest.input, input)
				const doc = findDoc(given.doc)
				// its id follows the key, so the same key again answers the suggestion there is
				const suggestion = board.suggestions.suggest(
					{
						id: `suggestion_${digestOf(key)}`,
						doc: doc.id,
						summary: given.summary,
						edits: given.edits.map((edit): Proposed => {
							return "replace" in edit
								? {
										_tag: "Replace",
										block: edit.replace,
										markdown: linksOwn(edit.markdown, call.link),
										was: wasOwn(edit.was, call.link),
									}
								: "insert" in edit
									? {
											_tag: "Insert",
											markdown: linksOwn(edit.insert, call.link),
											after: edit.after,
										}
									: { _tag: "Delete", block: edit.delete, was: wasOwn(edit.was, call.link) }
						}),
					},
					call.actor,
				)
				const count = suggestion.hunks.length
				return {
					done: `Suggested ${count} ${count === 1 ? "change" : "changes"} to ${doc.title} as ${suggestion.id}. Nothing in the doc changed: a person takes or leaves each one.`,
					doc: doc.id,
				}
			}
			case "SuggestionReject": {
				const given = decode(Acts.SuggestionReject.input, input)
				const suggestion = board.suggestions.reject(given.suggestion, given.hunk - 1, call.actor)
				return { done: `Took back change ${given.hunk} of ${suggestion.id}`, doc: suggestion.doc }
			}
			case "SuggestionWithdraw": {
				const given = decode(Acts.SuggestionWithdraw.input, input)
				const suggestion = board.suggestions.withdraw(given.suggestion, call.actor)
				return { done: `Withdrew ${suggestion.id}`, doc: suggestion.doc }
			}
			case "DocRename": {
				const given = decode(Acts.DocRename.input, input)
				const doc = findDoc(given.doc)
				board.docs.edit(doc.id, "title", doc.title, given.title, call.actor, key)
				return { done: `Renamed ${doc.title} to ${given.title}`, doc: doc.id }
			}
			case "DocMove": {
				const given = decode(Acts.DocMove.input, input)
				const places = [given.issue, given.under, given.top].filter((place) => place !== undefined)
				if (places.length !== 1) {
					throw refusal("BadInput", "Name one place: an issue, a doc to go under, or top: true.")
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
					given.issue !== undefined
						? { homeType: "issue" as const, issue: findIssue(given.issue) }
						: given.project !== undefined
							? { homeType: "project" as const, project: findProject(given.project) }
							: undefined
				if (home === undefined) {
					throw refusal("BadInput", "Give the issue's key or the project's name.")
				}
				const id = home.homeType === "issue" ? home.issue.id : home.project.id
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
				return home.homeType === "issue"
					? issue(home.issue.number, did)
					: { done: `${did} ${home.project.title}`, project: home.project.id }
			}
			case "Propose": {
				const given = decode(Acts.Propose.input, input)
				if (call.actor.for === null) {
					throw refusal("NotYours", "A bot proposes a note from a teammate's conversation.")
				}
				board.noteProposals.propose(
					{ id: `prop_${shortOf(key)}`, bot: call.actor.by, path: given.path, text: given.text },
					call.actor.for,
					call.actor.at,
				)
				return {
					done: "Proposed: it waits for the bot's person to read and add. Tell your teammate it is not kept until then.",
				}
			}
			case "Handoff": {
				const given = decode(Acts.Handoff.input, input)
				if (call.actor.for === null) {
					throw refusal("NotYours", "A bot hands work on for its person.")
				}
				// in a group a hand-off is only a suggestion: the person's yes sends it, whatever the trust
				if (given.group !== undefined) {
					board.botGroups.offer(given.group, call.actor.by, given.bot, given.what, call.actor)
					return {
						done: "Suggested it. Nothing is sent to that bot until your person says yes in the group.",
					}
				}
				// the chat is named by the key: the same key again is the hand-off there is
				const handed = board.handoffs.start(
					handoffChatId(key),
					call.actor.by,
					call.actor.for,
					given.bot,
					given.what,
					call.actor.at,
				)
				return {
					done: `Handed the work to ${handed.name}. It does it in a chat of its own, and you are told here when it stops: tell your person what came of it.`,
				}
			}
			case "ErrorLinkIssue": {
				const given = decode(Acts.ErrorLinkIssue.input, input)
				const listed = findIssue(given.issue)
				board.errors.link(given.error, listed.id, call.actor, key)
				return issue(listed.number, "Linked an error to")
			}
			case "Remember": {
				const given = decode(Acts.Remember.input, input)
				board.botNotes.remember(given.path, given.text, call.actor)
				return { done: `Kept the note ${given.path}` }
			}
			case "SkillSave": {
				const { source, ...words } = decode(Acts.SkillSave.input, input)
				const skill = board.skills.propose(
					{ id: call.newId("skill"), ...words },
					source,
					call.actor,
					key,
				)
				return {
					done: `Drafted the skill ${skill.name}. No bot is given it until a person saves it under Bots, Skills: ${call.link("/bots/skills")}`,
				}
			}
			case "Forget": {
				const given = decode(Acts.Forget.input, input)
				board.botNotes.forget(given.path, call.actor)
				return { done: `Dropped the note ${given.path}` }
			}
			case "Recall": {
				const given = decode(Acts.Recall.input, input)
				const note = board.botNotes.recall(given.path, call.actor)
				if (note === undefined) {
					throw refusal("NotFound", "You have no note at that path: whoami lists them.")
				}
				return { done: note.text }
			}
			case "TaskSuggest": {
				const given = decode(Acts.TaskSuggest.input, input)
				board.botSuggestions.suggestTask(
					{ id: suggestionId(call.actor.by, key), ...given },
					call.actor,
				)
				return {
					done: "Suggested it: a card in your conversation. Nothing is set until they add it.",
				}
			}
			case "WorkOffer": {
				const given = decode(Acts.WorkOffer.input, input)
				const { id, number } = findIssue(given.issue)
				board.botSuggestions.offerWork(
					{ id: suggestionId(call.actor.by, key), issue: id, plan: given.plan },
					call.actor,
				)
				return issue(number, "Offered to take")
			}
			case "TaskAdd": {
				const given = decode(Acts.TaskAdd.input, input)
				const task = board.tasks.add(
					{
						id: call.newId("task"),
						bot: call.actor.by,
						prompt: given.prompt,
						cron: given.cron,
						timezone: given.timezone,
						...(given.once === undefined ? {} : { once: onceAt(given.once) }),
						...(given.catchUp === undefined ? {} : { catchUp: given.catchUp }),
					},
					call.actor,
				)
				return {
					done: `Set the task ${task.id}: next ${task.nextAt === null ? "never" : new Date(task.nextAt).toISOString()}`,
				}
			}
			case "TaskChange": {
				const given = decode(Acts.TaskChange.input, input)
				const task = board.tasks.edit(
					given.task,
					{
						...(given.prompt === undefined ? {} : { prompt: given.prompt }),
						...(given.cron === undefined ? {} : { cron: given.cron }),
						...(given.timezone === undefined ? {} : { timezone: given.timezone }),
						...(given.paused === undefined ? {} : { paused: given.paused }),
						...(given.catchUp === undefined ? {} : { catchUp: given.catchUp }),
					},
					call.actor,
				)
				return {
					done: task.paused
						? `Paused the task ${task.id}`
						: `Changed the task ${task.id}: next ${task.nextAt === null ? "never" : new Date(task.nextAt).toISOString()}`,
				}
			}
			case "TaskRemove": {
				const given = decode(Acts.TaskRemove.input, input)
				board.tasks.remove(given.task, call.actor)
				return { done: `Stopped the task ${given.task}` }
			}
			case "WatchAdd": {
				const given = decode(Acts.WatchAdd.input, input)
				const watch = board.watches.add(
					{
						id: call.newId("watch"),
						bot: call.actor.by,
						prompt: given.prompt,
						kind: given.when === "event" ? "event" : given.when === "webhook" ? "hook" : "phrase",
						...(given.phrase === undefined ? {} : { phrase: given.phrase }),
						...(given.event === undefined ? {} : { event: given.event }),
						...(given.filters === undefined ? {} : { filters: given.filters }),
					},
					call.actor,
				)
				return {
					done:
						watch.kind === "hook"
							? `Set the watch ${watch.id} for a webhook. Ask your person to make its address on your page: it is never given to you.`
							: watch.kind === "event"
								? `Set the watch ${watch.id}: when ${watch.phrase.toLowerCase()}`
								: `Set the watch ${watch.id}: when a message says "${watch.phrase}"`,
				}
			}
			case "InstructionsSet": {
				const given = decode(Acts.InstructionsSet.input, input)
				board.hosted.setInstructions(call.actor.by, given.text, call.actor, key)
				return { done: "Updated what you should do. The next chat starts from the new words." }
			}
			case "SecretAsk": {
				const given = decode(Acts.SecretAsk.input, input)
				const asked = board.secretAsks.ask(
					{
						id: call.newId("ask"),
						secret: {
							name: given.name,
							site: given.site ?? "",
							header: given.header,
							before: given.before ?? "",
						},
						why: given.why,
						...(given.connection === undefined ? {} : { connection: given.connection }),
					},
					call.actor.by,
					call.actor,
				)
				return {
					done:
						"saved" in asked
							? `${given.name} is already saved: use it as {{secrets.${given.name}}} in an automation's web step.`
							: `Asked your person for ${asked.ask.name}: they see a card in this chat saying it goes to ${asked.ask.site} in the ${asked.ask.header} header. You are told here when they save or decline. Wait for that; you never see the value.`,
				}
			}
			case "WatchRemove": {
				const given = decode(Acts.WatchRemove.input, input)
				board.watches.remove(given.watch, call.actor)
				return { done: `Stopped the watch ${given.watch}` }
			}
			case "AutomationCreate": {
				const given = decode(Acts.AutomationCreate.input, input)
				const made = board.automations.create(
					{
						id: call.newId("automation"),
						title: given.title,
						description: given.description ?? "",
						project: given.project === undefined ? null : findProject(given.project).id,
					},
					call.actor,
					key,
				)
				return {
					done: `Made the automation ${made.title} (${made.id}), off and with no draft: save one with AutomationSaveDraft, was 0`,
				}
			}
			case "AutomationSaveDraft": {
				const given = decode(Acts.AutomationSaveDraft.input, input)
				const person = personFor(call.actor)
				const choices = runsAsOf(person)
				// left out: the bot its newest version runs as, or the one a new draft starts as on its page
				const automation = board.automations.get(given.automation)
				const kept =
					automation === undefined || automation.latest === 0
						? undefined
						: board.automations.version(automation.id, automation.latest)?.definition.bot
				const bot = given.definition.bot ?? kept ?? choices.find((each) => each.runs)?.id
				if (bot === undefined) {
					throw refusal(
						"BadInput",
						`Its bot was left out, and there is none to take. ${runsAsOffered(person, choices)}`,
					)
				}
				const saved = board.automations.saveDraft(
					given.automation,
					given.was,
					{ ...given.definition, bot },
					call.actor,
					key,
				)
				const problems =
					saved.problems.length === 0
						? "It has no problems: a person can turn it on from its page."
						: `It can't be turned on until these are fixed: ${saved.problems
								.map((problem) =>
									problem.step === null ? problem.why : `${problem.step}: ${problem.why}`,
								)
								.join(" ")}`
				const picked =
					given.definition.bot === undefined
						? ` Its bot was left out: it runs as ${choices.find((each) => each.id === bot)?.name ?? bot} (${bot}).`
						: ""
				const said = runsAsSaid(
					bot,
					person,
					choices,
					Object.values(given.definition.steps).some((step) => step.kind === "agent"),
					board.bots.get(bot) !== undefined,
				)
				// its name from the draft, while its title is still the one the bot was given
				const namedWords = (): string => {
					const name = given.name
					const title = board.automations.get(given.automation)?.title
					if (name === undefined || title === undefined) {
						return ""
					}
					// sent again with the same key: named already
					if (title === name.to) {
						return ` Named it ${title}.`
					}
					if (title !== name.was) {
						return ` It keeps its name, ${title}: it was renamed since.`
					}
					board.automations.edit(
						given.automation,
						"title",
						title,
						name.to,
						call.actor,
						`${key}:name`,
					)
					return ` Named it ${name.to}.`
				}
				const named = namedWords()
				return {
					done: `Saved version ${saved.to} of ${given.automation}.${named}${picked} ${problems}${said}`,
				}
			}
			case "AutomationTurnOff": {
				const given = decode(Acts.AutomationTurnOff.input, input)
				const off = board.automations.turnOff(given.automation, call.actor, key)
				return { done: `Turned off ${off.title}` }
			}
			case "AutomationArchive": {
				const given = decode(Acts.AutomationArchive.input, input)
				const automation = board.automations.get(given.automation)
				if (automation === undefined) {
					throw refusal("NotFound", "There is no automation with that id.")
				}
				if (automation.archived) {
					return { done: `${automation.title} was archived already` }
				}
				const archived = board.automations.edit(
					given.automation,
					"archived",
					false,
					true,
					call.actor,
					key,
				)
				return { done: `Archived ${archived.title}, and it is off` }
			}
			case "AutomationRun": {
				const given = decode(Acts.AutomationRun.input, input)
				// an act step starts it one deeper in its own chain, never as a fresh manual run
				const ran =
					call.inRun === undefined
						? board.automations.runNow(
								given.automation,
								call.actor,
								key,
								given.record === undefined ? {} : { record: given.record },
							)
						: board.automations.chainedByAct(
								call.inRun,
								given.automation,
								key,
								call.actor.at,
								given.record,
							)
				switch (ran.outcome) {
					case "admitted":
						return { done: `Queued the run ${ran.run}` }
					case "dropped":
						return { done: `No run started: ${ran.why}` }
					case "off":
						return { done: "No run started: it is off. Only a person turns it on." }
					default:
						return { done: "No run started: that key ran before." }
				}
			}
			case "UndoSession": {
				decode(Acts.UndoSession.input, input)
				const start = Date.parse(`${utcDayOf(call.actor.at)}T00:00:00.000Z`)
				const ran = undoLines(
					board.records,
					// what it changed for the person it acts for now: a shared bot's other people's are theirs
					board
						.standingBy(call.actor.by, start, start + 86_400_000)
						.filter((line) => line.for === call.actor.for),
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
					(line.by !== call.actor.by ||
						// a shared bot's change for another person is that person's to undo
						line.for !== call.actor.for ||
						utcDayOf(line.at) !== utcDayOf(call.actor.at))
				) {
					throw refusal(
						"NotYours",
						"An agent can undo only what it changed itself today. Ask a person to undo this one.",
					)
				}
				// the rows one command added go back together, whichever of them is named
				const together = board.records.addedWith(given.change)
				if (together.all > 1) {
					const ran = undoLines(board.records, together.standing, call.actor, key, (_, at) =>
						at === 0 ? key : `${key}${ADDED_WITH}${at}`,
					)
					if (ran.undone === 0) {
						throw refusal(
							"Changed",
							ran.left === 0
								? "That has been undone already."
								: "Every one of those rows has changed since, so they stay.",
						)
					}
					const row = board.tables.row(together.standing[0]?.record ?? "")
					return {
						done: `Undid change ${given.change} on ${ran.undone} ${ran.undone === 1 ? "row" : "rows"}${ran.left === 0 ? "" : `; ${ran.left} changed since ${ran.left === 1 ? "was" : "were"} left`}`,
						...(row === undefined ? {} : { table: row.table }),
					}
				}
				const undone = board.undo(given.change, call.actor, key)
				const done =
					undone.putBack !== undefined
						? // a whiteboard's step: always said how much of it went back
							`Undid change ${given.change}: ${shapesCounted(undone.putBack)} put back${
								(undone.left ?? 0) === 0
									? ""
									: `; ${shapesCounted(undone.left ?? 0)} changed since ${undone.left === 1 ? "was" : "were"} left`
							}`
						: undone.left === undefined || undone.left === 0
							? `Undid change ${given.change}`
							: `Undid change ${given.change} where it still stood; ${undone.left} changed since ${undone.left === 1 ? "was" : "were"} left`
				if (undone.type === "doc") {
					return { done, doc: undone.record }
				}
				if (undone.type === "project") {
					return { done, project: undone.record }
				}
				if (undone.type === "table") {
					return { done, table: undone.record }
				}
				if (undone.type === "row") {
					const row = board.tables.row(undone.record)
					return row === undefined ? { done } : { done, table: row.table, rows: [row.id] }
				}
				const number = board.issues.get(undone.record)?.number
				return number === undefined ? { done } : issue(number, `${done} on`)
			}
		}
	}

	return { issue, run }
}
