import { Schema } from "effect"
import type { FieldShortcut, Item, Property, Value } from "./domain/Record.ts"
import {
	choicesOf,
	choiceValue,
	editorOf,
	fieldLocked,
	picksMany,
	sameValue,
} from "./domain/RecordQuery.ts"
import { Glyph } from "./domain/Glyph.ts"
import { MenuEntry } from "./Menu.core.ts"
import type { FlatEntry, MenuEvents } from "./Menu.core.ts"

// The menu a record opens with a right click (a long press on a phone), and the selection bar's "…":
// a submenu per field, the current choice marked, then the app's own entries
// (copy, favorite, delete). A list and a board build it here, so both offer the same rows; a pick
// applies to every record the menu is for: the selection, when the record it opened on is in it.
//
//   RecordList(h, { props: { ..., shortcuts, menu: { entries: [
//     { _tag: "Item", value: "copy-id", label: "Copy ID", shortcut: "mod+." },
//     { _tag: "Separator" },
//     { _tag: "Item", value: "delete", label: "Delete", tone: "danger", shortcut: "mod+backspace" },
//   ] } }, onEmit: { RequestedAction: ({ action, items }) => ... } })
//
// A field's pick is an edit (`RequestedEdit`, one per record it changes); any other pick asks for
// `RequestedAction` with the entry's value. Values starting "field:" are the menu's own.

export const RecordMenu = /* @__PURE__ */ Schema.Struct({
	/** the fields whose choices lead the menu, in order: the `shortcuts` fields by default */
	fields: Schema.optional(Schema.Array(Schema.String)),
	/** a mark before a field's name, by the field's key */
	glyphs: Schema.optional(Schema.Record(Schema.String, Glyph)),
	/** the app's entries after them, as Menu takes them; a pick asks for `RequestedAction` with its value */
	entries: Schema.optional(Schema.Array(MenuEntry)),
})
export type RecordMenu = typeof RecordMenu.Type

const FIELD = "field:"
/** The submenu, and the radio group, of a field's choices. */
const fieldValue = (key: string) => `${FIELD}${key}`
/** A choice's checkbox, in a field that holds several. */
const choiceKey = (key: string, choice: string) => `${FIELD}${key}\u0001${choice}`
/** The choice that empties a single-choice field. */
export const NO_CHOICE = ":none"

/** The fields a record's menu offers: the ones asked for, or the shortcut fields, that hold choices and can change. */
export const menuFields = (
	fields: ReadonlyArray<Property>,
	shortcuts: ReadonlyArray<FieldShortcut>,
	menu: RecordMenu | undefined,
): ReadonlyArray<Property> =>
	(menu?.fields ?? shortcuts.map((s) => s.field)).flatMap((key) => {
		const property = fields.find((p) => p.key === key)
		return property === undefined ||
			editorOf(property) !== "menu" ||
			fieldLocked(property) !== undefined
			? []
			: [property]
	})

/**
 * A field's choices as menu rows: an empty choice first ("No priority"), then the rest. They carry
 * no digits, since a menu's keys type to a choice by its name. One choice is marked when every record
 * holds it; in a field that holds several, each choice every record holds is ticked.
 */
export const choiceEntries = (
	property: Property,
	targets: ReadonlyArray<Item>,
	shown: (item: Item, key: string) => Value,
): ReadonlyArray<FlatEntry> => {
	const choices = choicesOf(property)
	if (picksMany(property)) {
		return choices.map((o) => ({
			_tag: "Checkbox" as const,
			value: choiceKey(property.key, o.value),
			label: o.label,
			checked:
				targets.length > 0 && targets.every((item) => holds(shown(item, property.key), o.value)),
			...(o.glyph === undefined ? {} : { glyph: o.glyph }),
		}))
	}
	const values = targets.map((item) => shown(item, property.key))
	const first = values[0] ?? null
	const shared = values.every((v) => sameValue(v, first)) ? first : undefined
	const none = property.empty === undefined ? [] : [{ value: NO_CHOICE, label: property.empty }]
	const options = [
		...none,
		...choices.map((o) => ({
			value: o.value,
			label: o.label,
			...(o.glyph === undefined ? {} : { glyph: o.glyph }),
		})),
	]
	return [
		{
			_tag: "Radio" as const,
			group: fieldValue(property.key),
			value:
				shared === undefined
					? null
					: shared === null
						? none.length === 0
							? null
							: NO_CHOICE
						: String(shared),
			options,
		},
		// the field offered beside it, under its heading: a choice of its own, with the one that empties it
		...(property.also === undefined
			? []
			: [
					{ _tag: "Label" as const, label: property.also.heading },
					...choiceEntries(
						{
							key: property.also.key,
							label: property.also.heading,
							kind: "person",
							options: property.also.options,
							empty: property.also.empty,
						},
						targets,
						shown,
					),
				]),
	]
}

const holds = (value: Value, choice: string) =>
	Array.isArray(value) ? value.includes(choice) : value === choice

/** Every entry of a record's menu, for the records it applies to. */
export const recordMenuEntries = (options: {
	readonly fields: ReadonlyArray<Property>
	readonly shortcuts: ReadonlyArray<FieldShortcut>
	readonly menu: RecordMenu | undefined
	readonly targets: ReadonlyArray<Item>
	readonly shown: (item: Item, key: string) => Value
}): ReadonlyArray<MenuEntry> => {
	const fields = menuFields(options.fields, options.shortcuts, options.menu)
	const submenus = fields.map((property): MenuEntry => {
		const key = options.shortcuts.find((s) => s.field === property.key)?.key
		const glyph = options.menu?.glyphs?.[property.key]
		return {
			_tag: "Submenu",
			value: fieldValue(property.key),
			label: property.label,
			disabled: options.targets.every(
				(item) => item.locked !== undefined || item.cells?.[property.key]?.locked !== undefined,
			),
			...(key === undefined ? {} : { shortcut: key }),
			...(glyph === undefined ? {} : { glyph }),
			entries: choiceEntries(property, options.targets, options.shown),
		}
	})
	const own = options.menu?.entries ?? []
	// the app's own submenu goes on from the fields'; anything else starts a part of its own
	return [
		...submenus,
		...(submenus.length > 0 &&
		own[0] !== undefined &&
		own[0]._tag !== "Separator" &&
		own[0]._tag !== "Submenu"
			? [{ _tag: "Separator" as const }]
			: []),
		...own,
	]
}

/** What a pick in a record's menu asks for: a field's choice, or one of the app's actions. */
export type RecordMenuPick =
	| {
			readonly _tag: "Choice"
			readonly key: string
			readonly choice: string | null
			readonly checked?: boolean
	  }
	| { readonly _tag: "Action"; readonly action: string }

/** Reads a menu event as a field's choice or the app's action. */
export const recordMenuPick = (event: typeof MenuEvents.Type): RecordMenuPick => {
	switch (event._tag) {
		case "RequestedPickRadio":
			return event.group.startsWith(FIELD)
				? {
						_tag: "Choice",
						key: event.group.slice(FIELD.length),
						choice: event.value === NO_CHOICE ? null : event.value,
					}
				: { _tag: "Action", action: `${event.group}:${event.value}` }
		case "RequestedToggle": {
			if (!event.value.startsWith(FIELD)) {
				return { _tag: "Action", action: event.value }
			}
			const [key = "", choice = ""] = event.value.slice(FIELD.length).split("\u0001")
			return { _tag: "Choice", key, choice, checked: event.checked }
		}
		case "RequestedPick":
			return { _tag: "Action", action: event.value }
	}
}

/**
 * The values a field's pick asks for, one per record it changes: a choice sets every record; a
 * choice ticked or unticked in a field that holds several goes on or comes off every record.
 */
export const choiceEdits = (
	property: Property,
	targets: ReadonlyArray<Item>,
	shown: (item: Item, key: string) => Value,
	pick: Extract<RecordMenuPick, { _tag: "Choice" }>,
): ReadonlyArray<{ readonly item: string; readonly value: Value }> =>
	targets.flatMap((item) => {
		if (item.locked !== undefined || item.cells?.[property.key]?.locked !== undefined) {
			return []
		}
		const current = shown(item, property.key)
		if (picksMany(property)) {
			const list = Array.isArray(current)
				? current.filter((v): v is string => typeof v === "string")
				: []
			if (pick.choice === null) {
				return list.length === 0 ? [] : [{ item: item.id, value: [] }]
			}
			const adding = pick.checked ?? !list.includes(pick.choice)
			if (adding === list.includes(pick.choice)) {
				return []
			}
			return [
				{
					item: item.id,
					value: adding ? [...list, pick.choice] : list.filter((v) => v !== pick.choice),
				},
			]
		}
		const value = pick.choice === null ? null : choiceValue(property, pick.choice)
		return sameValue(current, value) ? [] : [{ item: item.id, value }]
	})
