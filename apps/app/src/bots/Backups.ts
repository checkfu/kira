import { Backups, BACKUPS_MOST } from "@kira/board/BotBackups"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { modelChoices, modelLabel } from "../Code.ts"
import { BackupModels } from "../CodeRun.ts"
import { EditHostedBot, settledAs } from "../Kira.ts"
import { FormField, Select } from "../ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { part } from "./parts.ts"

// The models a bot goes over to when its own gives out: under its model, for its person to set. One
// picker for each it has, in the order they are tried, and one more to add the next.

const styles = stylex.create({
	box: { display: "flex", flexDirection: "column", gap: 4, marginBlockEnd: 16 },
	picks: { display: "flex", flexWrap: "wrap", gap: 8 },
})

const MEANS =
	"Used when its model is down, out of quota or retired. The conversation says so, and goes back an hour later. Its monthly limit still holds."
const PLACES = ["Backup model", "Second backup", "Third backup"] as const

const BackupsMessage = UiSchema.TaggedEnum({
	Picked: { place: Schema.Int, value: Schema.String },
	Settled: { reason: Schema.NullOr(Schema.String) },
})

/** The list with the model in one place changed, or taken out where none was picked. */
const withPick = (backups: Backups, place: number, value: string): Backups => {
	const others = backups.filter((model, at) => at !== place && model !== value)
	return value === "" ? others : others.toSpliced(place, 0, value)
}

export const BotBackups = Html.component({
	name: "BotBackups",
	props: Schema.Struct({
		bot: Schema.String,
		/** the model it runs on; null for the host's first */
		model: Schema.NullOr(Schema.String),
		backups: Backups,
	}),
	model: Schema.Struct({
		/** the list on its way to the board */
		saving: Schema.Option(Backups),
		error: Schema.NullOr(Schema.String),
	}),
	message: BackupsMessage,
	// a pick on its way is not asked again by Back: the list is read as the board has it
	restore: false,
	queries: { offered: { query: BackupModels, args: ({ props }) => ({ model: props.model }) } },
}).make({
	init: () => ({ saving: Option.none(), error: null }),
	update: ($, message) =>
		BackupsMessage.match(message, {
			Picked: ({ place, value }) => {
				if (Option.isSome($.model.saving)) {
					return $.model
				}
				const backups = withPick($.props.backups, place, value)
				return $.evolve({ saving: Option.some(backups), error: null }).run(
					EditHostedBot.make({ id: $.props.bot, edit: { backups } }).pipe(
						settledAs((reason) => BackupsMessage.Settled({ reason })),
					),
				)
			},
			Settled: ({ reason }) => $.evolve({ saving: Option.none(), error: reason }),
		}),
	view: (h, model) => {
		const offered = Option.getOrUndefined(AsyncResult.value(h.queries.offered))
		const backups = Option.getOrElse(model.saving, () => h.props.backups)
		// nothing can take over, and nothing is set to: there is no choice to show
		if (offered === undefined || (offered.length === 0 && backups.length === 0)) {
			return h.div.attrs({ hidden: "" })
		}
		const choices = modelChoices(offered)
		// one picker more than it has, while there is a model left to pick
		const more = backups.length < BACKUPS_MOST && choices.some(({ id }) => !backups.includes(id))
		const away = backups.filter((id) => !offered.includes(id))
		return h.section.attrs({ "aria-label": "Backup models", ...sx(styles.box) }).children(
			h.div.attrs(sx(styles.picks)).children(
				PLACES.slice(0, backups.length + (more ? 1 : 0)).map((label, place) => {
					const picked = backups[place] ?? ""
					const free = choices.filter(({ id }) => id === picked || !backups.includes(id))
					return h.div.key(label).children(
						FormField(h, { id: `bot-backup-${place}`, label }, (attrs) =>
							Select(h, { size: "sm" })
								.attrs({ ...attrs, disabled: Option.isSome(model.saving) ? "" : undefined })
								.value(picked)
								.on("change", ({ value }) => BackupsMessage.Picked({ place, value }))
								.children(
									h.option
										.key("none")
										.attrs({ value: "", selected: picked === "" ? "" : undefined })
										.children("None"),
									free.map(({ id, name }) =>
										h.option
											.key(id)
											.attrs({ value: id, selected: id === picked ? "" : undefined })
											.children(name),
									),
									picked !== "" &&
										!free.some(({ id }) => id === picked) &&
										h.option
											.key(picked)
											.attrs({ value: picked, selected: "" })
											.children(modelLabel(picked)),
								),
						),
					)
				}),
			),
			backups.length > 0 && h.p.attrs(sx(part.hint)).children(MEANS),
			away.length > 0 &&
				h.p
					.attrs(sx(part.hint))
					.children(
						`${away.map((id) => modelLabel(id)).join(", ")} can't take over from the model it has now: a backup is on the same provider's key.`,
					),
			model.error !== null && InlineNotice(h, { tone: "danger", text: model.error }),
		)
	},
})
