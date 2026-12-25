import * as stylex from "@stylexjs/stylex"
import { Effect, Option, Schema } from "effect"
import { HttpClient, HttpClientRequest } from "effect/http"
import { AsyncResult } from "effect/reactivity"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { AppCommand } from "../AppCommand.ts"
import { Asked, askedAtRest, BUSY, ended, failureOf, IDLE, isBusy } from "../Asked.ts"
import { refusalWords } from "../CodeClient.ts"
import { ago } from "../Dates.ts"
import { problemOf } from "../kira/Client.ts"
import { lookingOf, lookingSource } from "../Looking.ts"
import { nowOf, nowSource } from "../Now.ts"
import { bytesWords } from "../SizeWords.ts"
import { ConfirmDialog } from "../ui/uicontext/components/Dialog.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, font, space } from "../ui/uicontext/components/tokens.stylex.ts"
import { KeptFilesOf } from "./LibraryReads.ts"
import { stillOpen } from "../StillOpen.ts"

// The text files a bot keeps for its person between their conversations. The bot writes them as it
// works; here its person reads what there is, downloads one, or deletes it. None kept, none shown,
// unless the agent service lost them: that is said.

const keptHref = (bot: string, file: string) => `/api/bots/${bot}/kept/${file}`

/** Deletes a file a bot keeps for the person who asks. */
export class DropKeptFile extends AppCommand.Service<DropKeptFile>()("kira/DropKeptFile", {
	args: { bot: Schema.String, file: Schema.String, moved: Schema.Int },
	success: Schema.Struct({ error: Schema.NullOr(Schema.String) }),
	invalidates: ({ bot, moved }) => [KeptFilesOf.entry({ bot, moved })],
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ bot, file }) =>
					http.execute(HttpClientRequest.delete(keptHref(bot, file))).pipe(
						Effect.flatMap((response) =>
							response.status < 300
								? Effect.succeed(null)
								: Effect.map(problemOf(response), (said) => said ?? "It couldn't be deleted."),
						),
						Effect.map((error) => ({ error })),
						Effect.orElseSucceed(() => ({ error: "Couldn't reach the workspace. Try again." })),
					),
		),
	)
}

const styles = stylex.create({
	panel: { display: "flex", flexDirection: "column", gap: space.sm, minWidth: 0 },
	title: { margin: 0, fontSize: font.sm, fontWeight: 600 },
	section: { marginBlockStart: 24 },
	sectionTitle: { fontSize: font.base },
	note: { margin: 0, fontSize: font.sm, color: color.muted, lineHeight: 1.5 },
	list: { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column" },
	row: {
		display: "flex",
		alignItems: "center",
		columnGap: space.md,
		paddingBlock: space.xs,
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
	meta: { flexShrink: 0, fontSize: font.xs, color: color.muted },
})

const Named = Schema.Struct({ id: Schema.String, path: Schema.String })
const KeptMessage = UiSchema.TaggedEnum({
	ClickedDelete: { file: Named },
	Canceled: {},
	Confirmed: { file: Named },
	Settled: { error: Schema.NullOr(Schema.String) },
})

export const KeptFiles = Html.component({
	name: "KeptFiles",
	props: Schema.Struct({
		bot: Schema.String,
		/** a number that moves as its conversations do, which is only there to ask again */
		moved: Schema.Int,
		/** a section of the bot's page, not a part of a panel */
		section: Schema.Boolean,
	}),
	reads: { looking: lookingSource, now: nowSource },
	model: Schema.Struct({ deleting: Schema.NullOr(Named), asked: Asked }),
	message: KeptMessage,
	restore: ({ asked }) => ({ deleting: null, asked: askedAtRest(asked) }),
	queries: { kept: { query: KeptFilesOf, args: ({ props: { bot, moved } }) => ({ bot, moved }) } },
}).make({
	init: () => ({ deleting: null, asked: IDLE }),
	update: ($, message) =>
		KeptMessage.match(message, {
			ClickedDelete: ({ file }) => $.evolve({ deleting: file, asked: IDLE }),
			Canceled: () => $.evolve({ deleting: null }),
			Confirmed: ({ file }) =>
				isBusy($.model.asked)
					? $.model
					: $.evolve({ asked: BUSY }).run(
							DropKeptFile.make({ bot: $.props.bot, moved: $.props.moved, file: file.id }).pipe(
								Command.map(({ error }) => KeptMessage.Settled({ error })),
							),
						),
			Settled: ({ error }) => $.evolve({ deleting: null, asked: ended(error) }),
		}),
	view: (h, model) => {
		const { bot } = h.props
		const { kept } = h.queries
		const read = Option.getOrUndefined(stillOpen(kept))
		const files = read?.files ?? []
		const lost = read?.lost === true
		const unread = AsyncResult.isFailure(kept)
			? Option.getOrUndefined(Option.map(AsyncResult.error(kept), refusalWords))
			: undefined
		const failed = failureOf(model.asked)
		if (files.length === 0 && !lost && !AsyncResult.isFailure(kept) && failed === null) {
			return h.div.children()
		}
		const now = nowOf(h)
		return h.section
			.attrs({ "aria-label": "Kept files", ...sx(styles.panel, h.props.section && styles.section) })
			.children(
				(h.props.section ? h.h2 : h.h3)
					.attrs(sx(styles.title, h.props.section && styles.sectionTitle))
					.children("Kept files"),
				AsyncResult.isFailure(kept) &&
					InlineNotice(h, {
						tone: "danger",
						text: ["Couldn't read the kept files just now.", unread].filter(Boolean).join(" "),
					}),
				lost &&
					!AsyncResult.isFailure(kept) &&
					InlineNotice(h, {
						tone: "info",
						text: "Any text files this bot kept for you are gone: the agent service no longer has them. It can keep new ones from your next conversation on.",
					}),
				failed !== null && InlineNotice(h, { tone: "danger", text: failed }),
				files.length > 0 &&
					h.p
						.attrs(sx(styles.note))
						.children("The bot's own working files, there in each conversation you start with it."),
				files.length > 0 &&
					h.ul.attrs({ "aria-label": "Kept files", ...sx(styles.list) }).children(
						files.map((file) =>
							h.li
								.key(file.id)
								.attrs(sx(styles.row))
								.children(
									h.a
										.attrs({
											href: keptHref(bot, file.id),
											download: file.path.slice(file.path.lastIndexOf("/") + 1),
											"aria-label": `Download ${file.path}, ${bytesWords(file.size)}`,
											...sx(styles.file),
										})
										.children(file.path),
									h.span
										.attrs(sx(styles.meta))
										.children(`${bytesWords(file.size)}, ${ago(file.at, now)}`),
									!lookingOf(h) &&
										Button(h, { size: "sm", emphasis: "ghost" })
											.attrs({ "aria-label": `Delete ${file.path}` })
											.on(
												"click",
												KeptMessage.ClickedDelete({ file: { id: file.id, path: file.path } }),
											)
											.children("Delete"),
								),
						),
					),
				model.deleting !== null &&
					ConfirmDialog(h, {
						key: "delete-kept",
						open: true,
						title: `Delete ${model.deleting.path}?`,
						description:
							"The bot will not have it in its next conversations. This can't be undone.",
						confirmLabel: "Delete",
						confirmDisabled: isBusy(model.asked),
						onCancel: KeptMessage.Canceled(),
						onConfirm: KeptMessage.Confirmed({ file: model.deleting }),
					}),
			)
	},
})
