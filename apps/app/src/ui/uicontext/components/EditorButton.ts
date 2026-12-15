import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { plainText } from "./Blocks.ts"
import type { Block } from "./Blocks.ts"
import { Button } from "./Button.ts"
import { Dialog, DialogBody } from "./Dialog.ts"
import { fieldTargets, settable, targetKey } from "./domain/Automation.ts"
import type { FieldSet } from "./domain/Automation.ts"
import { stepFields } from "./domain/BlockButton.ts"
import type { ButtonStep, ButtonTarget } from "./domain/BlockButton.ts"
import { Input, Select, Textarea } from "./FormControls.ts"
import { labels } from "./Locale.ts"
import { editorLabels } from "./locale/en/editor.ts"
import { sx } from "./Sx.ts"
import { color, corner, font, space, stroke, weight } from "./tokens.stylex.ts"

const { t } = labels(editorLabels)

// A button block's step editor: its label, then its steps in order. A step puts blocks under the
// button (written as Markdown), adds a row to one of the page's databases with fields set, or, on a
// database's row, sets the row's own fields. Every
// change goes back to the editor as the button's new label or steps.

const styles = stylex.create({
	body: {
		display: "flex",
		flexDirection: "column",
		gap: space.md,
		minInlineSize: { default: 0, "@media (min-width: 480px)": 400 },
	},
	label: {
		display: "flex",
		flexDirection: "column",
		gap: space.xxs,
		fontSize: font.sm,
		fontWeight: weight.medium,
		color: color.fg,
	},
	steps: {
		display: "flex",
		flexDirection: "column",
		gap: space.sm,
		margin: 0,
		padding: 0,
		listStyle: "none",
	},
	step: {
		display: "flex",
		flexDirection: "column",
		gap: space.xs,
		padding: space.sm,
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: corner.card,
	},
	head: {
		display: "flex",
		alignItems: "center",
		justifyContent: "space-between",
		gap: space.sm,
		fontSize: font.sm,
		fontWeight: weight.medium,
		color: color.fg,
	},
	set: {
		display: "grid",
		gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr) auto",
		alignItems: "center",
		gap: space.xs,
	},
	empty: { margin: 0, fontSize: font.sm, color: color.muted },
	add: { display: "flex", flexWrap: "wrap", gap: space.xs },
	markdown: { fontFamily: "inherit", minBlockSize: 72 },
})

export interface ButtonEditorOptions<M> {
	readonly block: Block | undefined
	readonly targets: ReadonlyArray<ButtonTarget>
	/** the database the page is a row of: offers "Edit this page" */
	readonly row?: ButtonTarget | undefined
	readonly onClose: M
	readonly onLabel: (label: string) => M
	readonly onSteps: (steps: ReadonlyArray<ButtonStep>) => M
}

/** The first field of `target` a step can still set, and what it's set to first. */
const nextSet = (
	fields: ReadonlyArray<ButtonTarget["fields"][number]>,
	sets: ReadonlyArray<FieldSet>,
): FieldSet | undefined => {
	const field = fields.find((f) => settable(f) && !sets.some((s) => s.key === f.key))
	const first = fieldTargets(field)[0]
	return field === undefined || first === undefined ? undefined : { key: field.key, to: first.to }
}

/** The step editor, open while `block` is the button being edited. */
export const ButtonEditor = <M>(h: Html.H<M>, options: ButtonEditorOptions<M>) => {
	const block = options.block
	const steps = block?.button?.steps ?? []
	const put = (index: number, step: ButtonStep | null) =>
		options.onSteps(
			step === null
				? steps.filter((_, i) => i !== index)
				: steps.map((s, i) => (i === index ? step : s)),
		)
	const select = (
		label: string,
		value: string,
		choices: ReadonlyArray<{ readonly value: string; readonly label: string }>,
		picked: (value: string) => M,
	) =>
		Select(h, { size: "sm" })
			.attrs({ "aria-label": label })
			.value(value)
			.on("change", ({ value }) => picked(value))
			.children(
				choices.map((c) => h.option.key(c.value).attrs({ value: c.value }).children(c.label)),
			)
	const remove = (label: string, message: M) =>
		Button(h, { size: "sm", emphasis: "ghost", iconOnly: true })
			.attrs({ "aria-label": label, title: label })
			.on("click", message)
			.children("✕")

	const stepView = (step: ButtonStep, index: number) => {
		if (step.kind === "insert") {
			return h.li
				.key(`s${index}`)
				.attrs({ "data-step": "insert", ...sx(styles.step) })
				.children(
					h.div
						.attrs(sx(styles.head))
						.children(
							t(h, "editor.buttonInsert"),
							remove(t(h, "editor.removeStep"), put(index, null)),
						),
					Textarea(h, { size: "sm", style: styles.markdown })
						.attrs({
							"aria-label": t(h, "editor.buttonInsertHint"),
							placeholder: "- [ ] …",
							spellcheck: "false",
						})
						.value(step.markdown)
						.on("input", ({ value }) => put(index, { ...step, markdown: value })),
				)
		}
		const fields = stepFields(step, options.targets, options.row)
		const more = nextSet(fields, step.set)
		return h.li
			.key(`s${index}`)
			.attrs({ "data-step": step.kind, ...sx(styles.step) })
			.children(
				h.div
					.attrs(sx(styles.head))
					.children(
						step.kind === "add" ? t(h, "editor.buttonAddRow") : t(h, "editor.buttonEditPage"),
						remove(t(h, "editor.removeStep"), put(index, null)),
					),
				step.kind === "add" &&
					select(
						t(h, "editor.buttonDatabase"),
						step.collection,
						options.targets.map((x) => ({ value: x.id, label: x.title })),
						(value) => put(index, { kind: "add", collection: value, set: [] }),
					),
				...step.set.map((set, i) => {
					const field = fields.find((f) => f.key === set.key)
					const choices = fieldTargets(field)
					const edit = (next: FieldSet | null) =>
						put(index, {
							...step,
							set:
								next === null
									? step.set.filter((_, j) => j !== i)
									: step.set.map((s, j) => (j === i ? next : s)),
						})
					return h.div
						.key(`f${i}`)
						.attrs(sx(styles.set))
						.children(
							select(
								t(h, "editor.buttonField"),
								set.key,
								fields.map((f) => ({ value: f.key, label: f.label })),
								(value) => {
									const first = fieldTargets(fields.find((f) => f.key === value))[0]
									return edit(first === undefined ? null : { key: value, to: first.to })
								},
							),
							select(t(h, "editor.buttonValue"), targetKey(field, set.to), choices, (value) => {
								const picked = choices.find((c) => c.value === value)
								return edit(picked === undefined ? set : { key: set.key, to: picked.to })
							}),
							remove(t(h, "editor.removeField"), edit(null)),
						)
				}),
				more !== undefined &&
					h.div.attrs(sx(styles.add)).children(
						Button(h, { size: "sm", emphasis: "ghost" })
							.on("click", put(index, { ...step, set: [...step.set, more] }))
							.children(`+ ${t(h, "editor.buttonSetField")}`),
					),
			)
	}

	const first = options.targets[0]
	return Dialog(h, {
		key: "button-editor",
		open: block !== undefined,
		onOpenChange: (open) => (open ? undefined : options.onClose),
		title: t(h, "editor.editButton"),
		children: DialogBody(
			h,
			h.div.attrs(sx(styles.body)).children(
				h.label.attrs(sx(styles.label)).children(
					t(h, "editor.buttonLabel"),
					Input(h, { size: "sm" })
						.attrs({ placeholder: t(h, "editor.block.button") })
						.value(block === undefined ? "" : plainText(block.content))
						.on("input", ({ value }) => options.onLabel(value)),
				),
				steps.length === 0
					? h.p.attrs(sx(styles.empty)).children(t(h, "editor.buttonNoSteps"))
					: h.ol.attrs(sx(styles.steps)).children(steps.map(stepView)),
				h.div.attrs(sx(styles.add)).children(
					Button(h, { size: "sm" })
						.on("click", options.onSteps([...steps, { kind: "insert", markdown: "" }]))
						.children(`+ ${t(h, "editor.buttonInsert")}`),
					first !== undefined &&
						Button(h, { size: "sm" })
							.on(
								"click",
								options.onSteps([...steps, { kind: "add", collection: first.id, set: [] }]),
							)
							.children(`+ ${t(h, "editor.buttonAddRow")}`),
					options.row !== undefined &&
						Button(h, { size: "sm" })
							.on("click", options.onSteps([...steps, { kind: "edit", set: [] }]))
							.children(`+ ${t(h, "editor.buttonEditPage")}`),
				),
			),
		),
		footer: [
			Button(h, { tone: "primary" }).on("click", options.onClose).children(t(h, "editor.done")),
		],
	})
}
