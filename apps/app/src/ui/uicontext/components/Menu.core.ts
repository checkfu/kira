import { Component, UiSchema } from "effect/ui"
import { Schema } from "effect"
import { localeSource } from "./locale/key.ts"
import { themeSource } from "./theme/key.ts"
import { Glyph } from "./domain/Glyph.ts"

// The menu button with no view: its entries, what it asks of the caller, and whether it's open. The
// browser's Menu draws it as a dropdown, native's as a sheet of rows.

// Values name items across the whole menu, submenus included, so each is used once.

const ItemFields = {
	value: Schema.String,
	label: Schema.String,
	/** shown on the right and announced as the item's shortcut: "mod+r", "⌘⇧P" */
	shortcut: Schema.optional(Schema.String),
	disabled: Schema.optional(Schema.Boolean),
	/** a second, quieter line under the label: what the item does */
	description: Schema.optional(Schema.String),
	/** a 14px mark before the label: a status ring, a person's face */
	glyph: Schema.optional(Glyph),
}

/** An action. */
export const MenuAction = /* @__PURE__ */ Schema.TaggedStruct("Item", {
	...ItemFields,
	/** "danger" for an action that destroys something */
	tone: Schema.optional(Schema.Literal("danger")),
})
/** A setting turned on or off from the menu; picking it leaves the menu open. */
export const MenuCheckbox = /* @__PURE__ */ Schema.TaggedStruct("Checkbox", {
	...ItemFields,
	checked: Schema.Boolean,
})
/** One choice among several, under an optional label; picking one leaves the menu open. */
export const MenuRadio = /* @__PURE__ */ Schema.TaggedStruct("Radio", {
	group: Schema.String,
	label: Schema.optional(Schema.String),
	value: Schema.NullOr(Schema.String),
	options: Schema.Array(
		Schema.Struct({
			value: Schema.String,
			label: Schema.String,
			disabled: Schema.optional(Schema.Boolean),
			/** a second, quieter line under the label: what the choice means */
			description: Schema.optional(Schema.String),
			/** a 14px mark before the label */
			glyph: Schema.optional(Glyph),
			/** shown on the right: the digit that picks it, "1" */
			shortcut: Schema.optional(Schema.String),
		}),
	),
})
export const MenuSeparator = /* @__PURE__ */ Schema.TaggedStruct("Separator", {})
/** A heading over the items that follow it. */
export const MenuLabel = /* @__PURE__ */ Schema.TaggedStruct("Label", { label: Schema.String })

export const FlatEntry = /* @__PURE__ */ Schema.Union([
	MenuAction,
	MenuCheckbox,
	MenuRadio,
	MenuSeparator,
	MenuLabel,
])
/** An item that opens a menu of its own, beside this one. */
export const MenuSubmenu = /* @__PURE__ */ Schema.TaggedStruct("Submenu", {
	value: Schema.String,
	label: Schema.String,
	disabled: Schema.optional(Schema.Boolean),
	/** shown before the chevron: the key that opens the same choices elsewhere, "s" */
	shortcut: Schema.optional(Schema.String),
	/** a 14px mark before the label */
	glyph: Schema.optional(Glyph),
	entries: Schema.Array(FlatEntry),
})

export const MenuEntry = /* @__PURE__ */ Schema.Union([
	MenuAction,
	MenuCheckbox,
	MenuRadio,
	MenuSeparator,
	MenuLabel,
	MenuSubmenu,
])
export type MenuEntry = typeof MenuEntry.Type
export type FlatEntry = typeof FlatEntry.Type

export const MenuProps = /* @__PURE__ */ Schema.Struct({
	/** the button's text, and its accessible name */
	label: Schema.String,
	/** the menu's actions, checkbox and radio items, separators, labels and submenus, in order */
	entries: Schema.Array(MenuEntry),
	/** show only an icon on the button (the label still names it): "⋯" by default */
	iconOnly: Schema.optional(Schema.Boolean),
	/** the icon the button shows instead of its label, by name; "chevron" draws a down chevron, "grip" six dots for a drag handle, "sliders" a Display menu's mark, "funnel" a filter's */
	icon: Schema.optional(Schema.String),
	/** with `iconOnly`: a mark the button shows in place of the icon, such as a status's */
	glyph: Schema.optional(Glyph),
	/** outline (the default) or ghost, as Button's */
	emphasis: Schema.optional(Schema.Literals(["outline", "ghost"])),
	/** a quiet button: the muted text colour at rest, the text colour on hover, on focus and while open; off by default */
	quiet: Schema.optional(Schema.Boolean),
	/** "xs": a 24px icon button, for a row's or a block's actions */
	size: Schema.optional(Schema.Literals(["xs", "sm", "md"])),
	/** which edge of the button the menu lines up with */
	align: Schema.optional(Schema.Literals(["start", "end"])),
	/** where the menu opens: below the button (the default), or beside it toward the start, its top level with the button's and slid up to stay on screen */
	side: Schema.optional(Schema.Literals(["bottom", "inline-start"])),
	/** a radio pick closes the menu too, as a picker's does; a checkbox still leaves it open */
	closeOnPick: Schema.optional(Schema.Boolean),
	/** the button can't open the menu */
	disabled: Schema.optional(Schema.Boolean),
	/** what a button whose label is only a value is called aloud, before the value: "Colour of Bug" */
	names: Schema.optional(Schema.String),
	/** all of what the button's few words mean: shown to a pointer at rest on it, and read after its name */
	hint: Schema.optional(Schema.String),
	/** the sheet's heading where the menu opens as one, on a phone; the label by default */
	title: Schema.optional(Schema.String),
	/**
	 * false for a row's menu that its row opens from the keyboard (Shift+F10): the button leaves the
	 * Tab order, so a long list isn't a Tab stop per row
	 */
	tabbable: Schema.optional(Schema.Boolean),
	/** a field at the top of the menu that filters every item, the submenus' too: its placeholder, and what shows when nothing matches */
	search: Schema.optional(Schema.Struct({ placeholder: Schema.String, empty: Schema.String })),
})
export type MenuProps = typeof MenuProps.Type

export const MenuModel = /* @__PURE__ */ Schema.Struct({
	open: Schema.Boolean,
	submenu: Schema.NullOr(Schema.String),
	query: Schema.String,
})

export const MenuMessage = /* @__PURE__ */ UiSchema.TaggedEnum({
	RequestedOpenMenu: {},
	RequestedCloseMenu: {},
	RequestedOpenSubmenu: { value: Schema.String },
	RequestedCloseSubmenu: { value: Schema.String },
	PickedMenuItem: { value: Schema.String, checked: Schema.optional(Schema.Boolean) },
	TypedMenuQuery: { query: Schema.String },
})

export const MenuEvents = /* @__PURE__ */ UiSchema.TaggedEnum({
	/** an action was picked */
	RequestedPick: { value: Schema.String },
	/** a checkbox item asks for `checked` */
	RequestedToggle: { value: Schema.String, checked: Schema.Boolean },
	/** a radio item asks for `value` in its group */
	RequestedPickRadio: { group: Schema.String, value: Schema.String },
})

// A radio option's value in the kit's list: its group and its value, so two groups can share values.
export const radioValue = (group: string, value: string) => `radio:${group}:${value}`

/** What a pick of the kit's `value` means, looked up in every menu: the event to emit, if any. */
export const eventOf = (
	entries: ReadonlyArray<MenuEntry>,
	value: string,
	checked: boolean | undefined,
): typeof MenuEvents.Type | undefined => {
	for (const entry of entries) {
		switch (entry._tag) {
			case "Item":
				if (entry.value === value && entry.disabled !== true) {
					return MenuEvents.RequestedPick({ value })
				}
				break
			case "Checkbox":
				if (entry.value === value && entry.disabled !== true) {
					return MenuEvents.RequestedToggle({ value, checked: checked ?? !entry.checked })
				}
				break
			case "Radio": {
				const option = entry.options.find((o) => radioValue(entry.group, o.value) === value)
				if (option !== undefined && option.disabled !== true) {
					return option.value === entry.value
						? undefined
						: MenuEvents.RequestedPickRadio({ group: entry.group, value: option.value })
				}
				break
			}
			case "Submenu": {
				const inner = eventOf(entry.entries, value, checked)
				if (inner !== undefined) {
					return inner
				}
				break
			}
			// neither can be picked
			case "Label":
			case "Separator":
				break
		}
	}
	return undefined
}

/** Whether the kit's `value` is the radio option its group already has. */
const isChosen = (entries: ReadonlyArray<MenuEntry>, value: string): boolean =>
	entries.some((entry) =>
		entry._tag === "Submenu"
			? isChosen(entry.entries, value)
			: entry._tag === "Radio" &&
				entry.value !== null &&
				radioValue(entry.group, entry.value) === value,
	)

/** Text as a search compares it: lower case, without accents, spaces or punctuation. */
const searchable = (text: string) =>
	text
		.normalize("NFD")
		.replaceAll(/[^\p{L}\p{N}]/gu, "")
		.toLowerCase()

/** Whether `text` holds `query`, as a menu's search field matches: "dup" finds Duplicate. */
export const searchMatches = (text: string, query: string) =>
	searchable(text).includes(searchable(query))

/**
 * Every item a menu's search can find, as one flat list: the top level's items, and each submenu's,
 * a submenu's label becoming the heading of its radio choices. `label` is what the search matches:
 * an item's own, after its submenu's ("Color Red").
 */
export const searchEntries = (
	entries: ReadonlyArray<MenuEntry>,
): ReadonlyArray<{ readonly entry: FlatEntry; readonly label: (option?: string) => string }> =>
	entries.flatMap((entry) => {
		if (entry._tag === "Submenu") {
			return entry.disabled === true
				? []
				: entry.entries.flatMap((inner) =>
						inner._tag === "Separator" || inner._tag === "Label"
							? []
							: [
									{
										entry: inner._tag === "Radio" ? { ...inner, label: entry.label } : inner,
										label: (option?: string) =>
											`${entry.label} ${option ?? ("label" in inner ? (inner.label ?? "") : "")}`,
									},
								],
					)
		}
		return entry._tag === "Separator" || entry._tag === "Label"
			? []
			: [{ entry, label: (option?: string) => option ?? entry.label ?? "" }]
	})

/** What a search of `query` finds in a menu: each found item, and each radio group with its found choices. */
export const searchFound = (
	entries: ReadonlyArray<MenuEntry>,
	query: string,
): ReadonlyArray<FlatEntry> =>
	searchEntries(entries).flatMap(({ entry, label }): ReadonlyArray<FlatEntry> => {
		if (entry._tag !== "Radio") {
			return searchMatches(label(), query) ? [entry] : []
		}
		const options = entry.options.filter((o) => searchMatches(label(o.label), query))
		return options.length === 0 ? [] : [{ ...entry, options }]
	})

/** Whether the menu is open, the area it opened from, and which submenu is open. */
export const ContextMenuState = /* @__PURE__ */ Schema.Struct({
	open: Schema.Boolean,
	/** the id given to the area it opened from, or null */
	target: Schema.NullOr(Schema.String),
	/** the submenu open inside it, or null */
	submenu: Schema.NullOr(Schema.String),
})
export type ContextMenuState = typeof ContextMenuState.Type

export const contextMenuClosed: ContextMenuState = { open: false, target: null, submenu: null }

const MenuDefinition = /* @__PURE__ */ Component.define({
	// differs from the kit's `Menu` the browser draws, so the two never read each other as a parent menu
	name: "MenuButton",
	props: MenuProps,
	model: MenuModel,
	message: MenuMessage,
	events: MenuEvents,
	// the browser's styles come from the cascade; native reads the theme its provider shares
	reads: { locale: localeSource, theme: themeSource },
})

/** The menu button with no view; hosts finish it with their own. */
export const MenuLogic = MenuDefinition.logic({
	init: () => ({ open: false, submenu: null, query: "" }),
	update: ($, message) =>
		MenuMessage.match(message, {
			RequestedOpenMenu: () =>
				$.props.disabled === true || $.model.open ? $.model : $.evolve({ open: true }),
			RequestedCloseMenu: () =>
				$.model.open ? $.evolve({ open: false, submenu: null, query: "" }) : $.model,
			RequestedOpenSubmenu: ({ value }) => ($.model.open ? $.evolve({ submenu: value }) : $.model),
			RequestedCloseSubmenu: ({ value }) =>
				$.model.submenu === value ? $.evolve({ submenu: null }) : $.model,
			PickedMenuItem: ({ value, checked }) => {
				const event = eventOf($.props.entries, value, checked)
				const closed = { open: false, submenu: null, query: "" }
				if (event === undefined) {
					// the option it already has: nothing to ask for, but a picker's menu is done all the same
					return $.props.closeOnPick === true && isChosen($.props.entries, value)
						? $.evolve(closed)
						: $.model
				}
				// an action closes every menu; a checkbox or a radio item leaves them open to pick again
				return event._tag === "RequestedPick" ||
					$.model.query !== "" ||
					(event._tag === "RequestedPickRadio" && $.props.closeOnPick === true)
					? $.evolve(closed).emit(event)
					: $.emit(event)
			},
			TypedMenuQuery: ({ query }) =>
				$.model.open || query === "" ? $.evolve({ query, submenu: null }) : $.model,
		}),
})
