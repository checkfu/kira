import { BotLibrary } from "@kira/board/BotLibrary"
import { Effect, Option, Schema } from "effect"
import { Query, UiSchema } from "effect/ui"
import { HttpClient, HttpClientRequest } from "effect/http"
import { AsyncResult } from "effect/reactivity"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { bytesWords } from "../CodeFiles.ts"
import { call } from "../CodeRun.ts"
import { ago } from "../Dates.ts"
import { nowOf, nowSource } from "../Now.ts"
import { botChatHref } from "../routes.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { EmptyState } from "../ui/uicontext/components/EmptyState.ts"
import { SkeletonList } from "../ui/uicontext/components/Skeleton.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, font, space } from "../ui/uicontext/components/tokens.stylex.ts"
import { botFileHref } from "./Chat.ts"

// A bot's Library: every file it saved for this person as an output, in this conversation and
// their earlier ones with it, each with the run it came from and a download. What was not saved,
// and a conversation that can't be read, are said by name, never left out.

/**
 * Ten conversations' files from `from`. Read again after each turn that ended: `turns` is how many
 * have, and is only there to ask again.
 */
export class BotLibraryOf extends Query.Service<BotLibraryOf>()("kira/BotLibraryOf", {
	args: { id: Schema.String, from: Schema.Int, turns: Schema.Int },
	success: BotLibrary,
	/** the server's words for why not */
	error: Schema.String,
	staleTime: "1 minute",
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id, from }) =>
					call(
						http,
						HttpClientRequest.get(`/api/bots/chats/${id}/library`).pipe(
							HttpClientRequest.setUrlParam("from", String(from)),
						),
						BotLibrary,
					),
		),
	)
}

/** What the panel says under its name. */
export const LIBRARY_NOTE =
	"Every file the bot saved for you as an output, in this conversation and your earlier ones with it. Newest first, ten conversations at a time. Archived conversations are not included."

const styles = stylex.create({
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

const LibraryPage = Html.component({
	name: "LibraryPage",
	props: Schema.Struct({
		chat: Schema.String,
		from: Schema.Int,
		turns: Schema.Int,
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
			args: ({ props }) => ({ id: props.chat, from: props.from, turns: props.turns }),
		},
	},
}).make({
	init: () => ({}),
	update: ($, message) =>
		LibraryMessage.match(message, {
			ClickedMore: ({ next }) => $.set($.model).emit(LibraryEvents.ShowedMore({ next })),
		}),
	view: (h) => {
		const read = Option.getOrUndefined(AsyncResult.value(h.queries.library))
		if (read === undefined) {
			if (!AsyncResult.isFailure(h.queries.library)) {
				return SkeletonList(h, { label: "Loading the library", shape: "rows", count: 3 })
			}
			const why = Option.getOrUndefined(AsyncResult.error(h.queries.library))
			return h.p
				.attrs({ role: "alert", ...sx(styles.note) })
				.children(["Couldn't read the library just now.", why].filter(Boolean).join(" "))
		}
		const now = nowOf(h)
		const from = (one: { readonly chat: string; readonly title: string }) =>
			h.a
				.attrs({ href: botChatHref(one.chat), ...sx(styles.link) })
				.children(
					one.chat === h.props.chat ? "this conversation" : one.title.trim() || "a conversation",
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
									.children(`Saved ${ago(file.at, now)}, run ${file.turn} of `, from(file)),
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
									.children(`${one.reason} Run ${one.turn} of `, from(one)),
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

/** The Library of a chat's bot, for the chat's person. */
export const LibraryPanel = Html.component({
	name: "LibraryPanel",
	props: Schema.Struct({ chat: Schema.String, turns: Schema.Int }),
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
			h.p.attrs(sx(styles.note)).children(LIBRARY_NOTE),
			pages.map((from, index) =>
				LibraryPage(h, {
					key: `from:${from}`,
					props: {
						chat: h.props.chat,
						from,
						turns: h.props.turns,
						last: index === pages.length - 1,
					},
					onEmit: ({ next }) => LibraryEvents.ShowedMore({ next }),
				}),
			),
		)
	},
})
