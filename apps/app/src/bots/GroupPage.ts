import { GroupTo } from "@kira/board/BotGroups"
import { lookingOf, lookingSource, lookingWords } from "../Looking.ts"
import type { GroupTurn, GroupView } from "@kira/board/BotGroups"
import * as stylex from "@stylexjs/stylex"
import { skillCommands } from "./SkillCommands.ts"
import { Effect, Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Head, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Asked, askedAtRest, BUSY, ended, failureOf, IDLE, isBusy } from "../Asked.ts"
import { keptDrawn } from "../Drawn.ts"
import { keptAs } from "../Drafts.ts"
import { SkillsOf, GetMe, HostedBots } from "../Kira.ts"
import { AppRoute, botChatHref, hostedBotHref } from "../routes.ts"
import { Page, PageColumn } from "../ui/uicontext/components/AppFrame.ts"
import { Button, ButtonLink } from "../ui/uicontext/components/Button.ts"
import { Composer } from "../ui/uicontext/components/Composer.ts"
import { ConversationViewport } from "../ui/uicontext/components/ConversationViewport.ts"
import { EmptyState } from "../ui/uicontext/components/EmptyState.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { SkeletonList } from "../ui/uicontext/components/Skeleton.ts"
import { Dialog, DialogBody } from "../ui/uicontext/components/Dialog.ts"
import { only } from "../ui/uicontext/components/Emit.ts"
import { Menu } from "../ui/uicontext/components/Menu.ts"
import { onNarrow } from "../Narrow.ts"
import { groupMenu } from "./GroupMenu.ts"
import { Checkbox } from "../ui/uicontext/components/Checkbox.ts"
import { Given } from "../WaitingMessages.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, corner, font, space } from "../ui/uicontext/components/tokens.stylex.ts"
import { ASIDE_NOT_HERE, isAside } from "./Aside.ts"
import { ConversationOpened } from "./ConversationOpened.ts"
import { SendToBot } from "./Chat.ts"
import { BotFace } from "./Face.ts"
import {
	AddGroupMember,
	AnswerPass,
	GiveToBot,
	GroupAfterRemoval,
	GroupOf,
	PutAwayGroup,
	RemoveGroupMember,
	SayToGroup,
} from "./GroupCalls.ts"
import { GroupCards } from "./GroupCards.ts"
import { GroupWaiting } from "./GroupWaiting.ts"
import { GroupRound } from "./GroupRound.ts"
import { GroupSettings } from "./GroupSettings.ts"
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
import { stillOpen } from "../StillOpen.ts"

// A group conversation: two to six of a person's own bots, talked to from one page, read as one
// conversation. What the person writes goes to the bots chosen or named, or as the group says; what
// each answers is under it, with its face and its name. One bot answers at a time: the box says who,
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
	unheard: {
		display: "flex",
		alignItems: "center",
		justifyContent: "flex-end",
		gap: space.xs,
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

export const PageMessage = UiSchema.TaggedEnum({
	SentMessage: {
		text: Schema.String,
		to: Schema.NullOr(GroupTo),
		request: Schema.String,
	},
	/** the same words go to another bot than kira picked, or to one where nobody had them */
	SentOn: { turn: Schema.Int, bot: Schema.String },
	SucceededSentOn: {},
	FailedSentOn: { error: Schema.String },
	OpenedSettings: { open: Schema.Boolean },
	PickedBot: { bot: Schema.String },
	/** a message that waited was taken back: its words go back in the box */
	TookBack: { given: Given },
	SentTo: { request: Schema.String, error: Schema.NullOr(Schema.String) },
	RequestedStop: { chat: Schema.String },
	ClickedPass: { seq: Schema.Int, yes: Schema.Boolean },
	ClickedPutAway: {},
	/** a bot is asked to join, or is taken out: kept as the roster's change */
	OpenedAddBot: { open: Schema.Boolean },
	/** the window turned as narrow as the phone layout, or wide again */
	ChangedWidth: { narrow: Schema.Boolean },
	ClickedAddBot: { bot: Schema.String },
	/** the bot joined: the picker closes */
	SucceededAddGroupMember: {},
	FailedAddGroupMember: { error: Schema.String },
	ClickedRemoveBot: { bot: Schema.String },
	/** the roster as the server left it: one bot left, the group is put away, and the person goes to that bot's conversation; more stay here */
	SucceededRemoveGroupMember: { after: GroupAfterRemoval },
	FailedRemoveGroupMember: { error: Schema.String },
	SucceededSendToBot: {},
	FailedSendToBot: { error: Schema.String },
	SucceededAnswerPass: {},
	FailedAnswerPass: { error: Schema.String },
	SucceededPutAwayGroup: {},
	FailedPutAwayGroup: { error: Schema.String },
})

/** The box's choices beside the bots: all of them, or whoever the group says. */
const EVERYONE = "everyone"
const AS_SET = "as-set"
const AS_SET_LABEL = {
	everyone: "To everyone",
	mentions: "To nobody yet",
	automatic: "To the bot kira picks",
}

/** Who a message is for: those the words name, else who is picked in the box; null: as the group says. */
const toOf = (named: ReadonlyArray<string>, mode: string | null | undefined): GroupTo | null => {
	const bots = [...new Set(named)]
	const [one] = bots
	return bots.includes(EVERYONE)
		? EVERYONE
		: bots.length > 1
			? bots
			: (one ?? (mode === undefined || mode === AS_SET ? null : mode))
}

/** One group's page. */
export const BotGroupPage = Html.component({
	name: "BotGroupPage",
	reads: { looking: lookingSource },
	props: Schema.Struct({ id: Schema.String, turn: Schema.optional(Schema.String) }),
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
		/** the dialog that asks a bot to join, with what is typed there */
		adding: Schema.Boolean,
		/** the dialog that says who answers, and the instructions */
		settings: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
		/** a phone: the header has no room for the roster's buttons, so its menu holds them */
		narrow: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
	}),
	message: PageMessage,
	queries: {
		group: { query: GroupOf, args: ({ props }) => ({ id: props.id }) },
		bots: { query: HostedBots, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
		// the skills its slash commands name: not asked where no bot has any
		skills: {
			query: SkillsOf,
			args: ({ queries }) =>
				Option.getOrElse(stillOpen(queries.bots), () => []).some((each) => each.skills.length > 0)
					? { archived: false }
					: undefined,
		},
	},
	restore: (model) => ({ ...model, send: NOT_SENT, asked: askedAtRest(model.asked) }),
}).make({
	init: () => ({
		send: NOT_SENT,
		to: null,
		given: null,
		sends: 0,
		asked: IDLE,
		adding: false,
		settings: false,
		narrow: false,
	}),
	subscriptions: () => [onNarrow((narrow) => PageMessage.ChangedWidth({ narrow }))],
	head: ($) => [
		Head.title(Option.getOrUndefined(stillOpen($.queries.group))?.title ?? "Conversation"),
	],
	update: ($, message) => {
		/** A change answered: the page is at rest, or says why it did not happen. */
		const atRest = (error: string | null) =>
			$.evolve({ asked: error === null ? IDLE : ended(error) })
		return PageMessage.match(message, {
			SentMessage: ({ text, to, request }) => {
				// sent as it is, every bot would hear what was meant for the side
				if (isAside(text)) {
					return $.evolve({ send: sendEnded(request, ASIDE_NOT_HERE) })
				}
				return $.evolve({
					// led by one bot, the next words go on to the one just written to; else as the group says
					to: (picked) =>
						typeof to === "string" &&
						to !== EVERYONE &&
						Option.getOrUndefined(stillOpen($.queries.group))?.answers === "lead"
							? to
							: picked,
					send: { _tag: "Pending", request },
					sends: (sends) => sends + 1,
				}).run(
					SayToGroup.make({ id: $.props.id, text, to }).pipe(
						Command.match({
							onSuccess: () => PageMessage.SentTo({ request, error: null }),
							onFailure: (error: string) => PageMessage.SentTo({ request, error }),
						}),
					),
				)
			},
			SentOn: ({ turn, bot }) => {
				const said = Option.getOrUndefined(stillOpen($.queries.group))?.turns.find(
					(each) => each.seq === turn,
				)
				if (said === undefined || isBusy($.model.asked)) {
					return $.model
				}
				const outcome = Command.match({
					onSuccess: () => PageMessage.SucceededSentOn(),
					onFailure: (error: string) => PageMessage.FailedSentOn({ error }),
				})
				return said._tag === "Unheard"
					? $.evolve({ asked: BUSY }).run(
							GiveToBot.make({ id: $.props.id, seq: turn, bot }).pipe(outcome),
						)
					: said._tag === "Said"
						? $.evolve({ asked: BUSY }).run(
								SayToGroup.make({ id: $.props.id, text: said.text, to: bot }).pipe(outcome),
							)
						: $.model
			},
			SucceededSentOn: () => atRest(null),
			FailedSentOn: ({ error }) => atRest(error),
			OpenedSettings: ({ open }) => $.evolve({ settings: open }),
			PickedBot: ({ bot }) => $.evolve({ to: bot }),
			ChangedWidth: ({ narrow }) => $.evolve({ narrow }),
			TookBack: ({ given }) => $.evolve({ given }),
			SentTo: ({ request, error }) => $.evolve({ send: sendEnded(request, error) }),
			RequestedStop: ({ chat }) =>
				$.evolve({ asked: BUSY }).run(
					SendToBot.make({ id: chat, text: null }).pipe(
						Command.match({
							onSuccess: () => PageMessage.SucceededSendToBot(),
							onFailure: (error: string) => PageMessage.FailedSendToBot({ error }),
						}),
					),
				),
			ClickedPass: ({ seq, yes }) =>
				isBusy($.model.asked)
					? $.model
					: $.evolve({ asked: BUSY }).run(
							AnswerPass.make({ id: $.props.id, seq, yes }).pipe(
								Command.match({
									onSuccess: () => PageMessage.SucceededAnswerPass(),
									onFailure: (error: string) => PageMessage.FailedAnswerPass({ error }),
								}),
							),
						),
			ClickedPutAway: () =>
				isBusy($.model.asked)
					? $.model
					: $.evolve({ asked: BUSY }).run(
							PutAwayGroup.make({ id: $.props.id }).pipe(
								Command.match({
									onSuccess: () => PageMessage.SucceededPutAwayGroup(),
									onFailure: (error: string) => PageMessage.FailedPutAwayGroup({ error }),
								}),
							),
						),
			OpenedAddBot: ({ open }) => $.evolve({ adding: open }),
			ClickedAddBot: ({ bot }) =>
				$.evolve({ asked: BUSY }).run(
					AddGroupMember.make({ id: $.props.id, bot }).pipe(
						Command.match({
							onSuccess: () => PageMessage.SucceededAddGroupMember(),
							onFailure: (error: string) => PageMessage.FailedAddGroupMember({ error }),
						}),
					),
				),
			SucceededAddGroupMember: () => $.evolve({ adding: false, asked: ended(null) }),
			FailedAddGroupMember: ({ error }) => atRest(error),
			ClickedRemoveBot: ({ bot }) =>
				$.evolve({ asked: BUSY }).run(
					RemoveGroupMember.make({ id: $.props.id, bot }).pipe(
						Command.match({
							onSuccess: (after) => PageMessage.SucceededRemoveGroupMember({ after }),
							onFailure: (error: string) => PageMessage.FailedRemoveGroupMember({ error }),
						}),
					),
				),
			// as the server answered: one bot left, the group is put away, and the person goes to
			// that bot's conversation; more stay here
			SucceededRemoveGroupMember: ({ after }) => {
				const [left] = after.members
				return after.archived && left !== undefined
					? $.run(
							Router.replace(
								AppRoute,
								left.chat === null
									? AppRoute.HostedBot({ params: { id: left.bot } })
									: AppRoute.BotChat({ params: { id: left.chat } }),
							).pipe(Command.asNoop),
						)
					: atRest(null)
			},
			FailedRemoveGroupMember: ({ error }) => atRest(error),
			SucceededSendToBot: () => atRest(null),
			FailedSendToBot: ({ error }) => atRest(error),
			SucceededAnswerPass: () => atRest(null),
			FailedAnswerPass: ({ error }) => atRest(error),
			SucceededPutAwayGroup: () => atRest(null),
			FailedPutAwayGroup: ({ error }) => atRest(error),
		})
	},
	view: keptDrawn((h, model) => {
		const group = Option.getOrUndefined(stillOpen(h.queries.group))
		if (group === undefined) {
			return Page(
				h,
				{ trail: [{ label: "Bots", href: AppRoute.Bots.href() }, { label: "Conversation" }] },
				PageColumn(
					h,
					{ style: styles.unread },
					AsyncResult.isFailure(h.queries.group)
						? EmptyState(h, {
								title: "There's no such conversation",
								hint: "Its address may be wrong, or it's someone else's.",
								placement: "page",
								actions: ButtonLink(h, AppRoute.Bots.href(), { size: "sm" }).children("Bots"),
							})
						: SkeletonList(h, { label: "Reading the conversation", shape: "rows" }),
				),
			)
		}
		const failed = failureOf(model.asked)
		const speaking = speakerOf(group)

		// the bots that may join: the caller's own, not here, not one that could not be made
		const joiners = Option.getOrElse(stillOpen(h.queries.bots), () => []).filter(
			(bot) => bot.state !== "failed" && !group.members.some((member) => member.bot === bot.id),
		)
		const addBotDialog = Dialog(h, {
			key: "add-bot",
			open: model.adding,
			onOpenChange: (open) => PageMessage.OpenedAddBot({ open }),
			title: "Add a bot",
			// the button that opens it: without one the dialog could only ask to close
			// on a phone the menu opens it, and no button of its own is drawn
			trigger: model.narrow
				? undefined
				: (parts) =>
						parts.trigger(Button(h, { size: "sm", emphasis: "ghost" })).children("Add a bot"),
			children: DialogBody(h, [
				joiners.length === 0 &&
					h.p
						.attrs(sx(styles.note))
						.children("None of your other bots is free to join. Make another bot first."),
				h.div.attrs({ role: "group", "aria-label": "Bots that may join" }).children(
					joiners.map((bot) =>
						h.div.key(bot.id).children(
							Checkbox(h, {
								key: `join:${bot.id}`,
								checked: false,
								label: bot.name,
								mark: BotFace(h, { bot, size: "sm" }),
								onToggle: () => PageMessage.ClickedAddBot({ bot: bot.id }),
							}),
						),
					),
				),
			]),
			footer: [
				Button(h, { size: "sm", emphasis: "ghost" })
					.on("click", PageMessage.OpenedAddBot({ open: false }))
					.children("Cancel"),
			],
		})
		const settingsDialog = GroupSettings(h, {
			key: "settings",
			props: { group: group.id, open: model.settings, narrow: model.narrow },
			onEmit: ({ open }) => PageMessage.OpenedSettings({ open }),
		})
		const looking = lookingOf(h)
		/** what is said here goes on, and the reader may say it */
		const writes = !group.archived && !looking
		const busy = busyWords(group)
		const lead = group.members.find((member) => member.bot === group.lead)
		// led by one bot, the next words go to the bot the last ones went to, or to the lead before any;
		// else as the group says, until a bot is picked in the box
		const mode =
			model.to ??
			(group.answers === "lead"
				? (group.turns.filter(wasSent).map(sentTo).at(-1) ?? group.lead)
				: AS_SET)
		const to =
			group.members.find((member) => member.bot === mode) ??
			(group.answers === "lead" && mode !== EVERYONE ? lead : undefined)
		const newest = group.turns.at(-1)
		// the lead first: it answers where nobody is chosen or named
		const inOrder = [
			...(lead === undefined ? [] : [lead]),
			...group.members.filter((member) => member.bot !== group.lead),
		]
		return Page(
			h,
			{
				contained: true,
				trail: [{ label: "Bots", href: AppRoute.Bots.href() }, { label: group.title }],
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
								// taking one out is theirs to undo like any change here: a button beside the
								// link, never inside it
								!model.narrow &&
									!looking &&
									group.members.length > 1 &&
									Button(h, { size: "sm", emphasis: "ghost" })
										.attrs({
											"aria-label": `Take ${member.name} out`,
											disabled: isBusy(model.asked) ? "" : undefined,
										})
										.on("click", PageMessage.ClickedRemoveBot({ bot: member.bot }))
										.children("Take out"),
							),
					),
				),
				actions: group.archived
					? h.span.attrs(sx(styles.note)).children("Put away")
					: looking
						? null
						: model.narrow
							? h.div.attrs(sx(styles.actions)).children(
									settingsDialog,
									addBotDialog,
									Menu(h, {
										key: "group-more",
										props: {
											label: "More about this conversation",
											iconOnly: true,
											emphasis: "ghost",
											size: "sm",
											align: "end",
											entries: groupMenu({
												members: group.members.map((member) => ({
													bot: member.bot,
													name: member.name,
												})),
												busy: isBusy(model.asked),
											}),
										},
										onEmit: only({
											RequestedPick: ({ value }) =>
												value === "settings"
													? PageMessage.OpenedSettings({ open: true })
													: value === "add"
														? PageMessage.OpenedAddBot({ open: true })
														: value === "away"
															? PageMessage.ClickedPutAway()
															: PageMessage.ClickedRemoveBot({ bot: value.slice("out:".length) }),
										}),
									}),
								)
							: h.div
									.attrs(sx(styles.actions))
									.children(
										settingsDialog,
										group.members.length < 6
											? addBotDialog
											: h.span.attrs(sx(styles.note)).children("6 bots is the most one holds."),
										Button(h, { size: "sm", emphasis: "ghost" })
											.on("click", PageMessage.ClickedPutAway())
											.children("Put away"),
									),
			},
			h.div.attrs(sx(styles.viewport)).children(
				ConversationViewport(h, {
					key: group.id,
					props: {
						label: `Conversation: ${group.title}`,
						...(h.props.turn === undefined ? {} : { openAt: "reply-" + h.props.turn }),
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
									: turn._tag === "Unheard"
										? unheardView(h, group, turn, writes)
										: suggestionView(
												h,
												group,
												turn,
												looking || busy !== null || group.waiting.length > 0,
											),
							),
							writes &&
								newest?._tag === "Said" &&
								newest.picked &&
								h.div
									.key("send-on")
									.children(sendOn(h, group, newest.seq, "Send to another bot", newest.bot)),
						),
					},
				}),
			),
			ConversationOpened(h, { key: `opened:${group.id}`, props: { id: group.id } }),
			h.div.attrs(sx(styles.dock)).children(
				group.members.map(
					(member) =>
						member.chat !== null &&
						!group.archived &&
						// what waits for an answer is a member's to give
						!looking &&
						GroupCards(h, {
							key: `cards:${member.chat}`,
							props: { chat: member.chat, bot: member.bot, name: member.name },
						}),
				),
				failed !== null && InlineNotice(h, { tone: "danger", text: failed }),
				writes &&
					GroupWaiting(h, {
						key: `waiting:${group.id}`,
						props: { group: group.id },
						onEmit: ({ given }) => PageMessage.TookBack({ given }),
					}),
				!group.archived &&
					Composer(h, {
						key: group.id,
						props: {
							label: "Write to the conversation",
							disabledReason: lookingWords(looking),
							agentId: `bot-group-composer:${group.id}`,
							...keptAs(h.queries.me, `bot-group:${group.id}`),
							placeholder:
								busy ??
								(to === undefined
									? "Write to the conversation…"
									: `Write to ${to.name}, or @ another…`),
							mentionables: [
								...group.members.map((member) => ({
									id: member.bot,
									name: member.name,
									kind: "agent" as const,
								})),
								{ id: EVERYONE, name: "everyone", kind: "system" as const },
							],
							modes: [
								...(group.answers === "lead"
									? []
									: [{ id: AS_SET, label: AS_SET_LABEL[group.answers] }]),
								...inOrder.map((member) => ({ id: member.bot, label: `To ${member.name}` })),
								...(group.answers === "everyone" ? [] : [{ id: EVERYONE, label: "To everyone" }]),
							],
							mode: to?.bot ?? mode,
							modesLabel: "Who answers",
							commands: skillCommands(
								h.queries.skills,
								Option.getOrElse(stillOpen(h.queries.bots), () => []).find(
									(each) => each.id === to?.bot,
								)?.skills ?? [],
							),
							// a bot resting on its person is stopped from its card, not here
							running: speaking?.standing === "working" && !looking,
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
										to: toOf(event.mentions?.map((each) => each.id) ?? [], event.mode),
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

/** The bots of a group a message may be sent on to, in a menu of their names. */
const sendOn = (
	h: Html.H<typeof PageMessage.Type>,
	group: GroupView,
	turn: number,
	label: string,
	not: string | null,
) =>
	Menu(h, {
		key: `send-on:${turn}`,
		props: {
			label,
			emphasis: "ghost",
			size: "sm",
			align: "end",
			entries: group.members
				.filter((member) => member.bot !== not)
				.map((member) => ({ _tag: "Item" as const, value: member.bot, label: member.name })),
		},
		onEmit: only({ RequestedPick: ({ value }) => PageMessage.SentOn({ turn, bot: value }) }),
	})

/** Words that named no bot, where only a bot that is named answers. */
const unheardView = (
	h: Html.H<typeof PageMessage.Type>,
	group: GroupView,
	turn: Extract<GroupTurn, { readonly _tag: "Unheard" }>,
	writes: boolean,
) =>
	h.article
		.key(`unheard:${turn.seq}`)
		.attrs({ "aria-label": `To nobody: ${turn.text.split("\n")[0] ?? ""}`, ...sx(turnLook.turn) })
		.children(
			h.p.attrs(sx(turnLook.prompt)).children(turn.text),
			h.div
				.attrs(sx(styles.unheard))
				.children(
					h.span.attrs(sx(styles.note)).children("No bot has this."),
					writes && sendOn(h, group, turn.seq, "Send to…", null),
				),
		)
