import { Schema } from "effect"
import type { PageKey, Press } from "./PageKeys.ts"

// The keys a person changed. A shortcut that can be changed has an id in the table it is declared in
// ("issue.status"), and a person's changes are kept as what differs from the tables: the id, and the
// key it has for them. Everything that answers a shortcut or shows one is given the changes (a kit
// piece as its `ownKeys` prop) and goes through here:
//
//   subscriptions: ($) => [pageKeys(ownPresses($.props.ownKeys, rows))]   a page's keys (PageKeys.ts)
//   keyFor(own, "issue.status", "s")                                      a key as a menu shows it
//   originalKey(own, rows, pressed)                                       a view that names its keys itself
//
// A key is written as the keys sheet writes it: "j", "shift+a", "mod+shift+u". With no changes every
// shortcut has the key its table gives it.

export const OwnKeys = /* @__PURE__ */ Schema.Record(Schema.String, Schema.String)
export type OwnKeys = typeof OwnKeys.Type

/** The prop a piece with keys takes them by. Never left out: a page says it has none with `undefined`. */
export const OwnKeysProp = /* @__PURE__ */ Schema.UndefinedOr(OwnKeys)

/** A key taken apart. */
export interface KeyParts {
	readonly mod: boolean
	readonly shift: boolean
	readonly key: string
}

export const keyParts = (written: string): KeyParts => {
	const mod = written.startsWith("mod+")
	const rest = mod ? written.slice(4) : written
	const shift = rest.startsWith("shift+")
	return { mod, shift, key: shift ? rest.slice(6) : rest }
}

/** The key that opens an app's Search. A list with rows picked takes the same one, for what to do with them. */
export const SEARCH_KEY = { id: "app.search", key: "k", mod: true, whileTyping: true } as const

const isLetter = (key: string) => key.length === 1 && key.toLowerCase() !== key.toUpperCase()

/**
 * A press as a key is written, or null for one that can't be a shortcut of a person's own: a
 * modifier alone, a named key (an arrow, Enter, Escape), Space, or one held with Alt, which types a
 * character on many keyboards.
 */
export const writtenKey = (press: {
	readonly key: string
	readonly ctrl: boolean
	readonly meta: boolean
	readonly alt: boolean
	readonly shift: boolean
}): string | null => {
	if (press.key.length !== 1 || press.key === " " || press.alt) {
		return null
	}
	const mod = press.ctrl || press.meta
	// a symbol already says that Shift made it ("?"), so Shift is written with letters and with ⌘ alone
	const shift = press.shift && (mod || isLetter(press.key))
	return `${mod ? "mod+" : ""}${shift ? "shift+" : ""}${press.key.toLowerCase()}`
}

/** The key a shortcut has for this person: their own for its id, or the one its table gives. */
export const keyFor = (
	own: OwnKeys | undefined,
	id: string | undefined,
	original: string,
): string => (id === undefined ? undefined : own?.[id]) ?? original

/** The presses a written key answers to: a letter in the case its modifiers type, and with Caps Lock on. */
const pressesOf = (written: string) => {
	const { mod, shift, key } = keyParts(written)
	const cases = !isLetter(key)
		? [key]
		: mod
			? [key, key.toUpperCase()]
			: [shift ? key.toUpperCase() : key]
	return cases.map((each) => ({
		key: each,
		...(mod ? { mod, shift } : {}),
		...(shift ? { shift } : {}),
	}))
}

/** A shortcut as a page binds it, and its id when a person can change it. */
export type OwnPageKey<M> = Press<M> & { readonly id?: string | undefined }

/** Whether a press of `later` always reaches `earlier` first. */
const covers = <M>(earlier: Press<M>, later: Press<M>) =>
	earlier.key !== undefined &&
	earlier.key === later.key &&
	(earlier.mod ?? false) === (later.mod ?? false) &&
	(earlier.shift === undefined || earlier.shift === later.shift)

/**
 * A page's shortcuts as this person presses them: a changed one answers to its new key, and its old
 * key to nothing. A row whose key a person's own row above it already answers is left out.
 */
export function ownPresses<Row extends OwnPageKey<unknown>>(
	own: OwnKeys | undefined,
	rows: ReadonlyArray<Row>,
): ReadonlyArray<PageKey<Row["message"]>>
export function ownPresses(
	own: OwnKeys | undefined,
	rows: ReadonlyArray<OwnPageKey<unknown>>,
): ReadonlyArray<PageKey<unknown>> {
	const theirs: Array<PageKey<unknown>> = []
	const others: Array<PageKey<unknown>> = []
	for (const { id, ...row } of rows) {
		const written = id === undefined ? undefined : own?.[id]
		if (written === undefined) {
			others.push(row)
		} else {
			const { key: _key, keys: _keys, mod: _mod, shift: _shift, ...rest } = row
			theirs.push(...pressesOf(written).map((press) => ({ ...rest, ...press })))
		}
	}
	if (theirs.length === 0) {
		return others
	}
	const kept: Array<PageKey<unknown>> = []
	for (const row of [...theirs, ...others]) {
		if (!kept.some((earlier) => covers(earlier, row))) {
			kept.push(row)
		}
	}
	return kept
}

/**
 * The key of a view's own table that a press stands for: the original of the shortcut that has this
 * key now, or null when the key is one this person moved away from. A view that decides by its keys'
 * names (a list's j, k and x) asks this first and goes on by the originals. A letter keeps its case.
 */
export const originalKey = (
	own: OwnKeys | undefined,
	rows: ReadonlyArray<{ readonly id?: string | undefined; readonly key: string }>,
	pressed: string,
): string | null => {
	const plain = pressed.length === 1 ? pressed.toLowerCase() : pressed
	const now = rows.find((row) => keyFor(own, row.id, row.key) === plain)
	if (now === undefined) {
		return rows.some((row) => row.key === plain) ? null : pressed
	}
	return pressed === plain ? now.key : now.key.toUpperCase()
}
