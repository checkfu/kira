import * as stylex from "@stylexjs/stylex"
import type { Html } from "effect/ui/html"
import { Button } from "../ui/uicontext/components/Button.ts"
import { InlineDiff } from "../ui/uicontext/components/Diff.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { font } from "../ui/uicontext/components/tokens.stylex.ts"

// Apart from the other parts, which the first load has: this one brings the diff.

const styles = stylex.create({
	changed: { display: "flex", flexDirection: "column", gap: 8, fontSize: font.sm },
})

interface ChangedUnderOptions<M> {
	/** what the writer began from, and what it says now */
	readonly was: string
	readonly now: string
	readonly onKeep: M
}

/**
 * Over a form whose record changed while it was being written: what it says now, and a press that
 * takes the new words as read. A save is refused until then, since it would write over them unseen.
 */
export const ChangedUnder = <M>(h: Html.H<M>, { was, now, onKeep }: ChangedUnderOptions<M>) =>
	h.div.attrs({ role: "group", "aria-label": "What it says now", ...sx(styles.changed) }).children(
		InlineNotice(h, {
			tone: "warning",
			text: "This changed while you were writing. To write over it, press Keep mine, then save.",
		}),
		InlineDiff(h, { before: was, after: now }),
		h.div.children(
			Button(h, { size: "sm" }).attrs({ type: "button" }).on("click", onKeep).children("Keep mine"),
		),
	)
