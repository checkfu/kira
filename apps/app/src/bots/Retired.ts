import type { RetiredBot } from "@kira/board/HostedBots"
import * as stylex from "@stylexjs/stylex"
import { Effect, Option, Schema } from "effect"
import { HttpClient, HttpClientRequest } from "effect/http"
import { AsyncResult } from "effect/reactivity"
import { Command, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { AppCommand } from "../AppCommand.ts"
import { Asked, askedAtRest, BUSY, ended, failureOf, IDLE, isBusy } from "../Asked.ts"
import { call } from "../CodeRun.ts"
import { ago } from "../Dates.ts"
import {
	BotChats,
	BotChatsMine,
	DeleteHostedBot,
	GetMe,
	HostedBots,
	HostedBotsRetired,
	People,
	readFailed,
	RestoreHostedBot,
	settledAs,
} from "../Kira.ts"
import { BotNames, Bots } from "../kira/Workspace.ts"
import { NotLoaded } from "../NotLoaded.ts"
import { nowOf, nowSource } from "../Now.ts"
import { AppRoute, botChatHref, botsYoursHref, hostedBotHref } from "../routes.ts"
import { Page, PageColumn } from "../ui/uicontext/components/AppFrame.ts"
import { Button, ButtonLink } from "../ui/uicontext/components/Button.ts"
import { ConfirmDialog } from "../ui/uicontext/components/Dialog.ts"
import { EmptyState } from "../ui/uicontext/components/EmptyState.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { localeSource } from "../ui/uicontext/components/Locale.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, font } from "../ui/uicontext/components/tokens.stylex.ts"
import { BotFace } from "./Face.ts"
import { notRead, part } from "./parts.ts"
import { stillOpen } from "../StillOpen.ts"

// A bot its person retired, or deleted for good: it does nothing more, and what was said with it
// stays to read. Retired, its person brings it back as it was; only then can it be deleted.

/**
 * Retires a bot of the caller's, through the server, which stops the turns it is on first. It
 * answers how many it could not stop: whose they are is not said, as a teammate's chat is theirs.
 */
export class RetireBot extends AppCommand.Service<RetireBot>()("kira/RetireBot", {
	args: { id: Schema.String },
	success: Schema.Struct({ unstopped: Schema.Int }),
	/** the server's words for why not */
	error: Schema.String,
	invalidates: () => [HostedBots, HostedBotsRetired, Bots, BotNames, BotChats, BotChatsMine],
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id }) =>
					call(
						http,
						HttpClientRequest.post(`/api/bots/${id}/retire`),
						Schema.Struct({ unstopped: Schema.Int }),
					),
		),
	)
}

/** What retiring a bot does, asked before it is done. */
export const RETIRE_MEANS =
	"It stops what it is doing and can't act in kira. Its automations and watches wait, and nobody can write to it: a chat app linked to it is let go, to be linked again. Every conversation with it stays to read, and you can restore it at any time."

/** What deleting a bot does, asked before it is done: everything that is lost, and what is not. */
export const DELETE_MEANS =
	"This can't be undone: it can't be brought back. Its automations, its watches, what it remembers, the files it kept for each person who talks with it and its connections to apps are deleted. Every conversation with it stays to read, and what it changed in kira stays."

/** What restoring gives back, and the one thing it does not. */
const RESTORE_MEANS =
	"Restored, it has its automations, watches and memory again, and the issues and channels it had, where nobody took them since. It asks again before using what you had let it use without asking."

/** Turns the agent service would not stop, said once, after the bot is retired. */
export const unstoppedWords = (unstopped: number): string =>
	`${unstopped === 1 ? "One reply it was writing" : `${unstopped} replies it was writing`} couldn't be stopped, and may go on for a while. It can't change anything in kira.`

/** How a bot that is not here stands, and since when. */
const standing = (bot: RetiredBot, now: number | null): string => {
	const since = bot.endedAt === null ? "" : ago(bot.endedAt, now)
	return `${bot.stay === "retired" ? "Retired" : "Deleted"}${since === "" ? "" : ` · ${since}`}`
}

const conversations = (count: number): string =>
	count === 1 ? "1 conversation" : `${count} conversations`

const styles = stylex.create({
	title: { margin: 0, fontSize: font.xl, fontWeight: 600, color: color.fg },
	words: { display: "flex", flexDirection: "column", gap: 2, flexGrow: 1, minWidth: 0 },
	section: { marginBlockStart: 24 },
	sectionTitle: { margin: 0, marginBlockEnd: 8, fontSize: font.base, fontWeight: 600 },
	still: { flexShrink: 0 },
})

/** The bots no longer here that the caller can read or bring back: nothing where there are none. */
export const RetiredBots = Html.component({
	name: "RetiredBots",
	reads: { locale: localeSource, now: nowSource },
	model: Schema.Struct({}),
	message: Schema.Never,
	queries: { retired: { query: HostedBotsRetired, args: () => ({}) } },
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const retired = Option.getOrElse(stillOpen(h.queries.retired), () => [])
		return h.div.children(
			retired.length > 0 &&
				h.section
					.attrs({ "aria-label": "Retired bots", ...sx(styles.section) })
					.children(
						h.h2.attrs(sx(styles.sectionTitle)).children("Retired bots"),
						h.ul
							.attrs(sx(part.list))
							.children(
								retired.map((bot) =>
									h.li
										.key(bot.id)
										.children(
											h.a
												.attrs({ href: hostedBotHref(bot.id), ...sx(part.row, part.listRow) })
												.children(
													BotFace(h, { bot, style: styles.still }),
													h.span.attrs(sx(part.listName)).children(bot.name),
													h.span
														.attrs(sx(part.listNote))
														.children(`${standing(bot, nowOf(h))} · ${conversations(bot.chats)}`),
												),
										),
								),
							),
					),
		)
	},
})

const RetiredMessage = UiSchema.TaggedEnum({
	ClickedRestore: {},
	ClickedDelete: {},
	CanceledDelete: {},
	ConfirmedDelete: {},
	Restored: { error: Schema.NullOr(Schema.String) },
	Deleted: { error: Schema.NullOr(Schema.String) },
})

/** The page of a bot that is not here: what was said with it, and for its person, its way back. */
export const RetiredHome = Html.component({
	name: "RetiredBot",
	props: Schema.Struct({
		id: Schema.String,
		/** how many of its turns could not be stopped as it was retired here, just now */
		unstopped: Schema.Int,
	}),
	reads: { locale: localeSource, now: nowSource },
	model: Schema.Struct({
		/** whether to delete it for good is being asked */
		deleting: Schema.Boolean,
		/** restoring or deleting it: on its way, or why it was not done */
		asked: Asked,
	}),
	message: RetiredMessage,
	queries: {
		retired: { query: HostedBotsRetired, args: () => ({}) },
		chats: { query: BotChats, args: ({ props }) => ({ bot: props.id }) },
		people: { query: People, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
	},
	restore: (model) => ({ ...model, asked: askedAtRest(model.asked) }),
}).make({
	init: () => ({ deleting: false, asked: IDLE }),
	update: ($, message) =>
		RetiredMessage.match(message, {
			ClickedRestore: () =>
				isBusy($.model.asked)
					? $.model
					: $.evolve({ asked: BUSY }).run(
							RestoreHostedBot.make({ id: $.props.id }).pipe(
								settledAs((error) => RetiredMessage.Restored({ error })),
							),
						),
			ClickedDelete: () => (isBusy($.model.asked) ? $.model : $.evolve({ deleting: true })),
			CanceledDelete: () => $.evolve({ deleting: false }),
			ConfirmedDelete: () =>
				isBusy($.model.asked)
					? $.model
					: $.evolve({ deleting: false, asked: BUSY }).run(
							DeleteHostedBot.make({ id: $.props.id }).pipe(
								settledAs((error) => RetiredMessage.Deleted({ error })),
							),
						),
			// restored, the bot's own page takes this one's place once its read says it is here
			Restored: ({ error }) => $.evolve({ asked: ended(error) }),
			// with nothing left to read there is no page to stay on
			Deleted: ({ error }) => {
				const next = $.evolve({ asked: ended(error) })
				const chats = Option.getOrElse(stillOpen($.queries.chats), () => [])
				return error !== null || chats.length > 0
					? next
					: next.run(Router.push(AppRoute, AppRoute.BotsYours()).pipe(Command.asNoop))
			},
		}),
	view: (h, model) => {
		const bot = Option.getOrElse(stillOpen(h.queries.retired), () => []).find(
			(each) => each.id === h.props.id,
		)
		if (bot === undefined) {
			return Page(
				h,
				{ trail: [{ label: "Your bots", href: botsYoursHref() }, { label: "Bot" }] },
				PageColumn(
					h,
					{ style: part.body },
					readFailed(h.queries.retired)
						? NotLoaded(h, { key: "not-loaded", props: { what: "this bot", page: true } })
						: AsyncResult.isInitial(h.queries.retired)
							? h.p.attrs(sx(part.hint)).children("Loading…")
							: EmptyState(h, {
									title: "There's no such bot",
									hint: "Its address may be wrong, or it's someone else's.",
									actions: ButtonLink(h, botsYoursHref(), { size: "sm" }).children("Your bots"),
								}),
				),
			)
		}
		const chats = Option.getOrElse(stillOpen(h.queries.chats), () => [])
		const mine = Option.getOrUndefined(stillOpen(h.queries.me))?.email === bot.owner
		const person =
			Option.getOrElse(stillOpen(h.queries.people), () => []).find((one) => one.email === bot.owner)
				?.name ?? "A teammate"
		const failed = failureOf(model.asked)
		const back = mine && bot.stay === "retired"
		return Page(
			h,
			{ trail: [{ label: "Your bots", href: botsYoursHref() }, { label: bot.name }] },
			PageColumn(
				h,
				{ style: part.body },
				h.div
					.attrs(sx(part.head))
					.children(
						BotFace(h, { bot, size: "lg", style: styles.still }),
						h.div
							.attrs(sx(styles.words))
							.children(
								h.h1.attrs(sx(styles.title)).children(bot.name),
								h.span
									.attrs(sx(part.hint))
									.children(`${mine ? "" : `${person}'s · `}${standing(bot, nowOf(h))}`),
							),
						back &&
							Button(h, { size: "sm" })
								.disabled(isBusy(model.asked))
								.on("click", RetiredMessage.ClickedRestore())
								.children("Restore"),
						back &&
							Button(h, { size: "sm", emphasis: "outline" })
								.disabled(isBusy(model.asked))
								.on("click", RetiredMessage.ClickedDelete())
								.children("Delete for good"),
					),
				failed !== null && InlineNotice(h, { tone: "danger", text: failed }),
				h.props.unstopped > 0 &&
					InlineNotice(h, { tone: "warning", text: unstoppedWords(h.props.unstopped) }),
				h.p
					.attrs(sx(part.lede))
					.children(
						back
							? RESTORE_MEANS
							: bot.stay === "retired"
								? `${person} retired ${bot.name}. Your conversations with it stay here to read.`
								: `${bot.name} was deleted. Your conversations with it stay here to read.`,
					),
				h.section
					.attrs({ "aria-label": "Conversations", ...sx(styles.section) })
					.children(
						h.h2.attrs(sx(styles.sectionTitle)).children("Conversations"),
						notRead(h, h.queries.chats) ??
							(chats.length === 0
								? h.p.attrs(sx(part.empty)).children(`No conversations with ${bot.name}.`)
								: h.ul
										.attrs(sx(part.list))
										.children(
											chats.map((chat) =>
												h.li
													.key(chat.id)
													.children(
														h.a
															.attrs({ href: botChatHref(chat.id), ...sx(part.row, part.listRow) })
															.children(
																h.span.attrs(sx(part.listName)).children(chat.title),
																h.span
																	.attrs(sx(part.listNote))
																	.children(ago(chat.updatedAt, nowOf(h))),
															),
													),
											),
										)),
					),
				ConfirmDialog(h, {
					key: "delete-bot",
					open: model.deleting,
					title: `Delete ${bot.name} for good?`,
					description: DELETE_MEANS,
					confirmLabel: "Delete for good",
					onCancel: RetiredMessage.CanceledDelete(),
					onConfirm: RetiredMessage.ConfirmedDelete(),
				}),
			),
		)
	},
})
