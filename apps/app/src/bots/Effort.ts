import { CodeEffort } from "@kira/board/SpendLimits"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { EditHostedBot, settledAs } from "../Kira.ts"
import { HostHookOf } from "../settings/HostHook.ts"
import { effortName } from "../ui/uicontext/components/domain/AgentDefault.ts"
import { FormField, Select } from "../ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { part } from "./parts.ts"

// How hard a bot thinks before it answers: beside its model, for its person to set.

const styles = stylex.create({
	box: { display: "flex", flexDirection: "column", gap: 4, marginBlockEnd: 16 },
})

const NOT_SET = "This agent service has one thinking level."
const MEANS =
	"More thinking takes longer and costs more. It is for conversations begun from now on. A model without that level uses its nearest."

const EffortMessage = UiSchema.TaggedEnum({
	Picked: { value: Schema.String },
	Settled: { reason: Schema.NullOr(Schema.String) },
})

export const BotEffort = Html.component({
	name: "BotEffort",
	props: Schema.Struct({ bot: Schema.String, effort: Schema.NullOr(CodeEffort) }),
	model: Schema.Struct({
		/** the level on its way to the board */
		picking: Schema.Option(Schema.NullOr(CodeEffort)),
		error: Schema.NullOr(Schema.String),
	}),
	message: EffortMessage,
	queries: { host: { query: HostHookOf, args: () => ({}) } },
}).make({
	init: () => ({ picking: Option.none(), error: null }),
	update: ($, message) =>
		EffortMessage.match(message, {
			Picked: ({ value }) => {
				const effort = Schema.is(CodeEffort)(value) ? value : null
				return $.evolve({ picking: Option.some(effort), error: null }).run(
					EditHostedBot.make({ id: $.props.bot, edit: { effort } }).pipe(
						settledAs((reason) => EffortMessage.Settled({ reason })),
					),
				)
			},
			Settled: ({ reason }) => $.evolve({ picking: Option.none(), error: reason }),
		}),
	view: (h, model) => {
		const sets = Option.getOrUndefined(AsyncResult.value(h.queries.host))?.efforts !== false
		const picked = Option.getOrElse(model.picking, () => h.props.effort) ?? "default"
		return h.section.attrs({ "aria-label": "Thinking", ...sx(styles.box) }).children(
			sets
				? FormField(h, { id: "bot-effort", label: "How hard it thinks" }, (attrs) =>
						Select(h, { size: "sm" })
							.attrs({ ...attrs, disabled: Option.isSome(model.picking) ? "" : undefined })
							.value(picked)
							.on("change", ({ value }) => EffortMessage.Picked({ value }))
							.children(
								(["default", ...CodeEffort.literals] as const).map((level) =>
									h.option
										.key(level)
										.attrs({ value: level, selected: level === picked ? "" : undefined })
										.children(level === "default" ? "The model's own" : effortName[level]),
								),
							),
					)
				: h.p.attrs(sx(part.hint)).children(NOT_SET),
			sets && picked !== "default" && h.p.attrs(sx(part.hint)).children(MEANS),
			model.error !== null && InlineNotice(h, { tone: "danger", text: model.error }),
		)
	},
})
