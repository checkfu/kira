import { Option, Schema } from "effect"
import { Head, UiHttpApi, UiSchema } from "effect/ui"
import { AsyncResult } from "effect/reactivity"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { bytesWords } from "../SizeWords.ts"
import { BotApi } from "@kira/wire/BotApi"
import { BotClient } from "../BotClient.ts"
import { refusalWords } from "../CodeClient.ts"
import { ago } from "../Dates.ts"
import { HostedBots } from "../Kira.ts"
import { nowOf, nowSource } from "../Now.ts"
import { botChatHref, botsYoursHref } from "../routes.ts"
import { Page, PageColumn } from "../ui/uicontext/components/AppFrame.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { EmptyState } from "../ui/uicontext/components/EmptyState.ts"
import { SkeletonList } from "../ui/uicontext/components/Skeleton.ts"
import { Select } from "../ui/uicontext/components/FormControls.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, font, space } from "../ui/uicontext/components/tokens.stylex.ts"
import { botFileHref } from "./Chat.ts"
import { part } from "./parts.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"

// A bot's Library: every file it saved for this person as an output, in this conversation and
// their earlier ones with it, each with the run it came from and a download. What was not saved,
// and a conversation that can't be read, are said by name, never left out.

/**
 * Ten conversations' files from `from`. Read again after each turn that ended: `turns` is how many
 * have, and is only there to ask again.
 */
export class BotLibraryOf extends UiHttpApi.QueryService<BotLibraryOf>()("kira/BotLibraryOf", {
	api: BotApi,
	client: BotClient,
	group: "chat",
	endpoint: "library",
	args: { id: Schema.String, from: Schema.Int, turns: Schema.Int },
	request: ({ id, from }) => ({ params: { id }, query: { from } }),
	staleTime: "1 minute",
}) {}

/** The same over every bot of the person's, or one of them: `bot` null is all. */
export class BotsLibraryOf extends UiHttpApi.QueryService<BotsLibraryOf>()("kira/BotsLibraryOf", {
	api: BotApi,
	client: BotClient,
	group: "all",
	endpoint: "library",
	args: { bot: Schema.NullOr(Schema.String), from: Schema.Int },
	request: ({ bot, from }) => ({ query: { from, ...(bot === null ? {} : { bot }) } }),
	staleTime: "1 minute",
}) {}

/** What the panel says under its name. */
const LIBRARY_NOTE = {
	Chat: "Every file the bot saved for you as an output, in this conversation and your earlier ones with it. Newest first, ten conversations at a time. Archived conversations are not included.",
	Bots: "Every file your bots saved for you as an output. Newest conversations first, ten at a time. Archived conversations are not included.",
}

const styles = stylex.create({
	which: { width: 200, marginBlockEnd: 12 },
	panel: { display: "flex", flexDirection: "column", gap: space.md, minWidth: 0 },
	note: { margin: 0, fontSize: font.sm, color: color.muted, lineHeight: 1.5 },
	title: { margin: 0, fontSize: font.sm, fontWeight: 600 },
	list: { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column" },
	row: {
		display: "flex",
		alignItems: "baseline",
		flexWrap: "wrap",
		columnGap: space.md,
		paddingBlock: space.sm,
		borderBlockEndWidth: 1,
		borderBlockEndStyle: "solid",
		borderBlockEndColor: color.line,
		minWidth: 0,
	},
	file: {
		flex: "1 1 auto",
		minWidth: 0,
		overflowWrap: "anywhere",
		fontSize: font.sm,
		fontWeight: 500,
		color: color.fg,
		textDecoration: { default: "none", ":hover": "underline" },
	},
	meta: { fontSize: font.xs, color: color.muted },
	// where it is from, on a line of its own under the file
	from: { flexBasis: "100%", fontSize: font.xs, color: color.muted },
	link: { color: "inherit", textDecoration: { default: "none", ":hover": "underline" } },
})

const LibraryMessage = UiSchema.TaggedEnum({ ClickedMore: { next: Schema.Int } })
const LibraryEvents = UiSchema.TaggedEnum({ ShowedMore: { next: Schema.Int } })

/** Whose files: those of a chat's bot, or of every bot of the person's, or one of them. */
export const LibraryOf = UiSchema.TaggedEnum({
	Chat: { chat: Schema.String, turns: Schema.Int },
	Bots: { bot: Schema.NullOr(Schema.String) },
})

const LibraryPage = Html.component({
	name: "LibraryPage",
	props: Schema.Struct({
		of: LibraryOf,
		from: Schema.Int,
		/** the last page shown: it alone offers the next */
		last: Schema.Boolean,
	}),
	reads: { now: nowSource },
	model: Schema.Struct({}),
	message: LibraryMessage,
	events: LibraryEvents,
	queries: {
		library: {
			query: BotLibraryOf,
			args: ({ props: { of, from } }) =>
				of._tag === "Chat" ? { id: of.chat, from, turns: of.turns } : undefined,
		},
		every: {
			query: BotsLibraryOf,
			args: ({ props: { of, from } }) => (of._tag === "Bots" ? { bot: of.bot, from } : undefined),
		},
		bots: {
			query: HostedBots,
			args: ({ props }) => (props.of._tag === "Bots" ? {} : undefined),
		},
	},
}).make({
	init: () => ({}),
	update: ($, message) =>
		LibraryMessage.match(message, {
			ClickedMore: ({ next }) => $.set($.model).emit(LibraryEvents.ShowedMore({ next })),
		}),
	view: (h) => {
		const { of } = h.props
		const library = of._tag === "Chat" ? h.queries.library : h.queries.every
		const read = Option.getOrUndefined(AsyncResult.value(library))
		if (read === undefined) {
			if (!AsyncResult.isFailure(library)) {
				return SkeletonList(h, { label: "Loading the library", shape: "rows", count: 3 })
			}
			const why = Option.getOrUndefined(Option.map(AsyncResult.error(library), refusalWords))
			return InlineNotice(h, {
				tone: "danger",
				text: ["Couldn't read the library just now.", why].filter(Boolean).join(" "),
			})
		}
		const now = nowOf(h)
		const names = new Map(
			Option.getOrElse(AsyncResult.value(h.queries.bots), () => []).map((bot) => [
				bot.id,
				bot.name,
			]),
		)
		const byWhom = (one: { readonly bot: string }) =>
			of._tag === "Bots" && names.has(one.bot) ? `, by ${names.get(one.bot)}` : ""
		const from = (one: { readonly chat: string; readonly title: string }) =>
			h.a
				.attrs({ href: botChatHref(one.chat), ...sx(styles.link) })
				.children(
					of._tag === "Chat" && one.chat === of.chat
						? "this conversation"
						: one.title.trim() || "a conversation",
				)
		return h.div.attrs(sx(styles.panel)).children(
			read.unread.map((one) =>
				h.p
					.key(`unread:${one.chat}`)
					.attrs({ role: "alert", ...sx(styles.note) })
					.children("Not all files of ", from(one), ` could be listed. ${one.why}`),
			),
			read.files.length === 0 &&
				read.unread.length === 0 &&
				read.skipped.length === 0 &&
				(h.props.from === 0 && read.next === null
					? EmptyState(h, {
							title: "Nothing saved yet",
							hint: "Ask the bot for a file, such as a report or a spreadsheet. It is listed here when its turn ends.",
							density: "compact",
						})
					: h.p.attrs(sx(styles.note)).children("These conversations have no saved files.")),
			read.files.length > 0 &&
				h.ul.attrs({ "aria-label": "Saved files", ...sx(styles.list) }).children(
					read.files.map((file) =>
						h.li
							.key(`${file.chat}:${file.id}`)
							.attrs(sx(styles.row))
							.children(
								h.a
									.attrs({
										href: botFileHref(file.chat, file.id),
										download: file.name,
										"aria-label": `Download ${file.name}, ${bytesWords(file.size)}`,
										...sx(styles.file),
									})
									.children(file.name),
								h.span.attrs(sx(styles.meta)).children(bytesWords(file.size)),
								h.span
									.attrs(sx(styles.from))
									.children(
										`Saved ${ago(file.at, now)}, run ${file.turn} of `,
										from(file),
										byWhom(file),
									),
							),
					),
				),
			read.skipped.length > 0 &&
				h.h3.attrs(sx(styles.title)).children("Not saved by the agent service"),
			read.skipped.length > 0 &&
				h.ul.attrs({ "aria-label": "Not saved", ...sx(styles.list) }).children(
					read.skipped.map((one) =>
						h.li
							.key(`${one.chat}:${one.turn}:${one.path ?? "run"}`)
							.attrs(sx(styles.row))
							.children(
								h.span.attrs(sx(styles.file)).children(one.path ?? `Every file of run ${one.turn}`),
								h.span
									.attrs(sx(styles.from))
									.children(`${one.reason} Run ${one.turn} of `, from(one), byWhom(one)),
							),
					),
				),
			h.props.last &&
				read.next !== null &&
				Button(h, { size: "sm", emphasis: "ghost" })
					.on("click", LibraryMessage.ClickedMore({ next: read.next }))
					.children("Show earlier conversations"),
		)
	},
})

/** The Library of a chat's bot for its person, or of every bot of a person's. */
export const LibraryPanel = Html.component({
	name: "LibraryPanel",
	props: Schema.Struct({ of: LibraryOf }),
	model: Schema.Struct({
		/** where each page shown after the first starts */
		more: Schema.Array(Schema.Int),
	}),
	message: LibraryEvents,
}).make({
	init: () => ({ more: [] }),
	update: ($, message) =>
		LibraryEvents.match(message, {
			ShowedMore: ({ next }) =>
				$.model.more.includes(next) ? $.model : $.evolve({ more: (more) => [...more, next] }),
		}),
	view: (h, model) => {
		const pages = [0, ...model.more]
		return h.section.attrs({ "aria-label": "Library", ...sx(styles.panel) }).children(
			h.p.attrs(sx(styles.note)).children(LIBRARY_NOTE[h.props.of._tag]),
			pages.map((from, index) =>
				LibraryPage(h, {
					key: `from:${from}`,
					props: {
						of: h.props.of,
						from,
						last: index === pages.length - 1,
					},
					onEmit: ({ next }) => LibraryEvents.ShowedMore({ next }),
				}),
			),
		)
	},
})

const FilesMessage = UiSchema.TaggedEnum({ ChoseBot: { bot: Schema.NullOr(Schema.String) } })

/** Every file a person's bots saved for them, or one bot's. */
export const BotsFiles = Html.component({
	name: "BotsFiles",
	model: Schema.Struct({ bot: Schema.NullOr(Schema.String) }),
	message: FilesMessage,
	queries: { bots: { query: HostedBots, args: () => ({}) } },
}).make({
	init: () => ({ bot: null }),
	update: ($, message) => FilesMessage.match(message, { ChoseBot: ({ bot }) => $.evolve({ bot }) }),
	head: () => [Head.title("Saved files · Bots · kira")],
	view: (h, model) => {
		const bots = Option.getOrElse(AsyncResult.value(h.queries.bots), () => [])
		return Page(
			h,
			{ trail: [{ label: "Your bots", href: botsYoursHref() }, { label: "Saved files" }] },
			PageColumn(
				h,
				{ style: part.body },
				bots.length > 1 &&
					h.div.attrs(sx(styles.which)).children(
						Select(h, { size: "sm" })
							.attrs({ "aria-label": "Bot" })
							.value(model.bot ?? "")
							.on("change", ({ value }) =>
								FilesMessage.ChoseBot({ bot: value === "" ? null : value }),
							)
							.children(
								h.option.key("all").attrs({ value: "" }).children("Every bot"),
								bots.map((bot) => h.option.key(bot.id).attrs({ value: bot.id }).children(bot.name)),
							),
					),
				LibraryPanel(h, {
					key: `files:${model.bot ?? "all"}`,
					props: { of: LibraryOf.Bots({ bot: model.bot }) },
				}),
			),
		)
	},
})
