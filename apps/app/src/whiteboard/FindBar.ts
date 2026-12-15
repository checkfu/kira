import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Input } from "../ui/uicontext/components/FormControls.ts"
import type { KeymapEntry } from "../ui/uicontext/components/RecordKeys.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, font, space } from "../ui/uicontext/components/tokens.stylex.ts"
import { ToolButton } from "../ui/uicontext/components/whiteboard/Toolbar.ts"
import { chrome } from "../ui/uicontext/components/whiteboard/chrome.ts"
import { BoardMessage } from "./BoardMessages.ts"
import type { Finding } from "./Finding.ts"

// The find field over a board, at its top right: what is typed, which match is shown of how many,
// and a step either way. Enter goes on, Shift+Enter goes back, Escape closes it.

/** The key that finds words on the board, as the keys sheet lists it. */
export const FIND_KEY: KeymapEntry = { keys: ["mod+f"], does: "Find words on the board" }

/** The field, to put the caret in. */
export const FindField = Html.ref("WhiteboardBoard.find", "input")

const NARROW = "@media (max-width: 639px)"

const styles = stylex.create({
	bar: {
		position: "absolute",
		// under the tools, which reach the corner on a board that isn't wide
		insetBlockStart: 68,
		insetInlineEnd: 12,
		width: "min(22rem, calc(100% - 24px))",
		zIndex: { default: "auto", [NARROW]: 1 },
	},
	field: { flexGrow: 1, minWidth: 0, borderColor: "transparent", boxShadow: "none" },
	count: {
		flexShrink: 0,
		paddingInline: space.sm,
		color: color.muted,
		fontSize: font.sm,
		fontVariantNumeric: "tabular-nums",
		whiteSpace: "nowrap",
	},
})

/** "2 of 5", or that there is none; nothing before a word is typed. */
export const countOf = (finding: Finding, matches: number) =>
	finding.words.trim() === ""
		? ""
		: matches === 0
			? "No matches"
			: `${Math.min(finding.at, matches - 1) + 1} of ${matches}`

export const FindBar = (
	h: Html.H<typeof BoardMessage.Type>,
	{ finding, matches }: { readonly finding: Finding; readonly matches: number },
) =>
	h.div
		.key("find")
		.attrs({ role: "search", "aria-label": "This board", ...sx(chrome.island, styles.bar) })
		.children(
			Input(h, { size: "sm", style: styles.field })
				.ref(FindField)
				.attrs({
					type: "text",
					"aria-label": "Find on this board",
					placeholder: "Find on this board",
					autocomplete: "off",
					spellcheck: "false",
				})
				.value(finding.words)
				.on("input", ({ value }) => BoardMessage.TypedFind({ words: value }))
				.on(
					"keydown",
					({ key, shift, composing }) =>
						composing
							? undefined
							: key === "Enter"
								? BoardMessage.SteppedFind({ by: shift ? -1 : 1 })
								: key === "Escape"
									? BoardMessage.ClosedFind()
									: undefined,
					{ preventDefault: true },
				),
			h.span.attrs({ role: "status", ...sx(styles.count) }).children(countOf(finding, matches)),
			ToolButton(h, {
				key: "find-before",
				label: "Previous match",
				icon: "arrowUp",
				keys: [],
				message: BoardMessage.SteppedFind({ by: -1 }),
			}),
			ToolButton(h, {
				key: "find-next",
				label: "Next match",
				icon: "arrowDown",
				keys: [],
				message: BoardMessage.SteppedFind({ by: 1 }),
			}),
			ToolButton(h, {
				key: "find-close",
				label: "Close find",
				icon: "close",
				keys: [],
				message: BoardMessage.ClosedFind(),
			}),
		)
