import type { HostedBot } from "@kira/board/HostedBots"
import { Asked, BUSY, ended, failureOf, IDLE, isBusy } from "./Asked.ts"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { AsyncResult } from "effect/reactivity"
import { failureText, HostedBots, StartBotChat } from "./Kira.ts"
import { botChatHref, botsYoursHref } from "./routes.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { Select, Textarea } from "./ui/uicontext/components/FormControls.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font, space, weight } from "./ui/uicontext/components/tokens.stylex.ts"

// An automation written in plain words: the person says what it should do, and one of their own
// bots that live in Kira drafts it in a chat, saving the draft through the door as any bot does.
// The draft comes back as a new version here, for the person to read, try and turn on: a bot never
// turns one on.

const styles = stylex.create({
	section: { display: "flex", flexDirection: "column", gap: space.sm },
	heading: { margin: 0, fontSize: font.sm, fontWeight: weight.semibold },
	note: { margin: 0, fontSize: font.sm, color: color.muted },
	row: { display: "flex", alignItems: "center", gap: space.sm },
	link: { color: color.fg },
})

/** What the bot is asked: the person's words, and how to save what it drafts. */
export const draftAsk = (automation: {
	readonly id: string
	readonly title: string
	/** the newest version's number: 0 before the first */
	readonly was: number
	readonly words: string
}) =>
	[
		`Draft the automation "${automation.title}" (id ${automation.id}) from what I want it to do:`,
		"",
		automation.words.trim(),
		"",
		`Read AutomationSaveDraft with describe, and the automation with get, then save the whole definition as a new draft with was = ${automation.was}. If it's refused because a newer version was saved, read it again and save on top of that one.`,
		"Don't turn it on: I read it and turn it on myself. Tell me in a few lines what you drafted and anything you couldn't.",
	].join("\n")

/** The person's bots that can draft one: made on the host, not paused, and allowed to change things. */
export const draftingBots = (bots: ReadonlyArray<HostedBot>) =>
	bots.filter((bot) => bot.state === "ready" && bot.mayWrite && !bot.paused)

const PlainWordsMessage = UiSchema.TaggedEnum({
	Typed: { value: Schema.String },
	Picked: { bot: Schema.String },
	Clicked: {},
	Started: { chat: Schema.NullOr(Schema.String), error: Schema.NullOr(Schema.String) },
})

export const PlainWordsDraft = Html.component({
	name: "PlainWordsDraft",
	props: Schema.Struct({ id: Schema.String, title: Schema.String, was: Schema.Int }),
	model: Schema.Struct({
		words: Schema.String,
		/** the bot picked; null for the first one */
		bot: Schema.NullOr(Schema.String),
		/** starting the chat: on its way, or why it did not start */
		asked: Asked,
		/** the chat drafting it, once started */
		chat: Schema.NullOr(Schema.String),
	}),
	message: PlainWordsMessage,
	queries: { bots: { query: HostedBots, args: () => ({}) } },
}).make({
	init: () => ({ words: "", bot: null, asked: IDLE, chat: null }),
	update: ($, message) =>
		PlainWordsMessage.match(message, {
			Typed: ({ value }) => $.evolve({ words: value }),
			Picked: ({ bot }) => $.evolve({ bot }),
			Clicked: () => {
				const bots = draftingBots(Option.getOrElse(AsyncResult.value($.queries.bots), () => []))
				const bot = bots.find((each) => each.id === $.model.bot) ?? bots[0]
				if (bot === undefined || $.model.words.trim() === "" || isBusy($.model.asked)) {
					return $.model
				}
				return $.evolve({ asked: BUSY }).run(
					StartBotChat.make({
						bot: bot.id,
						text: draftAsk({
							id: $.props.id,
							title: $.props.title,
							was: $.props.was,
							words: $.model.words,
						}),
					}).pipe(
						Command.match({
							onSuccess: (chat) => PlainWordsMessage.Started({ chat: chat.id, error: null }),
							onFailure: (failure) =>
								PlainWordsMessage.Started({ chat: null, error: failureText(failure) }),
						}),
					),
				)
			},
			Started: ({ chat, error }) =>
				chat === null
					? $.evolve({ asked: ended(error) })
					: $.evolve({ asked: IDLE, chat, words: "" }),
		}),
	view: (h, model) => {
		const failed = failureOf(model.asked)
		const bots = draftingBots(Option.getOrElse(AsyncResult.value(h.queries.bots), () => []))
		const bot = bots.find((each) => each.id === model.bot) ?? bots[0]
		return h.section.attrs({ "aria-labelledby": "plain-words", ...sx(styles.section) }).children(
			h.h2.attrs({ id: "plain-words", ...sx(styles.heading) }).children("Write it in plain words"),
			model.chat !== null &&
				h.p
					.attrs(sx(styles.note))
					.children(
						`${bot?.name ?? "Your bot"} is drafting it. The draft shows here as a new version when it's saved. `,
						h.a
							.attrs({ href: botChatHref(model.chat), ...sx(styles.link) })
							.children("Open the chat"),
					),
			failed !== null && InlineNotice(h, { tone: "danger", text: failed }),
			bots.length === 0
				? h.p
						.attrs(sx(styles.note))
						.children(
							"One of your own bots can draft it from what you say: make one that may change things in ",
							h.a.attrs({ href: botsYoursHref(), ...sx(styles.link) }).children("Bots"),
							".",
						)
				: h.div.attrs(sx(styles.section)).children(
						Textarea(h)
							.attrs({
								"aria-label": "What it should do",
								rows: "4",
								placeholder:
									"Every weekday at 9, post yesterday's new issues to the team's channel.",
								value: model.words,
							})
							.on("input", ({ value }) => PlainWordsMessage.Typed({ value })),
						h.div.attrs(sx(styles.row)).children(
							bots.length > 1 &&
								Select(h, { size: "sm" })
									.attrs({ "aria-label": "Bot that drafts it" })
									.on("change", ({ value }) => PlainWordsMessage.Picked({ bot: value }))
									.children(
										bots.map((each) =>
											h.option
												.key(each.id)
												.attrs({ value: each.id, selected: each.id === bot?.id ? "" : undefined })
												.children(each.name),
										),
									),
							Button(h, { size: "sm" })
								.attrs({
									disabled: isBusy(model.asked) || model.words.trim() === "" ? "" : undefined,
								})
								.on("click", PlainWordsMessage.Clicked())
								.children(`Draft it with ${bot?.name ?? "your bot"}`),
						),
					),
		)
	},
})
