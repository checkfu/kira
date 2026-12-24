import { Schema } from "effect"
import { Command, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { MakeBotSection, MuteBot, SetBotPlaces, settledAs } from "../Kira.ts"
import { AppRoute } from "../routes.ts"
import { only } from "../ui/uicontext/components/Emit.ts"
import { Menu } from "../ui/uicontext/components/Menu.ts"
import type { MenuEntry } from "../ui/uicontext/components/Menu.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { MarkUnread } from "./GroupCalls.ts"
import { part } from "./parts.ts"
import { sectionName } from "./SectionName.ts"

const Section = Schema.Struct({ id: Schema.String, name: Schema.String })

/** Where a row stands in the sidebar. */
export const RowPlace = Schema.Union([
	Schema.TaggedStruct("Listed", {}),
	Schema.TaggedStruct("Pinned", {}),
	Schema.TaggedStruct("Sectioned", { section: Schema.String }),
])
export type RowPlace = typeof RowPlace.Type

const RowMenuMessage = UiSchema.TaggedEnum({
	Picked: { value: Schema.String },
	TypedName: { name: Schema.String },
	ClosedName: {},
	SavedName: {},
	Settled: { reason: Schema.NullOr(Schema.String) },
})

const NEW_SECTION = "new"
const intoSection = (id: string) => `into:${id}`

const action = (value: string, label: string) => ({ _tag: "Item", value, label }) as const

/** What can be done to a conversation from its row in the Bots sidebar. */
export const RowMenu = Html.component({
	name: "BotRowMenu",
	props: Schema.Struct({
		/** the bot, or the conversation of several, that the row is */
		item: Schema.String,
		name: Schema.String,
		place: RowPlace,
		sections: Schema.Array(Section),
		/** something was said in it, and it is read: it may be marked unread */
		readable: Schema.Boolean,
		/** it is the page that is open */
		open: Schema.Boolean,
		/** whether its bot is muted; left out for a conversation of several, which isn't */
		muted: Schema.optionalKey(Schema.Boolean),
	}),
	model: Schema.Struct({
		/** the name of a new section, while it is typed */
		naming: Schema.NullOr(Schema.String),
		error: Schema.NullOr(Schema.String),
	}),
	message: RowMenuMessage,
	restore: false,
}).make({
	init: () => ({ naming: null, error: null }),
	update: ($, message) => {
		const { item, muted, open, place } = $.props
		const settled = settledAs((reason) => RowMenuMessage.Settled({ reason }))
		return RowMenuMessage.match(message, {
			Picked: ({ value }) => {
				const next = $.evolve({ error: null })
				switch (value) {
					case "pin": {
						const change =
							place._tag === "Pinned"
								? ({ _tag: "Unplaced", item } as const)
								: ({ _tag: "Pinned", item } as const)
						return next.run(SetBotPlaces.make({ change }).pipe(settled))
					}
					case "out": {
						return next.run(SetBotPlaces.make({ change: { _tag: "Unplaced", item } }).pipe(settled))
					}
					case NEW_SECTION: {
						return $.evolve({ naming: "", error: null })
					}
					case "mute": {
						return next.run(MuteBot.make({ id: item, on: muted !== true }).pipe(settled))
					}
					case "unread": {
						const mark = MarkUnread.make({ item }).pipe(settled)
						// left first: an open conversation is read
						return open
							? next.run(Router.push(AppRoute, AppRoute.BotsYours({})).pipe(Command.asNoop), mark)
							: next.run(mark)
					}
					default: {
						const section = $.props.sections.find((each) => intoSection(each.id) === value)
						return section === undefined
							? $.model
							: next.run(
									SetBotPlaces.make({
										change: { _tag: "Sectioned", item, section: section.id },
									}).pipe(settled),
								)
					}
				}
			},
			TypedName: ({ name }) => $.evolve({ naming: name }),
			ClosedName: () => $.evolve({ naming: null }),
			SavedName: () => {
				const name = $.model.naming?.trim() ?? ""
				return name === ""
					? $.model
					: $.evolve({ naming: null }).run(MakeBotSection.make({ name, item }).pipe(settled))
			},
			Settled: ({ reason }) => $.evolve({ error: reason }),
		})
	},
	view: (h, { naming, error }) => {
		const { name, place, sections, readable, muted } = h.props
		const entries: ReadonlyArray<MenuEntry> = [
			action("pin", place._tag === "Pinned" ? "Unpin" : "Pin"),
			{
				_tag: "Submenu",
				value: "section",
				label: "Move to section",
				entries: [
					...sections
						.filter((each) => place._tag !== "Sectioned" || each.id !== place.section)
						.map((each) => action(intoSection(each.id), each.name)),
					action(NEW_SECTION, "New section…"),
				],
			},
			...(place._tag === "Sectioned" ? [action("out", "Take out of its section")] : []),
			...(readable ? [action("unread", "Mark unread")] : []),
			...(muted === undefined ? [] : [action("mute", muted ? "Unmute" : "Mute")]),
		]
		return h.div.children(
			Menu(h, {
				key: "menu",
				props: {
					label: `Options for ${name}`,
					iconOnly: true,
					emphasis: "ghost",
					quiet: true,
					size: "xs",
					align: "end",
					title: name,
					entries,
				},
				onEmit: only({ RequestedPick: ({ value }) => RowMenuMessage.Picked({ value }) }),
			}),
			sectionName(h, {
				title: "New section",
				save: "Make section",
				typed: naming,
				onTyped: (typed) => RowMenuMessage.TypedName({ name: typed }),
				onSaved: RowMenuMessage.SavedName(),
				onClosed: RowMenuMessage.ClosedName(),
			}),
			error !== null && h.p.attrs({ role: "alert", ...sx(part.hint) }).children(error),
		)
	},
})
