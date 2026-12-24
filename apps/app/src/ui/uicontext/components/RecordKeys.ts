import type { Html } from "effect/ui/html"
import { Subscription } from "effect/ui"
import type { View } from "effect/ui"
import * as stylex from "@stylexjs/stylex"
import { Stream } from "effect"
import type { FieldShortcut, Item, Property } from "./domain/Record.ts"
import { Kbd } from "./Kbd.ts"
import { sx } from "./Sx.ts"
import type { Style } from "./Sx.ts"
import { showToast } from "./Toast.ts"
import type { ToastInput } from "./Toast.ts"
import { color, font, space } from "./tokens.stylex.ts"
import type { Edit } from "./Property.ts"
import { refusals } from "./Property.ts"
import type { Outcome } from "./domain/Outcome.ts"
import { recordName } from "./domain/RecordQuery.ts"

// The keys List, Board and Data Grid share, so triage feels the same in every layout: j and k move
// like the arrows, x selects, Space peeks at the focused record, Enter opens it, and single keys
// the app configures (s for Status, p for Priority, a for Assignee) open that field's picker on
// the focused record, or on every selected one. Arrows, Home, End and Escape stay each layout's
// own, since a grid moves in two dimensions and a list in one.
//
// Edits are optimistic: a view shows the new value at once and keeps its request id. When the app
// refuses, the old value comes back and the view posts a Toast saying why, through the nearest
// ToastProvider (none above it: no toast, the inline marks still show).

/** What a key asks a record view to do, before the view knows what's focused. */
export type CollectionIntent =
	| { readonly _tag: "Move"; readonly by: 1 | -1; readonly extend: boolean }
	| { readonly _tag: "Select" }
	| { readonly _tag: "Peek" }
	| { readonly _tag: "Shortcut"; readonly field: string }

/** The letters every record view shares, each with the id a person changes it by (OwnKeys.ts). */
export const LIST_KEYS = [
	{ id: "move.next", key: "j" },
	{ id: "move.previous", key: "k" },
	{ id: "list.select", key: "x" },
] as const

export interface KeyPress {
	readonly key: string
	readonly shift: boolean
	readonly alt: boolean
	readonly mod: boolean
}

/**
 * The shared meaning of a key, or null when it's the layout's own (arrows, Enter, Escape) or not
 * a collection key. Modified keys never match a letter, so Mod+X still cuts and Mod+K still
 * reaches a command menu.
 */
export const collectionIntent = (
	press: KeyPress,
	shortcuts: ReadonlyArray<FieldShortcut> = [],
): CollectionIntent | null => {
	if (press.mod || press.alt) {
		return null
	}
	const key = press.key.length === 1 ? press.key.toLowerCase() : press.key
	if (key === "j") {
		return { _tag: "Move", by: 1, extend: press.shift }
	}
	if (key === "k") {
		return { _tag: "Move", by: -1, extend: press.shift }
	}
	if (press.shift) {
		return null
	}
	if (key === "x") {
		return { _tag: "Select" }
	}
	if (key === " ") {
		return { _tag: "Peek" }
	}
	const shortcut = shortcuts.find((s) => s.key.toLowerCase() === key)
	return shortcut === undefined ? null : { _tag: "Shortcut", field: shortcut.field }
}

/**
 * Whether a press is someone else's and a record view must leave it alone: a letter held with
 * Ctrl or ⌘ that the view does not itself name (`own`, lower case).
 *
 * A view's keydown handler takes the keys it answers and stops them there, so the page's own
 * shortcuts never hear them. Taken by letter alone, ⌘K (search, "anywhere") did nothing while a
 * row or a cell had focus, since K is also "previous"; and the browser's own (⌘R, ⌘P, ⌘F) were
 * stopped too. Keys that are not letters (arrows, Home, Enter) are not this function's to judge.
 */
export const someoneElses = (
	press: { readonly key: string; readonly ctrl: boolean; readonly meta: boolean },
	own: ReadonlySet<string>,
): boolean =>
	(press.ctrl || press.meta) && press.key.length === 1 && !own.has(press.key.toLowerCase())

/** Every key a record view's keydown handler should take for the shared keymap. */
export const collectionKeys = (shortcuts: ReadonlyArray<FieldShortcut> = []): ReadonlySet<string> =>
	new Set([
		"j",
		"k",
		"J",
		"K",
		"x",
		" ",
		...shortcuts.flatMap((s) => [s.key.toLowerCase(), s.key.toUpperCase()]),
	])

/** The shortcuts that name a field a person can change here, so a key never opens a dead picker. */
export const usableShortcuts = (
	shortcuts: ReadonlyArray<FieldShortcut> | undefined,
	fields: ReadonlyArray<Property>,
): ReadonlyArray<FieldShortcut> =>
	(shortcuts ?? []).filter(
		(s) => s.key.length === 1 && fields.some((f) => f.key === s.field && f.readOnly === undefined),
	)

/** The records a shortcut applies to: the selection when the focused record is in it, else the focused one. */
export const shortcutTargets = (
	focused: string,
	selected: ReadonlyArray<string>,
): ReadonlyArray<string> => (selected.includes(focused) ? selected : [focused])

/**
 * Whether a click on a row's title extends the selection to the row: Shift, in a list whose rows
 * can be selected. The title's link and the cell round it both take it; any other click opens the
 * row or focuses the cell.
 */
export const extendsSelection = (
	click: { readonly shift: boolean },
	selectable: boolean,
): boolean => click.shift && selectable

// --- refusals as toasts ------------------------------------------------------------------------------

export { recordName }

/** Where a refused edit's value is now: the old one is back, or the words are still in the cell's editor. */
export type Left = "OldBack" | "InEditor"

const LEFT: Record<Left, string> = {
	OldBack: "The old value is back.",
	InEditor: "Your words are still in the cell, not saved: press Enter to send them again.",
}

/** No refused edit's words are in an editor: every refusal puts the old value back. */
export const NONE_IN_EDITOR: ReadonlySet<string> = new Set()

/** The toast for one refused edit. Its id is the request, so it's posted once however often it's asked. */
export const refusalToast = (
	request: string,
	item: Item | undefined,
	field: Property | undefined,
	reason: string,
	left: Left,
): ToastInput => ({
	id: `refused:${request}`,
	title: `Couldn't change ${field?.label ?? "the field"}`,
	description: `${recordName(item)}: ${reason} ${LEFT[left]}`,
	variant: "danger",
})

/** The refusals a view hasn't toasted yet, newest last. */
export const untoasted = (
	pending: ReadonlyArray<Edit>,
	outcomes: ReadonlyArray<Outcome> | undefined,
	toasted: ReadonlyArray<string>,
) => refusals(pending, outcomes).filter((r) => !toasted.includes(r.request))

/**
 * A subscription that reports refusals the view hasn't toasted, keyed on their requests so each set
 * is reported once. The view's update answers with `toastRefusals` and remembers the requests.
 */
export const RefusalToasts = <M>(
	refused: ReadonlyArray<{ readonly request: string }>,
	toMessage: (requests: ReadonlyArray<string>) => M,
) =>
	refused.length > 0 &&
	Subscription.make("refusal-toasts", refused.map((r) => r.request).join(" "), () =>
		Stream.make(toMessage(refused.map((r) => r.request))),
	)

/** The toast messages for refused requests, ready for `$.send(ToastProvider, …)`. */
export const refusalToasts = (
	requests: ReadonlyArray<string>,
	pending: ReadonlyArray<Edit>,
	items: ReadonlyArray<Item>,
	fields: ReadonlyArray<Property>,
	outcomes: ReadonlyArray<Outcome> | undefined,
	/** the requests whose words went back in their cell's editor */
	inEditor: ReadonlySet<string>,
) =>
	refusals(pending, outcomes)
		.filter((r) => requests.includes(r.request))
		.map((r) =>
			showToast(
				refusalToast(
					r.request,
					items.find((i) => i.id === r.item),
					fields.find((f) => f.key === r.key),
					r.message,
					inEditor.has(r.request) ? "InEditor" : "OldBack",
				),
			),
		)

// --- the keymap, as docs show it -----------------------------------------------------------------------

export interface KeymapEntry {
	readonly keys: ReadonlyArray<string>
	readonly does: string
	/** the shortcut the first of its keys is, when a person can change it (OwnKeys.ts) */
	readonly id?: string | undefined
	/** the shortcuts its keys are, in order, each held with Shift: they change with those */
	readonly shifts?: ReadonlyArray<string>
}

/** The shared keymap, for a view's docs or a help panel. */
export const collectionKeymap = (
	shortcuts: ReadonlyArray<FieldShortcut & { readonly label?: string }> = [],
	/** what the rows are, as the keymap names them: "issue" and "issues" */
	noun: { readonly one: string; readonly other: string } = { one: "record", other: "records" },
): ReadonlyArray<KeymapEntry> => [
	{ id: "move.next", keys: ["j", "↓"], does: `Next ${noun.one}` },
	{ id: "move.previous", keys: ["k", "↑"], does: `Previous ${noun.one}` },
	{
		keys: ["shift+j", "shift+k"],
		does: "Extend the selection",
		shifts: ["move.next", "move.previous"],
	},
	{ id: "list.select", keys: ["x"], does: "Select or unselect" },
	{ keys: ["space"], does: `Peek at the ${noun.one}; Escape closes it` },
	{ keys: ["enter"], does: `Open the ${noun.one}` },
	...shortcuts.map((s) => ({
		id: s.id,
		keys: [s.key],
		does: `Change ${s.label ?? s.field} on the focused or selected ${noun.other}`,
	})),
	{ keys: ["escape"], does: "Clear the selection" },
]

/** The Data Grid's own keys, beside the shared ones. */
export const gridKeymap: ReadonlyArray<{
	readonly keys: ReadonlyArray<string>
	readonly does: string
}> = [
	{
		keys: ["enter", "f2"],
		does: "Edit the cell, or type to replace it; Escape cancels and Tab saves and moves",
	},
	{ keys: ["shift+↓", "shift+→"], does: "Stretch a range of cells; Shift+click or drag does too" },
	{
		keys: ["mod+c", "mod+v"],
		does: "Copy or paste cells as tab-separated text; one value pasted fills the range",
	},
	{ keys: ["mod+d"], does: "Fill down from the range's top row, or from the row above" },
	{ keys: ["delete"], does: "Clear the cell or the range" },
	{ keys: ["mod+z", "mod+shift+z"], does: "Undo or redo your last change" },
	{ keys: ["alt+shift+→"], does: "Move a column, on its header" },
]

const styles = stylex.create({
	keymap: {
		// a touch-only screen has no keys to press, so the legend would be noise there
		display: { default: "grid", "@media (hover: none) and (pointer: coarse)": "none" },
		// the keys' column is wide enough for the usual keys; it is sized to this legend's own rows
		gridTemplateColumns: "minmax(7rem, max-content) 1fr",
		alignItems: "center",
		columnGap: space.lg,
		rowGap: space.sm,
		margin: 0,
		fontSize: font.sm,
		color: color.muted,
	},
	keys: { display: "flex", alignItems: "center", gap: space.xs, margin: 0 },
	or: { color: color.faint, fontSize: font.xs },
	does: { margin: 0, color: color.fg },
})

/**
 * A keymap as a two-column list: keys, then what they do. A sheet of several legends passes a style
 * that takes its columns from the sheet's grid, so every legend's keys share one column.
 */
export const KeymapLegend = <M>(
	h: Html.H<M>,
	entries: ReadonlyArray<KeymapEntry>,
	label = "Keyboard shortcuts",
	style?: Style,
	/** draws an entry's keys itself, for a sheet where they can be changed; null leaves them as they are */
	drawKeys?: (entry: KeymapEntry) => View.Input<M, unknown> | null,
) =>
	h.dl.attrs({ "aria-label": label, ...sx(styles.keymap, style) }).children(
		...entries.flatMap((entry) => [
			h.dt
				.key(`k:${entry.does}`)
				.attrs(sx(styles.keys))
				.children(
					drawKeys?.(entry) ??
						entry.keys.flatMap((keys, i) => [
							i > 0 &&
								h.span
									.key(`or${i}`)
									.attrs({ "aria-hidden": "true", ...sx(styles.or) })
									.children("/"),
							Kbd(h, keys),
						]),
				),
			h.dd.key(`d:${entry.does}`).attrs(sx(styles.does)).children(entry.does),
		]),
	)
