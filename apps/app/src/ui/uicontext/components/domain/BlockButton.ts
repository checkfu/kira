import { Schema } from "effect"
import { FieldSet, settable, setValues } from "./Automation.ts"
import type { SetContext } from "./Automation.ts"
import type { Property, Value } from "./Record.ts"

// A button in a page: pressing it runs its steps in order. It can put blocks under itself (a
// checklist, a meeting's headings), add a row to a database with fields set ("Add a task, set
// Status to Doing and Owner to the person"), and set fields of the page it's on when that page is a
// database's row ("Close": Status to Done, Closed to today). The block keeps its steps, so a copied, synced or
// restored button does the same. The editor puts the blocks in; the app adds the rows. No host.

/**
 * One thing a button does: put blocks under it (written as Markdown), add a row to `collection`
 * with `set` filled in, or `edit` the page it's on, a row, with `set`.
 */
export const ButtonStep = /* @__PURE__ */ Schema.Union([
	Schema.Struct({ kind: Schema.Literal("insert"), markdown: Schema.String }),
	Schema.Struct({
		kind: Schema.Literal("add"),
		collection: Schema.String,
		set: Schema.Array(FieldSet),
	}),
	Schema.Struct({ kind: Schema.Literal("edit"), set: Schema.Array(FieldSet) }),
])
export type ButtonStep = typeof ButtonStep.Type

export const BlockButton = /* @__PURE__ */ Schema.Struct({ steps: Schema.Array(ButtonStep) })
export type BlockButton = typeof BlockButton.Type

/** A database a button can add rows to: its id, title and fields. */
export interface ButtonTarget {
	readonly id: string
	readonly title: string
	readonly fields: ReadonlyArray<Property>
}

/** The steps the app carries out: the rows to add and the fields to set. */
export const appSteps = (button: BlockButton | undefined) =>
	(button?.steps ?? []).filter((step) => step.kind !== "insert")

/** The fields a step can set: its database's, or the row's the button is on (`row`). */
export const stepFields = (
	step: ButtonStep,
	targets: ReadonlyArray<ButtonTarget>,
	row: Pick<ButtonTarget, "fields"> | undefined,
): ReadonlyArray<Property> =>
	(step.kind === "insert"
		? []
		: step.kind === "add"
			? (targets.find((x) => x.id === step.collection)?.fields ?? [])
			: (row?.fields ?? [])
	).filter(settable)

/**
 * What the `edit` steps of a press change on the page it's on: each field's value, in order, or
 * why they can't (the page isn't a row).
 */
export const rowEdits = (
	steps: ReadonlyArray<ButtonStep>,
	row: { readonly fields: ReadonlyArray<Property> } | undefined,
	context: SetContext,
): {
	readonly values: ReadonlyArray<{ readonly key: string; readonly value: Value }>
	readonly problem: string | null
} => {
	const edits = steps.flatMap((step) => (step.kind === "edit" ? step.set : []))
	if (edits.length === 0) {
		return { values: [], problem: null }
	}
	if (row === undefined) {
		return { values: [], problem: "“Edit this page” only works on a database’s row." }
	}
	return {
		values: Object.entries(setValues(row.fields, edits, context)).map(([key, value]) => ({
			key,
			value,
		})),
		problem: null,
	}
}
