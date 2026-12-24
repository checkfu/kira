import * as stylex from "@stylexjs/stylex"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import type { Fill, Form, FormBranch, FormEdit, FormStep, Within } from "./AutomationForm.ts"
import { nameWords } from "./AutomationForm.ts"
import { BRANCHES_MOST } from "@kira/board/AutomationParallel"
import { afterPath, branchesHeld, endsAt } from "./AutomationFormPaths.ts"
import type { Ends } from "./AutomationFormPaths.ts"
import { saidBy } from "./AutomationPillField.ts"
import { spokenOf } from "./AutomationPills.ts"
import type { Said } from "./AutomationPills.ts"
import { testWords } from "@kira/board/RuleTests"
import { AT_ONCE, FAILED, FOR_EACH, OTHERWISE } from "./AutomationTree.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { RuleTestFields } from "./RuleTestFields.ts"
import { BLANK_RULE, unwrittenTest } from "./RuleTestForm.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { Input, Select } from "./ui/uicontext/components/FormControls.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, corner, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// The paths a step holds, drawn side by side under it: each a column with its words at the head,
// what it does after, and the steps it holds, drawn by the caller as it draws the path.

const styles = stylex.create({
	/**
	 * the paths of one step, as many side by side as fit and the rest under them. SEEN: an approval
	 * inside a decision's path had its No cut off at the edge, behind a scroll nothing showed
	 */
	paths: {
		display: "flex",
		alignItems: "flex-start",
		gap: space.md,
		alignSelf: "stretch",
		margin: 0,
		padding: 0,
		flexWrap: "wrap",
		listStyle: "none",
	},
	path: {
		flex: "1 1 18rem",
		minInlineSize: "min(16rem, 100%)",
		boxSizing: "border-box",
		display: "flex",
		flexDirection: "column",
		gap: space.sm,
		padding: space.sm,
		borderRadius: corner.card,
		borderWidth: 1,
		borderStyle: "dashed",
		borderColor: color.lineStrong,
		listStyle: "none",
	},
	head: { display: "flex", alignItems: "center", gap: space.xs },
	words: { flexGrow: 1, minInlineSize: 0, inlineSize: "auto" },
	fixed: { flexGrow: 1, margin: 0, fontSize: font.sm, fontWeight: 500, color: color.fg },
	after: {
		display: "flex",
		alignItems: "center",
		gap: space.xs,
		fontSize: font.sm,
		color: color.muted,
	},
	said: { margin: 0 },
	add: { alignSelf: "center" },
})

/** What a path that stops does, by what it is inside of. */
const ENDS = {
	run: "ends the run",
	item: "ends this item",
	branch: "ends this branch",
} as const satisfies Record<Ends, string>

/** What a path is called when it has no words of its own to type. */
const FIXED = new Set([AT_ONCE, FAILED, FOR_EACH, OTHERWISE, "Yes", "No"])

/** Whether a path's words are typed by the person: an if's rules, and a decide's answers. */
const typed = (step: FormStep, at: number, held: ReadonlyArray<FormBranch>): boolean =>
	step.kind === "decide" || step.kind === "filter" || (step.kind === "if" && at < held.length - 1)

/** What a path reads as, as the words over it. */
const wordsOf = (
	step: FormStep,
	branch: FormBranch,
	at: number,
	held: ReadonlyArray<FormBranch>,
	said: Said,
) =>
	// a comparison is said by what it picks, once it is whole: never {{…}}, nor half a sentence
	branch.test !== undefined && unwrittenTest(branch.test) === null
		? spokenOf(testWords(branch.test), said)
		: (branch.test === undefined && branch.label !== "") || !typed(step, at, held)
			? branch.label
			: step.kind === "if"
				? `Rule ${at + 1}`
				: step.kind === "filter"
					? "Goes on when…"
					: `Answer ${at + 1}`

/** Whether a path may be taken away, in the form's own terms: an if keeps its otherwise. */
const removable = (step: FormStep, at: number, held: ReadonlyArray<FormBranch>): boolean => {
	switch (step.kind) {
		case "if":
			return held.length > 2 && at < held.length - 1
		case "decide":
			return held.length > 2
		case "parallel":
			return held.length > 2
		case "tool":
		case "web":
		case "code":
		case "act":
			return true
		default:
			return false
	}
}

/** What a step may be given as another path, in words for its button; none when it takes no more. */
const addWords = (step: FormStep, held: ReadonlyArray<FormBranch>): string | null => {
	switch (step.kind) {
		case "if":
			return "Add a rule"
		case "decide":
			return "Add an answer"
		case "parallel":
			return held.length < BRANCHES_MOST ? "Add a branch" : null
		case "tool":
		case "web":
		case "code":
		case "act":
			return held.length === 0 ? "Add what it does if it fails" : null
		default:
			return null
	}
}

interface BranchColumnsOptions<M> {
	/** what a comparison's value can be filled in from: what started the run, or a step before */
	readonly fills: ReadonlyArray<Fill>
	readonly form: Form
	readonly step: FormStep
	readonly edit: (edit: FormEdit) => M
	/** the steps one of the paths holds, drawn as the path is */
	readonly list: (within: Within) => View.Content<M>
}

/** The paths a step holds, side by side; nothing for a step that holds none or can hold one. */
export const BranchColumns = <M>(
	h: Html.H<M>,
	options_: BranchColumnsOptions<M>,
): View.Children<M, never> => {
	const { step } = options_
	const held = branchesHeld(options_.form, step.id)
	const name = nameWords(step.id)
	const said = saidBy(options_.form)
	const stops = endsAt(options_.form, step.id)
	const ends = ENDS[stops]
	// a loop runs one step for each item, with no path of its own
	const add = stops === "item" ? null : addWords(step, held)
	return [
		held.length > 0 &&
			h.ul.attrs({ "aria-label": `${name}'s paths`, ...sx(styles.paths) }).children(
				held.map((branch, at) =>
					h.li
						.key(`path-${step.id}-${at}`)
						.attrs({
							"aria-label": `${name}: ${wordsOf(step, branch, at, held, said)}`,
							...sx(styles.path),
						})
						.children(
							h.div.attrs(sx(styles.head)).children(
								typed(step, at, held) && branch.test === undefined
									? Input(h, { size: "sm", style: styles.words })
											.attrs({
												"aria-label": `${name}, path ${at + 1}: ${step.kind === "if" || step.kind === "filter" ? "when" : "the answer"}`,
												placeholder:
													step.kind === "if" || step.kind === "filter" ? "When…" : "The answer",
											})
											.value(branch.label)
											.on("input", ({ value }) =>
												options_.edit({
													_tag: "SetBranch",
													owner: step.id,
													branch: at,
													label: value,
												}),
											)
									: h.p
											.attrs(sx(styles.fixed))
											.children(
												FIXED.has(branch.label)
													? branch.label
													: wordsOf(step, branch, at, held, said),
											),
								removable(step, at, held) &&
									Button(h, { size: "sm", emphasis: "ghost", iconOnly: true })
										.attrs({
											"aria-label": `Remove ${wordsOf(step, branch, at, held, said)} from ${name}`,
											title: "Remove this path",
										})
										.on(
											"click",
											options_.edit({ _tag: "RemoveBranch", owner: step.id, branch: at }),
										)
										.children(FrameIcon(h, "trash")),
							),
							(step.kind === "if" || step.kind === "filter") &&
								typed(step, at, held) &&
								(branch.test === undefined
									? Button(h, { size: "sm", emphasis: "ghost" })
											.on(
												"click",
												options_.edit({
													_tag: "SetBranchTest",
													owner: step.id,
													branch: at,
													test: BLANK_RULE,
												}),
											)
											.children("Compare values instead")
									: [
											RuleTestFields(h, {
												test: branch.test,
												of: `${name}, path ${at + 1}`,
												fills: options_.fills,
												said,
												changed: (test) =>
													options_.edit({
														_tag: "SetBranchTest",
														owner: step.id,
														branch: at,
														test,
													}),
											}),
											Button(h, { size: "sm", emphasis: "ghost" })
												.on(
													"click",
													options_.edit({
														_tag: "SetBranchTest",
														owner: step.id,
														branch: at,
														test: null,
													}),
												)
												.children("Say it in words instead"),
										]),
							options_.list({ owner: step.id, branch: at }),
							step.kind !== "loop" &&
								step.kind !== "filter" &&
								step.kind !== "parallel" &&
								// with no step to go on to there is nothing to choose: it says what happens
								(afterPath(options_.form, branch) === "nothing to choose"
									? h.p.attrs(sx(styles.after, styles.said)).children(`Then ${ends}`)
									: h.label.attrs(sx(styles.after)).children(
											"Then",
											Select(h, { size: "sm", style: styles.words })
												.attrs({
													"aria-label": `What happens after ${wordsOf(step, branch, at, held, said)} in ${name}`,
												})
												.on("change", ({ value }) =>
													options_.edit({
														_tag: "SetBranchRejoins",
														owner: step.id,
														branch: at,
														rejoins: value === "on",
													}),
												)
												.children([
													h.option
														.key("on")
														.attrs({
															value: "on",
															selected:
																afterPath(options_.form, branch) === "goes on" ? "" : undefined,
														})
														.children("goes on after this step"),
													h.option
														.key("end")
														.attrs({
															value: "end",
															selected:
																afterPath(options_.form, branch) === "ends" ? "" : undefined,
														})
														.children(ends),
												]),
										)),
						),
				),
			),
		add !== null &&
			// its place is its box's: a class of its own would take the button's look away
			h.div.attrs(sx(styles.add)).children(
				Button(h, { size: "sm", emphasis: "outline" })
					.on("click", options_.edit({ _tag: "AddBranch", owner: step.id }))
					.children(add),
			),
	]
}
