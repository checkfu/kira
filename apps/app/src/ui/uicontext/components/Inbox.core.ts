import { Schema } from "effect"
import { OwnKeysProp } from "./OwnKeys.ts"
import { Component, UiSchema } from "effect/ui"
import { Actor } from "./domain/Actor.ts"
import { Glyph } from "./domain/Glyph.ts"
import { localeSource } from "./Locale.ts"
import { themeSource } from "./theme/key.ts"

// The inbox's core: what each key, click or agent action asks the app for. It runs on any host.
// The browser draws it as a list of links (./Inbox.ts). One list of everything that waits: rows
// come as the app gives them (oldest first), and a row whose matter is a question (fixed) is
// answered where it is asked, so it has no Done — pressing e on it says so.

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
	/** waiting on the person: an approval, a question, a paused agent */
	needsYou: Schema.optional(Schema.Boolean),
	/** why it no longer needs anything: "Completed since", "Answered by Ben" */
	closed: Schema.optional(Schema.String),
	/** it leaves only when what it asks is answered: no Done on it */
	fixed: Schema.optional(Schema.Boolean),
	/** answers on the row while it's open: Allow, Deny */
	actions: Schema.optional(Schema.Array(InboxAction)),
})
export type InboxItem = typeof InboxItem.Type

export const InboxProps = /* @__PURE__ */ Schema.Struct({
	/** the keys the person changed, by the shortcuts' ids (OwnKeys.ts) */
	ownKeys: OwnKeysProp,
	/** the list's accessible name: "Inbox" */
	label: Schema.String,
	/**
	 * the page's main list: j, k, ↓ and ↑ pressed outside it, where the page keys' rule lets a
	 * single key through, bring focus into it at its current row
	 */
	pageKeys: Schema.optional(Schema.Boolean),
	/** the id agents see this inbox by; `inbox:<label>` when left out */
	agentId: Schema.optional(Schema.String),
	/** what's waiting, oldest first: approvals, questions, reviews and mentions */
	items: Schema.Array(InboxItem),
	/** the open item, highlighted */
	current: Schema.optional(Schema.NullOr(Schema.String)),
	/** now, as an ISO timestamp, for relative times ("20 min ago"); without it, rows show the date and time */
	now: Schema.optional(Schema.String),
	/** shows placeholder rows */
	loading: Schema.optional(Schema.Boolean),
	/** whether a row can be done with at all: false, and no row has a Done control, key or agent action */
	tools: Schema.optional(Schema.Struct({ done: Schema.optional(Schema.Boolean) })),
	/** how much of each row's summary shows: `one-line` (the default) or `two-lines`, for summaries that are messages */
	preview: Schema.optional(Schema.Literals(["one-line", "two-lines"])),
	/** how tightly rows sit: `comfortable` (the default) or `compact`, with shorter rows */
	density: Schema.optional(Schema.Literals(["comfortable", "compact"])),
	/**
	 * where the list stands: the whole page (the default), or "side", a column beside the open row's
	 * page. There a heading row holds the list's name, `slots.trailing` after it, and a row says its
	 * title on one line and what happened, with the time, on the next.
	 */
	placement: Schema.optional(Schema.Literals(["page", "side"])),
	/** the heading row's words in a "side" list; the label by default */
	heading: Schema.optional(Schema.String),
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
	focus: Schema.NullOr(Schema.String),
})
export type InboxModel = typeof InboxModel.Type

/** What every host sends. A host adds its own, such as the browser's focus results. */
export const InboxMessageFields = {
	FocusedItem: { item: Schema.String },
	PressedKey: { key: Schema.String },
	ClickedOpen: { item: Schema.String },
	ClickedDone: { item: Schema.String },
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
	/**
	 * done: out of the inbox. `onward` is where to go from it when it is the open one: the rows below it,
	 * then the ones above, which the person went past; in each, those that still need something first
	 */
	RequestedDone: { item: Schema.String, onward: Schema.Array(Schema.String) },
	/** e, or Done, on a row that only its answer takes away: the host says so where it can */
	RequestedExplain: { item: Schema.String },
	/** one of a row's answers */
	RequestedAction: { item: Schema.String, action: Schema.String },
	/** take back the change `undo` names, by its id */
	RequestedUndo: { id: Schema.String },
})
export type InboxEvents = typeof InboxEvents.Type

/** The rows the list shows: what it was given, as it was given. */
export const inboxRows = (items: ReadonlyArray<InboxItem>): ReadonlyArray<InboxItem> => items

/** The rows to go on to from one that leaves: the ones after it, then the ones before it. */
export const onwardFrom = (rows: ReadonlyArray<InboxItem>, id: string): ReadonlyArray<string> => {
	const at = rows.findIndex((row) => row.id === id)
	return [rows.slice(at + 1), rows.slice(0, Math.max(0, at))].flatMap((half) =>
		half.map((row) => row.id),
	)
}

/** The rows the list shows now. */
export const shownRows = (props: InboxProps) => inboxRows(props.items)

/** A row's answer, while the row is open. */
export const actionOf = (props: InboxProps, item: string, action: string) => {
	const found = props.items.find((i) => i.id === item)
	return found === undefined || found.closed !== undefined
		? undefined
		: found.actions?.find((a) => a.id === action)
}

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
	/** names its letter for a person who changes it (OwnKeys.ts) */
	readonly id?: string
	readonly on: ReadonlyArray<string>
	readonly keys: ReadonlyArray<string>
	readonly does: string
	readonly needs?: "done" | "undo"
}> = [
	// with one open beside the list, the one moved to opens in its place (`walksTo`)
	{
		id: "move.next",
		on: ["j", "ArrowDown"],
		keys: ["j", "↓"],
		does: "Next notice; with one open, open it",
	},
	{
		id: "move.previous",
		on: ["k", "ArrowUp"],
		keys: ["k", "↑"],
		does: "Previous notice; with one open, open it",
	},
	{ on: ["Home", "End"], keys: ["Home", "End"], does: "First or last notice" },
	// a row is a link: the browser's own Enter opens it
	{ on: [], keys: ["enter"], does: "Open the notice" },
	{
		id: "inbox.done",
		on: ["e"],
		keys: ["e"],
		does: "Done with it; on a question, it says so",
		needs: "done",
	},
	{ id: "inbox.undo", on: ["z"], keys: ["z"], does: "Undo what you last did here", needs: "undo" },
]

/**
 * The tools a host's setup turns on, as `INBOX_KEYMAP` names them: done unless turned off, and
 * undo when the host hands one over at all.
 */
export const toolsOf = (
	setup: Pick<InboxProps, "tools"> & { readonly undoes?: boolean },
): ReadonlySet<"done" | "undo"> =>
	new Set([
		...(setup.tools?.done === false ? [] : (["done"] as const)),
		...(setup.undoes === true ? (["undo"] as const) : []),
	])

/** The letters the list answers, each with its id. */
export const INBOX_LETTERS = INBOX_KEYMAP.flatMap(({ id, on: [key] }) =>
	id === undefined || key === undefined ? [] : [{ id, key }],
)

/** Every key the list answers, by name. */
export const INBOX_KEYS: ReadonlySet<string> = new Set(INBOX_KEYMAP.flatMap((entry) => entry.on))

const InboxDefinition = /* @__PURE__ */ Component.define({
	name: "Inbox",
	props: InboxProps,
	model: InboxModel,
	message: InboxCoreMessage,
	events: InboxEvents,
	reads: { locale: localeSource, theme: themeSource },
	// `empty`: the browser's inbox places it. `trailing`: the caller's own tools at the end of a
	// "side" list's heading, where a phone has no room for a row of their own
	slots: ["empty", "trailing"],
})

/**
 * The inbox with no host drawn. Hosts finish it with their own (`Html.component(InboxLogic)`), and
 * a `Story` tests every rule here with no host at all.
 */
export const InboxLogic = InboxDefinition.logic({
	init: () => ({ focus: null }),
	update: ($, message) => {
		const props = $.props
		const model = $.model
		const rows = shownRows(props)
		// a row leaving the list (done) hands focus to its neighbour, or to none, so the
		// person keeps going from the keyboard
		const moveOn = (id: string) => {
			const at = rows.findIndex((r) => r.id === id)
			const next = rows[at + 1] ?? rows[at - 1]
			return next === undefined || at === -1
				? $.evolve({ focus: null })
				: $.evolve({ focus: next.id })
		}
		/** done with a row: out of the inbox, focus on the row the host goes on to when it was open */
		const done = (id: string) => {
			const onward = onwardFrom(rows, id)
			return (props.current === id ? $.evolve({ focus: onward[0] ?? null }) : moveOn(id)).emit(
				InboxEvents.RequestedDone({ item: id, onward }),
			)
		}
		return InboxCoreMessage.match(message, {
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
				// a row that only its answer takes away says so, and opens
				if (row.fixed === true) {
					return key === "Enter"
						? $.evolve({ focus: row.id }).emit(InboxEvents.RequestedOpen({ item: row.id }))
						: key === "e" && canDone(props)
							? $.emit(InboxEvents.RequestedExplain({ item: row.id }))
							: $.model
				}
				switch (key) {
					case "Enter":
						return $.evolve({ focus: row.id }).emit(InboxEvents.RequestedOpen({ item: row.id }))
					case "e":
						return canDone(props) ? done(row.id) : $.model
					default:
						return $.model
				}
			},
			ClickedOpen: ({ item }) =>
				props.items.some((i) => i.id === item)
					? $.evolve({ focus: item }).emit(InboxEvents.RequestedOpen({ item }))
					: $.model,
			ClickedDone: ({ item }) => {
				const row = props.items.find((i) => i.id === item)
				if (row === undefined) {
					return $.model
				}
				// a question has no Done: the host says so where it can
				if (row.fixed === true) {
					return $.emit(InboxEvents.RequestedExplain({ item }))
				}
				return canDone(props) ? done(item) : $.model
			},
			ClickedItemAction: ({ item, action }) =>
				actionOf(props, item, action) === undefined
					? $.model
					: $.emit(InboxEvents.RequestedAction({ item, action })),
			ClickedUndo: () =>
				props.undo === undefined || props.undo === null
					? $.model
					: $.emit(InboxEvents.RequestedUndo({ id: props.undo.id })),
		})
	},
})
