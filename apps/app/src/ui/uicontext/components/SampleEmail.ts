import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Button } from "./Button.ts"
import { Input, Textarea } from "./FormControls.ts"
import { labels } from "./Locale.ts"
import { sampleEmailLabels } from "./locale/en/sampleEmail.ts"
import {
	labelledOf,
	SampleEmailEvents,
	SampleEmailLogic,
	SampleEmailMessage,
	SampleEmailProps,
	selectedOf,
	textOf,
} from "./SampleEmail.core.ts"
import { sx } from "./Sx.ts"
import {
	color,
	corner,
	density,
	family,
	font,
	leading,
	motion,
	space,
	stroke,
	weight,
} from "./tokens.stylex.ts"

// Sample Email: an email to mark values in, so a parser pulls the same fields out of every email
// like it. Select a value in the subject or the body, name it, and Mark; a selection on a labelled
// line ("Invoice number: NW-4471") names itself, and each labelled value marks at one click.
//
//   SampleEmail(h, { key: sample.id, props: { from, subject, body, marked },
//     onEmit: only({ RequestedMark: ({ label, value }) => Msg.Marked({ label, value }) }) })

export { SampleEmailEvents, SampleEmailProps }

const { t } = labels(sampleEmailLabels)

const styles = stylex.create({
	root: {
		display: "grid",
		gap: space.sm,
		minWidth: 0,
		padding: space.md,
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: corner.card,
		backgroundColor: color.raised,
	},
	head: {
		display: "flex",
		alignItems: "baseline",
		justifyContent: "space-between",
		gap: space.sm,
		flexWrap: "wrap",
		minWidth: 0,
	},
	title: { margin: 0, fontSize: font.sm, fontWeight: weight.semibold, color: color.fg },
	from: { margin: 0, minWidth: 0, fontSize: font.xs, color: color.muted, overflowWrap: "anywhere" },
	part: { display: "grid", gap: space.xxs, minWidth: 0 },
	partLabel: { fontSize: font.xs, color: color.muted },
	text: {
		fontFamily: family.mono,
		fontSize: { default: font.xs, "@media (pointer: coarse)": "1rem" },
		lineHeight: leading.body,
		backgroundColor: color.panel,
		cursor: "text",
	},
	body: { resize: "vertical", minBlockSize: "6rem", paddingBlock: space.sm },
	list: {
		display: "flex",
		flexWrap: "wrap",
		gap: space.xs,
		margin: 0,
		padding: 0,
		listStyle: "none",
	},
	chip: {
		display: "inline-flex",
		alignItems: "center",
		gap: space.xs,
		maxInlineSize: "100%",
		minBlockSize: {
			default: `calc(${density.control} - 4px)`,
			"@media (pointer: coarse)": density.control,
		},
		paddingInline: space.sm,
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: color.lineStrong,
		borderRadius: corner.pill,
		backgroundColor: {
			default: color.panel,
			":hover:not(:disabled)": {
				default: null,
				"@media (hover: hover) and (pointer: fine)": color.hover,
			},
		},
		color: color.fg,
		font: "inherit",
		fontSize: font.xs,
		cursor: { default: "pointer", ":disabled": "default" },
		textAlign: "start",
		transitionProperty: "transform, background-color",
		transitionDuration: motion.fast,
		transitionTimingFunction: motion.easeOut,
		transform: { default: null, ":active:not(:disabled)": `scale(${motion.press})` },
	},
	chipMarked: { borderStyle: "dashed", color: color.muted },
	chipLabel: { color: color.muted, whiteSpace: "nowrap" },
	chipValue: {
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		fontFamily: family.mono,
	},
	markRow: { display: "flex", gap: space.sm, alignItems: "center", flexWrap: "wrap" },
	name: { flexGrow: 1, flexShrink: 1, flexBasis: "10rem", minWidth: 0 },
	status: {
		margin: 0,
		minBlockSize: "1lh",
		fontSize: font.xs,
		color: color.muted,
		overflowWrap: "anywhere",
	},
	problem: { color: color.danger },
	hint: { margin: 0, fontSize: font.xs, color: color.muted },
	sub: { margin: 0, fontSize: font.xs, fontWeight: weight.medium, color: color.muted },
})

export const SampleEmail = /* @__PURE__ */ Html.component(SampleEmailLogic).make({
	view: (h, model) => {
		const p = h.props
		const may = p.disabled !== true
		const id = h.id("sample-email")
		const labelled = labelledOf(p)
		const selected = selectedOf(p, model)
		const lines = textOf(p, "body").split("\n").length
		const problem =
			model.problem === null
				? ""
				: t(h, `sampleEmail.${model.problem.key}`, { name: model.problem.name })
		const showing =
			model.problem !== null || selected === ""
				? ""
				: t(h, "sampleEmail.selected", {
						value: `“${selected.length > 80 ? `${selected.slice(0, 80)}…` : selected}”`,
					})
		return h.section.attrs({ "aria-labelledby": `${id}-title`, ...sx(styles.root) }).children(
			h.div
				.attrs(sx(styles.head))
				.children(
					h.p.attrs({ id: `${id}-title`, ...sx(styles.title) }).children(t(h, "sampleEmail.title")),
					p.from !== "" &&
						h.p.attrs(sx(styles.from)).children(t(h, "sampleEmail.from", { from: p.from })),
				),
			h.label.attrs({ for: `${id}-subject`, ...sx(styles.part) }).children(
				h.span.attrs(sx(styles.partLabel)).children(t(h, "sampleEmail.subject")),
				Input(h, { size: "sm", style: styles.text })
					.attrs({ id: `${id}-subject`, readonly: "", spellcheck: "false" })
					.value(p.subject)
					.on("selectionchange", ({ selectionStart, selectionEnd }) =>
						SampleEmailMessage.Selected({
							part: "subject",
							start: selectionStart ?? 0,
							end: selectionEnd ?? 0,
						}),
					),
			),
			h.label.attrs({ for: `${id}-body`, ...sx(styles.part) }).children(
				h.span.attrs(sx(styles.partLabel)).children(t(h, "sampleEmail.body")),
				Textarea(h, { style: [styles.text, styles.body] })
					.attrs({
						id: `${id}-body`,
						readonly: "",
						spellcheck: "false",
						rows: String(Math.min(Math.max(lines, 3), 14)),
					})
					.value(p.body)
					.on("selectionchange", ({ selectionStart, selectionEnd }) =>
						SampleEmailMessage.Selected({
							part: "body",
							start: selectionStart ?? 0,
							end: selectionEnd ?? 0,
						}),
					),
			),
			may &&
				labelled.length > 0 &&
				h.p
					.attrs({ id: `${id}-labelled`, ...sx(styles.sub) })
					.children(t(h, "sampleEmail.labelled")),
			may &&
				labelled.length > 0 &&
				h.ul.attrs({ "aria-labelledby": `${id}-labelled`, ...sx(styles.list) }).children(
					...labelled.map((v) =>
						h.li.key(`${v.part}-${v.start}`).children(
							h.button
								.attrs({
									type: "button",
									"aria-label": v.marked
										? `${v.label}: ${v.value}, ${t(h, "sampleEmail.marked")}`
										: t(h, "sampleEmail.markLabelled", { label: v.label, value: v.value }),
									title: v.marked
										? undefined
										: t(h, "sampleEmail.markLabelled", { label: v.label, value: v.value }),
									...sx(styles.chip, v.marked && styles.chipMarked),
								})
								.disabled(v.marked)
								.on("click", SampleEmailMessage.ClickedLabelled({ part: v.part, start: v.start }))
								.children(
									h.span
										.attrs({ "aria-hidden": "true", ...sx(styles.chipLabel) })
										.children(v.marked ? `✓ ${v.label} ` : `+ ${v.label} `),
									h.span
										.attrs({ "aria-hidden": "true", ...sx(styles.chipValue) })
										.children(v.value),
								),
						),
					),
				),
			may &&
				h.form
					.attrs({ novalidate: "", "aria-label": t(h, "sampleEmail.mark"), ...sx(styles.markRow) })
					.on("submit", SampleEmailMessage.ClickedMark(), { preventDefault: true })
					.children(
						Input(h, {
							size: "sm",
							style: styles.name,
							invalid:
								model.problem?.key === "nameIt" ||
								model.problem?.key === "taken" ||
								model.problem?.key === "everyEmail",
						})
							.attrs({
								id: `${id}-name`,
								"aria-label": t(h, "sampleEmail.name"),
								placeholder: t(h, "sampleEmail.namePlaceholder"),
								autocomplete: "off",
								maxlength: "40",
								"aria-describedby": `${id}-status`,
							})
							.value(model.name)
							.on("input", ({ value }) => SampleEmailMessage.TypedName({ value })),
						Button(h, { size: "sm", tone: "primary", type: "submit" })
							.attrs({ "aria-disabled": selected === "" ? "true" : undefined })
							.children(t(h, "sampleEmail.mark")),
					),
			// the selection is said once, by the name field; a problem is announced
			may &&
				h.p
					.attrs({
						id: `${id}-status`,
						...sx(styles.status, model.problem !== null && styles.problem),
					})
					.children(h.span.attrs({ role: "status" }).children(problem), showing),
			may && h.p.attrs(sx(styles.hint)).children(t(h, "sampleEmail.hint")),
		)
	},
})
