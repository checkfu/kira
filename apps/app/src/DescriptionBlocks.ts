import type { Block } from "./ui/uicontext/components/Blocks.ts"
import { fromMarkdown } from "./ui/uicontext/components/Blocks.ts"

// An issue's description is kept as the text its writer typed: people and bots write markdown
// into it, bots read it raw, and search matches it. So it is never run through the editor and
// written back. It is edited as plain text, and drawn as blocks only to be read.

/** The address the board serves a stored file at, and nothing else. */
const STORED = /^\/api\/files\/(file_[0-9a-f]{32}|attachment_[0-7][0-9a-hjkmnp-tv-z]{25})$/u

/** The stored file a picture's address names, if it is one of the board's. */
export const storedFileOf = (src: string): string | undefined => STORED.exec(src.trim())?.[1]

/** The markdown that shows a stored picture: what a pasted screenshot adds to a description. */
export const pictureMarkdown = (file: { readonly id: string; readonly name: string }) =>
	`![${file.name.replaceAll(/[[\]\\]/gu, "")}](/api/files/${file.id})`

/** A picture's block as a link with its words: what stands in for a picture that is not drawn. */
export const asLink = (block: Block): Block => {
	const src = block.image?.src ?? ""
	const words = block.content.map((part) => part.text).join("") || block.image?.alt || src
	const { image: _, ...rest } = block
	return {
		...rest,
		type: "paragraph",
		content: [{ text: words, ...(src === "" ? {} : { href: src }) }],
	}
}

/**
 * A description's text as blocks to read. A picture is drawn only when its address is a stored
 * file in `pictures` (the pictures attached to this issue); any other picture in the text, a web
 * address or another record's file, becomes a link with its words, so reading an issue fetches
 * nothing from elsewhere.
 */
export const descriptionBlocks = (
	text: string,
	pictures: ReadonlySet<string>,
): ReadonlyArray<Block> =>
	fromMarkdown(text).map((block): Block => {
		if (block.type !== "image") {
			return block
		}
		const src = block.image?.src ?? ""
		const stored = storedFileOf(src)
		if (stored !== undefined && pictures.has(stored)) {
			return block
		}
		return asLink(block)
	})

/** A to-do's box in a description's line: "- [ ] ", with what is in it. */
const BOX = /^(\s*[-*+]\s+\[)([ xX])(\])/u

const todosOf = (text: string) =>
	fromMarkdown(text)
		.filter((block) => block.type === "todo")
		.map((block) => block.checked === true)

/**
 * The description with its `nth` to-do (from 0, as the reading view draws them) ticked or not, its
 * other words as they were: the one line whose box, changed, gives just that (KIR-1392). Undefined
 * when there is no such to-do, or it is already so.
 */
export const withTicked = (text: string, nth: number, checked: boolean): string | undefined => {
	const was = todosOf(text)
	if (was[nth] === undefined || was[nth] === checked) {
		return undefined
	}
	const want = was.with(nth, checked)
	const lines = text.split("\n")
	for (const [at, line] of lines.entries()) {
		if (BOX.test(line)) {
			const next = lines.with(at, line.replace(BOX, `$1${checked ? "x" : " "}$3`)).join("\n")
			const now = todosOf(next)
			if (now.length === want.length && now.every((each, i) => each === want[i])) {
				return next
			}
		}
	}
	return undefined
}

/**
 * What leaving a description's field writes: the text exactly as typed, or nothing when it is
 * the text already kept. So focus and blur with no typing never writes.
 */
export const descriptionChange = (kept: string, typed: string | undefined): string | undefined =>
	typed === undefined || typed === kept ? undefined : typed

/** A description with pictures' markdown put in at the caret, on lines of their own. */
export const withPictures = (text: string, caret: number, pictures: ReadonlyArray<string>) => {
	if (pictures.length === 0) {
		return { text, caret }
	}
	const at = Math.max(0, Math.min(caret, text.length))
	const before = text.slice(0, at)
	const after = text.slice(at)
	const lead = before === "" || before.endsWith("\n") ? "" : "\n\n"
	const tail = after === "" || after.startsWith("\n") ? "" : "\n\n"
	const added = `${lead}${pictures.join("\n\n")}${tail}`
	return { text: `${before}${added}${after}`, caret: at + added.length }
}
