import { CARRIED_ON_WORDS, isCarryOn } from "@kira/board/CarryOn"
import { runCardOf } from "@kira/board/ConversationRuns"
import { attachedLine } from "@kira/board/Attached"
import type { AttachedName } from "@kira/board/Attached"
import type { KiraNote } from "@kira/board/SentWith"
import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// What opens a turn: its person's words, or a message kira wrote by itself. kira's is a quiet line,
// as a step of the agent's is, with the words it sent folded under it: a bot's chat, a Code session
// and the file made of a conversation all read it here.

/** The line for what kira told an agent as its session began, under what it was asked. */
export const ABOUT_LINE = "What kira told it first"

/** Who a turn's message is from. */
type TurnOpening =
	| { readonly _tag: "Person"; readonly words: string }
	/** `words`: what the agent was sent, to open; "" where the line says all of it */
	| { readonly _tag: "kira"; readonly line: string; readonly words: string }

/**
 * A turn's opening, by the note its message carried. One sent before messages carried a note is
 * known only where it always was: a turn carried on, and a task's or a watch's run.
 */
export const openedBy = (turn: {
	readonly prompt: string
	readonly kira?: KiraNote | null | undefined
}): TurnOpening => {
	if (turn.kira !== undefined && turn.kira !== null) {
		return { _tag: "kira", line: turn.kira.line, words: turn.prompt.trim() }
	}
	if (isCarryOn({ text: turn.prompt })) {
		return { _tag: "kira", line: CARRIED_ON_WORDS, words: "" }
	}
	const run = runCardOf(turn.prompt)
	return run === undefined
		? { _tag: "Person", words: turn.prompt }
		: { _tag: "kira", line: `${run.what}: ${run.title}, ${run.at}`, words: run.rest }
}

/** A turn's name for a screen reader: the line it opens with. */
export const openedLabel = (opening: TurnOpening): string =>
	`Turn: ${opening._tag === "kira" ? opening.line : (opening.words.split("\n")[0] ?? "")}`

const styles = stylex.create({
	line: {
		alignSelf: "flex-start",
		maxInlineSize: "100%",
		minInlineSize: 0,
		margin: 0,
		fontSize: font.sm,
		color: color.muted,
		overflowWrap: "anywhere",
	},
	summary: {
		inlineSize: "fit-content",
		cursor: "pointer",
		color: { default: color.muted, ":hover": color.fg },
	},
	words: {
		margin: 0,
		marginBlockStart: space.xs,
		paddingInlineStart: space.lg,
		whiteSpace: "pre-wrap",
		overflowWrap: "anywhere",
		color: color.fg,
	},
})

/** kira's line, with what it sent under it. */
export const KiraLine = <M>(h: Html.H<M>, { line, words }: { line: string; words: string }) =>
	words === ""
		? h.div.attrs(sx(styles.line)).children(line)
		: h.details
				.attrs(sx(styles.line))
				.children(
					h.summary.attrs(sx(styles.summary)).children(line),
					h.p.attrs(sx(styles.words)).children(words),
				)

/** What kira read for a message that named it, under the message: "Attached KIR-834 from kira", the titles under it. */
export const AttachedLine = <M>(h: Html.H<M>, attached: ReadonlyArray<AttachedName>) =>
	KiraLine(h, {
		line: attachedLine(attached.map(({ name }) => name)),
		words: attached.map(({ name, title }) => `${name}: ${title}`).join("\n"),
	})

/** How many of a person's earlier messages Up walks through. */
const EARLIER_MOST = 50

/** What a person sent in these turns, the newest first and each once: what Up in the message box puts back. */
export const earlierWords = (
	turns: ReadonlyArray<Parameters<typeof openedBy>[0]>,
): ReadonlyArray<string> =>
	[
		...new Set(
			turns.toReversed().flatMap((turn) => {
				const opened = openedBy(turn)
				const words = opened._tag === "Person" ? opened.words.trim() : ""
				return words === "" ? [] : [words]
			}),
		),
	].slice(0, EARLIER_MOST)
