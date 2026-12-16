import type { BotChat, HostedBot } from "@kira/board/HostedBots"
import type { Connection } from "@kira/board/Connections"
import type { HeldCall } from "@kira/wire/BotApi"
import { Option } from "effect"
import { AsyncResult } from "effect/reactivity"
import { askWords } from "./bots/Asks.ts"
import { BotChatsMine, HostedBots, HostedBotsShared } from "./kira/HostedBots.ts"
import { waitingChats } from "./bots/NeedYou.ts"
import { botChatHref } from "./routes.ts"
import type { InboxItem } from "./ui/uicontext/components/Inbox.core.ts"

// A bot's conversation held on a call for its person's yes, as one row of the inbox: what it wants
// first, and a link to the conversation, where it is answered. Worked out from how the conversations
// stand as they are read and kept nowhere, so it is gone the moment the bot goes on, or is stopped.
// One row for each conversation, however many calls it holds: fourteen rows that said "wants to"
// were fourteen too many.

/**
 * The reads that say which conversations wait: the person's bots and those shared with them, and
 * the chats with them, read only for someone who has a bot to wait on them.
 */
export const BOT_WAITS = {
	hosted: { query: HostedBots, args: () => ({}) },
	hostedShared: { query: HostedBotsShared, args: () => ({}) },
	chats: {
		query: BotChatsMine,
		args: ({
			queries,
		}: {
			readonly queries: {
				readonly hosted: AsyncResult.AsyncResult<ReadonlyArray<unknown>, unknown>
				readonly hostedShared: AsyncResult.AsyncResult<ReadonlyArray<unknown>, unknown>
			}
		}) =>
			[queries.hosted, queries.hostedShared].some(
				(read) => Option.getOrElse(AsyncResult.value(read), () => []).length > 0,
			)
				? {}
				: undefined,
	},
}

/** How many conversations wait on their person, of the bots read: none until both are. */
export const askingCount = (
	bots: ReadonlyArray<Pick<HostedBot, "id" | "name">>,
	chats: ReadonlyArray<BotChat> | undefined,
) => (chats === undefined ? 0 : waitingOn(bots, chats).length)

/** The row of a conversation that waits: no notice has such an id, which is a number. */
const BOT_ASK_ROW = "bot-ask:"
export const botAskRow = (chat: string) => `${BOT_ASK_ROW}${chat}`
export const isBotAskRow = (id: string) => id.startsWith(BOT_ASK_ROW)

/** What the bot wants, said as a sentence: "Check helper wants to use Search Cloudflare docs". */
export const wantsOf = (
	bot: string,
	ask: HeldCall | null | undefined,
	connections: ReadonlyArray<Pick<Connection, "id" | "server">>,
): string =>
	ask === null || ask === undefined
		? `${bot} needs you`
		: // the card says "It wants to …": the row says who
			`${bot} ${askWords(ask, connections).title.replace(/^It /u, "")}`

/** What is asked first of each conversation that waits, by the conversation; none where it is not read yet. */
export type Wants = Readonly<Record<string, HeldCall | null>>

/** The conversations of these bots that wait on their person, each with its bot's name. */
export const waitingOn = (
	bots: ReadonlyArray<Pick<HostedBot, "id" | "name">>,
	chats: ReadonlyArray<BotChat>,
) =>
	waitingChats(bots, chats).flatMap(({ chat, name }) => {
		const found = chats.find((each) => each.id === chat)
		return found === undefined ? [] : [{ chat: found, name }]
	})

/** The rows: the oldest wait first, as what waits for a yes is listed. */
export const botAskRows = (
	waiting: ReadonlyArray<{ readonly chat: BotChat; readonly name: string }>,
	wants: Wants,
	connections: ReadonlyArray<Pick<Connection, "id" | "server">>,
): ReadonlyArray<InboxItem> =>
	waiting
		.toSorted((one, other) => one.chat.updatedAt - other.chat.updatedAt)
		.map(({ chat, name }) => ({
			id: botAskRow(chat.id),
			title: wantsOf(name, wants[chat.id], connections),
			summary: "Waiting for your answer in its conversation",
			actor: { id: chat.bot, name, kind: "agent" as const },
			href: botChatHref(chat.id),
			at: new Date(chat.updatedAt).toISOString(),
			read: false,
			fixed: true,
			needsYou: true,
		}))
