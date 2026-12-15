import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Checkbox } from "./Checkbox.ts"
import { type Style, sx, liveRegion } from "./Sx.ts"
import { color, density, font, leading, space, stroke, weight } from "./tokens.stylex.ts"
import { labels, localeSource } from "./Locale.ts"
import { checkboxGroupLabels } from "./locale/en/checkboxGroup.ts"

const { t } = labels(checkboxGroupLabels)

// CheckboxGroup: several choices under one question, any number of them on: which emails to get,
// which regions a webhook fires for, which fields an export includes. A legend asks the question,
// each choice can say more in a line under it, and an "All" checkbox at the top ticks or clears
// them together and shows a dash while some are on.
//
//   CheckboxGroup(h, { id: "digest", legend: "Email me about", options, value: model.topics,
//     onChange: (topics) => Msg.ChangedTopics({ topics }), all: "Everything" })
//
// It's a fieldset, so a screen reader names each checkbox with the question. `min` and `max` show an
// error once the choice breaks them, with the words on the group; the caller decides when to check.

export interface CheckboxChoice {
	readonly value: string
	readonly label: string
	/** a line under the label: what turning it on does */
	readonly description?: string | undefined
	readonly disabled?: boolean | undefined
}

const styles = stylex.create({
	fieldset: {
		display: "grid",
		gap: space.sm,
		minInlineSize: 0,
		margin: 0,
		padding: 0,
		borderWidth: 0,
	},
	legend: {
		padding: 0,
		marginBlockEnd: space.xs,
		fontSize: font.sm,
		fontWeight: weight.semibold,
		color: color.fg,
	},
	description: { margin: 0, marginBlockEnd: space.xs, fontSize: font.sm, color: color.muted },
	list: { display: "grid", gap: space.xxs, margin: 0, padding: 0, listStyle: "none" },
	columns: {
		gridTemplateColumns: {
			default: "minmax(0, 1fr)",
			"@container (min-width: 480px)": "repeat(2, minmax(0, 1fr))",
		},
		columnGap: space.xl,
	},
	container: { containerType: "inline-size" },
	allRow: {
		paddingBlockEnd: space.xs,
		marginBlockEnd: space.xs,
		borderBlockEndWidth: stroke.hairline,
		borderBlockEndStyle: "solid",
		borderBlockEndColor: color.line,
	},
	row: {
		display: "grid",
		gridTemplateColumns: "auto minmax(0, 1fr)",
		columnGap: space.md,
		alignItems: "start",
		minBlockSize: {
			default: `calc(${density.row} - 8px)`,
			"@media (pointer: coarse)": density.row,
		},
		paddingBlock: space.xs,
		cursor: "pointer",
		userSelect: "none",
	},
	rowDisabled: { cursor: "not-allowed", color: color.muted },
	// the box sits on the first line of the label
	box: { marginBlockStart: space.xxs },
	text: { display: "grid", gap: space.xxs, minInlineSize: 0 },
	label: {
		fontSize: font.base,
		lineHeight: leading.label,
		color: { default: color.fg, ":is([data-disabled] *)": color.muted },
	},
	allLabel: { fontWeight: weight.medium },
	hint: { fontSize: font.sm, lineHeight: leading.label, color: color.muted },
	error: { margin: 0, fontSize: font.sm, color: color.danger },
	count: { fontWeight: weight.regular, color: color.muted, fontVariantNumeric: "tabular-nums" },
})

export interface CheckboxGroupOptions<M> {
	/** A prefix for the ids of the group's parts; unique on the page. */
	readonly id: string
	/** The question: "Email me about". */
	readonly legend: string
	readonly description?: string | undefined
	readonly options: ReadonlyArray<CheckboxChoice>
	/** The values on. The caller keeps them. */
	readonly value: ReadonlyArray<string>
	readonly onChange: (value: ReadonlyArray<string>) => M
	/** A checkbox at the top that ticks or clears every choice: "All regions". */
	readonly all?: string | undefined
	/** At least this many; the error shows when fewer are on and `showErrors` is set. */
	readonly min?: number | undefined
	/** At most this many: once reached, the others can't be turned on. */
	readonly max?: number | undefined
	/** Shows the `min` error; set it once someone has tried to go on. */
	readonly showErrors?: boolean | undefined
	/** Two columns once the group is 480px wide, for a long list of short labels. */
	readonly columns?: boolean | undefined
	/** Submits each value on under this name. */
	readonly name?: string | undefined
	readonly disabled?: boolean | undefined
	readonly style?: Style | undefined
}

/** The values on after turning `value` on or off, in the options' order. */
export const toggledChoice = (
	options: ReadonlyArray<CheckboxChoice>,
	value: ReadonlyArray<string>,
	choice: string,
	on: boolean,
) => options.map((o) => o.value).filter((v) => (v === choice ? on : value.includes(v)))

/** What the All checkbox turns on: every enabled choice, keeping disabled ones as they are; or none. */
export const toggledAll = (
	options: ReadonlyArray<CheckboxChoice>,
	value: ReadonlyArray<string>,
	on: boolean,
) => options.filter((o) => (o.disabled === true ? value.includes(o.value) : on)).map((o) => o.value)

/** Several choices under one question, any number of them on. */
export const CheckboxGroup = <M>(h: Html.H<M>, options: CheckboxGroupOptions<M>) => {
	const { id, value } = options
	const enabled = options.options.filter((o) => o.disabled !== true && options.disabled !== true)
	const onCount = options.options.filter((o) => value.includes(o.value)).length
	const allOn = enabled.length > 0 && enabled.every((o) => value.includes(o.value))
	const atMax = options.max !== undefined && onCount >= options.max
	const error =
		options.showErrors === true && options.min !== undefined && onCount < options.min
			? `Choose at least ${options.min}.`
			: undefined
	const describedBy =
		[
			options.description === undefined ? undefined : `${id}-description`,
			error === undefined ? undefined : `${id}-error`,
		]
			.filter(Boolean)
			.join(" ") || undefined
	const row = (
		key: string,
		checked: boolean,
		indeterminate: boolean,
		disabled: boolean,
		label: string,
		description: string | undefined,
		onToggle: (on: boolean) => M,
		isAll: boolean,
		choice?: string,
	) =>
		h.li
			.key(key)
			.attrs(isAll ? sx(styles.allRow) : {})
			.children(
				h.label
					.attrs({
						"data-disabled": disabled ? "" : undefined,
						...sx(styles.row, disabled && styles.rowDisabled),
					})
					.children(
						h.span.attrs(sx(styles.box)).children(
							Checkbox(h, {
								key,
								checked,
								indeterminate,
								disabled,
								...(choice === undefined || options.name === undefined
									? {}
									: { name: options.name, value: choice }),
								field: {
									id: `${id}-${key}`,
									"aria-describedby": description === undefined ? undefined : `${id}-${key}-hint`,
									"aria-invalid": error === undefined ? undefined : "true",
								},
								onToggle,
							}),
						),
						h.span
							.attrs(sx(styles.text))
							.children(
								h.span
									.attrs(sx(styles.label, isAll && styles.allLabel))
									.children(
										label,
										isAll
											? h.span
													.attrs(sx(styles.count))
													.children(
														t(h, "checkboxGroup.oncountOfLength", {
															onCount,
															length: options.options.length,
														}),
													)
											: null,
									),
								description === undefined
									? null
									: h.span
											.attrs({ id: `${id}-${key}-hint`, ...sx(styles.hint) })
											.children(description),
							),
					),
			)
	return h.fieldset
		.attrs({
			id,
			"aria-describedby": describedBy,
			disabled: options.disabled === true ? "" : undefined,
			...sx(styles.fieldset, styles.container, options.style),
		})
		.children(
			h.legend.attrs(sx(styles.legend)).children(options.legend),
			options.description === undefined
				? null
				: h.p
						.attrs({ id: `${id}-description`, ...sx(styles.description) })
						.children(options.description),
			options.all === undefined
				? null
				: h.ul
						.attrs(sx(styles.list))
						.children(
							row(
								"all",
								allOn,
								!allOn && onCount > 0,
								enabled.length === 0,
								options.all,
								undefined,
								(on) => options.onChange(toggledAll(options.options, value, on && !allOn)),
								true,
							),
						),
			h.ul.attrs(sx(styles.list, options.columns && styles.columns)).children(
				options.options.map((o) => {
					const checked = value.includes(o.value)
					const disabled = options.disabled === true || o.disabled === true || (atMax && !checked)
					return row(
						o.value,
						checked,
						false,
						disabled,
						o.label,
						o.description,
						(on) => options.onChange(toggledChoice(options.options, value, o.value, on)),
						false,
						o.value,
					)
				}),
			),
			error === undefined
				? null
				: h.p.attrs({ id: `${id}-error`, role: "alert", ...sx(styles.error) }).children(error),
			h.p
				.attrs({ "aria-live": "polite", ...sx(liveRegion.quiet, styles.hint) })
				.children(
					!(options.max === undefined)
						? atMax
							? t(h, "checkboxGroup.thatSMaxThe", { max: options.max })
							: t(h, "checkboxGroup.upToMax", { max: options.max })
						: null,
				),
		)
}
