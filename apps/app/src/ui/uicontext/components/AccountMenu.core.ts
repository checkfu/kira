import { Component, UiSchema } from "effect/ui"
import { Schema } from "effect"
import { Actor } from "./domain/Actor.ts"
import { Glyph } from "./domain/Glyph.ts"
import { localeSource } from "./locale/key.ts"
import { labels } from "./locale/labels.ts"
import type { LabelSource } from "./locale/labels.ts"
import { accountMenuLabels } from "./locale/en/accountMenu.ts"
import { themeSource } from "./theme/key.ts"

const { t } = labels(accountMenuLabels)

// The account menu with no view: who is signed in, the workspaces to switch between, the app's own
// items, and Sign out last. The browser draws it as a dropdown, native as a sheet of rows. The app
// owns every change: the menu asks (`RequestedItem`, `RequestedWorkspace`, `RequestedSignOut`).

export const AccountMenuItem = /* @__PURE__ */ Schema.Struct({
	id: Schema.String,
	label: Schema.String,
	/** a real link; without one, choosing it reports RequestedItem */
	href: Schema.optional(Schema.String),
	glyph: Schema.optional(Glyph),
	/** its shortcut, shown on the right: "G S" */
	shortcut: Schema.optional(Schema.String),
	/** items run in groups: one whose group differs from the item before starts after a line */
	group: Schema.optional(Schema.String),
})

export type AccountMenuItem = typeof AccountMenuItem.Type

export const AccountWorkspace = /* @__PURE__ */ Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	href: Schema.optional(Schema.String),
	/** a letter or emoji for its mark; the name's first letter when absent */
	mark: Schema.optional(Schema.String),
	/** a quiet line under the name, to tell similar workspaces apart: "Team plan · 14 members" */
	detail: Schema.optional(Schema.String),
})
export type AccountWorkspace = typeof AccountWorkspace.Type

export const AccountMenuProps = /* @__PURE__ */ Schema.Struct({
	/** who is signed in: an Actor, with the email shown under their name */
	person: Schema.Struct({ ...Actor.fields, email: Schema.optional(Schema.String) }),
	/** the workspace shown on the button; without one, the button shows the person */
	workspace: Schema.optional(AccountWorkspace),
	/** others to switch to; listed with the current one when there are any */
	workspaces: Schema.optional(Schema.Array(AccountWorkspace)),
	/** more entries between the workspaces and Sign out, such as Settings or Help */
	items: Schema.optional(Schema.Array(AccountMenuItem)),
	/** false hides Sign out (a demo, a kiosk) */
	signOut: Schema.optional(Schema.Boolean),
	/** a quiet line under the person's name on the button: their role, the workspace */
	meta: Schema.optional(Schema.String),
	/** where the menu opens: "bottom" under a sidebar's first row (the default), "top" over its last */
	side: Schema.optional(Schema.Literals(["top", "bottom"])),
	/** this menu's id for agents, unique on the page */
	agentId: Schema.optional(Schema.String),
})
export type AccountMenuProps = typeof AccountMenuProps.Type

export const AccountMenuModel = /* @__PURE__ */ Schema.Struct({ open: Schema.Boolean })
export type AccountMenuModel = typeof AccountMenuModel.Type

export const AccountMenuMessage = /* @__PURE__ */ UiSchema.TaggedEnum({
	RequestedOpenMenu: {},
	RequestedCloseMenu: {},
	PickedMenuEntry: { value: Schema.String },
	ClickedItem: { id: Schema.String },
	ClickedWorkspace: { id: Schema.String },
	ClickedSignOut: {},
})

export const AccountMenuEvents = /* @__PURE__ */ UiSchema.TaggedEnum({
	/** one of `items` was chosen: the app goes there */
	RequestedItem: { id: Schema.String },
	/** another workspace was chosen: the app switches to it */
	RequestedWorkspace: { id: Schema.String },
	/** Sign out was chosen: the app signs the person out */
	RequestedSignOut: {},
})

export const SIGN_OUT = ":sign-out"
export const WORKSPACE = "ws:"

/** The current workspace first, then the others; none when there's nothing to switch to. */
export const workspacesOf = (props: AccountMenuProps): ReadonlyArray<AccountWorkspace> => {
	if ((props.workspaces ?? []).length === 0) {
		return []
	}
	const others = (props.workspaces ?? []).filter((w) => w.id !== props.workspace?.id)
	return props.workspace === undefined ? others : [props.workspace, ...others]
}

/** A workspace's mark: its own, or its name's first letter. */
export const markOf = (w: AccountWorkspace) => w.mark ?? w.name.slice(0, 1).toUpperCase()

/** The menu's entries in drawing order, for the arrow keys and typeahead: workspaces, items, then sign out. */
export const entriesOf = (
	from: LabelSource,
	props: AccountMenuProps,
): ReadonlyArray<{
	readonly value: string
	readonly label: string
	readonly checked?: boolean
}> => [
	...workspacesOf(props).map((w) => ({
		value: WORKSPACE + w.id,
		label: w.name,
		checked: w.id === props.workspace?.id,
	})),
	...(props.items ?? []).map((i) => ({ value: i.id, label: i.label })),
	...(props.signOut === false ? [] : [{ value: SIGN_OUT, label: t(from, "accountMenu.signOut") }]),
]

const AccountMenuDefinition = /* @__PURE__ */ Component.define({
	name: "AccountMenu",
	props: AccountMenuProps,
	model: AccountMenuModel,
	message: AccountMenuMessage,
	events: AccountMenuEvents,
	// the browser's styles come from the cascade; native reads the theme its provider shares
	reads: { locale: localeSource, theme: themeSource },
})

const hasItem = (props: AccountMenuProps, id: string) =>
	(props.items ?? []).some((i) => i.id === id)
const hasWorkspace = (props: AccountMenuProps, id: string) =>
	(props.workspaces ?? []).some((w) => w.id === id)

/** The account menu with no view; hosts finish it with their own. */
export const AccountMenuLogic = AccountMenuDefinition.logic({
	init: () => ({ open: false }),
	update: ($, message) =>
		AccountMenuMessage.match(message, {
			RequestedOpenMenu: () => ($.model.open ? $.model : $.evolve({ open: true })),
			RequestedCloseMenu: () => ($.model.open ? $.evolve({ open: false }) : $.model),
			PickedMenuEntry: ({ value }) => {
				if (value === SIGN_OUT) {
					return $.props.signOut === false
						? $.model
						: $.evolve({ open: false }).emit(AccountMenuEvents.RequestedSignOut())
				}
				if (value.startsWith(WORKSPACE)) {
					const id = value.slice(WORKSPACE.length)
					return hasWorkspace($.props, id)
						? $.evolve({ open: false }).emit(AccountMenuEvents.RequestedWorkspace({ id }))
						: $.model
				}
				// a link navigates on its own; the app still hears which item it was
				return hasItem($.props, value)
					? $.evolve({ open: false }).emit(AccountMenuEvents.RequestedItem({ id: value }))
					: $.model
			},
			ClickedItem: ({ id }) =>
				hasItem($.props, id)
					? $.evolve({ open: false }).emit(AccountMenuEvents.RequestedItem({ id }))
					: $.model,
			ClickedWorkspace: ({ id }) =>
				hasWorkspace($.props, id)
					? $.evolve({ open: false }).emit(AccountMenuEvents.RequestedWorkspace({ id }))
					: $.model,
			ClickedSignOut: () =>
				$.props.signOut === false
					? $.model
					: $.evolve({ open: false }).emit(AccountMenuEvents.RequestedSignOut()),
		}),
})
