import { SecretValue } from "@kira/board/SecretRefs"
import * as stylex from "@stylexjs/stylex"
import { Effect, Option, Redacted, Schema } from "effect"
import { HttpClient, HttpClientRequest } from "effect/http"
import { CodeHostFailed } from "@kira/wire/CodeApi"
import { AsyncResult } from "effect/reactivity"
import { Command, UiHttpApi, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { ConnectionApi } from "@kira/wire/ConnectionApi"
import type { KeyState } from "@kira/wire/ConnectionApi"
import { AppCommand } from "../AppCommand.ts"
import { ConnectionClient } from "../ConnectionClient.ts"
import { Asked, BUSY, ended, failureOf, IDLE, isBusy, withoutFailure } from "../Asked.ts"
import { problemOf } from "../kira/Client.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { FormField, Input } from "../ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, font, space } from "../ui/uicontext/components/tokens.stylex.ts"
import { stillOpen } from "../StillOpen.ts"

// A connection's key: given to the bot's own vault on the agent service, for that server's address
// alone. It is typed here and sent, and never shown again: the page says only that one is set, for
// which address, by whom and when. This component keeps the value in no state, and nothing of it
// is saved for Back or a reload.

export type { KeyState } from "@kira/wire/ConnectionApi"

const PATH = (id: string) => `/api/connections/${encodeURIComponent(id)}/key`

/** Whether a connection has a key on the host, as its server says. */
export class ConnectionKeyOf extends UiHttpApi.QueryService<ConnectionKeyOf>()(
	"kira/ConnectionKey",
	{
		api: ConnectionApi,
		client: ConnectionClient,
		group: "key",
		endpoint: "state",
		args: { id: Schema.String },
		request: ({ id }) => ({ params: { id } }),
		staleTime: "1 minute",
	},
) {}

/** Sends a request that changes the key; answers why it did not go, in the server's words, or null. */
const sending = (http: HttpClient.HttpClient, request: HttpClientRequest.HttpClientRequest) =>
	http.execute(request).pipe(
		Effect.flatMap((response) =>
			response.status < 300
				? Effect.succeed(null)
				: Effect.map(problemOf(response), (said) => said ?? "That key couldn't be saved."),
		),
		Effect.map((error) => ({ error })),
		Effect.orElseSucceed(() => ({ error: "Couldn't reach the workspace. Try again." })),
	)

const Settled = Schema.Struct({ error: Schema.NullOr(Schema.String) })

/** Gives a connection its key, or a new value for the one it has. */
export class KeepConnectionKey extends AppCommand.Service<KeepConnectionKey>()(
	"kira/KeepConnectionKey",
	{
		args: {
			id: Schema.String,
			value: Schema.Redacted(SecretValue),
			header: Schema.optional(Schema.String),
		},
		success: Settled,
		invalidates: ({ id }) => [ConnectionKeyOf.entry({ id })],
	},
) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id, value, header }) =>
					sending(
						http,
						HttpClientRequest.post(PATH(id)).pipe(
							HttpClientRequest.bodyJsonUnsafe({
								value: Redacted.value(value),
								...(header === undefined ? {} : { header }),
							}),
						),
					),
		),
	)
}

/** Takes a connection's key away. */
export class RemoveConnectionKey extends AppCommand.Service<RemoveConnectionKey>()(
	"kira/RemoveConnectionKey",
	{
		args: { id: Schema.String },
		success: Settled,
		invalidates: ({ id }) => [ConnectionKeyOf.entry({ id })],
	},
) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id }) =>
					sending(http, HttpClientRequest.delete(PATH(id))),
		),
	)
}

const styles = stylex.create({
	box: { display: "flex", flexDirection: "column", gap: space.sm, marginBlockStart: space.sm },
	row: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: space.sm },
	note: { margin: 0, fontSize: font.base, color: color.muted, overflowWrap: "anywhere" },
	form: { display: "flex", flexDirection: "column", gap: space.sm, maxInlineSize: "28rem" },
})

/** What the line says of a key: where it goes, by whom, when; or that there is none. */
export const keyWords = (key: KeyState): string => {
	if (!key.set) {
		return `No key is set for ${key.address}. Add one if the server wants it.`
	}
	const when = key.at === null ? null : new Date(key.at)
	return [
		`A key is set for ${key.address}`,
		key.by === null ? null : `by ${key.by}`,
		when === null || Number.isNaN(when.getTime())
			? null
			: `on ${when.toLocaleDateString(undefined, { dateStyle: "medium" })}`,
	]
		.filter((part) => part !== null)
		.join(" ")
		.concat(". It is sent to that address alone and never shown again.")
}

export const WRONG_VALUE = "Its value is 8 characters or more, with no spaces."

const KeyMessage = UiSchema.TaggedEnum({
	ClickedOpen: {},
	Closed: {},
	Typed: {},
	Submitted: { fields: Schema.Redacted(Schema.Record(Schema.String, Schema.String)) },
	ClickedRemove: {},
	Settled: { error: Schema.NullOr(Schema.String) },
})

/** The key of one connection: its line, and a form to give or replace it, and Remove. */
export const ConnectionKey = Html.component({
	name: "ConnectionKey",
	props: Schema.Struct({ id: Schema.String }),
	model: Schema.Struct({ open: Schema.Boolean, asked: Asked }),
	message: KeyMessage,
	// what is being typed is the form's alone, and a form that was open starts again closed
	restore: false,
	queries: { key: { query: ConnectionKeyOf, args: ({ props }) => ({ id: props.id }) } },
}).make({
	init: () => ({ open: false, asked: IDLE }),
	update: ($, message) =>
		KeyMessage.match(message, {
			ClickedOpen: () => $.evolve({ open: true, asked: IDLE }),
			Closed: () => (isBusy($.model.asked) ? $.model : $.evolve({ open: false, asked: IDLE })),
			Typed: () => $.evolve({ asked: withoutFailure }),
			Submitted: ({ fields: held }) => {
				if (isBusy($.model.asked)) {
					return $.model
				}
				const fields = Redacted.value(held)
				const value = (fields["key-value"] ?? "").trim()
				if (!Schema.is(SecretValue)(value)) {
					return $.evolve({ asked: ended(WRONG_VALUE) })
				}
				const header = (fields["key-header"] ?? "").trim()
				return $.evolve({ asked: BUSY }).run(
					KeepConnectionKey.make({
						id: $.props.id,
						value: Redacted.make(value),
						...(header === "" || header === "Authorization" ? {} : { header }),
					}).pipe(Command.map(({ error }) => KeyMessage.Settled({ error }))),
				)
			},
			ClickedRemove: () =>
				isBusy($.model.asked)
					? $.model
					: $.evolve({ asked: BUSY }).run(
							RemoveConnectionKey.make({ id: $.props.id }).pipe(
								Command.map(({ error }) => KeyMessage.Settled({ error })),
							),
						),
			// refused, its form stays as it was typed
			Settled: ({ error }) =>
				$.evolve({ asked: ended(error), open: error === null ? false : $.model.open }),
		}),
	view: (h, model) => {
		const key = Option.getOrNull(stillOpen(h.queries.key))
		// not its person's, or no host to keep one: nothing is offered. The agent service refusing to say is
		// said, with its reason, where the card would be
		if (key === null) {
			const refused = Option.getOrUndefined(AsyncResult.error(h.queries.key))
			return Schema.is(CodeHostFailed)(refused)
				? h.p.attrs({ role: "status", ...sx(styles.note) }).children(refused.error)
				: h.div.attrs({ hidden: "" })
		}
		const busy = isBusy(model.asked)
		const failed = failureOf(model.asked)
		return h.div.attrs(sx(styles.box)).children(
			h.p.attrs({ role: "status", ...sx(styles.note) }).children(keyWords(key)),
			model.open
				? h.form
						.attrs({ "aria-label": `Key for ${key.address}`, ...sx(styles.form) })
						.on("submit", ({ fields }) => KeyMessage.Submitted({ fields: Redacted.make(fields) }))
						.children(
							FormField(h, { id: "key-value", label: "Key" }, (attrs) =>
								Input(h, { size: "sm" })
									.attrs({
										...attrs,
										type: "password",
										name: "key-value",
										autocomplete: "off",
										spellcheck: "false",
									})
									.on("input", KeyMessage.Typed()),
							),
							FormField(
								h,
								{
									id: "key-header",
									label: "Header",
									description:
										"Sent as a bearer in Authorization unless the server names a header of its own.",
								},
								(attrs) =>
									Input(h, { size: "sm" })
										.attrs({
											...attrs,
											name: "key-header",
											placeholder: "Authorization",
											autocomplete: "off",
											autocapitalize: "off",
											spellcheck: "false",
										})
										.on("input", KeyMessage.Typed()),
							),
							failed !== null && InlineNotice(h, { tone: "danger", text: failed }),
							h.div.attrs(sx(styles.row)).children(
								Button(h, { size: "sm", tone: "primary", type: "submit" })
									.attrs({ disabled: busy ? "" : undefined })
									.children(busy ? "Saving…" : "Save key"),
								Button(h, { size: "sm", emphasis: "ghost" })
									.attrs({ disabled: busy ? "" : undefined })
									.on("click", KeyMessage.Closed())
									.children("Cancel"),
							),
						)
				: h.div.attrs(sx(styles.row)).children(
						Button(h, { size: "sm", emphasis: "ghost" })
							.attrs({ disabled: busy ? "" : undefined })
							.on("click", KeyMessage.ClickedOpen())
							.children(key.set ? "Replace its key" : "Add its key"),
						key.set &&
							Button(h, { size: "sm", emphasis: "ghost" })
								.attrs({ disabled: busy ? "" : undefined })
								.on("click", KeyMessage.ClickedRemove())
								.children("Remove its key"),
						failed !== null && InlineNotice(h, { tone: "danger", text: failed }),
					),
		)
	},
})
