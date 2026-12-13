import type { Approval as HeldCommand } from "@kira/board/Approvals"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema, Stream } from "effect"
import { Command, Subscription, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { AsyncResult } from "effect/reactivity"
import {
	nameOf,
	actorsOf,
	Bots,
	BotNames,
	AnswerApproval,
	ApprovalsOf,
	failureText,
	GetMe,
	People,
	RefreshAll,
	RefreshInbox,
} from "./Kira.ts"
import type { Actor } from "./Issue.ts"
import { Approval } from "./ui/uicontext/components/Approval.ts"
import { accepted, Outcome, pending, refused } from "./ui/uicontext/components/domain/Outcome.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"
import { text } from "./text.stylex.ts"
import { showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"

const styles = stylex.create({
	none: {
		margin: 0,
		paddingBlock: 24,
		textAlign: "center",
		fontSize: text.base,
		color: color.muted,
	},
	list: { display: "flex", flexDirection: "column", gap: 8, paddingBlockEnd: 8 },
})

const CHOICES = [
	{ id: "yes", label: "Approve", answered: "Approved", primary: true },
	{ id: "no", label: "Deny", answered: "Denied", dismiss: true },
] as const

/** Who asks: "Ada via Claude", or "Ada via a bot" when the app gave no name. */
const askerOf = (approval: HeldCommand, actors: ReadonlyArray<Actor>) =>
	`${nameOf(actors, approval.for)} via ${approval.client ?? "a bot"}`

/** What a settled approval tells the person who answered. */
const settledText = (approval: HeldCommand) =>
	approval.state === "used"
		? (approval.result ?? "Done.")
		: approval.state === "failed"
			? `It didn't run: ${approval.result ?? "the board refused it."}`
			: approval.state === "withdrawn"
				? "Withdrawn: the bot was disconnected."
				: approval.state === "expired"
					? "It expired before anyone answered: nothing ran."
					: "Denied: nothing ran."

/**
 * What a bot is told in its chat once its person answered there: what they said, and what came
 * of it, so it goes on from there or goes another way.
 */
export const answerWords = (approval: HeldCommand, yes: boolean, settled: string) =>
	yes
		? `I approved ${approval.command} (${approval.why}). ${settled} Carry on from there.`
		: `I said no to ${approval.command} (${approval.why}): nothing ran. Go another way, or ask me what I'd rather.`

/** How often a chat's held commands are read again while it is open: a held command moves no pulse. */
const READ_EVERY = "5 seconds"

const ApprovalCardsMessage = UiSchema.TaggedEnum({
	Picked: { id: Schema.String, yes: Schema.Boolean },
	Answered: {
		id: Schema.String,
		text: Schema.String,
		failed: Schema.Boolean,
		/** what the bot is told in its chat, when the cards are a chat's */
		tell: Schema.NullOr(Schema.String),
	},
	Ticked: {},
	Refreshed: {},
})

export const ApprovalCardsEvents = UiSchema.TaggedEnum({
	/** A chat's card was answered: what its bot should be told, for the chat to say to it. */
	Answered: { tell: Schema.String },
})

/**
 * Commands a bot sent that wait for a person's yes, oldest first, at the
 * top of the inbox. The card shows why it was held and the command word for
 * word, as it will run; any member may approve or deny it.
 */
/** A start runs a person's own coding tool on their machine: only they answer it. */
const theirsAlone = (approval: HeldCommand) => approval.command === "CodeStart"

export const ApprovalCards = Html.component({
	name: "ApprovalCards",
	props: Schema.Struct({
		/** what to say when nothing waits; null shows nothing, for a list that has rows of its own */
		whenNone: Schema.NullOr(Schema.String),
		/**
		 * A chat's cards: only what its bot holds for the person signed in, who alone answers here;
		 * the bot is told each answer in this chat.
		 */
		chat: Schema.optionalKey(Schema.Struct({ id: Schema.String, bot: Schema.String })),
	}),
	model: Schema.Struct({ outcome: Schema.NullOr(Outcome) }),
	message: ApprovalCardsMessage,
	events: ApprovalCardsEvents,
	queries: {
		approvals: { query: ApprovalsOf, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		bots: { query: Bots, args: () => ({}) },
		// every member's bots, by name: someone else's bot is named like your own
		named: { query: BotNames, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
	},
}).make({
	init: () => ({ outcome: null }),
	subscriptions: ($) =>
		$.props.chat === undefined
			? []
			: [
					Subscription.make("chat-asks", $.props.chat.id, () =>
						Stream.tick(READ_EVERY).pipe(
							Stream.drop(1),
							Stream.map(() => ApprovalCardsMessage.Ticked()),
						),
					),
				],
	update: ($, message) => {
		const refresh = RefreshAll.make({}).pipe(Command.as(ApprovalCardsMessage.Refreshed()))
		return ApprovalCardsMessage.match(message, {
			Picked: ({ id, yes }) => {
				const asked = Option.getOrElse(
					AsyncResult.value($.queries.approvals),
					(): ReadonlyArray<HeldCommand> => [],
				).find((each) => each.id === id)
				const chat = $.props.chat
				return $.evolve({ outcome: pending(id) }).run(
					AnswerApproval.make({ id, yes }).pipe(
						Command.match({
							onSuccess: (settled) =>
								ApprovalCardsMessage.Answered({
									id,
									text: settledText(settled),
									failed: settled.state === "failed",
									tell:
										chat === undefined || asked === undefined
											? null
											: answerWords(asked, yes, settledText(settled)),
								}),
							onFailure: (failure) =>
								ApprovalCardsMessage.Answered({
									id,
									text: failureText(failure),
									failed: true,
									tell: null,
								}),
						}),
					),
				)
			},
			Answered: ({ id, text, failed, tell }) => {
				const answered = $.evolve({ outcome: failed ? refused(id, text) : accepted(id) }).send(
					ToastProvider,
					showToast({
						id: `approval:${id}`,
						title: text,
						variant: failed ? "danger" : "success",
					}),
				)
				// a yes can file, change or archive records: every screen reads again; in a chat its
				// bot hears the answer too, said in the chat
				return tell === null
					? answered.run(refresh)
					: answered.emit(ApprovalCardsEvents.Answered({ tell })).run(refresh)
			},
			Ticked: () =>
				$.set($.model).run(
					RefreshInbox.make({}).pipe(Command.as(ApprovalCardsMessage.Refreshed())),
				),
			Refreshed: () => $.model,
		})
	},
	view: (h, model) => {
		const open = Option.getOrElse(
			AsyncResult.value(h.queries.approvals),
			(): ReadonlyArray<HeldCommand> => [],
		).filter((approval) => approval.state === "asked")
		const actors = actorsOf(h.queries.people, h.queries.bots, h.queries.named)
		const me = Option.getOrUndefined(AsyncResult.value(h.queries.me))?.email
		const chat = h.props.chat
		// a chat's: its bot's, for the person signed in, who answers them here
		const shown =
			chat === undefined
				? open
				: open.filter((approval) => approval.bot === chat.bot && approval.for === me)
		return shown.length === 0
			? h.props.whenNone === null
				? h.div.attrs({ hidden: "" })
				: h.p.attrs(sx(styles.none)).children(h.props.whenNone)
			: h.section
					.attrs({
						"aria-label": chat === undefined ? "Waiting for a yes" : "Waiting for your yes",
						...sx(styles.list),
					})
					.children(
						...shown.map((approval) =>
							Approval(h, {
								key: `approval:${approval.id}`,
								props: {
									id: approval.id,
									title: approval.why,
									fields: [
										// who asked the bot for it, read from their message as this card is read
										...(approval.asked === undefined
											? []
											: [
													{
														label: "Asked by",
														value: approval.asked.words,
														...(approval.asked.path === null ? {} : { href: approval.asked.path }),
													},
												]),
										{
											label: theirsAlone(approval) ? "Starts" : "Command",
											value: approval.shown,
											kind: "code",
										},
									],
									digest: approval.id,
									actor: { id: approval.bot, name: askerOf(approval, actors), kind: "agent" },
									tool: approval.command,
									choices: CHOICES,
									can: !theirsAlone(approval) || approval.for === me ? ["answer"] : [],
									whoMayAnswer:
										chat !== undefined
											? "You: it waits in your chat"
											: theirsAlone(approval)
												? `Only ${nameOf(actors, approval.for)}: it runs on their machine`
												: "Any member",
									state: { _tag: "Pending" },
									listed: true,
									outcome: model.outcome,
								},
								onEmit: only({
									RequestedPick: ({ choice }) =>
										ApprovalCardsMessage.Picked({ id: approval.id, yes: choice === "yes" }),
								}),
							}),
						),
					)
	},
})
