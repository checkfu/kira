import type { BlockType } from "./ui/uicontext/components/Blocks.ts"

/**
 * The blocks a doc may hold: the ones its text can say and read back as the same block. A doc's
 * text is kept as markdown, with a note on a block for what markdown can't say of it (that it
 * folds, its depth, its column, its color; see `toMarkdown`'s `lossless`). A block with neither (a
 * button, a card, a view, a picture with no file behind it) would come back as something else.
 */
export const DOC_BLOCKS = [
	"paragraph",
	"heading1",
	"heading2",
	"heading3",
	"bulleted",
	"numbered",
	"todo",
	"toggle",
	"quote",
	"callout",
	"code",
	"divider",
	"table",
	"toc",
	// a picture stored with the doc's files
	"image",
] as const satisfies ReadonlyArray<BlockType>
