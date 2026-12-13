import type { BotChat } from "@kira/board/HostedBots"
import { BOT_INSTRUCTIONS_MOST } from "@kira/board/HostedBots"
import { ago } from "../Dates.ts"
import { nowOf, nowSource } from "../Now.ts"
import { localeSource } from "../ui/uicontext/components/Locale.ts"
import { Command, Head, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import {
	BotChats,
	EditHostedBot,
	failureText,
	HostedBots,
	readFailed,
	RemoveHostedBot,
	RetryHostedBot,
	settledAs,
	StartBotChat,
} from "../Kira.ts"
import type { Failure } from "../kira/Client.ts"
import { AppRoute, botChatHref, botsYoursHref } from "../routes.ts"
import { text } from "../text.stylex.ts"
import { Page, PageColumn } from "../ui/uicontext/components/AppFrame.ts"
import { Button, ButtonLink } from "../ui/uicontext/components/Button.ts"
import { Composer } from "../ui/uicontext/components/Composer.ts"
import { ConfirmDialog } from "../ui/uicontext/components/Dialog.ts"
import { EmptyState } from "../ui/uicontext/components/EmptyState.ts"
import { FormField, Textarea } from "../ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color } from "../ui/uicontext/components/tokens.stylex.ts"
import { part } from "./parts.ts"
import { Tasks } from "./Tasks.ts"
import { standingOf } from "./Yours.ts"

// One of a person's bots: start a chat with it, go back to an earlier one, change what it was
// told, or remove it. What it changed in Kira is under Sessions, like any bot's.

const BotMessage = UiSchema.TaggedEnum({
	Sent: { text: Schema.String },
	Started: { id: Schema.NullOr(Schema.String), error: Schema.NullOr(Schema.String) },
	ClickedEdit: { instructions: Schema.String },
	TypedInstructions: { value: Schema.String },
	ClickedSave: {},
	CanceledEdit: {},
	ClickedRetry: {},
	ClickedRemove: {},
	CanceledRemove: {},
	ConfirmedRemove: {},
	Removed: { error: Schema.NullOr(Schema.String) },
	Settled: { reason: Schema.NullOr(Schema.String) },
	Navigated: {},
})

const styles = stylex.create({
	head: { display: "flex", alignItems: "center", gap: 12, marginBlockEnd: 16 },
	avatar: { fontSize: 32, lineHeight: 1 },
	title: { margin: 0, fontSize: 18, fontWeight: 600, color: color.fg },
	words: { display: "flex", flexDirection: "column", gap: 2, flexGrow: 1, minWidth: 0 },
	grow: { flexGrow: 1 },
	section: { marginBlockStart: 24 },
	sectionTitle: { margin: 0, marginBlockEnd: 8, fontSize: text.base, fontWeight: 600 },
	told: {
		margin: 0,
		padding: 12,
		borderRadius: 8,
		backgroundColor: color.raised,
		fontSize: text.base,
		color: color.fg,
		whiteSpace: "pre-wrap",
		lineHeight: 1.5,
	},
	actions: { display: "flex", justifyContent: "flex-end", gap: 8, marginBlockStart: 8 },
	composer: { marginBlockStart: 8 },
})

/** How a chat stands, in a word. */
const chatState = (chat: BotChat) =>
	chat.failure !== null
		? "didn't start"
		: chat.run === null
			? "starting"
			: chat.standing === "working"
				? "working"
				: chat.standing === "waiting"
					? "waiting for you"
					: "done"

/** One bot of the caller's, by id. */
export const BotHome = Html.component({
	name: "HostedBot",
	props: Schema.Struct({ id: Schema.String }),
	model: Schema.Struct({
		starting: Schema.Boolean,
		/** what its instructions are being changed to, while they are */
		editing: Schema.NullOr(Schema.String),
		removing: Schema.Boolean,
		error: Schema.NullOr(Schema.String),
	}),
	message: BotMessage,
	reads: { locale: localeSource, now: nowSource },
	queries: {
		bots: { query: HostedBots, args: () => ({}) },
		chats: { query: BotChats, args: ({ props }) => ({ bot: props.id }) },
	},
}).make({
	init: () => ({ starting: false, editing: null, removing: false, error: null }),
	head: ({ props, queries }) => {
		const bot = Option.getOrElse(AsyncResult.value(queries.bots), () => []).find(
			(each) => each.id === props.id,
		)
		return [Head.title(bot === undefined ? "Bot" : bot.name)]
	},
	update: ($, message) =>
		BotMessage.match(message, {
			Sent: ({ text }) =>
				$.model.starting
					? $.model
					: $.evolve({ starting: true, error: null }).run(
							StartBotChat.make({ bot: $.props.id, text }).pipe(
								Command.match({
									onSuccess: (chat: BotChat) => BotMessage.Started({ id: chat.id, error: null }),
									onFailure: (failure: typeof Failure.Type) =>
										BotMessage.Started({ id: null, error: failureText(failure) }),
								}),
							),
						),
			Started: ({ id, error }) =>
				id === null
					? $.evolve({ starting: false, error })
					: $.evolve({ starting: false }).run(
							Router.push(AppRoute, AppRoute.BotChat({ params: { id } })).pipe(
								Command.as(BotMessage.Navigated()),
							),
						),
			ClickedEdit: ({ instructions }) => $.evolve({ editing: instructions }),
			TypedInstructions: ({ value }) => $.evolve({ editing: value }),
			CanceledEdit: () => $.evolve({ editing: null }),
			ClickedSave: () =>
				$.model.editing === null
					? $.model
					: $.evolve({ editing: null, error: null }).run(
							EditHostedBot.make({
								id: $.props.id,
								edit: { instructions: $.model.editing.trim() },
							}).pipe(settledAs((reason) => BotMessage.Settled({ reason }))),
						),
			ClickedRetry: () =>
				$.evolve({ error: null }).run(
					RetryHostedBot.make({ id: $.props.id }).pipe(
						settledAs((reason) => BotMessage.Settled({ reason })),
					),
				),
			ClickedRemove: () => $.evolve({ removing: true }),
			CanceledRemove: () => $.evolve({ removing: false }),
			ConfirmedRemove: () =>
				$.evolve({ removing: false, error: null }).run(
					RemoveHostedBot.make({ id: $.props.id }).pipe(
						settledAs((reason) => BotMessage.Removed({ error: reason })),
					),
				),
			Removed: ({ error }) =>
				error !== null
					? $.evolve({ error })
					: $.run(
							Router.push(AppRoute, AppRoute.BotsYours()).pipe(Command.as(BotMessage.Navigated())),
						),
			Settled: ({ reason }) => $.evolve({ error: reason }),
			Navigated: () => $.model,
		}),
	view: (h, model) => {
		const bots = Option.getOrElse(AsyncResult.value(h.queries.bots), () => [])
		const bot = bots.find((each) => each.id === h.props.id)
		const chats = Option.getOrElse(AsyncResult.value(h.queries.chats), () => [])
		if (bot === undefined) {
			return Page(
				h,
				{ trail: [{ label: "Your bots", href: botsYoursHref() }, { label: "Bot" }] },
				PageColumn(
					h,
					{ style: part.body },
					AsyncResult.isSuccess(h.queries.bots) || readFailed(h.queries.bots)
						? EmptyState(h, {
								title: "There's no such bot",
								hint: "It may have been removed, or it's someone else's.",
								actions: ButtonLink(h, botsYoursHref(), { size: "sm" }).children("Your bots"),
							})
						: h.p.attrs(sx(part.hint)).children("Loading…"),
				),
			)
		}
		const ready = bot.state === "ready"
		return Page(
			h,
			{ trail: [{ label: "Your bots", href: botsYoursHref() }, { label: bot.name }] },
			PageColumn(
				h,
				{ style: part.body },
				h.div
					.attrs(sx(styles.head))
					.children(
						h.span.attrs({ "aria-hidden": "true", ...sx(styles.avatar) }).children(bot.emoji),
						h.div
							.attrs(sx(styles.words))
							.children(
								h.h1.attrs(sx(styles.title)).children(bot.name),
								h.span.attrs(sx(part.hint)).children(standingOf(bot)),
							),
						Button(h, { size: "sm", emphasis: "outline" })
							.on("click", BotMessage.ClickedRemove())
							.children("Remove"),
					),
				bot.state === "failed" &&
					InlineNotice(h, {
						tone: "danger",
						text: bot.failure ?? "The agents host couldn't make this bot.",
						action: Button(h, { size: "sm" })
							.on("click", BotMessage.ClickedRetry())
							.children("Try again"),
					}),
				model.error !== null && InlineNotice(h, { tone: "danger", text: model.error }),
				h.div.attrs(sx(styles.composer)).children(
					Composer(h, {
						key: `new-chat:${bot.id}`,
						props: {
							label: `Message ${bot.name}`,
							agentId: `bot-new-chat:${bot.id}`,
							placeholder: `Ask ${bot.name} anything about your work…`,
							busy: model.starting,
							running: false,
							disabledReason:
								bot.state === "failed"
									? "This bot couldn't be made yet."
									: bot.paused
										? "This bot is paused. Turn it back on under Connected."
										: null,
							hints: false,
						},
						onEmit: (event) =>
							event._tag === "Sent" ? BotMessage.Sent({ text: event.text }) : undefined,
					}),
					!ready &&
						bot.state === "making" &&
						h.p
							.attrs(sx(part.hint))
							.children("It's still being made: a chat started now begins once it's ready."),
				),
				h.section.attrs({ "aria-label": "Chats", ...sx(styles.section) }).children(
					h.h2.attrs(sx(styles.sectionTitle)).children("Chats"),
					chats.length === 0
						? h.p.attrs(sx(part.empty)).children(`No chats with ${bot.name} yet.`)
						: h.ul.attrs(sx(part.list)).children(
								chats.map((chat) =>
									h.li.key(chat.id).children(
										h.a.attrs({ href: botChatHref(chat.id), ...sx(part.row) }).children(
											h.span.attrs(sx(part.rowText)).children(
												h.span.attrs(sx(part.label)).children(chat.title),
												// how it stands and when it last moved: the newest is first
												h.span
													.attrs(sx(part.hint))
													.children(`${chatState(chat)} · ${ago(chat.updatedAt, nowOf(h))}`),
											),
										),
									),
								),
							),
				),
				h.section
					.attrs({ "aria-label": "On its own", ...sx(styles.section) })
					.children(
						h.h2.attrs(sx(styles.sectionTitle)).children("On its own"),
						Tasks(h, { key: `tasks:${bot.id}`, props: { bot: bot.id, name: bot.name } }),
					),
				h.section.attrs({ "aria-label": "Instructions", ...sx(styles.section) }).children(
					h.h2.attrs(sx(styles.sectionTitle)).children("What it should do"),
					model.editing === null
						? [
								h.p
									.attrs(sx(styles.told))
									.children(
										bot.instructions === ""
											? "Nothing yet: it helps however you ask."
											: bot.instructions,
									),
								h.div.attrs(sx(styles.actions)).children(
									Button(h, { size: "sm", emphasis: "ghost" })
										.on("click", BotMessage.ClickedEdit({ instructions: bot.instructions }))
										.children("Change"),
								),
							]
						: [
								FormField(h, { id: "bot-instructions", label: "Instructions" }, (attrs) =>
									Textarea(h, { size: "sm" })
										.attrs({ ...attrs, rows: "6", maxLength: String(BOT_INSTRUCTIONS_MOST) })
										.value(model.editing ?? "")
										.on("input", ({ value }) => BotMessage.TypedInstructions({ value })),
								),
								h.div
									.attrs(sx(styles.actions))
									.children(
										Button(h, { size: "sm", emphasis: "ghost" })
											.on("click", BotMessage.CanceledEdit())
											.children("Cancel"),
										Button(h, { size: "sm" })
											.on("click", BotMessage.ClickedSave())
											.children("Save"),
									),
							],
				),
				ConfirmDialog(h, {
					key: "remove-bot",
					open: model.removing,
					title: `Remove ${bot.name}?`,
					description:
						"It is disconnected and can't act in Kira again. Its chats stay for you to read, and what it changed can still be put back from history.",
					confirmLabel: "Remove",
					onCancel: BotMessage.CanceledRemove(),
					onConfirm: BotMessage.ConfirmedRemove(),
				}),
			),
		)
	},
})
