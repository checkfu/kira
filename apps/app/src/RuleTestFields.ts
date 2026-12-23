import * as stylex from "@stylexjs/stylex"
import { OPERATOR_WORDS } from "@kira/board/Conditions"
import { comparisonsOf, RULE_OP_LIST } from "@kira/board/RuleTests"
import type { RuleComparison, RuleTest } from "@kira/board/RuleTests"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { choicesOf, picker } from "./AutomationConditions.ts"
import type { Fill } from "./AutomationFormMore.ts"
import type { Said } from "./AutomationPills.ts"
import { editedRule } from "./RuleTestForm.ts"
import type { RuleEdit } from "./RuleTestForm.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { field as kit, Input, Select } from "./ui/uicontext/components/FormControls.ts"
import { Menu } from "./ui/uicontext/components/Menu.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// An If rule's comparison in its step's settings: "Only continue if", each comparison a line (a value
// of the run, how it is compared, with what), and whether every one must hold or any. It reads a test
// and says each change as the test it makes; the page that holds the step places it and keeps it.

const styles = stylex.create({
	list: { margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: space.sm },
	line: {
		listStyle: "none",
		display: "flex",
		flexWrap: "wrap",
		alignItems: "center",
		gap: space.xs,
	},
	value: { flexGrow: 2, flexBasis: "10rem", inlineSize: "auto", minInlineSize: "8rem" },
	picked: { display: "inline-flex", alignItems: "center", gap: space.xs, fontSize: font.sm },
	words: { overflow: "hidden", textOverflow: "ellipsis", fontWeight: 500 },
	how: { flexGrow: 0, inlineSize: "auto" },
	to: { flexGrow: 1, flexBasis: "6rem", inlineSize: "auto", minInlineSize: "5rem" },
	note: { margin: 0, fontSize: font.sm, color: color.muted },
})

interface RuleTestOptions<M> {
	readonly test: RuleTest
	/** the step it is on, by its name in words */
	readonly of: string
	/** what can fill a value in: what started the run, or what a step before gave */
	readonly fills: ReadonlyArray<Fill>
	/** a value picked from the run, in words; nothing for any other, which is shown as typed */
	readonly said: Said
	/** a change, as the test it makes */
	readonly changed: (test: RuleTest) => M
}

export const RuleTestFields = <M>(h: Html.H<M>, options: RuleTestOptions<M>): View.Content<M> => {
	const { test } = options
	const comparisons = comparisonsOf(test)
	const edit = (change: RuleEdit) => options.changed(editedRule(test, change))
	/** What was picked, by its name with a way to take it out; or a field to type a value in. */
	const valueOf = (value: string, at: number): View.Content<M> => {
		const picked = options.said(value)
		return picked === undefined
			? Input(h, { size: "sm", style: styles.value })
					.attrs({
						"aria-label": `Value of comparison ${at + 1}`,
						placeholder: "Pick a value with +",
						spellcheck: "false",
						autocapitalize: "off",
					})
					.value(value)
					.on("input", ({ value: typed }) => edit({ _tag: "Valued", at, value: typed }))
			: h.span.attrs(sx(styles.value, styles.picked)).children(
					h.span.attrs(sx(styles.words)).children(picked),
					Button(h, { size: "sm", emphasis: "ghost", iconOnly: true })
						.attrs({ "aria-label": `Take out ${picked}`, title: `Take out ${picked}` })
						.on("click", edit({ _tag: "Valued", at, value: "" }))
						.children(h.span.attrs({ "aria-hidden": "true" }).children("×")),
				)
	}
	/** What it compares with: picked where the field has only so many values, or typed. */
	const againstOf = (comparison: RuleComparison, at: number): View.Content<M> => {
		const label = `What comparison ${at + 1} compares with`
		const to = String(comparison.to ?? "")
		const words = options.fills.find((each) => each.text === comparison.value)?.choices
		const from =
			words !== undefined && (comparison.op === "is" || comparison.op === "isNot")
				? choicesOf({ _tag: "Choice", words }, {}, [to])
				: undefined
		return from === undefined
			? Input(h, { size: "sm", style: styles.to })
					.attrs({ "aria-label": label, spellcheck: "false" })
					.value(to)
					.on("input", ({ value }) => edit({ _tag: "Against", at, to: value }))
			: picker(h, label, [["", from.empty], ...from.choices], to, (value) =>
					edit({ _tag: "Against", at, to: value }),
				)
	}
	return h.div
		.attrs({ role: "group", "aria-label": `${options.of}'s comparison`, ...sx(kit.label) })
		.children(
			h.span.children("Only continue if"),
			h.ul.attrs(sx(styles.list)).children(
				comparisons.map((comparison, at) =>
					h.li
						.key(String(at))
						.attrs(sx(styles.line))
						.children(
							valueOf(comparison.value, at),
							options.fills.length > 0 &&
								Menu(h, {
									key: `fill-comparison-${at}`,
									props: {
										label: `Take comparison ${at + 1}'s value from the run`,
										title: `Take comparison ${at + 1}'s value from the run`,
										iconOnly: true,
										icon: "+",
										emphasis: "ghost",
										size: "sm",
										entries: options.fills.map((each) => ({
											_tag: "Item" as const,
											value: each.text,
											label: each.words,
										})),
									},
									onEmit: only({
										RequestedPick: ({ value }) => edit({ _tag: "Filled", at, text: value }),
									}),
								}),
							Select(h, { style: styles.how })
								.attrs({ "aria-label": `How comparison ${at + 1} compares` })
								.on("change", ({ value }) => edit({ _tag: "Compared", at, op: value }))
								.children(
									RULE_OP_LIST.map((op) =>
										h.option
											.key(op)
											.attrs({ value: op, selected: op === comparison.op ? "" : undefined })
											.children(OPERATOR_WORDS[op]),
									),
								),
							comparison.op !== "isNotEmpty" && againstOf(comparison, at),
							Button(h, { size: "sm", emphasis: "ghost", iconOnly: true })
								.attrs({
									"aria-label": `Remove comparison ${at + 1}`,
									title: `Remove comparison ${at + 1}`,
								})
								.on("click", edit({ _tag: "Removed", at }))
								.children(FrameIcon(h, "trash")),
						),
				),
			),
			h.div.children(
				Button(h, { size: "sm", emphasis: "ghost" })
					.on("click", edit({ _tag: "Added" }))
					.children("+ And another"),
			),
			comparisons.length > 1 &&
				Select(h, { style: styles.how })
					.attrs({ "aria-label": "Which of the comparisons must hold" })
					.on("change", ({ value }) =>
						edit({ _tag: "Grouped", group: value === "any" ? "any" : "all" }),
					)
					.children(
						h.option
							.key("all")
							.attrs({ value: "all", selected: "all" in test ? "" : undefined })
							.children("All of them"),
						h.option
							.key("any")
							.attrs({ value: "any", selected: "any" in test ? "" : undefined })
							.children("Any one of them"),
					),
		)
}
