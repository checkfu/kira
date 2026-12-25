import { ClientName } from "@kira/board/Bots"
import { Option, Redacted, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { HookAddress } from "../HookAddress.ts"
import { failureText, MakeScriptKey } from "../Kira.ts"
import type { Failure } from "../kira/Client.ts"
import { lookingOf, lookingSource } from "../Looking.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { Input } from "../ui/uicontext/components/FormControls.ts"
import { localeSource } from "../ui/uicontext/components/locale/key.ts"
import { labels as wordsOf } from "../ui/uicontext/components/locale/labels.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { space } from "../ui/uicontext/components/tokens.stylex.ts"
import { GetDoor } from "./Door.ts"
import { scriptKeysLabels } from "./locale/en/scriptKeys.ts"
import { failed, part } from "./parts.ts"

const { t: say } = wordsOf(scriptKeysLabels)

// A key for a person's own script: named, made and shown once. What it may do, and ending it, are
// with the other connected apps (ConnectedBots.ts), as it is one of them.

const isName = Schema.is(ClientName)

const Message = UiSchema.TaggedEnum({
	TypedName: { name: Schema.String },
	Submitted: {},
	Made: { name: Schema.String, key: Schema.Redacted(Schema.String) },
	Failed: { reason: Schema.String },
})

const styles = stylex.create({
	made: { display: "flex", flexDirection: "column", gap: space.sm, marginBlockStart: 12 },
	words: { overflowWrap: "anywhere" },
})

export const ScriptKeys = Html.component({
	name: "SettingsScriptKeys",
	reads: { locale: localeSource, looking: lookingSource },
	model: Schema.Struct({
		name: Schema.String,
		making: Schema.Boolean,
		/** the key just made, until this is left: kira has only its digest */
		made: Schema.NullOr(
			Schema.Struct({ name: Schema.String, key: Schema.Redacted(Schema.String) }),
		),
		error: Schema.NullOr(Schema.String),
	}),
	message: Message,
	// a key is never written to the browser's history
	restore: false,
	queries: { door: { query: GetDoor, args: () => ({}) } },
}).make({
	init: () => ({ name: "", making: false, made: null, error: null }),
	update: ($, message) =>
		Message.match(message, {
			TypedName: ({ name }) => ($.model.making ? $.model : $.evolve({ name })),
			Submitted: () => {
				const name = $.model.name.trim()
				if ($.model.making) {
					return $.model
				}
				if (!isName(name)) {
					return $.evolve({ error: say($, "settings.scriptKeys.badName") })
				}
				return $.evolve({ making: true, made: null, error: null }).run(
					MakeScriptKey.make({ name }).pipe(
						Command.match({
							onSuccess: (key) => Message.Made({ name, key }),
							onFailure: (failure: typeof Failure.Type) =>
								Message.Failed({ reason: failureText(failure) }),
						}),
					),
				)
			},
			Made: ({ name, key }) => $.evolve({ name: "", making: false, made: { name, key } }),
			Failed: ({ reason }) => $.evolve({ making: false, error: reason }),
		}),
	view: (h, { name, making, made, error }) => {
		if (lookingOf(h)) {
			return h.span.attrs({ hidden: "" })
		}
		const door = Option.getOrUndefined(AsyncResult.value(h.queries.door))?.url ?? null
		return h.div.attrs(sx(part.section)).children(
			h.h3.attrs(sx(part.heading)).children(say(h, "settings.scriptKeys.title")),
			h.p.attrs(sx(part.lede, part.afterHeading)).children(say(h, "settings.scriptKeys.lede")),
			h.form
				.attrs(sx(part.inviteForm))
				.on("submit", Message.Submitted(), { preventDefault: true })
				.children(
					Input(h, { size: "sm" })
						.attrs({
							"aria-label": say(h, "settings.scriptKeys.name"),
							placeholder: say(h, "settings.scriptKeys.placeholder"),
							maxlength: "200",
						})
						.value(name)
						.on("input", ({ value }) => Message.TypedName({ name: value })),
					Button(h, { size: "sm", tone: "accent", type: "submit" })
						.disabled(making || name.trim() === "")
						.children(say(h, "settings.scriptKeys.make")),
				),
			made !== null &&
				h.div.attrs({ role: "status", ...sx(styles.made) }).children(
					HookAddress(
						h,
						say(h, "settings.scriptKeys.made", { name: made.name }),
						Redacted.value(made.key),
					),
					h.p
						.attrs(sx(part.noteText, styles.words))
						.children(say(h, "settings.scriptKeys.once", { name: made.name })),
					door !== null &&
						h.p.attrs(sx(part.noteText, styles.words)).children(
							say(h, "settings.scriptKeys.where", {
								address: `${door}/bot/mcp`,
								bots: `${door}/api/bots`,
							}),
						),
				),
			failed(h, error),
		)
	},
})
