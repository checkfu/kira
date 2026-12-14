import * as stylex from "@stylexjs/stylex"
import { badgeStyle } from "./ui/uicontext/components/Badge.ts"
import type { Style } from "./ui/uicontext/components/Sx.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"

// What a session's or a chat's header says of it (its project, where it works, who runs it, how
// it stands) in one look: the kit's quiet badge, an icon then the words, linked or not.

const styles = stylex.create({
	// a fact that goes somewhere: no underline, and the kit's ring for the keyboard
	link: {
		textDecoration: "none",
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
})

/** The styles of one fact in a header; `extra` after the badge's own, a long one's room say. */
export const factLook = (...extra: ReadonlyArray<Style>): ReadonlyArray<Style> =>
	badgeStyle({ tone: "neutral", emphasis: "outline", style: [styles.link, ...extra] })
