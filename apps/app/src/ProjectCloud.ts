import { CloudEnvironment, cloudOf, CloudSize } from "@kira/board/CloudEnvironment"
import { NO_HOST } from "@kira/board/CodeSessions"
import { Effect, Layer, Option, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { HttpClient, HttpClientRequest } from "effect/http"
import { SecureRandom } from "effect/crypto"
import { AsyncResult } from "effect/reactivity"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { AppCommand } from "./AppCommand.ts"
import { call, CodeModels } from "./CodeRun.ts"
import { ProjectGet, Projects } from "./Kira.ts"
import {
	BROWSER_NOTE,
	CLOUD_NOTE,
	cloudFrom,
	cloudSummary,
	draftOf,
	NO_DRAFT,
	NO_MACHINES,
	sizeWords,
} from "./ProjectCloudForm.ts"
import type { CloudDraft } from "./ProjectCloudForm.ts"
import { HostHookOf } from "./settings/HostHook.ts"
import { pickerEmpty, pickerIcon, pickerTrigger } from "./PropertyPickers.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { Checkbox } from "./ui/uicontext/components/Checkbox.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { cleared, failed, IDLE, isSaving, restored, SAVING, SaveField, whyOf } from "./Save.ts"
import { Input, Select, Textarea } from "./ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { Sheet } from "./ui/uicontext/components/Sheet.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, family, font, space } from "./ui/uicontext/components/tokens.stylex.ts"
import { stillOpen } from "./StillOpen.ts"

// A project's cloud environment, set in its page: what each session's machine has installed and how
// it may reach out. Saving asks kira's server, which makes the agent service's environment first and
// sets the project's field only once that is made; if it cannot, the page says so and the project
// keeps the one it had. Only the lead (or, with none, whoever made it) may save; anyone else is told
// so, in the server's words. The script is shown and sent, never logged.

/** Sets or takes away a project's cloud environment: the server makes the host's environment, then sets it. */
export class SaveCloud extends AppCommand.Service<SaveCloud>()("kira/SaveCloud", {
	args: {
		id: Schema.String,
		/** the environment, or null to take it away */
		cloud: Schema.NullOr(CloudEnvironment),
		/** the field as the page read it: set only over that */
		was: Schema.NullOr(Schema.String),
	},
	success: Schema.Void,
	/** the server's words for why not */
	error: Schema.String,
	invalidates: ({ id }) => [Projects, ProjectGet.entry({ id })],
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const http = yield* HttpClient.HttpClient
			const random = yield* SecureRandom.SecureRandom
			return ({
				id,
				cloud,
				was,
			}: {
				readonly id: string
				readonly cloud: CloudEnvironment | null
				readonly was: string | null
			}) =>
				Effect.flatMap(random.uuidV4(), (key) =>
					call(
						http,
						HttpClientRequest.put(`/api/code/projects/${encodeURIComponent(id)}/cloud`).pipe(
							HttpClientRequest.bodyJsonUnsafe({
								cloud: cloud === null ? null : Schema.encodeSync(CloudEnvironment)(cloud),
								was,
								key,
							}),
						),
						Schema.Unknown,
					).pipe(Effect.asVoid),
				)
		}),
	).pipe(Layer.provide(SecureRandom.layerWebCrypto))
}

const styles = stylex.create({
	form: { display: "flex", flexDirection: "column", gap: space.md, minWidth: 0 },
	note: { margin: 0, fontSize: font.sm, color: color.muted, lineHeight: 1.5 },
	warn: { margin: 0, fontSize: font.sm, color: color.danger, lineHeight: 1.5 },
	field: { display: "flex", flexDirection: "column", gap: space.xs, fontSize: font.base },
	mono: { fontFamily: family.mono, fontSize: font.sm },
	words: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
})

const CloudMessage = UiSchema.TaggedEnum({
	ChangedOpen: { open: Schema.Boolean },
	Typed: {
		field: Schema.Literals(["apt", "npm", "pip", "setup", "idle", "hosts"]),
		value: Schema.String,
	},
	PickedSize: { size: CloudSize },
	PickedNetwork: { network: Schema.Literals(["default", "listed"]) },
	ToggledBrowser: { on: Schema.Boolean },
	ClickedSave: {},
	ClickedRemove: {},
	Settled: { error: Schema.NullOr(Schema.String) },
})

const Draft = Schema.Struct({
	apt: Schema.String,
	npm: Schema.String,
	pip: Schema.String,
	setup: Schema.String,
	size: CloudSize,
	idle: Schema.String,
	network: Schema.Literals(["default", "listed"]),
	hosts: Schema.String,
	browser: Schema.Boolean,
})

/** Said while an environment is picked: the sessions start in that one, whatever is set here. */
export const PICKED_NOTE =
	"An environment picked from the agent service is in use for this project's sessions. What is set here is not used while one is picked, and the browser is not given."

/** The project's cloud environment: a row in its side panel, and the sheet that sets it. */
export const ProjectCloud = Html.component({
	name: "ProjectCloud",
	props: Schema.Struct({
		id: Schema.String,
		archived: Schema.Boolean,
		/** the field as stored: JSON text, readable or not, or none */
		stored: Schema.NullOr(Schema.String),
		/** an environment picked from the agent service is in use: it is the one sessions start in */
		picked: Schema.optional(Schema.Boolean),
		/** who sets it, in words, where that is not the reader: they read it and change nothing */
		closed: Schema.optional(Schema.String),
	}),
	model: Schema.Struct({
		open: Schema.Boolean,
		draft: Draft,
		/** the change on its way, and why one was refused */
		save: SaveField,
	}),
	message: CloudMessage,
	// whether the agent service sets what the form asks of a machine
	queries: {
		host: { query: HostHookOf, args: () => ({}) },
		// none are run where no agent service is set up
		models: { query: CodeModels, args: () => ({}) },
	},
	// a request that was out is not asked again by Back or a reload: nothing is on its way
	restore: (model) => ({ ...model, save: restored(model.save) }),
}).make({
	init: () => ({ open: false, draft: NO_DRAFT, save: IDLE }),
	update: ($, message) => {
		const draft = (change: Partial<CloudDraft>) =>
			$.evolve({ draft: (now) => ({ ...now, ...change }), save: cleared })
		const save = (cloud: CloudEnvironment | null) =>
			$.evolve({ save: SAVING }).run(
				SaveCloud.make({ id: $.props.id, cloud, was: $.props.stored }).pipe(
					Command.match({
						onSuccess: () => CloudMessage.Settled({ error: null }),
						onFailure: (error: string) => CloudMessage.Settled({ error }),
					}),
				),
			)
		return CloudMessage.match(message, {
			// opened, the form shows what is stored; one that can't be read shows the empty form, and says so
			ChangedOpen: ({ open }) => {
				if (!open) {
					return $.evolve({ open: false, save: cleared })
				}
				const read = cloudOf($.props.stored)
				return $.evolve({
					open: true,
					save: IDLE,
					draft: read._tag === "Set" ? draftOf(read.stored.cloud) : NO_DRAFT,
				})
			},
			Typed: ({ field, value }) => draft({ [field]: value }),
			PickedSize: ({ size }) => draft({ size }),
			PickedNetwork: ({ network }) => draft({ network }),
			ToggledBrowser: ({ on }) => draft({ browser: on }),
			ClickedSave: () => {
				if (isSaving($.model.save) || $.props.closed !== undefined) {
					return $.model
				}
				const made = cloudFrom($.model.draft)
				return made._tag === "Invalid" ? $.evolve({ save: failed(made.why) }) : save(made.cloud)
			},
			ClickedRemove: () =>
				isSaving($.model.save) || $.props.closed !== undefined ? $.model : save(null),
			Settled: ({ error }) =>
				error === null ? $.evolve({ save: IDLE, open: false }) : $.evolve({ save: failed(error) }),
		})
	},
	view: (h, model) => {
		const read = cloudOf(h.props.stored)
		// not asked yet, or no answer: as a current service, and its answer to a save says otherwise
		const sized = Option.getOrUndefined(stillOpen(h.queries.host))?.machines !== false
		// an agent service that did not answer is there: only one that is not set up is none
		const noHost = AsyncResult.isSuccess(h.queries.models) && h.queries.models.value.length === 0
		const locked = h.props.archived || h.props.closed !== undefined || isSaving(model.save)
		// one picked from the agent service is the one its sessions start in
		const said =
			cloudSummary(read, sized) +
			(h.props.picked === true && read._tag !== "None" ? ", not used" : "")
		const why = whyOf(model.save)
		const area = (
			label: string,
			field: "apt" | "npm" | "pip" | "hosts" | "setup",
			rows: number,
			placeholder: string,
		) =>
			h.label.attrs(sx(styles.field)).children(
				label,
				Textarea(h, { size: "sm", ...(field === "setup" ? { style: styles.mono } : {}) })
					.attrs({
						rows: String(rows),
						placeholder,
						spellcheck: "false",
						...(locked ? { disabled: "" } : {}),
					})
					.value(model.draft[field])
					.on("input", ({ value }) => CloudMessage.Typed({ field, value })),
			)
		return h.div.children(
			h.button
				.attrs({
					type: "button",
					"aria-label": `Cloud environment: ${said}`,
					title:
						h.props.picked === true && read._tag !== "None"
							? "Not used while an environment is picked under Code runs on"
							: "What each session's machine has installed, and how it reaches out",
					...(h.props.archived ? { disabled: "" } : {}),
					...pickerTrigger("rows"),
				})
				.on("click", CloudMessage.ChangedOpen({ open: true }))
				.children(
					h.span.attrs(pickerIcon(read._tag === "None")).children(FrameIcon(h, "cube", 14)),
					h.span
						.attrs(sx(styles.words))
						.children(
							read._tag === "None"
								? h.span.attrs(pickerEmpty(true)).children("Cloud environment")
								: said,
						),
				),
			Sheet(h, {
				key: "cloud",
				open: model.open,
				side: "end",
				size: "md",
				title: "Cloud environment",
				description: CLOUD_NOTE,
				onOpenChange: (open) => CloudMessage.ChangedOpen({ open }),
				children: [
					h.div.attrs(sx(styles.form)).children(
						h.props.closed !== undefined &&
							h.p.attrs({ role: "status", ...sx(styles.note) }).children(h.props.closed),
						noHost && h.p.attrs({ role: "status", ...sx(styles.warn) }).children(NO_HOST),
						h.props.picked === true &&
							h.p.attrs({ role: "status", ...sx(styles.warn) }).children(PICKED_NOTE),
						read._tag === "Unreadable" &&
							InlineNotice(h, {
								tone: "danger",
								text: "The saved cloud environment could not be read, so sessions of this project do not start. Saving here replaces it.",
							}),
						area("Apt packages", "apt", 3, "ripgrep"),
						area("npm packages (installed globally)", "npm", 3, "typescript@5.6.2"),
						area("pip packages", "pip", 3, "httpie"),
						area("Setup script (bash, up to 16,384 characters)", "setup", 8, "echo ready"),
						sized
							? [
									h.label.attrs(sx(styles.field)).children(
										"Machine size",
										Select(h, { size: "sm" })
											.attrs({ "aria-label": "Machine size", ...(locked ? { disabled: "" } : {}) })
											.value(model.draft.size)
											.on("change", ({ value }) => {
												const size = CloudSize.literals.find((each) => each === value)
												return size === undefined ? undefined : CloudMessage.PickedSize({ size })
											})
											.children(
												CloudSize.literals.map((size) =>
													h.option.key(size).attrs({ value: size }).children(sizeWords(size)),
												),
											),
									),
									h.label.attrs(sx(styles.field)).children(
										"Minutes idle before the machine sleeps (1 to 60)",
										Input(h, { size: "sm" })
											.attrs({
												type: "number",
												inputmode: "numeric",
												min: "1",
												max: "60",
												...(locked ? { disabled: "" } : {}),
											})
											.value(model.draft.idle)
											.on("input", ({ value }) => CloudMessage.Typed({ field: "idle", value })),
									),
								]
							: h.p.attrs({ role: "note", ...sx(styles.note) }).children(NO_MACHINES),
						h.label.attrs(sx(styles.field)).children(
							"Network",
							Select(h, { size: "sm" })
								.attrs({ "aria-label": "Network", ...(locked ? { disabled: "" } : {}) })
								.value(model.draft.network)
								.on("change", ({ value }) =>
									value === "default" || value === "listed"
										? CloudMessage.PickedNetwork({ network: value })
										: undefined,
								)
								.children(
									h.option
										.key("default")
										.attrs({ value: "default" })
										.children("As the host's default"),
									h.option
										.key("listed")
										.attrs({ value: "listed" })
										.children("Only these hosts, plus package registries"),
								),
						),
						model.draft.network === "listed" &&
							h.div
								.attrs(sx(styles.form))
								.children(
									area("Allowed hosts (one a line, exact names)", "hosts", 4, "github.com"),
									h.p
										.attrs(sx(styles.note))
										.children(
											"No wildcards. Add github.com for a session to pull and push its repository.",
										),
								),
						// a browser is the agent service's to give
						!noHost && [
							Checkbox(h, {
								key: "browser",
								checked: model.draft.browser,
								label: "A browser on the machine",
								disabled: locked,
								onToggle: (on) => CloudMessage.ToggledBrowser({ on }),
							}),
							h.p.attrs(sx(styles.note)).children(BROWSER_NOTE),
						],
						why !== null && InlineNotice(h, { tone: "danger", text: why }),
					),
				],
				footer: [
					read._tag !== "None" &&
						Button(h, { size: "sm", emphasis: "ghost" })
							.attrs({ "aria-disabled": locked ? "true" : "false" })
							.on("click", CloudMessage.ClickedRemove())
							.children("Take it away"),
					Button(h, { size: "sm" })
						.attrs({ "aria-disabled": locked ? "true" : "false" })
						.on("click", CloudMessage.ClickedSave())
						.children(
							isSaving(model.save) ? "Saving…" : read._tag === "Unreadable" ? "Replace it" : "Save",
						),
				],
			}),
		)
	},
})
