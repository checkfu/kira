import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { SetBotPlaces, settledAs } from "../Kira.ts"
import { sidebarFold } from "../Sidebar.ts"
import { only } from "../ui/uicontext/components/Emit.ts"
import { Menu } from "../ui/uicontext/components/Menu.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color } from "../ui/uicontext/components/tokens.stylex.ts"
import { part } from "./parts.ts"
import { sectionName } from "./SectionName.ts"

const styles = stylex.create({
	// its menu at the row menus' edge
	head: {
		display: "flex",
		alignItems: "center",
		justifyContent: "space-between",
		paddingInlineEnd: 3,
	},
	dot: { width: 7, height: 7, borderRadius: 999, backgroundColor: color.accent },
})

const HeadMessage = UiSchema.TaggedEnum({
	Toggled: {},
	Picked: { value: Schema.String },
	TypedName: { name: Schema.String },
	ClosedName: {},
	SavedName: {},
	Settled: { reason: Schema.NullOr(Schema.String) },
})

/** The sections with this one moved a place up or down. */
export const movedSection = (
	ids: ReadonlyArray<string>,
	id: string,
	by: -1 | 1,
): ReadonlyArray<string> => {
	const from = ids.indexOf(id)
	const other = ids[from + by]
	return from === -1 || other === undefined
		? ids
		: ids.map((each) => (each === id ? other : each === other ? id : each))
}

/** A section's name in the Bots sidebar: it folds what is in it, and its menu changes the section. */
export const SectionHead = Html.component({
	name: "BotSectionHead",
	props: Schema.Struct({
		id: Schema.String,
		name: Schema.String,
		folded: Schema.Boolean,
		/** all of the person's sections, in the order they stand */
		ids: Schema.Array(Schema.String),
		/** something folded away in it waits to be read */
		unread: Schema.Boolean,
	}),
	model: Schema.Struct({
		naming: Schema.NullOr(Schema.String),
		error: Schema.NullOr(Schema.String),
	}),
	message: HeadMessage,
	restore: false,
}).make({
	init: () => ({ naming: null, error: null }),
	update: ($, message) => {
		const { id, name, folded, ids } = $.props
		const set = (change: Parameters<typeof SetBotPlaces.make>[0]["change"]) =>
			$.evolve({ naming: null, error: null }).run(
				SetBotPlaces.make({ change }).pipe(settledAs((reason) => HeadMessage.Settled({ reason }))),
			)
		return HeadMessage.match(message, {
			Toggled: () => set({ _tag: "SectionFolded", id, folded: !folded }),
			Picked: ({ value }) => {
				switch (value) {
					case "rename":
						return $.evolve({ naming: name, error: null })
					case "up":
						return set({ _tag: "SectionsOrdered", ids: movedSection(ids, id, -1) })
					case "down":
						return set({ _tag: "SectionsOrdered", ids: movedSection(ids, id, 1) })
					case "remove":
						return set({ _tag: "SectionRemoved", id })
					default:
						return $.model
				}
			},
			TypedName: ({ name: typed }) => $.evolve({ naming: typed }),
			ClosedName: () => $.evolve({ naming: null }),
			SavedName: () => {
				const typed = $.model.naming?.trim() ?? ""
				return typed === "" ? $.model : set({ _tag: "SectionNamed", id, name: typed })
			},
			Settled: ({ reason }) => $.evolve({ error: reason }),
		})
	},
	view: (h, { naming, error }) => {
		const { id, name, folded, ids, unread } = h.props
		return h.div.children(
			h.div.attrs(sx(styles.head)).children(
				sidebarFold(
					h,
					{ name, open: !folded, onToggle: HeadMessage.Toggled() },
					folded &&
						unread &&
						h.span.attrs({ role: "img", "aria-label": "Unread", ...sx(styles.dot) }),
				),
				Menu(h, {
					key: "menu",
					props: {
						label: `Options for the section ${name}`,
						iconOnly: true,
						emphasis: "ghost",
						quiet: true,
						size: "xs",
						align: "end",
						title: name,
						entries: [
							{ _tag: "Item", value: "rename", label: "Rename" },
							{ _tag: "Item", value: "up", label: "Move up", disabled: ids[0] === id },
							{ _tag: "Item", value: "down", label: "Move down", disabled: ids.at(-1) === id },
							{ _tag: "Separator" },
							{ _tag: "Item", value: "remove", label: "Remove section" },
						],
					},
					onEmit: only({ RequestedPick: ({ value }) => HeadMessage.Picked({ value }) }),
				}),
			),
			sectionName(h, {
				title: "Rename section",
				save: "Rename",
				typed: naming,
				onTyped: (typed) => HeadMessage.TypedName({ name: typed }),
				onSaved: HeadMessage.SavedName(),
				onClosed: HeadMessage.ClosedName(),
			}),
			error !== null && h.p.attrs({ role: "alert", ...sx(part.hint) }).children(error),
		)
	},
})
