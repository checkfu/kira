import { ownKeysOf, ownKeysQuery } from "../OwnKeysHere.ts"
import type { HostedBot } from "@kira/board/HostedBots"
import { Effect, Option, Schema } from "effect"
import { Command, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { AppCommand } from "../AppCommand.ts"
import { nextWanted } from "../CodeKeys.ts"
import { BotChatsMine, HostedBots, HostedBotsShared } from "../Kira.ts"
import { BOT_ACTS, BOT_NUMBERS, BotAct, onPageActAsked } from "../PageActs.ts"
import { lookingOf, lookingSource } from "../Looking.ts"
import { AppRoute } from "../routes.ts"
import { ownPresses } from "../ui/uicontext/components/OwnKeys.ts"
import { pageKeys } from "../ui/uicontext/components/PageKeys.ts"
import { showToast, ToastProvider } from "../ui/uicontext/components/Toast.ts"
import { SendToBot } from "./Chat.ts"
import { botsListed, sessionStanding } from "./Sidebar.ts"
import type { BotListed } from "./Sidebar.ts"
import { stillOpen } from "../StillOpen.ts"

// Bots' keys, on every page of Bots: a bot by its place in the list, the next that needs you, its
// box, and Escape twice to stop it. The rows are PageActs.ts's. It draws nothing.

/**
 * Puts the caret in the box of the bot that is open, after what is written there. The box is another
 * component's, and a ref finds only its own component's elements, so it is looked for in the page.
 */
const FocusComposer = AppCommand.make("FocusBotComposer", { args: {} }, () =>
	Effect.sync(() => {
		document.querySelector<HTMLTextAreaElement>("main textarea")?.focus()
	}),
)

/** Where a bot opens: the person's conversation with it, or its page until there is one. */
const botRoute = ({ bot, sessions }: Pick<BotListed, "bot" | "sessions">, write = false) => {
	const search = write ? { write: "1" as const } : {}
	const conversation = sessions.find((chat) => chat.main === true)
	return conversation === undefined
		? AppRoute.HostedBot({ params: { id: bot.id }, search })
		: AppRoute.BotChat({ params: { id: conversation.id }, search })
}

const BotKeysMessage = UiSchema.TaggedEnum({
	Pressed: { act: BotAct },
	/** chosen in Search, where an act that comes to nothing says so */
	Asked: { act: BotAct },
	/** a number: the bot at that place, counted from one */
	Numbered: { place: Schema.Int },
	Stopped: { reason: Schema.NullOr(Schema.String) },
})

export const BotKeys = Html.component({
	name: "BotKeys",
	model: Schema.Struct({}),
	props: Schema.Struct({
		/** the bot whose own page is open, if one is */
		bot: Schema.NullOr(Schema.String),
		home: Schema.Boolean,
		/** the open conversation, if one is */
		chat: Schema.NullOr(Schema.String),
	}),
	message: BotKeysMessage,
	reads: { looking: lookingSource },
	queries: {
		preferences: ownKeysQuery,
		bots: { query: HostedBots, args: () => ({}) },
		shared: { query: HostedBotsShared, args: () => ({}) },
		chats: { query: BotChatsMine, args: () => ({}) },
	},
}).make({
	init: () => ({}),
	subscriptions: ($) => {
		const count =
			Option.getOrElse(stillOpen($.queries.bots), () => []).length +
			Option.getOrElse(stillOpen($.queries.shared), () => []).length
		return [
			pageKeys(
				ownPresses(ownKeysOf($), [
					...BOT_ACTS.map(({ id, press, shortcut }) => ({
						...press,
						id: shortcut,
						message: BotKeysMessage.Pressed({ act: id }),
					})),
					// only as many as there are bots: the other numbers stay the browser's
					...BOT_NUMBERS.slice(0, count).map((place) => ({
						key: String(place),
						mod: true,
						whileTyping: true,
						message: BotKeysMessage.Numbered({ place }),
					})),
				]),
			),
			onPageActAsked((asked) =>
				asked._tag === "Bots" ? BotKeysMessage.Asked({ act: asked.act }) : undefined,
			),
		]
	},
	update: ($, message) => {
		const chats = Option.getOrElse(stillOpen($.queries.chats), () => [])
		// the sidebar's order, group by group: a number opens the bot a person sees at that place
		const named = (bots: ReadonlyArray<HostedBot>) =>
			botsListed(bots, chats).map((listed) => ({ listed, title: listed.bot.name }))
		const listed = [
			...named(Option.getOrElse(stillOpen($.queries.bots), () => [])),
			...named(Option.getOrElse(stillOpen($.queries.shared), () => [])),
		].map((each) => ({ ...each.listed, id: each.listed.bot.id }))
		const open = $.props.bot ?? chats.find((chat) => chat.id === $.props.chat)?.bot ?? null
		const says = (title: string, variant: "neutral" | "danger" = "neutral") =>
			$.send(ToastProvider, showToast({ id: "bots:key", title, variant }))
		const opens = (bot: BotListed) =>
			$.run(Router.push(AppRoute, botRoute(bot)).pipe(Command.asNoop))
		const does = (act: BotAct, asked: boolean) => {
			switch (act) {
				case "needs": {
					const bot = nextWanted(listed, open, (each) => each.tone !== "plain")
					return bot === undefined ? says("No bot needs you.") : opens(bot)
				}
				case "write": {
					if (open === null || lookingOf($)) {
						return $.model
					}
					if ($.props.bot !== null) {
						const bot = listed.find((each) => each.id === open)
						if (bot === undefined) {
							return $.model
						}
						const to = botRoute(bot, true)
						if (!$.props.home || to._tag === "BotChat") {
							return $.run(Router.push(AppRoute, to).pipe(Command.asNoop))
						}
					}
					return $.run(Command.asNoop(FocusComposer.make({})))
				}
				case "stop": {
					const chat = chats.find((each) => each.id === $.props.chat)
					const status = chat === undefined ? undefined : sessionStanding(chat)?.status
					return chat !== undefined && (status === "running" || status === "waiting")
						? $.run(
								SendToBot.make({ id: chat.id, text: null }).pipe(
									Command.match({
										onSuccess: () => BotKeysMessage.Stopped({ reason: null }),
										onFailure: (reason: string) => BotKeysMessage.Stopped({ reason }),
									}),
								),
							)
						: // Escape twice says nothing where there is nothing to stop: it is pressed for other things too
							asked
							? says("The bot isn't working.")
							: $.model
				}
			}
		}
		return BotKeysMessage.match(message, {
			Pressed: ({ act }) => does(act, false),
			Asked: ({ act }) => does(act, true),
			Numbered: ({ place }) => {
				const bot = listed[place - 1]
				return bot === undefined ? $.model : opens(bot)
			},
			Stopped: ({ reason }) => (reason === null ? $.model : says(reason, "danger")),
		})
	},
	view: (h) => h.span.attrs({ hidden: "" }),
})
