import * as stylex from "@stylexjs/stylex"
import { badgeStyle } from "./ui/uicontext/components/Badge.ts"
import type { Style } from "./ui/uicontext/components/Sx.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"
import { touchArea } from "./ui/uicontext/components/touch.stylex.ts"

// What a session's or a chat's header says of it (its project, where it works, who runs it, how
// it stands) in one look: the kit's quiet badge, an icon then the words, linked or not.

const styles = stylex.create({
	// a fact that goes somewhere: no underline, and the kit's ring for the keyboard
	link: {
		textDecoration: "none",
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	// a finger gets 44px around a fact that goes somewhere (the kit's touch area, as a round button has
	// it). The chip clips its words, so it lets its reach out and its words clip themselves (`factWords`)
	reach: {
		position: "relative",
		overflow: "visible",
		"::after": {
			content: touchArea.content,
			position: "absolute",
			insetInline: touchArea.reach,
			insetBlock: touchArea.reach,
		},
	},
	words: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
})

/** A fact's words, clipping themselves: the words of a fact that is a `factLink`. */
export const factWords: Style = styles.words

/** The styles of one fact in a header; `extra` after the badge's own, a long one's room say. */
export const factLook = (...extra: ReadonlyArray<Style>): ReadonlyArray<Style> =>
	badgeStyle({ tone: "neutral", emphasis: "outline", style: [styles.link, ...extra] })

/**
 * A fact that goes somewhere, as a link or a button: `factLook`, and a 44px tap on a touch screen.
 * Its words are in a `factWords` span, which clips them: the chip itself must not.
 */
export const factLink = (...extra: ReadonlyArray<Style>): ReadonlyArray<Style> =>
	factLook(styles.reach, ...extra)
