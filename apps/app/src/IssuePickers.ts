import type { Html } from "effect/ui/html"
import { Schema } from "effect"
import { dayPicker, NONE, PropertyPickers } from "./PropertyPickers.ts"
import type { PickerMessages as Messages, PickerRow } from "./PropertyPickers.ts"
import { Status } from "@kira/board/Issues"
import { Priority } from "@kira/board/Values"
import type { Day } from "@kira/board/Values"
import type { DueStanding, IssueChange, Person } from "./Issue.ts"
import type { BotChoice, Label } from "./Kira.ts"
import { nextLabelColor } from "./Kira.ts"
import type { LabelColor } from "@kira/board/Labels"
import { NEW_CHOICE } from "./ui/uicontext/components/ChoicePicker.core.ts"
import {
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
		return { assignee: value === NONE ? null : value }
	}
	if (picking === "delegate") {
		return { delegate: value === NONE ? null : value }
	}
	if (picking === "project") {
		return { project: value === NONE ? null : value }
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
 * What a pick in the labels menu does, one rule wherever the menu is (an issue's page, the New
 * issue dialog): a label picked goes on, or comes off when it was there; the new-label row makes
 * the name typed, in the colour the fewest labels have; a blank name makes nothing.
 */
export type LabelPick =
	| { readonly _tag: "Toggled"; readonly to: ReadonlyArray<string> }
	| { readonly _tag: "Make"; readonly label: LabelToMake }
	| { readonly _tag: "Nothing" }

export const labelPick = (
	held: ReadonlyArray<string>,
	value: string,
	picker: PickerState,
	labels: ReadonlyArray<Label>,
): LabelPick => {
	if (value !== NEW_CHOICE) {
		return {
			_tag: "Toggled",
			to: held.includes(value) ? held.filter((each) => each !== value) : [...held, value],
		}
	}
	const name = picker?.key === "labels" ? picker.query.trim() : ""
	return name === ""
		? { _tag: "Nothing" }
		: { _tag: "Make", label: { name, color: nextLabelColor(labels) } }
}

/** The labels menu once a label typed into it is kept: its search is let go, for the next. */
export const labelKept = (picker: PickerState): PickerState =>
	picker === null || picker.key !== "labels" ? picker : { ...picker, query: "" }

/** An issue a picker offers: its id, and its key and title as shown. */
export interface IssueChoice {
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
		/**
		 * Where the page offers a bot to do the issue: the bots that can
		 * be given work, and the one doing it now.
		 */
		readonly delegation?: {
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
		/**
		 * Where the page offers labels: the ones it carries, and the workspace's. A name typed that no
		 * label has is offered as a new label (`labelPick` says what picking it does).
		 */
		readonly labelling?: {
			readonly held: ReadonlyArray<string>
			readonly labels: ReadonlyArray<Label>
		}
		/**
		 * Where the page offers "Parent" and "Duplicate of": the issues named
		 * now, and the issues the picker's search found.
		 */
		readonly related?: {
			readonly parent: IssueChoice | null
			readonly original: IssueChoice | null
			readonly candidates: ReadonlyArray<IssueChoice>
		}
		readonly people: ReadonlyArray<Person>
		readonly projects: ReadonlyArray<Project>
		readonly state: PickerState
		readonly messages: PickerMessages<M>
		readonly look: "chips" | "rows"
	},
) => {
	const related = options.related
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
			field: assigneeField(options.people),
			value: options.assignee ?? "",
			empty: "Assign",
			unset: { _tag: "Person" },
		},
		// where the page offers them, a bot, a parent and an original wait behind "Add" until set
		options.delegation && {
			key: "delegate",
			field: delegateField(options.delegation.bots, options.delegation.delegate),
			value: options.delegation.delegate ?? "",
			empty: "Delegate to a bot",
			unset: { _tag: "Icon", name: "bot" },
			addLabel: "Delegate to a bot",
		},
		options.labelling && {
			key: "labels",
			field: labelsField(options.labelling.labels),
			value: options.labelling.held[0] ?? "",
			// in the workspace's order, by name, not the order the ids are kept in
			values: options.labelling.labels
				.map((label) => label.id)
				.filter((id) => options.labelling?.held.includes(id) === true),
			empty: "Add label",
			unset: { _tag: "Icon", name: "tag" },
			nothing: "No labels yet. Type to make one.",
		},
		{
			key: "project",
			field: projectField(options.projects),
			value: options.project ?? "",
			empty: "Project",
			unset: { _tag: "Icon", name: "target" },
		},
		related && {
			key: "parent",
			field: parentField(choices(related.parent)),
			value: related.parent?.id ?? "",
			empty: "No parent",
			unset: { _tag: "Icon", name: "issues" },
			addLabel: "Parent issue",
		},
		related && {
			key: "original",
			field: originalField(choices(related.original)),
			value: related.original?.id ?? "",
			// a duplicate kept from before, with no original: say what's missing, not "Not a duplicate"
			empty: options.status === "duplicate" ? "Duplicate of an unknown issue" : "Not a duplicate",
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
		add: "add",
		after:
			options.due === undefined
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
						}),
					],
	})
}
