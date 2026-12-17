import type { HostedBot } from "@kira/board/HostedBots"
import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Asked, askedAtRest, BUSY, ended, failureOf, IDLE, isBusy } from "../Asked.ts"
import { EditHostedBot, settledAs } from "../kira.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { Dialog, DialogBody } from "../ui/uicontext/components/Dialog.ts"
import { FormField, Input } from "../ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import * as stylex from "@stylexjs/stylex"
import { FacePicker, faceOf, faceMark } from "./Face.ts"

// A bot's name and face, changed after it is made: the same two fields its dialog asks, in a dialog
// of their own on its page. Only its person opens it. The host hears of a new name before the bot's
// next chat starts (the board marks the bot behind), so a rename needs nothing more here.

const LookMessage = UiSchema.TaggedEnum({
	ChangedOpen: { open: Schema.Boolean },
	TypedName: { value: Schema.String },
	PickedMark: { value: Schema.String },
	ClickedSave: {},
	Saved: { error: Schema.NullOr(Schema.String) },
})

const styles = stylex.create({
	fields: { display: "flex", flexDirection: "column", gap: 12 },
})

/** The mark a bot is drawn with: its stored one, or the face its id fixes, as a picker keeps it. */
const markOf = (bot: Pick<HostedBot, "id" | "emoji">) => faceMark(faceOf(bot))

/** Rename a bot or change its face: a button that opens the dialog. */
export const Look = Html.component({
	name: "BotLook",
	props: Schema.Struct({
		bot: Schema.Struct({ id: Schema.String, name: Schema.String, emoji: Schema.String }),
	}),
	model: Schema.Struct({
		open: Schema.Boolean,
		/** what is typed, once the dialog has been opened on it */
		name: Schema.String,
		mark: Schema.String,
		asked: Asked,
	}),
	message: LookMessage,
	restore: (model) => ({ ...model, asked: askedAtRest(model.asked) }),
}).make({
	init: ({ props }) => ({
		open: false,
		name: props.bot.name,
		mark: markOf(props.bot),
		asked: IDLE,
	}),
	update: ($, message) =>
		LookMessage.match(message, {
			// opened, it starts from the bot as it stands now; closed, it lets go of what was typed
			ChangedOpen: ({ open }) =>
				isBusy($.model.asked)
					? $.model
					: $.evolve({
							open,
							name: $.props.bot.name,
							mark: markOf($.props.bot),
							asked: IDLE,
						}),
			TypedName: ({ value }) => $.evolve({ name: value }),
			PickedMark: ({ value }) => $.evolve({ mark: value }),
			ClickedSave: () => {
				const name = $.model.name.trim()
				if (isBusy($.model.asked) || name === "") {
					return $.model
				}
				// only what changed is sent: a bot's other fields, and its host, stay as they are
				const edit = {
					...(name === $.props.bot.name ? {} : { name }),
					...($.model.mark === markOf($.props.bot) ? {} : { emoji: $.model.mark }),
				}
				return Object.keys(edit).length === 0
					? $.evolve({ open: false })
					: $.evolve({ asked: BUSY }).run(
							EditHostedBot.make({ id: $.props.bot.id, edit }).pipe(
								settledAs((error) => LookMessage.Saved({ error })),
							),
						)
			},
			Saved: ({ error }) =>
				error === null ? $.evolve({ open: false, asked: IDLE }) : $.evolve({ asked: ended(error) }),
		}),
	view: (h, model) => {
		const saving = isBusy(model.asked)
		const failed = failureOf(model.asked)
		return Dialog(h, {
			key: "change-look",
			open: model.open,
			onOpenChange: (open) => LookMessage.ChangedOpen({ open }),
			title: "Name and face",
			onSubmit: LookMessage.ClickedSave(),
			trigger: (parts) =>
				parts.trigger(Button(h, { size: "sm", emphasis: "outline" })).children("Edit"),
			children: DialogBody(
				h,
				h.div.attrs(sx(styles.fields)).children(
					FormField(h, { id: "bot-look-name", label: "Name", required: true }, (attrs) =>
						Input(h, { size: "sm" })
							.attrs({ ...attrs, maxLength: "60", autofocus: "" })
							.value(model.name)
							.on("input", ({ value }) => LookMessage.TypedName({ value })),
					),
					FormField(h, { id: "bot-look-mark", label: "Looks like", group: true }, (attrs) =>
						FacePicker(h, {
							attrs,
							picked: model.mark,
							onPick: (value) => LookMessage.PickedMark({ value }),
						}),
					),
					failed !== null && InlineNotice(h, { tone: "danger", text: failed }),
				),
			),
			footer: [
				Button(h, { size: "sm", emphasis: "ghost" })
					.on("click", LookMessage.ChangedOpen({ open: false }))
					.children("Cancel"),
				Button(h, { size: "sm", tone: "primary", type: "submit" })
					.disabled(saving || model.name.trim() === "")
					.children(saving ? "Saving…" : "Save"),
			],
		})
	},
})
