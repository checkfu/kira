import * as stylex from "@stylexjs/stylex"
import { Redacted, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Asked, BUSY, ended, failureOf, IDLE, isBusy, withoutFailure } from "./Asked.ts"
import { SIGNING_UNNAMED } from "./AutomationPageWords.ts"
import { failureText } from "./Kira.ts"
import { KeepWebhookSecret } from "./kira/AutomationSecrets.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { FormField, Input } from "./ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// The value a webhook's check signs deliveries with, kept from the trigger card. It is typed here
// and sent, the once, to the server's keeping by the automation: this component holds it in no
// state, and nothing of it is saved for Back or a reload.

const styles = stylex.create({
	form: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: space.sm },
	note: { margin: 0, fontSize: font.base, color: color.muted },
})

/** What a page showing the card has to provide: the command that keeps the value. */
export type SigningSecretNeeds = KeepWebhookSecret

const SigningSecretMessage = UiSchema.TaggedEnum({
	Typed: {},
	SubmittedSigningSecretForm: {
		fields: Schema.Redacted(Schema.Record(Schema.String, Schema.String)),
	},
	Settled: { error: Schema.NullOr(Schema.String) },
})

const FIELD = "check-secret-value"

/** The card's form for the signing secret's value: `name` is the secret the check signs with. */
export const SigningSecretForm = Html.component({
	name: "SigningSecretForm",
	props: Schema.Struct({ automation: Schema.String, name: Schema.String }),
	// how many values were kept: each starts the form again empty, for a value is never shown again
	model: Schema.Struct({ asked: Asked, kept: Schema.Int }),
	message: SigningSecretMessage,
	// what is being typed is the form's alone
	restore: false,
}).make({
	init: () => ({ asked: IDLE, kept: 0 }),
	update: ($, message) =>
		SigningSecretMessage.match(message, {
			Typed: () => $.evolve({ asked: withoutFailure }),
			SubmittedSigningSecretForm: ({ fields }) => {
				const value = (Redacted.value(fields)[FIELD] ?? "").trim()
				if (value === "" || isBusy($.model.asked)) {
					return $.model
				}
				return $.props.name === ""
					? $.evolve({ asked: ended(SIGNING_UNNAMED) })
					: $.evolve({ asked: BUSY }).run(
							KeepWebhookSecret.make({
								automation: $.props.automation,
								name: $.props.name,
								value: Redacted.make(value),
							}).pipe(
								Command.match({
									onSuccess: ({ error }) => SigningSecretMessage.Settled({ error }),
									onFailure: (failure: Parameters<typeof failureText>[0]) =>
										SigningSecretMessage.Settled({ error: failureText(failure) }),
								}),
							),
						)
			},
			// refused, the form stays as it was typed
			Settled: ({ error }) =>
				$.evolve({
					asked: ended(error),
					kept: error === null ? $.model.kept + 1 : $.model.kept,
				}),
		}),
	view: (h, model) => {
		const busy = isBusy(model.asked)
		const failed = failureOf(model.asked)
		return h.form
			.key(`${FIELD}:${model.kept}`)
			.attrs({ "aria-label": "Keep the signing secret", ...sx(styles.form) })
			.on("submit", ({ fields }) =>
				SigningSecretMessage.SubmittedSigningSecretForm({ fields: Redacted.make(fields) }),
			)
			.children(
				FormField(h, { id: FIELD, label: "The secret's value" }, (attrs) =>
					Input(h, { size: "sm" })
						.attrs({
							...attrs,
							type: "password",
							name: FIELD,
							autocomplete: "off",
							spellcheck: "false",
						})
						.on("input", SigningSecretMessage.Typed()),
				),
				h.span
					.attrs(sx(styles.note))
					.children(
						model.kept > 0 && failed === null
							? "Kept. It is never shown again."
							: "Keep this, then save the draft: it goes to the address's check and is never shown again.",
					),
				failed !== null && InlineNotice(h, { tone: "danger", text: failed }),
				Button(h, { size: "sm", tone: "primary", type: "submit" })
					.attrs({ disabled: busy ? "" : undefined })
					.children(busy ? "Keeping…" : "Keep it"),
			)
	},
})
