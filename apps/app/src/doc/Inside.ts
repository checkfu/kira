import type { SlashCommand } from "../ui/uicontext/components/Editor.core.ts"
import type { Block } from "../ui/uicontext/components/Blocks.ts"
import { Schema } from "effect"
import { soleLink } from "../DocCards.ts"

// What "/" makes inside a doc: a doc or a table of its own, linked from the line it was asked for
// on. The doc keeps that line and nothing else of it.

/** What "/" can make inside a doc. */
export const InsideKind = Schema.Literals(["doc", "table"])
export type InsideKind = typeof InsideKind.Type

export const INSIDE_COMMANDS: ReadonlyArray<SlashCommand & { readonly id: InsideKind }> = [
	{
		id: "doc",
		label: "Doc",
		description: "Page inside this one",
		group: "Inside this doc",
		glyph: "▤",
		keywords: ["page", "doc", "document", "sub-page", "nested"],
	},
	{
		id: "table",
		label: "Table",
		description: "Rows and columns, with its own page",
		group: "Inside this doc",
		glyph: "▦",
		keywords: ["table", "database", "grid", "rows", "columns"],
	},
]

/** The kind a picked command makes; undefined for a command that is not one of these. */
export const insideKindOf = (command: string): InsideKind | undefined =>
	INSIDE_COMMANDS.find((each) => each.id === command)?.id

/**
 * The text with a link on a line of its own where `at` is. An empty line keeps its place under the
 * link, so the caret in it stays and writing goes on there; a line with words keeps its place
 * above. A line deleted meanwhile leaves the link at the end.
 */
export const withLinkAt = (
	blocks: ReadonlyArray<Block>,
	at: string,
	link: { readonly href: string; readonly label: string },
	makeId: () => string,
): ReadonlyArray<Block> => {
	const index = blocks.findIndex((block) => block.id === at)
	const asked = blocks[index]
	const line: Block = {
		id: makeId(),
		type: "paragraph",
		content: [{ text: link.label, href: link.href }],
		...(asked?.indent === undefined ? {} : { indent: asked.indent }),
		...(asked?.column === undefined ? {} : { column: asked.column }),
	}
	if (asked === undefined) {
		return [...blocks, line]
	}
	const empty = asked.content.every((run) => run.text === "" && run.mention === undefined)
	const place = empty ? index : index + 1
	return [...blocks.slice(0, place), line, ...blocks.slice(place)]
}

/** The blocks with the one at `at`, a line that is nothing but a link, leading to `href` instead. */
export const withHrefAt = (
	blocks: ReadonlyArray<Block>,
	at: string,
	href: string,
): ReadonlyArray<Block> =>
	blocks.map((block) =>
		block.id === at && soleLink(block) !== undefined
			? { ...block, content: block.content.map((run) => ({ ...run, href })) }
			: block,
	)
