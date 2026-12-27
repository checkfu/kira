import { BotFileOf, NEVER_IN_A_FILE } from "@kira/board/BotFile"
import type { BotFileMade } from "@kira/board/BotFile"
import { Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Asked, askedAtRest, BUSY, ended, failureOf, IDLE, isBusy } from "../Asked.ts"
import { failureText, TakeBotFile } from "../Kira.ts"
import type { Failure } from "../kira/Client.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { Switch } from "../ui/uicontext/components/Switch.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { exportName } from "./Export.ts"
import { part } from "./parts.ts"

// A bot, or a group with its bots, saved as a file to bring into another workspace. What is never in
// one is said before it is saved; what of these bots was left out, once it is.

const SaveFileMessage = UiSchema.TaggedEnum({
	Clicked: {},
	ToggledPaused: { includePaused: Schema.Boolean },
	Saved: { left: Schema.Array(Schema.String) },
	Failed: { reason: Schema.String },
})

export const SaveFile = Html.component({
	name: "BotSaveFile",
	props: Schema.Struct({
		of: BotFileOf,
		/** what the bot or the group is called: the file is named by it */
		name: Schema.String,
	}),
	model: Schema.Struct({
		asked: Asked,
		includePaused: Schema.Boolean,
		/** what the file just saved does not hold; null before one is */
		left: Schema.NullOr(Schema.Array(Schema.String)),
	}),
	message: SaveFileMessage,
	restore: (model) => ({ ...model, asked: askedAtRest(model.asked) }),
}).make({
	init: () => ({ asked: IDLE, includePaused: false, left: null }),
	update: ($, message) =>
		SaveFileMessage.match(message, {
			ToggledPaused: ({ includePaused }) => $.evolve({ includePaused, left: null }),
			Clicked: () =>
				isBusy($.model.asked)
					? $.model
					: $.evolve({ asked: BUSY, left: null }).run(
							TakeBotFile.make({
								of: $.model.includePaused ? { ...$.props.of, includePaused: true } : $.props.of,
								name: exportName($.props.name, "bots.json"),
							}).pipe(
								Command.match({
									onSuccess: ({ left }: BotFileMade) => SaveFileMessage.Saved({ left }),
									onFailure: (failure: typeof Failure.Type) =>
										SaveFileMessage.Failed({ reason: failureText(failure) }),
								}),
							),
						),
			Saved: ({ left }) => $.evolve({ asked: IDLE, left }),
			Failed: ({ reason }) => $.evolve({ asked: ended(reason) }),
		}),
	view: (h, { asked, includePaused, left }) => {
		const failed = failureOf(asked)
		return h.div.children(
			h.p
				.attrs(sx(part.hint))
				.children(
					`${h.props.of._tag === "Bot" ? "The bot" : "Every bot here"} as it is told, with its skills, tasks and watches, to bring into another workspace. ${NEVER_IN_A_FILE}`,
				),
			Switch(h, {
				key: "include-paused",
				label: "Include paused tasks and watches",
				checked: includePaused,
				disabled: isBusy(asked),
				onToggle: (includePaused) => SaveFileMessage.ToggledPaused({ includePaused }),
			}),
			Button(h, { size: "sm", emphasis: "outline" })
				.disabled(isBusy(asked))
				.on("click", SaveFileMessage.Clicked())
				.children(isBusy(asked) ? "Saving…" : "Download as a file"),
			left !== null &&
				h.div
					.attrs({ role: "status", ...sx(part.hint) })
					.children(
						left.length === 0 ? "Saved." : "Saved. Left out of it:",
						left.length > 0 && h.ul.children(left.map((line) => h.li.key(line).children(line))),
					),
			failed !== null && h.p.attrs({ role: "alert", ...sx(part.hint) }).children(failed),
		)
	},
})
