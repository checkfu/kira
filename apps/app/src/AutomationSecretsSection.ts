import { checkedSecret, NewSecret, SecretValue } from "@kira/board/SecretRefs"
import type { AutomationSecret } from "@kira/board/SecretRefs"
import * as stylex from "@stylexjs/stylex"
import { Option, Redacted, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Asked, BUSY, ended, failureOf, IDLE, isBusy, withoutFailure } from "./Asked.ts"
import { AutomationSecretsOf, failureText, KeepSecret, RemoveSecret } from "./Kira.ts"
import { quietList } from "./QuietRow.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { ConfirmDialog } from "./ui/uicontext/components/Dialog.ts"
import { FormField, Input } from "./ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"
import { stillOpen } from "./StillOpen.ts"

// The reader's secrets, on an automation's page: what each is for, and adding, replacing and
// removing one. A value is typed here and sent, and never shown again. It stays in its own field
// until then: this component keeps it in no state, and nothing of it is saved for Back or a reload.

const styles = stylex.create({
	// its words start under the section's own, its padding outside them
	bare: { marginInlineStart: `calc(-1 * ${space.md})` },
	section: { display: "flex", flexDirection: "column", gap: space.sm },
	form: { display: "flex", flexDirection: "column", gap: space.sm, maxInlineSize: "32rem" },
	row: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: space.sm },
	about: { display: "flex", flexDirection: "column", flexGrow: 1, minInlineSize: "12rem" },
	name: { overflowWrap: "anywhere" },
	note: { margin: 0, fontSize: font.sm, color: color.muted, overflowWrap: "anywhere" },
})

/** What a secret's line says under its name: where it goes, how, and what uses it. */
const secretWords = (secret: AutomationSecret): string =>
	[
		`Sent to ${secret.site} as ${secret.header}: ${secret.before}‹secret›`,
		secret.usedBy.length === 0
			? "not used yet"
			: `used by ${secret.usedBy.map(({ title }) => title).join(", ")}`,
	].join(" · ")

/** What taking one away does, said before it is done. */
const removingMeans = (secret: AutomationSecret | undefined): string => {
	const on = (secret?.usedBy ?? []).filter((each) => each.on).map(({ title }) => title)
	return on.length === 0
		? "Its value is deleted and can't be brought back."
		: `Its value is deleted and can't be brought back. ${on.join(", ")} ${on.length === 1 ? "uses" : "use"} it and will turn off.`
}

/** What is sent to be kept, as KeepSecret takes it. */
type Kept = Parameters<typeof KeepSecret.make>[0]

/** A typed secret as it is sent, or why it can't be. */
export const typedSecret = (
	fields: Readonly<Record<string, string>>,
): Kept | { readonly why: string } => {
	const given = {
		name: (fields["secret-name"] ?? "")
			.trim()
			.toUpperCase()
			.replaceAll(/[\s-]+/gu, "_"),
		site: (fields["secret-site"] ?? "").trim(),
		header: (fields["secret-header"] ?? "").trim(),
		// the space between the word and the value is the one thing easily left out
		before:
			(fields["secret-before"] ?? "").trim() === ""
				? ""
				: `${(fields["secret-before"] ?? "").trim()} `,
	}
	if (!Schema.is(NewSecret.fields.name)(given.name)) {
		return { why: "Name it with letters, digits and _, starting with a letter: GITHUB_KEY." }
	}
	if (!Schema.is(NewSecret)(given)) {
		return { why: "The header is a name such as Authorization, with no spaces or colon." }
	}
	const checked = checkedSecret(given)
	if ("why" in checked) {
		return checked
	}
	const typed = typedValue(fields)
	return "why" in typed
		? typed
		: { to: { _tag: "Add", secret: checked.secret }, value: typed.value }
}

/** A typed new value for one there is, as it is sent, or why it can't be. */
const newValue = (
	name: string,
	fields: Readonly<Record<string, string>>,
): Kept | { readonly why: string } => {
	const typed = typedValue(fields)
	return "why" in typed ? typed : { to: { _tag: "Replace", name }, value: typed.value }
}

/** The typed value, or why it can't be one: never quoted. */
const typedValue = (
	fields: Readonly<Record<string, string>>,
): { readonly value: Redacted.Redacted<string> } | { readonly why: string } => {
	const value = (fields["secret-value"] ?? "").trim()
	return Schema.is(SecretValue)(value)
		? { value: Redacted.make(value) }
		: { why: "Its value is 8 characters or more, with no spaces." }
}

/** What is open: nothing, the form for a new one, or one's new value. */
const Open = Schema.Union([
	Schema.TaggedStruct("Closed", {}),
	Schema.TaggedStruct("Adding", {}),
	Schema.TaggedStruct("Replacing", { name: Schema.String }),
	Schema.TaggedStruct("Removing", { name: Schema.String }),
])
const CLOSED = { _tag: "Closed" } as const

const SecretsMessage = UiSchema.TaggedEnum({
	ClickedAdd: {},
	ClickedReplace: { name: Schema.String },
	ClickedRemove: { name: Schema.String },
	Closed: {},
	/** something was typed in the form, which holds it: what was wrong with it before is taken down */
	Typed: {},
	Submitted: { fields: Schema.Redacted(Schema.Record(Schema.String, Schema.String)) },
	ConfirmedRemove: {},
	Settled: { error: Schema.NullOr(Schema.String) },
})

export const AutomationSecretsSection = Html.component({
	name: "AutomationSecretsSection",
	model: Schema.Struct({ open: Open, asked: Asked }),
	message: SecretsMessage,
	// what is being typed is the form's alone, and a form that was open starts again closed
	restore: false,
	queries: { secrets: { query: AutomationSecretsOf, args: () => ({}) } },
	reads: { locale: localeSource },
}).make({
	init: () => ({ open: CLOSED, asked: IDLE }),
	update: ($, message) =>
		SecretsMessage.match(message, {
			ClickedAdd: () => $.evolve({ open: { _tag: "Adding" }, asked: IDLE }),
			ClickedReplace: ({ name }) => $.evolve({ open: { _tag: "Replacing", name }, asked: IDLE }),
			ClickedRemove: ({ name }) => $.evolve({ open: { _tag: "Removing", name }, asked: IDLE }),
			Closed: () => (isBusy($.model.asked) ? $.model : $.evolve({ open: CLOSED, asked: IDLE })),
			Typed: () => $.evolve({ asked: withoutFailure }),
			Submitted: ({ fields: held }) => {
				const fields = Redacted.value(held)
				const open = $.model.open
				if (isBusy($.model.asked) || (open._tag !== "Adding" && open._tag !== "Replacing")) {
					return $.model
				}
				const typed = open._tag === "Adding" ? typedSecret(fields) : newValue(open.name, fields)
				return "why" in typed
					? $.evolve({ asked: ended(typed.why) })
					: $.evolve({ asked: BUSY }).run(
							KeepSecret.make(typed).pipe(
								Command.map(({ error }) => SecretsMessage.Settled({ error })),
							),
						)
			},
			ConfirmedRemove: () => {
				const open = $.model.open
				return open._tag !== "Removing" || isBusy($.model.asked)
					? $.model
					: $.evolve({ open: CLOSED, asked: BUSY }).run(
							RemoveSecret.make({ name: open.name }).pipe(
								Command.match({
									onSuccess: () => SecretsMessage.Settled({ error: null }),
									onFailure: (failure: Parameters<typeof failureText>[0]) =>
										SecretsMessage.Settled({ error: failureText(failure) }),
								}),
							),
						)
			},
			// refused, its form stays as it was typed
			Settled: ({ error }) =>
				$.evolve({ asked: ended(error), open: error === null ? CLOSED : $.model.open }),
		}),
	view: (h, model) => {
		const secrets = Option.getOrElse(stillOpen(h.queries.secrets), () => [])
		const busy = isBusy(model.asked)
		const failed = failureOf(model.asked)
		const { open } = model
		const value = () =>
			FormField(h, { id: "secret-value", label: "Value" }, (attrs) =>
				Input(h, { size: "sm" })
					.attrs({
						...attrs,
						type: "password",
						name: "secret-value",
						autocomplete: "off",
						spellcheck: "false",
					})
					.on("input", SecretsMessage.Typed()),
			)
		const line = (
			id: string,
			label: string,
			placeholder: string,
			more: { readonly description?: string; readonly starts?: string } = {},
		) =>
			FormField(
				h,
				{
					id,
					label,
					...(more.description === undefined ? {} : { description: more.description }),
				},
				(attrs) =>
					Input(h, { size: "sm" })
						.attrs({
							...attrs,
							name: id,
							placeholder,
							...(more.starts === undefined ? {} : { value: more.starts }),
							autocomplete: "off",
							autocapitalize: "off",
							spellcheck: "false",
						})
						.on("input", SecretsMessage.Typed()),
			)
		const form = (key: string, label: string, fields: ReadonlyArray<ReturnType<typeof value>>) =>
			h.form
				.key(key)
				.attrs({ "aria-label": label, ...sx(styles.form) })
				.on("submit", ({ fields: typed }) =>
					SecretsMessage.Submitted({ fields: Redacted.make(typed) }),
				)
				.children(
					...fields,
					failed !== null && InlineNotice(h, { tone: "danger", text: failed }),
					h.div.attrs(sx(styles.row)).children(
						Button(h, { size: "sm", tone: "primary", type: "submit" })
							.attrs({ disabled: busy ? "" : undefined })
							.children(busy ? "Saving…" : "Save secret"),
						Button(h, { size: "sm", emphasis: "ghost" })
							.attrs({ disabled: busy ? "" : undefined })
							.on("click", SecretsMessage.Closed())
							.children("Cancel"),
					),
				)
		const removing =
			open._tag === "Removing" ? secrets.find((each) => each.name === open.name) : undefined
		return h.section
			.attrs({ "aria-labelledby": "automation-secrets", ...sx(styles.section) })
			.children(
				h.h2.attrs({ id: "automation-secrets", ...sx(quietList.heading) }).children("Your secrets"),
				h.p
					.attrs(sx(styles.note))
					.children(
						"Keys your automations sign in to other services with. A web request names one in a header; its value is kept on the agent service and never shown again.",
					),
				AsyncResult.isFailure(h.queries.secrets) &&
					InlineNotice(h, { tone: "danger", text: "Your secrets couldn't be read just now." }),
				secrets.length > 0 &&
					h.ul.attrs({ "aria-label": "Your secrets", ...sx(quietList.list) }).children(
						secrets.map((secret) =>
							h.li
								.key(secret.name)
								.attrs(sx(styles.section))
								.children(
									h.div.attrs(sx(styles.row)).children(
										h.div
											.attrs(sx(styles.about))
											.children(
												h.span.attrs(sx(styles.name)).children(secret.name),
												h.span.attrs(sx(styles.note)).children(secretWords(secret)),
											),
										Button(h, { size: "sm", emphasis: "ghost" })
											.attrs({
												disabled: busy ? "" : undefined,
												"aria-label": `Replace ${secret.name}`,
											})
											.on("click", SecretsMessage.ClickedReplace({ name: secret.name }))
											.children("Replace"),
										Button(h, { size: "sm", emphasis: "ghost" })
											.attrs({
												disabled: busy ? "" : undefined,
												"aria-label": `Remove ${secret.name}`,
											})
											.on("click", SecretsMessage.ClickedRemove({ name: secret.name }))
											.children("Remove"),
									),
									open._tag === "Replacing" &&
										open.name === secret.name &&
										form(`replace-${secret.name}`, `New value of ${secret.name}`, [value()]),
								),
						),
					),
				open._tag === "Adding"
					? form("add", "New secret", [
							line("secret-name", "Name", "GITHUB_KEY"),
							line("secret-site", "Address it may be sent to", "https://api.example.com", {
								description: "It goes to this address and everything under it, and nowhere else.",
							}),
							line("secret-header", "Header", "Authorization", { starts: "Authorization" }),
							line("secret-before", "Before the value", "Bearer", {
								starts: "Bearer",
								description: "Leave it empty when the service wants the value alone.",
							}),
							value(),
						])
					: h.div.children(
							Button(h, { size: "sm", emphasis: "ghost", style: styles.bare })
								.attrs({ disabled: busy ? "" : undefined })
								.on("click", SecretsMessage.ClickedAdd())
								.children("Add a secret"),
						),
				// a removal refused has no form to say it in
				failed !== null &&
					open._tag === "Closed" &&
					InlineNotice(h, { tone: "danger", text: failed }),
				ConfirmDialog(h, {
					key: "remove-secret",
					open: open._tag === "Removing",
					title: `Remove ${open._tag === "Removing" ? open.name : "this secret"}?`,
					description: removingMeans(removing),
					confirmLabel: "Remove",
					onCancel: SecretsMessage.Closed(),
					onConfirm: SecretsMessage.ConfirmedRemove(),
				}),
			)
	},
})
