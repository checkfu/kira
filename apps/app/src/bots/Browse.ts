import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HostedBotsShared, People } from "../Kira.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, font } from "../ui/uicontext/components/tokens.stylex.ts"
import { hostedBotHref } from "../routes.ts"
import { BotFace } from "./Face.ts"
import { part } from "./parts.ts"
import { stillOpen } from "../StillOpen.ts"

// What teammates share, with what each is for: a bot a teammate shares answers to every member, each in
// chats of their own. What it is for is the line its person wrote about it.

const styles = stylex.create({
	section: { display: "flex", flexDirection: "column", gap: 8, marginBlockStart: 24 },
	title: { margin: 0, fontSize: font.base, color: color.fg },
})

/** The bots teammates share, each with what it is for, to find the one to talk to. */
export const Browse = Html.component({
	name: "BotsBrowse",
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: Schema.Never,
	queries: {
		shared: { query: HostedBotsShared, args: () => ({}) },
		people: { query: People, args: () => ({}) },
	},
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const shared = Option.getOrElse(stillOpen(h.queries.shared), () => [])
		const people = Option.getOrElse(stillOpen(h.queries.people), () => [])
		// most people's first bot has the same name: whose it is tells them apart
		const whose = (owner: string) =>
			`${people.find((one) => one.email === owner)?.name ?? "A teammate"}'s`
		return shared.length === 0
			? h.div.attrs({ hidden: "" })
			: h.section.attrs({ "aria-label": "Shared by teammates", ...sx(styles.section) }).children(
					h.h2.attrs(sx(styles.title)).children("Shared by teammates"),
					h.ul.attrs({ "aria-label": "Shared by teammates", ...sx(part.list) }).children(
						shared.map((bot) =>
							h.li
								.key(bot.id)
								.attrs(sx(part.row, part.listRow))
								.children(
									BotFace(h, { bot }),
									h.a
										.attrs({ href: hostedBotHref(bot.id), ...sx(part.listName) })
										.children(bot.name),
									h.span
										.attrs(sx(part.listNote))
										.children(
											`${whose(bot.owner)} · ${bot.purpose === "" ? "No line yet on what it is for." : bot.purpose}`,
										),
								),
						),
					),
				)
	},
})
