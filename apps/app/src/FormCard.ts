import type { AskedField } from "@kira/board/ServerForms"
import { FormAnswer, FormShown, wantedOf } from "@kira/board/ServerForms"
import * as stylex from "@stylexjs/stylex"
import { Effect, Schema } from "effect"
import { HttpClient, HttpClientRequest } from "effect/http"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { AppCommand } from "./AppCommand.ts"
import { Asked, BUSY, ended, failureOf, IDLE, isBusy } from "./Asked.ts"
import { call, CodeAsks } from "./CodeRun.ts"
import { CodeSessions, TeamCodeSessions } from "./Kira.ts"
import { CodeGet } from "./kira/Code.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { FormField, Input, Select } from "./ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// A form a connected server asks to have filled in, in a coding session or a bot's chat. Who asks
// and where the answer goes are kira's words, from the connection; the rest is the server's, in a
// quote. What is typed stays in the page's own fields until it is sent, and is kept in no state.

/** Whose conversation a form is asked in, as the address of its asks has it. */
const Asker = Schema.Literals(["session", "chat"])
const ASKS = { session: "/api/code/sessions", chat: "/api/bots/chats" } as const

/** Its person's answer to a connected server's form, for the server that asked. */
export class AnswerServerForm extends AppCommand.Service<AnswerServerForm>()(
	"kira/AnswerServerForm",
	{
		args: { of: Asker, id: Schema.String, ask: Schema.String, answer: FormAnswer },
		success: Schema.Void,
		/** the server's words for why not */
		error: Schema.String,
		// a coding session works again: its page, its row and what it waits on say so at once
		invalidates: () => [CodeAsks, CodeSessions, TeamCodeSessions, CodeGet],
	},
) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ of, id, ask, answer }) =>
					call(
						http,
						HttpClientRequest.post(`${ASKS[of]}/${id}/asks/${encodeURIComponent(ask)}`).pipe(
							HttpClientRequest.bodyJsonUnsafe({ form: answer }),
						),
						Schema.Unknown,
					).pipe(Effect.asVoid),
		),
	)
}

const styles = stylex.create({
	card: {
		display: "flex",
		flexDirection: "column",
		gap: space.sm,
		padding: space.md,
		borderRadius: 8,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
	},
	title: { margin: 0, fontSize: font.base, fontWeight: 600, overflowWrap: "anywhere" },
	note: { margin: 0, fontSize: font.sm, color: color.muted, overflowWrap: "anywhere" },
	// in a quote, so the server's words are not read as kira's
	quote: {
		margin: 0,
		paddingInline: 12,
		paddingBlock: 4,
		borderInlineStartWidth: 2,
		borderInlineStartStyle: "solid",
		borderInlineStartColor: color.line,
		color: color.fg,
		fontSize: font.base,
		whiteSpace: "pre-wrap",
		overflowWrap: "anywhere",
	},
	form: { display: "flex", flexDirection: "column", gap: space.sm },
	row: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: space.sm },
})

const TYPES = { email: "email", url: "url", date: "date" } as const

/** What a field takes, under it: the server's words, then its bounds where it has any. */
const hintOf = (field: AskedField): string | undefined => {
	const bounds =
		field.least === undefined && field.most === undefined ? undefined : `Takes ${wantedOf(field)}.`
	const said = [field.hint, bounds].filter((part) => part !== undefined).join(" ")
	return said === "" ? undefined : said
}

const FormMessage = UiSchema.TaggedEnum({
	Submitted: { fields: Schema.Record(Schema.String, Schema.String) },
	Typed: {},
	Refused: { action: Schema.Literals(["decline", "cancel"]) },
	Settled: { error: Schema.NullOr(Schema.String) },
})

const FormEvents = UiSchema.TaggedEnum({
	/** an answer is on its way, and how it came back */
	Answering: {},
	Answered: {},
	Failed: {},
})

export const FormCard = Html.component({
	name: "FormCard",
	props: Schema.Struct({
		of: Asker,
		/** the session or the chat, and the call that waits */
		id: Schema.String,
		ask: Schema.String,
		form: FormShown,
		/** whose it is to answer, said in the fields' place to anyone else */
		theirs: Schema.optionalKey(Schema.String),
	}),
	model: Schema.Struct({ asked: Asked }),
	message: FormMessage,
	events: FormEvents,
	// what is typed is the form's alone, and an answer on its way is not one after a reload
	restore: false,
}).make({
	init: () => ({ asked: IDLE }),
	update: ($, message) => {
		const { of, id, ask } = $.props
		const send = (answer: FormAnswer) =>
			isBusy($.model.asked)
				? $.model
				: $.evolve({ asked: BUSY })
						.emit(FormEvents.Answering())
						.run(
							AnswerServerForm.make({ of, id, ask, answer }).pipe(
								Command.match({
									onSuccess: () => FormMessage.Settled({ error: null }),
									onFailure: (error) => FormMessage.Settled({ error }),
								}),
							),
						)
		return FormMessage.match(message, {
			Submitted: ({ fields }) => send({ action: "accept", values: fields }),
			Refused: ({ action }) => send({ action }),
			// typed in again, what went wrong the last time is no longer said
			Typed: () => (isBusy($.model.asked) ? $.model : $.evolve({ asked: IDLE })),
			// taken, it stays as it is until its conversation puts the card away: it is answered once
			Settled: ({ error }) =>
				error === null
					? $.set($.model).emit(FormEvents.Answered())
					: $.evolve({ asked: ended(error) }).emit(FormEvents.Failed()),
		})
	},
	view: (h, model) => {
		const { ask, form, theirs } = h.props
		const busy = isBusy(model.asked)
		const failure = failureOf(model.asked)
		const from = form.from === "" ? "A connected server" : form.from
		const control = (field: AskedField) => {
			const hint = hintOf(field)
			/** what the server gave it to begin with: the form holds what is typed over it */
			const starts = field.given
			return FormField(
				h,
				{
					id: `form-${ask}-${field.id}`,
					label: field.label,
					...(hint === undefined ? {} : { description: hint }),
					...(field.required ? { required: true } : { optional: true }),
					reserveError: false,
				},
				(attrs) =>
					field.choices === undefined
						? Input(h, { size: "sm" })
								.on("input", FormMessage.Typed())
								.attrs({
									...attrs,
									name: field.id,
									autocomplete: "off",
									value: starts,
									...(field.kind === "text"
										? { type: field.of === undefined ? "text" : TYPES[field.of] }
										: {
												type: "number",
												step: field.kind === "whole" ? "1" : "any",
												min: field.least === undefined ? undefined : String(field.least),
												max: field.most === undefined ? undefined : String(field.most),
											}),
								})
						: Select(h, { size: "sm" })
								.attrs({ ...attrs, name: field.id })
								.on("change", FormMessage.Typed())
								.children(
									h.option
										.key("none")
										.attrs({ value: "", selected: starts === undefined ? "" : undefined })
										.children("Choose…"),
									field.choices.map(({ value, label }) =>
										h.option
											.key(`choice:${value}`)
											.attrs({ value, selected: value === starts ? "" : undefined })
											.children(label),
									),
								),
			).key(field.id)
		}
		const turnedDown = (action: "decline" | "cancel", label: string) =>
			Button(h, { size: "sm", emphasis: action === "decline" ? "outline" : "ghost" })
				.attrs({ disabled: busy ? "" : undefined })
				.on("click", FormMessage.Refused({ action }))
				.children(label)
		return h.section
			.attrs({ "aria-label": `${from} asks for a few details`, ...sx(styles.card) })
			.children(
				h.p.attrs(sx(styles.title)).children(`${from} asks for a few details`),
				h.p
					.attrs(sx(styles.note))
					.children(
						form.goesTo === null
							? `Its ${form.tool} tool waits on them.`
							: `Its ${form.tool} tool waits on them. Your answer goes to ${form.goesTo}, and isn't shown in this conversation.`,
					),
				form.refused !== undefined && InlineNotice(h, { tone: "warning", text: form.refused }),
				theirs === undefined
					? h.form
							.attrs({ "aria-label": `Details for ${from}`, ...sx(styles.form) })
							.on("submit", ({ fields }) => FormMessage.Submitted({ fields }))
							.children(
								form.parts.map(({ key, message, fields }) =>
									h.div
										.key(`part:${key}`)
										.attrs(sx(styles.form))
										.children(
											message !== "" && h.blockquote.attrs(sx(styles.quote)).children(message),
											fields.map(control),
										),
								),
								failure !== null && InlineNotice(h, { tone: "danger", text: failure }),
								h.div.attrs(sx(styles.row)).children(
									form.refused === undefined &&
										Button(h, { size: "sm", tone: "accent", type: "submit" })
											.attrs({ disabled: busy ? "" : undefined })
											.children(busy ? "Sending…" : "Send"),
									turnedDown("decline", "Decline"),
									turnedDown("cancel", "Cancel"),
								),
							)
					: h.p.attrs(sx(styles.note)).children(theirs),
			)
	},
})
