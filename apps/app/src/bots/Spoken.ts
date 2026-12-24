import type { Markdown } from "effect/ui/html"
import { proseDocument } from "../ui/uicontext/components/Prose.ts"

// An answer as it is read aloud: its words, without what only an eye can follow.

const spokenInline = (node: Markdown.Inline): string => {
	switch (node._tag) {
		case "Text":
		case "InlineCode":
			return node.value
		case "HardBreak":
			return "\n"
		case "Emphasis":
		case "Strong":
		case "Strikethrough":
		case "Link":
			return spokenOf(node.content)
		case "Image":
			return node.alt
		case "InlineIsland":
			return ""
	}
}

/** The words of a line. A bare web address is said as that: letter by letter it tells nobody anything. */
const spokenOf = (content: ReadonlyArray<Markdown.Inline>): string =>
	content
		.map(spokenInline)
		.join("")
		.replaceAll(/https?:\/\/[^\s)>\]]+/gu, "a link")

const spokenBlock = (block: Markdown.Block): ReadonlyArray<string> => {
	switch (block._tag) {
		case "Heading":
		case "Paragraph":
			return [spokenOf(block.content)]
		case "List":
			return block.items.flatMap((item) => item.blocks.flatMap(spokenBlock))
		case "Blockquote":
			return block.blocks.flatMap(spokenBlock)
		case "CodeBlock":
		case "Table":
		case "ThematicBreak":
		case "Island":
			return []
	}
}

/**
 * What is said of an answer written in Markdown: a line for each heading, paragraph and item. Code
 * blocks and tables are left out, and a link is its words. Empty when nothing of it can be said.
 */
export const spokenAnswer = (markdown: string): string =>
	proseDocument(markdown)
		.blocks.flatMap(spokenBlock)
		.map((line) => line.trim())
		.filter((line) => line !== "")
		.join("\n")
