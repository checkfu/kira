import { searchFold } from "@kira/board/SearchTerms"
import * as stylex from "@stylexjs/stylex"
import type { Renderer } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Button } from "../ui/uicontext/components/Button.ts"
import { Input } from "../ui/uicontext/components/FormControls.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, font } from "../ui/uicontext/components/tokens.stylex.ts"
import { isTextBlock, offsetText } from "../ui/uicontext/components/Blocks.ts"
import type { Block } from "../ui/uicontext/components/Blocks.ts"

/** One place in a doc that holds the words asked: a stretch of a block's text, in the editor's offsets. */
interface FoundAt {
	readonly block: string
	readonly from: number
	readonly to: number
}

// Matches advance from left to right. One original code unit can span two in lowercase (İ → i̇).
const originalOffsets = (original: string, folded: string) => {
	if (original.length === folded.length) {
		return (at: number) => at
	}
	let start = 0
	let end = original.charAt(0).toLowerCase().length
	return (at: number) => {
		while (end <= at) {
			start += 1
			end += original.charAt(start).toLowerCase().length
		}
		return start
	}
}

/**
 * Each place the blocks hold `asked`, in the order of the page, whatever the case. The offsets are
 * the editor's own (a mention counts as one), so a stretch is where the caret would stand. The words
 * are read as written, not as a pattern, and one place never overlaps the next.
 */
export const findIn = (blocks: ReadonlyArray<Block>, asked: string): ReadonlyArray<FoundAt> => {
	if (asked === "") {
		return []
	}
	const words = searchFold(asked)
	return blocks.flatMap((block) => {
		if (!isTextBlock(block)) {
			return []
		}
		const original = offsetText(block.content)
		const text = searchFold(original)
		const offset = originalOffsets(original, text)
		const out: Array<FoundAt> = []
		for (let at = text.indexOf(words); at >= 0; at = text.indexOf(words, at + words.length)) {
			out.push({ block: block.id, from: offset(at), to: offset(at + words.length - 1) + 1 })
		}
		return out
	})
}

/** The remembered match can be past the last one after an edit. */
export const currentMatch = (count: number, at: number): number =>
	Math.max(0, Math.min(at, count - 1))

/** The place Enter (or, `back`, Shift+Enter) goes to from place `at` of `count`, round the ends. */
export const steppedTo = (count: number, at: number, back: boolean): number =>
	count === 0 ? 0 : (currentMatch(count, at) + (back ? -1 : 1) + count) % count

/**
 * Whether the reader is in a table drawn in the doc (a view of a table block), where Cmd+F is the
 * browser's: that table's rows are not the doc's text, which is all the bar finds in.
 */
export const inDrawnTable = (): boolean =>
	(globalThis.document?.activeElement?.closest("[data-database-for]") ?? null) !== null

/** The words of the bar, shown in the reader's language when the app has one for them. */
const FIND_WORDS = {
	label: "Find in doc",
	next: "Next match",
	previous: "Previous match",
	close: "Close find",
	none: "No matches",
} as const

const styles = stylex.create({
	bar: {
		position: "sticky",
		top: 8,
		zIndex: 5,
		display: "flex",
		alignItems: "center",
		gap: 6,
		alignSelf: "flex-end",
		width: "fit-content",
		marginInlineStart: "auto",
		padding: 6,
		borderRadius: 8,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.lineStrong,
		backgroundColor: color.overlay,
		boxShadow: "0 4px 16px #00000026",
	},
	field: { width: 200 },
	count: {
		minWidth: 56,
		color: color.muted,
		fontSize: font.sm,
		textAlign: "center",
		whiteSpace: "nowrap",
	},
})

/**
 * The find bar of a doc: a search field, where the match is (`at` of `count`), and buttons to step
 * and to close. Enter in the field goes on, Shift+Enter back, Escape closes.
 */
export const FindBar = <M>(
	h: Html.H<M>,
	bar: {
		readonly field: Renderer.Ref<HTMLInputElement>
		readonly query: string
		readonly at: number
		readonly count: number
		readonly typed: (query: string) => M
		readonly step: (back: boolean) => M
		readonly close: M
	},
) =>
	h.div
		.key("find")
		.attrs({ role: "search", "aria-label": FIND_WORDS.label, ...sx(styles.bar) })
		.children(
			Input(h, { style: styles.field })
				.ref(bar.field)
				.attrs({
					type: "search",
					name: "doc-find",
					"aria-label": FIND_WORDS.label,
					placeholder: FIND_WORDS.label,
					autocomplete: "off",
					maxlength: "200",
				})
				.value(bar.query)
				.on("input", ({ value }) => bar.typed(value))
				.on(
					"keydown",
					({ key, shift, composing }) =>
						composing
							? undefined
							: key === "Escape"
								? bar.close
								: key === "Enter"
									? bar.step(shift)
									: undefined,
					{ preventDefault: true },
				),
			h.span
				.attrs({ role: "status", "aria-live": "polite", ...sx(styles.count) })
				.children(
					bar.query === ""
						? ""
						: bar.count === 0
							? FIND_WORDS.none
							: `${bar.at + 1} of ${bar.count}`,
				),
			Button(h, { size: "sm", emphasis: "ghost" })
				.attrs({ "aria-label": FIND_WORDS.previous, title: FIND_WORDS.previous })
				.on("click", bar.step(true))
				.children("↑"),
			Button(h, { size: "sm", emphasis: "ghost" })
				.attrs({ "aria-label": FIND_WORDS.next, title: FIND_WORDS.next })
				.on("click", bar.step(false))
				.children("↓"),
			Button(h, { size: "sm", emphasis: "ghost" })
				.attrs({ "aria-label": FIND_WORDS.close, title: FIND_WORDS.close })
				.on("click", bar.close)
				.children("×"),
		)
