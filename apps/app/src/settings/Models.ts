import { Command, UiSchema } from "effect/ui"
import type { View } from "effect/ui"
import { Redacted, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { NO_HOST } from "@kira/board/CodeSessions"
import { MODEL_PROVIDERS, labelOf } from "@kira/board/ModelProviders"
import { ModelProviderDefinition, NOT_KEPT_HERE } from "@kira/wire/ModelKeysApi"
import type { ModelProviderShown } from "@kira/wire/ModelKeysApi"
import { AppCommand } from "../AppCommand.ts"
import { askAnAdmin, GetMe, People } from "../Kira.ts"
import { ModelKeysOf, RemoveModelKey, SetModelKey } from "../ModelKeys.ts"
import { setBy, valueFrom } from "../ProjectSecretsForm.ts"
import { FrameIcon } from "../ui/uicontext/components/AppFrame.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { ConfirmDialog } from "../ui/uicontext/components/Dialog.ts"
import { Input, Select } from "../ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { Sheet } from "../ui/uicontext/components/Sheet.ts"
import { cleared, failed, IDLE, isSaving, SAVING, SaveField, whyOf } from "../Save.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, font, space } from "../ui/uicontext/components/tokens.stylex.ts"
import { header, part } from "./parts.ts"

// The workspace's model keys, kept by the agent service (Checkfu) and never by kira. A key is
// typed here once, sent to kira's server, which sends it to the service under the member's name,
// and is let go of: what the page shows afterwards is what the service keeps of it — a provider,
// how many models run on it, who set it and when. Each provider's row says how it stands, and a
// sheet saves a key, replaces one, or describes a provider of the workspace's own.

/** By the Z.ai row: what its keys can't do there yet, so a choice of it is made knowing. */
const ZAI_LIMITS =
	"Z.ai's keys are taken as they come: their turns count as unpriced under a spend limit, and they take text only, without reasoning levels, for now."

/** Under a provider of the workspace's own: what it can't do there yet, and what is fixed. */
const CUSTOM_LIMITS =
	"A provider described here has the same limits as Z.ai's: its turns count as unpriced under a spend limit, and it takes text only. Its address is fixed once saved: to change it, take the key away and save it again."

/** What a key is typed into: nothing, until the sheet is open. */
const NOTHING = Redacted.make("")

const FORMATS = ["openai-completions", "openai-responses", "anthropic-messages"] as const

/** How a provider of the workspace's own stands while its form is empty. */
const NOTHING_DRAFT: Draft = {
	id: "",
	name: "",
	url: "",
	format: "openai-completions",
	auth: "bearer",
	header: "x-api-key",
}

/** How a provider's row stands, as the row words it. */
const statusOf = (row: ModelProviderShown): string => {
	if (row.state === "key") {
		const who = row.key === undefined ? "" : ` · set ${setBy(row.key.by, row.key.at)}`
		return `Connected · ${row.models} ${row.models === 1 ? "model" : "models"}${who}`
	}
	return row.state === "service_key" ? "Using the agent service's own key" : "No key"
}

/** What taking a key away would stop, said before it is done. */
const removalWords = (row: ModelProviderShown): string =>
	`Sessions, bots and automations using ${row.label} models will stop working unless the agent service has its own ${row.label} key.`

/** Whether an id may be a provider of the workspace's own: the service's own rule for one. */
const isOwnId = (id: string): boolean => /^[a-z][a-z0-9-]{0,63}$/u.test(id)

const RetryModels = AppCommand.make("RetryModels", { args: {} }, () => ModelKeysOf.invalidate())

const ModelsMessage = UiSchema.TaggedEnum({
	ClickedRetry: {},
	Retried: {},
	ChangedOpen: { open: Schema.NullOr(Schema.String), variant: Schema.NullOr(Schema.String) },
	TypedKey: { value: Schema.Redacted(Schema.String) },
	PickedVariant: { variant: Schema.String },
	TypedDraft: { field: Schema.Literals(["id", "name", "url", "header"]), value: Schema.String },
	PickedFormat: { format: Schema.String },
	PickedAuth: { auth: Schema.Literals(["bearer", "header"]) },
	ClickedSave: {},
	Settled: { error: Schema.NullOr(Schema.String) },
	ClickedRemove: { provider: Schema.String, id: Schema.String },
	RemoveSettled: {},
	RemoveFailed: { error: Schema.String },
	CanceledRemove: {},
	ConfirmedRemove: {},
})
type ModelsMessage = typeof ModelsMessage.Type

/** The reader followed a link out of Settings: it steps aside for the page behind. */
const ModelsEvents = UiSchema.TaggedEnum({ Left: {} })

/** A provider of the workspace's own, as its form holds it while it is typed. */
interface Draft {
	readonly id: string
	readonly name: string
	readonly url: string
	readonly format: string
	readonly auth: "bearer" | "header"
	readonly header: string
}

/** The first thing wrong with a provider of the workspace's own and its key, or what to send. */
const draftFrom = (
	draft: Draft,
	typed: string,
):
	| { readonly _tag: "Valid"; readonly value: string; readonly definition: ModelProviderDefinition }
	| { readonly _tag: "Invalid"; readonly why: string } => {
	if (!isOwnId(draft.id)) {
		return {
			_tag: "Invalid",
			why: "The id is lowercase letters, digits and dashes, beginning with a letter.",
		}
	}
	if (MODEL_PROVIDERS.some((each) => each.id === draft.id || each.variants.includes(draft.id))) {
		return {
			_tag: "Invalid",
			why: `${labelOf(draft.id)} is one the agent service knows: choose an id of your own.`,
		}
	}
	if (draft.name.trim() === "") {
		return { _tag: "Invalid", why: "Give it a name." }
	}
	if (draft.url.trim().startsWith("https://") === false) {
		return { _tag: "Invalid", why: "The address is public and https." }
	}
	if (draft.auth === "header" && draft.header.trim() === "") {
		return { _tag: "Invalid", why: "Name the header the key is sent in." }
	}
	const isFormat = Schema.is(ModelProviderDefinition.fields.format)
	if (isFormat(draft.format) === false) {
		return { _tag: "Invalid", why: "Choose the format the endpoint speaks." }
	}
	const checked = valueFrom(typed)
	if (checked._tag === "Invalid") {
		return checked
	}
	return {
		_tag: "Valid",
		value: checked.value,
		definition: {
			name: draft.name.trim(),
			base_url: draft.url.trim(),
			format: draft.format,
			...(draft.auth === "bearer"
				? ({ auth: { type: "bearer" } } as const)
				: ({ auth: { type: "header", name: draft.header.trim() } } as const)),
		},
	}
}

const styles = stylex.create({
	form: { display: "flex", flexDirection: "column", gap: space.md, minWidth: 0 },
	note: { margin: 0, fontSize: font.sm, color: color.muted, lineHeight: 1.5 },
	field: { display: "flex", flexDirection: "column", gap: space.xs },
	others: { display: "flex", flexDirection: "column", gap: space.xs },
	ends: { display: "flex", alignItems: "center", gap: space.xs, flexShrink: 0 },
	adding: {
		marginBlockStart: space.md,
		display: "inline-flex",
		alignItems: "center",
		gap: space.xs,
	},
})

export const Models = Html.component({
	name: "SettingsModels",
	model: Schema.Struct({
		/** the provider whose sheet is open; "custom" for a provider of the workspace's own */
		open: Schema.NullOr(Schema.String),
		/** the key being typed in the sheet, held only while it is open */
		typed: Schema.Redacted(Schema.String),
		/** the id a Z.ai key is saved under: the general API's, or the coding plan's */
		variant: Schema.String,
		/** the boxes of a provider of the workspace's own, while its sheet is open */
		draft: Schema.Struct({
			id: Schema.String,
			name: Schema.String,
			url: Schema.String,
			format: Schema.String,
			auth: Schema.Literals(["bearer", "header"]),
			header: Schema.String,
		}),
		save: SaveField,
		/** the key a confirmation asks to take away, as "provider:id" */
		removing: Schema.NullOr(Schema.String),
		/** what the server said when a take-away failed; said under the rows */
		removingError: Schema.NullOr(Schema.String),
	}),
	message: ModelsMessage,
	events: ModelsEvents,
	// a key being typed is never written to the browser's history: Back finds the sheet shut
	restore: false,
	queries: {
		keys: { query: ModelKeysOf, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
		people: { query: People, args: () => ({}) },
	},
}).make({
	init: () => ({
		open: null,
		typed: NOTHING,
		variant: "zai",
		draft: { ...NOTHING_DRAFT },
		save: IDLE,
		removing: null,
		removingError: null,
	}),
	update: ($, message) =>
		ModelsMessage.match(message, {
			ClickedRetry: () =>
				$.set($.model).run(RetryModels.make({}).pipe(Command.as(ModelsMessage.Retried()))),
			Retried: () => $.model,
			ChangedOpen: ({ open, variant }) =>
				$.evolve({
					open,
					typed: NOTHING,
					save: IDLE,
					draft: { ...NOTHING_DRAFT },
					// the sheet opens under the variant the standing key was saved under
					variant: variant ?? "zai",
				}),
			TypedKey: ({ value }) => $.evolve({ typed: value, save: cleared }),
			PickedVariant: ({ variant }) => $.evolve({ variant }),
			TypedDraft: ({ field, value }) =>
				$.evolve({ draft: { ...$.model.draft, [field]: value }, save: cleared }),
			PickedFormat: ({ format }) =>
				$.evolve({ draft: { ...$.model.draft, format }, save: cleared }),
			PickedAuth: ({ auth }) => $.evolve({ draft: { ...$.model.draft, auth }, save: cleared }),
			ClickedSave: () => {
				if (isSaving($.model.save) || $.model.open === null) {
					return $.model
				}
				if ($.model.open === "custom") {
					const described = draftFrom($.model.draft, Redacted.value($.model.typed))
					if (described._tag === "Invalid") {
						return $.evolve({ save: failed(described.why) })
					}
					// let go of what was typed as it is sent: only the request holds it now
					return $.evolve({ save: SAVING, typed: NOTHING }).run(
						SetModelKey.make({
							provider: $.model.draft.id,
							value: Redacted.make(described.value),
							definition: described.definition,
						}).pipe(
							Command.match({
								onSuccess: () => ModelsMessage.Settled({ error: null }),
								onFailure: (error: string) => ModelsMessage.Settled({ error }),
							}),
						),
					)
				}
				// a Z.ai key is saved under the variant its sheet chose; the rest under their own id
				const provider = $.model.open === "zai" ? $.model.variant : $.model.open
				const checked = valueFrom(Redacted.value($.model.typed))
				if (checked._tag === "Invalid") {
					return $.evolve({ save: failed(checked.why) })
				}
				return $.evolve({ save: SAVING, typed: NOTHING }).run(
					SetModelKey.make({ provider, value: Redacted.make(checked.value) }).pipe(
						Command.match({
							onSuccess: () => ModelsMessage.Settled({ error: null }),
							onFailure: (error: string) => ModelsMessage.Settled({ error }),
						}),
					),
				)
			},
			Settled: ({ error }) =>
				error === null
					? $.evolve({ save: IDLE, open: null, typed: NOTHING, draft: { ...NOTHING_DRAFT } })
					: $.evolve({ save: failed(error) }),
			ClickedRemove: ({ provider, id }) =>
				$.evolve({ removing: `${provider}:${id}`, removingError: null }),
			RemoveSettled: () => $.evolve({ removingError: null }),
			RemoveFailed: ({ error }) => $.evolve({ removingError: error }),
			CanceledRemove: () => $.evolve({ removing: null }),
			ConfirmedRemove: () => {
				const held = $.model.removing?.split(":")
				const provider = held?.[0]
				const id = held?.[1]
				if (provider === undefined || id === undefined) {
					return $.evolve({ removing: null })
				}
				return $.evolve({ removing: null }).run(
					RemoveModelKey.make({ provider, id }).pipe(
						Command.match({
							onSuccess: () => ModelsMessage.RemoveSettled(),
							onFailure: (error: string) => ModelsMessage.RemoveFailed({ error }),
						}),
					),
				)
			},
		}),
	view: (h, model) => {
		const heading = header(
			h,
			"AI models",
			"Keys are kept by the agent service, never by kira. kira only sees a key while it is saving it.",
		)
		const listed = AsyncResult.getOrElse(h.queries.keys, () => undefined)
		if (listed === undefined) {
			return h.div
				.attrs(sx(part.section))
				.children(
					...heading,
					AsyncResult.isFailure(h.queries.keys) && !AsyncResult.isWaiting(h.queries.keys)
						? h.div
								.attrs(sx(styles.ends))
								.children(
									h.p
										.attrs({ role: "alert", ...sx(part.empty) })
										.children("Couldn't load AI models."),
									Button(h, { size: "sm" })
										.on("click", ModelsMessage.ClickedRetry())
										.children("Try again"),
								)
						: h.p.attrs({ role: "status", ...sx(part.empty) }).children("Loading AI models…"),
				)
		}
		const { service } = listed
		const ask = askAnAdmin(h.queries.me, h.queries.people)
		const canChange = service.canKeepKeys && ask === null
		const rowOf = (id: string) => listed.providers.find((each) => each.id === id)
		const removalProvider = model.removing?.split(":")[0]
		const removalRow = removalProvider === undefined ? undefined : rowOf(removalProvider)
		const field = (label: string, control: View.Input<ModelsMessage>) =>
			h.label.attrs(sx(styles.field)).children(label, control)
		const keySheet = (id: string) => {
			const row = rowOf(id)
			if (row === undefined) {
				return null
			}
			const provider = MODEL_PROVIDERS.find((each) => each.id === id)
			const locked = isSaving(model.save)
			const why = whyOf(model.save)
			const formId = `key-${id}-form`
			const form = h.form
				.attrs({ id: formId, ...sx(styles.form) })
				.on("submit", ModelsMessage.ClickedSave(), { preventDefault: true })
			return Sheet(h, {
				key: `key-${id}`,
				open: model.open === id,
				side: "end",
				size: "sm",
				title: `${row.label} key`,
				description:
					"kira keeps none of it: the key goes to the agent service, which checks it as it is saved.",
				onOpenChange: (open) =>
					ModelsMessage.ChangedOpen({ open: open ? id : null, variant: null }),
				children: [
					form.children(
						provider === undefined
							? null
							: h.p.attrs(sx(styles.note)).children(
									"Where do I get this? ",
									h.a
										.attrs({
											href: provider.keyUrl,
											target: "_blank",
											rel: "noopener noreferrer",
											...sx(part.inlineLink),
										})
										.children(provider.keyUrl.replace(/^https:\/\//u, "")),
								),
						id === "zai"
							? field(
									"Which Z.ai",
									Select(h, { size: "sm" })
										.attrs({ "aria-label": "Which Z.ai" })
										.on("change", ({ value }) => ModelsMessage.PickedVariant({ variant: value }))
										.children(
											h.option
												.key("zai")
												.attrs({ value: "zai", selected: model.variant === "zai" ? "" : undefined })
												.children("General"),
											h.option
												.key("zai-coding-plan")
												.attrs({
													value: "zai-coding-plan",
													selected: model.variant === "zai-coding-plan" ? "" : undefined,
												})
												.children("Coding plan"),
										),
								)
							: null,
						id === "zai" ? h.p.attrs(sx(styles.note)).children(ZAI_LIMITS) : null,
						field(
							"Key",
							Input(h, { size: "sm" })
								.attrs({
									type: "password",
									autofocus: "",
									autocomplete: "off",
									spellcheck: "false",
									"aria-label": `${row.label} key`,
									placeholder: "sk-…",
									...(locked ? { disabled: "" } : {}),
								})
								.value(Redacted.value(model.typed))
								.on("input", ({ value }) =>
									ModelsMessage.TypedKey({ value: Redacted.make(value) }),
								),
						),
						why !== null && InlineNotice(h, { tone: "danger", text: why }),
					),
				],
				footer: [
					Button(h, { size: "sm", type: "submit" })
						.attrs({ form: formId, "aria-disabled": locked ? "true" : "false" })
						.children(isSaving(model.save) ? "Saving…" : row.state === "key" ? "Replace" : "Save"),
				],
			})
		}
		const customForm = h.form
			.attrs({ id: "key-custom-form", ...sx(styles.form) })
			.on("submit", ModelsMessage.ClickedSave(), { preventDefault: true })
		const customSheet = Sheet(h, {
			key: "key-custom",
			open: model.open === "custom",
			side: "end",
			size: "sm",
			title: "A provider of your own",
			description:
				"Any endpoint that speaks one of these formats. The agent service sends the key there and nowhere else.",
			onOpenChange: (open) =>
				ModelsMessage.ChangedOpen({ open: open ? "custom" : null, variant: null }),
			children: [
				customForm.children(
					field(
						"Id",
						Input(h, { size: "sm" })
							.attrs({
								"aria-label": "Provider id",
								autofocus: "",
								placeholder: "my-provider",
								autocomplete: "off",
								spellcheck: "false",
							})
							.value(model.draft.id)
							.on("input", ({ value }) => ModelsMessage.TypedDraft({ field: "id", value })),
					),
					field(
						"Name",
						Input(h, { size: "sm" })
							.attrs({ "aria-label": "Provider name", autocomplete: "off" })
							.value(model.draft.name)
							.on("input", ({ value }) => ModelsMessage.TypedDraft({ field: "name", value })),
					),
					field(
						"Base URL",
						Input(h, { size: "sm" })
							.attrs({
								"aria-label": "Base URL",
								placeholder: "https://",
								autocomplete: "off",
								spellcheck: "false",
							})
							.value(model.draft.url)
							.on("input", ({ value }) => ModelsMessage.TypedDraft({ field: "url", value })),
					),
					field(
						"Format",
						Select(h, { size: "sm" })
							.attrs({ "aria-label": "Format" })
							.on("change", ({ value }) => ModelsMessage.PickedFormat({ format: value }))
							.children(
								FORMATS.map((format) =>
									h.option
										.key(format)
										.attrs({
											value: format,
											selected: model.draft.format === format ? "" : undefined,
										})
										.children(format),
								),
							),
					),
					field(
						"The key is sent as",
						Select(h, { size: "sm" })
							.attrs({ "aria-label": "How the key is sent" })
							.on("change", ({ value }) =>
								ModelsMessage.PickedAuth({ auth: value === "header" ? "header" : "bearer" }),
							)
							.children(
								h.option
									.key("bearer")
									.attrs({
										value: "bearer",
										selected: model.draft.auth === "bearer" ? "" : undefined,
									})
									.children("A bearer token"),
								h.option
									.key("header")
									.attrs({
										value: "header",
										selected: model.draft.auth === "header" ? "" : undefined,
									})
									.children("In a header, bare"),
							),
					),
					model.draft.auth === "header"
						? field(
								"Header",
								Input(h, { size: "sm" })
									.attrs({
										"aria-label": "Header name",
										placeholder: "x-api-key",
										autocomplete: "off",
										spellcheck: "false",
									})
									.value(model.draft.header)
									.on("input", ({ value }) => ModelsMessage.TypedDraft({ field: "header", value })),
							)
						: null,
					field(
						"Key",
						Input(h, { size: "sm" })
							.attrs({
								type: "password",
								autocomplete: "off",
								spellcheck: "false",
								"aria-label": "Key",
								...(isSaving(model.save) ? { disabled: "" } : {}),
							})
							.value(Redacted.value(model.typed))
							.on("input", ({ value }) => ModelsMessage.TypedKey({ value: Redacted.make(value) })),
					),
					h.p.attrs(sx(styles.note)).children(CUSTOM_LIMITS),
					whyOf(model.save) !== null &&
						InlineNotice(h, { tone: "danger", text: whyOf(model.save) ?? "" }),
				),
			],
			footer: [
				Button(h, { size: "sm", type: "submit" })
					.attrs({
						form: "key-custom-form",
						"aria-disabled": isSaving(model.save) ? "true" : "false",
					})
					.children(isSaving(model.save) ? "Saving…" : "Save"),
			],
		})
		const removesOf = (row: ModelProviderShown): ReadonlyArray<string> =>
			canChange
				? [...row.others.map((other) => other.id), ...(row.key === undefined ? [] : [row.key.id])]
				: []
		const rowView = (row: ModelProviderShown) => {
			const provider = MODEL_PROVIDERS.find((each) => each.id === row.id)
			return h.div
				.key(row.id)
				.attrs(sx(part.row))
				.children(
					h.div.attrs(sx(part.rowText)).children(
						h.span.attrs(sx(part.label)).children(row.label),
						h.span.attrs(sx(part.hint)).children(statusOf(row)),
						h.div.attrs(sx(styles.others)).children(
							row.others.map((other) =>
								h.span
									.key(other.id)
									.attrs(sx(part.hint))
									.children(
										`${
											other.ours === true ? "Saved from kira" : "Added in the agent service"
										}${other.by === null ? "" : ` · set ${setBy(other.by, other.at)}`}`,
									),
							),
						),
					),
					h.div.attrs(sx(styles.ends)).children(
						canChange && (provider !== undefined || row.state === "key")
							? Button(h, { size: "sm", emphasis: "outline" })
									.on(
										"click",
										ModelsMessage.ChangedOpen({
											open: row.id,
											// the sheet opens under the variant the standing key was saved under
											variant: row.key?.provider ?? null,
										}),
									)
									.attrs({
										"aria-label":
											row.state === "key" ? `Replace ${row.label} key` : `Add key for ${row.label}`,
									})
									.children(row.state === "key" ? "Replace" : "Add key")
							: null,
						removesOf(row).map((id) =>
							h.div.key(id).children(
								Button(h, { size: "sm", emphasis: "ghost" })
									.attrs({ "aria-label": `Remove ${row.label} key` })
									.on("click", ModelsMessage.ClickedRemove({ provider: row.id, id }))
									.children("Remove"),
							),
						),
					),
				)
		}
		return h.div.attrs(sx(part.section)).children(
			...heading,
			service.connected ? null : h.p.attrs({ role: "status", ...sx(part.empty) }).children(NO_HOST),
			service.connected && !service.canKeepKeys
				? h.p.attrs({ role: "alert", ...sx(part.empty) }).children(NOT_KEPT_HERE)
				: null,
			service.canKeepKeys && ask !== null && h.p.attrs(sx(part.lede)).children(ask),
			model.removingError !== null
				? InlineNotice(h, { tone: "danger", text: model.removingError })
				: null,
			h.div.attrs(sx(part.card)).children(listed.providers.map(rowView)),
			service.connected && canChange
				? h.div.attrs(sx(styles.adding)).children(
						Button(h, { size: "sm", emphasis: "outline" })
							.attrs({ "aria-label": "Describe a provider of your own" })
							.on("click", ModelsMessage.ChangedOpen({ open: "custom", variant: null }))
							.children(FrameIcon(h, "plus", 14), "A provider of your own…"),
					)
				: null,
			model.open === "custom" ? customSheet : null,
			model.open !== null && model.open !== "custom" ? keySheet(model.open) : null,
			ConfirmDialog(h, {
				key: "remove-model-key",
				open: removalRow !== undefined,
				title: `Remove the ${removalRow?.label ?? ""} key?`,
				description: removalRow === undefined ? "" : removalWords(removalRow),
				confirmLabel: "Remove",
				onCancel: ModelsMessage.CanceledRemove(),
				onConfirm: ModelsMessage.ConfirmedRemove(),
			}),
		)
	},
})
