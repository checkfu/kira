import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import type { Turn } from "./CodeRun.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font } from "./ui/uicontext/components/tokens.stylex.ts"

// What a turn says of the agent service and not of its work, in one quiet line: a Code session and
// a bot's conversation say it alike.

/** Said while a turn works and none of its commands is here: the service writes them when it pauses or ends. */
export const COMMANDS_LATER = "Commands show here when it pauses or finishes."

/**
 * Whether a turn's commands are still to come. No release of the service says whether it writes
 * them as they happen: where one does, the first to come takes the line away.
 */
export const hidesCommands = (turn: Pick<Turn, "state" | "items">, last: boolean): boolean =>
	last && turn.state === "running" && !turn.items.some((item) => item._tag === "Tools")

const appear = stylex.keyframes({ from: { opacity: 0 }, to: { opacity: 1 } })

const styles = stylex.create({
	note: { margin: 0, color: color.muted, fontSize: font.xs },
	// a short answer is over before it is read: the line comes to a turn that takes a while
	later: {
		animationName: appear,
		animationDuration: "1ms",
		animationDelay: "4s",
		animationFillMode: "backwards",
	},
})

/** The line over a turn's footer, where it has one. */
export const turnNote = <M>(h: Html.H<M>, turn: Turn, last: boolean) =>
	turn.capped !== undefined
		? h.p.key("capped").attrs(sx(styles.note)).children(turn.capped)
		: hidesCommands(turn, last) &&
			h.p.key("commands-later").attrs(sx(styles.note, styles.later)).children(COMMANDS_LATER)
