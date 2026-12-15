import type { GroupTurn, GroupView } from "@kira/board/BotGroups"
import * as stylex from "@stylexjs/stylex"
import { Effect, Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Head, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Asked, askedAtRest, BUSY, ended, failureOf, IDLE, isBusy } from "../Asked.ts"
import { keptDrawn } from "../Drawn.ts"
import { keptAs } from "../Drafts.ts"
import { GetMe } from "../Kira.ts"
import { botChatHref, botsGroupsHref, hostedBotHref } from "../routes.ts"
import { Page, PageColumn } from "../ui/uicontext/components/AppFrame.ts"
import { Button, ButtonLink } from "../ui/uicontext/components/Button.ts"
import { Composer } from "../ui/uicontext/components/Composer.ts"
import { ConversationViewport } from "../ui/uicontext/components/ConversationViewport.ts"
import { EmptyState } from "../ui/uicontext/components/EmptyState.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { SkeletonList } from "../ui/uicontext/components/Skeleton.ts"
import { Given } from "../WaitingMessages.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, corner, font, space } from "../ui/uicontext/components/tokens.stylex.ts"
import { SendToBot } from "./Chat.ts"
import { BotFace } from "./Face.ts"
import { AnswerPass, GroupOf, PutAwayGroup, SayToGroup } from "./GroupCalls.ts"
import { GroupCards } from "./GroupCards.ts"
import { GroupWaiting } from "./GroupWaiting.ts"
import { GroupRound } from "./GroupRound.ts"
import {
	busyWords,
	sentTo,
	speakerOf,
	standingFace,
	standingWords,
	wasSent,
} from "./GroupRounds.ts"
import { NOT_SENT, Send, sendEnded, sendOutcome } from "./Send.ts"
import { turnLook } from "./TurnView.ts"

// A group conversation: two to six of a person's own bots, talked to from one page, read as one
// conversation. What the person writes goes to one bot, the one chosen or named, or the lead; what
// it answers is under it, with its face and its name. One bot answers at a time: the box says who,
// and what is written meanwhile waits for it, listed above the box. A bot may suggest another answers next: only a press on that sends anything.

/** The page is too narrow for the bots' names beside their faces. */
const NAMELESS = "@container page (max-width: 820px)"

const styles = stylex.create({
	members: {
		display: "flex",
		alignItems: "center",
		gap: space.xs,
		margin: 0,
		padding: 0,
		minWidth: 0,
		listStyle: "none",
	},
	member: {
		display: "inline-flex",
		alignItems: "center",
		gap: space.xs,
		paddingInline: space.xs,
		paddingBlock: space.xxs,
		borderRadius: corner.control,
		fontSize: font.sm,
		color: { default: color.muted, ":hover": color.fg },
		backgroundColor: { default: "transparent", ":hover": color.hover },
		textDecoration: "none",
		whiteSpace: "nowrap",
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	// as tall as its link: a line box around it would set it off the title's line
	memberItem: { display: "flex" },
	memberName: { display: { default: "inline", [NAMELESS]: "none" } },
	memberState: { color: color.faint },
	unread: { paddingBlock: 16, paddingInline: 16 },
	viewport: {
		flexGrow: 1,
		minHeight: 0,
		display: "flex",
		flexDirection: "column",
	},
	dock: {
		display: "flex",
		flexDirection: "column",
		gap: space.sm,
		flexShrink: 0,
		maxInlineSize: 760,
		marginInline: "auto",
		inlineSize: "100%",
		paddingInline: space.xl,
		paddingBlockEnd: space.lg,
		boxSizing: "border-box",
	},
	note: { margin: 0, fontSize: font.sm, color: color.muted, lineHeight: 1.5 },
	card: {
		display: "flex",
		flexDirection: "column",
		gap: space.sm,
		padding: space.lg,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: corner.card,
		backgroundColor: color.panel,
	},
	suggestion: { margin: 0, fontSize: font.base, lineHeight: 1.5, overflowWrap: "anywhere" },
	actions: { display: "flex", justifyContent: "flex-end", gap: space.sm },
})

const PageMessage = UiSchema.TaggedEnum({
	SentMessage: {
		text: Schema.String,
		to: Schema.NullOr(Schema.String),
		request: Schema.String,
	},
	PickedBot: { bot: Schema.String },
	/** a message that waited was taken back: its words go back in the box */
	TookBack: { given: Given },
	SentTo: { request: Schema.String, error: Schema.NullOr(Schema.String) },
	RequestedStop: { chat: Schema.String },
	ClickedPass: { seq: Schema.Int, yes: Schema.Boolean },
	ClickedPutAway: {},
	Settled: { error: Schema.NullOr(Schema.String) },
})

const settled = Command.match({
	onSuccess: () => PageMessage.Settled({ error: null }),
	onFailure: (error: string) => PageMessage.Settled({ error }),
})

/** One group's page. */
export const BotGroupPage = Html.component({
	name: "BotGroupPage",
	props: Schema.Struct({ id: Schema.String }),
	model: Schema.Struct({
		/** the message being sent from the composer, which keeps it until this says it went */
		send: Send,
		/** the bot picked or last written to from here; null: the last one the group was written to */
		to: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
		/** words taken back, for the composer to put in its box */
		given: Schema.NullOr(Given).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
		/** how many were sent from here: each brings the newest into view */
		sends: Schema.Int,
		/** a suggestion answered, the group put away, or a bot stopped: on its way, or why not */
		asked: Asked,
	}),
	message: PageMessage,
	queries: {
		group: { query: GroupOf, args: ({ props }) => ({ id: props.id }) },
		me: { query: GetMe, args: () => ({}) },
	},
	restore: (model) => ({ ...model, send: NOT_SENT, asked: askedAtRest(model.asked) }),
}).make({
	init: () => ({ send: NOT_SENT, to: null, given: null, sends: 0, asked: IDLE }),
	head: ($) => [
		Head.title(Option.getOrUndefined(AsyncResult.value($.queries.group))?.title ?? "Group"),
	],
	update: ($, message) =>
		PageMessage.match(message, {
			SentMessage: ({ text, to, request }) =>
				$.evolve({
					asked: IDLE,
					to,
					send: { _tag: "Pending", request },
					sends: (sends) => sends + 1,
				}).run(
					SayToGroup.make({ id: $.props.id, text, to }).pipe(
						Command.match({
							onSuccess: () => PageMessage.SentTo({ request, error: null }),
							onFailure: (error: string) => PageMessage.SentTo({ request, error }),
						}),
					),
				),
			PickedBot: ({ bot }) => $.evolve({ to: bot }),
			TookBack: ({ given }) => $.evolve({ given }),
			SentTo: ({ request, error }) => $.evolve({ send: sendEnded(request, error) }),
			RequestedStop: ({ chat }) =>
				$.evolve({ asked: BUSY }).run(SendToBot.make({ id: chat, text: null }).pipe(settled)),
			ClickedPass: ({ seq, yes }) =>
				isBusy($.model.asked)
					? $.model
					: $.evolve({ asked: BUSY }).run(
							AnswerPass.make({ id: $.props.id, seq, yes }).pipe(settled),
						),
			ClickedPutAway: () =>
				isBusy($.model.asked)
					? $.model
					: $.evolve({ asked: BUSY }).run(PutAwayGroup.make({ id: $.props.id }).pipe(settled)),
			Settled: ({ error }) => $.evolve({ asked: error === null ? IDLE : ended(error) }),
		}),
	view: keptDrawn((h, model) => {
		const group = Option.getOrUndefined(AsyncResult.value(h.queries.group))
		if (group === undefined) {
			return Page(
				h,
				{ trail: [{ label: "Groups", href: botsGroupsHref() }, { label: "Group" }] },
				PageColumn(
					h,
					{ style: styles.unread },
					AsyncResult.isFailure(h.queries.group)
						? EmptyState(h, {
								title: "There's no such group",
								hint: "Its address may be wrong, or it's someone else's.",
								placement: "page",
								actions: ButtonLink(h, botsGroupsHref(), { size: "sm" }).children("Your groups"),
							})
						: SkeletonList(h, { label: "Reading the group", shape: "rows" }),
				),
			)
		}
		const failed = failureOf(model.asked)
		const speaking = speakerOf(group)
		const busy = busyWords(group)
		const lead = group.members.find((member) => member.bot === group.lead)
		// the next words go to the bot the last ones went to; the lead, before any
		const to =
			group.members.find(
				(member) => member.bot === (model.to ?? group.turns.filter(wasSent).map(sentTo).at(-1)),
			) ?? lead
		// the lead first: it answers where nobody is chosen or named
		const inOrder = [
			...(lead === undefined ? [] : [lead]),
			...group.members.filter((member) => member.bot !== group.lead),
		]
		return Page(
			h,
			{
				contained: true,
				trail: [{ label: "Groups", href: botsGroupsHref() }, { label: group.title }],
				beside: h.ul.attrs({ "aria-label": "Its bots", ...sx(styles.members) }).children(
					group.members.map((member) =>
						h.li
							.key(member.bot)
							.attrs(sx(styles.memberItem))
							.children(
								h.a
									.attrs({
										// its own conversation here, with what only its page has, once there is one
										href:
											member.chat === null ? hostedBotHref(member.bot) : botChatHref(member.chat),
										"aria-label": `${member.name}, ${standingWords(member)}`,
										title: `${member.name}, ${standingWords(member)}`,
										...sx(styles.member),
									})
									.children(
										BotFace(h, {
											bot: { id: member.bot, emoji: member.emoji },
											size: "sm",
											state: standingFace(member),
										}),
										h.span.attrs(sx(styles.memberName)).children(member.name),
										// said in words where there is room, not only by its face: the ones that need a look
										(member.failure !== null ||
											member.standing === "waiting" ||
											member.standing === "working") &&
											h.span
												.attrs(sx(styles.memberName, styles.memberState))
												.children(`· ${standingWords(member)}`),
									),
							),
					),
				),
				actions: group.archived
					? h.span.attrs(sx(styles.note)).children("Put away")
					: Button(h, { size: "sm", emphasis: "ghost" })
							.on("click", PageMessage.ClickedPutAway())
							.children("Put away"),
			},
			h.div.attrs(sx(styles.viewport)).children(
				ConversationViewport(h, {
					key: group.id,
					props: {
						label: `Group: ${group.title}`,
						...(model.sends === 0 ? {} : { latest: String(model.sends) }),
					},
					slots: {
						content: h.div.attrs(sx(turnLook.transcript)).children(
							// a bot that could not start says why, where its answer would be
							group.members.map((member) =>
								member.failure === null
									? null
									: InlineNotice(h, {
											tone: "danger",
											text: `${member.name} couldn't start: ${member.failure}`,
										}),
							),
							group.turns.length === 0 &&
								h.p
									.attrs(sx(styles.note))
									.children(
										"Each bot answers with its own memory, one at a time. With each message a bot is told what was said here since it last spoke. None starts another unless you say so.",
									),
							group.turns.map((turn) =>
								wasSent(turn)
									? GroupRound(h, {
											key: `round:${turn.seq}`,
											props: { group: group.id, seq: turn.seq },
										})
									: suggestionView(h, group, turn, busy !== null || group.waiting.length > 0),
							),
						),
					},
				}),
			),
			h.div.attrs(sx(styles.dock)).children(
				group.members.map(
					(member) =>
						member.chat !== null &&
						!group.archived &&
						GroupCards(h, {
							key: `cards:${member.chat}`,
							props: { chat: member.chat, bot: member.bot, name: member.name },
						}),
				),
				failed !== null && InlineNotice(h, { tone: "danger", text: failed }),
				!group.archived &&
					GroupWaiting(h, {
						key: `waiting:${group.id}`,
						props: { group: group.id },
						onEmit: ({ given }) => PageMessage.TookBack({ given }),
					}),
				!group.archived &&
					Composer(h, {
						key: group.id,
						props: {
							label: "Write to the group",
							agentId: `bot-group-composer:${group.id}`,
							...keptAs(h.queries.me, `bot-group:${group.id}`),
							placeholder:
								busy ??
								(to === undefined ? "Write to the group…" : `Write to ${to.name}, or @ another…`),
							mentionables: group.members.map((member) => ({
								id: member.bot,
								name: member.name,
								kind: "agent" as const,
							})),
							modes: inOrder.map((member) => ({ id: member.bot, label: `To ${member.name}` })),
							...(to === undefined ? {} : { mode: to.bot }),
							modesLabel: "Who answers",
							// a bot resting on its person is stopped from its card, not here
							running: speaking?.standing === "working",
							stopLabel: "Stop now",
							busy: busy !== null,
							given: model.given,
							hints: false,
							autoFocus: "fine",
							dictation: true,
							outcome: sendOutcome(model.send),
						},
						onEmit: (event) =>
							event._tag === "Sent"
								? PageMessage.SentMessage({
										text: event.text,
										// the first one the words name; else who is picked
										to: event.mentions?.[0]?.id ?? event.mode,
										request: event.request ?? "",
									})
								: event._tag === "PickedMode"
									? PageMessage.PickedBot({ bot: event.mode })
									: event._tag === "RequestedStop" &&
										  speaking !== undefined &&
										  speaking.chat !== null
										? PageMessage.RequestedStop({ chat: speaking.chat })
										: undefined,
					}),
			),
		)
	}),
})

/** A bot's suggestion that another answers next: a card with a yes and a no, or how it was answered. */
const suggestionView = (
	h: Html.H<typeof PageMessage.Type>,
	group: GroupView,
	turn: Extract<GroupTurn, { readonly _tag: "PassOffered" | "PassDeclined" }>,
	shut: boolean,
) => {
	const nameOf = (bot: string) =>
		group.members.find((member) => member.bot === bot)?.name ?? "A bot"
	const from = nameOf(turn.from)
	const to = nameOf(turn.to)
	return turn._tag === "PassDeclined"
		? h.p
				.key(`pass:${turn.seq}`)
				.attrs(sx(styles.note))
				.children(`You passed on ${from}'s suggestion that ${to} answers.`)
		: h.div
				.key(`pass:${turn.seq}`)
				.attrs({
					role: "group",
					"aria-label": `${from} suggests ${to}`,
					...sx(styles.card),
				})
				.children(
					h.p
						.attrs(sx(styles.suggestion))
						.children(`${from} suggests that ${to} answers next: ${turn.note}`),
					h.p
						.attrs(sx(styles.note))
						.children(
							"Nothing is sent until you say yes: what is sent is marked as another bot's words.",
						),
					h.div.attrs(sx(styles.actions)).children(
						Button(h, { size: "sm", emphasis: "ghost" })
							.on("click", PageMessage.ClickedPass({ seq: turn.seq, yes: false }))
							.children("No"),
						Button(h, { size: "sm" })
							.disabled(shut)
							.on("click", PageMessage.ClickedPass({ seq: turn.seq, yes: true }))
							.children(`Let ${to} answer`),
					),
				)
}
