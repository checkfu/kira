import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Asked, BUSY, ended, failureOf, IDLE, isBusy } from "./Asked.ts"
import { failureText, HandOverAutomation, nameOf, People, peopleOf } from "./Kira.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { ConfirmDialog } from "./ui/uicontext/components/Dialog.ts"
import { FormField, Select } from "./ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// Handing an automation over: any member asks another to take it. Asking changes
// nothing. It is theirs once they turn it on with a bot of their own, which is their yes to its
// acting and spending as them.

const styles = stylex.create({
	root: { display: "flex", flexDirection: "column", alignItems: "flex-start", gap: space.sm },
	note: { margin: 0, fontSize: font.sm, color: color.muted },
	// a bare button's words start where the rows above it do, its padding outside them
	bare: { marginInlineStart: `calc(-1 * ${space.md})` },
})

export const HANDING_OVER_MEANS =
	"They are told, and nothing else changes yet. It keeps running as it does now until they turn it on with a bot of their own. From then on it acts and spends as them, and its webhook and email addresses keep working."

/** Who to hand something to: every member but the one who has it, by name. */
export const PersonSelect = <M>(
	h: Html.H<M>,
	options: {
		readonly id: string
		readonly label: string
		readonly people: ReadonlyArray<{ readonly email: string; readonly name: string }>
		readonly picked: string
		readonly onPick: (email: string) => M
	},
) =>
	FormField(h, { id: options.id, label: options.label }, (attrs) =>
		Select(h, { size: "sm" })
			.attrs(attrs)
			.value(options.picked)
			.on("change", ({ value }) => options.onPick(value))
			.children(
				options.people.map((each) =>
					h.option
						.key(each.email)
						.attrs({
							value: each.email,
							selected: each.email === options.picked ? "" : undefined,
						})
						.children(each.name),
				),
			),
	)

/** Whether it is being asked of someone, and of whom; or, after, who was asked. */
const Handing = Schema.Union([
	Schema.TaggedStruct("Closed", {}),
	Schema.TaggedStruct("Picking", { to: Schema.String }),
	Schema.TaggedStruct("Told", { to: Schema.String }),
])

const HandOverMessage = UiSchema.TaggedEnum({
	ClickedHandOver: { first: Schema.String },
	Picked: { to: Schema.String },
	Canceled: {},
	Confirmed: {},
	Settled: { to: Schema.String, error: Schema.NullOr(Schema.String) },
})

export const AutomationHandOver = Html.component({
	name: "AutomationHandOver",
	props: Schema.Struct({
		id: Schema.String,
		title: Schema.String,
		runsAs: Schema.String,
		/** who asks: they turn it on themselves instead */
		me: Schema.String,
	}),
	model: Schema.Struct({ handing: Handing, asked: Asked }),
	message: HandOverMessage,
	restore: false,
	queries: { people: { query: People, args: () => ({}) } },
	reads: { locale: localeSource },
}).make({
	init: () => ({ handing: { _tag: "Closed" as const }, asked: IDLE }),
	update: ($, message) =>
		HandOverMessage.match(message, {
			ClickedHandOver: ({ first }) =>
				$.evolve({ handing: { _tag: "Picking", to: first }, asked: IDLE }),
			Picked: ({ to }) =>
				$.model.handing._tag === "Picking"
					? $.evolve({ handing: { _tag: "Picking", to } })
					: $.model,
			Canceled: () =>
				isBusy($.model.asked) ? $.model : $.evolve({ handing: { _tag: "Closed" }, asked: IDLE }),
			Confirmed: () => {
				const { handing } = $.model
				return handing._tag !== "Picking" || isBusy($.model.asked)
					? $.model
					: $.evolve({ asked: BUSY }).run(
							HandOverAutomation.make({ id: $.props.id, to: handing.to }).pipe(
								Command.match({
									onSuccess: () => HandOverMessage.Settled({ to: handing.to, error: null }),
									onFailure: (failure: Parameters<typeof failureText>[0]) =>
										HandOverMessage.Settled({ to: handing.to, error: failureText(failure) }),
								}),
							),
						)
			},
			// refused, the dialog stays and says why
			Settled: ({ to, error }) =>
				$.evolve({
					asked: ended(error),
					handing: error === null ? { _tag: "Told", to } : $.model.handing,
				}),
		}),
	view: (h, model) => {
		const people = peopleOf(h.queries.people)
		const others = people.filter(
			(each) =>
				each.state === "active" &&
				each.email.toLowerCase() !== h.props.runsAs.toLowerCase() &&
				each.email.toLowerCase() !== h.props.me.toLowerCase(),
		)
		const [first] = others
		const failed = failureOf(model.asked)
		const { handing } = model
		return h.div.attrs(sx(styles.root)).children(
			first !== undefined &&
				Button(h, { size: "sm", emphasis: "ghost", style: styles.bare })
					.on("click", HandOverMessage.ClickedHandOver({ first: first.email }))
					.children("Hand over to…"),
			handing._tag === "Told" &&
				h.p
					.attrs({ role: "status", ...sx(styles.note) })
					.children(
						`${nameOf(people, handing.to)} was asked. It is theirs once they turn it on with a bot of their own.`,
					),
			ConfirmDialog(h, {
				key: "hand-over",
				open: handing._tag === "Picking",
				title: `Hand over ${h.props.title}?`,
				description: HANDING_OVER_MEANS,
				body: [
					PersonSelect(h, {
						id: "hand-over-to",
						label: "To",
						people: others,
						picked: handing._tag === "Closed" ? "" : handing.to,
						onPick: (to) => HandOverMessage.Picked({ to }),
					}),
					failed !== null && InlineNotice(h, { tone: "danger", text: failed }),
				],
				confirmDisabled: isBusy(model.asked),
				confirmLabel: "Ask them",
				onCancel: HandOverMessage.Canceled(),
				onConfirm: HandOverMessage.Confirmed(),
			}),
		)
	},
})
