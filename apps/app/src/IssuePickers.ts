import type { Html } from "effect/ui/html"
import { Schema } from "effect"
import { dayPicker, NONE, PropertyFact, PropertyPickers } from "./PropertyPickers.ts"
import type {
	Fact,
	PickerMessages as Messages,
	PickerRow,
	PickersAccess,
} from "./PropertyPickers.ts"
import { Status } from "@kira/board/Issues"
import type { Estimate } from "@kira/board/Issues"
import { Priority } from "@kira/board/Values"
import type { Day } from "@kira/board/Values"
import type { DueStanding, IssueChange, Person } from "./Issue.ts"
import type { BotChoice, CycleListed, Label, MilestoneListed } from "./Kira.ts"
import { nextLabelColor } from "./Kira.ts"
import { LabelColor } from "@kira/board/Labels"
import { menuPick, NEW_CHOICE } from "./ui/uicontext/components/ChoicePicker.core.ts"
import {
	changeOf,
	cycleField,
	estimateField,
	milestoneField,
	assigneeField,
	delegateField,
	labelsField,
	originalField,
	parentField,
	issueFields,
	projectField,
} from "./fields.ts"
import type { Project } from "./Project.ts"

export const PickerKey = Schema.Literals([
	"status",
	"priority",
	"assignee",
	"delegate",
	"labels",
	"project",
	"estimate",
	"milestone",
	"cycle",
	"original",
	"parent",
	// a link to add: what the other issue is to this one
	"blocks",
	"blocked_by",
	"relates",
	// the menu of what isn't set yet: picking one opens its own picker
	"add",
	// the menu of ways to link: picking one opens its search
	"link",
])
/** The pickers that add a link rather than set a field. */
export const linking = (key: PickerKey | undefined) =>
	key === "blocks" || key === "blocked_by" || key === "relates"
/** The pickers that name another issue, found by a search as one types. */
export const pickingIssue = (key: PickerKey | undefined) =>
	key === "original" || key === "parent" || linking(key)
export type PickerKey = typeof PickerKey.Type

export const PickerState = Schema.NullOr(Schema.Struct({ key: PickerKey, query: Schema.String }))
export type PickerState = typeof PickerState.Type
export const closedPicker: PickerState = null
export const openPicker = (key: PickerKey): PickerState => ({ key, query: "" })

export type PickerMessages<M> = Messages<PickerKey, M>

const decodeStatus = Schema.decodeUnknownOption(Status)
const decodePriority = Schema.decodeUnknownOption(Priority)

/**
 * What a pick in the Assign menu does: gives the issue to a person, to a bot, or to nobody. The
 * two stand apart: a bot does the work for whoever the issue belongs to, so naming one, or taking
 * it off, leaves the assignee as they are.
 */
type AssignPick =
	| { readonly _tag: "Person"; readonly email: string }
	| { readonly _tag: "Nobody" }
	| { readonly _tag: "Bot"; readonly id: string }
	| { readonly _tag: "NoBot" }

export const assignPick = (value: string): AssignPick => {
	const picked = menuPick(value, NONE)
	switch (picked._tag) {
		case "None":
			return { _tag: "Nobody" }
		case "Choice":
			return { _tag: "Person", email: picked.value }
		case "Also":
			return picked.value === null ? { _tag: "NoBot" } : { _tag: "Bot", id: picked.value }
	}
}

const assigned = (pick: AssignPick): IssueChange => {
	switch (pick._tag) {
		case "Person":
			return { assignee: pick.email }
		case "Nobody":
			return { assignee: null }
		case "Bot":
			return { delegate: pick.id }
		case "NoBot":
			return { delegate: null }
	}
}

export const pickedChange = (picking: PickerKey | null, value: string): IssueChange | undefined => {
	if (picking === "status") {
		const status = decodeStatus(value)
		return status._tag === "Some" ? { status: status.value } : undefined
	}
	if (picking === "priority") {
		const priority = decodePriority(value === NONE ? "none" : value)
		return priority._tag === "Some" ? { priority: priority.value } : undefined
	}
	if (picking === "assignee") {
		return assigned(assignPick(value))
	}
	if (picking === "delegate") {
		return { delegate: value === NONE ? null : value }
	}
	if (picking === "project") {
		return { project: value === NONE ? null : value }
	}
	if (picking === "estimate") {
		return changeOf("estimate", value === NONE ? null : value)
	}
	if (picking === "milestone") {
		return changeOf("milestone", value === NONE ? null : value)
	}
	if (picking === "cycle") {
		return changeOf("cycle", value === NONE ? null : value)
	}
	if (picking === "original") {
		return { original: value === NONE ? null : value }
	}
	if (picking === "parent") {
		return { parent: value === NONE ? null : value }
	}
	return undefined
}

/** A name typed into the labels menu, to be made a label: the name, and the colour it takes. */
export interface LabelToMake {
	readonly name: string
	readonly color: LabelColor
}

/**
 * A label typed into the labels menu, from Enter until the board answers: none, or one on its way,
 * which the menu and its trigger show checked by its name and colour at once, as the board will.
 */
export const NewLabel = Schema.Union([
	Schema.TaggedStruct("NoNewLabel", {}),
	Schema.TaggedStruct("LabelOnItsWay", { name: Schema.String, color: LabelColor }),
])
export type NewLabel = typeof NewLabel.Type
export const noNewLabel: NewLabel = { _tag: "NoNewLabel" }

/** The value a label on its way is offered by: picking it does nothing until the board answers. */
const ON_ITS_WAY = ":label-on-its-way"

/**
 * What a pick in the labels menu does, one rule wherever the menu is (an issue's page, the New
 * issue dialog): a label picked goes on, or comes off when it was there; the new-label row makes
 * the name typed, in the colour the fewest labels have; a blank name makes nothing, and neither
 * does a second name while one is on its way.
 */
type LabelPick =
	| { readonly _tag: "Toggled"; readonly to: ReadonlyArray<string> }
	| { readonly _tag: "Make"; readonly label: LabelToMake }
	| { readonly _tag: "Nothing" }

export const labelPick = (
	held: ReadonlyArray<string>,
	value: string,
	picker: PickerState,
	labels: ReadonlyArray<Label>,
	making: NewLabel,
): LabelPick => {
	if (value === ON_ITS_WAY) {
		return { _tag: "Nothing" }
	}
	if (value !== NEW_CHOICE) {
		return {
			_tag: "Toggled",
			to: held.includes(value) ? held.filter((each) => each !== value) : [...held, value],
		}
	}
	const name = picker?.key === "labels" ? picker.query.trim() : ""
	return name === "" || making._tag === "LabelOnItsWay"
		? { _tag: "Nothing" }
		: { _tag: "Make", label: { name, color: nextLabelColor(labels) } }
}

/**
 * The labels menu as a name typed into it is sent to be made: the label is on its way, and the
 * search is let go for the next.
 */
export const labelSent = (picker: PickerState, label: LabelToMake) => ({
	making: { _tag: "LabelOnItsWay", name: label.name, color: label.color } satisfies NewLabel,
	picker: picker === null || picker.key !== "labels" ? picker : { ...picker, query: "" },
})

/**
 * The labels menu once the board answers the label on its way: kept, the board's own label shows in
 * its place; refused, its name goes back in the search, to send again.
 */
export const labelSettled = (picker: PickerState, making: NewLabel, kept: boolean) => ({
	making: noNewLabel,
	picker:
		kept ||
		making._tag !== "LabelOnItsWay" ||
		picker === null ||
		picker.key !== "labels" ||
		picker.query !== ""
			? picker
			: { ...picker, query: making.name },
})

/** An issue a picker offers: its id, and its key and title as shown. */
interface IssueChoice {
	readonly id: string
	readonly label: string
}

export const IssuePickers = <M>(
	h: Html.H<M>,
	options: {
		readonly status: Status
		readonly priority: Priority
		readonly assignee: string | null
		readonly project: string | null
		/** where the page offers points: the ones it holds, or none */
		readonly estimate?: Estimate | null
		/** A draft may still hold a milestone or cycle that was deleted while it was open. */
		readonly milestones?: {
			readonly milestone: string | null
			readonly of: ReadonlyArray<MilestoneListed>
		}
		/** The cycle the issue is in, and the workspace's cycles. */
		readonly cycles?: {
			readonly cycle: string | null
			readonly of: ReadonlyArray<CycleListed>
		}
		/**
		 * The bots the Assign menu offers after the people, and the one doing the issue now, which
		 * has a trigger of its own under the assignee's while there is one.
		 */
		readonly delegation: {
			readonly delegate: string | null
			readonly bots: ReadonlyArray<BotChoice>
		}
		/**
		 * Where the page offers a due day: the day it holds, how the issue stands by it, and what
		 * a day picked (or cleared, null) says.
		 */
		readonly due?: {
			readonly day: Day | null
			readonly standing: DueStanding
			readonly picked: (day: Day | null) => M
		}
		/** What it shows but takes no change to, after the due day: the time its SLA leaves it. */
		readonly facts?: ReadonlyArray<Fact>
		/**
		 * Where the page offers labels: the ones it carries, and the workspace's. A name typed that no
		 * label has is offered as a new label (`labelPick` says what picking it does).
		 */
		readonly labelling?: {
			readonly held: ReadonlyArray<string>
			readonly labels: ReadonlyArray<Label>
			/** a label typed into the menu, shown checked while it is on its way */
			readonly making: NewLabel
		}
		/**
		 * Where the page offers "Parent" and "Duplicate of": the issues named
		 * now, and the issues the picker's search found.
		 */
		readonly related?: {
			readonly parent: IssueChoice | null
			/** left out where the page offers no "Duplicate of": a new issue is not a duplicate yet */
			readonly original?: IssueChoice | null | undefined
			readonly candidates: ReadonlyArray<IssueChoice>
		}
		readonly people: ReadonlyArray<Person>
		readonly projects: ReadonlyArray<Project>
		readonly state: PickerState
		readonly messages: PickerMessages<M>
		readonly look: "chips" | "rows"
		/** left out, they take a change; an archived issue's only read, until Restore */
		readonly access?: PickersAccess
	},
) => {
	const related = options.related
	const inherited = related !== undefined && related.parent !== null
	// the issue named now stays a choice while the search looks elsewhere
	const choices = (named: IssueChoice | null | undefined) => [
		...(named === null ||
		named === undefined ||
		related?.candidates.some((c) => c.id === named.id) === true
			? []
			: [named]),
		...(related?.candidates ?? []),
	]
	const [statusField, priorityField] = issueFields
	// a label on its way shows among the workspace's, checked, until the board's own takes its place
	const making = options.labelling?.making
	const coming: ReadonlyArray<Label> =
		making?._tag === "LabelOnItsWay"
			? [{ id: ON_ITS_WAY, name: making.name, color: making.color, archived: false, createdAt: 0 }]
			: []
	const rows: ReadonlyArray<PickerRow<PickerKey> | undefined> = [
		statusField && {
			key: "status",
			field: statusField,
			value: options.status,
			empty: "Status",
			unset: { _tag: "Icon", name: "plus" },
		},
		priorityField && {
			key: "priority",
			field: priorityField,
			value: options.priority,
			current: options.priority === "none" ? null : options.priority,
			empty: "Priority",
			unset: { _tag: "Bars" },
		},
		{
			key: "assignee",
			field: assigneeField(options.people, options.delegation.bots),
			value: options.assignee ?? "",
			also: options.delegation.delegate,
			empty: "Assign",
			unset: { _tag: "Person" },
		},
		options.delegation.delegate === null
			? undefined
			: {
					key: "delegate",
					field: delegateField(options.delegation.bots, options.delegation.delegate),
					value: options.delegation.delegate,
					empty: "Bot",
					unset: { _tag: "Icon", name: "bot" },
				},
		// where the page offers them, points, a parent and an original wait behind "Add" until set
		options.estimate === undefined
			? undefined
			: {
					key: "estimate",
					field: estimateField,
					value: options.estimate === null ? "" : String(options.estimate),
					empty: "Estimate",
					unset: { _tag: "Icon", name: "chart" },
					// its mark is the number its words say: the row shows the chart, as with none
					icon: "chart",
					addLabel: "Estimate",
				},
		options.milestones === undefined ||
		(options.milestones.of.length === 0 && options.milestones.milestone === null)
			? undefined
			: {
					key: "milestone",
					field: milestoneField(options.milestones.of),
					value: options.milestones.milestone ?? "",
					empty: options.milestones.milestone === null ? "Milestone" : "Unavailable milestone",
					unset: { _tag: "Icon", name: "flag" },
					addLabel: "Milestone",
				},
		options.cycles === undefined ||
		(options.cycles.of.length === 0 && options.cycles.cycle === null)
			? undefined
			: {
					key: "cycle",
					field: cycleField(options.cycles.of),
					value: options.cycles.cycle ?? "",
					empty: options.cycles.cycle === null ? "Cycle" : "Unavailable cycle",
					unset: { _tag: "Icon", name: "refresh" },
					addLabel: "Cycle",
				},
		options.labelling && {
			key: "labels",
			field: labelsField([...options.labelling.labels, ...coming]),
			value: options.labelling.held[0] ?? "",
			// in the workspace's order, by name, not the order the ids are kept in
			values: [
				...options.labelling.labels.flatMap((label) =>
					options.labelling?.held.includes(label.id) === true ? [label.id] : [],
				),
				...coming.map((label) => label.id),
			],
			empty: "Add label",
			unset: { _tag: "Icon", name: "tag" },
			nothing: "No labels yet. Type to make one.",
			under: "Labels",
		},
		{
			key: "project",
			field: projectField(options.projects),
			value: options.project ?? "",
			readOnly: inherited,
			// under its own heading the word alone would say it twice
			empty: inherited ? "No project" : options.look === "rows" ? "Add to project" : "Project",
			unset: { _tag: "Icon", name: "cube" },
			...(options.look === "rows" ? { icon: "cube" } : {}),
			under: "Project",
		},
		related && {
			key: "parent",
			field: parentField(choices(related.parent)),
			value: related.parent?.id ?? "",
			empty: "No parent",
			unset: { _tag: "Icon", name: "issues" },
			addLabel: "Parent issue",
		},
		related?.original === undefined
			? undefined
			: {
					key: "original",
					field: originalField(choices(related.original)),
					value: related.original?.id ?? "",
					// a duplicate kept from before, with no original: say what's missing, not "Not a duplicate"
					empty:
						options.status === "duplicate" ? "Duplicate of an unknown issue" : "Not a duplicate",
					unset: { _tag: "Icon", name: "copy" },
					addLabel: "Duplicate of",
					set: related.original !== null || options.status === "duplicate",
				},
	]
	return PropertyPickers(h, {
		rows: rows.flatMap((row) => (row === undefined ? [] : [row])),
		state: options.state,
		messages: options.messages,
		look: options.look,
		...(options.access === undefined ? {} : { access: options.access }),
		add: "add",
		after: [
			...(options.due === undefined
				? []
				: [
						dayPicker(h, {
							key: "due",
							label: "Due date",
							icon: "calendar",
							day: options.due.day,
							empty: "Due date",
							look: options.look,
							picked: options.due.picked,
							tone: options.due.standing === "overdue" ? "danger" : "plain",
							...(options.access === undefined ? {} : { access: options.access }),
						}),
					]),
			...(options.facts ?? []).map((fact) => PropertyFact(h, fact, options.look)),
		],
	})
}
