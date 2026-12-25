import * as stylex from "@stylexjs/stylex"
import { BudgetStanding } from "@kira/board/BotBudgets"
import { Cost } from "@kira/board/Costs"
import { SPEND_LIMIT_MOST } from "@kira/board/SpendLimits"
import { Option, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Asked, askedAtRest, BUSY, ended, failureOf, IDLE, isBusy } from "../Asked.ts"
import { costWhy, costWords } from "../CostWords.ts"
import { EditHostedBot, settledAs } from "../Kira.ts"
import { HostHookOf } from "../settings/HostHook.ts"
import { usageHref } from "../routes.ts"
import { limitFrom, limitText, limitWords } from "../SpendWords.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { FormField, Input } from "../ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { part } from "./parts.ts"
import { stillOpen } from "../StillOpen.ts"

// What a bot costs, and the most it may spend in a month. Everyone who can open the bot reads both:
// the money is the workspace's. Its person sets the limit, and raises it once the bot has stopped.

/** "This month: $1.20, in its conversations and tasks with everyone." */
const monthWords = (month: Cost | null): string =>
	month === null
		? "Nothing spent yet this month."
		: `This month: ${costWords(month)}, in its conversations and tasks with everyone.`

/** How it stands to its limit, in a line; null where there is none. */
export const standingWords = (standing: BudgetStanding): string | null => {
	switch (standing._tag) {
		case "None": {
			return null
		}
		case "Setting": {
			return standing.limit === null
				? "The limit is removed. It can go on once the agent service has that."
				: `The limit is now ${limitWords(standing.limit)} a month. It holds once the agent service has that.`
		}
		case "Within":
		case "Near": {
			return `${limitWords(standing.spent)} of its monthly limit of ${limitWords(standing.limit)} is spent.`
		}
		case "Reached": {
			return standing.why === "reached"
				? `It stopped: it reached its monthly limit of ${limitWords(standing.limit)}. Nothing it did is lost.`
				: `It stopped: a request had no price, so its monthly limit of ${limitWords(standing.limit)} can't be checked. Nothing it did is lost.`
		}
	}
}

/** Where the agent service has no limits: none is offered that nothing would hold the bot to. */
const NOT_KEPT = "This agent service can't hold a bot to a monthly limit, so none can be set here."

const LIMIT_MEANS =
	"It stops when it gets there, and goes on once you raise the limit or a new month begins (on the 1st, UTC). Its automations and this month's pictures count too, and what else it spent before the limit was set does not. Coding sessions it starts do not count either: each has a limit of its own, where one is set. A request with no price stops it too, since the limit can't be checked then: one to a model from a custom provider, or sometimes one that was stopped partway. It goes on once you raise the limit or remove it, but the conversation that request was in goes on only once it is removed."

const SpendMessage = UiSchema.TaggedEnum({
	Typed: { text: Schema.String },
	Submitted: {},
	ClickedRemove: {},
	Settled: { reason: Schema.NullOr(Schema.String) },
})

const styles = stylex.create({
	box: { display: "flex", flexDirection: "column", gap: 8 },
	row: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 },
	usage: { color: "inherit", textDecoration: "underline" },
	amount: { inlineSize: "9rem" },
})

/** The limit a bot has, whatever the service was told of it. */
const limitOf = (standing: BudgetStanding): number | null =>
	standing._tag === "None" ? null : standing.limit

/** What the field begins with: the limit; twice the one it reached; or a dollar more, where a raise is all it takes. */
const offered = (standing: BudgetStanding): string =>
	standing._tag === "Reached"
		? limitText(
				Math.min(
					standing.why === "reached" ? standing.limit * 2 : standing.limit + 1_000_000,
					SPEND_LIMIT_MOST,
				),
			)
		: limitText(limitOf(standing))

export const Spend = Html.component({
	name: "BotSpend",
	props: Schema.Struct({
		bot: Schema.String,
		month: Schema.NullOr(Cost),
		standing: BudgetStanding,
		/** whether the viewer is its person, who alone sets the limit; and whose it is, for everyone else */
		mine: Schema.Boolean,
		person: Schema.String,
	}),
	/** what is in the field; null before anything is typed */
	model: Schema.Struct({ typed: Schema.NullOr(Schema.String), asked: Asked }),
	message: SpendMessage,
	// whether the agent service holds a bot to a limit; until it says it can't, one is offered
	queries: { host: { query: HostHookOf, args: () => ({}) } },
	restore: (model) => ({ ...model, asked: askedAtRest(model.asked) }),
}).make({
	init: () => ({ typed: null, asked: IDLE }),
	update: ($, message) => {
		const { bot, standing } = $.props
		const set = (limit: number | null) =>
			$.evolve({ asked: BUSY }).run(
				EditHostedBot.make({ id: bot, edit: { limit } }).pipe(
					settledAs((reason) => SpendMessage.Settled({ reason })),
				),
			)
		return SpendMessage.match(message, {
			Typed: ({ text }) => $.evolve({ typed: text, asked: IDLE }),
			Submitted: () => {
				if (isBusy($.model.asked)) {
					return $.model
				}
				const read = limitFrom($.model.typed ?? offered(standing))
				switch (read._tag) {
					case "Refused": {
						return $.evolve({ asked: ended(read.why) })
					}
					case "None": {
						return set(null)
					}
					case "Limit": {
						// the service goes on after a request with no price only for a higher limit
						if (
							standing._tag === "Reached" &&
							standing.why === "unpriced" &&
							read.micros <= standing.limit
						) {
							return $.evolve({
								asked: ended(
									`It goes on once the limit is more than ${limitWords(standing.limit)}, or removed.`,
								),
							})
						}
						// no more than it has spent, it would stop again before doing anything
						return standing._tag === "Reached" && read.micros <= standing.spent
							? $.evolve({
									asked: ended(
										`It has spent ${limitWords(standing.spent)} this month: the limit has to be more than that.`,
									),
								})
							: set(read.micros)
					}
				}
			},
			ClickedRemove: () => (isBusy($.model.asked) ? $.model : set(null)),
			Settled: ({ reason }) =>
				reason === null
					? $.evolve({ typed: null, asked: IDLE })
					: $.evolve({ asked: ended(reason) }),
		})
	},
	view: (h, model) => {
		const { bot, month, standing, mine, person } = h.props
		const failed = failureOf(model.asked)
		const kept = Option.getOrUndefined(stillOpen(h.queries.host))?.budgets !== false
		const says = standingWords(standing)
		const why = month === null ? null : costWhy(month)
		const busy = isBusy(model.asked)
		const reached = standing._tag === "Reached"
		const whose = `Only ${person} can raise the limit.`
		return h.div.attrs(sx(styles.box)).children(
			h.p
				.attrs(sx(part.hint))
				.children(
					monthWords(month),
					" ",
					h.a.attrs({ href: usageHref("bot"), ...sx(styles.usage) }).children("All usage"),
				),
			why !== null && h.p.attrs(sx(part.hint)).children(why),
			reached
				? InlineNotice(h, { tone: "warning", text: mine ? (says ?? "") : `${says} ${whose}` })
				: says !== null && h.p.attrs({ role: "status", ...sx(part.hint) }).children(says),
			!kept && h.p.attrs(sx(part.hint)).children(NOT_KEPT),
			mine &&
				kept &&
				h.form
					.attrs({ "aria-label": "Monthly limit", ...sx(styles.box) })
					.on("submit", SpendMessage.Submitted(), { preventDefault: true })
					.children(
						FormField(h, { id: `bot-limit-${bot}`, label: "Monthly limit, in dollars" }, (attrs) =>
							Input(h, { size: "sm", style: styles.amount })
								.attrs({
									...attrs,
									inputmode: "decimal",
									autocomplete: "off",
									placeholder: "No limit",
								})
								.value(model.typed ?? offered(standing))
								.on("input", ({ value }) => SpendMessage.Typed({ text: value })),
						),
						h.p.attrs(sx(part.hint)).children(LIMIT_MEANS),
						h.div.attrs(sx(styles.row)).children(
							Button(h, { size: "sm", ...(reached ? { tone: "accent" as const } : {}) })
								.attrs({
									type: "submit",
									disabled:
										busy ||
										(!reached && (model.typed === null || model.typed.trim() === offered(standing)))
											? ""
											: undefined,
								})
								.children(busy ? "Saving…" : reached ? "Raise the limit" : "Save the limit"),
							limitOf(standing) !== null &&
								Button(h, { size: "sm", emphasis: "ghost" })
									.attrs({ type: "button", disabled: busy ? "" : undefined })
									.on("click", SpendMessage.ClickedRemove())
									.children("Remove the limit"),
						),
					),
			failed !== null && InlineNotice(h, { tone: "danger", text: failed }),
		)
	},
})
