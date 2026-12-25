import type { BotChat, HostedBot } from "@kira/board/HostedBots"
import type { Connection } from "@kira/board/Connections"
import type { HeldCall } from "@kira/wire/BotApi"
import { Option } from "effect"
import type { AsyncResult } from "effect/reactivity"
import type { GroupListed } from "@kira/board/BotGroups"
import { askWords } from "./bots/Asks.ts"
import { doingOn } from "./CallReading.ts"
import { GroupsOf } from "./bots/GroupCalls.ts"
import { BotChatsMine, HostedBots, HostedBotsShared } from "./kira/HostedBots.ts"
import { waitingChats } from "./bots/NeedYou.ts"
import { botChatHref, botGroupHref } from "./routes.ts"
import type { InboxItem } from "./ui/uicontext/components/Inbox.core.ts"
import { stillOpen } from "./StillOpen.ts"

// A bot's conversation that waits on its person (a call held for their yes, a question, a secret it
// asked for, an app it offered), as one row of the inbox: what it wants
// first, and a link to the conversation, where it is answered. Worked out from how the conversations
// stand as they are read and kept nowhere, so it is gone the moment the bot goes on, or is stopped.
// One row for each conversation, however many calls it holds: fourteen rows that said "wants to"
// were fourteen too many.

/**
 * The reads that say which conversations wait: the person's bots and those shared with them, and
 * the chats with them, read only for someone who has a bot to wait on them.
 */
export const BOT_WAITS = {
	groups: { query: GroupsOf, args: () => ({}) },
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
				(read) => Option.getOrElse(stillOpen(read), () => []).length > 0,
			)
				? {}
				: undefined,
	},
}

/** A conversation that waits on its person: a chat with a bot, or a bot's place in a group. */
export interface Waiting {
	readonly chat: string
	readonly bot: string
	readonly name: string
	readonly at: number
	readonly href: string
	/** the group it is in, by its title; null for a chat of its own */
	readonly group: string | null
}

/**
 * The conversations of these bots that wait on their person, each with its bot's name: its own chats,
 * and the bot of a group that waits. A member's chat is the group's, never a row of
 * its own, so one yes is one row.
 */
export const waitingOn = (
	bots: ReadonlyArray<Pick<HostedBot, "id" | "name">>,
	chats: ReadonlyArray<BotChat>,
	groups: ReadonlyArray<GroupListed> = [],
): ReadonlyArray<Waiting> => {
	const grouped = new Set(
		groups.flatMap(({ members }) => members.flatMap(({ chat }) => chat ?? [])),
	)
	return [
		...waitingChats(bots, chats).flatMap(({ chat, name }) => {
			const found = chats.find((each) => each.id === chat)
			return found === undefined || grouped.has(found.id)
				? []
				: [
						{
							chat: found.id,
							bot: found.bot,
							name,
							at: found.updatedAt,
							href: botChatHref(found.id),
							group: null,
						},
					]
		}),
		...groups.flatMap((group) => {
			const waiting = group.members.find(
				(member) => member.standing === "waiting" && member.needs !== "yes",
			)
			return waiting === undefined || waiting.chat === null
				? []
				: [
						{
							chat: waiting.chat,
							bot: waiting.bot,
							name: waiting.name,
							at: group.updatedAt,
							href: botGroupHref(group.id),
							group: group.title,
						},
					]
		}),
	]
}

/** How many conversations wait on their person, of the bots read: none until the chats are. */
export const askingCount = (
	bots: ReadonlyArray<Pick<HostedBot, "id" | "name">>,
	chats: ReadonlyArray<BotChat> | undefined,
	groups: ReadonlyArray<GroupListed> = [],
) => (chats === undefined ? 0 : waitingOn(bots, chats, groups).length)

/** The row of a conversation that waits: no notice has such an id, which is a number. */
const BOT_ASK_ROW = "bot-ask:"
const botAskRow = (chat: string) => `${BOT_ASK_ROW}${chat}`
export const isBotAskRow = (id: string) => id.startsWith(BOT_ASK_ROW)

/** What the bot wants, said as a sentence: "Check helper wants to use Search Cloudflare docs". */
const wantsOf = (
	bot: string,
	ask: HeldCall | null | undefined,
	connections: ReadonlyArray<Pick<Connection, "id" | "server" | "label">>,
): string =>
	ask === null || ask === undefined
		? `${bot} needs you`
		: ask.on !== undefined
			? `${bot} wants to ${doingOn(ask.on).wants}`
			: // the card says "It wants to …": the row says who
				`${bot} ${askWords(ask, connections).title.replace(/^It /u, "")}`

/** What is asked first of each conversation that waits, by the conversation; none where it is not read yet. */
export type Wants = Readonly<Record<string, HeldCall | null>>

/** The rows: the oldest wait first, as what waits for a yes is listed. */
export const botAskRows = (
	waiting: ReadonlyArray<Waiting>,
	wants: Wants,
	connections: ReadonlyArray<Pick<Connection, "id" | "server" | "label">>,
): ReadonlyArray<InboxItem> =>
	waiting
		.toSorted((one, other) => one.at - other.at)
		.map(({ chat, bot, name, at, href, group }) => ({
			id: botAskRow(chat),
			title: wantsOf(name, wants[chat], connections),
			summary:
				group === null
					? "Waiting for your answer in its conversation"
					: `Waiting for your answer in “${group}”`,
			actor: { id: bot, name, kind: "agent" as const },
			href,
			at: new Date(at).toISOString(),
			read: false,
			fixed: true,
			needsYou: true,
		}))
