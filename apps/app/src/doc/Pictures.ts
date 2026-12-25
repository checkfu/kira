import { asLink, isDrawn } from "../DescriptionBlocks.ts"
import { uploadingFile } from "../ui/uicontext/components/Blocks.ts"
import type { Block } from "../ui/uicontext/components/Blocks.ts"

/** Where a stored file is read from: what a picture's block names once it is kept. */
export const fileSrc = (id: string) => `/api/files/${id}`

/** A picture still on its way up: its address is the browser's own, and nothing to keep. */
const uploading = (block: Block) => block.type === "image" && block.image?.uploading === true

/** A picture that is no picture here: not this doc's, not another site's, and not on its way up. */
const foreign = (block: Block, pictures: ReadonlySet<string>) =>
	block.type === "image" && !uploading(block) && !isDrawn(block.image?.src ?? "", pictures)

/**
 * The blocks to draw. A picture is one of `pictures`, the files attached to this doc, or another
 * site's, shown on a press; any other (another record's file) is a link with its words.
 */
export const withLinks = (
	blocks: ReadonlyArray<Block>,
	pictures: ReadonlySet<string>,
): ReadonlyArray<Block> => blocks.map((block) => (foreign(block, pictures) ? asLink(block) : block))

const same = (a: Block, b: Block) => JSON.stringify(a) === JSON.stringify(b)

/**
 * The blocks to keep, from what the editor hands back: a link that was drawn for a picture, and
 * is still that link word for word, is the picture again. So a doc's text is never rewritten by
 * being read.
 */
export const withoutLinks = (
	edited: ReadonlyArray<Block>,
	kept: ReadonlyArray<Block>,
): ReadonlyArray<Block> => {
	const before = new Map(kept.map((block) => [block.id, block]))
	return edited.map((block) => {
		const was = before.get(block.id)
		return was?.type === "image" && !uploading(was) && same(block, asLink(was)) ? was : block
	})
}

/** The blocks with the files brought in for pictures of other sites in those pictures' places. */
export const withBrought = (
	blocks: ReadonlyArray<Block>,
	files: ReadonlyMap<string, string>,
): ReadonlyArray<Block> =>
	blocks.map((block) => {
		const file = block.image === undefined ? undefined : files.get(block.image.src)
		return block.image === undefined || file === undefined
			? block
			: { ...block, image: { ...block.image, src: fileSrc(file) } }
	})

/** The card of a file that has been stored becomes a line that links to it: what a doc's text can say. */
export const fileLine = (
	blocks: ReadonlyArray<Block>,
	id: string,
	file: { readonly id: string; readonly name: string },
): ReadonlyArray<Block> =>
	blocks.map((block) => {
		if (block.id !== id) {
			return block
		}
		const { embed: _, ...rest } = block
		return { ...rest, type: "paragraph", content: [{ text: file.name, href: fileSrc(file.id) }] }
	})

/** The blocks a save sends: a picture or a file still on its way up is not in the text yet. */
export const withoutUploads = (blocks: ReadonlyArray<Block>): ReadonlyArray<Block> =>
	blocks.filter((block) => !uploading(block) && !uploadingFile(block))
