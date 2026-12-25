import { PICTURE_SERVICE } from "@kira/board/Pictures"
import { SecretValue } from "@kira/board/SecretRefs"
import { Option, Redacted, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { askAnAdmin, GetMe, People } from "../Kira.ts"
import { PictureKeyOf, RemovePictureKey, SetPictureKey } from "../PictureKey.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { ConfirmDialog } from "../ui/uicontext/components/Dialog.ts"
import { Input } from "../ui/uicontext/components/FormControls.ts"
import { localeSource } from "../ui/uicontext/components/locale/key.ts"
import { labels as wordsOf } from "../ui/uicontext/components/locale/labels.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { pictureKeyLabels } from "./locale/en/pictureKey.ts"
import { failed, part, row } from "./parts.ts"
import { stillOpen } from "../StillOpen.ts"

const { t: say } = wordsOf(pictureKeyLabels)
const service = PICTURE_SERVICE

// The key that pays for the pictures bots make, under the model keys. Typed once and let go of as it
// is sent.

const NOTHING = Redacted.make("")
const isValue = Schema.is(SecretValue)

const Message = UiSchema.TaggedEnum({
	Typed: { value: Schema.Redacted(Schema.String) },
	Submitted: {},
	AskedRemove: {},
	KeptIt: {},
	Removed: {},
	Settled: { error: Schema.NullOr(Schema.String) },
})

export const PictureKey = Html.component({
	name: "SettingsPictureKey",
	reads: { locale: localeSource },
	model: Schema.Struct({
		typed: Schema.Redacted(Schema.String),
		busy: Schema.Boolean,
		removing: Schema.Boolean,
		error: Schema.NullOr(Schema.String),
	}),
	message: Message,
	// a key is never written to the browser's history
	restore: false,
	queries: {
		key: { query: PictureKeyOf, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
		people: { query: People, args: () => ({}) },
	},
}).make({
	init: () => ({ typed: NOTHING, busy: false, removing: false, error: null }),
	update: ($, message) =>
		Message.match(message, {
			Typed: ({ value }) => $.evolve({ typed: value }),
			Submitted: () => {
				const value = Redacted.value($.model.typed).trim()
				if ($.model.busy) {
					return $.model
				}
				if (!isValue(value)) {
					return $.evolve({ error: say($, "settings.pictureKey.bad") })
				}
				return $.evolve({ typed: NOTHING, busy: true, error: null }).run(
					SetPictureKey.make({ value: Redacted.make(value) }).pipe(
						Command.match({
							onSuccess: () => Message.Settled({ error: null }),
							onFailure: (error: string) => Message.Settled({ error }),
						}),
					),
				)
			},
			AskedRemove: () => $.evolve({ removing: true }),
			KeptIt: () => $.evolve({ removing: false }),
			Removed: () =>
				$.evolve({ removing: false, busy: true, error: null }).run(
					RemovePictureKey.make({}).pipe(
						Command.match({
							onSuccess: () => Message.Settled({ error: null }),
							onFailure: (error: string) => Message.Settled({ error }),
						}),
					),
				),
			Settled: ({ error }) => $.evolve({ busy: false, error }),
		}),
	view: (h, { typed, busy, removing, error }) => {
		const heading = [
			h.h3.attrs(sx(part.heading)).children(say(h, "settings.pictureKey.title")),
			h.p
				.attrs(sx(part.lede, part.afterHeading))
				.children(say(h, "settings.pictureKey.lede", { service })),
		]
		const read = Option.getOrElse(stillOpen(h.queries.key), () => undefined)
		if (read === undefined) {
			return h.div
				.attrs(sx(part.section))
				.children(
					...heading,
					failed(
						h,
						AsyncResult.isFailure(h.queries.key) ? say(h, "settings.pictureKey.unread") : null,
					),
				)
		}
		const { canKeep, key } = read
		const ask = askAnAdmin(h.queries.me, h.queries.people)
		return h.div.attrs(sx(part.section)).children(
			...heading,
			ask !== null && h.p.attrs(sx(part.lede)).children(ask),
			h.div
				.attrs(sx(part.card))
				.children(
					row(
						h,
						say(h, "settings.pictureKey.label", { service }),
						h.span
							.attrs(sx(part.hint))
							.children(
								key === null
									? say(h, "settings.pictureKey.none")
									: say(h, "settings.pictureKey.set", { by: key.by }),
							),
						key !== null && ask === null
							? Button(h, { size: "sm", emphasis: "ghost" })
									.disabled(busy)
									.on("click", Message.AskedRemove())
									.children(say(h, "settings.pictureKey.remove"))
							: null,
					),
				),
			!canKeep && h.p.attrs(sx(part.lede)).children(say(h, "settings.pictureKey.cannot")),
			canKeep &&
				ask === null &&
				h.form
					.attrs(sx(part.inviteForm))
					.on("submit", Message.Submitted(), { preventDefault: true })
					.children(
						Input(h, { size: "sm" })
							.attrs({
								type: "password",
								autocomplete: "off",
								spellcheck: "false",
								"aria-label": say(h, "settings.pictureKey.label", { service }),
							})
							.value(Redacted.value(typed))
							.on("input", ({ value }) => Message.Typed({ value: Redacted.make(value) })),
						Button(h, { size: "sm", type: "submit" })
							.disabled(busy || Redacted.value(typed).trim() === "")
							.children(
								say(h, key === null ? "settings.pictureKey.save" : "settings.pictureKey.replace"),
							),
					),
			failed(h, error),
			ConfirmDialog(h, {
				key: "remove-picture-key",
				open: removing,
				title: say(h, "settings.pictureKey.removeTitle"),
				description: say(h, "settings.pictureKey.removeWords"),
				confirmLabel: say(h, "settings.pictureKey.remove"),
				onCancel: Message.KeptIt(),
				onConfirm: Message.Removed(),
			}),
		)
	},
})
