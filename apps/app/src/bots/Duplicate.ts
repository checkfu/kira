import type { HostedBotCopied } from "@kira/board/Api"
import { Schema } from "effect"
import { Command, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { CopyBot, failureText } from "../Kira.ts"
import type { Failure } from "../kira/Client.ts"
import { AppRoute } from "../routes.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { part } from "./parts.ts"

const DuplicateMessage = UiSchema.TaggedEnum({
	Clicked: {},
	Copied: { id: Schema.String },
	Failed: { reason: Schema.String },
})

/** Makes another bot like this one of one's own, and opens it. */
export const Duplicate = Html.component({
	name: "BotDuplicate",
	props: Schema.Struct({ bot: Schema.String }),
	model: Schema.Struct({ copying: Schema.Boolean, error: Schema.NullOr(Schema.String) }),
	message: DuplicateMessage,
	restore: false,
}).make({
	init: () => ({ copying: false, error: null }),
	update: ($, message) =>
		DuplicateMessage.match(message, {
			Clicked: () =>
				$.model.copying
					? $.model
					: $.evolve({ copying: true, error: null }).run(
							CopyBot.make({ from: $.props.bot }).pipe(
								Command.match({
									onSuccess: ({ bot }: HostedBotCopied) => DuplicateMessage.Copied({ id: bot.id }),
									onFailure: (failure: typeof Failure.Type) =>
										DuplicateMessage.Failed({ reason: failureText(failure) }),
								}),
							),
						),
			Copied: ({ id }) =>
				$.evolve({ copying: false }).run(
					Router.push(AppRoute, AppRoute.HostedBot({ params: { id } })).pipe(Command.asNoop),
				),
			Failed: ({ reason }) => $.evolve({ copying: false, error: reason }),
		}),
	view: (h, { copying, error }) =>
		h.div.children(
			Button(h, { size: "sm", emphasis: "outline" })
				.attrs({
					title:
						"Makes a bot told the same, with its skills, tasks and watches. They start off, so nothing runs twice.",
				})
				.disabled(copying)
				.on("click", DuplicateMessage.Clicked())
				.children(copying ? "Duplicating…" : "Duplicate"),
			error !== null && h.p.attrs({ role: "alert", ...sx(part.hint) }).children(error),
		),
})
