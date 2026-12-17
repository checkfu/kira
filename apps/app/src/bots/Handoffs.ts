import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Html } from "effect/ui/html"
import { BotChatHandoffs } from "../Kira.ts"
import { botChatHref } from "../routes.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, font, space } from "../ui/uicontext/components/tokens.stylex.ts"
import { BotFace } from "./Face.ts"

// What a bot handed to another of its person's, shown in its chat as a card: the other bot's face
// and name, what it was handed in a line, how its chat stands, and a link to read its run.

const styles = stylex.create({
	list: { display: "flex", flexDirection: "column", gap: space.sm, margin: 0, padding: 0 },
	card: {
		display: "flex",
		alignItems: "center",
		gap: space.md,
		paddingBlock: space.sm,
		paddingInline: space.md,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: 8,
		listStyle: "none",
	},
	words: { display: "flex", flexDirection: "column", gap: 2, minWidth: 0, flexGrow: 1 },
	title: {
		fontSize: font.base,
		color: color.fg,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	hint: { fontSize: font.sm, color: color.muted },
})

/** How the other bot's chat stands, in a few words. */
export const standingWords = (standing: string): string =>
	standing === "working"
		? "working on it"
		: standing === "waiting"
			? "waiting on a yes"
			: standing === "idle"
				? "stopped"
				: "starting"

/** The hand-offs a chat's bot made in it, as cards. */
export const HandoffCards = Html.component({
	name: "BotHandoffCards",
	props: Schema.Struct({ id: Schema.String }),
	model: Schema.Struct({}),
	message: Schema.Never,
	queries: { handoffs: { query: BotChatHandoffs, args: ({ props }) => ({ id: props.id }) } },
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const handoffs = Option.getOrElse(AsyncResult.value(h.queries.handoffs), () => [])
		return handoffs.length === 0
			? h.div.attrs({ hidden: "" })
			: h.ul.attrs({ "aria-label": "Work handed to other bots", ...sx(styles.list) }).children(
					handoffs.map((card) =>
						h.li
							.key(card.chat)
							.attrs({ "aria-label": `Handed to ${card.name}`, ...sx(styles.card) })
							.children(
								BotFace(h, { bot: { id: card.bot, emoji: card.emoji }, size: "sm" }),
								h.div
									.attrs(sx(styles.words))
									.children(
										h.span
											.attrs(sx(styles.title))
											.children(`Handed to ${card.name}: ${card.title}`),
										h.a
											.attrs({ href: botChatHref(card.chat), ...sx(styles.hint) })
											.children(`${standingWords(card.standing)} · read its run`),
									),
							),
					),
				)
	},
})
