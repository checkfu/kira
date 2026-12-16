import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import type { RunsAsChoice } from "./RunsAs.ts"

// The choices of a bot of a person's, as a select lists them: one picker for the automation builder's
// "Runs as" and the screen that connects a server to a bot, so the two never name or group them apart.
// Their own bots come first, then the apps connected to them with the day each was connected; the
// groups are headed only when there are both.

/** Options: each its words, the picked one selected. */
export const optionsOf = <M>(
	h: Html.H<M>,
	all: ReadonlyArray<readonly [string, string]>,
	picked: string,
): ReadonlyArray<View.Content<M>> =>
	all.map(([value, words]) =>
		h.option
			.key(value)
			.attrs({ value, selected: value === picked ? "" : undefined })
			.children(words),
	)

/** The choices as a select's children: "Your bots" and "Connected apps" when there are both kinds. */
export const runsAsOptions = <M>(
	h: Html.H<M>,
	choices: ReadonlyArray<RunsAsChoice>,
	picked: string,
): ReadonlyArray<View.Content<M>> => {
	const group = (kind: RunsAsChoice["kind"]) =>
		choices.flatMap((bot) => (bot.kind === kind ? [[bot.id, bot.name] as const] : []))
	return group("bot").length > 0 && group("app").length > 0
		? [
				h.optgroup
					.key("bots")
					.attrs({ label: "Your bots" })
					.children(optionsOf(h, group("bot"), picked)),
				h.optgroup
					.key("apps")
					.attrs({ label: "Connected apps" })
					.children(optionsOf(h, group("app"), picked)),
			]
		: optionsOf(h, [...group("bot"), ...group("app")], picked)
}
