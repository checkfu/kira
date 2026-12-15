import type { Glyph } from "./domain/Glyph.ts"
import type { Property, Value } from "./domain/Record.ts"
import { choicesOf } from "./domain/RecordQuery.ts"

// What a field's picker offers, on the web (ChoicePicker.ts) and on a phone (native Detail's sheet):
// each choice's digit, a typed digit's pick, and the row that adds a typed name as a new choice.

export interface ChoicePickerItem {
	readonly value: string
	readonly label: string
	/** the current choice: a ✓, or a ticked box in a field that holds several */
	readonly checked?: boolean | undefined
	readonly glyph?: Glyph | undefined
	/** dim words after the label that tell like-named choices apart: "3d ago"; none by default */
	readonly hint?: string | undefined
	/** the row that adds the typed name as a new choice: `label` is the name, `create` its lead-in */
	readonly create?: string | undefined
	/** the heading it stands under, with the others of the same one, which come together; none by default */
	readonly group?: string | undefined
}

/** What a pick in a field's menu does: empties the field, sets it, or sets the one offered beside it. */
export type MenuPick =
	| { readonly _tag: "None" }
	| { readonly _tag: "Choice"; readonly value: string }
	/** `value` null: that field's choice was picked again, so it is cleared */
	| { readonly _tag: "Also"; readonly key: string; readonly value: string | null }

const ALSO = ":also:"
// a field's key holds no colon, so the first one after it starts the value
const alsoValue = (key: string, value: string) => `${ALSO}${key}:${value}`

/**
 * The choices of the field a menu offers beside its own (`Property.also`), to list after them. Each
 * one's value says what picking it does, so a click, Enter and its digit are read alike by `menuPick`.
 */
export const alsoItems = (
	field: Property,
	/** what the record holds in a field, by its key */
	held: (key: string) => Value,
): ReadonlyArray<ChoicePickerItem> => {
	const { also } = field
	if (also === undefined) {
		return []
	}
	const has = held(also.key)
	return also.options
		.filter((option) => option.offered !== false || option.value === has)
		.map((option) => ({
			value: alsoValue(also.key, option.value === has ? "" : option.value),
			label: option.label,
			checked: option.value === has,
			glyph: option.glyph,
			hint: option.hint,
			group: also.heading,
		}))
}

/** Reads a menu's picked value; `none` is the value of its empty choice. */
export const menuPick = (value: string, none: string): MenuPick => {
	if (value === none) {
		return { _tag: "None" }
	}
	if (!value.startsWith(ALSO)) {
		return { _tag: "Choice", value }
	}
	const rest = value.slice(ALSO.length)
	const at = rest.indexOf(":")
	return { _tag: "Also", key: rest.slice(0, at), value: rest.slice(at + 1) || null }
}

/** The value of the row that adds a typed name as a new choice. */
export const NEW_CHOICE = ":new-choice"

/**
 * The row that adds what's typed as a new choice, in a list to spread into the choices: none unless
 * the field takes new ones (`create`), something is typed, and no choice already has that name.
 */
export const newChoiceItem = (field: Property, query: string): ReadonlyArray<ChoicePickerItem> => {
	const name = query.trim()
	if (
		field.create === undefined ||
		name === "" ||
		(field.kind !== "select" && field.kind !== "multiSelect")
	) {
		return []
	}
	const same = name.toLocaleLowerCase()
	return choicesOf(field).some((o) => o.label.toLocaleLowerCase() === same)
		? []
		: [{ value: NEW_CHOICE, label: name, create: field.create }]
}

/** Each choice's digit: the empty choice is 0, the others count from 1, up to 9. */
export const choiceDigits = (
	items: ReadonlyArray<ChoicePickerItem>,
	none: string,
): ReadonlyMap<string, string> => {
	const digits = new Map<string, string>()
	let next = 1
	for (const item of items) {
		if (item.create !== undefined) {
			continue
		}
		if (item.value === none) {
			digits.set(item.value, "0")
		} else {
			if (next <= 9) {
				digits.set(item.value, String(next))
			}
			next += 1
		}
	}
	return digits
}

/**
 * The choice a typed digit picks: a single digit typed into an empty search. Anything else, or a
 * digit no choice has, is a search like any other.
 */
export const digitPick = (
	items: ReadonlyArray<ChoicePickerItem>,
	none: string,
	previous: string,
	query: string,
): string | undefined => {
	if (previous !== "" || !/^[0-9]$/u.test(query)) {
		return undefined
	}
	for (const [value, digit] of choiceDigits(items, none)) {
		if (digit === query) {
			return value
		}
	}
	return undefined
}
