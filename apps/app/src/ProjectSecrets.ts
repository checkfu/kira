import { REPO_ACCESS_HELP } from "@kira/board/ProjectSecrets"
import { ProjectApi } from "@kira/wire/ProjectApi"
import { Effect, Option, Redacted, Schema } from "effect"
import { Command, UiHttpApi, UiSchema } from "effect/ui"
import { HttpClient, HttpClientRequest } from "effect/http"
import { AsyncResult } from "effect/reactivity"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { AppCommand } from "./AppCommand.ts"
import { ProjectClient } from "./ProjectClient.ts"
import { call } from "./CodeRun.ts"
import { ProjectGet } from "./Kira.ts"
import { pickerEmpty, pickerIcon, pickerTrigger } from "./PropertyPickers.ts"
import {
	accessSummary,
	accessWords,
	secretFrom,
	SECRETS_NOTE,
	setBy,
	valueFrom,
} from "./ProjectSecretsForm.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { cleared, failed, IDLE, isSaving, SAVING, SaveField, whyOf } from "./Save.ts"
import { Input, Textarea } from "./ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { Sheet } from "./ui/uicontext/components/Sheet.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, family, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// A project's repository access and its secrets, given in its page. A value is typed here once and
// goes in one request to kira's server, which passes it straight to the agent service's vault for
// this project; kira keeps no part of it, so what a page shows after is a name, the hosts, who set it
// and when. Who may change them is the project's lead's (or, with none, its maker's), asked of the
// server before anything is sent on. The typed value is held only while the sheet is open and is let
// go of the moment it is sent.

/** Whether a project's repository has access, for which address, by whom. */
export class RepoAccessOf extends UiHttpApi.QueryService<RepoAccessOf>()("kira/RepoAccessOf", {
	api: ProjectApi,
	client: ProjectClient,
	group: "secrets",
	endpoint: "repoAccess",
	args: { id: Schema.String },
	request: ({ id }) => ({ params: { project: id } }),
	// a person looks at it right after changing it, and the answer is cheap
	staleTime: "10 seconds",
}) {}

/** The names of the secrets a project has, and the hosts each goes to. */
export class SecretsOf extends UiHttpApi.QueryService<SecretsOf>()("kira/SecretsOf", {
	api: ProjectApi,
	client: ProjectClient,
	group: "secrets",
	endpoint: "secrets",
	args: { id: Schema.String },
	request: ({ id }) => ({ params: { project: id } }),
	staleTime: "10 seconds",
}) {}

/** Gives a project's repository access a token, or a new one. */
export class SetRepoAccess extends AppCommand.Service<SetRepoAccess>()("kira/SetRepoAccess", {
	args: { id: Schema.String, value: Schema.Redacted(Schema.String) },
	success: Schema.Void,
	/** the server's words for why not */
	error: Schema.String,
	invalidates: ({ id }) => [RepoAccessOf.entry({ id }), ProjectGet.entry({ id })],
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id, value }) =>
					call(
						http,
						HttpClientRequest.put(`/api/projects/${encodeURIComponent(id)}/repo-access`).pipe(
							HttpClientRequest.bodyJsonUnsafe({ value: Redacted.value(value) }),
						),
						Schema.Unknown,
					).pipe(Effect.asVoid),
		),
	)
}

/** Has the workspace's app on GitHub give a project its repository, in place of a pasted token. */
export class UseGitHubApp extends AppCommand.Service<UseGitHubApp>()("kira/UseGitHubApp", {
	args: { id: Schema.String },
	success: Schema.Void,
	/** the server's words for why not */
	error: Schema.String,
	invalidates: ({ id }) => [RepoAccessOf.entry({ id }), ProjectGet.entry({ id })],
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id }) =>
					call(
						http,
						HttpClientRequest.put(`/api/projects/${encodeURIComponent(id)}/repo-access`).pipe(
							HttpClientRequest.bodyJsonUnsafe({ app: true }),
						),
						Schema.Unknown,
					).pipe(Effect.asVoid),
		),
	)
}

/** Takes a project's repository access away. */
export class RemoveRepoAccess extends AppCommand.Service<RemoveRepoAccess>()(
	"kira/RemoveRepoAccess",
	{
		args: { id: Schema.String },
		success: Schema.Void,
		error: Schema.String,
		invalidates: ({ id }) => [RepoAccessOf.entry({ id })],
	},
) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id }) =>
					call(
						http,
						HttpClientRequest.delete(`/api/projects/${encodeURIComponent(id)}/repo-access`),
						Schema.Unknown,
					).pipe(Effect.asVoid),
		),
	)
}

/** Sets a secret, or replaces the one of that name. */
export class SetSecret extends AppCommand.Service<SetSecret>()("kira/SetSecret", {
	args: {
		id: Schema.String,
		name: Schema.String,
		value: Schema.Redacted(Schema.String),
		hosts: Schema.Array(Schema.String),
	},
	success: Schema.Void,
	error: Schema.String,
	invalidates: ({ id }) => [SecretsOf.entry({ id }), ProjectGet.entry({ id })],
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id, name, value, hosts }) =>
					call(
						http,
						HttpClientRequest.put(
							`/api/projects/${encodeURIComponent(id)}/secrets/${encodeURIComponent(name)}`,
						).pipe(HttpClientRequest.bodyJsonUnsafe({ value: Redacted.value(value), hosts })),
						Schema.Unknown,
					).pipe(Effect.asVoid),
		),
	)
}

/** Takes a secret away. (An automation's own is another command: kira/AutomationSecrets.ts.) */
export class RemoveSecret extends AppCommand.Service<RemoveSecret>()("kira/RemoveProjectSecret", {
	args: { id: Schema.String, name: Schema.String },
	success: Schema.Void,
	error: Schema.String,
	invalidates: ({ id }) => [SecretsOf.entry({ id })],
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id, name }) =>
					call(
						http,
						HttpClientRequest.delete(
							`/api/projects/${encodeURIComponent(id)}/secrets/${encodeURIComponent(name)}`,
						),
						Schema.Unknown,
					).pipe(Effect.asVoid),
		),
	)
}

const styles = stylex.create({
	form: { display: "flex", flexDirection: "column", gap: space.md, minWidth: 0 },
	note: { margin: 0, fontSize: font.sm, color: color.muted, lineHeight: 1.5 },
	field: { display: "flex", flexDirection: "column", gap: space.xs, fontSize: font.base },
	words: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
	list: { display: "flex", flexDirection: "column", gap: space.xs, margin: 0, padding: 0 },
	item: {
		display: "flex",
		alignItems: "center",
		justifyContent: "space-between",
		gap: space.sm,
		minWidth: 0,
	},
	mono: { fontFamily: family.mono, fontSize: font.sm },
	grow: { flex: "1 1 auto", minWidth: 0, overflowWrap: "anywhere" },
	link: { color: color.fg },
})

/** Nothing typed in a box that holds a secret. */
const NOTHING = Redacted.make("")

const RepoMessage = UiSchema.TaggedEnum({
	ChangedOpen: { open: Schema.Boolean },
	TypedToken: { value: Schema.Redacted(Schema.String) },
	ClickedSave: {},
	/** the workspace's app on GitHub, in place of a token */
	ClickedApp: {},
	ClickedRemove: {},
	Settled: { error: Schema.NullOr(Schema.String) },
})

/** The project's repository access: a row in its side panel, and the sheet that gives a token. */
export const ProjectRepoAccess = Html.component({
	name: "ProjectRepoAccess",
	props: Schema.Struct({
		id: Schema.String,
		archived: Schema.Boolean,
		/** the project's repository address, which the access is for */
		repo: Schema.NullOr(Schema.String),
	}),
	model: Schema.Struct({
		open: Schema.Boolean,
		token: Schema.Redacted(Schema.String),
		save: SaveField,
	}),
	message: RepoMessage,
	// a token being typed is never written to the browser's history: Back finds the sheet shut
	restore: false,
	queries: { access: { query: RepoAccessOf, args: ({ props }) => ({ id: props.id }) } },
}).make({
	init: () => ({ open: false, token: NOTHING, save: IDLE }),
	update: ($, message) =>
		RepoMessage.match(message, {
			ChangedOpen: ({ open }) => $.evolve({ open, token: NOTHING, save: IDLE }),
			TypedToken: ({ value }) => $.evolve({ token: value, save: cleared }),
			ClickedSave: () => {
				if (isSaving($.model.save)) {
					return $.model
				}
				const made = valueFrom(Redacted.value($.model.token))
				if (made._tag === "Invalid") {
					return $.evolve({ save: failed(made.why) })
				}
				// let go of what was typed as it is sent: only the request holds it now
				return $.evolve({ save: SAVING, token: NOTHING }).run(
					SetRepoAccess.make({ id: $.props.id, value: Redacted.make(made.value) }).pipe(
						Command.match({
							onSuccess: () => RepoMessage.Settled({ error: null }),
							onFailure: (error: string) => RepoMessage.Settled({ error }),
						}),
					),
				)
			},
			ClickedApp: () =>
				isSaving($.model.save)
					? $.model
					: $.evolve({ save: SAVING, token: NOTHING }).run(
							UseGitHubApp.make({ id: $.props.id }).pipe(
								Command.match({
									onSuccess: () => RepoMessage.Settled({ error: null }),
									onFailure: (error: string) => RepoMessage.Settled({ error }),
								}),
							),
						),
			ClickedRemove: () =>
				isSaving($.model.save)
					? $.model
					: $.evolve({ save: SAVING }).run(
							RemoveRepoAccess.make({ id: $.props.id }).pipe(
								Command.match({
									onSuccess: () => RepoMessage.Settled({ error: null }),
									onFailure: (error: string) => RepoMessage.Settled({ error }),
								}),
							),
						),
			Settled: ({ error }) =>
				error === null
					? $.evolve({ save: IDLE, open: false, token: NOTHING })
					: $.evolve({ save: failed(error) }),
		}),
	view: (h, model) => {
		const shown = Option.getOrUndefined(AsyncResult.value(h.queries.access))
		const repo = h.props.repo
		const locked = h.props.archived || isSaving(model.save)
		const why = whyOf(model.save)
		const form = h.form
			.attrs({ id: "repo-access-form", ...sx(styles.form) })
			.on("submit", RepoMessage.ClickedSave(), { preventDefault: true })
		return h.div.children(
			h.button
				.attrs({
					type: "button",
					"aria-label": `Repository access: ${repo === null ? "give the project a repository first" : accessSummary(shown)}`,
					title:
						repo === null
							? "Give the project a repository first"
							: "The token its sessions use to read the repository and push to it",
					...(h.props.archived || repo === null ? { disabled: "" } : {}),
					...pickerTrigger("rows"),
				})
				.on("click", RepoMessage.ChangedOpen({ open: true }))
				.children(
					h.span.attrs(pickerIcon(shown?._tag !== "Set")).children(FrameIcon(h, "key", 14)),
					h.span
						.attrs(sx(styles.words))
						.children(
							shown?._tag === "Set"
								? "Repository access"
								: h.span.attrs(pickerEmpty(true)).children("Repository access"),
						),
				),
			repo !== null &&
				Sheet(h, {
					key: "repo-access",
					open: model.open,
					side: "end",
					size: "md",
					title: "Repository access",
					description: accessWords(shown, repo),
					onOpenChange: (open) => RepoMessage.ChangedOpen({ open }),
					children: [
						form.children(
							shown?.canApp === true &&
								!(shown._tag === "Set" && shown.byApp === true) &&
								h.div.attrs(sx(styles.form)).children(
									h.p
										.attrs(sx(styles.note))
										.children(
											"The workspace's app on GitHub is on this repository, so no token has to be made. Sessions get one for its code alone, to read and to push, and it is replaced every hour.",
										),
									h.div.children(
										Button(h, { size: "sm", emphasis: "outline" })
											.attrs({ "aria-disabled": locked ? "true" : "false" })
											.on("click", RepoMessage.ClickedApp())
											.children("Use the GitHub app"),
									),
									h.p.attrs(sx(styles.note)).children("Or give a token of your own."),
								),
							h.p
								.attrs(sx(styles.note))
								.children(
									"A token is made at the code host and is the owner's to make. Make it for this repository alone, with the smallest rights:",
								),
							h.p.attrs(sx(styles.note)).children(REPO_ACCESS_HELP.read),
							h.p.attrs(sx(styles.note)).children(REPO_ACCESS_HELP.push),
							h.a
								.attrs({
									href: REPO_ACCESS_HELP.where,
									target: "_blank",
									rel: "noopener noreferrer",
									...sx(styles.link),
								})
								.children("Make a token on GitHub"),
							h.label.attrs(sx(styles.field)).children(
								shown?._tag === "None" || shown === undefined ? "Token" : "New token",
								Input(h, { size: "sm" })
									.attrs({
										type: "password",
										autofocus: "",
										autocomplete: "off",
										spellcheck: "false",
										...(locked ? { disabled: "" } : {}),
									})
									.value(Redacted.value(model.token))
									.on("input", ({ value }) =>
										RepoMessage.TypedToken({ value: Redacted.make(value) }),
									),
							),
							why !== null && InlineNotice(h, { tone: "danger", text: why }),
						),
					],
					footer: [
						shown !== undefined &&
							shown._tag !== "None" &&
							Button(h, { size: "sm", emphasis: "ghost" })
								.attrs({ "aria-disabled": locked ? "true" : "false" })
								.on("click", RepoMessage.ClickedRemove())
								.children("Take it away"),
						Button(h, { size: "sm", type: "submit" })
							.attrs({ form: "repo-access-form", "aria-disabled": locked ? "true" : "false" })
							.children(
								isSaving(model.save) ? "Saving…" : shown?._tag === "Set" ? "Replace it" : "Save",
							),
					],
				}),
		)
	},
})

const SecretsMessage = UiSchema.TaggedEnum({
	ChangedOpen: { open: Schema.Boolean },
	Typed: { field: Schema.Literals(["name", "hosts"]), value: Schema.String },
	TypedValue: { value: Schema.Redacted(Schema.String) },
	ClickedSave: {},
	ClickedRemove: { name: Schema.String },
	Settled: { error: Schema.NullOr(Schema.String), kept: Schema.Boolean },
})

/** The project's secrets: a row in its side panel, and the sheet that lists and sets them. */
export const ProjectSecrets = Html.component({
	name: "ProjectSecrets",
	props: Schema.Struct({ id: Schema.String, archived: Schema.Boolean }),
	model: Schema.Struct({
		open: Schema.Boolean,
		name: Schema.String,
		value: Schema.Redacted(Schema.String),
		hosts: Schema.String,
		save: SaveField,
	}),
	message: SecretsMessage,
	// a value being typed is never written to the browser's history: Back finds the sheet shut
	restore: false,
	queries: { secrets: { query: SecretsOf, args: ({ props }) => ({ id: props.id }) } },
}).make({
	init: () => ({ open: false, name: "", value: NOTHING, hosts: "", save: IDLE }),
	update: ($, message) =>
		SecretsMessage.match(message, {
			ChangedOpen: ({ open }) =>
				$.evolve({ open, name: "", value: NOTHING, hosts: "", save: IDLE }),
			Typed: ({ field, value }) => $.evolve({ [field]: value, save: cleared }),
			TypedValue: ({ value }) => $.evolve({ value, save: cleared }),
			ClickedSave: () => {
				if (isSaving($.model.save)) {
					return $.model
				}
				const made = secretFrom({ ...$.model, value: Redacted.value($.model.value) })
				if (made._tag === "Invalid") {
					return $.evolve({ save: failed(made.why) })
				}
				// the value is let go of as it is sent; the name and hosts stay to try again
				return $.evolve({ save: SAVING, value: NOTHING }).run(
					SetSecret.make({
						id: $.props.id,
						name: made.name,
						value: Redacted.make(made.value),
						hosts: made.hosts,
					}).pipe(
						Command.match({
							onSuccess: () => SecretsMessage.Settled({ error: null, kept: true }),
							onFailure: (error: string) => SecretsMessage.Settled({ error, kept: false }),
						}),
					),
				)
			},
			ClickedRemove: ({ name }) =>
				isSaving($.model.save)
					? $.model
					: $.evolve({ save: SAVING }).run(
							RemoveSecret.make({ id: $.props.id, name }).pipe(
								Command.match({
									onSuccess: () => SecretsMessage.Settled({ error: null, kept: false }),
									onFailure: (error: string) => SecretsMessage.Settled({ error, kept: false }),
								}),
							),
						),
			Settled: ({ error, kept }) =>
				error !== null
					? $.evolve({ save: failed(error) })
					: kept
						? $.evolve({ save: IDLE, name: "", value: NOTHING, hosts: "" })
						: $.evolve({ save: IDLE }),
		}),
	view: (h, model) => {
		const listed = Option.getOrUndefined(AsyncResult.value(h.queries.secrets))?.secrets
		const locked = h.props.archived || isSaving(model.save)
		const why = whyOf(model.save)
		const count = listed?.length ?? 0
		const form = h.form
			.attrs({ id: "secrets-form", ...sx(styles.form) })
			.on("submit", SecretsMessage.ClickedSave(), { preventDefault: true })
		return h.div.children(
			h.button
				.attrs({
					type: "button",
					"aria-label": `Secrets: ${count === 0 ? "none" : count}`,
					title: "Values its sessions' machines may use, each sent only to the hosts you name",
					...(h.props.archived ? { disabled: "" } : {}),
					...pickerTrigger("rows"),
				})
				.on("click", SecretsMessage.ChangedOpen({ open: true }))
				.children(
					h.span.attrs(pickerIcon(count === 0)).children(FrameIcon(h, "lock", 14)),
					h.span
						.attrs(sx(styles.words))
						.children(
							count === 0
								? h.span.attrs(pickerEmpty(true)).children("Secrets")
								: `Secrets · ${count}`,
						),
				),
			Sheet(h, {
				key: "secrets",
				open: model.open,
				side: "end",
				size: "md",
				title: "Secrets",
				description: SECRETS_NOTE,
				onOpenChange: (open) => SecretsMessage.ChangedOpen({ open }),
				children: [
					form.children(
						listed !== undefined &&
							listed.length > 0 &&
							h.ul.attrs({ "aria-label": "Its secrets", ...sx(styles.list) }).children(
								listed.map((secret) =>
									h.li
										.key(secret.name)
										.attrs(sx(styles.item))
										.children(
											h.span
												.attrs(sx(styles.grow))
												.children(
													h.span.attrs(sx(styles.mono)).children(secret.name),
													` → ${secret.hosts.join(", ")} · set ${setBy(secret.by, secret.at)}`,
												),
											Button(h, { size: "sm", emphasis: "ghost" })
												.attrs({
													"aria-label": `Take ${secret.name} away`,
													"aria-disabled": locked ? "true" : "false",
												})
												.on("click", SecretsMessage.ClickedRemove({ name: secret.name }))
												.children("Take away"),
										),
								),
							),
						h.label.attrs(sx(styles.field)).children(
							"Name (the variable the machine sees)",
							Input(h, { size: "sm", style: styles.mono })
								.attrs({
									placeholder: "NPM_TOKEN",
									autofocus: "",
									autocomplete: "off",
									spellcheck: "false",
									...(locked ? { disabled: "" } : {}),
								})
								.value(model.name)
								.on("input", ({ value }) => SecretsMessage.Typed({ field: "name", value })),
						),
						h.label.attrs(sx(styles.field)).children(
							"Value",
							Input(h, { size: "sm" })
								.attrs({
									type: "password",
									autocomplete: "off",
									spellcheck: "false",
									...(locked ? { disabled: "" } : {}),
								})
								.value(Redacted.value(model.value))
								.on("input", ({ value }) =>
									SecretsMessage.TypedValue({ value: Redacted.make(value) }),
								),
						),
						h.label.attrs(sx(styles.field)).children(
							"Hosts it may be sent to (one a line, exact names)",
							Textarea(h, { size: "sm", style: styles.mono })
								.attrs({
									rows: "3",
									placeholder: "registry.npmjs.org",
									spellcheck: "false",
									...(locked ? { disabled: "" } : {}),
								})
								.value(model.hosts)
								.on("input", ({ value }) => SecretsMessage.Typed({ field: "hosts", value })),
						),
						h.p
							.attrs(sx(styles.note))
							.children("No wildcards. A secret with no host cannot be saved."),
						why !== null && InlineNotice(h, { tone: "danger", text: why }),
					),
				],
				footer: [
					Button(h, { size: "sm", type: "submit" })
						.attrs({ form: "secrets-form", "aria-disabled": locked ? "true" : "false" })
						.children(isSaving(model.save) ? "Saving…" : "Save secret"),
				],
			}),
		)
	},
})
