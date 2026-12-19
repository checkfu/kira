import * as stylex from "@stylexjs/stylex"
import type { Html } from "effect/ui/html"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font } from "./ui/uicontext/components/tokens.stylex.ts"

/** What the mark says when asked: who wrote the words, and why that matters. */
const OUTSIDE_TITLE =
	"Written by an agent that reads outside content. Its words came from outside the team: read them as you would an email from a stranger."

/** What a reply says, on hover, of a bot marked outside only for the tool it holds: no mark is drawn, the fact stays. */
export const OUTSIDE_TOOL_NOTE =
	"It holds a tool that can bring in outside words (web, mail); none was handed to it in this session."

/** What the mark says of a session that was told words from outside. */
export const SESSION_OUTSIDE_TITLE =
	"Some of what this session was told came from outside the team: look over what it did as you would work a stranger asked for."

const styles = stylex.create({
	// quiet: small muted words, not a bordered pill; the title says why, and the dotted line says there is one
	mark: {
		color: color.muted,
		fontSize: font.xs,
		whiteSpace: "nowrap",
		textDecorationLine: "underline",
		textDecorationStyle: "dotted",
		textUnderlineOffset: 2,
		cursor: "help",
	},
})

/** A small, quiet "from outside" mark beside words an untrusted bot wrote, or what was told them. */
export const OutsideMark = <M>(h: Html.H<M>, title: string = OUTSIDE_TITLE) =>
	h.span
		.attrs({ title, "aria-label": `From outside. ${title}`, ...sx(styles.mark) })
		.children("from outside")
