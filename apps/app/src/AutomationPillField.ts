import { actionGives } from "./AutomationSample.ts"
import * as stylex from "@stylexjs/stylex"
import { Component } from "effect/ui"
import type { View } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import type { Form, FormEdit } from "./AutomationForm.ts"
import { allSteps } from "./AutomationFormPaths.ts"
import { caretKey, caretOf, nameWords, recordOf } from "./AutomationForm.ts"
import {
	locate,
	offsetOf,
	pressed,
	runsOf,
	tokenWords,
	valueOf,
	without,
} from "./AutomationPills.ts"
import type { Said } from "./AutomationPills.ts"
import { ShowText } from "./ui/uicontext/components/ShowText.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import {
	color,
	corner,
	density,
	font,
	leading,
	motion,
	space,
	stroke,
	weight,
} from "./ui/uicontext/components/tokens.stylex.ts"

// A step's text with its {{…}} drawn as chips while it is edited: text runs and chips flow like one
// field. What is kept is the same {{…}} text; a chip is one stop for the arrow keys and Backspace.

const coarse = "@media (pointer: coarse)"

const styles = stylex.create({
	editor: {
		boxSizing: "border-box",
		display: "flex",
		flexWrap: "wrap",
		alignItems: "center",
		gap: space.xxs,
		minHeight: { default: 32, [coarse]: 44 },
		paddingBlock: space.xs,
		paddingInline: space.md,
		borderRadius: corner.control,
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: { default: color.controlLine, ":has(:focus-visible)": color.focusRing },
		backgroundColor: color.panel,
		cursor: "text",
		outline: {
			default: "none",
			":has(:focus-visible)": `${stroke.focus} solid ${color.focusRing}`,
		},
		outlineOffset: 0,
	},
	long: { minHeight: 76, alignItems: "flex-start", alignContent: "flex-start" },
	run: {
		boxSizing: "border-box",
		minWidth: 6,
		maxWidth: "100%",
		height: "auto",
		minHeight: 22,
		padding: 0,
		borderWidth: 0,
		backgroundColor: "transparent",
		color: color.fg,
		fontFamily: "inherit",
		fontSize: font.base,
		lineHeight: leading.body,
		resize: "none",
		overflow: "hidden",
		fieldSizing: "content",
		outline: "none",
		"::placeholder": { color: color.faint },
	},
	last: { flexGrow: 1, minWidth: 48 },
	chip: {
		display: "inline-flex",
		alignItems: "center",
		gap: space.xs,
		maxWidth: "100%",
		minWidth: 0,
		height: density.chip,
		paddingInlineStart: space.sm,
		paddingInlineEnd: 0,
		borderRadius: corner.tag,
		backgroundColor: `color-mix(in srgb, ${color.accent} 10%, ${color.panel})`,
		fontSize: font.sm,
		color: color.fg,
		whiteSpace: "nowrap",
	},
	words: { overflow: "hidden", textOverflow: "ellipsis", fontWeight: weight.medium },
	remove: {
		display: "inline-flex",
		alignItems: "center",
		justifyContent: "center",
		width: density.chip,
		height: density.chip,
		padding: 0,
		borderWidth: 0,
		backgroundColor: { default: "transparent", ":hover": color.hover },
		color: color.muted,
		fontSize: font.sm,
		cursor: "pointer",
		borderRadius: corner.tag,
		transitionProperty: "background-color",
		transitionDuration: motion.fast,
	},
})

/** One text run of a field: its field's key, then the run's place. */
const RunRef = /* @__PURE__ */ Html.ref("Automation.pillRun", "textarea")

const silent = () => Component.noop

/** The tokens a draft knows: what started the run, and what any of its steps gave back, by name. */
export const saidBy = (form: Form): Said => {
	const steps = allSteps(form)
	// a part an action is known to give back is said by its name, not by where it is in the answer
	const parts = new Map<string, string>(
		steps.flatMap((step) =>
			step.kind === "act"
				? [...(actionGives(step.command) ?? [])].map(
						([path, label]) =>
							[`{{nodes.${step.id}.${path}}}`, `${nameWords(step.id)} · ${label}`] as const,
					)
				: [],
		),
	)
	return (token) =>
		parts.get(token) ??
		tokenWords(
			token,
			(id) => (steps.some((step) => step.id === id) ? nameWords(id) : undefined),
			recordOf(form.trigger),
		)
}

interface PillFieldOptions<M> {
	/** the field's key, from `caretKey` */
	readonly key: string
	/** what the first run is labelled by */
	readonly id: string
	/** what each run says it is to a screen reader */
	readonly label: string
	readonly value: string
	readonly said: Said
	/** more than one line; a line has no way to start another */
	readonly long: boolean
	readonly placeholder?: string | undefined
	readonly described?: string | undefined
	/** the text as it is now, with where the caret goes when a key or a chip moved it */
	readonly set: (value: string, caret?: number) => M
	/** the caret moved, as a place in the whole text */
	readonly moved: (at: number) => M
	/** the caret steps into another run of the field */
	readonly stepped: (run: number, at: number) => M
}

/** The field: text runs, and a chip for each token the draft knows between them. */
export const PillField = <M>(h: Html.H<M>, options: PillFieldOptions<M>): View.Content<M> => {
	const runs = runsOf(options.value, options.said)
	const count = runs.texts.length
	return h.div
		.key(`pills-${options.key}`)
		.attrs({ role: "group", ...sx(styles.editor, options.long && styles.long) })
		.children(
			...runs.texts.flatMap((text, run) => {
				const last = run === count - 1
				const pill = runs.pills.at(run)
				return [
					h.textarea
						.key(`run-${run}`)
						.ref(RunRef.at(`${options.key}:${run}`))
						.attrs({
							...(run === 0 ? { id: options.id } : {}),
							rows: "1",
							placeholder: count === 1 ? options.placeholder : undefined,
							spellcheck: options.long ? "true" : "false",
							"aria-label": count === 1 ? options.label : `${options.label}, part ${run + 1}`,
							"aria-describedby": options.described,
							...sx(styles.run, last && styles.last),
						})
						.value(text)
						.onMount(ShowText({ value: text }))
						.on("input", ({ value, selectionStart }) => {
							const joined = valueOf({
								texts: runs.texts.map((each, at) =>
									at === run ? (options.long ? value : value.replaceAll("\n", " ")) : each,
								),
								pills: runs.pills,
							})
							return options.set(
								joined,
								options.long ? undefined : offsetOf(runs, run) + (selectionStart ?? value.length),
							)
						})
						.on("selectionchange", ({ selectionStart }) =>
							options.moved(offsetOf(runs, run) + (selectionStart ?? text.length)),
						)
						.on(
							"keydown",
							({ key, selectionStart, selectionEnd, composing }) => {
								if (
									composing ||
									selectionStart === null ||
									selectionStart !== (selectionEnd ?? selectionStart)
								) {
									return undefined
								}
								const did = pressed(runs, run, key, selectionStart)
								return did === undefined
									? undefined
									: did._tag === "Edited"
										? options.set(did.value, did.caret)
										: options.stepped(did.run, did.at)
							},
							{ preventDefault: true },
						),
					pill !== undefined &&
						h.span
							.key(`chip-${run}`)
							.attrs({ title: pill, ...sx(styles.chip) })
							.children(
								h.span.attrs(sx(styles.words)).children(options.said(pill) ?? pill),
								h.button
									.attrs({
										type: "button",
										"aria-label": `Take out ${options.said(pill) ?? pill}`,
										...sx(styles.remove),
									})
									.on("click", () => {
										const did = without(runs, run)
										return did?._tag === "Edited" ? options.set(did.value, did.caret) : undefined
									})
									.children(h.span.attrs({ "aria-hidden": "true" }).children("×")),
							),
				]
			}),
		)
}

/** An edit that only moves the caret: it changes nothing in the draft. */
export const onlyMovesCaret = (edit: FormEdit): boolean =>
	edit._tag === "MovedCaret" || edit._tag === "SteppedCaret"

const place = (key: string, run: number, at: number) => {
	const ref = RunRef.at(`${key}:${run}`)
	return [HtmlCommand.focus(ref, silent), HtmlCommand.select(ref, silent, { start: at })] as const
}

/**
 * The commands a page runs after an edit that moved the caret: the run that holds it takes focus, and
 * the caret goes where the edit put it.
 */
export const pillFocus = (form: Form, edit: FormEdit) => {
	const said = saidBy(form)
	const moved = caretOf(form, edit)
	if (edit._tag === "SteppedCaret") {
		return place(edit.field, edit.run, edit.at)
	}
	if (moved === undefined || (edit._tag !== "SetStep" && edit._tag !== "SetActField")) {
		return []
	}
	const where = locate(runsOf(edit.value, said), moved.caret)
	return place(caretKey(moved.step, moved.field), where.run, where.at)
}
