import type { FileHome } from "@kira/board/Files"
import { nameOf } from "@kira/board/FromWeb"
import { BringPictures } from "./kira/DesignPictures.ts"
import type { Brought } from "./kira/DesignPictures.ts"
import type { Block } from "./ui/uicontext/components/Blocks.ts"
import { fromMarkdown } from "./ui/uicontext/components/Blocks.ts"
import { siteOf } from "./ui/uicontext/components/Elsewhere.ts"

// A picture a person puts into a doc or a description by its address, pasted or typed, is brought in
// as a file of the record's, so it simply shows. What was there before them is not touched: another
// site's picture that a bot wrote waits for a press (Elsewhere.ts), and reading brings nothing in.

/** The most one edit brings in: a page pasted whole may hold any number. The rest wait for a press. */
const MOST = 20

/** The pictures of other sites that are in `now` and weren't in `was`: each address once. */
export const webPicturesPut = (
	was: ReadonlyArray<Block>,
	now: ReadonlyArray<Block>,
): ReadonlyArray<string> => {
	const before = new Set(was.map((block) => block.image?.src))
	const put = now.flatMap(({ image }) =>
		image !== undefined &&
		image.uploading !== true &&
		!before.has(image.src) &&
		siteOf(image.src) !== undefined
			? [image.src]
			: [],
	)
	return [...new Set(put)].slice(0, MOST)
}

/** The same of a description's text, which is kept as it is typed: most edits have no picture to look for. */
export const webPicturesTyped = (was: string, now: string): ReadonlyArray<string> =>
	/!\[[^\]]*\]\(https?:/iu.test(now) ? webPicturesPut(fromMarkdown(was), fromMarkdown(now)) : []

/** Brings them in, as files of the record's. One that can't be is left as it is. */
export const bringWebPictures = (
	homeType: FileHome,
	id: string,
	addresses: ReadonlyArray<string>,
) =>
	BringPictures.make({
		id,
		homeType,
		pictures: addresses.map((uri) => ({ name: nameOf(new URL(uri), "picture"), type: "", uri })),
	})

/** Each address that was brought in, with the file kept for it. */
export const filesBrought = (brought: ReadonlyArray<Brought>): ReadonlyMap<string, string> =>
	new Map(
		brought.flatMap((each) => (each._tag === "Stored" ? [[each.uri, each.file] as const] : [])),
	)
