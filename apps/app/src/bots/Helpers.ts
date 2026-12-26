import { lookingOf, lookingSource } from "../Looking.ts"
import type { HelperSet, HelperShown, HelperState } from "@kira/board/BotHelpers"
import { shortModel } from "@kira/board/CarryOn"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Asked, askedAtRest, BUSY, ended, failureOf, IDLE, isBusy } from "../Asked.ts"
import { BotChatHelpers, settledAs, StopHelpers } from "../Kira.ts"
import { botChatHref } from "../routes.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, font, space, weight } from "../ui/uicontext/components/tokens.stylex.ts"
import { BotFace } from "./Face.ts"
import { stillOpen } from "../StillOpen.ts"

// The helpers a bot split its work among, as one card in its chat: a row for each with whose it is,
// its part, how it stands and a link to its chat, and one button that stops them all.

const styles = stylex.create({
	list: { display: "flex", flexDirection: "column", gap: space.sm },
	card: {
		display: "flex",
		flexDirection: "column",
		gap: space.sm,
		paddingBlock: space.sm,
		paddingInline: space.md,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: 8,
	},
	head: { display: "flex", alignItems: "center", gap: space.md },
	title: { flexGrow: 1, fontSize: font.base, fontWeight: weight.medium, color: color.fg },
	// as tall as a finger needs: it is all there is to press while the card is folded
	summary: { cursor: "pointer", paddingBlock: { default: 0, "@media (pointer: coarse)": 10 } },
	rows: { display: "flex", flexDirection: "column", gap: space.sm, margin: 0, padding: 0 },
	row: { display: "flex", alignItems: "center", gap: space.md, listStyle: "none" },
	words: { display: "flex", flexDirection: "column", gap: 2, minWidth: 0, flexGrow: 1 },
	part: {
		fontSize: font.base,
		color: color.fg,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	hint: {
		fontSize: font.sm,
		color: color.muted,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
})

/** How a helper stands, in a few words. */
export const helperWords = (state: HelperState): string => {
	switch (state._tag) {
		case "Running":
			return state.standing === "waiting"
				? "waiting on a yes"
				: state.standing === "starting"
					? "starting"
					: "working on it"
		case "Done":
			return "done"
		case "Failed":
			return `failed: ${state.why}`
		case "Stopped":
			return "stopped"
	}
}

const isRunning = ({ state }: HelperShown): boolean => state._tag === "Running"

/**
 * What the card is headed by: how many there are, and how many are still at work. Once none is, it is
 * all that shows until the card is opened, so it says how each ended.
 */
const setWords = ({ helpers, stopping }: HelperSet): string => {
	const of = (tag: HelperState["_tag"]) => helpers.filter(({ state }) => state._tag === tag).length
	const left = of("Running")
	if (left > 0) {
		return stopping ? "Stopping the helpers" : `${helpers.length} helpers, ${left} at work`
	}
	if (of("Done") === helpers.length) {
		return `${helpers.length} helpers finished`
	}
	const ends = [
		[of("Done"), "done"],
		[of("Failed"), "failed"],
		[of("Stopped"), "stopped"],
	] as const
	return `${helpers.length} helpers: ${ends.flatMap(([many, how]) => (many === 0 ? [] : [`${many} ${how}`])).join(", ")}`
}

const HelpersMessage = UiSchema.TaggedEnum({
	Stopped: { set: Schema.String },
	Settled: { reason: Schema.NullOr(Schema.String) },
})

/** The helpers a chat's bot started in it, a card for each set. */
export const HelperCards = Html.component({
	name: "BotHelperCards",
	props: Schema.Struct({ id: Schema.String }),
	model: Schema.Struct({ asked: Asked }),
	message: HelpersMessage,
	reads: { looking: lookingSource },
	restore: (model) => ({ asked: askedAtRest(model.asked) }),
	queries: { helpers: { query: BotChatHelpers, args: ({ props }) => ({ id: props.id }) } },
}).make({
	init: () => ({ asked: IDLE }),
	update: ($, message) =>
		HelpersMessage.match(message, {
			Stopped: ({ set }) =>
				isBusy($.model.asked)
					? $.model
					: $.evolve({ asked: BUSY }).run(
							StopHelpers.make({ set }).pipe(
								settledAs((reason) => HelpersMessage.Settled({ reason })),
							),
						),
			Settled: ({ reason }) => $.evolve({ asked: ended(reason) }),
		}),
	view: (h, model) => {
		// these stand over the message box, where a phone has little room: those at work, and of those that
		// are over the newest, folded to a line. Every helper's run is among the bot's earlier conversations
		const sets = Option.getOrElse(stillOpen(h.queries.helpers), () => []).filter(
			(set, at, all) => set.helpers.some(isRunning) || at === all.length - 1,
		)
		if (sets.length === 0) {
			return h.div.attrs({ hidden: "" })
		}
		const failed = failureOf(model.asked)
		return h.div.attrs(sx(styles.list)).children(
			...sets.map((set) => {
				const title = h.span.attrs({ role: "status", ...sx(styles.title) }).children(setWords(set))
				const rows = h.ul.attrs(sx(styles.rows)).children(
					set.helpers.map((helper) =>
						h.li
							.key(helper.chat)
							.attrs(sx(styles.row))
							.children(
								BotFace(h, { bot: { id: helper.bot, emoji: helper.emoji }, size: "sm" }),
								h.div
									.attrs(sx(styles.words))
									.children(
										h.span.attrs(sx(styles.part)).children(`${helper.name}: ${helper.title}`),
										h.a
											.attrs({ href: botChatHref(helper.chat), ...sx(styles.hint) })
											.children(
												`${helperWords(helper.state)}${helper.model === null ? "" : ` · on ${shortModel(helper.model)}`} · read its run`,
											),
									),
							),
					),
				)
				const card = h.section.key(set.id).attrs({ "aria-label": "Helpers", ...sx(styles.card) })
				return set.helpers.some(isRunning)
					? card.children(
							h.div.attrs(sx(styles.head)).children(
								title,
								!set.stopping &&
									!lookingOf(h) &&
									Button(h, { size: "sm", emphasis: "ghost" })
										.attrs({
											type: "button",
											disabled: isBusy(model.asked) ? "" : undefined,
										})
										.on("click", HelpersMessage.Stopped({ set: set.id }))
										.children("Stop all"),
							),
							rows,
						)
					: card.children(
							h.details.children(h.summary.attrs(sx(styles.summary)).children(title), rows),
						)
			}),
			failed !== null && InlineNotice(h, { tone: "danger", text: failed }),
		)
	},
})
