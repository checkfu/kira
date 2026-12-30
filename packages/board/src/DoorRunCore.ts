import type { Board } from "./Board.ts"
import { pagesOf } from "./Canvas.ts"
import type { DoorFinders } from "./DoorFinders.ts"
import type { Done, DoorCall, LinkWord, RunsAsLine } from "./DoorSchemas.ts"
import type { DoorTables } from "./DoorTables.ts"
import { refusal } from "./Refused.ts"
import type { Value } from "./Sql.ts"
import { isCalendarDay } from "./Values.ts"
import { inkOf, labelFor, labelHand, labelId, labelSize } from "./WhiteboardDoor.ts"
import type { DoorShapeEdit } from "./WhiteboardDoor.ts"
import type { Shape, WhiteboardChange } from "./Whiteboards.ts"

/** The door's commands: what `act` runs, one case a command. */
/**
 * What a comment about a whiteboard's shape quotes: its words (a box's are the label inside it),
 * else its name, else its kind.
 */
export const shapeSaid = (shape: Shape | undefined, label?: Shape): string | undefined => {
	if (shape === undefined) {
		return undefined
	}
	const said = typeof shape["text"] === "string" ? shape["text"] : label?.["text"]
	const words = typeof said === "string" ? said.replaceAll(/\s+/gu, " ").trim() : ""
	const name = typeof shape["name"] === "string" ? shape["name"].trim() : ""
	return words !== "" ? words : name !== "" ? name : String(shape["kind"])
}

/** The bots of a person's that can run an automation now, as a save's answer offers them. */
export const runsAsOffered = (person: string, choices: ReadonlyArray<RunsAsLine>): string => {
	const running = choices.filter((each) => each.runs)
	return running.length === 0
		? `None of ${person}'s bots can run one now: they make a bot in kira under Bots.`
		: `${person}'s bots that can run it: ${running
				.map(
					(each) =>
						`${each.name} (${each.id}, ${each.inKira ? "lives in kira" : "connected from outside kira"})`,
				)
				.join(", ")}. whoami lists them as bots.`
}

/**
 * What a saved draft's answer says of the bot it runs as, past its problems: what an agent step
 * run as it can't do, or that it isn't the person's; with the bots that can run it, when one of
 * these holds. Nothing when it is one of theirs that lives in kira and can run it.
 */
export const runsAsSaid = (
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
		return ` Its bot, ${named.name}, is an app connected from outside kira: kira doesn't run it, so its agent steps run as kira's own agent, which can't act in kira (post a message, file or change an issue). ${offered}`
	}
	return named.runs ? "" : ` ${offered}`
}

/** A count of shapes, in words. */
export const shapesCounted = (count: number) => `${count} ${count === 1 ? "shape" : "shapes"}`

/** A date and time as the door is given it, in ms; refused when it is not one. */
export const onceAt = (text: string): number => {
	const stamp = text.trim()
	const at = Date.parse(stamp)
	// Check the day as written. Date.parse rolls impossible days into the next month.
	if (
		!isCalendarDay(stamp.slice(0, 10)) ||
		Number.isNaN(at) ||
		!/[zZ]$|[+-]\d\d:?\d\d$/u.test(stamp)
	) {
		throw refusal(
			"BadInput",
			`"${text}" isn't a date and time with its offset, such as 2027-01-05T14:30:00+01:00.`,
		)
	}
	return at
}

/** What the door's commands share: the board, the tables, how things are found, and how they are changed. */
export const makeDoorCore = (board: Board, finders: DoorFinders, tables: DoorTables) => {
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
		const [page, another] = pages.filter((each) => each.name === name)
		if (page === undefined) {
			throw refusal(
				"NotFound",
				`This design has no page named so. Its pages: ${pages.map((each) => each.name).join(", ")}.`,
			)
		}
		if (another !== undefined) {
			throw refusal(
				"BadInput",
				`More than one page is named ${name}. Give them distinct names in the design editor first.`,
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
			| "cycle"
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
	/** A name can belong to several labels on an issue if it was reused after an archive. */
	const labelIdsNamed = (
		names: ReadonlyArray<string>,
		current: ReadonlyArray<string> = [],
		was?: ReadonlyArray<string>,
	): ReadonlyArray<string> => {
		const carried = Map.groupBy(
			current.flatMap((id) => board.labels.get(id) ?? []),
			(label) => label.name.toLowerCase(),
		)
		if (was !== undefined) {
			const seen = Map.groupBy(was, (name) => name.trim().toLowerCase())
			if (
				was.length !== current.length ||
				[...seen].some(([name, labels]) => labels.length !== carried.get(name)?.length)
			) {
				throw refusal("Changed")
			}
		}
		return names.flatMap((name) => {
			const kept = carried.get(name.trim().toLowerCase())
			if (kept !== undefined) {
				return kept.map((label) => label.id)
			}
			const found = board.labels.named(name)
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
	}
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
	/** A cycle by its name: those there are are listed when there is none. */
	const cycleNamed = (name: string) => {
		const found = board.cycles.named(name)
		if (found === undefined) {
			const has = board.cycles.list().map((each) => each.name)
			throw refusal(
				"NotFound",
				has.length === 0
					? `There's no cycle named ${name}: this workspace has none yet. Make one with CycleCreate.`
					: `There's no cycle named ${name}. There are: ${has.join(", ")}.`,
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

	return {
		board,
		botOrNone,
		editIssue,
		editProject,
		findChannel,
		findDesign,
		findDoc,
		findIssue,
		findProject,
		findWhiteboard,
		homeOfDoc,
		issue,
		keyOf,
		labelChanges,
		labelIdsNamed,
		labelOf,
		linkOf,
		machineFor,
		milestoneNamed,
		cycleNamed,
		onHost,
		pageNamed,
		personOrNone,
		projectOrNone,
		runsAsOf,
		tables,
	}
}
export type DoorCore = ReturnType<typeof makeDoorCore>
