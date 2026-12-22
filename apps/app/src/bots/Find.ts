import { Schema } from "effect"
import type { Markdown } from "effect/ui/html"
import type { FeedHeard, Turn } from "../CodeRun.ts"
import { openedBy } from "../KiraSaid.ts"
import { proseDocument } from "../ui/uicontext/components/Prose.ts"

const words = (parts: ReadonlyArray<Markdown.Inline>): string =>
	parts
		.map((part) => {
			switch (part._tag) {
				case "Text":
				case "InlineCode":
					return part.value
				case "HardBreak":
					return "\n"
				case "Image":
					return part.alt
				default:
					return words(part.content)
			}
		})
		.join("")

const lines = (blocks: ReadonlyArray<Markdown.Block>): string =>
	blocks
		.map((block) => {
			switch (block._tag) {
				case "Heading":
				case "Paragraph":
					return words(block.content)
				case "CodeBlock":
					return block.value
				case "Blockquote":
				case "Island":
					return lines(block.blocks)
				case "List":
					return block.items.map((item) => lines(item.blocks)).join("\n")
				default:
					return block._tag === "ThematicBreak"
						? ""
						: [block.headerRow, ...block.bodyRows]
								.flatMap((row) => row.cells.map((cell) => words(cell.content)))
								.join("\n")
			}
		})
		.join("\n")

export const Finding = Schema.Struct({
	query: Schema.String,
	turn: Schema.NullOr(Schema.String),
	occurrence: Schema.Int,
})
export interface Hit {
	readonly turn: string
	readonly occurrence: number
	readonly start: number
	readonly text: string
	readonly match: string
}

export const findIn = (
	turns: ReadonlyArray<Turn>,
	feed: FeedHeard,
	finding: typeof Finding.Type,
) => {
	const hits: Array<Hit> = []
	if (finding.query.trim() !== "") {
		const answers = new Set(
			feed.events.filter((event) => event.type === "agent.message").map((event) => event.id),
		)
		if (feed.preview !== null) {
			answers.add(feed.preview.id)
		}
		const pattern = new RegExp(
			finding.query.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`),
			"giu",
		)
		for (const turn of turns) {
			let occurrence = 0
			const search = (text: string) => {
				for (const hit of text.matchAll(pattern)) {
					hits.push({
						turn: turn.id,
						occurrence: occurrence++,
						start: hit.index,
						text,
						match: hit[0],
					})
				}
			}
			search(openedBy(turn).words)
			for (const item of turn.items) {
				if (item._tag === "Text" && answers.has(item.id)) {
					search(lines(proseDocument(item.body).blocks))
				}
			}
		}
	}
	const index = Math.max(
		0,
		hits.findIndex((hit) => hit.turn === finding.turn && hit.occurrence === finding.occurrence),
	)
	return { hits, index, current: hits[index] }
}
