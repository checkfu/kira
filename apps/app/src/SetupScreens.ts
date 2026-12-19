import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Redacted, Schema } from "effect"
import { MODEL_PROVIDERS } from "@kira/board/ModelProviders"
import { SetModelKey } from "./ModelKeys.ts"
import { cleared, failed, IDLE, isSaving, SAVING, SaveField, whyOf } from "./Save.ts"
import { valueFrom } from "./ProjectSecretsForm.ts"
import { ConnectMachine } from "./CodeConnect.ts"
import { ConnectClients } from "./settings/McpClients.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { Input, Select } from "./ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// The two steps offered after starting the workspace (Onboarding.ts), one screen each. Each says
// what skipping costs and where to add it later, and tells the screen that placed it how it ended.

/** What skipping the model key costs, said beside the button that skips it. */
export const SKIP_KEY =
	"Without a key, bots and coding sessions can't run. Everything else works. Add one any time in Settings → AI models."

/** What skipping the connection costs, said beside the button that skips it. */
export const SKIP_CONNECT =
	"Apps like Claude Code can't reach this workspace until you connect them. Settings → Connect an AI app has this again."

/** What skipping the machine costs, said beside the button that skips it. */
export const SKIP_MACHINE =
	"Without a computer connected, sessions run in the cloud only. Code has this again."

/** How a step ended, for the screen that placed it. */
export const SetupEvents = UiSchema.TaggedEnum({
	Answered: { answer: Schema.Literals(["Done", "Skipped"]) },
	/** every step from this one on is skipped: the workspace opens now */
	SkippedRest: {},
})

const styles = stylex.create({
	cover: {
		position: "fixed",
		inset: 0,
		display: "grid",
		placeItems: "center",
		padding: space.xxl,
		backgroundColor: color.app,
		overflowY: "auto",
	},
	card: {
		display: "flex",
		flexDirection: "column",
		gap: space.xl,
		width: "100%",
		maxWidth: "420px",
	},
	wide: { maxWidth: "640px" },
	heading: { margin: 0, fontSize: font.xl, color: color.fg },
	hint: { margin: 0, fontSize: font.sm, color: color.muted, lineHeight: 1.5 },
	field: { display: "flex", flexDirection: "column", gap: space.xs },
	label: { fontSize: font.sm, color: color.fg },
	row: { display: "flex", gap: space.md },
	link: { color: color.fg, textDecoration: "underline" },
})

/** The button that skips this step and every one after it: the workspace opens at once. */
const SkipRest = <M>(h: Html.H<M>, message: M) =>
	Button(h, { emphasis: "ghost", type: "button" }).on("click", message).children("Skip the rest")

/** What a key is typed into: nothing, until it is typed. */
const NOTHING = Redacted.make("")

/** The providers a key may be kept for here: the service's own, as Settings → AI models lists them. */
const FIRST = MODEL_PROVIDERS[0]?.id ?? "openai"

const KeyMessage = UiSchema.TaggedEnum({
	PickedProvider: { provider: Schema.String },
	TypedKey: { value: Schema.Redacted(Schema.String) },
	ClickedSave: {},
	Settled: { error: Schema.NullOr(Schema.String) },
	ClickedSkip: {},
	ClickedSkipRest: {},
})

/** Step one: a model key, for one provider, kept as Settings → AI models keeps it. */
export const SetupKey = Html.component({
	name: "SetupKey",
	model: Schema.Struct({
		provider: Schema.String,
		/** held only until it is sent */
		typed: Schema.Redacted(Schema.String),
		save: SaveField,
	}),
	message: KeyMessage,
	events: SetupEvents,
	// a key being typed is never written to the browser's history
	restore: false,
}).make({
	init: () => ({ provider: FIRST, typed: NOTHING, save: IDLE }),
	update: ($, message) =>
		KeyMessage.match(message, {
			PickedProvider: ({ provider }) => $.evolve({ provider, save: cleared }),
			TypedKey: ({ value }) => $.evolve({ typed: value, save: cleared }),
			ClickedSave: () => {
				if (isSaving($.model.save)) {
					return $.model
				}
				const checked = valueFrom(Redacted.value($.model.typed))
				if (checked._tag === "Invalid") {
					return $.evolve({ save: failed(checked.why) })
				}
				// let go of what was typed as it is sent: only the request holds it now
				return $.evolve({ save: SAVING, typed: NOTHING }).run(
					SetModelKey.make({
						provider: $.model.provider,
						value: Redacted.make(checked.value),
					}).pipe(
						Command.match({
							onSuccess: () => KeyMessage.Settled({ error: null }),
							onFailure: (error: string) => KeyMessage.Settled({ error }),
						}),
					),
				)
			},
			Settled: ({ error }) =>
				error === null
					? $.evolve({ save: IDLE }).emit(SetupEvents.Answered({ answer: "Done" }))
					: $.evolve({ save: failed(error) }),
			ClickedSkip: () => $.set($.model).emit(SetupEvents.Answered({ answer: "Skipped" })),
			ClickedSkipRest: () => $.set($.model).emit(SetupEvents.SkippedRest()),
		}),
	view: (h, model) => {
		const locked = isSaving(model.save)
		const why = whyOf(model.save)
		const provider = MODEL_PROVIDERS.find((each) => each.id === model.provider)
		return h.div.attrs(sx(styles.cover)).children(
			h.form
				.attrs({ "aria-label": "A model key", ...sx(styles.card) })
				.on("submit", () => KeyMessage.ClickedSave(), { preventDefault: true })
				.children(
					h.h1.attrs(sx(styles.heading)).children("A model key"),
					h.p
						.attrs(sx(styles.hint))
						.children(
							"Bots and coding sessions run on a model provider. Add a key for one: it is the workspace's, shared by everyone in it, and kira keeps none of it, the agent service does.",
						),
					h.label.attrs(sx(styles.field)).children(
						h.span.attrs(sx(styles.label)).children("Provider"),
						Select(h, { size: "sm" })
							.attrs({
								name: "provider",
								"aria-label": "Provider",
								...(locked ? { disabled: "" } : {}),
							})
							.on("change", ({ value }) => KeyMessage.PickedProvider({ provider: value }))
							.children(
								MODEL_PROVIDERS.map((each) =>
									h.option
										.key(each.id)
										.attrs({
											value: each.id,
											selected: model.provider === each.id ? "" : undefined,
										})
										.children(each.label),
								),
							),
					),
					h.label.attrs(sx(styles.field)).children(
						h.span.attrs(sx(styles.label)).children("Key"),
						Input(h)
							.attrs({
								name: "key",
								"aria-label": "Key",
								type: "password",
								autocomplete: "off",
								spellcheck: "false",
								placeholder:
									provider === undefined || provider.hint === "" ? "" : `${provider.hint}…`,
								...(locked ? { disabled: "" } : {}),
							})
							.value(Redacted.value(model.typed))
							.on("input", ({ value }) => KeyMessage.TypedKey({ value: Redacted.make(value) })),
					),
					provider === undefined
						? null
						: h.p.attrs(sx(styles.hint)).children(
								"Where do I get this? ",
								h.a
									.attrs({
										href: provider.keyUrl,
										target: "_blank",
										rel: "noopener noreferrer",
										...sx(styles.link),
									})
									.children(provider.keyUrl.replace(/^https:\/\//u, "")),
							),
					h.div.attrs(sx(styles.row)).children(
						Button(h, { tone: "primary", type: "submit" })
							.attrs({ disabled: locked ? "" : undefined })
							.children(locked ? "Saving…" : "Save key"),
						Button(h, { emphasis: "ghost", type: "button" })
							.on("click", KeyMessage.ClickedSkip())
							.children("Skip"),
						SkipRest(h, KeyMessage.ClickedSkipRest()),
					),
					h.p.attrs(sx(styles.hint)).children(SKIP_KEY),
					why !== null && InlineNotice(h, { tone: "danger", text: why }),
				),
		)
	},
})

const ConnectMessage = UiSchema.TaggedEnum({
	ClickedDone: {},
	ClickedSkip: {},
	ClickedSkipRest: {},
})

/** Step two: the address for AI apps, and how each common app is given it. */
export const SetupConnect = Html.component({
	name: "SetupConnect",
	model: Schema.Struct({}),
	message: ConnectMessage,
	events: SetupEvents,
}).make({
	init: () => ({}),
	update: ($, message) =>
		ConnectMessage.match(message, {
			ClickedDone: () => $.set($.model).emit(SetupEvents.Answered({ answer: "Done" })),
			ClickedSkip: () => $.set($.model).emit(SetupEvents.Answered({ answer: "Skipped" })),
			ClickedSkipRest: () => $.set($.model).emit(SetupEvents.SkippedRest()),
		}),
	view: (h) =>
		h.div
			.attrs(sx(styles.cover))
			.children(
				h.section
					.attrs({ "aria-label": "Connect an AI app", ...sx(styles.card, styles.wide) })
					.children(
						h.h1.attrs(sx(styles.heading)).children("Connect an AI app"),
						h.p
							.attrs(sx(styles.hint))
							.children(
								"Let an AI app read and change this workspace as you. Everything it does is recorded and can be undone.",
							),
						ConnectClients(h, { key: "clients" }),
						h.div
							.attrs(sx(styles.row))
							.children(
								Button(h, { tone: "primary" })
									.on("click", ConnectMessage.ClickedDone())
									.children("Done"),
								Button(h, { emphasis: "ghost" })
									.on("click", ConnectMessage.ClickedSkip())
									.children("Skip"),
								SkipRest(h, ConnectMessage.ClickedSkipRest()),
							),
						h.p.attrs(sx(styles.hint)).children(SKIP_CONNECT),
					),
			),
})

const MachineMessage = UiSchema.TaggedEnum({ ClickedDone: {}, ClickedSkip: {} })

/** Step three: connecting this computer, so coding sessions can run on it too. */
export const SetupMachine = Html.component({
	name: "SetupMachine",
	model: Schema.Struct({}),
	message: MachineMessage,
	events: SetupEvents,
}).make({
	init: () => ({}),
	update: ($, message) =>
		MachineMessage.match(message, {
			ClickedDone: () => $.set($.model).emit(SetupEvents.Answered({ answer: "Done" })),
			ClickedSkip: () => $.set($.model).emit(SetupEvents.Answered({ answer: "Skipped" })),
		}),
	view: (h) =>
		h.div.attrs(sx(styles.cover)).children(
			h.section
				.attrs({
					"aria-label": "Run coding sessions on this computer",
					...sx(styles.card, styles.wide),
				})
				.children(
					h.h1.attrs(sx(styles.heading)).children("Run coding sessions on this computer"),
					h.p
						.attrs(sx(styles.hint))
						.children(
							"Coding sessions can run on the agent service, or on a computer of yours, on the coding tools signed in there.",
						),
					ConnectMachine(h, { key: "machine", props: {} }),
					h.div
						.attrs(sx(styles.row))
						.children(
							Button(h, { tone: "primary" })
								.on("click", MachineMessage.ClickedDone())
								.children("Done"),
							Button(h, { emphasis: "ghost" })
								.on("click", MachineMessage.ClickedSkip())
								.children("Skip"),
						),
					h.p.attrs(sx(styles.hint)).children(SKIP_MACHINE),
				),
		),
})
