import { stepsInOrder } from "@kira/board/AutomationOrder"
import type { Definition } from "@kira/board/Automations"
import * as stylex from "@stylexjs/stylex"
import type { Html } from "effect/ui/html"
import { stepCalled } from "./AutomationSteps.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font } from "./ui/uicontext/components/tokens.stylex.ts"

// A run's steps for someone other than the person it runs as: what each step took in and gave back
// can be what that person's connections gave back, so only they read it (the board refuses the
// trace to anyone else). Here, each step by its title, as its version has them, and one dim line
// saying who reads the rest.

const styles = stylex.create({
	root: {
		gridColumn: "1 / -1",
		display: "flex",
		flexDirection: "column",
		gap: 6,
		paddingBlock: 6,
		minWidth: 0,
	},
	steps: { margin: 0, paddingInlineStart: 18, fontSize: font.base, color: color.fg },
	muted: { margin: 0, fontSize: font.base, color: color.muted },
})

/** The words for whoever is not the person a run acts as. */
export const unreadWords = (name: string): string =>
	`Only ${name} can read what this run's steps took in and gave back.`

const firstUpper = (words: string): string => words.charAt(0).toUpperCase() + words.slice(1)

/** A run's steps by title alone, for anyone but the person it runs as. */
export const RunStepsUnread = <M>(h: Html.H<M>, definition: Definition, runsAs: string) =>
	h.div
		.attrs({ role: "region", "aria-label": "Steps", ...sx(styles.root) })
		.children(
			h.ol
				.attrs({ "aria-label": "Steps run", ...sx(styles.steps) })
				.children(
					stepsInOrder(definition).map((placed) =>
						h.li.key(placed.name).children(firstUpper(stepCalled(definition, placed.name))),
					),
				),
			h.p.attrs(sx(styles.muted)).children(unreadWords(runsAs)),
		)
