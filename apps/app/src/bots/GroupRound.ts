import { lookingOf, lookingSource } from "../Looking.ts"
import { chatLifeOf } from "@kira/board/HostedBots"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { heardIn, turnsOf, withAnswers } from "../CodeRun.ts"
import { nowOf, nowSource } from "../Now.ts"
import { BotChatCosts, BotChatGet, GetMe, keyPrefixes, RetryBotChat, settledAs } from "../Kira.ts"
import { BotChatMadeOf } from "../kira/ChatMade.ts"
import { ApprovalsPastOf } from "../kira/Notices.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, font } from "../ui/uicontext/components/tokens.stylex.ts"
import { ChatFeedOf } from "./Chat.ts"
import { GroupOf } from "./GroupCalls.ts"
import { begunBy, roundsOf, saidAgain, sentTo, wasSent } from "./GroupRounds.ts"
import type { Sent } from "./GroupRounds.ts"
import { askedOf, doorAnswers, madeBy } from "./Made.ts"
import {
	answererView,
	openingLabel,
	openingView,
	shownTurns,
	turnLook,
	turnView,
} from "./TurnView.ts"
import type { Opening } from "./TurnView.ts"
import { stillOpen } from "../StillOpen.ts"

// One round of a group: what its person wrote, to whom, and under it what that bot did and said,
// read from the bot's own chat. Rounds with one bot read the one feed: it is asked for once.

const styles = stylex.create({
	note: { margin: 0, fontSize: font.sm, color: color.muted },
})

const RoundMessage = UiSchema.TaggedEnum({
	ClickedRetry: {},
	Settled: { reason: Schema.NullOr(Schema.String) },
})

export const GroupRound = Html.component({
	name: "GroupRound",
	props: Schema.Struct({ group: Schema.String, seq: Schema.Int }),
	model: Schema.Struct({ error: Schema.NullOr(Schema.String) }),
	message: RoundMessage,
	reads: { looking: lookingSource, now: nowSource },
	queries: {
		group: { query: GroupOf, args: ({ props }) => ({ id: props.group }) },
		me: { query: GetMe, args: () => ({}) },
		approvals: { query: ApprovalsPastOf, args: () => ({ take: 50 }) },
		chat: {
			query: BotChatGet,
			args: ({ props, queries }) => {
				const group = Option.getOrUndefined(stillOpen(queries.group))
				const turn = group?.turns.find((each) => each.seq === props.seq)
				const bot = turn !== undefined && wasSent(turn) ? sentTo(turn) : undefined
				const chat = group?.members.find((member) => member.bot === bot)?.chat ?? null
				return chat === null ? undefined : { id: chat }
			},
		},
		costs: {
			query: BotChatCosts,
			args: ({ queries }) => {
				const chat = Option.getOrUndefined(stillOpen(queries.chat))
				return chat === undefined ? undefined : { id: chat.id }
			},
		},
		// a chat whose run hasn't started has nothing to follow: it is read again until it has
		feed: {
			query: ChatFeedOf,
			args: ({ queries }) => {
				const chat = Option.getOrUndefined(stillOpen(queries.chat))
				return chat === undefined || chat.run === null ? undefined : { id: chat.id }
			},
			restore: false,
			dropPrevious: true,
		},
		made: {
			query: BotChatMadeOf,
			args: ({ queries }) => {
				const chat = Option.getOrUndefined(stillOpen(queries.chat))
				const asked = askedOf(doorAnswers(heardIn(queries.feed).events))
				return chat === undefined || asked === undefined ? undefined : { id: chat.id, asked }
			},
		},
	},
}).make({
	init: () => ({ error: null }),
	update: ($, message) =>
		RoundMessage.match(message, {
			ClickedRetry: () => {
				const chat = Option.getOrUndefined(stillOpen($.queries.chat))
				return chat === undefined
					? $.model
					: $.evolve({ error: null }).run(
							RetryBotChat.make({ id: chat.id }).pipe(
								settledAs((reason) => RoundMessage.Settled({ reason })),
							),
						)
			},
			Settled: ({ reason }) => $.evolve({ error: reason }),
		}),
	view: (h, model) => {
		const group = Option.getOrUndefined(stillOpen(h.queries.group))
		const sent = (group?.turns ?? []).filter(wasSent)
		const turn = sent.find((each) => each.seq === h.props.seq)
		const member =
			turn === undefined ? undefined : group?.members.find((each) => each.bot === sentTo(turn))
		if (group === undefined || turn === undefined || member === undefined) {
			return h.div.attrs({ hidden: "" })
		}
		const { bot, name } = member
		const answerer = { bot: { id: bot, emoji: member.emoji }, name }
		const toIt = sent.filter((each) => sentTo(each) === bot)
		const openingOf = (each: Sent): Opening =>
			each._tag === "Said"
				? {
						_tag: "Wrote",
						to: name,
						words: each.text,
						picked: each.picked,
						again: saidAgain(sent, each),
					}
				: {
						_tag: "Suggested",
						to: name,
						by: group.members.find((other) => other.bot === each.from)?.name ?? "a bot",
					}
		const { events, preview, lost, gone } = heardIn(h.queries.feed)
		const unheard = lost
			? `Can't hear ${name} right now. kira keeps trying.`
			: gone
				? `The agent service no longer has ${name}'s part of this conversation.`
				: null
		const turns = withAnswers(
			turnsOf(events, preview, undefined, "a bot's chat"),
			events,
			Option.getOrElse(stillOpen(h.queries.approvals), () => []),
		)
		const rounds = roundsOf(toIt, turns)
		const round = rounds.get(turn.seq) ?? []
		const chat = Option.getOrUndefined(stillOpen(h.queries.chat))
		if (chat === undefined || round.length === 0) {
			const life = chat === undefined ? undefined : chatLifeOf(chat)
			// the newest message to it, while it answers: the feed tells of it a little later
			const coming = group.speaking === bot && toIt.at(-1)?.seq === turn.seq
			return h.article
				.attrs({
					"aria-label": openingLabel(openingOf(turn)),
					...sx(turnLook.turn),
				})
				.children(
					openingView(h, openingOf(turn)),
					answererView(h, answerer, coming ? "thinking" : "idle"),
					life?._tag === "NotStarted"
						? InlineNotice(h, {
								tone: "danger",
								text: model.error ?? life.why,
								...(lookingOf(h)
									? {}
									: {
											action: Button(h, { size: "sm" })
												.on("click", RoundMessage.ClickedRetry())
												.children("Try again"),
										}),
							})
						: h.p
								.attrs({ role: "status", ...sx(styles.note) })
								.children(
									unheard ??
										(coming
											? life?._tag === "Starting"
												? `Starting ${name}…`
												: `${name} is answering…`
											: events.length === 0
												? "Reading the answer…"
												: `${name} has no answer to this.`),
								),
				)
		}
		const answers = doorAnswers(events)
		const inKira = Option.getOrElse(stillOpen(h.queries.made), () => [])
		const costs = Option.getOrElse(stillOpen(h.queries.costs), () => [])
		// the message over each round's first turn, by that turn
		const openings = new Map(
			toIt.flatMap((each) => {
				const first = begunBy(each, rounds.get(each.seq) ?? [])
				return first === undefined ? [] : [[first.id, openingOf(each)] as const]
			}),
		)
		// the whole chat's, though one round is drawn: every round of it keeps the same ones
		const shown = shownTurns(events, turns, {
			tools: new Map(events.map((event) => [event.id, event.tool])),
			costs,
			madeOf: (calls) => madeBy(inKira, answers, calls),
			answerer,
			openings,
			groupChat: chat.id,
		})
		const here = new Set(round.map((each) => each.id))
		return h.div.attrs(sx(turnLook.turn)).children(
			shown
				.filter((each) => here.has(each.id))
				.map((each) =>
					h.lazy(
						turnView,
						each,
						chat.id,
						each.id === turns.at(-1)?.id,
						keyPrefixes(h.queries.me),
						!group.archived && !lookingOf(h),
						undefined,
						undefined,
						undefined,
						undefined,
						undefined,
						undefined,
						undefined,
						each.turn.state === "running" ? nowOf(h) : null,
					),
				),
			unheard !== null && h.p.attrs({ role: "status", ...sx(styles.note) }).children(unheard),
		)
	},
})
