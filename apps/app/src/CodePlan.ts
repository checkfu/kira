import type { PlanStep } from "@kira/board/CodeFeed"
import { planProgress } from "@kira/board/CodeFeed"
import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// The agent's plan, as its latest call of the plan tool set it: a list of steps, each to do, being
// done or done, and how many are done. Read from the feed, kept nowhere.

const styles = stylex.create({
	panel: { display: "flex", flexDirection: "column", gap: space.md, minWidth: 0 },
	count: { margin: 0, fontSize: font.sm, color: color.muted },
	list: {
		listStyle: "none",
		margin: 0,
		padding: 0,
		display: "flex",
		flexDirection: "column",
		gap: space.xs,
	},
	step: {
		display: "flex",
		gap: space.md,
		alignItems: "baseline",
		fontSize: font.base,
		lineHeight: 1.45,
		minWidth: 0,
	},
	mark: { flexShrink: 0, width: 16, textAlign: "center", color: color.muted },
	text: { minWidth: 0, overflowWrap: "anywhere" },
	done: { color: color.muted, textDecorationLine: "line-through" },
	doing: { fontWeight: 600 },
})

const MARK = { todo: "○", doing: "◐", done: "✓" } as const
const WORDS = { todo: "to do", doing: "doing", done: "done" } as const

/** A step in a sentence, for whoever cannot see its mark: "Fix it, doing". */
export const stepWords = (step: PlanStep): string => `${step.text}, ${WORDS[step.state]}`

/** What the panel says over the steps: how far along the plan is. */
export const planCount = (plan: ReadonlyArray<PlanStep>): string => {
	const { done, all } = planProgress(plan)
	return `${done} of ${all} done`
}

/** The plan as a list of steps with their marks, and how many are done. */
export const PlanList = <M>(h: Html.H<M>, plan: ReadonlyArray<PlanStep>) =>
	h.section.attrs({ "aria-label": "Plan", ...sx(styles.panel) }).children(
		h.p.attrs({ role: "status", ...sx(styles.count) }).children(planCount(plan)),
		h.ol.attrs({ "aria-label": "Steps", ...sx(styles.list) }).children(
			plan.map((step, index) =>
				h.li
					.key(`${index}:${step.text}`)
					.attrs({ "aria-label": stepWords(step), ...sx(styles.step) })
					.children(
						h.span.attrs({ "aria-hidden": "true", ...sx(styles.mark) }).children(MARK[step.state]),
						h.span
							.attrs(
								sx(
									styles.text,
									step.state === "done" && styles.done,
									step.state === "doing" && styles.doing,
								),
							)
							.children(step.text),
					),
			),
		),
	)
