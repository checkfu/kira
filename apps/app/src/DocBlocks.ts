import type { BlockType } from "./ui/uicontext/components/Blocks.ts"

/**
 * The blocks a doc may hold: the ones markdown can say and read back as the same block. A
 * doc's text is kept as markdown, so a block markdown can't say (a button, a card, a view, a
 * toggle, a picture with no file behind it) would come back as something else after a save.
 */
export const DOC_BLOCKS = [
	"paragraph",
	"heading1",
	"heading2",
	"heading3",
	"bulleted",
	"numbered",
	"todo",
	"quote",
	"callout",
	"code",
	"divider",
	"table",
	// a picture stored with the doc's files
	"image",
] as const satisfies ReadonlyArray<BlockType>
