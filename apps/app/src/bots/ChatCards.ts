import type { CodeEvent } from "@kira/board/CodeFeed"
import * as stylex from "@stylexjs/stylex"
import { Option } from "effect"
import type { AsyncResult } from "effect/reactivity"
import type { Html } from "effect/ui/html"
import { ApprovalCards } from "../ApprovalCards.ts"
import { AsksRoom } from "../AsksRoom.ts"
import { readFailed } from "../Kira.ts"
import { only } from "../ui/uicontext/components/Emit.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, corner, font, space } from "../ui/uicontext/components/tokens.stylex.ts"
import { BotAsks, botWait } from "./Asks.ts"
import { botFileHref, madeWords, sizeWord } from "./Chat.ts"
import type { BotFile } from "./Chat.ts"
import { ConnectionOfferCards } from "./ConnectionOffers.ts"
import { HandoffCards } from "./Handoffs.ts"
import { HelperCards } from "./Helpers.ts"
import { SecretAskCards } from "./SecretAsks.ts"
import { Suggestions } from "./Suggestions.ts"
import { stillOpen } from "../StillOpen.ts"

// What a bot's chat holds for its person, over the box they write in: the files it made, what it
// handed on, and what waits for a yes or a secret. A bot's own chat and a group's page show the same.

const cardLook = stylex.create({
	note: { margin: 0, fontSize: font.sm, color: color.muted },
	files: {
		display: "flex",
		flexWrap: "wrap",
		gap: space.sm,
		margin: 0,
		marginBlockEnd: space.sm,
		padding: 0,
		listStyle: "none",
	},
	file: {
		display: "inline-flex",
		alignItems: "baseline",
		gap: space.sm,
		paddingBlock: space.xs,
		paddingInline: space.sm,
		borderRadius: corner.control,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		color: color.fg,
		fontSize: font.sm,
		textDecoration: "none",
	},
	fileName: { fontWeight: 500 },
	withPicture: { flexWrap: "wrap", maxWidth: 280 },
	picture: { flexBasis: "100%", minWidth: 0, maxWidth: "100%", borderRadius: corner.control },
})

interface ChatCardsOptions<M, E> {
	readonly chat: string
	readonly bot: string
	readonly name: string
	readonly files: AsyncResult.AsyncResult<ReadonlyArray<BotFile>, E>
	/** its bot is retired or deleted: the chat is read, and nothing in it answered */
	readonly over: boolean
	/** its turn rests on a yes the agents' host waits for */
	readonly asked: boolean
	readonly events: ReadonlyArray<CodeEvent>
	/** kira's board says the chat waits on its person: said when the question can't be shown */
	readonly waiting: boolean
	/** the bot hears its person's answer in the chat, as if they had said it */
	readonly onTold: (words: string) => M
}

export const chatCards = <M, E>(h: Html.H<M>, options: ChatCardsOptions<M, E>) => {
	const { chat, bot, name, files, over, asked, waiting, onTold } = options
	const made = Option.getOrElse(stillOpen(files), () => [])
	return [
		// what it made is never shown as nothing when it only can't be read
		readFailed(files) &&
			h.p
				.attrs({ role: "status", ...sx(cardLook.note) })
				.children(`Couldn't read the files ${name} made just now.`),
		made.length > 0 &&
			h.ul.attrs({ "aria-label": `Files ${name} made`, ...sx(cardLook.files) }).children(
				made.map((file) =>
					h.li.key(file.id).children(
						h.a
							.attrs({
								href: botFileHref(chat, file.id),
								download: file.name,
								"aria-label": `Download ${file.name}, ${sizeWord(file.size)}`,
								...sx(cardLook.file, file.made !== undefined && cardLook.withPicture),
							})
							.children(
								file.made !== undefined &&
									h.img.attrs({
										src: botFileHref(chat, file.id),
										alt: "",
										loading: "lazy",
										...sx(cardLook.picture),
									}),
								h.span.attrs(sx(cardLook.fileName)).children(file.name),
								h.span.attrs(sx(cardLook.note)).children(sizeWord(file.size)),
								file.made !== undefined &&
									h.span.attrs(sx(cardLook.note)).children(madeWords(file.made)),
							),
					),
				),
			),
		// what it handed to other bots of its person's, each with its face and a link to its run
		HandoffCards(h, { key: `handoffs:${chat}`, props: { id: chat } }),
		// the helpers it split its work among, each with how it stands, and a way to stop them all
		HelperCards(h, { key: `helpers:${chat}`, props: { id: chat } }),
		// what it suggests: added or dismissed here. In any chat with it, as a check-in has one of
		// its own until its person has a conversation with the bot
		!over && Suggestions(h, { key: `suggestions:${chat}`, props: { bot } }),
		!over &&
			AsksRoom(h, {
				key: "asks-room",
				slots: {
					cards: [
						// what the host holds its run for a yes on: read while the turn rests on one
						(asked || waiting) &&
							BotAsks(h, {
								key: `host-asks:${chat}`,
								props: { id: chat, bot, name, ...botWait(options.events, waiting) },
							}),
						// what it holds for its person's yes, answered here, where it asked
						ApprovalCards(h, {
							key: `asks:${chat}`,
							props: { whenNone: null, chat: { id: chat, bot } },
							// the bot hears its person's answer in the chat, as if they had said it
							onEmit: only({
								Answered: ({ tell }) => onTold(tell),
							}),
						}),
						// what the bot asked its person for, a secret: said where it would go; the bot hears the answer
						SecretAskCards(h, {
							key: `secrets:${chat}`,
							props: { bot, name },
							onEmit: only({
								Answered: ({ tell }) => onTold(tell),
							}),
						}),
						// the apps it offered to use: connected here, or not now; the bot hears the answer
						ConnectionOfferCards(h, {
							key: `offers:${chat}`,
							props: { bot, name },
							onEmit: only({
								Answered: ({ tell }) => onTold(tell),
							}),
						}),
					],
				},
			}),
	]
}
