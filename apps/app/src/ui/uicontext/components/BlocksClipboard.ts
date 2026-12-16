import { toHtml, toMarkdown } from "./Blocks.ts"
import type { Block } from "./Blocks.ts"

// Whole blocks chosen by their handles are copied or cut with the keys, where no text is selected for
// the browser to copy: they are put on the clipboard as a copy of words is, in three forms. Plain
// words for anything that takes text, html for mail and other documents, and the editor's own blocks
// for another doc of this editor, which take the colours, columns and toggles with them.

/** The three forms of some blocks, as strings. */
export interface ClipboardFormats {
	readonly plain: string
	readonly html: string
	readonly blocks: string
}

export const formatsOf = (part: ReadonlyArray<Block>): ClipboardFormats => ({
	plain: toMarkdown(part),
	html: toHtml(part),
	blocks: JSON.stringify(part),
})

/** What a "copy" event gives: where its words go. */
export interface CopyEventLike {
	readonly clipboardData: { setData: (type: string, value: string) => void } | null
	readonly preventDefault: () => void
}

/** The part of a document that asks for a copy and hears it. */
export interface CopyHost {
	readonly addEventListener: (
		type: "copy",
		listener: (event: CopyEventLike) => void,
		capture: boolean,
	) => void
	readonly removeEventListener: (
		type: "copy",
		listener: (event: CopyEventLike) => void,
		capture: boolean,
	) => void
	/** absent where the browser has no way to ask for a copy */
	readonly execCommand?: (command: string) => boolean
}

/**
 * Asks the browser to copy, and fills what it copies with these forms. True when the clipboard took
 * them: only then may what was cut be deleted. False when the browser refused or could not be asked.
 */
export const putOnClipboard = (
	host: CopyHost,
	formats: ClipboardFormats,
	blocksType: string,
): boolean => {
	if (host.execCommand === undefined) {
		return false
	}
	let filled = false
	const fill = (event: CopyEventLike) => {
		if (event.clipboardData === null) {
			return
		}
		event.preventDefault()
		event.clipboardData.setData("text/plain", formats.plain)
		event.clipboardData.setData("text/html", formats.html)
		event.clipboardData.setData(blocksType, formats.blocks)
		filled = true
	}
	host.addEventListener("copy", fill, true)
	try {
		return host.execCommand("copy") && filled
	} catch {
		return false
	} finally {
		host.removeEventListener("copy", fill, true)
	}
}

/** The browser's own clipboard writer, where it has one: plain words only. */
export interface PlainWriter {
	readonly writeText: (text: string) => Promise<void>
}

/**
 * Takes the blocks to the clipboard: by the copy command in all three forms, else as plain words
 * through the clipboard's own writer. True once the clipboard has them; false when neither could,
 * and then nothing may be cut.
 */
export const takeToClipboard = (
	host: CopyHost,
	writer: PlainWriter | undefined,
	formats: ClipboardFormats,
	blocksType: string,
): Promise<boolean> => {
	if (putOnClipboard(host, formats, blocksType)) {
		return Promise.resolve(true)
	}
	if (writer === undefined) {
		return Promise.resolve(false)
	}
	return writer.writeText(formats.plain).then(
		() => true,
		() => false,
	)
}
