import * as stylex from "@stylexjs/stylex"
import type { Html } from "effect/ui/html"
import { Button } from "./ui/uicontext/components/Button.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// A reply the model did not give, as its turn says it: in plain words and what to do, the service's
// own words folded behind a line for whoever reports it, and, where the message may go again, a
// button that sends it once more. A bot's chat and a Code session say it alike.

/** What a turn says of a failure: the words for a person, and the service's own. */
export interface Failure {
	readonly said: string
	readonly raw: string
}

const styles = stylex.create({
	failed: { display: "flex", flexDirection: "column", gap: space.xs, minWidth: 0 },
	details: { fontSize: font.sm, color: color.muted },
	summary: { inlineSize: "fit-content", cursor: "pointer" },
	raw: {
		margin: 0,
		marginBlockStart: space.xs,
		whiteSpace: "pre-wrap",
		overflowWrap: "anywhere",
		fontFamily: "inherit",
	},
})

/** The failure's words, with a Try again button when `again` is given: the message it answers goes once more. */
export const FailedReply = <M>(h: Html.H<M>, failure: Failure, again?: M) =>
	h.div.attrs(sx(styles.failed)).children(
		InlineNotice(h, {
			tone: "danger",
			text: failure.said,
			...(again === undefined
				? {}
				: {
						action: Button(h, { size: "sm" }).on("click", again).children("Try again"),
					}),
		}),
		failure.raw.trim() !== "" &&
			h.details
				.attrs(sx(styles.details))
				.children(
					h.summary.attrs(sx(styles.summary)).children("Details"),
					h.pre.attrs(sx(styles.raw)).children(failure.raw),
				),
	)
