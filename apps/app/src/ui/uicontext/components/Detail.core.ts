import { UiSchema } from "effect/ui"
import { Schema } from "effect"
import { Outcome } from "./domain/Outcome.ts"
import { FieldShortcut, Item, NewChoice, Property, RecordViewEvents } from "./domain/Record.ts"
import type { Value } from "./domain/Record.ts"
import {
	choicesOf,
	choiceValue,
	editorOf,
	fieldLocked,
	isEmpty,
	ItemAction,
	picksMany,
	readValue,
	shownEdit,
	TITLE,
} from "./domain/RecordQuery.ts"
import type { Edit } from "./domain/RecordQuery.ts"

// What a record's detail page is, on any host: its props, the edits and actions it asks for, and
// the rules for which field can change and what it shows meanwhile. The browser's view is
// Detail.ts, the phone's native/Detail.ts.

/** A line above the body: "This is a duplicate of ENG-2", with an optional button ("Restore"). */
export const DetailBanner = /* @__PURE__ */ Schema.Struct({
	tone: Schema.Literals(["neutral", "warning", "danger"]),
	text: Schema.String,
	action: Schema.optional(ItemAction),
})
export type DetailBanner = typeof DetailBanner.Type

export const DetailProps = /* @__PURE__ */ Schema.Struct({
	/** this pane's id for agents, unique on the page; `detail:<record id>` by default */
	agentId: Schema.optional(Schema.String),
	/** the record this page shows */
	record: Item,
	/** every field the record can have, with its kind and choices */
	fields: Schema.Array(Property),
	/** which fields the panel shows, in order; every field by default */
	panel: Schema.optional(Schema.Array(Schema.String)),
	/**
	 * single keys that open a field's picker from anywhere on the page outside a text field:
	 * `{ key: "s", field: "status" }`. Leave it out where a list on the page takes the same keys.
	 */
	shortcuts: Schema.optional(Schema.Array(FieldShortcut)),
	/** the title can be edited here */
	titleEditable: Schema.optional(Schema.Boolean),
	/** what an empty title shows, muted, so there is something to press: "Untitled" */
	titlePlaceholder: Schema.optional(Schema.String),
	/**
	 * after each edit, a toast saying what changed, with id `edited:<request>`: give it Undo through
	 * the Toaster's `action` and put back the value the app had. Mod+Z here undoes too, toast or not.
	 */
	undoToast: Schema.optional(Schema.Boolean),
	/** false where the app keeps one undo history for every view, and Mod+Z is its key */
	undoKeys: Schema.optional(Schema.Boolean),
	/** what the trail above the title says: ["Engineering", "ENG-12"] */
	trail: Schema.optional(Schema.Array(Schema.String)),
	/** a line above the body, such as a duplicate notice, with an optional button */
	banner: Schema.optional(Schema.NullOr(DetailBanner)),
	/** buttons in the header: "Archive", "Delete" (consequential) */
	actions: Schema.optional(Schema.Array(ItemAction)),
	/** why nothing here can be edited: "This issue is in the trash" */
	readOnly: Schema.optional(Schema.String),
	/** shows placeholders while the record loads */
	loading: Schema.optional(Schema.Boolean),
	/** how the app settled each requested edit: pending, accepted, or refused with a reason */
	outcomes: Schema.optional(Schema.Array(Outcome)),
	/** a lock beside read-only properties; off by default (their reason shows on focus either way) */
	showLocks: Schema.optional(Schema.Boolean),
	/** the side panel's heading; "Properties" by default */
	panelLabel: Schema.optional(Schema.String),
	/** the locale numbers and dates are formatted in; the browser's by default */
	locale: Schema.optional(Schema.String),
	/**
	 * where the record sits in the list it was opened from, with its neighbours' ids: the header
	 * shows "3 of 40" and steps to them, by its buttons or j and k
	 */
	position: Schema.optional(
		Schema.Struct({
			index: Schema.Finite,
			count: Schema.Finite,
			previous: Schema.NullOr(Schema.String),
			next: Schema.NullOr(Schema.String),
		}),
	),
})
export type DetailProps = typeof DetailProps.Type

export const DetailEvents = /* @__PURE__ */ UiSchema.TaggedEnum({
	/** one field's (or the title's) new value; answer through `outcomes` with the same `request` */
	RequestedEdit: RecordViewEvents.RequestedEdit,
	/** a header or banner action, on this record: `items` is `[record.id]` */
	RequestedAction: RecordViewEvents.RequestedAction,
	/** the previous or next record, from `position`: open it */
	RequestedOpen: RecordViewEvents.RequestedOpen,
	/** a choice named in a field's picker that the field doesn't have yet (its `create`) */
	RequestedNewChoice: NewChoice,
})
export type DetailEvents = typeof DetailEvents.Type

export const NONE = ":none"

export const propertyOf = (props: DetailProps, key: string): Property | undefined =>
	key === TITLE
		? { key: TITLE, label: "Title", kind: "text" }
		: props.fields.find((p) => p.key === key)

export const lockedReason = (props: DetailProps, key: string): string | undefined => {
	if (props.readOnly !== undefined) {
		return props.readOnly
	}
	if (key === TITLE) {
		return props.titleEditable === true ? props.record.locked : "The title can't be edited here."
	}
	const property = propertyOf(props, key)
	if (property === undefined) {
		return `There's no field ${key}.`
	}
	return fieldLocked(property) ?? props.record.locked ?? props.record.cells?.[key]?.locked
}

export const menuKind = (property: Property) => editorOf(property) === "menu"

/** A picked choice as the field's value: a relation is always a list of records. */
export const pickedValue = (field: Property, choice: string | null): Value =>
	field.kind === "relation"
		? choice === null
			? []
			: [choice]
		: choice === null
			? null
			: choiceValue(field, choice)

/** The items a field's menu offers, with the current value checked; "No …" first to clear a single choice. */
export const choiceItems = (
	field: Property,
	value: Value,
	none: string,
): ReadonlyArray<{
	readonly value: string
	readonly label: string
	readonly checked?: boolean
	readonly hint?: string
}> => {
	const many = picksMany(field)
	const list = Array.isArray(value) ? value : []
	return [
		// a field that may hold nothing offers nothing first, always: ticked while it holds nothing,
		// so the menu says what it has, and picked to clear it while it holds something
		...(!many && field.kind !== "rating" && field.required !== true
			? [
					{
						value: none,
						label: field.empty ?? `No ${field.label.toLowerCase()}`,
						checked: isEmpty(value),
					},
				]
			: []),
		...choicesOf(
			field,
			typeof value === "string" ? [value] : list.filter((each) => typeof each === "string"),
		).map((o) => ({
			value: o.value,
			label: o.label,
			...(o.hint === undefined ? {} : { hint: o.hint }),
			checked:
				many || field.kind === "relation"
					? list.includes(o.value)
					: field.kind === "rating"
						? String(typeof value === "number" ? value : 0) === o.value
						: o.value === value,
		})),
	]
}

/** A field's value as shown: the pending edit's while it waits, else the record's. */
export const shownValue = (
	model: { readonly pending: ReadonlyArray<Edit> },
	props: DetailProps,
	key: string,
): Value => {
	const shown = shownEdit(model.pending, props.outcomes, props.record, key)
	return shown._tag === "Pending" ? shown.value : readValue(props.record, key)
}

export const panelOf = (props: DetailProps) =>
	(props.panel ?? props.fields.map((p) => p.key)).flatMap((key) => {
		const property = props.fields.find((p) => p.key === key)
		return property === undefined ? [] : [property]
	})
