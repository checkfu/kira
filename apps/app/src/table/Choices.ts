import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { choiceColors } from "@kira/board/DataTables"
import type { Choice, FieldKind } from "@kira/board/DataTables"
import { LabelColor } from "@kira/board/Labels"
import { COLOR_NAMES } from "../Kira.ts"
import { only } from "../ui/uicontext/components/Emit.ts"
import { Menu } from "../ui/uicontext/components/Menu.ts"
import { Pill } from "../ui/uicontext/components/Property.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { space } from "../ui/uicontext/components/tokens.stylex.ts"

// A table's choices as every screen draws them: a pill with the choice's colour, the one labels
// have, in a cell, its picker, a filter, a group's heading, a board's column and a row's page.

const styles = stylex.create({
	pills: { display: "inline-flex", flexWrap: "wrap", gap: space.xs, maxWidth: "100%" },
	list: { display: "flex", flexDirection: "column", gap: space.xs },
	row: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: space.md },
	name: { display: "flex", minWidth: 0 },
})

/** Whether a kind's cells hold choices of the field's own, which have colours. */
export const holdsChoices = (kind: FieldKind) =>
	kind === "choice" || kind === "status" || kind === "multi"

/** A field's choices as a picker offers them, each with its colour. */
export const choiceOptions = (choices: ReadonlyArray<Choice>) => {
	const colors = choiceColors(choices)
	return choices.map(({ name }, at) => ({ value: name, label: name, tone: colors[at] ?? "gray" }))
}

/** Some of a field's choices, by name, as their pills; a name it no longer offers has no colour. */
export const choicePills = <M>(
	h: Html.H<M>,
	choices: ReadonlyArray<Choice>,
	names: ReadonlyArray<string>,
) => {
	const options = new Map(choiceOptions(choices).map((option) => [option.value, option]))
	return h.span
		.attrs(sx(styles.pills))
		.children(names.map((name) => Pill(h, options.get(name) ?? { value: name, label: name })))
}

/** Each choice of a field with a menu of the colours it may have. */
export const choiceColorList = <M>(
	h: Html.H<M>,
	choices: ReadonlyArray<Choice>,
	picked: (name: string, color: string) => M,
) =>
	h.div.attrs({ role: "list", "aria-label": "Choices", ...sx(styles.list) }).children(
		choiceOptions(choices).map((option) =>
			h.div
				.key(option.value)
				.attrs({ role: "listitem", ...sx(styles.row) })
				.children(
					h.span.attrs(sx(styles.name)).children(Pill(h, option)),
					Menu(h, {
						key: `color:${option.value}`,
						props: {
							label: COLOR_NAMES[option.tone],
							title: `Colour of ${option.label}`,
							names: `Colour of ${option.label}`,
							emphasis: "ghost",
							size: "sm",
							closeOnPick: true,
							entries: [
								{
									_tag: "Radio",
									group: "color",
									label: "Colour",
									value: option.tone,
									options: LabelColor.literals.map((color) => ({
										value: color,
										label: COLOR_NAMES[color],
									})),
								},
							],
						},
						onEmit: only({
							RequestedPickRadio: ({ value }) => picked(option.value, value),
						}),
					}),
				),
		),
	)
