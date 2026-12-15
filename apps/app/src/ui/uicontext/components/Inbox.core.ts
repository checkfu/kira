import type { MenuEntry } from "./Menu.core.ts"
import { Component, UiSchema } from "effect/ui"
import { Schema } from "effect"
import { Actor } from "./domain/Actor.ts"
import { Glyph } from "./domain/Glyph.ts"
import { localeSource } from "./locale/key.ts"
import { themeSource } from "./theme/key.ts"

// The inbox's core: which rows each view shows, and what each key, click or agent action asks the
// app for. It runs on any host. The browser draws it as a list of links (./Inbox.ts), the terminal as
// an issue list (../tui/Inbox.ts) and native as pressable rows (../native/Inbox.ts); each host maps
// its own gestures onto these messages and moves focus its own way.

export const InboxAction = /* @__PURE__ */ Schema.Struct({
	id: Schema.String,
	label: Schema.String,
	/** the main answer is accent; a refusal or a delete is danger */
	tone: Schema.optional(Schema.Literals(["neutral", "accent", "danger"])),
	/** an agent taking it asks the person first; true unless it changes nothing */
	consequential: Schema.optional(Schema.Boolean),
})
export type InboxAction = typeof InboxAction.Type

export const InboxItem = /* @__PURE__ */ Schema.Struct({
	id: Schema.String,
	/** the object: "Export to CSV drops the last row" */
	title: Schema.String,
	/** what happened: "Ada mentioned you", "Scout needs a decision" */
	summary: Schema.String,
	/** a few sentences more, where a host has room to show the highlighted row in full */
	detail: Schema.optional(Schema.String),
	/** "ENG-12" */
	prefix: Schema.optional(Schema.String),
	/** who did it, shown before the row */
	actor: Schema.optional(Actor),
	/** the object's status or kind, before the title */
	glyph: Schema.optional(Glyph),
	/** a real link to the object */
	href: Schema.String,
	at: Schema.String,
	read: Schema.Boolean,
	/** an ISO timestamp: hidden from All until then */
	snoozedUntil: Schema.optional(Schema.String),
	/** waiting on the person: an approval, a question, a paused agent */
	needsYou: Schema.optional(Schema.Boolean),
	/** why it no longer needs anything: "Completed since", "Answered by Ben" */
	closed: Schema.optional(Schema.String),
	/** it leaves only when what it asks is answered: no read, done or snooze on it */
	fixed: Schema.optional(Schema.Boolean),
	/** answers on the row while it's open: Allow, Deny */
	actions: Schema.optional(Schema.Array(InboxAction)),
})
export type InboxItem = typeof InboxItem.Type

export const SnoozeChoice = /* @__PURE__ */ Schema.Struct({
	label: Schema.String,
	until: Schema.String,
})
export type SnoozeChoice = typeof SnoozeChoice.Type

export const InboxView = /* @__PURE__ */ Schema.Literals(["all", "unread", "snoozed"])
export type InboxView = typeof InboxView.Type

/** how rows line up: `newest` first (as `items` come) or `oldest` first */
export const InboxOrder = /* @__PURE__ */ Schema.Literals(["newest", "oldest"])
export type InboxOrder = typeof InboxOrder.Type

export const InboxProps = /* @__PURE__ */ Schema.Struct({
	/** the list's accessible name: "Inbox" */
	label: Schema.String,
	/**
	 * the page's main list: j, k, ↓ and ↑ pressed outside it, where the page keys' rule lets a
	 * single key through, bring focus into it at its current row
	 */
	pageKeys: Schema.optional(Schema.Boolean),
	/** the id agents see this inbox by; `inbox:<label>` when left out */
	agentId: Schema.optional(Schema.String),
	/** what's waiting, newest first: approvals, questions, reviews and mentions */
	items: Schema.Array(InboxItem),
	/** the open item, highlighted */
	current: Schema.optional(Schema.NullOr(Schema.String)),
	/** when a row can be snoozed until: "Tomorrow" with its ISO time; no Snooze without them */
	snoozeChoices: Schema.optional(Schema.Array(SnoozeChoice)),
	/** now, as an ISO timestamp, for relative times ("20 min ago") and snoozing; without it, rows show the date and time */
	now: Schema.optional(Schema.String),
	/** shows placeholder rows */
	loading: Schema.optional(Schema.Boolean),
	/**
	 * which row controls the app handles; both by default. A list whose rows have no read state you can
	 * set (read: false) or no done (done: false) shows no such control, key or agent action.
	 */
	tools: Schema.optional(
		Schema.Struct({ read: Schema.optional(Schema.Boolean), done: Schema.optional(Schema.Boolean) }),
	),
	/** how much of each row's summary shows: `one-line` (the default) or `two-lines`, for summaries that are messages */
	preview: Schema.optional(Schema.Literals(["one-line", "two-lines"])),
	/** how tightly rows sit: `comfortable` (the default) or `compact`, with shorter rows */
	density: Schema.optional(Schema.Literals(["comfortable", "compact"])),
	/**
	 * where the list stands: the whole page (the default), or "side", a column beside the open row's
	 * page. There a heading row holds the list's name and its controls as small icon buttons, `trailing`
	 * after them, and a row says its title on one line and what happened, with the time, on the next.
	 */
	placement: Schema.optional(Schema.Literals(["page", "side"])),
	/** the heading row's words in a "side" list; the label by default */
	heading: Schema.optional(Schema.String),
	/** shows a Display menu: oldest first, and unread rows on top */
	arrange: Schema.optional(Schema.Boolean),
	/** what an empty inbox says: "You're all caught up" */
	empty: Schema.optional(Schema.String),
	/**
	 * the last change the person can take back, said in a bar under the list with Undo (and z):
	 * `{ id, text: "Marked done: ENG-12" }`. The app clears it after a while or on the next change.
	 */
	undo: Schema.optional(Schema.NullOr(Schema.Struct({ id: Schema.String, text: Schema.String }))),
	/** formats times; the reader's own when left out */
	locale: Schema.optional(Schema.String),
	/** the time zone times are shown in; the reader's when left out */
	timeZone: Schema.optional(Schema.String),
})
export type InboxProps = typeof InboxProps.Type

export const InboxModel = /* @__PURE__ */ Schema.Struct({
	view: InboxView,
	focus: Schema.NullOr(Schema.String),
	snoozing: Schema.NullOr(Schema.String),
	order: Schema.optional(InboxOrder),
	unreadFirst: Schema.optional(Schema.Boolean),
})
export type InboxModel = typeof InboxModel.Type

/** What every host sends. A host adds its own, such as the browser's focus results. */
export const InboxMessageFields = {
	PickedView: { view: InboxView },
	PickedOrder: { order: InboxOrder },
	ToggledUnreadFirst: { on: Schema.Boolean },
	FocusedItem: { item: Schema.String },
	PressedKey: { key: Schema.String },
	ClickedOpen: { item: Schema.String },
	ClickedRead: { item: Schema.String, read: Schema.Boolean },
	ClickedDone: { item: Schema.String },
	ClickedSnooze: { item: Schema.String, until: Schema.String },
	ClickedUnsnooze: { item: Schema.String },
	ClickedMarkAllRead: {},
	ClickedItemAction: { item: Schema.String, action: Schema.String },
	ClickedUndo: {},
} as const

export const InboxCoreMessage = /* @__PURE__ */ UiSchema.TaggedEnum(InboxMessageFields)
export type InboxCoreMessage = typeof InboxCoreMessage.Type

export const InboxEvents = /* @__PURE__ */ UiSchema.TaggedEnum({
	/** the person opened it (by keyboard; a click follows the row's link) */
	RequestedOpen: { item: Schema.String },
	/**
	 * moved to by a key while another row is open beside the list (`current`): open it in that one's
	 * place. Nothing clicked its link, so the host follows it (or, for a row that opens elsewhere, leaves
	 * the open one be).
	 */
	RequestedFollow: { item: Schema.String },
	/** the person marked rows read, or unread */
	RequestedRead: { items: Schema.Array(Schema.String), read: Schema.Boolean },
	/**
	 * done: out of the inbox. `onward` is where to go from it when it is the open one: the rows below it,
	 * then the ones above, which the person went past; in each, those that still need something first
	 */
	RequestedDone: { item: Schema.String, onward: Schema.Array(Schema.String) },
	/** until: an ISO timestamp, or null to wake it now */
	RequestedSnooze: { item: Schema.String, until: Schema.NullOr(Schema.String) },
	/** one of a row's answers */
	RequestedAction: { item: Schema.String, action: Schema.String },
	/** take back the change `undo` names, by its id */
	RequestedUndo: { id: Schema.String },
})
export type InboxEvents = typeof InboxEvents.Type

export const snoozed = (item: InboxItem, now: string | undefined) =>
	item.snoozedUntil !== undefined && (now === undefined || item.snoozedUntil > now)

/**
 * The rows a view shows: snoozed ones only under Snoozed, until they wake. Unread keeps the open row
 * (`current`) though opening it read it: its page stands beside the list, and the list says which.
 */
export const inboxRows = (
	items: ReadonlyArray<InboxItem>,
	view: InboxView,
	now: string | undefined,
	current: string | null = null,
) =>
	items.filter((i) =>
		view === "snoozed"
			? snoozed(i, now)
			: !snoozed(i, now) && (view === "all" || !i.read || i.id === current),
	)

/** Whether a row still asks something of its person: an answer, or to be read. */
const needsThem = (item: InboxItem) => item.needsYou === true || !item.read

/** The rows to go on to from one that leaves, best first: see `RequestedDone`. */
export const onwardFrom = (rows: ReadonlyArray<InboxItem>, id: string): ReadonlyArray<string> => {
	const at = rows.findIndex((row) => row.id === id)
	return [rows.slice(at + 1), rows.slice(0, Math.max(0, at))]
		.flatMap((half) => [...half.filter(needsThem), ...half.filter((row) => !needsThem(row))])
		.map((row) => row.id)
}

/** Rows in the order the person picked: oldest first reverses them; unread first keeps each half's order. */
export const arrangeRows = (
	rows: ReadonlyArray<InboxItem>,
	arrange: { readonly order?: InboxOrder | undefined; readonly unreadFirst?: boolean | undefined },
): ReadonlyArray<InboxItem> => {
	const ordered = arrange.order === "oldest" ? [...rows].reverse() : rows
	return arrange.unreadFirst === true
		? [...ordered.filter((r) => !r.read), ...ordered.filter((r) => r.read)]
		: ordered
}

/** The Display menu's entries, in the words the host passes. */
export const displayEntries = (
	model: InboxModel,
	words: {
		readonly ordering: string
		readonly newest: string
		readonly oldest: string
		readonly unreadFirst: string
	},
): ReadonlyArray<MenuEntry> => [
	{
		_tag: "Radio",
		group: "order",
		label: words.ordering,
		value: model.order ?? "newest",
		options: [
			{ value: "newest", label: words.newest },
			{ value: "oldest", label: words.oldest },
		],
	},
	{ _tag: "Separator" },
	{
		_tag: "Checkbox",
		value: "unread-first",
		label: words.unreadFirst,
		checked: model.unreadFirst === true,
	},
]

/** The rows the list shows now: its view, in its order. */
export const shownRows = (props: InboxProps, model: InboxModel) =>
	arrangeRows(inboxRows(props.items, model.view, props.now, props.current ?? null), model)

/** A row's answer, while the row is open. */
export const actionOf = (props: InboxProps, item: string, action: string) => {
	const found = props.items.find((i) => i.id === item)
	return found === undefined || found.closed !== undefined
		? undefined
		: found.actions?.find((a) => a.id === action)
}

export const canRead = (props: InboxProps) => props.tools?.read !== false
export const canDone = (props: InboxProps) => props.tools?.done !== false

/** A row as one sentence, for agents and screen readers. */
export const itemText = (i: InboxItem) =>
	`${i.summary}: ${i.prefix === undefined ? "" : `${i.prefix} `}${i.title}`

/** The row the view highlights: the focused one while it's listed, else the first. */
export const focusedRow = (rows: ReadonlyArray<InboxItem>, focus: string | null) =>
	rows.some((r) => r.id === focus) ? focus : (rows[0]?.id ?? null)

/** The keys that move between rows; a host moves its own focus after them. */
export const MOVE_KEYS: ReadonlySet<string> = new Set([
	"ArrowDown",
	"ArrowUp",
	"Home",
	"End",
	"j",
	"k",
])

/** Where a move key goes from the row at `at` among `rows`; undefined past either end, or for another key. */
export const movedTo = (
	rows: ReadonlyArray<InboxItem>,
	at: number,
	key: string,
): string | undefined => {
	switch (key) {
		case "ArrowDown":
		case "j":
			return rows[at + 1]?.id
		case "ArrowUp":
		case "k":
			return at <= 0 ? undefined : rows[at - 1]?.id
		case "Home":
			return rows[0]?.id
		case "End":
			return rows.at(-1)?.id
		default:
			return undefined
	}
}

/**
 * Moving to a row by a key: the cursor goes there, and while another row is open beside the list
 * (`current`) the row moved to opens in its place, so the keys walk the rows as the reader reads.
 */
export const walksTo = (props: InboxProps, item: string): "move" | "follow" =>
	props.current === undefined || props.current === null || props.current === item
		? "move"
		: "follow"

/**
 * Every key the list answers, once: the names it listens for (`on`), how a sheet of keys shows them
 * (`keys`), what each does, and the tool a host must have turned on for it (`needs`). The list's
 * own set of keys is read from here, so a sheet that lists these rows cannot name a key it lacks.
 */
export const INBOX_KEYMAP: ReadonlyArray<{
	readonly on: ReadonlyArray<string>
	readonly keys: ReadonlyArray<string>
	readonly does: string
	readonly needs?: "done" | "read" | "snooze" | "undo"
}> = [
	// with one open beside the list, the one moved to opens in its place (`walksTo`)
	{ on: ["j", "ArrowDown"], keys: ["j", "↓"], does: "Next notice; with one open, open it" },
	{ on: ["k", "ArrowUp"], keys: ["k", "↑"], does: "Previous notice; with one open, open it" },
	{ on: ["Home", "End"], keys: ["Home", "End"], does: "First or last notice" },
	// a row is a link: the browser's own Enter opens it
	{ on: [], keys: ["enter"], does: "Open the notice" },
	{ on: ["e"], keys: ["e"], does: "Mark it done", needs: "done" },
	{ on: ["u"], keys: ["u"], does: "Mark it read, or unread", needs: "read" },
	{ on: ["s"], keys: ["s"], does: "Snooze it; on a snoozed one, wake it", needs: "snooze" },
	{ on: ["z"], keys: ["z"], does: "Undo what you last did here", needs: "undo" },
]

/**
 * The tools a host's setup turns on, as `INBOX_KEYMAP` names them: done and read unless turned off,
 * snooze when there are choices to snooze until, undo when the host hands one over at all.
 */
export const toolsOf = (
	setup: Pick<InboxProps, "tools" | "snoozeChoices"> & { readonly undoes?: boolean },
): ReadonlySet<"done" | "read" | "snooze" | "undo"> =>
	new Set([
		...(setup.tools?.done === false ? [] : (["done"] as const)),
		...(setup.tools?.read === false ? [] : (["read"] as const)),
		...((setup.snoozeChoices ?? []).length === 0 ? [] : (["snooze"] as const)),
		...(setup.undoes === true ? (["undo"] as const) : []),
	])

/** Every key the list answers, by name. */
export const INBOX_KEYS: ReadonlySet<string> = new Set(INBOX_KEYMAP.flatMap((entry) => entry.on))

const InboxDefinition = /* @__PURE__ */ Component.define({
	name: "Inbox",
	props: InboxProps,
	model: InboxModel,
	message: InboxCoreMessage,
	events: InboxEvents,
	// the browser's styles come from the cascade; native reads the theme its provider shares
	reads: { locale: localeSource, theme: themeSource },
	// `empty`: the browser's inbox places it; the terminal's and the native one's leave it out.
	// `trailing`: the caller's own tools (an AI menu, say) at the end of the native views row, where
	// a phone has no room for a row of their own; the browser draws it in a "side" list's heading
	slots: ["empty", "trailing"],
	restore: (model) => ({ ...model, snoozing: null }),
})

/**
 * The inbox with no view. Hosts finish it with their own (`Html.component(InboxLogic)`,
 * `OpenTui.component(InboxLogic)`, `Native.component(InboxLogic)`), and a `Story` tests every rule
 * here with no host at all.
 */
export const InboxLogic = InboxDefinition.logic({
	init: () => ({ view: "all", focus: null, snoozing: null }),
	update: ($, message) => {
		const props = $.props
		const model = $.model
		const rows = shownRows(props, model)
		const has = (id: string) => props.items.some((i) => i.id === id)
		/** a row its person may mark, put off or be done with */
		const free = (id: string) => props.items.some((i) => i.id === id && i.fixed !== true)
		// a row leaving the view (done, snoozed) hands focus to its neighbour, or to none, so the
		// person keeps going from the keyboard
		const moveOn = (id: string) => {
			const at = rows.findIndex((r) => r.id === id)
			const next = rows[at + 1] ?? rows[at - 1]
			return next === undefined || at === -1
				? $.evolve({ focus: null, snoozing: null })
				: $.evolve({ focus: next.id, snoozing: null })
		}
		/** done with a row: out of the inbox, focus on the row the host goes on to when it was open */
		const done = (id: string) => {
			const onward = onwardFrom(rows, id)
			return (
				props.current === id ? $.evolve({ focus: onward[0] ?? null, snoozing: null }) : moveOn(id)
			).emit(InboxEvents.RequestedDone({ item: id, onward }))
		}
		return InboxCoreMessage.match(message, {
			PickedView: ({ view }) => $.evolve({ view, focus: null }),
			PickedOrder: ({ order }) => $.evolve({ order }),
			ToggledUnreadFirst: ({ on }) => $.evolve({ unreadFirst: on }),
			FocusedItem: ({ item }) => (model.focus === item ? $.model : $.evolve({ focus: item })),
			PressedKey: ({ key }) => {
				// undo works on an empty list too: the last row done is the one to bring back
				if (key === "z") {
					return props.undo === undefined || props.undo === null
						? $.model
						: $.emit(InboxEvents.RequestedUndo({ id: props.undo.id }))
				}
				const at = Math.max(
					0,
					rows.findIndex((r) => r.id === model.focus),
				)
				const row = rows[at]
				if (row === undefined) {
					return $.model
				}
				if (MOVE_KEYS.has(key)) {
					const to = movedTo(rows, at, key)
					return to === undefined
						? $.model
						: walksTo(props, to) === "follow"
							? $.evolve({ focus: to }).emit(InboxEvents.RequestedFollow({ item: to }))
							: $.evolve({ focus: to })
				}
				// a row that only its answer takes away opens, and nothing else
				if (row.fixed === true && key !== "Enter") {
					return $.model
				}
				switch (key) {
					case "Enter":
						return $.evolve({ focus: row.id }).emit(InboxEvents.RequestedOpen({ item: row.id }))
					case "e":
						return canDone(props) ? done(row.id) : $.model
					case "u":
						return !canRead(props)
							? $.model
							: $.emit(InboxEvents.RequestedRead({ items: [row.id], read: !row.read }))
					case "s":
						// on a snoozed row the key wakes it, as its Wake button does
						if (snoozed(row, props.now)) {
							return moveOn(row.id).emit(InboxEvents.RequestedSnooze({ item: row.id, until: null }))
						}
						// the choices open; the host lets the person pick one
						return (props.snoozeChoices ?? []).length === 0
							? $.model
							: $.evolve({ snoozing: row.id, focus: row.id })
					default:
						return $.model
				}
			},
			ClickedOpen: ({ item }) =>
				has(item) ? $.evolve({ focus: item }).emit(InboxEvents.RequestedOpen({ item })) : $.model,
			ClickedRead: ({ item, read }) =>
				free(item) && canRead(props)
					? $.emit(InboxEvents.RequestedRead({ items: [item], read }))
					: $.model,
			ClickedDone: ({ item }) => (free(item) && canDone(props) ? done(item) : $.model),
			ClickedItemAction: ({ item, action }) =>
				actionOf(props, item, action) === undefined
					? $.model
					: $.emit(InboxEvents.RequestedAction({ item, action })),
			ClickedSnooze: ({ item, until }) =>
				free(item) && (props.snoozeChoices ?? []).some((c) => c.until === until)
					? moveOn(item).emit(InboxEvents.RequestedSnooze({ item, until }))
					: $.model,
			ClickedUnsnooze: ({ item }) =>
				has(item) ? moveOn(item).emit(InboxEvents.RequestedSnooze({ item, until: null })) : $.model,
			ClickedUndo: () =>
				props.undo === undefined || props.undo === null
					? $.model
					: $.emit(InboxEvents.RequestedUndo({ id: props.undo.id })),
			ClickedMarkAllRead: () => {
				const unread = inboxRows(props.items, "all", props.now)
					.filter((i) => !i.read && i.fixed !== true)
					.map((i) => i.id)
				return unread.length === 0 || !canRead(props)
					? $.model
					: $.emit(InboxEvents.RequestedRead({ items: unread, read: true }))
			},
		})
	},
})
