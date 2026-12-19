import {
	backspaceAtStart,
	contentLength,
	deleteRange,
	insertText,
	isTextBlock,
	pressEnter,
} from "./Blocks.ts"
import type { Block, Edit } from "./Blocks.ts"

/** A place in a block's text, counted as the editor counts it. */
export interface EarlyPoint {
	readonly block: string
	readonly offset: number
}

/** One thing typed in an editor's first copy, at the caret it was typed at. */
export type EarlyEdit =
	| { readonly kind: "text"; readonly text: string; readonly at: EarlyPoint | null }
	| { readonly kind: "enter"; readonly at: EarlyPoint | null }
	| { readonly kind: "back"; readonly at: EarlyPoint | null }

/** What an editor's first copy held: the editor (`data-editor-static`), the last caret, the edits. */
export interface EarlyInput {
	readonly editor: string
	at: EarlyPoint | null
	readonly edits: Array<EarlyEdit>
	taken: boolean
}

/**
 * The page after what was held in an editor's first copy: the caret where it was put, then each
 * edit in turn. Edits typed at one place go on from the caret; one typed elsewhere starts there.
 * Null when the caret's block is gone.
 */
export const replayEarly = (
	blocks: ReadonlyArray<Block>,
	input: Pick<EarlyInput, "at" | "edits">,
): Edit | null => {
	const place = (at: EarlyPoint | null) => {
		const block = at === null ? undefined : blocks.find((b) => b.id === at.block)
		return block === undefined || at === null
			? null
			: {
					block: block.id,
					offset: isTextBlock(block) ? Math.min(at.offset, contentLength(block.content)) : 0,
				}
	}
	const first = input.edits[0]?.at ?? input.at
	let caret = place(first)
	if (caret === null) {
		return null
	}
	let edit: Edit = { blocks, caret }
	let last = first
	for (const step of input.edits) {
		if (
			step.at !== null &&
			(last === null || step.at.block !== last.block || step.at.offset !== last.offset)
		) {
			const to = step.at
			const moved = edit.blocks.find((b) => b.id === to.block)
			if (moved !== undefined) {
				edit = {
					blocks: edit.blocks,
					caret: {
						block: moved.id,
						offset: isTextBlock(moved) ? Math.min(step.at.offset, contentLength(moved.content)) : 0,
					},
				}
			}
			last = step.at
		}
		caret = edit.caret
		const here = { anchor: caret, focus: caret }
		if (step.kind === "text") {
			edit = insertText(edit.blocks, here, step.text)
		} else if (step.kind === "enter") {
			edit = pressEnter(edit.blocks, here)
		} else {
			edit =
				caret.offset > 0
					? deleteRange(edit.blocks, {
							anchor: { block: caret.block, offset: caret.offset - 1 },
							focus: caret,
						})
					: backspaceAtStart(edit.blocks, caret.block)
		}
	}
	return edit
}
