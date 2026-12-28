import * as stylex from "@stylexjs/stylex"
import { takesValue, WAS } from "@kira/board/Conditions"
import {
	fieldAsked,
	FIELDS,
	namedWords,
	operatorsFor,
	operatorWords,
	subjectWords,
} from "@kira/board/FieldWords"
import type { Holds } from "@kira/board/FieldWords"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { pickedIn, waitsFor } from "./AutomationConditionForm.ts"
import type { FormCondition, FormEdit, FormTrigger } from "./AutomationForm.ts"
import { nameIn } from "./AutomationNames.ts"
import { columnsIn } from "./AutomationRowPick.ts"
import type { Names } from "./AutomationNames.ts"
import { dayToIso } from "./Dates.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { DateField } from "./ui/uicontext/components/DateField.ts"
import { Input, Select } from "./ui/uicontext/components/FormControls.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// What a start asks of its record, a line for each: the field by its name, how it compares, and its
// value picked the way that field is picked everywhere. The form keeps the column and the id.

const styles = stylex.create({
	conditions: { margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: space.xs },
	condition: { listStyle: "none", display: "flex", flexWrap: "wrap", gap: space.sm },
	grow: { flexGrow: 1, flexBasis: "10rem", inlineSize: "auto", minInlineSize: "8rem" },
	fit: { inlineSize: "auto", maxInlineSize: "100%" },
	// under the line it is about, the whole width
	waits: { margin: 0, flexBasis: "100%", fontSize: font.sm, color: color.muted },
})

type Choice = readonly [value: string, words: string]

export const picker = <M>(
	h: Html.H<M>,
	label: string,
	choices: ReadonlyArray<Choice>,
	picked: string,
	change: (value: string) => M,
): View.Content<M> =>
	Select(h, { style: styles.fit })
		.attrs({ "aria-label": label })
		.on("change", ({ value }) => change(value))
		.children(
			choices.map(([value, words]) =>
				h.option
					.key(value)
					.attrs({ value, selected: value === picked ? "" : undefined })
					.children(words),
			),
		)

const KIND_OF = {
	person: "a person",
	bot: "a bot",
	actor: "who",
	project: "a project",
	label: "a label",
	channel: "a channel",
	table: "a table",
	issue: "an issue",
	doc: "a doc",
	automation: "an automation",
	place: "a place",
	cycle: "a cycle",
} as const

/** What a value is picked from by name, and how none picked reads; undefined for one that is typed. */
export const choicesOf = (
	holds: Holds,
	names: Names,
	picked: ReadonlyArray<string>,
): { readonly empty: string; readonly choices: ReadonlyArray<Choice> } | undefined => {
	switch (holds._tag) {
		case "Choice":
			return {
				empty: "Pick one",
				choices: [
					...Object.entries(holds.words),
					// one saved that no word names: kept, and said as it is written, until another is picked
					...picked.flatMap((each): ReadonlyArray<Choice> =>
						each === "" || each in holds.words ? [] : [[each, each]],
					),
				],
			}
		case "Labels":
		case "Mentions":
		case "Named": {
			const of = holds._tag === "Labels" ? "label" : holds._tag === "Mentions" ? "actor" : holds.of
			const known = names[of] ?? []
			return {
				empty: (holds._tag === "Named" ? holds.none : null) ?? `Pick ${KIND_OF[of]}`,
				choices: [
					...known.flatMap((each): ReadonlyArray<Choice> =>
						each.stands || picked.includes(each.id) ? [[each.id, each.name]] : [],
					),
					// one not read yet, or gone: the draft keeps it until another is picked
					...picked.flatMap((id): ReadonlyArray<Choice> =>
						id === "" || known.some((each) => each.id === id)
							? []
							: [[id, namedWords(of, id, nameIn(names))]],
					),
				],
			}
		}
		default:
			return undefined
	}
}

const valuePart = <M>(
	h: Html.H<M>,
	holds: Holds,
	condition: FormCondition,
	called: string,
	names: Names,
	set: (value: string | null) => M,
): View.Input<M, never> => {
	if (!takesValue(condition.op)) {
		// "is empty" compares with nothing: no value to pick
		return false
	}
	const label = `${holds._tag === "Labels" ? "Label" : "Value"} for ${called}`
	const text = condition.value === null ? "" : String(condition.value)
	if (condition.op === "in") {
		const picked = pickedIn(condition.value)
		const from = choicesOf(holds, names, picked)
		if (from === undefined) {
			return Input(h, { style: styles.grow })
				.attrs({ "aria-label": label, placeholder: "one, two, three" })
				.value(text)
				.on("input", ({ value }) => set(value))
		}
		// each one picked, then a place for one more; one put back to nothing is taken out
		return [...picked, ""].map((value, each) =>
			picker(
				h,
				each === 0 ? label : `${label}, choice ${each + 1}`,
				[
					["", each === 0 ? "Pick one" : value === "" ? "or…" : "Take out"],
					...from.choices.filter(([one]) => one === value || !picked.includes(one)),
				],
				value,
				(next) => set([...picked.slice(0, each), next, ...picked.slice(each + 1)].join(", ")),
			),
		)
	}
	const from = choicesOf(holds, names, [text])
	if (from !== undefined) {
		return picker(h, label, [["", from.empty], ...from.choices], text, set)
	}
	if (holds._tag === "Flag") {
		const flags: ReadonlyArray<Choice> = [
			["yes", "yes"],
			["no", "no"],
		]
		return picker(
			h,
			label,
			flags,
			condition.value === false || condition.value === 0 ? "no" : "yes",
			set,
		)
	}
	if (holds._tag === "Day" || holds._tag === "Moment") {
		const { value } = condition
		const iso =
			typeof value !== "number"
				? ""
				: holds._tag === "Day"
					? (dayToIso(value) ?? "")
					: new Date(value).toISOString().slice(0, 10)
		return DateField(h, {
			key: label,
			props: { label, hideLabel: true, reportIncomplete: true, value: iso === "" ? null : iso },
			onEmit: {
				Committed: ({ value: day, incomplete }) => set(incomplete === true ? null : (day ?? "")),
				RequestedOpen: () => undefined,
			},
		})
	}
	return Input(h, { style: styles.grow })
		.attrs({
			...(holds._tag === "Number" ? { type: "number" } : {}),
			"aria-label": label,
			placeholder: "empty",
		})
		.value(text)
		.on("input", ({ value }) => set(value))
}

/** Which list an edit is of: the conditions that all hold, or the "Any of these" group. */
interface ConditionGroup {
	readonly group?: "any"
}

/**
 * What a condition may ask about a change besides the record as it stands: what its field was
 * before, and who changed it. A start that is no change of a record (a date, a rule's own
 * conditions) has neither, and a group of "any of these" never asks what was before.
 */
const askedOfChange = (
	trigger: Partial<Pick<FormTrigger, "kind" | "when" | "whenField">>,
	any: boolean,
): ReadonlyArray<string> =>
	trigger.kind !== "event"
		? []
		: [
				...(!any && trigger.when === "changed" && (trigger.whenField ?? "") !== ""
					? [`${WAS}${trigger.whenField}`]
					: []),
				"by",
				"by_kind",
			]

/** A list of what a start asks, each line taken out by its own button. */
export const ConditionsPart = <M>(
	h: Html.H<M>,
	trigger: Pick<FormTrigger, "on" | "conditions"> &
		Partial<Pick<FormTrigger, "kind" | "when" | "whenField" | "table">>,
	conditions: ReadonlyArray<FormCondition>,
	group: ConditionGroup,
	names: Names,
	edit: (edit: FormEdit) => M,
	/** the ones said in another place, so not drawn here */
	said: ReadonlyArray<FormCondition> = [],
	/** fields a new line is not offered: ones that never vary where this is asked. A saved one stays. */
	leaving: ReadonlyArray<string> = [],
): View.Content<M> => {
	const columns = columnsIn(trigger, names)
	const kindOf = (field: string) =>
		columns.find((each) => each.field === field.replace(/^was\./u, ""))?.kind
	const any = group.group === "any"
	const offered = [
		// a row's table is picked in its own picker, never on a line
		...[...columns, ...FIELDS[trigger.on]].flatMap((each) =>
			each.offered &&
			each.field !== "table_id" &&
			// a workspace that plans in no cycles isn't asked about them
			(each.field !== "cycle" || (names.cycle ?? []).length > 0) &&
			!leaving.includes(each.field)
				? [each.field]
				: [],
		),
		...askedOfChange(trigger, any),
	]
	const called = any ? "any-of condition" : "condition"
	// numbered as they are seen; an edit is to the one's place in the whole list
	const drawn = conditions.flatMap((condition, index) =>
		said.includes(condition) ? [] : [{ condition, index }],
	)
	return h.ul
		.attrs({ "aria-label": any ? "Any of these" : "Only if", ...sx(styles.conditions) })
		.children(
			drawn.map(({ condition, index }, at) => {
				const { holds } = fieldAsked(trigger.on, condition.field, columns).words
				const operators = operatorsFor(holds)
				const waits = waitsFor(trigger.on, condition, columns)
				const set = (field: "field" | "op" | "value") => (value: string | null) =>
					edit({
						_tag: "SetCondition",
						...group,
						index,
						field,
						value,
						column: kindOf(field === "field" && value !== null ? value : condition.field),
					})
				return h.li
					.key(String(index))
					.attrs(sx(styles.condition))
					.children(
						picker(
							h,
							`Field for ${called} ${at + 1}`,
							[
								...(offered.includes(condition.field)
									? []
									: [
											[
												condition.field,
												condition.field === ""
													? "Pick a field"
													: subjectWords(trigger.on, condition.field, columns),
											] as const,
										]),
								...offered.map(
									(field) =>
										[
											field,
											// beside "the one who changed it", which picks who: a person, a bot or kira
											field === "by_kind"
												? "what changed it"
												: subjectWords(trigger.on, field, columns),
										] as const,
								),
							],
							condition.field,
							set("field"),
						),
						// one already saved that the field wouldn't be offered stays, so the line says what it is
						picker(
							h,
							`How ${called} ${at + 1} compares`,
							(operators.includes(condition.op) ? operators : [...operators, condition.op]).map(
								(op) => [op, operatorWords(holds, op)] as const,
							),
							condition.op,
							set("op"),
						),
						valuePart(h, holds, condition, `${called} ${at + 1}`, names, set("value")),
						Button(h, { size: "sm", emphasis: "ghost", iconOnly: true })
							.attrs({
								"aria-label": `Remove ${called} ${at + 1}`,
								title: `Remove ${called} ${at + 1}`,
							})
							.on("click", edit({ _tag: "RemoveCondition", ...group, index }))
							.children(FrameIcon(h, "trash")),
						waits !== undefined &&
							h.p
								.attrs(sx(styles.waits))
								.children(
									`${waits.charAt(0).toUpperCase()}${waits.slice(1)}, or it can't be turned on.`,
								),
					)
			}),
		)
}
